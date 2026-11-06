import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceAnimatedGifFrame,
  createAnimatedGifState,
  decodeAnimatedGifDataUri,
} from './animatedGif.ts';

const twoFrameGif = `data:image/gif;base64,${Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 0x80, 0, 0,
  255, 0, 0, 0, 255, 0,
  0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0,
  0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x4c, 0x01, 0,
  0x3b,
]).toString('base64')}`;

test('animated GIF decoder composites successive frames and loops to the first frame', () => {
  const animation = decodeAnimatedGifDataUri(twoFrameGif);
  assert.ok(animation);
  assert.equal(animation.width, 1);
  assert.equal(animation.height, 1);
  assert.equal(animation.frames.length, 2);
  assert.ok(animation.frames.every(frame => frame.delayMs >= 20));

  const state = createAnimatedGifState(animation);
  assert.deepEqual([...state.pixels], [255, 0, 0, 255]);
  advanceAnimatedGifFrame(animation, state, 1);
  assert.deepEqual([...state.pixels], [0, 255, 0, 255]);
  advanceAnimatedGifFrame(animation, state, 0);
  assert.deepEqual([...state.pixels], [255, 0, 0, 255]);
});

test('animated GIF decoder rejects non-GIF and unsafe dimensions', () => {
  assert.equal(decodeAnimatedGifDataUri('data:image/png;base64,AAAA'), null);
  const oversized = `data:image/gif;base64,${Buffer.from([
    71, 73, 70, 56, 57, 97, 1, 8, 1, 0, 0, 0, 0, 0x3b,
  ]).toString('base64')}`;
  assert.equal(decodeAnimatedGifDataUri(oversized), null);
});

test('GIF disposal clears a transparent frame region before drawing the next patch', () => {
  const animation = {
    width: 2,
    height: 1,
    backgroundColorIndex: 1,
    backgroundColor: [0, 0, 0] as [number, number, number],
    frames: [
      {
        left: 0,
        top: 0,
        width: 2,
        height: 1,
        delayMs: 100,
        disposalType: 2,
        transparentIndex: 0,
        patch: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]),
      },
      {
        left: 1,
        top: 0,
        width: 1,
        height: 1,
        delayMs: 100,
        disposalType: 0,
        transparentIndex: 0,
        patch: new Uint8ClampedArray([0, 255, 0, 255]),
      },
    ],
  };
  const state = createAnimatedGifState(animation);
  assert.deepEqual([...state.pixels], [255, 0, 0, 255, 0, 0, 0, 0],
    'transparent pixels stay clear even when the transparency and background indices differ');
  advanceAnimatedGifFrame(animation, state, 1);
  assert.deepEqual([...state.pixels], [0, 0, 0, 0, 0, 255, 0, 255]);
});

test('GIF loop reset keeps the unused logical-screen background transparent', () => {
  const animation = {
    width: 2,
    height: 1,
    backgroundColorIndex: 0,
    backgroundColor: [12, 34, 56] as [number, number, number],
    frames: [
      {
        left: 0,
        top: 0,
        width: 1,
        height: 1,
        delayMs: 100,
        disposalType: 0,
        transparentIndex: 1,
        patch: new Uint8ClampedArray([255, 0, 0, 255]),
      },
      {
        left: 1,
        top: 0,
        width: 1,
        height: 1,
        delayMs: 100,
        disposalType: 0,
        transparentIndex: 1,
        patch: new Uint8ClampedArray([0, 255, 0, 255]),
      },
    ],
  };
  const state = createAnimatedGifState(animation);
  assert.deepEqual([...state.pixels], [255, 0, 0, 255, 0, 0, 0, 0]);
  advanceAnimatedGifFrame(animation, state, 1);
  advanceAnimatedGifFrame(animation, state, 0);
  assert.deepEqual([...state.pixels], [255, 0, 0, 255, 0, 0, 0, 0],
    'looping clears the previous frame without painting the logical-screen background');
});
