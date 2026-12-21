import sharp from 'sharp';
import type { AllowedImageMime } from '@civicconnect/shared';
import { detectImageMimeFromBuffer } from './magicBytes.js';

export interface ProcessedImageResult {
  detectedMime: AllowedImageMime;
  exifPresent: boolean;
  sanitizedBuffer: Buffer;
  thumbnailBuffer: Buffer;
  width: number;
  height: number;
}

export async function validateAndSanitizeImage(inputBuffer: Buffer): Promise<ProcessedImageResult> {
  const detectedMime = detectImageMimeFromBuffer(inputBuffer);
  if (!detectedMime) {
    throw new Error('INVALID_IMAGE_MAGIC_BYTES');
  }

  const metadata = await sharp(inputBuffer).metadata();
  const exifPresent = Boolean(metadata.exif && metadata.exif.length > 0);

  // .rotate() auto-orients pixels based on EXIF orientation; omitting .withMetadata() strips all EXIF/GPS tags
  const sanitized = await sharp(inputBuffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });

  const thumbnailBuffer = await sharp(inputBuffer)
    .rotate()
    .resize({ width: 400, height: 400, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();

  return {
    detectedMime,
    exifPresent,
    sanitizedBuffer: sanitized.data,
    thumbnailBuffer,
    width: sanitized.info.width,
    height: sanitized.info.height,
  };
}
