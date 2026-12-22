import assert from 'node:assert/strict';
import test from 'node:test';
import { isCloudflareWorkersHost, optionalApiBase, optionalApiDomain } from './optionalApi.ts';

test('Cloudflare Workers static hosts do not use an optional Replit API origin', () => {
  assert.equal(isCloudflareWorkersHost('fopnpcombatcalculator.shawaeron.workers.dev'), true);
  assert.equal(isCloudflareWorkersHost('localhost'), false);

  const previousDomain = process.env.EXPO_PUBLIC_DOMAIN;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  process.env.EXPO_PUBLIC_DOMAIN = 'api.example.test';
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { hostname: 'fopnpcombatcalculator.shawaeron.workers.dev' } },
  });
  try {
    assert.equal(optionalApiBase(), null);
    assert.equal(optionalApiDomain(), null);
  } finally {
    if (previousDomain === undefined) delete process.env.EXPO_PUBLIC_DOMAIN;
    else process.env.EXPO_PUBLIC_DOMAIN = previousDomain;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete (globalThis as { window?: unknown }).window;
  }
});

test('configured API origins normalize to HTTPS and skip Cloudflare-only defaults', () => {
  const previousDomain = process.env.EXPO_PUBLIC_DOMAIN;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  process.env.EXPO_PUBLIC_DOMAIN = 'https://api.example.test/path';
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { hostname: 'localhost' } },
  });
  try {
    assert.equal(optionalApiBase(), 'https://api.example.test');
    assert.equal(optionalApiDomain(), 'api.example.test');
  } finally {
    if (previousDomain === undefined) delete process.env.EXPO_PUBLIC_DOMAIN;
    else process.env.EXPO_PUBLIC_DOMAIN = previousDomain;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete (globalThis as { window?: unknown }).window;
  }
});
