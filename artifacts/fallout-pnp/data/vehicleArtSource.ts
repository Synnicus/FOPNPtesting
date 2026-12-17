import type { VehicleProfile } from '../context/types.ts';
import type { BoardToken } from './tacticalBoard.ts';

/** Explicit board/catalog uploads win; bundled catalog artwork replaces only the generated fallback. */
export function vehicleArtworkSource(
  token: Pick<BoardToken, 'mapIconDataUri' | 'imageDataUri'>,
  vehicle: Pick<VehicleProfile, 'portrait'> | undefined,
  characterPortrait: string | undefined,
  builtInArtwork: string | undefined,
): string | undefined {
  return token.mapIconDataUri
    ?? token.imageDataUri
    ?? vehicle?.portrait
    ?? characterPortrait
    ?? builtInArtwork;
}
