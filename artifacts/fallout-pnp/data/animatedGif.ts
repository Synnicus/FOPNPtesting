import { decompressFrames, parseGIF } from 'gifuct-js';

export interface AnimatedGifFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  delayMs: number;
  disposalType: number;
  transparentIndex?: number;
  patch: Uint8ClampedArray;
}

export interface AnimatedGifData {
  width: number;
  height: number;
  backgroundColorIndex: number;
  backgroundColor: [number, number, number];
  frames: AnimatedGifFrame[];
}

export interface AnimatedGifState {
  pixels: Uint8Array;
  frameIndex: number;
  restorePixels: Uint8Array | null;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_GIF_SIDE = 2048;
const MAX_GIF_PIXELS = 4_194_304;
const MAX_GIF_FRAMES = 200;
const MAX_DECOMPRESSED_PATCH_PIXELS = 16_000_000;
export const MAX_CACHED_ANIMATED_GIFS = 8;

function decodeBase64(value: string): Uint8Array {
  const output = new Uint8Array(Math.floor(value.length * 3 / 4) - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0));
  let outputIndex = 0;
  let bits = 0;
  let bitCount = 0;
  for (const character of value) {
    if (character === '=') break;
    const digit = BASE64.indexOf(character);
    if (digit < 0) return new Uint8Array();
    bits = (bits << 6) | digit;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      output[outputIndex] = (bits >> bitCount) & 0xff;
      outputIndex += 1;
    }
  }
  return output.subarray(0, outputIndex);
}

/** Decodes bounded, embedded GIF artwork into compositable frame patches. */
export function decodeAnimatedGifDataUri(uri: string): AnimatedGifData | null {
  const match = /^data:image\/gif;base64,([a-z0-9+/]+=*)$/i.exec(uri);
  if (!match) return null;
  try {
    const bytes = decodeBase64(match[1]);
    if (bytes.length < 13
      || String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF89a'
        && String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF87a') return null;
    const width = bytes[6] | (bytes[7] << 8);
    const height = bytes[8] | (bytes[9] << 8);
    if (!width || !height || width > MAX_GIF_SIDE || height > MAX_GIF_SIDE
      || width * height > MAX_GIF_PIXELS) return null;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const parsed = parseGIF(buffer);
    const frames = decompressFrames(parsed, true);
    if (frames.length < 2 || frames.length > MAX_GIF_FRAMES) return null;
    const backgroundColorIndex = parsed.lsd.backgroundColorIndex;
    const backgroundColor = parsed.gct[backgroundColorIndex] ?? [0, 0, 0];
    let totalPatchPixels = 0;
    const decodedFrames: AnimatedGifFrame[] = [];
    for (const frame of frames) {
      const { left, top, width: frameWidth, height: frameHeight } = frame.dims;
      if (![left, top, frameWidth, frameHeight].every(Number.isInteger)
        || left < 0 || top < 0 || frameWidth < 1 || frameHeight < 1
        || left + frameWidth > width || top + frameHeight > height
        || frame.patch.length !== frameWidth * frameHeight * 4) return null;
      totalPatchPixels += frameWidth * frameHeight;
      if (totalPatchPixels > MAX_DECOMPRESSED_PATCH_PIXELS) return null;
      decodedFrames.push({
        left,
        top,
        width: frameWidth,
        height: frameHeight,
        delayMs: Math.max(20, frame.delay || 100),
        disposalType: frame.disposalType ?? 0,
        transparentIndex: frame.transparentIndex,
        patch: frame.patch,
      });
    }
    return { width, height, backgroundColorIndex, backgroundColor, frames: decodedFrames };
  } catch {
    return null;
  }
}

/** Decodes each artwork once per runtime and keeps a bounded least-recently-used cache. */
export function cachedAnimatedGifDataUri(
  uri: string,
  cache: Map<string, AnimatedGifData>,
): AnimatedGifData | null {
  const cached = cache.get(uri);
  if (cached) {
    cache.delete(uri);
    cache.set(uri, cached);
    return cached;
  }

  const decoded = decodeAnimatedGifDataUri(uri);
  if (!decoded) return null;
  cache.set(uri, decoded);
  while (cache.size > MAX_CACHED_ANIMATED_GIFS) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return decoded;
}

function fillRect(
  pixels: Uint8Array,
  canvasWidth: number,
  frame: Pick<AnimatedGifFrame, 'left' | 'top' | 'width' | 'height'>,
  color: [number, number, number],
  alpha: number,
): void {
  for (let row = 0; row < frame.height; row += 1) {
    for (let column = 0; column < frame.width; column += 1) {
      const destination = ((frame.top + row) * canvasWidth + frame.left + column) * 4;
      pixels[destination] = color[0];
      pixels[destination + 1] = color[1];
      pixels[destination + 2] = color[2];
      pixels[destination + 3] = alpha;
    }
  }
}

function drawPatch(pixels: Uint8Array, canvasWidth: number, frame: AnimatedGifFrame): void {
  for (let row = 0; row < frame.height; row += 1) {
    for (let column = 0; column < frame.width; column += 1) {
      const source = (row * frame.width + column) * 4;
      const destination = ((frame.top + row) * canvasWidth + frame.left + column) * 4;
      const alpha = frame.patch[source + 3] / 255;
      if (alpha <= 0) continue;
      if (alpha >= 1) {
        pixels[destination] = frame.patch[source];
        pixels[destination + 1] = frame.patch[source + 1];
        pixels[destination + 2] = frame.patch[source + 2];
        pixels[destination + 3] = 255;
        continue;
      }
      const destinationAlpha = pixels[destination + 3] / 255;
      const resultAlpha = alpha + destinationAlpha * (1 - alpha);
      if (resultAlpha <= 0) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[destination + channel] = Math.round(
          (frame.patch[source + channel] * alpha
            + pixels[destination + channel] * destinationAlpha * (1 - alpha))
            / resultAlpha,
        );
      }
      pixels[destination + 3] = Math.round(resultAlpha * 255);
    }
  }
}

