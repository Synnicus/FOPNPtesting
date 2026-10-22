import type { CampaignMap } from '@/context/types';

const MAX_EXPORT_DIMENSION = 6000;
const MAX_EXPORT_PIXELS = 18_000_000;

export function campaignMapPngOutputSize(
  map: Pick<CampaignMap, 'imageWidth' | 'imageHeight'>,
  detectedSize?: { width: number; height: number } | null,
) {
  const sourceWidth = map.imageWidth ?? detectedSize?.width ?? 1600;
  const sourceHeight = map.imageHeight ?? detectedSize?.height ?? 1000;
  const scale = Math.min(
    1,
    MAX_EXPORT_DIMENSION / sourceWidth,
    MAX_EXPORT_DIMENSION / sourceHeight,
    Math.sqrt(MAX_EXPORT_PIXELS / (sourceWidth * sourceHeight)),
  );
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

export function decodeCampaignMapPngBase64(value: string): Uint8Array {
  const clean = value.replace(/^data:image\/png;base64,/i, '').replace(/\s/g, '');
  if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new Error('The map image could not be encoded.');
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((clean.length / 4) * 3 - padding);
  let out = 0;

  for (let index = 0; index < clean.length; index += 4) {
    const a = alphabet.indexOf(clean[index]);
    const b = alphabet.indexOf(clean[index + 1]);
    const c = clean[index + 2] === '=' ? 0 : alphabet.indexOf(clean[index + 2]);
    const d = clean[index + 3] === '=' ? 0 : alphabet.indexOf(clean[index + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('The map image could not be encoded.');
    const packed = (a << 18) | (b << 12) | (c << 6) | d;
    if (out < bytes.length) bytes[out++] = (packed >> 16) & 255;
    if (out < bytes.length) bytes[out++] = (packed >> 8) & 255;
    if (out < bytes.length) bytes[out++] = packed & 255;
  }
  return bytes;
}

export function campaignMapPngFilename(name: string) {
  return `${name.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'campaign-map'}.png`;
}
