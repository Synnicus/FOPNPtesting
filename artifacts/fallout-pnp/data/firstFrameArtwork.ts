import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';
import { firstFramePngDataUri } from './vehicleArtworkExtrusion';

const firstFrameCache = new Map<string, Promise<string | null>>();
const GIF_DATA_URI = /^data:image\/gif;base64,/i;
const GIF_FILE_SUFFIX = /\.gif(?:$|[?#])/i;
const GIF_SIGNATURE = [0x47, 0x49, 0x46, 0x38];
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_CACHE_SIZE = 32;

export function isAnimatedGifArtwork(uri: string): boolean {
  return GIF_DATA_URI.test(uri) || GIF_FILE_SUFFIX.test(uri) || /^blob:/i.test(uri);
}

function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += BASE64[first >> 2];
    output += BASE64[((first & 3) << 4) | ((second ?? 0) >> 4)];
    output += second === undefined ? '=' : BASE64[((second & 15) << 2) | ((third ?? 0) >> 6)];
    output += third === undefined ? '=' : BASE64[third & 63];
  }
  return output;
}

function isGifBytes(bytes: Uint8Array): boolean {
  return GIF_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

async function readGifDataUri(uri: string): Promise<string | null> {
  if (GIF_DATA_URI.test(uri)) return uri;
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return isGifBytes(bytes) ? `data:image/gif;base64,${bytesToBase64(bytes)}` : null;
  }
  const base64 = await new ExpoFile(uri).base64();
  return `data:image/gif;base64,${base64}`;
}

async function createFirstFrame(uri: string): Promise<string | null> {
  try {
    const gifDataUri = await readGifDataUri(uri);
    return gifDataUri ? firstFramePngDataUri(gifDataUri) : uri;
  } catch {
    return null;
  }
}

/** Resolves GIF artwork to a cached PNG of frame one; other image sources pass through. */
export function firstFrameArtworkUri(uri: string | number): Promise<string | number | null> {
  if (typeof uri !== 'string' || !isAnimatedGifArtwork(uri)) return Promise.resolve(uri);
  const cached = firstFrameCache.get(uri);
  if (cached) return cached;
  const result = createFirstFrame(uri);
  firstFrameCache.set(uri, result);
  if (firstFrameCache.size > MAX_CACHE_SIZE) {
    const oldest = firstFrameCache.keys().next().value;
    if (oldest !== undefined) firstFrameCache.delete(oldest);
  }
  return result;
}
