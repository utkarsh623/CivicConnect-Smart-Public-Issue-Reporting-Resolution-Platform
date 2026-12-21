import 'dotenv/config';
import { loadEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { seedSyntheticIssues } from './seedIssuesService.js';

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Synthetic issue seed cannot run in production');
  }

  const requestedCount = Number(process.argv[2] ?? 10_000);
  const count =
    Number.isFinite(requestedCount) && requestedCount > 0 ? Math.floor(requestedCount) : 10_000;

  await connectMongo(env.MONGO_URI);
  try {
    const result = await seedSyntheticIssues({ count, nodeEnv: env.NODE_ENV });
    logger.info({ result }, 'Synthetic issue benchmark seed completed');
  } finally {
    await disconnectMongo();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Issue seed failed');
  process.exit(1);
});
