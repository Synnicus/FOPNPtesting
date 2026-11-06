import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import UPNG from 'upng-js';
import { batchProcess } from '../../../lib/integrations-gemini-ai/src/batch/utils.ts';
import { generateImage } from '../../../lib/integrations-gemini-ai/src/image/client.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(here, '../assets/images/vehicle-token-art');
await mkdir(outputDir, { recursive: true });

const vehicles = [
  ['corvega_highwayman', 'Corvega Highwayman', 'A roomy late-1950s family sports coupe: broad long hood, swept rounded fenders, wide glass roof, elegant tail fins and paired rear lights.'],
  ['canyonero_suv', 'Canyonero SUV', 'A rugged tall 1950s utility wagon: boxy raised roof, heavy fenders, roof rack, rear-mounted spare tire and reinforced bumpers.'],
  ['roadrunner_muscle_car', 'Roadrunner Muscle Car', 'A low, wide 1950s muscle coupe: extra-long hood with centered scoop, muscular rear haunches, broad tires, fastback roof and bold paired exhausts.'],
  ['dune_buggy', 'Dune Buggy', 'A light improvised desert buggy: exposed symmetrical tubular roll cage, open two-seat cockpit, tiny front fenders, four oversized knobby tires and rear engine.'],
  ['half_ton_truck', 'Half-Ton Truck', 'A compact 1950s pickup: small enclosed cab at the front, long open cargo bed at the rear, rounded front fenders and four visible wheels.'],
  ['two_half_ton_truck', '2.5-Ton Truck', 'A large rugged freight truck: short cab at the front, long open flatbed at the rear, six wheels and heavy-duty squared fenders.'],
  ['truck_cab', 'Truck Cab', 'A heavy 1950s semi-tractor without a trailer: broad cab at the front, twin rear axles, visible fifth-wheel coupling at the back and wide fenders.'],
  ['truck_cab_trailer', 'Truck Cab and Trailer', 'A complete long-haul tractor-trailer: distinctive short cab at the front, long rectangular box trailer behind it, centered articulation joint and paired wheel sets.'],
  ['humvee', 'Humvee', 'A compact military utility vehicle: angular armored 1950s jeep-like body, four widely spaced wheels, squared fenders, roof hatch and front winch.'],
  ['bus', 'Bus', 'A long rounded 1950s passenger bus: broad curved front windshield, elongated roof, orderly paired side-window rows, rear engine grille and six wheels.'],
  ['sport_hawg', 'Sport Hawg', 'A sturdy 1950s sport-touring motorcycle: centered front wheel and headlamp, broad fuel tank, compact fairing, saddle and paired rear bags.'],
  ['crotchrocket', 'Crotchrocket', 'A compact high-speed sport motorcycle: pointed front fairing and headlamp, low aerodynamic body, narrow centerline tank and two aligned wheels.'],
  ['chopper', 'Chopper', 'A custom 1950s chopper motorcycle: very long front fork, narrow front wheel, stretched frame, large rear wheel, raised handlebars and elongated tank.'],
  ['indian_chief', 'Indian Chief', 'A classic heavy cruiser motorcycle: large valanced front and rear fenders, wide handlebars, centered teardrop tank, broad saddle and two aligned wheels.'],
  ['canoe', 'Canoe', 'A long narrow open canoe viewed from directly overhead: pointed bow at the front, pointed stern at the rear, centered seats and clean symmetrical gunwales.'],
  ['catamaran', 'Catamaran', 'A small retro sailing catamaran: two long parallel hulls, centered connecting deck, symmetric mast and rigging, pointed bow at the front.'],
  ['hot_air_balloon', 'Hot Air Balloon', 'A top-down hot-air balloon token: large round ribbed envelope centered over a small square basket, symmetrical burner rig, with the basket and small front marker at the top.'],
  ['ultralight', 'Ultralight', 'A simple 1950s ultralight aircraft: narrow open-frame fuselage, centered front propeller and nose at the top, long straight wings, tailplane at the bottom.'],
  ['bradley_m2_ifv', 'Bradley M2 IFV', 'A tracked infantry fighting vehicle: wide armored hull, two continuous side tracks, centered low turret and short cannon pointed toward the front.'],
  ['dragoon_apc', 'Dragoon APC', 'An amphibious armored personnel carrier: broad angular hull, four paired road wheels per side, front water-deflector plate and small centered roof weapon.'],
  ['lav_150_st', 'Cadillac-Gage LAV-150 ST', 'A compact six-wheeled armored scout car: tapered front hull, three wheels per side, centered low turret with a short forward cannon.'],
  ['m60a2', 'M60A2 Tank', 'A heavy mid-century tank: broad continuous tracks, angular hull, low rounded turret and long cannon centered and pointing forward.'],
  ['m551_sheridan', 'M551 Sheridan', 'A lightweight airborne tank: compact hull, broad tracks, distinctive centered turret and long forward cannon with a compact missile launcher.'],
  ['m1a1_abrams', 'M1A1 Abrams', 'A modern heavy battle tank reimagined with 1950s retro-futurist styling: wide tracks, sloped hull, angular turret and long centered forward cannon.'],
];

