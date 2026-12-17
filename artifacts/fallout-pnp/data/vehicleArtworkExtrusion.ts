import { decompressFrames, parseGIF } from 'gifuct-js';
import UPNG from 'upng-js';
import { ShapeUtils, Vector2 } from 'three';
import type { VehicleCategory } from '../context/types.ts';
import {
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
} from './vehicleArtworkConstants.ts';
import { vehicleTopDownSilhouette } from './vehicleSilhouettes.ts';

export {
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
} from './vehicleArtworkConstants.ts';
export const MAX_VEHICLE_EXTRUSION_TRIANGLES = 25_000;
export const MAX_VEHICLE_ARTWORK_TEXTURE_SIDE = 512;
export const MAX_VEHICLE_ARTWORK_SOURCE_PIXELS = 4_194_304;
export const VEHICLE_EXTRUSION_MASK_SIDE = 96;

export interface RgbaArtwork {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export interface AlphaMask {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export interface ExtrusionBuffers {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  sideIndexCount: number;
  fillIndexCount: number;
  topIndexCount: number;
  triangleCount: number;
}

export interface ArtworkRgb {
  r: number;
  g: number;
  b: number;
}

export type VehicleArtworkTransparency = 'transparent' | 'opaque' | 'unusable' | 'unsupported';

const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

function colorChannel(value: number): number {
  return clampByte(value <= 1 ? value * 255 : value);
}

/** Composites a white vehicle-fill mask and black line layer using the active theme color. */
export function composeThemedVehicleArtwork(
  fillMask: RgbaArtwork,
  lineArt: RgbaArtwork,
  themeColor: ArtworkRgb,
): RgbaArtwork | null {
  if (fillMask.width !== lineArt.width || fillMask.height !== lineArt.height
    || fillMask.pixels.length !== fillMask.width * fillMask.height * 4
    || lineArt.pixels.length !== lineArt.width * lineArt.height * 4) return null;

  const theme = [colorChannel(themeColor.r), colorChannel(themeColor.g), colorChannel(themeColor.b)];
  const pixels = new Uint8Array(fillMask.pixels.length);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const fillAlpha = fillMask.pixels[offset + 3] / 255;
    const lineAlpha = lineArt.pixels[offset + 3] / 255;
    const fillContribution = fillAlpha * (1 - lineAlpha);
    const alpha = lineAlpha + fillContribution;
    if (alpha <= 0) continue;
    pixels[offset] = clampByte(theme[0] * fillContribution / alpha);
    pixels[offset + 1] = clampByte(theme[1] * fillContribution / alpha);
    pixels[offset + 2] = clampByte(theme[2] * fillContribution / alpha);
    pixels[offset + 3] = clampByte(alpha * 255);
  }
  return { width: fillMask.width, height: fillMask.height, pixels };
}

/** Stacks a black body-silhouette layer and a white detail-line layer into one RGBA artwork. */
export function composeVehicleSilhouetteArtwork(fillLayer: RgbaArtwork, lineLayer: RgbaArtwork): RgbaArtwork | null {
  if (fillLayer.width !== lineLayer.width || fillLayer.height !== lineLayer.height
    || fillLayer.pixels.length !== fillLayer.width * fillLayer.height * 4
    || lineLayer.pixels.length !== lineLayer.width * lineLayer.height * 4) return null;
  const pixels = new Uint8Array(fillLayer.pixels.length);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const bodyAlpha = fillLayer.pixels[offset + 3] / 255;
    const lineAlpha = lineLayer.pixels[offset + 3] / 255;
    const alpha = lineAlpha + bodyAlpha * (1 - lineAlpha);
    if (alpha <= 0) continue;
    const value = clampByte(255 * lineAlpha / alpha);
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value;
    pixels[offset + 3] = clampByte(alpha * 255);
  }
  return { width: fillLayer.width, height: fillLayer.height, pixels };
}

/** Encodes RGBA pixels as a PNG data URI. */
export function rgbaArtworkToPngDataUri(artwork: RgbaArtwork): string {
  const pixels = artwork.pixels.buffer.slice(
    artwork.pixels.byteOffset,
    artwork.pixels.byteOffset + artwork.pixels.byteLength,
  ) as ArrayBuffer;
  return `data:image/png;base64,${encodeBase64(new Uint8Array(UPNG.encode([pixels], artwork.width, artwork.height, 0)))}`;
}

