const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Writable } = require('node:stream');
const root =
  process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA, 'CivicConnectBackup') : null;
const bin = root && path.join(root, 'mongodb-database-tools-windows-x86_64-100.20.1', 'bin');
const magic = Buffer.from('CCBACK01');
const day = () => new Date().toISOString().slice(0, 10);
function requireOk(value) {
  if (!value) throw new Error('check failed');
}
function source(uri) {
  const u = new URL(uri);
  requireOk(
    u.protocol === 'mongodb+srv:' &&
      u.host === 'civicconnect.qq2e90g.mongodb.net' &&
      u.username &&
      u.password,
  );
  const db = u.pathname.slice(1) || 'test';
  requireOk(/^[a-zA-Z0-9_-]+$/.test(db));
  const password = decodeURIComponent(u.password);
  requireOk(!/[\r\n\0]/.test(password));
  const clean =
    'mongodb+srv://' + u.username + '@' + u.host + '/' + db + '?authSource=admin&tls=true';
  return { uri: clean, password };
}
function tool(name, args) {
  const child = spawn(bin ? path.join(bin, name + '.exe') : name, args, {
    windowsHide: true,
    timeout: 1800000,
    env: bin ? process.env : { PATH: process.env.PATH, LANG: 'C.UTF-8' },
  });
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    log = (log + chunk).slice(-256000);
  });
  child.stdin.on('error', () => {});
  const result = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve(log);
      else
        reject(
          new Error(
            /authentication failed|bad auth/i.test(log)
              ? 'authentication'
              : /selection error|connect|DNS/i.test(log)
                ? 'connectivity'
                : 'tool',
          ),
        );
    });
  });
  return { child, result };
}
async function decrypt(file, key, collect = false) {
  const fd = fs.openSync(file, 'r');
  const header = Buffer.alloc(20),
    tag = Buffer.alloc(16);
  let size;
  try {
    size = fs.fstatSync(fd).size;
    requireOk(
      size > 36 && fs.readSync(fd, header, 0, 20, 0) === 20 && header.subarray(0, 8).equals(magic),
    );
    requireOk(fs.readSync(fd, tag, 0, 16, size - 16) === 16);
  } finally {
    fs.closeSync(fd);
  }
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(8));
  decipher.setAuthTag(tag);
  const chunks = [];
  await pipeline(
    fs.createReadStream(file, { start: 20, end: size - 17 }),
    decipher,
    new Writable({
      write(chunk, enc, cb) {
        if (collect) chunks.push(chunk);
        cb();
      },
    }),
  );
  return Buffer.concat(chunks);
}
function expired(names, today) {
  const cutoff = new Date(Date.parse(today) - 6 * 86400000).toISOString().slice(0, 10);
  return names.filter((n) => /^atlas-\d{4}-\d{2}-\d{2}\.ccbak$/.test(n) && n.slice(6, 16) < cutoff);
}
async function dump({ uri, password }, key, folder, date = day()) {
  const today = date;
  const file = path.join(folder, 'atlas-' + today + '.ccbak');
  const temp = file + '.' + randomBytes(8).toString('hex') + '.partial';
  if (fs.existsSync(file)) {
    await decrypt(file, key);
    return file;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  fs.writeFileSync(temp, Buffer.concat([magic, iv]), { flag: 'wx' });
  try {
    const { child, result } = tool('mongodump', [
      '--uri',
      uri,
      '--archive',
      '--gzip',
      '--numParallelCollections=1',
    ]);
    child.stdin.end(password + '\n');
    const [log] = await Promise.all([
      result,
      pipeline(child.stdout, cipher, fs.createWriteStream(temp, { flags: 'a' })),
    ]);
    requireOk(
      /done dumping .*\.users`? \([1-9]/i.test(log) && /done dumping .*\.issues`? /i.test(log),
    );
    fs.appendFileSync(temp, cipher.getAuthTag(), { flush: true });
    await decrypt(temp, key);
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return file;
}
async function main() {
  requireOk(root);
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  const { uri, secret } = JSON.parse(data);
  const key = Buffer.from(secret, 'base64');
  requireOk(key.length === 32);
  const file = await dump(source(uri), key, root);
  for (const old of expired(fs.readdirSync(root), day())) fs.unlinkSync(path.join(root, old));
  console.log('Verified encrypted archive', path.basename(file), fs.statSync(file).size, 'bytes');
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      ['authentication', 'connectivity', 'tool'].includes(e.message)
        ? e.message
        : 'Backup configuration, validation or storage failure',
    );
    process.exitCode = 1;
  });
module.exports = { dump, decrypt, expired, tool, root, source };
