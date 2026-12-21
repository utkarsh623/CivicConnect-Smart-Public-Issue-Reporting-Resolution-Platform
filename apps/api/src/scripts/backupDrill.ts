import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { IssueModel } from '../modules/issues/issue.model.js';
import { seedSyntheticIssues } from './seedIssuesService.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';

/**
 * Automated backup & restore verification drill against an ephemeral MongoMemoryServer.
 * Measures logical export + restore duration (RTO) and asserts document count parity.
 */
async function main(): Promise<void> {
  const sourceMongo = await MongoMemoryServer.create();
  await connectMongo(sourceMongo.getUri());
  await seedIndiaGeoAndDemoAuthorities({ nodeEnv: 'test' });
  await seedSyntheticIssues({ nodeEnv: 'test', count: 250 });

  const backupStarted = performance.now();
  const snapshot = await IssueModel.find({}).lean().exec();
  const backupDurationMs = Math.round(performance.now() - backupStarted);
  await disconnectMongo();

  const restoreMongo = await MongoMemoryServer.create();
  await connectMongo(restoreMongo.getUri());
  const restoreStarted = performance.now();
  await IssueModel.insertMany(snapshot, { ordered: false });
  const restoredCount = await IssueModel.countDocuments({}).exec();
  const restoreDurationMs = Math.round(performance.now() - restoreStarted);

  console.log(
    JSON.stringify(
      {
        backedUpDocs: snapshot.length,
        restoredDocs: restoredCount,
        parityVerified: snapshot.length === restoredCount,
        backupDurationMs,
        restoreDurationMs,
      },
      null,
      2,
    ),
  );

  await disconnectMongo();
  await Promise.all([sourceMongo.stop(), restoreMongo.stop()]);
  if (snapshot.length !== restoredCount) process.exit(1);
}

void main();