/** Returns the dominant 5-bit RGB color among visible artwork pixels as a hex value. */
export function dominantVisibleArtworkColor(
  artwork: Pick<RgbaArtwork, 'width' | 'height' | 'pixels'>,
): number | null {
  if (!Number.isInteger(artwork.width) || !Number.isInteger(artwork.height)
    || artwork.width <= 0 || artwork.height <= 0
    || artwork.pixels.length !== artwork.width * artwork.height * 4) return null;

  const histogram = new Map<number, { weight: number; red: number; green: number; blue: number }>();
  for (let offset = 0; offset < artwork.pixels.length; offset += 4) {
    const alpha = artwork.pixels[offset + 3];
    if (alpha < 32) continue;
    const red = artwork.pixels[offset];
    const green = artwork.pixels[offset + 1];
    const blue = artwork.pixels[offset + 2];
    const key = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
    const weight = alpha / 255;
    const bin = histogram.get(key) ?? { weight: 0, red: 0, green: 0, blue: 0 };
    bin.weight += weight;
    bin.red += red * weight;
    bin.green += green * weight;
    bin.blue += blue * weight;
    histogram.set(key, bin);
  }

  let dominant: { weight: number; red: number; green: number; blue: number } | null = null;
  for (const bin of histogram.values()) {
    if (!dominant || bin.weight > dominant.weight) dominant = bin;
  }
  if (!dominant) return null;
  const red = clampByte(dominant.red / dominant.weight);
  const green = clampByte(dominant.green / dominant.weight);
  const blue = clampByte(dominant.blue / dominant.weight);
  return (red << 16) | (green << 8) | blue;
}

function decodeBase64(value: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const output = new Uint8Array(Math.floor(value.length * 3 / 4));
  let out = 0;
  let bits = 0;
  let buffer = 0;
  for (const character of value) {
    if (character === '=') break;
    const code = alphabet.indexOf(character);
    if (code < 0) throw new Error('Invalid base64 image data');
    buffer = (buffer << 6) | code;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output[out++] = (buffer >> bits) & 255;
    }
  }
  return output.subarray(0, out);
}

function encodeBase64(value: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let index = 0; index < value.length; index += 3) {
    const first = value[index];
    const second = value[index + 1];
    const third = value[index + 2];
    output += alphabet[first >> 2];
    output += alphabet[((first & 3) << 4) | ((second ?? 0) >> 4)];
    output += second === undefined ? '=' : alphabet[((second & 15) << 2) | ((third ?? 0) >> 6)];
    output += third === undefined ? '=' : alphabet[third & 63];
  }
  return output;
}

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function dimensionsAllowed(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height)
    && width > 0 && height > 0 && width <= 2048 && height <= 2048
    && width * height <= MAX_VEHICLE_ARTWORK_SOURCE_PIXELS;
}

function webpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 20
    || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46
    || bytes[8] !== 0x57 || bytes[9] !== 0x45 || bytes[10] !== 0x42 || bytes[11] !== 0x50) return null;
  const view = new DataView(exactArrayBuffer(bytes));
  const riffSize = view.getUint32(4, true);
  if (riffSize + 8 > bytes.length || riffSize < 12) return null;
  let offset = 12;
  while (offset + 8 <= riffSize + 8) {
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > bytes.length || dataEnd > riffSize + 8) return null;
    const tag = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    if (tag === 'VP8X' && chunkSize >= 10) {
      return {
        width: 1 + bytes[dataStart + 4] + (bytes[dataStart + 5] << 8) + (bytes[dataStart + 6] << 16),
        height: 1 + bytes[dataStart + 7] + (bytes[dataStart + 8] << 8) + (bytes[dataStart + 9] << 16),
      };
    }
    if (tag === 'VP8L' && chunkSize >= 5 && bytes[dataStart] === 0x2f) {
      return {
        width: 1 + bytes[dataStart + 1] + ((bytes[dataStart + 2] & 0x3f) << 8),
        height: 1 + (bytes[dataStart + 2] >> 6) + (bytes[dataStart + 3] << 2) + ((bytes[dataStart + 4] & 0x0f) << 10),
      };
    }
    if (tag === 'VP8 ' && chunkSize >= 10
      && bytes[dataStart + 3] === 0x9d && bytes[dataStart + 4] === 0x01 && bytes[dataStart + 5] === 0x2a) {
      return {
        width: (bytes[dataStart + 6] | (bytes[dataStart + 7] << 8)) & 0x3fff,
        height: (bytes[dataStart + 8] | (bytes[dataStart + 9] << 8)) & 0x3fff,
      };
    }
    offset = dataEnd + (chunkSize & 1);
  }
  return null;
}

