import { Platform } from 'react-native';
import type { GoogleMapGeoBounds, GoogleMapMosaic } from '@/context/types';
import {
  type ImageryLayer, type MosaicPlan, TILE_SIZE, planMosaic, tileDirectUrl, tileProxyUrl,
} from '@/data/mapTiles';
import { optionalApiBase } from '@/data/optionalApi';

const CORS_PROXY = 'https://corsproxy.io/?url=';

export function mapApiBase(): string {
  return optionalApiBase() ?? '';
}

export const canCacheImagery = () => Platform.OS === 'web' && typeof document !== 'undefined';

function loadTile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A map tile could not be downloaded.'));
    img.src = url;
  });
}

/** Download one layer's tiles through the API server and stitch them on an offscreen canvas. */
async function stitchLayer(plan: MosaicPlan, layer: ImageryLayer): Promise<string> {
  const cols = plan.x1 - plan.x0 + 1;
  const rows = plan.y1 - plan.y0 + 1;
  const canvas = document.createElement('canvas');
  canvas.width = cols * TILE_SIZE;
  canvas.height = rows * TILE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  const jobs: Array<() => Promise<void>> = [];
  const apiBase = mapApiBase();
  for (let y = plan.y0; y <= plan.y1; y += 1) for (let x = plan.x0; x <= plan.x1; x += 1) {
    jobs.push(async () => {
      const directUrl = tileDirectUrl(layer, plan.z, x, y);
      const urls = [
        ...(apiBase ? [tileProxyUrl(apiBase, layer, plan.z, x, y)] : []),
        `${CORS_PROXY}${encodeURIComponent(directUrl)}`,
      ];
      let img: HTMLImageElement | undefined;
      for (const url of urls) {
        try {
          img = await loadTile(url);
          break;
        } catch { /* try the next offline-compatible source */ }
      }
      if (!img) throw new Error('Map imagery is currently unavailable.');
      ctx.drawImage(img, (x - plan.x0) * TILE_SIZE, (y - plan.y0) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    });
  }
  // A small worker pool keeps the tile server from rate-limiting us.
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < jobs.length) await jobs[next++]();
  }));
  return canvas.toDataURL('image/jpeg', 0.7);
}

/** Cache both Street and Satellite imagery covering `bounds` at the highest zoom that fits the tile budget. */
export async function captureMosaic(bounds: GoogleMapGeoBounds): Promise<GoogleMapMosaic> {
  if (!canCacheImagery()) throw new Error('Offline imagery caching is available in the web app.');
  const plan = planMosaic(bounds);
  const [map, sat] = await Promise.all([stitchLayer(plan, 'map'), stitchLayer(plan, 'sat')]);
  return { ...plan, map, sat, cachedAt: Date.now() };
}
