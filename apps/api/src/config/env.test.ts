import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('API env config validation', () => {
  const validEnv = {
    NODE_ENV: 'test',
    API_PORT: '4100',
    LOG_LEVEL: 'warn',
    CORS_ORIGINS: 'http://localhost:5173, https://civicconnect.example.in',
    TRUST_PROXY: '1',
    MONGO_URI: 'mongodb://127.0.0.1:27017/civicconnect',
    REDIS_URL: 'redis://127.0.0.1:6379',
  };

  it('parses valid environment config and splits CORS_ORIGINS', () => {
    const parsed = loadEnv(validEnv);
    expect(parsed.API_PORT).toBe(4100);
    expect(parsed.TRUST_PROXY).toBe(1);
    expect(parsed.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'https://civicconnect.example.in',
    ]);
  });

  it('fails fast when MONGO_URI is missing or invalid', () => {
    expect(() => loadEnv({ ...validEnv, MONGO_URI: undefined })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnv({ ...validEnv, MONGO_URI: 'postgres://localhost/db' })).toThrow(
      /MONGO_URI/,
    );
  });

  it('fails fast when REDIS_URL or API_PORT is invalid', () => {
    expect(() => loadEnv({ ...validEnv, REDIS_URL: 'http://localhost:6379' })).toThrow(/REDIS_URL/);
    expect(() => loadEnv({ ...validEnv, API_PORT: '99999' })).toThrow(/API_PORT/);
  });
});
