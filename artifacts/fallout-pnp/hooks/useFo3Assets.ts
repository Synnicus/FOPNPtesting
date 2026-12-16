import { useSyncExternalStore } from 'react';
import { useApp } from '@/context/AppContext';
import { getFo3Library, subscribeFo3Library } from '@/data/fo3/library';
import { setFo3RenderingEnabled } from '@/components/tactical/fo3Standee';

/** True when the campaign option is on and game files are loaded; also arms the 3D renderer. */
export function useFo3Assets(): boolean {
  const { fo3LocalAssetsEnabled } = useApp();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  const active = fo3LocalAssetsEnabled && library.status === 'ready';
  // Armed during render so the canvas sees it when its scene build effect runs.
  setFo3RenderingEnabled(active);
  return active;
}
