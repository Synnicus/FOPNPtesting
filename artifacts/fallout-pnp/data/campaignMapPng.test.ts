import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campaignMapPngFilename,
  campaignMapPngOutputSize,
  decodeCampaignMapPngBase64,
} from './campaignMapPng.ts';

test('map PNG export preserves source dimensions for normal-sized maps', () => {
  assert.deepEqual(campaignMapPngOutputSize({ imageWidth: 2048, imageHeight: 1024 }), {
    width: 2048,
    height: 1024,
  });
});

test('map PNG export bounds large images without changing their aspect ratio', () => {
  const size = campaignMapPngOutputSize({ imageWidth: 10_000, imageHeight: 5_000 });
  assert.deepEqual(size, { width: 6000, height: 3000 });
  assert.ok(size.width * size.height <= 18_000_000);
});

test('maps without stored image dimensions receive a usable export canvas size', () => {
  assert.deepEqual(campaignMapPngOutputSize({}), { width: 1600, height: 1000 });
});

test('legacy maps use detected artwork dimensions when metadata is missing', () => {
  assert.deepEqual(campaignMapPngOutputSize({}, { width: 1280, height: 720 }), {
    width: 1280,
    height: 720,
  });
});

test('PNG data is decoded to bytes and filenames are made safe', () => {
  const bytes = decodeCampaignMapPngBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ZLsAAAAASUVORK5CYII=',
  );
  assert.deepEqual(Array.from(bytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(campaignMapPngFilename('Map of the Wasteland'), 'Map-of-the-Wasteland.png');
  assert.equal(campaignMapPngFilename(' /// '), 'campaign-map.png');
  assert.throws(() => decodeCampaignMapPngBase64('not-base64'));
});
