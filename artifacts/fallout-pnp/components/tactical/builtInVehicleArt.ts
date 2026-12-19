import { useEffect, useState } from 'react';
import { Asset } from 'expo-asset';
import {
  composeVehicleSilhouetteArtwork,
  decodeVehicleArtworkDataUri,
  rgbaArtworkToPngDataUri,
  type RgbaArtwork,
} from '@/data/vehicleArtworkExtrusion';
import { VEHICLE_ART_VIEWS, vehicleTokenArtSetFor, type VehicleArtView } from '@/data/vehicleTokenArt';
import { builtInVehicleCatalogId } from '@/data/vehicles';
import { readBoardAssetBase64 } from './boardAssets';
import type { VehicleProfile } from '@/context/types';

export interface BuiltInVehicleArt {
  views: Record<VehicleArtView, RgbaArtwork>;
  /** PNG data URI of the top view for 2D tokens. */
  topDataUri: string;
}

const cache = new Map<string, Promise<BuiltInVehicleArt | null>>();
const loaded = new Map<string, BuiltInVehicleArt>();
const topCache = new Map<string, Promise<string | null>>();
const topLoaded = new Map<string, string>();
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

/** Loads only the top-view art for catalog surfaces that do not need the 3D sides. */
export function loadBuiltInVehicleTopArt(vehicleId: string | undefined): Promise<string | null> {
  const set = vehicleTokenArtSetFor(vehicleId);
  if (!vehicleId || !set) return Promise.resolve(null);
  const alreadyLoaded = topLoaded.get(vehicleId) ?? loaded.get(vehicleId)?.topDataUri;
  if (alreadyLoaded) return Promise.resolve(alreadyLoaded);

  let pending = topCache.get(vehicleId);
  if (!pending) {
    pending = (async () => {
      const [fill, lines] = await Promise.all([
        readLayer(set.top.fillMask),
        readLayer(set.top.lineArt),
      ]);
      const composed = composeVehicleSilhouetteArtwork(fill, lines);
      if (!composed) throw new Error('Built-in top-view art layers do not match.');
      const dataUri = rgbaArtworkToPngDataUri(composed);
      topLoaded.set(vehicleId, dataUri);
      listeners.forEach(listener => listener());
      return dataUri;
    })().catch(error => {
      topCache.delete(vehicleId);
      console.warn(`Built-in vehicle top art failed for ${vehicleId}:`, error);
      return null;
    });
    topCache.set(vehicleId, pending);
  }
  return pending;
}

/** Built-in vehicles and explicit custom copies use bundled art; other custom profiles use their own art. */
export function builtInVehicleArtId(
  vehicle: Pick<VehicleProfile, 'id' | 'name' | 'category' | 'isCustom' | 'builtInCatalogId'> | undefined,
): string | undefined {
  const id = vehicle?.isCustom
    ? vehicle.builtInCatalogId
    : builtInVehicleCatalogId(vehicle);
  return id && vehicleTokenArtSetFor(id) ? id : undefined;
}

export function builtInVehicleTopUri(vehicleId: string | undefined): string | undefined {
  return vehicleId ? topLoaded.get(vehicleId) ?? loaded.get(vehicleId)?.topDataUri : undefined;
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

/** Starts loading only top-view art and re-renders when each requested image is ready. */
export function useBuiltInVehicleTopArtLoading(vehicleIds: readonly (string | undefined)[]): void {
  const [, setVersion] = useState(0);
  const key = [...new Set(vehicleIds.filter((id): id is string => !!id))].sort().join('|');
  useEffect(() => {
    const listener = () => setVersion(version => version + 1);
    listeners.add(listener);
    for (const id of key ? key.split('|') : []) void loadBuiltInVehicleTopArt(id);
    return () => { listeners.delete(listener); };
  }, [key]);
}
