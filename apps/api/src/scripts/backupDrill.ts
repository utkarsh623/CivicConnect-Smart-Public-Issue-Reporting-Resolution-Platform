import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { IssueModel } from '../modules/issues/issue.model.js';
import { seedSyntheticIssues } from './seedIssuesService.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';

// This drill deliberately accepts no connection strings or restore destinations.
async function snapshot() {
  const db = mongoose.connection.db;
  assert(db);
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map(({ name }) => name)
    .filter((name) => !name.startsWith('system.'))
    .sort();
  const result = [];
  for (const name of collections) {
    const collection = db.collection(name);
    const documents = await collection.find().sort({ _id: 1 }).toArray();
    if (!documents.length) continue;
    const indexes = (await collection.indexes()).sort((a, b) =>
      (a.name ?? '').localeCompare(b.name ?? ''),
    );
    result.push({ name, documents, indexes });
  }
  return result;
}

async function prepareIndexes() {
  for (const model of Object.values(mongoose.models)) await model.createIndexes();
}

async function main() {
  const directory = await mkdtemp(join(tmpdir(), 'civic-drill-'));
  const file = join(directory, 'fixture.bson');
  const instances: MongoMemoryServer[] = [];
  try {
    const source = await MongoMemoryServer.create();
    instances.push(source);
    await connectMongo(source.getUri());
    await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test', includeDemoUsers: true });
    await seedSyntheticIssues({ nodeEnv: 'test', count: 250 });
    await prepareIndexes();
    assert.equal(await IssueModel.countDocuments(), 250);
    const original = await snapshot();
    assert(original.length > 1);
    const bytes = mongoose.mongo.BSON.serialize({ collections: original });
    const digest = createHash('sha256').update(bytes).digest('hex');
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    await disconnectMongo();
    await source.stop();
    instances.pop();

    const restored = await MongoMemoryServer.create();
    instances.push(restored);
    await connectMongo(restored.getUri());
    const db = mongoose.connection.db;
    assert(db);
    const disk = await readFile(file);
    assert.equal(createHash('sha256').update(disk).digest('hex'), digest);
    const archive = mongoose.mongo.BSON.deserialize(disk) as { collections: typeof original };
    await prepareIndexes();
    for (const { name, documents } of archive.collections) {
      const collection: mongoose.mongo.Collection = db.collection(name);
      assert.equal(await collection.countDocuments(), 0);
      await collection.insertMany(documents);
    }
    const result = await snapshot();
    // Compare every field, BSON type and index definition without logging records.
    assert(
      disk.equals(mongoose.mongo.BSON.serialize({ collections: result })),
      'Restore content or indexes differ',
    );
    console.log(
      JSON.stringify({
        parityVerified: true,
        checksumVerified: true,
        collections: result.map(({ name, documents, indexes }) => ({
          name,
          records: documents.length,
          indexes: indexes.length,
        })),
      }),
    );
  } finally {
    await disconnectMongo().finally(async () => {
      await Promise.allSettled(instances.map((instance) => instance.stop()));
      await rm(file, { force: true });
      await rmdir(directory);
    });
  }
}

await main();
