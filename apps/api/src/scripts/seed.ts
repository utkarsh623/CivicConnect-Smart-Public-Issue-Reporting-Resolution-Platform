import 'dotenv/config';
import { loadEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { connectMongo, disconnectMongo } from '../lib/mongo.js';
import { seedIndiaGeoAndDemoAuthorities } from './seedService.js';

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Seed script cannot run in production');
  }

  await connectMongo(env.MONGO_URI);
  try {
    const summary = await seedIndiaGeoAndDemoAuthorities({
      includeDemoUsers: true,
      nodeEnv: env.NODE_ENV,
    });
    logger.info({ summary }, 'Non-production seed completed');
  } finally {
    await disconnectMongo();
  }
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Seed failed');
  process.exit(1);
});
