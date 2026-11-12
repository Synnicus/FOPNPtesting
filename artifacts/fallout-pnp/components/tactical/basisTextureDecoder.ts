import { Asset } from 'expo-asset';
import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';
import BASIS from './assets/basis_transcoder.mjs';
import { decodeKtx2WithBasis, type BasisKtx2Module } from './basisKtx2';

type BasisModule = BasisKtx2Module & {
  initializeBasis(): void;
};

let modulePromise: Promise<BasisModule> | undefined;

function decodeBase64(value: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = value.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let buffer = 0, bits = 0, offset = 0;
  for (let i = 0; i < clean.length; i++) {
    const digit = alphabet.indexOf(clean[i]);
    if (digit < 0) throw new Error('The Basis transcoder file is invalid.');
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = (buffer >> bits) & 255;
    }
  }
  return bytes;
}

async function loadBasisModule(): Promise<BasisModule> {
  const wasmAsset = Asset.fromModule(require('./assets/basis_transcoder.wasm'));
  await wasmAsset.downloadAsync();
  if (!wasmAsset.localUri) throw new Error('The Basis transcoder could not be loaded.');

  let wasmBinary: Uint8Array;
  if (Platform.OS === 'web') {
    const response = await fetch(wasmAsset.localUri);
    if (!response.ok) throw new Error('The Basis transcoder could not be loaded.');
    wasmBinary = new Uint8Array(await response.arrayBuffer());
  } else {
    wasmBinary = decodeBase64(await new ExpoFile(wasmAsset.localUri).base64());
  }

  const module = await BASIS({ wasmBinary }) as BasisModule;
  module.initializeBasis();
  return module;
}

/** Decode a 2D KTX2/Basis texture to a portable PNG for Expo GL and browser WebGL. */
export async function decodeKtx2ToPng(bytes: Uint8Array): Promise<Uint8Array> {
  modulePromise ??= loadBasisModule();
  const basis = await modulePromise;
  return decodeKtx2WithBasis(basis, bytes);
}