function artworkFromCanvasSource(
  source: CanvasImageSource,
  width: number,
  height: number,
): RgbaArtwork | null {
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(width, height);
  } else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas?.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) return null;
  context.drawImage(source, 0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  if (image.data.length !== width * height * 4) return null;
  return { width, height, pixels: new Uint8Array(image.data) };
}

async function decodeWebpArtworkDataUri(uri: string): Promise<RgbaArtwork | null> {
  const match = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/i.exec(uri);
  if (!match || typeof Blob === 'undefined') return null;
  try {
    const bytes = decodeBase64(match[1]);
    const dimensions = webpDimensions(bytes);
    if (!dimensions || !dimensionsAllowed(dimensions.width, dimensions.height)) return null;
    const blob = new Blob([exactArrayBuffer(bytes)], { type: 'image/webp' });
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob);
        try {
          if (bitmap.width !== dimensions.width || bitmap.height !== dimensions.height) return null;
          const artwork = artworkFromCanvasSource(bitmap, bitmap.width, bitmap.height);
          if (artwork) return resizeArtwork(artwork, MAX_VEHICLE_ARTWORK_TEXTURE_SIDE);
        } finally {
          bitmap.close();
        }
      } catch {
        // Fall through to the HTML image decoder when createImageBitmap is unavailable for WebP.
      }
    }
    if (typeof Image === 'undefined' || typeof document === 'undefined') return null;
    const image = await new Promise<HTMLImageElement | null>(resolve => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => resolve(null);
      element.src = uri;
    });
    if (!image || image.naturalWidth !== dimensions.width || image.naturalHeight !== dimensions.height) return null;
    const artwork = artworkFromCanvasSource(image, image.naturalWidth, image.naturalHeight);
    return artwork ? resizeArtwork(artwork, MAX_VEHICLE_ARTWORK_TEXTURE_SIDE) : null;
  } catch {
    return null;
  }
}

function resizeArtwork(artwork: RgbaArtwork, maxSide: number): RgbaArtwork {
  const ratio = Math.min(1, maxSide / Math.max(artwork.width, artwork.height));
  if (ratio === 1) return artwork;
  const width = Math.max(1, Math.round(artwork.width * ratio));
  const height = Math.max(1, Math.round(artwork.height * ratio));
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sourceTop = Math.floor(y * artwork.height / height);
    const sourceBottom = Math.max(sourceTop + 1, Math.ceil((y + 1) * artwork.height / height));
    for (let x = 0; x < width; x++) {
      const sourceLeft = Math.floor(x * artwork.width / width);
      const sourceRight = Math.max(sourceLeft + 1, Math.ceil((x + 1) * artwork.width / width));
      let alphaSum = 0;
      let redPremultiplied = 0;
      let greenPremultiplied = 0;
      let bluePremultiplied = 0;
      let count = 0;
      for (let sy = sourceTop; sy < sourceBottom; sy++) for (let sx = sourceLeft; sx < sourceRight; sx++) {
        const offset = (sy * artwork.width + sx) * 4;
        const alpha = artwork.pixels[offset + 3];
        alphaSum += alpha;
        redPremultiplied += artwork.pixels[offset] * alpha;
        greenPremultiplied += artwork.pixels[offset + 1] * alpha;
        bluePremultiplied += artwork.pixels[offset + 2] * alpha;
        count++;
      }
      const destination = (y * width + x) * 4;
      const totalAlpha = alphaSum / count;
      pixels[destination + 3] = clampByte(totalAlpha);
      if (alphaSum > 0) {
        pixels[destination] = clampByte(redPremultiplied / alphaSum);
        pixels[destination + 1] = clampByte(greenPremultiplied / alphaSum);
        pixels[destination + 2] = clampByte(bluePremultiplied / alphaSum);
      }
    }
  }
  return { width, height, pixels };
}

