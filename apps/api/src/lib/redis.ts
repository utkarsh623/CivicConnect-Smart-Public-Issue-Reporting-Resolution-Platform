import { Redis } from 'ioredis';
import type { DependencyState } from '@civicconnect/shared';
import { logger } from './logger.js';

export function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    enableOfflineQueue: false,
    connectTimeout: 3000,
  });

  client.on('error', (err) => {
    logger.warn({ err: err.message }, 'Redis client error');
  });

  return client;
}

export async function connectRedis(client: Redis): Promise<void> {
  await client.connect();
  logger.info('Connected to Redis');
}

export async function pingRedis(client: Redis | null): Promise<DependencyState> {
  if (!client || client.status !== 'ready') {
    return 'down';
  }
  try {
    const reply = await client.ping();
    return reply === 'PONG' ? 'up' : 'down';
  } catch {
    return 'down';
  }
}

export async function disconnectRedis(client: Redis | null): Promise<void> {
  if (!client) {
    return;
  }
  try {
    if (client.status !== 'end') {
      await client.quit();
      logger.info('Disconnected from Redis');
    }
  } catch {
    client.disconnect();
  }
}
