import { useEffect, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { isFloatingCalculatorEligible } from '@/data/floatingWindow';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';

const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

function readFinePointer(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(FINE_POINTER_QUERY).matches;
}

/**
 * True only on desktop web / desktop executable builds: web platform, viewport
 * at least 900px wide, and a fine hover-capable pointer. Native iOS/Android and
 * narrow or touch-first browsers always get false and keep the full-screen flow.
 */
export function useFloatingCalculatorEligible(): boolean {
  const { width } = useWindowDimensions();
  const mobileWebLandscape = useMobileWebLandscape();
  const [finePointer, setFinePointer] = useState(readFinePointer);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(FINE_POINTER_QUERY);
    const update = () => setFinePointer(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  return isFloatingCalculatorEligible({ platform: Platform.OS, width, finePointer, mobileWebLandscape });
}