const stylePrompt = [
  'Create one clean vehicle token illustration for a tabletop combat map.',
  'STRICT orthographic bird’s-eye view from directly above; no perspective, no 3/4 view, no tilt.',
  'Portrait-oriented canvas. Center the entire vehicle and leave a small, even margin.',
  'The vehicle’s FRONT, nose, windshield, hood, grille, or bow must point straight toward the TOP edge; the rear points toward the BOTTOM edge.',
  'Make it perfectly bilaterally symmetrical left-to-right across its long vertical centerline.',
  'Use only crisp solid black ink outlines and simple black interior details over a pure white vehicle body and pure white background.',
  'Bold closed outer contour, clear separated windows, wheels, tracks, hatches or deck details; few strong lines that remain readable as a small game token.',
  'Flat 2D line art only: no grayscale shading, gradients, texture, color, lighting, cast shadow, ground, scenery, grid, labels, words, logos, badges, watermark, or extra objects.',
  'Use original generic fictional design, not an exact copy of a branded vehicle.',
  'Retro-1950s American automotive design language with rounded chrome-era shaping and optimistic atomic-age forms, adapted to the vehicle description.',
].join(' ');

function exactArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function luminance(pixels, offset) {
  return Math.round(pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114);
}

function isBackgroundCandidate(pixels, offset) {
  const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
  return Math.min(r, g, b) > 210 && Math.max(r, g, b) - Math.min(r, g, b) < 38;
}

