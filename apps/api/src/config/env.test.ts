import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('API env config validation', () => {
  const validEnv = {
    NODE_ENV: 'test',
    API_PORT: '4100',
    APP_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'warn',
    CORS_ORIGINS: 'http://localhost:5173, https://civicconnect.example.in',
    TRUST_PROXY: '1',
    MONGO_URI: 'mongodb://127.0.0.1:27017/civicconnect',
    REDIS_URL: 'redis://127.0.0.1:6379',
    JWT_ACCESS_SECRET: 'access-secret-must-be-at-least-32-chars!!',
    JWT_REFRESH_SECRET: 'refresh-secret-must-be-at-least-32-chars!',
    CSRF_SECRET: 'csrf-secret-must-be-at-least-32-chars!!!!',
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

  it('uses the platform port and serves the web build only when explicitly enabled', () => {
    expect(loadEnv(validEnv).SERVE_WEB).toBeUndefined();
    expect(loadEnv({ ...validEnv, SERVE_WEB: 'false' }).SERVE_WEB).toBe(false);
    expect(
      loadEnv({ ...validEnv, API_PORT: undefined, PORT: '10000', SERVE_WEB: 'true' }),
    ).toMatchObject({ API_PORT: 10000, SERVE_WEB: true });
  });

  it('fails fast when MONGO_URI is missing or invalid', () => {
    expect(() => loadEnv({ ...validEnv, MONGO_URI: undefined })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnv({ ...validEnv, MONGO_URI: 'postgres://localhost/db' })).toThrow(
      /MONGO_URI/,
    );
  });

  it('fails fast when REDIS_URL, API_PORT, or auth secrets are invalid', () => {
    expect(() => loadEnv({ ...validEnv, REDIS_URL: 'http://localhost:6379' })).toThrow(/REDIS_URL/);
    expect(() => loadEnv({ ...validEnv, API_PORT: '99999' })).toThrow(/API_PORT/);
    expect(() => loadEnv({ ...validEnv, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...validEnv, CSRF_SECRET: undefined })).toThrow(/CSRF_SECRET/);
  });

  it('rejects shared and sample production signing keys without exposing values', () => {
    const production = { ...validEnv, NODE_ENV: 'production' };
    expect(loadEnv(production).NODE_ENV).toBe('production');
    for (const value of [
      validEnv.JWT_ACCESS_SECRET,
      'replace-with-local-dev-csrf-secret-min-32-chars',
      ' '.repeat(32),
    ]) {
      const parse = () => loadEnv({ ...production, CSRF_SECRET: value });
      expect(parse).toThrow(/CSRF_SECRET/);
      expect(parse).not.toThrow(value);
    }
  });

  it('parses optional S3 config and rejects invalid S3 URLs', () => {
    const withEmptyS3 = loadEnv({
      ...validEnv,
      S3_ENDPOINT: '',
      S3_ACCESS_KEY_ID: '',
      S3_PUBLIC_BASE_URL: '',
    });
    expect(withEmptyS3.S3_ENDPOINT).toBeUndefined();
    expect(withEmptyS3.S3_BUCKET).toBe('civicconnect-media');

    expect(() => loadEnv({ ...validEnv, S3_ENDPOINT: 'not-a-url' })).toThrow(/S3_ENDPOINT/);
    expect(() => loadEnv({ ...validEnv, S3_ENDPOINT: 'https://objects.example.invalid' })).toThrow(
      /S3_ACCESS_KEY_ID.*S3_SECRET_ACCESS_KEY/,
    );
    expect(
      loadEnv({
        ...validEnv,
        S3_ENDPOINT: 'https://objects.example.invalid',
        S3_ACCESS_KEY_ID: 'test-key',
        S3_SECRET_ACCESS_KEY: 'test-secret',
      }).S3_PUBLIC_BASE_URL,
    ).toBeUndefined();
  });

  it('requires a Turnstile secret when enabled and accepts an empty optional security contact', () => {
    expect(() =>
      loadEnv({ ...validEnv, CAPTCHA_PROVIDER: 'turnstile', CAPTCHA_SECRET_KEY: '  ' }),
    ).toThrow(/CAPTCHA_SECRET_KEY/);
    expect(
      loadEnv({ ...validEnv, CAPTCHA_PROVIDER: 'turnstile', CAPTCHA_SECRET_KEY: 'test-secret' })
        .CAPTCHA_SECRET_KEY,
    ).toBe('test-secret');
    expect(
      loadEnv({ ...validEnv, SECURITY_CONTACT_EMAIL: '' }).SECURITY_CONTACT_EMAIL,
    ).toBeUndefined();
  });
});
