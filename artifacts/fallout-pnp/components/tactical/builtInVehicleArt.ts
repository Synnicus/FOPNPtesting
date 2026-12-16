import { useEffect, useState } from 'react';
import { Asset } from 'expo-asset';
import {
  composeVehicleSilhouetteArtwork,
  decodeVehicleArtworkDataUri,
  rgbaArtworkToPngDataUri,
  type RgbaArtwork,
} from '@/data/vehicleArtworkExtrusion';
import { VEHICLE_ART_VIEWS, vehicleTokenArtSetFor, type VehicleArtView } from '@/data/vehicleTokenArt';
import { readBoardAssetBase64 } from './boardAssets';

export interface BuiltInVehicleArt {
  views: Record<VehicleArtView, RgbaArtwork>;
  /** PNG data URI of the top view for 2D tokens. */
  topDataUri: string;
}

const cache = new Map<string, Promise<BuiltInVehicleArt | null>>();
const loaded = new Map<string, BuiltInVehicleArt>();
const listeners = new Set<() => void>();

async function readLayer(source: number): Promise<RgbaArtwork> {
  const asset = Asset.fromModule(source);
  await asset.downloadAsync();
  const base64 = await readBoardAssetBase64(asset.localUri ?? asset.uri);
  const artwork = decodeVehicleArtworkDataUri(`data:image/png;base64,${base64}`);
  if (!artwork) throw new Error('Built-in vehicle art layer could not be decoded.');
  return artwork;
}

/** Loads and composes every view of a built-in vehicle's bundled art; null when it has none. */
export function loadBuiltInVehicleArt(vehicleId: string | undefined): Promise<BuiltInVehicleArt | null> {
  const set = vehicleTokenArtSetFor(vehicleId);
  if (!vehicleId || !set) return Promise.resolve(null);
  let pending = cache.get(vehicleId);
  if (!pending) {
    pending = (async () => {
      const entries = await Promise.all(VEHICLE_ART_VIEWS.map(async view => {
        const [fill, lines] = await Promise.all([readLayer(set[view].fillMask), readLayer(set[view].lineArt)]);
        const composed = composeVehicleSilhouetteArtwork(fill, lines);
        if (!composed) throw new Error(`Built-in ${view} art layers do not match.`);
        return [view, composed] as const;
      }));
      const views = Object.fromEntries(entries) as Record<VehicleArtView, RgbaArtwork>;
      const art = { views, topDataUri: rgbaArtworkToPngDataUri(views.top) };
      loaded.set(vehicleId, art);
      listeners.forEach(listener => listener());
      return art;
    })().catch(error => {
      cache.delete(vehicleId);
      console.warn(`Built-in vehicle art failed for ${vehicleId}:`, error);
      return null;
    });
    cache.set(vehicleId, pending);
  }
  return pending;
}

/** Built-in vehicles only; copies and custom vehicles keep their own artwork. */
export function builtInVehicleArtId(vehicle: { id: string; isCustom?: boolean } | undefined): string | undefined {
  return vehicle && !vehicle.isCustom && vehicleTokenArtSetFor(vehicle.id) ? vehicle.id : undefined;
}

export function builtInVehicleTopUri(vehicleId: string | undefined): string | undefined {
  return vehicleId ? loaded.get(vehicleId)?.topDataUri : undefined;
}

/** Starts loading art for the given vehicle ids and re-renders when each finishes. */
export function useBuiltInVehicleArtLoading(vehicleIds: readonly (string | undefined)[]): void {
  const [, setVersion] = useState(0);
  const key = [...new Set(vehicleIds.filter((id): id is string => !!id))].sort().join('|');
  useEffect(() => {
    const listener = () => setVersion(version => version + 1);
    listeners.add(listener);
    for (const id of key ? key.split('|') : []) void loadBuiltInVehicleArt(id);
    return () => { listeners.delete(listener); };
  }, [key]);
}