function prepareLayers(pixels, width, height) {
  const background = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  let head = 0, tail = 0;
  const seed = index => {
    if (!background[index] && isBackgroundCandidate(pixels, index * 4)) {
      background[index] = 1;
      queue[tail++] = index;
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    if (x > 0) seed(index - 1);
    if (x + 1 < width) seed(index + 1);
    if (index >= width) seed(index - width);
    if (index + width < width * height) seed(index + width);
  }

  const darkX = [], darkY = [];
  let visible = 0, lightInterior = 0, darkInterior = 0;
  for (let index = 0; index < width * height; index++) {
    if (background[index]) continue;
    const luma = luminance(pixels, index * 4);
    visible++;
    if (luma > 155) lightInterior++;
    if (luma < 150) {
      darkInterior++;
      darkX.push(index % width);
      darkY.push(Math.floor(index / width));
    }
  }
  if (darkX.length < 300 || visible < 1500 || lightInterior < 700 || darkInterior < 300) {
    throw new Error(`Vehicle image failed contrast/background checks (${visible} visible, ${lightInterior} light, ${darkInterior} dark pixels).`);
  }
  darkX.sort((a, b) => a - b);
  darkY.sort((a, b) => a - b);
  const q = Math.floor(darkX.length * 0.003);
  const pad = Math.max(8, Math.round(Math.max(darkX.at(-1 - q) - darkX[q], darkY.at(-1 - q) - darkY[q]) * 0.045));
  const left = Math.max(0, darkX[q] - pad);
  const right = Math.min(width - 1, darkX.at(-1 - q) + pad);
  const top = Math.max(0, darkY[q] - pad);
  const bottom = Math.min(height - 1, darkY.at(-1 - q) + pad);
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;
  if (cropWidth < 120 || cropHeight < 160) throw new Error('Vehicle art crop is too small.');

  const source = new Uint8Array(cropWidth * cropHeight * 4);
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const sourceIndex = ((top + y) * width + left + x);
      const destination = (y * cropWidth + x) * 4;
      const gray = luminance(pixels, sourceIndex * 4);
      source[destination] = source[destination + 1] = source[destination + 2] = gray;
      source[destination + 3] = background[sourceIndex] ? 0 : pixels[sourceIndex * 4 + 3];
    }
  }

  // Mirror the left and right halves into exact bilateral symmetry without rotating the front.
  const symmetric = new Uint8Array(source.length);
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < Math.floor(cropWidth / 2); x++) {
      const leftOffset = (y * cropWidth + x) * 4;
      const rightOffset = (y * cropWidth + cropWidth - 1 - x) * 4;
      const grayLeft = source[leftOffset];
      const grayRight = source[rightOffset];
      const alphaLeft = source[leftOffset + 3];
      const alphaRight = source[rightOffset + 3];
      const gray = alphaLeft === 0 ? grayRight
        : alphaRight === 0 ? grayLeft
          : Math.abs(grayLeft - grayRight) > 72 ? Math.min(grayLeft, grayRight)
            : Math.round((grayLeft + grayRight) / 2);
      const alpha = Math.max(alphaLeft, alphaRight);
      for (const offset of [leftOffset, rightOffset]) {
        symmetric[offset] = symmetric[offset + 1] = symmetric[offset + 2] = gray;
        symmetric[offset + 3] = alpha;
      }
    }
    if (cropWidth % 2) {
      const center = (y * cropWidth + Math.floor(cropWidth / 2)) * 4;
      symmetric.set(source.subarray(center, center + 4), center);
    }
  }

  let fillCount = 0, lineCount = 0, symmetryDiff = 0;
  const fill = new Uint8Array(symmetric.length);
  const lines = new Uint8Array(symmetric.length);
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const offset = (y * cropWidth + x) * 4;
      const gray = symmetric[offset];
      const visibleAlpha = symmetric[offset + 3];
      if (!visibleAlpha) continue;
      const fillAlpha = Math.round(visibleAlpha * Math.max(0, Math.min(1, (gray - 100) / 155)));
      const lineAlpha = Math.round(visibleAlpha * Math.max(0, Math.min(1, (205 - gray) / 175)));
      if (fillAlpha > 10) fillCount++;
      if (lineAlpha > 10) lineCount++;
      fill[offset] = fill[offset + 1] = fill[offset + 2] = 255;
      fill[offset + 3] = fillAlpha;
      lines[offset] = lines[offset + 1] = lines[offset + 2] = 0;
      lines[offset + 3] = lineAlpha;
      const mirror = (y * cropWidth + cropWidth - 1 - x) * 4;
      if (symmetric[offset + 3] !== symmetric[mirror + 3] || gray !== symmetric[mirror]) symmetryDiff++;
    }
  }
  if (fillCount < 800 || lineCount < 300 || symmetryDiff !== 0) {
    throw new Error(`Vehicle layers failed validation (fill ${fillCount}, lines ${lineCount}, asymmetry ${symmetryDiff}).`);
  }
  return { fill, lines, width: cropWidth, height: cropHeight, fillCount, lineCount };
}

function pngFor(pixels, width, height) {
  return Buffer.from(UPNG.encode([pixels.buffer], width, height, 0));
}

const results = await batchProcess(
  vehicles,
  async ([id, name, description]) => {
    const prompt = `${stylePrompt} Vehicle to illustrate: ${name}. Distinctive top-down design: ${description}`;
    const generated = await generateImage(prompt);
    if (!generated.mimeType.toLowerCase().includes('png')) {
      throw new Error(`Gemini returned ${generated.mimeType} instead of PNG for ${name}.`);
    }
    const bytes = Buffer.from(generated.b64_json, 'base64');
    const decoded = UPNG.decode(exactArrayBuffer(bytes));
    const rgba = new Uint8Array(UPNG.toRGBA8(decoded)[0]);
    const layers = prepareLayers(rgba, decoded.width, decoded.height);
    await Promise.all([
      writeFile(resolve(outputDir, `${id}-fill.png`), pngFor(layers.fill, layers.width, layers.height)),
      writeFile(resolve(outputDir, `${id}-lines.png`), pngFor(layers.lines, layers.width, layers.height)),
    ]);
    console.info(`Prepared ${name}: ${layers.width}×${layers.height}, ${layers.fillCount} fill pixels, ${layers.lineCount} line pixels, exact mirror symmetry.`);
    return id;
  },
  { concurrency: 2, retries: 5 },
);

console.info(`Generated and checked ${results.length} Gemini vehicle token sets in ${outputDir}`);
