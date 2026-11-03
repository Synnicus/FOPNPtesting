import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { bytesToBase64 } from './modelFormat';

/** Capture a compact portable image from the currently rendered GL preview. */
export async function captureModelPreviewSnapshot(gl: ExpoWebGLRenderingContext): Promise<string> {
  const width = Math.max(1, gl.drawingBufferWidth);
  const height = Math.max(1, gl.drawingBufferHeight);
  const side = Math.min(width, height);
  const snapshot = await GLView.takeSnapshotAsync(gl, {
    format: 'jpeg',
    compress: 0.68,
    rect: {
      x: Math.floor((width - side) / 2),
      y: Math.floor((height - side) / 2),
      width: side,
      height: side,
    },
  });
  const source = snapshot.uri;
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(await source.arrayBuffer()))}`;
  }
  if (typeof source !== 'string' || !source) throw new Error('Could not capture the 3D obstacle preview.');
  if (source.startsWith('data:image/')) return source;
  if (Platform.OS === 'web') {
    const response = await fetch(source);
    if (!response.ok) throw new Error('Could not read the 3D obstacle preview.');
    return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(await response.arrayBuffer()))}`;
  }
  return `data:image/jpeg;base64,${await new File(source).base64()}`;
}
