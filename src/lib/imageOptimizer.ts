// Client-side raster image -> WebP converter for minimal storage & mobile bandwidth

export type ImageUploadPreset =
  | 'avatar'
  | 'cover'
  | 'story'
  | 'post'
  | 'message'
  | 'default';

interface PresetSpec {
  maxWidth: number;
  maxHeight: number;
  quality: number;
  fallbackQuality: number;
}

const PRESET_SPECS: Record<ImageUploadPreset, PresetSpec> = {
  avatar: { maxWidth: 512, maxHeight: 512, quality: 0.8, fallbackQuality: 0.66 },
  cover: { maxWidth: 1440, maxHeight: 900, quality: 0.8, fallbackQuality: 0.66 },
  story: { maxWidth: 1080, maxHeight: 1920, quality: 0.78, fallbackQuality: 0.64 },
  post: { maxWidth: 1280, maxHeight: 1600, quality: 0.78, fallbackQuality: 0.64 },
  message: { maxWidth: 1280, maxHeight: 1600, quality: 0.76, fallbackQuality: 0.62 },
  default: { maxWidth: 1280, maxHeight: 1280, quality: 0.78, fallbackQuality: 0.64 },
};

export function presetForFolder(folder: string): ImageUploadPreset {
  const f = folder.toLowerCase();
  if (f.includes('avatar')) return 'avatar';
  if (f.includes('cover')) return 'cover';
  if (f.includes('stor')) return 'story';
  if (f.includes('message')) return 'message';
  if (f.includes('post') || f.includes('lost')) return 'post';
  return 'default';
}

function replaceExtensionWithWebp(name: string): string {
  const clean = (name || 'image').trim();
  const base = clean.replace(/\.[^/.]+$/, '') || 'image';
  return `${base}.webp`;
}

function computeTargetDimensions(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: 1, height: 1 };
  const scale = Math.min(1, maxW / srcW, maxH / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

function canvasToWebpBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.type === 'image/webp') {
            resolve(blob);
          } else {
            resolve(null);
          }
        },
        'image/webp',
        quality,
      );
    } catch {
      resolve(null);
    }
  });
}

async function decodeImageSource(
  file: File,
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Converts raster images to resized, compressed WebP files before upload.
 * Preserves non-image files, animated GIFs, and SVGs untouched.
 * Falls back cleanly to the original file if WebP encoding isn't supported.
 */
export async function convertImageToWebp(
  file: File,
  preset: ImageUploadPreset = 'default',
): Promise<File> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return file;
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/')) return file;
  // Preserve animated GIFs and vector SVGs as-is
  if (mime === 'image/gif' || mime === 'image/svg+xml') return file;

  const spec = PRESET_SPECS[preset];
  let source: Awaited<ReturnType<typeof decodeImageSource>> | null = null;

  try {
    source = await decodeImageSource(file);
    const { width, height } = computeTargetDimensions(
      source.width,
      source.height,
      spec.maxWidth,
      spec.maxHeight,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    source.draw(ctx, width, height);

    let webpBlob = await canvasToWebpBlob(canvas, spec.quality);
    if (!webpBlob) return file;

    // If still larger than original (e.g. already tightly compressed), try lower quality once
    if (webpBlob.size >= file.size) {
      const smallerBlob = await canvasToWebpBlob(canvas, spec.fallbackQuality);
      if (smallerBlob && smallerBlob.size < webpBlob.size) {
        webpBlob = smallerBlob;
      }
      // If source was already WebP and smaller than re-encoded result, keep original
      if (mime === 'image/webp' && file.size <= webpBlob.size) {
        return file;
      }
    }

    return new File([webpBlob], replaceExtensionWithWebp(file.name), {
      type: 'image/webp',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    source?.cleanup();
  }
}