function clearAnimationCanvas(animation: AnimatedGifData, pixels: Uint8Array): void {
  pixels.fill(0);
  const firstFrame = animation.frames[0];
  if (!firstFrame || typeof firstFrame.transparentIndex === 'number') return;

  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = animation.backgroundColor[0];
    pixels[index + 1] = animation.backgroundColor[1];
    pixels[index + 2] = animation.backgroundColor[2];
    pixels[index + 3] = 255;
  }
}

/** Creates the fully composited first frame and state for advancing the animation. */
export function createAnimatedGifState(animation: AnimatedGifData): AnimatedGifState {
  const state: AnimatedGifState = {
    pixels: new Uint8Array(animation.width * animation.height * 4),
    frameIndex: -1,
    restorePixels: null,
  };
  clearAnimationCanvas(animation, state.pixels);
  advanceAnimatedGifFrame(animation, state, 0);
  return state;
}

/** Applies the next decoded GIF patch, including disposal and transparent-pixel handling. */
export function advanceAnimatedGifFrame(
  animation: AnimatedGifData,
  state: AnimatedGifState,
  nextFrameIndex: number,
): void {
  const previousFrame = animation.frames[state.frameIndex];
  if (nextFrameIndex === 0 && state.frameIndex >= 0) {
    clearAnimationCanvas(animation, state.pixels);
    state.restorePixels = null;
  } else if (previousFrame?.disposalType === 2) {
    fillRect(
      state.pixels,
      animation.width,
      previousFrame,
      animation.backgroundColor,
      typeof previousFrame.transparentIndex === 'number' ? 0 : 255,
    );
    state.restorePixels = null;
  } else if (previousFrame?.disposalType === 3 && state.restorePixels) {
    state.pixels.set(state.restorePixels);
    state.restorePixels = null;
  }

  const frame = animation.frames[nextFrameIndex];
  if (!frame) return;
  state.restorePixels = frame.disposalType === 3 ? new Uint8Array(state.pixels) : null;
  drawPatch(state.pixels, animation.width, frame);
  state.frameIndex = nextFrameIndex;
}
