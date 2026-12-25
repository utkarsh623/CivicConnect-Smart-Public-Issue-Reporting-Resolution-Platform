const { MongoMemoryServer } = require('mongodb-memory-server');
const { MongoClient } = require('mongodb');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { dump, decrypt, expired, root, tool, source } = require('./atlas-backup.cjs');

async function isolated(fn) {
  const password = randomBytes(24).toString('hex');
  const server = await MongoMemoryServer.create({
    instance: { ip: '127.0.0.1', args: ['--setParameter', 'ttlMonitorEnabled=false'] },
    auth: { enable: true, customRootName: 'local', customRootPwd: password },
  });
  const uri =
    server.getUri('civic_restore').replace('mongodb://', 'mongodb://local@') + '?authSource=admin';
  const client = new MongoClient(uri, { auth: { username: 'local', password } });
  try {
    await client.connect();
    return await fn(client.db(), uri, password);
  } finally {
    await client.close();
    await server.stop();
  }
}
async function verify(file, key, fixture) {
  const archive = await decrypt(file, key, true);
  await isolated(async (db, uri, password) => {
    const { child, result } = tool('mongorestore', [
      '--uri',
      uri.replace('local@', 'local:' + password + '@').replace('/civic_restore?', '/?'),
      '--archive',
      '--gzip',
      '--stopOnError',
      '--nsFrom=$db$.$coll$',
      '--nsTo=civic_restore.$coll$',
      '--numParallelCollections=1',
    ]);
    child.stdout.resume();
    child.stdin.end(archive);
    const log = await result;
    const counts = log.match(/(\d+) document\(s\) restored successfully\. 0 document\(s\) failed/);
    assert(counts);
    const names = (await db.listCollections().toArray())
      .filter((c) => c.type === 'collection' && !c.name.startsWith('system.'))
      .map((c) => c.name);
    assert(names.includes('issues') && names.includes('users'));
    let records = 0,
      indexes = 0;
    for (const name of names) {
      const collection = db.collection(name);
      records += await collection.countDocuments();
      indexes += (await collection.indexes()).length;
    }
    assert.equal(records, Number(counts[1]));
    assert(records > 0);
    if (fixture) {
      assert.equal(records, 3);
      assert.equal(indexes, 3);
      assert.equal((await db.collection('users').findOne()).name, 'synthetic');
    }
    console.log(fixture ? 'Synthetic' : 'Production archive', 'restore verified', {
      collections: names.length,
      records,
      indexes,
    });
  });
}
async function main() {
  if (process.argv[2] === 'cloud') {
    const file = process.argv[3];
    assert(file && file.endsWith('.ccbak'));
    let secret = '';
    for await (const chunk of process.stdin) secret += chunk;
    const key = Buffer.from(secret.trim(), 'base64');
    assert.equal(key.length, 32);
    await verify(file, key, false);
  } else if (process.argv[2] === 'drill') {
    const key = randomBytes(32);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-drill-'));
    try {
      const file = await isolated(async (db, uri, password) => {
        await db.collection('users').insertOne({ name: 'synthetic' });
        await db.collection('issues').insertMany([{ n: 1 }, { n: 2 }]);
        await db.collection('issues').createIndex({ n: 1 }, { unique: true });
        return dump({ uri, password }, key, temp);
      });
      await verify(file, key, true);
      await assert.rejects(decrypt(file, randomBytes(32)));
      const bad = fs.readFileSync(file);
      bad[22] ^= 1;
      fs.writeFileSync(file, bad);
      await assert.rejects(decrypt(file, key));
      assert.deepEqual(
        expired(['atlas-2026-12-31.ccbak', 'atlas-2027-01-01.ccbak', 'other.ccbak'], '2027-01-07'),
        ['atlas-2026-12-31.ccbak'],
      );
      assert.throws(() => source('mongodb+srv://dummy:dummy@example.com/'));
      console.log('Tampering, wrong key, destination and seven-day retention checks passed');
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  } else if (process.argv[2] === 'verify') {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    const key = Buffer.from(JSON.parse(data).secret, 'base64');
    const file = fs
      .readdirSync(root)
      .filter((n) => /^atlas-\d{4}-\d{2}-\d{2}\.ccbak$/.test(n))
      .sort()
      .pop();
    assert(file);
    await verify(path.join(root, file), key, false);
  } else throw new Error('Missing mode');
}
module.exports = { isolated, verify };
if (require.main === module)
  main().catch((e) => {
    console.error('Restore test failed', process.argv[2] === 'drill' ? e.stack : '');
    process.exitCode = 1;
  });
