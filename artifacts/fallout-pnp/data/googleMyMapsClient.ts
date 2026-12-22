import { unzipSync, strFromU8 } from 'fflate';
import type { GoogleMyMapData } from '@/context/types';
import { MAX_GOOGLE_ICON_URI_LENGTH, parseKml } from '@/data/googleMyMaps';
import { computeRegionBounds } from '@/data/mapTiles';
import { optionalApiBase } from '@/data/optionalApi';

export type ParsedGoogleMap = ReturnType<typeof parseKml>;

function apiBase(): string {
  return optionalApiBase() ?? '';
}

const CORS_PROXY = 'https://corsproxy.io/?url=';
const MAX_KML_CHARS = 15_000_000;

function googleKmlUrl(mid: string): string {
  return `https://www.google.com/maps/d/kml?mid=${encodeURIComponent(mid)}&forcekml=1`;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_KML_CHARS) throw new Error('Map data is too large.');
  return text;
}

/** Fetch KML via the API server, falling back to a public CORS proxy when it is unavailable. */
export async function fetchMyMapsKml(mid: string): Promise<string> {
  let apiError = 'API server unavailable';
  const base = apiBase();
  if (base) {
    try {
      const kml = await fetchText(`${base}/api/maps/fetch-mymaps?mid=${encodeURIComponent(mid)}`);
      if (kml.includes('<kml')) return kml;
      apiError = 'API server returned unexpected data';
    } catch (cause) {
      apiError = cause instanceof Error ? cause.message : apiError;
    }
  }
  try {
    const kml = await fetchText(`${CORS_PROXY}${encodeURIComponent(googleKmlUrl(mid))}`);
    if (kml.includes('<kml')) return kml;
  } catch { /* fall through */ }
  throw new Error(`Could not download the map (${apiError}). Make sure it is shared as "Anyone with the link".`);
}

/** Read KML text from a .kml or .kmz (zip) file's bytes. */
export function kmlFromBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes);
    const name = Object.keys(files).find(n => n.toLowerCase() === 'doc.kml')
      ?? Object.keys(files).find(n => n.toLowerCase().endsWith('.kml'));
    if (!name) throw new Error('The KMZ file has no KML document.');
    return strFromU8(files[name]);
  }
  return strFromU8(bytes);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function fetchIconDataUri(href: string): Promise<string | undefined> {
  const base = apiBase();
  const urls = [
    ...(base ? [`${base}/api/maps/fetch-icon?url=${encodeURIComponent(href)}`] : []),
    `${CORS_PROXY}${encodeURIComponent(href)}`,
    href,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      const type = (res.headers.get('content-type') ?? '').split(';')[0];
      if (!res.ok || !/^image\/(png|jpeg|webp)$/.test(type)) continue;
      const dataUri = `data:${type};base64,${toBase64(new Uint8Array(await res.arrayBuffer()))}`;
      if (dataUri.length <= MAX_GOOGLE_ICON_URI_LENGTH) return dataUri;
    } catch { /* try next */ }
  }
  return undefined;
}

/** Cache every referenced icon image as a data URI so the map works offline. */
export async function cacheIcons(parsed: ParsedGoogleMap): Promise<ParsedGoogleMap> {
  const icons = await Promise.all(parsed.icons.map(async icon => {
    if (!icon.href || !/^https:\/\//.test(icon.href)) return icon;
    const imageDataUri = await fetchIconDataUri(icon.href);
    return imageDataUri ? { ...icon, imageDataUri } : icon;
  }));
  return { ...parsed, icons };
}

export async function importFromMid(mid: string): Promise<ParsedGoogleMap> {
  const parsed = parseKml(await fetchMyMapsKml(mid));
  if (!parsed.placemarks.length) throw new Error('The map contains no pins, lines or shapes.');
  return cacheIcons(parsed);
}

export async function importFromFileBytes(bytes: Uint8Array): Promise<ParsedGoogleMap> {
  const parsed = parseKml(kmlFromBytes(bytes));
  if (!parsed.placemarks.length) throw new Error('The file contains no pins, lines or shapes.');
  return cacheIcons(parsed);
}

export function toMapData(
  parsed: ParsedGoogleMap,
  source: { mid?: string; sourceUrl?: string },
  syncedAt: number,
): GoogleMyMapData {
  const { name: _n, description: _d, ...rest } = parsed;
  return { ...rest, ...source, syncedAt, visibility: {}, region: { bounds: computeRegionBounds(rest) } };
}
