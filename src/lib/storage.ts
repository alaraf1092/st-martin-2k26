import { supabase } from './supabase';
import { uuid } from './utils';

export type Bucket = 'avatars' | 'payment-proofs' | 'receipts' | 'documents' | 'memories';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BYTES: Record<Bucket, number> = {
  avatars: 2 * 1024 * 1024, 'payment-proofs': 5 * 1024 * 1024, receipts: 10 * 1024 * 1024,
  documents: 10 * 1024 * 1024, memories: 5 * 1024 * 1024,
};

/** Downscale and re-encode images in the browser to stay inside free-tier storage. */
export async function compressImage(file: File, maxSide = 1600, quality = 0.82, type: 'image/jpeg' | 'image/webp' = 'image/jpeg'): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not process image'))), type, quality));
  return { blob, width, height };
}

export interface Uploaded { path: string; size: number; mime: string; width?: number; height?: number; name: string }

/** Uploads into <tour>/<member>/<uuid>.<ext>, which the storage RLS policies require. */
export async function uploadFile(bucket: Bucket, tourId: string, memberId: string, file: File, opts: { maxSide?: number; targetKb?: number } = {}): Promise<Uploaded> {
  if (!ALLOWED.includes(file.type)) throw new Error('Use a JPG, PNG, WebP image or a PDF.');
  let body: Blob = file;
  let mime = file.type;
  let width: number | undefined;
  let height: number | undefined;
  if (file.type.startsWith('image/')) {
    let quality = 0.82;
    let res = await compressImage(file, opts.maxSide ?? 1600, quality);
    while (opts.targetKb && res.blob.size > opts.targetKb * 1024 && quality > 0.45) {
      quality -= 0.1;
      res = await compressImage(file, opts.maxSide ?? 1600, quality);
    }
    body = res.blob; mime = 'image/jpeg'; width = res.width; height = res.height;
  }
  if (body.size > MAX_BYTES[bucket]) throw new Error(`File is too large (max ${Math.round(MAX_BYTES[bucket] / 1048576)} MB).`);
  const ext = mime === 'application/pdf' ? 'pdf' : 'jpg';
  const path = `${tourId}/${memberId}/${uuid()}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: mime, upsert: false, cacheControl: '3600' });
  if (error) throw error;
  return { path, size: body.size, mime, width, height, name: file.name.slice(0, 180) };
}

const cache = new Map<string, { url: string; exp: number }>();

/** Time-limited signed URL (default 10 minutes), cached in memory only. */
export async function signedUrl(bucket: Bucket, path: string, seconds = 600): Promise<string> {
  const key = `${bucket}/${path}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now() + 30_000) return hit.url;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, seconds);
  if (error || !data) throw error ?? new Error('Could not open file');
  cache.set(key, { url: data.signedUrl, exp: Date.now() + seconds * 1000 });
  return data.signedUrl;
}