/** Decodes static PNGs and the first GIF frame to bounded RGBA pixels. */
export function decodeVehicleArtworkDataUri(uri: string): RgbaArtwork | null {
  const match = /^data:image\/(png|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(uri);
  if (!match) return null;
  try {
    const format = match[1].toLowerCase();
    const bytes = decodeBase64(match[2]);
    let artwork: RgbaArtwork;
    if (format === 'png') {
      if (bytes.length < 24
        || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
      const header = new DataView(exactArrayBuffer(bytes).slice(0, 24));
      const width = header.getUint32(16, false);
      const height = header.getUint32(20, false);
      if (!dimensionsAllowed(width, height)) return null;
      const decoded = UPNG.decode(exactArrayBuffer(bytes));
      if (!dimensionsAllowed(decoded.width, decoded.height)) return null;
      const firstFrame = UPNG.toRGBA8(decoded)[0];
      if (!firstFrame || firstFrame.byteLength !== decoded.width * decoded.height * 4) return null;
      artwork = { width: decoded.width, height: decoded.height, pixels: new Uint8Array(firstFrame) };
    } else {
      if (bytes.length < 13) return null;
      const width = bytes[6] | (bytes[7] << 8);
      const height = bytes[8] | (bytes[9] << 8);
      if (!dimensionsAllowed(width, height)) return null;
      const parsed = parseGIF(exactArrayBuffer(bytes));
      const firstFrame = decompressFrames(parsed, true)[0];
      if (!firstFrame || firstFrame.patch.length !== firstFrame.dims.width * firstFrame.dims.height * 4
        || firstFrame.dims.left < 0 || firstFrame.dims.top < 0
        || firstFrame.dims.left + firstFrame.dims.width > width
        || firstFrame.dims.top + firstFrame.dims.height > height) return null;
      const pixels = new Uint8Array(width * height * 4);
      for (let row = 0; row < firstFrame.dims.height; row++) {
        const sourceStart = row * firstFrame.dims.width * 4;
        const destinationStart = ((firstFrame.dims.top + row) * width + firstFrame.dims.left) * 4;
        pixels.set(firstFrame.patch.subarray(sourceStart, sourceStart + firstFrame.dims.width * 4), destinationStart);
      }
      artwork = { width, height, pixels };
    }
    return resizeArtwork(artwork, MAX_VEHICLE_ARTWORK_TEXTURE_SIDE);
  } catch {
    return null;
  }
}

/** Decodes PNG/GIF synchronously and WebP through supported browser image/canvas APIs. */
export async function decodeVehicleArtworkDataUriAsync(uri: string): Promise<RgbaArtwork | null> {
  const decoded = decodeVehicleArtworkDataUri(uri);
  if (decoded) return decoded;
  if (!/^data:image\/webp;base64,/i.test(uri)) return null;
  return decodeWebpArtworkDataUri(uri);
}

/** Converts an animated GIF data URI to a PNG containing only its first frame. */
export function firstFramePngDataUri(uri: string): string | null {
  if (!/^data:image\/gif;base64,/i.test(uri)) return null;
  const artwork = decodeVehicleArtworkDataUri(uri);
  if (!artwork) return null;
  const pixels = artwork.pixels.buffer.slice(
    artwork.pixels.byteOffset,
    artwork.pixels.byteOffset + artwork.pixels.byteLength,
  ) as ArrayBuffer;
  const png = UPNG.encode([pixels], artwork.width, artwork.height, 0);
  return `data:image/png;base64,${encodeBase64(new Uint8Array(png))}`;
}

/** Reports whether artwork can produce a useful alpha-shaped extrusion. */
export function inspectVehicleArtworkTransparency(uri: string): VehicleArtworkTransparency {
  const artwork = decodeVehicleArtworkDataUri(uri);
  return inspectDecodedVehicleArtworkTransparency(artwork);
}

export function inspectDecodedVehicleArtworkTransparency(
  artwork: RgbaArtwork | null,
): VehicleArtworkTransparency {
  if (!artwork) return 'unsupported';
  const mask = sampleVehicleArtworkMask(artwork);
  let hasVisiblePixels = false;
  let hasTransparentPixels = false;
  for (const pixel of mask.pixels) {
    if (pixel) hasVisiblePixels = true;
    else hasTransparentPixels = true;
    if (hasVisiblePixels && hasTransparentPixels) return 'transparent';
  }
  return hasVisiblePixels ? 'opaque' : 'unusable';
}

function parseSvgPath(path: string): { points: { x: number; y: number }[]; closed: boolean }[] {
  const tokens = path.match(/[MLQZ]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const paths: { points: { x: number; y: number }[]; closed: boolean }[] = [];
  let current: { x: number; y: number } = { x: 0, y: 0 };
  let start: { x: number; y: number } = current;
  let active: { points: { x: number; y: number }[]; closed: boolean } | null = null;
  let command = '';
  let index = 0;
  const number = () => {
    const value = Number(tokens[index++]);
    if (!Number.isFinite(value)) throw new Error('Invalid vector path');
    return value;
  };
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) command = tokens[index++];
    if (command === 'Z') {
      if (active?.points.length && (active.points[active.points.length - 1].x !== start.x
        || active.points[active.points.length - 1].y !== start.y)) active.points.push({ ...start });
      if (active) active.closed = true;
      current = { ...start };
      command = '';
      continue;
    }
    if (command === 'M') {
      current = { x: number(), y: number() };
      start = { ...current };
      active = { points: [{ ...current }], closed: false };
      paths.push(active);
      command = 'L';
      continue;
    }
    if (command === 'L' && active) {
      current = { x: number(), y: number() };
      active.points.push({ ...current });
      continue;
    }
    if (command === 'Q' && active) {
      const control = { x: number(), y: number() };
      const end = { x: number(), y: number() };
      const origin = current;
      for (let step = 1; step <= 12; step++) {
        const t = step / 12;
        const inverse = 1 - t;
        active.points.push({
          x: inverse * inverse * origin.x + 2 * inverse * t * control.x + t * t * end.x,
          y: inverse * inverse * origin.y + 2 * inverse * t * control.y + t * t * end.y,
        });
      }
      current = end;
      continue;
    }
    return [];
  }
  return paths.filter(item => item.points.length > 1);
}

function insidePolygon(x: number, y: number, points: readonly { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToSegment(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length)) : 0;
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

function setPixel(pixels: Uint8Array, width: number, x: number, y: number, color: ArtworkRgb) {
  const offset = (y * width + x) * 4;
  pixels[offset] = colorChannel(color.r);
  pixels[offset + 1] = colorChannel(color.g);
  pixels[offset + 2] = colorChannel(color.b);
  pixels[offset + 3] = 255;
}

function drawStroke(
  pixels: Uint8Array,
  width: number,
  height: number,
  paths: readonly { points: { x: number; y: number }[]; closed: boolean }[],
  lineWidth: number,
  color: ArtworkRgb,
) {
  const radius = lineWidth / 2;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sourceX = (x + 0.5) * 100 / width;
    const sourceY = (y + 0.5) * 80 / height;
    let close = false;
    for (const path of paths) {
      for (let index = 1; index < path.points.length; index++) {
        if (distanceToSegment(sourceX, sourceY, path.points[index - 1], path.points[index]) <= radius) {
          close = true;
          break;
        }
      }
      if (close) break;
    }
    if (close) setPixel(pixels, width, x, y, color);
  }
}

const defaultArtworkCache = new Map<string, RgbaArtwork>();

/** Rasterizes the exact built-in top-down SVG paths used by the 2D board. */
export function createDefaultVehicleArtwork(
  category: VehicleCategory | undefined,
  foreground: ArtworkRgb,
  detail: ArtworkRgb,
): RgbaArtwork {
  const key = [
    category ?? 'car',
    foreground.r, foreground.g, foreground.b,
    detail.r, detail.g, detail.b,
  ].map(value => typeof value === 'number' ? colorChannel(value) : value).join(':');
  const cached = defaultArtworkCache.get(key);
  if (cached) return cached;
  const width = 200, height = 160;
  const pixels = new Uint8Array(width * height * 4);
  const silhouette = vehicleTopDownSilhouette(category);
  const bodyPaths = parseSvgPath(silhouette.body);
  const body = bodyPaths[0]?.points ?? [];
  if (body.length > 2) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const sourceX = (x + 0.5) * 100 / width;
      const sourceY = (y + 0.5) * 80 / height;
      if (insidePolygon(sourceX, sourceY, body)) setPixel(pixels, width, x, y, foreground);
    }
  }
  drawStroke(pixels, width, height, bodyPaths, 2.5, detail);
  const detailPaths = silhouette.detail.flatMap(parseSvgPath);
  drawStroke(pixels, width, height, detailPaths, 2.4, detail);
  const artwork = { width, height, pixels };
  if (defaultArtworkCache.size >= 64) defaultArtworkCache.clear();
  defaultArtworkCache.set(key, artwork);
  return artwork;
}

