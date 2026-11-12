import UPNG from 'upng-js';

export type BasisKtx2Module = {
  KTX2File: new (data: Uint8Array) => {
    isValid(): boolean;
    getWidth(): number;
    getHeight(): number;
    getLevels(): number;
    getLayers(): number;
    getFaces(): number;
    startTranscoding(): boolean;
    getImageTranscodedSizeInBytes(level: number, layer: number, face: number, format: number): number;
    transcodeImage(
      destination: Uint8Array,
      level: number,
      layer: number,
      face: number,
      format: number,
      flags: number,
      channel0: number,
      channel1: number,
    ): boolean;
    close(): void;
    delete(): void;
  };
};

const RGBA32 = 13;

/** Decode one 2D Basis/KTX2 image to a portable PNG. */
export async function decodeKtx2WithBasis(basis: BasisKtx2Module, bytes: Uint8Array): Promise<Uint8Array> {
  const texture = new basis.KTX2File(bytes);
  try {
    if (!texture.isValid()) throw new Error('Unsupported KTX2 texture.');
    const width = texture.getWidth();
    const height = texture.getHeight();
    if (!width || !height || texture.getLevels() < 1
      || texture.getLayers() > 1 || texture.getFaces() !== 1) {
      throw new Error('Unsupported KTX2 texture.');
    }
    if (!texture.startTranscoding()) throw new Error('KTX2 transcoding could not start.');

    const decodedSize = texture.getImageTranscodedSizeInBytes(0, 0, 0, RGBA32);
    if (decodedSize !== width * height * 4) throw new Error('KTX2 texture dimensions are invalid.');
    const rgba = new Uint8Array(decodedSize);
    if (!texture.transcodeImage(rgba, 0, 0, 0, RGBA32, 0, -1, -1)) {
      throw new Error('KTX2 texture transcoding failed.');
    }

    const rgbaBuffer = rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength);
    return new Uint8Array(UPNG.encode([rgbaBuffer], width, height, 0));
  } finally {
    texture.close();
    texture.delete();
  }
}
