const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
} = require('@aws-sdk/client-s3');
const { source, dump, decrypt, expired } = require('./atlas-backup.cjs');

const prefix = 'backups/civicconnect/mongo-v1/';
const job = 'civicconnect-mongo-v1';
const bucket = 'civicconnect-media';
const maxBytes = 32 * 1024 * 1024;
const digest = (data) => createHash('sha256').update(data).digest('hex');
const failureStages = new WeakMap();

function isPilot(env) {
  return (
    env.RENDER_EXTERNAL_HOSTNAME === 'civicconnect-demo-b5yh.onrender.com' &&
    env.RENDER_GIT_BRANCH === 'main' &&
    env.IS_PULL_REQUEST !== 'true'
  );
}

function configure(env) {
  assert(env.S3_BUCKET === bucket && !env.S3_PUBLIC_BASE_URL);
  assert(/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/?$/i.test(env.S3_ENDPOINT));
  assert(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY);
  const key = Buffer.from(env.CLOUD_BACKUP_KEY, 'base64');
  assert(key.length === 32 && key.toString('base64') === env.CLOUD_BACKUP_KEY);
  const db = source(env.MONGO_URI);
  const client = new S3Client({
    region: 'auto',
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
  });
  return { client, db, key };
}

async function runDaily({ client, db, key }, now = new Date()) {
  const date = now.toISOString().slice(0, 10);
  const name = 'atlas-' + date + '.ccbak';
  const target = { Bucket: bucket, Key: prefix + name };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-cloud-'));
  const copy = path.join(dir, 'remote.ccbak');
  let stage = 'read';
  const send = (command) => client.send(command, { abortSignal: AbortSignal.timeout(90000) });
  async function verify(expected) {
    const response = await send(new GetObjectCommand(target));
    assert(response.Metadata?.job === job && response.Metadata?.day === date);
    assert(response.ContentLength > 36 && response.ContentLength <= maxBytes);
    const bytes = Buffer.from(await response.Body.transformToByteArray());
    assert.equal(bytes.length, response.ContentLength);
    if (expected) assert.equal(digest(bytes), expected);
    await fs.writeFile(copy, bytes, { flag: 'wx', mode: 0o600 });
    await decrypt(copy, key);
  }
  try {
    let created = false;
    try {
      await verify();
    } catch (error) {
      if (error.name !== 'NoSuchKey') throw error;
      stage = 'export';
      const file = await dump(db, key, dir, date);
      stage = 'size';
      assert((await fs.stat(file)).size <= maxBytes);
      const body = await fs.readFile(file);
      stage = 'upload';
      await send(
        new PutObjectCommand({
          ...target,
          Body: body,
          IfNoneMatch: '*',
          Metadata: { job, day: date },
          ContentType: 'application/octet-stream',
        }),
      );
      stage = 'readback';
      await verify(digest(body));
      created = true;
    }
    // Only rotate this job's exact names after a verified copy exists today.
    stage = 'list';
    const names = [];
    let token;
    do {
      const page = await send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const item of page.Contents || [])
        if (item.Key?.startsWith(prefix)) names.push(item.Key.slice(prefix.length));
      token = page.NextContinuationToken;
    } while (token);
    stage = 'retention';
    let removed = 0;
    for (const old of expired(names, date)) {
      const day = old.slice(6, 16);
      const parsed = new Date(day);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) continue;
      const object = { Bucket: bucket, Key: prefix + old };
      const head = await send(new HeadObjectCommand(object));
      if (head.Metadata?.job !== job || head.Metadata?.day !== day) continue;
      await send(new DeleteObjectCommand(object));
      removed++;
    }
    return { date, created, expired: removed };
  } catch (error) {
    if (error instanceof Error) failureStages.set(error, stage);
    throw error;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function schedule(run, log, clock = () => new Date()) {
  let active = false,
    done;
  async function tick() {
    const now = clock();
    const today = now.toISOString().slice(0, 10);
    if (active || today === done) return;
    active = true;
    try {
      const result = await run(now);
      done = result.date;
      log('Cloud backup verified', result);
    } catch (error) {
      log('Cloud backup failed', { date: today, stage: failureStages.get(error) ?? 'local' });
    } finally {
      active = false;
    }
  }
  const timer = setInterval(tick, 30 * 60 * 1000);
  timer.unref();
  void tick();
  return { tick, stop: () => clearInterval(timer) };
}
module.exports = { isPilot, configure, runDaily, schedule, prefix };