/** Resamples alpha to a bounded grid while retaining thin visible artwork. */
export function sampleVehicleArtworkMask(
  artwork: Pick<RgbaArtwork, 'width' | 'height' | 'pixels'>,
  maxSide = VEHICLE_EXTRUSION_MASK_SIDE,
  alphaThreshold = 18,
): AlphaMask {
  const ratio = Math.min(1, maxSide / Math.max(artwork.width, artwork.height));
  const width = Math.max(1, Math.round(artwork.width * ratio));
  const height = Math.max(1, Math.round(artwork.height * ratio));
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = Math.floor(y * artwork.height / height);
    const bottom = Math.max(top + 1, Math.ceil((y + 1) * artwork.height / height));
    for (let x = 0; x < width; x++) {
      const left = Math.floor(x * artwork.width / width);
      const right = Math.max(left + 1, Math.ceil((x + 1) * artwork.width / width));
      let sum = 0, count = 0;
      for (let sy = top; sy < bottom; sy++) for (let sx = left; sx < right; sx++) {
        sum += artwork.pixels[(sy * artwork.width + sx) * 4 + 3];
        count++;
      }
      pixels[y * width + x] = sum / count >= alphaThreshold ? 1 : 0;
    }
  }
  return { width, height, pixels };
}

function appendQuad(
  target: { positions: number[]; uvs: number[]; indices: number[] },
  points: readonly [number, number, number][],
  uvs: readonly [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]],
) {
  const base = target.positions.length / 3;
  for (const [x, y, z] of points) target.positions.push(x, y, z);
  for (const [u, v] of uvs) target.uvs.push(u, v);
  target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function appendSharedQuad(
  target: { positions: number[]; uvs: number[]; indices: number[] },
  vertexIndices: Map<string, number>,
  points: readonly [number, number, number][],
) {
  const quad: number[] = [];
  for (const point of points) {
    const key = point.map(value => Math.round(value * 1_000_000)).join(':');
    let index = vertexIndices.get(key);
    if (index === undefined) {
      index = target.positions.length / 3;
      vertexIndices.set(key, index);
      target.positions.push(...point);
      target.uvs.push(0, 0);
    }
    quad.push(index);
  }
  target.indices.push(quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]);
}

