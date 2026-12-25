import { randomUUID } from 'node:crypto';
import express, { Router, type Request, type RequestHandler, type Response } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import {
  MAX_UPLOAD_BYTES,
  signUploadSchema,
  verifyUploadSchema,
  type AllowedImageMime,
  type SignUploadInput,
  type VerifyUploadInput,
} from '@civicconnect/shared';
import { AppError, badRequest, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import type { MetricsBundle } from '../../lib/metrics.js';
import { requirePolicy } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { validateAndSanitizeImage } from './imageProcessor.js';
import { verifyLocalPutParams, type ObjectStorageAdapter } from './storage.adapter.js';

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function createUploadRouter(options: {
  requireAuth: RequestHandler;
  storage: ObjectStorageAdapter;
  signingSecret: string;
  uploadLimiter: RateLimitRequestHandler;
  metrics?: MetricsBundle | undefined;
}): Router {
  const router = Router();
  const { requireAuth, storage, signingSecret, uploadLimiter, metrics } = options;

  router.post(
    '/sign',
    uploadLimiter,
    requireAuth,
    requirePolicy('issue:create'),
    validateRequest({ body: signUploadSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const body = (res.locals.validated as { body: SignUploadInput }).body;
      const year = new Date().getUTCFullYear();
      const ext = MIME_TO_EXT[body.contentType];
      const objectKey = `pending/issues/${year}/${req.authUser.id}/${randomUUID()}.${ext}`;
      const expiresInSeconds = 300;

      const uploadUrl = await storage.createPresignedPutUrl({
        objectKey,
        contentType: body.contentType,
        expiresInSeconds,
      });

      res.status(200).json({
        ok: true,
        objectKey,
        uploadUrl,
        method: 'PUT',
        headers: { 'Content-Type': body.contentType },
        expiresInSeconds,
      });
    },
  );

  // Local dev / test direct upload endpoint when S3 bucket is not attached
  if (storage.isLocalMemory) {
    router.put(
      '/direct',
      express.raw({ type: '*/*', limit: `${MAX_UPLOAD_BYTES}b` }),
      async (req: Request, res: Response) => {
        const key = typeof req.query.key === 'string' ? req.query.key : '';
        const ct = typeof req.query.ct === 'string' ? req.query.ct : '';
        const exp = Number(req.query.exp);
        const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

        if (!key || !ct || !Number.isFinite(exp) || !sig) {
          throw badRequest('Missing signed upload parameters');
        }
        if (!verifyLocalPutParams(signingSecret, key, ct, exp, sig)) {
          metrics?.uploadFailuresTotal.inc({ reason: 'bad_signature' });
          throw forbidden('Invalid or expired signed upload URL', 'UPLOAD_SIGNATURE_INVALID');
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          throw badRequest('Empty upload payload');
        }
        if (req.body.length > MAX_UPLOAD_BYTES) {
          throw badRequest('Uploaded file exceeds 5 MB limit');
        }

        await storage.putObject(key, req.body, ct);
        res.status(200).json({ ok: true, objectKey: key });
      },
    );
  }

  router.get('/objects/{*objectKey}', async (req: Request, res: Response) => {
    const rawParam = (req.params as { objectKey?: string | string[] }).objectKey;
    const objectKey = Array.isArray(rawParam) ? rawParam.join('/') : (rawParam ?? '');
    if (!/^issues\/\d{4}\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+(?:\.thumb)?\.webp$/.test(objectKey)) {
      throw notFound('Image not found');
    }
    const item = await storage.getObject(objectKey);
    if (!item || item.contentType !== 'image/webp') throw notFound('Image not found');
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.status(200).send(item.body);
  });

  router.post(
    '/verify',
    uploadLimiter,
    requireAuth,
    requirePolicy('issue:create'),
    validateRequest({ body: verifyUploadSchema }),
    async (req: Request, res: Response) => {
      if (!req.authUser) throw unauthorized();
      const { objectKey } = (res.locals.validated as { body: VerifyUploadInput }).body;

      // Ensure objectKey belongs to the authenticated user's prefix (prevents key hijacking)
      const publishedKey = objectKey.replace(/^pending\//, '');
      const segments = publishedKey.split('/');
      if (segments[0] !== 'issues' || segments[2] !== req.authUser.id) {
        metrics?.uploadFailuresTotal.inc({ reason: 'forbidden_key' });
        throw forbidden('Upload key does not belong to current user');
      }

      const rawObj = await storage.getObject(objectKey);
      if (!rawObj) {
        throw notFound('Uploaded file not found in storage');
      }
      if (rawObj.body.length > MAX_UPLOAD_BYTES) {
        metrics?.uploadFailuresTotal.inc({ reason: 'oversized' });
        await storage.deleteObject(objectKey);
        throw badRequest('File exceeds 5 MB limit');
      }

      let processed;
      try {
        processed = await validateAndSanitizeImage(rawObj.body);
      } catch {
        metrics?.uploadFailuresTotal.inc({ reason: 'invalid_magic_bytes' });
        await storage.deleteObject(objectKey);
        throw new AppError({
          statusCode: 400,
          code: 'INVALID_IMAGE_CONTENT',
          message: 'File failed magic-byte image validation',
        });
      }

      const basePrefix = publishedKey.replace(/\.[^.]+$/, '');
      const cleanKey = `${basePrefix}.webp`;
      const thumbKey = `${basePrefix}.thumb.webp`;

      await Promise.all([
        storage.putObject(cleanKey, processed.sanitizedBuffer, 'image/webp'),
        storage.putObject(thumbKey, processed.thumbnailBuffer, 'image/webp'),
      ]);

      if (cleanKey !== objectKey) {
        await storage.deleteObject(objectKey);
      }

      res.status(200).json({
        ok: true,
        image: {
          objectKey: cleanKey,
          url: storage.getPublicUrl(cleanKey),
          thumbUrl: storage.getPublicUrl(thumbKey),
          exifPresent: processed.exifPresent,
        },
      });
    },
  );

  return router;
}
