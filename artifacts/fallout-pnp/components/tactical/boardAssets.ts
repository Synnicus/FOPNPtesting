import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { tr } from './i18n';
import { translateText } from '@/data/localization';
import {
  MAX_BOARD_ASSET_LENGTH, MAX_BOARD_TOTAL_ASSETS, isBoardImage, type TacticalBoard,
} from '@/data/tacticalBoard';
import { bytesToBase64 } from './modelFormat';

export type PickResult = { uri: string; name: string } | { error: string } | null;

export function boardImageAssetTotal(board: TacticalBoard): number {
  return (board.backgroundDataUri?.length ?? 0)
    + Object.values(board.trapArtworkOverrides ?? {}).reduce((total, artwork) => total + (artwork.imageDataUri?.length ?? 0), 0)
    + board.tokens.reduce((n, t) => n + (t.imageDataUri?.length ?? 0) + (t.mapIconDataUri?.length ?? 0), 0)
    + board.obstacles.reduce((n, t) => n + (t.imageDataUri?.length ?? 0), 0);
}

/** Reads either a browser-served bundled asset or a native local file as base64. */
export async function readBoardAssetBase64(uri: string): Promise<string> {
  if (uri.startsWith('data:')) {
    const comma = uri.indexOf(',');
    if (comma < 0) throw new Error('Invalid image data URI.');
    return uri.slice(comma + 1);
  }
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error(`Image request failed (${response.status}).`);
    return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
  }
  return new File(uri).base64();
}

/** Picks PNG/JPEG/WEBP/GIF, returns a validated data URI or an actionable error. */
export async function pickBoardImage(
  board: TacticalBoard,
  replacing = 0,
  quality = 1,
  options: { maxLength?: number; totalLimit?: number | null; imageValidator?: (uri: string) => boolean } = {},
): Promise<PickResult> {
  // No editing/cropping and quality 1 by default so GIF and transparent PNG bytes are never re-encoded.
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality, allowsEditing: false });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return null;
  let uri: string | null = null;
  if (asset.uri.startsWith('data:image/')) uri = asset.uri;
  else {
    let b64 = asset.base64 ?? null;
    if (!b64) { try { b64 = await readBoardAssetBase64(asset.uri); } catch { b64 = null; } }
    if (b64) {
      const sourceName = `${asset.fileName ?? ''} ${asset.uri}`.toLowerCase().split(/[?#]/, 1)[0];
      const ext = sourceName.match(/\.(png|gif|webp|jpe?g)(?:\s|$)/)?.[1];
      const extensionMime = ext === 'png' ? 'image/png'
        : ext === 'gif' ? 'image/gif'
          : ext === 'webp' ? 'image/webp'
            : ext ? 'image/jpeg' : null;
      const mime = extensionMime ?? asset.mimeType ?? 'image/jpeg';
      uri = `data:${mime.toLowerCase()};base64,${b64}`;
    }
  }
  if (!uri) return { error: translateText('Could not read that image. Use a PNG, JPEG, WEBP, or GIF file.') };
  const maxLength = options.maxLength ?? MAX_BOARD_ASSET_LENGTH;
  if (uri.length > maxLength) {
    return { error: tr('Image is too large ({0} MB encoded; the limit is {1} MB). Use a smaller file.', (uri.length / 1e6).toFixed(1), (maxLength / 1e6).toFixed(0)) };
  }
  const validate = options.imageValidator ?? isBoardImage;
  if (!validate(uri)) return { error: translateText('Unsupported or corrupted image. Use a PNG, JPEG, WEBP, or GIF file.') };
  const totalLimit = options.totalLimit === undefined ? MAX_BOARD_TOTAL_ASSETS : options.totalLimit;
  if (totalLimit !== null && boardImageAssetTotal(board) - replacing + uri.length > totalLimit) {
    return { error: tr('The board image budget ({0} MB total) would be exceeded. Remove an image first.', (totalLimit / 1e6).toFixed(0)) };
  }
  return { uri, name: (asset.fileName ?? translateText('Obstacle')).replace(/\.[^.]+$/, '').slice(0, 60) };
}

/** Portrait picker for the quick pilot creator (JPEG-compressed, smaller budget). */
export async function pickPortrait(): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.5, allowsEditing: true, aspect: [1, 1] });
  const a = r.canceled ? null : r.assets?.[0];
  if (!a) return null;
  if (a.uri.startsWith('data:image/')) return a.uri;
  return a.base64 ? `data:${a.mimeType ?? 'image/jpeg'};base64,${a.base64}` : null;
}
