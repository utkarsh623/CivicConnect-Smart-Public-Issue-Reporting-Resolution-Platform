import mongoose from 'mongoose';
import type { DependencyState } from '@civicconnect/shared';
import { logger } from './logger.js';

export async function connectMongo(uri: string): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });
  logger.info('Connected to MongoDB');
}

export async function pingMongo(): Promise<DependencyState> {
  try {
    if (
      mongoose.connection.readyState !== mongoose.ConnectionStates.connected ||
      !mongoose.connection.db
    ) {
      return 'down';
    }
    await mongoose.connection.db.admin().ping();
    return 'up';
  } catch {
    return 'down';
  }
}

export async function disconnectMongo(): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}
