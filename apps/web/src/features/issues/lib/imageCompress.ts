import type { AllowedImageMime } from '@civicconnect/shared';

export interface CompressedPhotoResult {
  blob: Blob;
  contentType: AllowedImageMime;
  originalSize: number;
  compressedSize: number;
}

function normalizeAllowedMime(mime: string): AllowedImageMime {
  if (mime === 'image/png' || mime === 'image/webp' || mime === 'image/jpeg') {
    return mime;
  }
  return 'image/jpeg';
}

export async function compressIssueImage(file: File): Promise<CompressedPhotoResult> {
  const fallbackMime = normalizeAllowedMime(file.type);

  // Skip canvas re-encoding when Canvas 2D / ImageBitmap is unavailable (e.g. jsdom tests)
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return {
      blob: file,
      contentType: fallbackMime,
      originalSize: file.size,
      compressedSize: file.size,
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
    const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        contentType: fallbackMime,
        originalSize: file.size,
        compressedSize: file.size,
      };
    }

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    const webpBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), 'image/webp', 0.8);
    });
    // Canvas may return PNG when the requested encoder is unavailable.
    if (webpBlob?.type === 'image/webp' && webpBlob.size > 0 && webpBlob.size <= file.size) {
      return {
        blob: webpBlob,
        contentType: 'image/webp',
        originalSize: file.size,
        compressedSize: webpBlob.size,
      };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.82);
    });
    if (jpegBlob?.type === 'image/jpeg' && jpegBlob.size > 0 && jpegBlob.size < file.size) {
      return {
        blob: jpegBlob,
        contentType: 'image/jpeg',
        originalSize: file.size,
        compressedSize: jpegBlob.size,
      };
    }

    return {
      blob: file,
      contentType: fallbackMime,
      originalSize: file.size,
      compressedSize: file.size,
    };
  } catch {
    return {
      blob: file,
      contentType: fallbackMime,
      originalSize: file.size,
      compressedSize: file.size,
    };
  } finally {
    bitmap?.close();
  }
}
