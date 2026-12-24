import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface ObjectStorageAdapter {
  readonly isLocalMemory: boolean;
  createPresignedPutUrl(options: {
    objectKey: string;
    contentType: string;
    expiresInSeconds: number;
  }): Promise<string>;
  putObject(objectKey: string, body: Buffer, contentType: string): Promise<void>;
  getObject(objectKey: string): Promise<{ body: Buffer; contentType: string } | null>;
  deleteObject(objectKey: string): Promise<void>;
  getPublicUrl(objectKey: string): string;
}

export function createS3StorageAdapter(config: {
  endpoint?: string | undefined;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string | undefined;
  forcePathStyle: boolean;
}): ObjectStorageAdapter {
  const client = new S3Client({
    // The browser supplies the PUT body after signing, so its checksum is unknown here.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const base = config.publicBaseUrl?.replace(/\/+$/, '');

  return {
    isLocalMemory: false,

    async createPresignedPutUrl({ objectKey, contentType, expiresInSeconds }) {
      const cmd = new PutObjectCommand({
        Bucket: config.bucket,
        Key: objectKey,
        ContentType: contentType,
      });
      return getSignedUrl(client, cmd, { expiresIn: expiresInSeconds });
    },

    async putObject(objectKey, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: objectKey,
          Body: body,
          ContentType: contentType,
        }),
      );
    },

    async getObject(objectKey) {
      try {
        const res = await client.send(
          new GetObjectCommand({
            Bucket: config.bucket,
            Key: objectKey,
          }),
        );
        if (!res.Body) return null;
        const bytes = await res.Body.transformToByteArray();
        return {
          body: Buffer.from(bytes),
          contentType: res.ContentType ?? 'application/octet-stream',
        };
      } catch {
        return null;
      }
    },

    async deleteObject(objectKey) {
      await client.send(
        new DeleteObjectCommand({
          Bucket: config.bucket,
          Key: objectKey,
        }),
      );
    },

    getPublicUrl(objectKey) {
      return base ? `${base}/${objectKey}` : `/api/v1/uploads/objects/${objectKey}`;
    },
  };
}

export function signLocalPutParams(
  secret: string,
  objectKey: string,
  contentType: string,
  exp: number,
): string {
  return createHmac('sha256', secret)
    .update(`${objectKey}:${contentType}:${exp}`)
    .digest('base64url');
}

export function verifyLocalPutParams(
  secret: string,
  objectKey: string,
  contentType: string,
  exp: number,
  sig: string,
): boolean {
  if (Date.now() > exp) return false;
  const expected = signLocalPutParams(secret, objectKey, contentType, exp);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createMemoryStorageAdapter(signingSecret: string): ObjectStorageAdapter {
  const store = new Map<string, { body: Buffer; contentType: string }>();

  return {
    isLocalMemory: true,

    createPresignedPutUrl({ objectKey, contentType, expiresInSeconds }) {
      const exp = Date.now() + expiresInSeconds * 1000;
      const sig = signLocalPutParams(signingSecret, objectKey, contentType, exp);
      const url = `/api/v1/uploads/direct?key=${encodeURIComponent(objectKey)}&ct=${encodeURIComponent(contentType)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
      return Promise.resolve(url);
    },

    putObject(objectKey, body, contentType) {
      store.set(objectKey, { body: Buffer.from(body), contentType });
      return Promise.resolve();
    },

    getObject(objectKey) {
      const entry = store.get(objectKey);
      return Promise.resolve(entry ?? null);
    },

    deleteObject(objectKey) {
      store.delete(objectKey);
      return Promise.resolve();
    },

    getPublicUrl(objectKey) {
      return `/api/v1/uploads/objects/${objectKey}`;
    },
  };
}