function fillEnclosedMaskHoles(mask: AlphaMask): Uint8Array {
  const { width, height, pixels } = mask;
  const outside = new Uint8Array(pixels.length);
  const queue = new Int32Array(pixels.length);
  let head = 0, tail = 0;
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (pixels[index] || outside[index]) return;
    outside[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0);
    visit(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    visit(0, y);
    visit(width - 1, y);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = Math.floor(index / width);
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  const solid = pixels.slice();
  for (let index = 0; index < solid.length; index++) {
    if (!solid[index] && !outside[index]) solid[index] = 1;
  }
  return solid;
}

interface MaskPoint {
  x: number;
  y: number;
}

interface MaskBoundaryEdge {
  from: MaskPoint;
  to: MaskPoint;
  used: boolean;
}

function maskPointKey(point: MaskPoint): string {
  return `${point.x},${point.y}`;
}

function traceMaskContours(mask: AlphaMask, solid: Uint8Array): MaskPoint[][] {
  const edges: MaskBoundaryEdge[] = [];
  const outgoing = new Map<string, number[]>();
  const isSolid = (x: number, y: number) => x >= 0 && y >= 0 && x < mask.width && y < mask.height
    && solid[y * mask.width + x] > 0;
  const addEdge = (from: MaskPoint, to: MaskPoint) => {
    const edgeIndex = edges.length;
    edges.push({ from, to, used: false });
    const key = maskPointKey(from);
    const starts = outgoing.get(key) ?? [];
    starts.push(edgeIndex);
    outgoing.set(key, starts);
  };

  for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) {
    if (!isSolid(x, y)) continue;
    if (!isSolid(x, y - 1)) addEdge({ x, y }, { x: x + 1, y });
    if (!isSolid(x + 1, y)) addEdge({ x: x + 1, y }, { x: x + 1, y: y + 1 });
    if (!isSolid(x, y + 1)) addEdge({ x: x + 1, y: y + 1 }, { x, y: y + 1 });
    if (!isSolid(x - 1, y)) addEdge({ x, y: y + 1 }, { x, y });
  }

  const contours: MaskPoint[][] = [];
  for (let startIndex = 0; startIndex < edges.length; startIndex++) {
    if (edges[startIndex].used) continue;
    const first = edges[startIndex];
    const contour = [{ ...first.from }];
    let currentIndex = startIndex;
    let closed = false;
    for (let guard = 0; guard <= edges.length; guard++) {
      const edge = edges[currentIndex];
      edge.used = true;
      if (maskPointKey(edge.to) === maskPointKey(contour[0])) {
        closed = true;
        break;
      }
      contour.push({ ...edge.to });
      const candidates = (outgoing.get(maskPointKey(edge.to)) ?? []).filter(index => !edges[index].used);
      if (!candidates.length) break;
      const incomingX = edge.to.x - edge.from.x;
      const incomingY = edge.to.y - edge.from.y;
      currentIndex = candidates.reduce((bestIndex, candidateIndex) => {
        const best = edges[bestIndex];
        const candidate = edges[candidateIndex];
        const bestX = best.to.x - best.from.x;
        const bestY = best.to.y - best.from.y;
        const candidateX = candidate.to.x - candidate.from.x;
        const candidateY = candidate.to.y - candidate.from.y;
        const bestTurn = Math.atan2(incomingX * bestY - incomingY * bestX, incomingX * bestX + incomingY * bestY);
        const candidateTurn = Math.atan2(
          incomingX * candidateY - incomingY * candidateX,
          incomingX * candidateX + incomingY * candidateY,
        );
        return candidateTurn > bestTurn ? candidateIndex : bestIndex;
      }, candidates[0]);
    }
    if (closed && contour.length >= 3) contours.push(removeCollinearMaskPoints(contour));
  }
  return contours.filter(contour => contour.length >= 3);
}

