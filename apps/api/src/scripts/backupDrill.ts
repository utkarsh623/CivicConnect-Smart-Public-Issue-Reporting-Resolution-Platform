import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
// Register even the models whose collections should be empty in this drill.
import '../modules/apiKeys/apiKey.model.js';
import '../modules/audit/auditLog.model.js';
import '../modules/auth/actionToken.model.js';
import '../modules/auth/refreshToken.model.js';
import '../modules/config/scoringConfig.model.js';
import { CommentModel } from '../modules/issues/comment.model.js';
import { communityResults, CommunityVoteModel } from '../modules/issues/community.service.js';
import '../modules/issues/counter.model.js';
import { IssueModel } from '../modules/issues/issue.model.js';
import { IssueHistoryModel } from '../modules/issues/issueHistory.model.js';
import { UpvoteModel } from '../modules/issues/upvote.model.js';
import '../modules/moderation/report.model.js';
import '../modules/notifications/notification.model.js';
import { UserModel } from '../modules/users/user.model.js';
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
    const indexes = (await collection.indexes()).sort((a, b) =>
      (a.name ?? '').localeCompare(b.name ?? ''),
    );
    result.push({ name, documents, indexes });
  }
  return result;
}

async function prepareIndexes() {
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    await model.createIndexes();
  }
}

async function seedActivity() {
  const citizen = await UserModel.findOne({ role: 'CITIZEN' }).orFail();
  const issue = await IssueModel.findOne({
    reportedBy: { $ne: citizen._id },
    status: 'SUBMITTED',
    routingStatus: 'NO_AUTHORITY_ONBOARDED',
  }).orFail();
  const link = { issueId: issue._id, userId: citizen._id };
  await CommunityVoteModel.create({
    ...link,
    _id: issue._id.toString() + '-' + citizen._id.toString(),
    vote: 'OPEN',
    observedAt: new Date(),
  });
  await UpvoteModel.create(link);
  await CommentModel.create({
    ...link,
    authorFirstName: 'Demo',
    authorRole: 'CITIZEN',
    body: 'Synthetic restore check',
  });
  await IssueHistoryModel.create({
    issueId: issue._id,
    actorId: issue.reportedBy,
    actorRole: 'CITIZEN',
    to: issue.status,
  });
  return issue._id;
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
    const issueId = await seedActivity();
    assert.equal(await IssueModel.countDocuments(), 250);
    const original = await snapshot();
    assert.deepEqual(
      original.map(({ name }) => name),
      Object.values(mongoose.models)
        .map((model) => model.collection.name)
        .sort(),
    );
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
      if (documents.length) await collection.insertMany(documents);
    }
    const result = await snapshot();
    const issue = await IssueModel.findById(issueId).orFail();
    const votes = await communityResults([issue]);
    assert.equal(votes.get(issueId.toString())?.open, 1, 'Restored citizen vote did not count');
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
