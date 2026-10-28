import { useEffect, useState } from 'react';
import { firstFrameArtworkUri, isAnimatedGifArtwork } from '@/data/firstFrameArtwork';

export function useStaticArtworkUri(
  source: string | number | null | undefined,
  enabled = true,
): string | number | null {
  const [resolved, setResolved] = useState<{ uri: string; value: string | number | null } | null>(null);
  const uri = typeof source === 'string' ? source : null;
  const animatedGif = !!uri && isAnimatedGifArtwork(uri);

  useEffect(() => {
    if (!enabled || !uri || !animatedGif) return;
    let current = true;
    void firstFrameArtworkUri(uri).then(value => {
      if (current) setResolved({ uri, value });
    });
    return () => { current = false; };
  }, [animatedGif, enabled, uri]);

  if (source === null || source === undefined) return null;
  if (!enabled || typeof source !== 'string' || !animatedGif) return source;
  return resolved?.uri === uri ? resolved.value : null;
}