function removeCollinearMaskPoints(points: MaskPoint[]): MaskPoint[] {
  const result = points.slice();
  let changed = true;
  while (changed && result.length > 3) {
    changed = false;
    for (let index = 0; index < result.length; index++) {
      const previous = result[(index + result.length - 1) % result.length];
      const current = result[index];
      const next = result[(index + 1) % result.length];
      const incomingX = current.x - previous.x, incomingY = current.y - previous.y;
      const outgoingX = next.x - current.x, outgoingY = next.y - current.y;
      if (incomingX * outgoingY === incomingY * outgoingX
        && incomingX * outgoingX + incomingY * outgoingY >= 0) {
        result.splice(index, 1);
        changed = true;
        break;
      }
    }
  }
  return result;
}

function smoothMaskContour(points: readonly MaskPoint[], subdivisions = 4): MaskPoint[] {
  if (points.length < 3) return points.map(point => ({ ...point }));
  const bounds = points.reduce((result, point) => ({
    minX: Math.min(result.minX, point.x),
    maxX: Math.max(result.maxX, point.x),
    minY: Math.min(result.minY, point.y),
    maxY: Math.max(result.maxY, point.y),
  }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
  const corners = points.map((point, index) => {
    const previous = points[(index + points.length - 1) % points.length];
    const next = points[(index + 1) % points.length];
    const incomingLength = Math.hypot(point.x - previous.x, point.y - previous.y);
    const outgoingLength = Math.hypot(next.x - point.x, next.y - point.y);
    const preservesBounds = point.x === bounds.minX || point.x === bounds.maxX
      || point.y === bounds.minY || point.y === bounds.maxY;
    const radius = preservesBounds ? 0 : Math.min(0.25, incomingLength * 0.25, outgoingLength * 0.25);
    return {
      point,
      entry: radius
        ? { x: point.x + (previous.x - point.x) * radius / incomingLength, y: point.y + (previous.y - point.y) * radius / incomingLength }
        : point,
      exit: radius
        ? { x: point.x + (next.x - point.x) * radius / outgoingLength, y: point.y + (next.y - point.y) * radius / outgoingLength }
        : point,
      radius,
    };
  });
  const smoothed: MaskPoint[] = [];
  for (let index = 0; index < points.length; index++) {
    const corner = corners[index];
    if (!corner.radius) {
      smoothed.push({ ...corner.point });
      continue;
    }
    smoothed.push({ ...corner.entry });
    for (let step = 1; step <= subdivisions; step++) {
      const t = step / subdivisions;
      const inverse = 1 - t;
      smoothed.push({
        x: inverse * inverse * corner.entry.x + 2 * inverse * t * corner.point.x + t * t * corner.exit.x,
        y: inverse * inverse * corner.entry.y + 2 * inverse * t * corner.point.y + t * t * corner.exit.y,
      });
    }
  }
  return smoothed;
}

function triangulateMaskContour(points: readonly MaskPoint[]): number[] {
  if (points.length < 3) return [];
  return ShapeUtils.triangulateShape(points.map(point => new Vector2(point.x, point.y)), []).flat();
}

/** Builds a finer alpha-shaped vehicle extrusion with a color-backed top and smoothed side normals. */
export function buildVehicleExtrusionBuffers(
  mask: AlphaMask,
  width: number,
  length: number,
  height: number,
  baseY = 0.05,
  texturedBackFace = false,
): ExtrusionBuffers | null {
  if (!mask.width || !mask.height || mask.width * mask.height > VEHICLE_EXTRUSION_MASK_SIDE ** 2
    || mask.pixels.length !== mask.width * mask.height
    || !Number.isFinite(width) || !Number.isFinite(length) || !Number.isFinite(height)
    || width <= 0 || length <= 0 || height <= 0) return null;
  const side = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
  const fill = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
  const top = { positions: [] as number[], uvs: [] as number[], indices: [] as number[] };
  const sideVertexIndices = new Map<string, number>();
  const cellWidth = width / mask.width, cellLength = length / mask.height;
  const bottomY = baseY, topY = baseY + height;
  const solidMask = fillEnclosedMaskHoles(mask);
  const contours = traceMaskContours(mask, solidMask).map(smoothMaskContour);
  for (let row = 0; row < mask.height; row++) for (let column = 0; column < mask.width; column++) {
    const index = row * mask.width + column;
    if (!solidMask[index]) continue;
    const x0 = -width / 2 + column * cellWidth;
    const x1 = x0 + cellWidth;
    const z0 = -length / 2 + row * cellLength;
    const z1 = z0 + cellLength;
    const u0 = column / mask.width, u1 = (column + 1) / mask.width;
    const v0 = 1 - row / mask.height, v1 = 1 - (row + 1) / mask.height;
    if (texturedBackFace) {
      appendQuad(fill, [
        [x0, bottomY, z1], [x0, bottomY, z0], [x1, bottomY, z0], [x1, bottomY, z1],
      ], [[u0, v1], [u0, v0], [u1, v0], [u1, v1]]);
    }
    if (mask.pixels[index]) appendQuad(top, [
      [x0, topY, z0], [x0, topY, z1], [x1, topY, z1], [x1, topY, z0],
    ], [[u0, v0], [u0, v1], [u1, v1], [u1, v0]]);
  }
  for (const contour of contours) {
    const points = contour.map(point => ({
      x: Math.max(0, Math.min(mask.width, point.x)),
      y: Math.max(0, Math.min(mask.height, point.y)),
    }));
    const fillTriangleCount = texturedBackFace ? 0 : Math.max(0, points.length - 2);
    if (side.indices.length / 3 + fill.indices.length / 3 + top.indices.length / 3
      + points.length * 2 + fillTriangleCount > MAX_VEHICLE_EXTRUSION_TRIANGLES) return null;
    for (let index = 0; index < points.length; index++) {
      const start = points[index], end = points[(index + 1) % points.length];
      const x0 = -width / 2 + start.x * cellWidth, x1 = -width / 2 + end.x * cellWidth;
      const z0 = -length / 2 + start.y * cellLength, z1 = -length / 2 + end.y * cellLength;
      appendSharedQuad(side, sideVertexIndices, [
        [x0, bottomY, z0], [x1, bottomY, z1], [x1, topY, z1], [x0, topY, z0],
      ]);
    }
    if (!texturedBackFace) {
      const triangles = triangulateMaskContour(points);
      if (triangles.length !== fillTriangleCount * 3) return null;
      const fillOffset = fill.positions.length / 3;
      for (const point of points) {
        fill.positions.push(-width / 2 + point.x * cellWidth, topY - 0.001, -length / 2 + point.y * cellLength);
        fill.uvs.push(0, 0);
      }
      for (const index of triangles) fill.indices.push(index + fillOffset);
    }
  }
  if (!top.indices.length || !fill.indices.length) return null;
  const fillVertexOffset = side.positions.length / 3;
  const topVertexOffset = fillVertexOffset + fill.positions.length / 3;
  const indices = [
    ...side.indices,
    ...fill.indices.map(index => index + fillVertexOffset),
    ...top.indices.map(index => index + topVertexOffset),
  ];
  const triangleCount = indices.length / 3;
  if (triangleCount > MAX_VEHICLE_EXTRUSION_TRIANGLES) return null;
  return {
    positions: new Float32Array([...side.positions, ...fill.positions, ...top.positions]),
    uvs: new Float32Array([...side.uvs, ...fill.uvs, ...top.uvs]),
    indices: new Uint32Array(indices),
    sideIndexCount: side.indices.length,
    fillIndexCount: fill.indices.length,
    topIndexCount: top.indices.length,
    triangleCount,
  };
}

function maskContourArea(points: readonly MaskPoint[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

/**
 * Largest silhouette outline of the mask in mask coordinates, with the stair-stepped pixel
 * corners rounded off by repeated corner cutting. Returns null when the mask has no usable outline.
 */
export function smoothedVehicleOutline(mask: AlphaMask, maxPoints = 700): { x: number; y: number }[] | null {
  if (!mask.width || !mask.height || mask.pixels.length !== mask.width * mask.height) return null;
  const contours = traceMaskContours(mask, fillEnclosedMaskHoles(mask));
  if (!contours.length) return null;
  let outline: MaskPoint[] = contours.reduce((best, c) => (maskContourArea(c) > maskContourArea(best) ? c : best));
  for (let pass = 0; pass < 3; pass++) {
    if (outline.length * 2 > maxPoints) break;
    const next: MaskPoint[] = [];
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    outline = next;
  }
  return outline.length >= 3 ? outline.map(p => ({ x: p.x, y: p.y })) : null;
}
