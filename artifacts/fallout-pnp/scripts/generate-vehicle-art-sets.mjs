// Generates top, front, back and side art for every built-in vehicle with Gemini, using the
// GEMINI_IMAGE_GENERATION secret directly (never the Replit AI proxy).
// Usage: node scripts/generate-vehicle-art-sets.mjs [--only=id1,id2] [--views=top,side]
// Layers per view: <id>[-view]-fill.png (black body silhouette) and <id>[-view]-lines.png (white detail lines).
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import UPNG from 'upng-js';

const apiKey = process.env.GEMINI_IMAGE_GENERATION;
if (!apiKey) throw new Error('GEMINI_IMAGE_GENERATION must be set.');
const MODEL = 'gemini-2.5-flash-image';
const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(here, '../assets/images/vehicle-token-art');
await mkdir(outputDir, { recursive: true });

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.split('=')[1]?.split(',');
const onlyIds = arg('only');
const onlyViews = arg('views');

// kind: fallout = Fallout-specific retro design, generic = real-world style, military = technical diagram.
const vehicles = [
  ['corvega_highwayman', 'fallout', 'Corvega Highwayman', 'Fallout’s Highwayman: a large chrome-era 1950s atomic-age family sports sedan with a long rounded hood, big swept fenders, wide glass roof, tall tail fins and paired round tail lights.'],
  ['canyonero_suv', 'fallout', 'Canyonero SUV', 'A tall, boxy, oversized 1950s-style utility wagon SUV with a roof rack, heavy bumpers, a rear spare tire and a flat roof.'],
  ['roadrunner_muscle_car', 'fallout', 'Roadrunner Muscle Car', 'A low, wide 1950s hot-rod muscle coupe: very long hood with a centered scoop, wide rear haunches, fastback roof and dual exhausts.'],
  ['dune_buggy', 'generic', 'Dune Buggy', 'A light open desert dune buggy: exposed tubular roll cage, two bucket seats, tiny fenders, four fat knobby tires and an exposed rear engine.'],
  ['half_ton_truck', 'generic', 'Half-Ton Pickup', 'A mid-century half-ton pickup truck: a small enclosed cab at the front, a long open cargo bed at the rear, rounded fenders.'],
  ['two_half_ton_truck', 'generic', '2.5-Ton Cargo Truck', 'A 2.5-ton military-style cargo truck: boxy cab, long open cargo bed with side rails, six wheels (dual rear axle).'],
  ['truck_cab', 'generic', 'Semi Truck Cab', 'A heavy semi-tractor cab without trailer: long flat-nose hood, big cab, twin rear axles, exposed fifth-wheel plate behind the cab.'],
  ['truck_cab_trailer', 'generic', 'Tractor-Trailer', 'A full articulated semi truck with a long rectangular box trailer: cab at the front, long boxy trailer behind, many paired wheels.'],
  ['humvee', 'military', 'Humvee', 'A military HMMWV utility vehicle: wide angular flat-paneled body, four wheels at the corners, flat hood, roof hatch, front winch.'],
  ['bus', 'generic', 'City Bus', 'A long mid-century passenger bus: rounded front windshield, long flat roof with vent hatches, a row of side windows, rear engine hatch, wheels at the front and rear.'],
  ['sport_hawg', 'fallout', 'Sport Hawg', 'A 1950s sport-touring motorcycle seen from above: handlebars, headlamp, wide teardrop fuel tank, saddle and saddlebags, two wheels in line.'],
  ['crotchrocket', 'generic', 'Sport Bike', 'A modern sport motorcycle from above: pointed front fairing, windscreen, narrow tank and tail, two wheels in line.'],
  ['chopper', 'generic', 'Chopper', 'A custom chopper motorcycle: very long front fork, narrow front wheel, long low frame, raised ape-hanger handlebars, big rear tire.'],
  ['indian_chief', 'fallout', 'Indian Chief', 'A classic 1950s heavy cruiser motorcycle: big valanced fenders over both wheels, wide handlebars, teardrop tank, broad saddle.'],
  ['canoe', 'generic', 'Canoe', 'A narrow open canoe: pointed bow and stern, thwart seats, symmetrical gunwales.'],
  ['catamaran', 'generic', 'Catamaran', 'A small sailing catamaran: two long parallel hulls joined by a trampoline deck, a mast with boom and furled sail.'],
  ['hot_air_balloon', 'generic', 'Hot Air Balloon', 'A hot-air balloon from above: a huge round envelope made of gore panels with a small square wicker basket and burner. Front/back/side views show the balloon envelope above a small basket with ropes.'],
  ['ultralight', 'generic', 'Ultralight Aircraft', 'A simple ultralight aircraft: open tube-frame fuselage, a pusher propeller, a long straight wing, a small tailplane. Seen from above with the nose at the top.'],
  ['bradley_m2_ifv', 'military', 'Bradley M2 IFV', 'M2 Bradley infantry fighting vehicle: angular tracked hull, side tracks, offset turret with 25mm cannon and TOW launcher box.'],
  ['dragoon_apc', 'military', 'Dragoon APC', 'A wheeled armored personnel carrier (V-100/LAV style): boxy sloped hull, four wheels each side, a small roof turret.'],
  ['lav_150_st', 'military', 'Cadillac-Gage LAV-150 ST', 'A V-150 Commando 4x4 armored car: angular sloped hull, four wheels, a two-man turret with a 20mm cannon.'],
  ['m60a2', 'military', 'M60A2 Patton Tank', 'M60A2 Starship main battle tank: tall angular cast turret with a big commander cupola, short 152mm gun, tracked hull with road wheels.'],
  ['m551_sheridan', 'military', 'M551 Sheridan', 'M551 Sheridan light tank: wide flat turret with a short large-bore 152mm gun, tracked hull, small commander cupola.'],
  ['m1a1_abrams', 'military', 'M1A1 Abrams', 'M1A1 Abrams main battle tank: flat angular turret, long 120mm gun, wide tracks with side skirts.'],
];

const VIEW_PROMPTS = {
  top: 'STRICT orthographic top-down plan view from directly above, no perspective, no tilt. The vehicle FRONT points straight toward the TOP edge, the rear toward the bottom. Perfectly left-right symmetrical about the vertical centerline. Portrait canvas.',
  side: 'This is a SIDE ELEVATION, NOT a top view: we see the vehicle’s wheels/tracks from the side, its height and its profile, exactly like a side blueprint drawing. STRICT orthographic side elevation (profile) from the vehicle’s RIGHT side, no perspective. The FRONT of the vehicle points to the RIGHT edge. Wheels/tracks/hull sit on an imaginary flat ground line at the bottom; the full vehicle length spans the width of the canvas.',
  front: 'This is a FRONT ELEVATION, NOT a top view: we see the vehicle’s height and width as if standing in front of it. STRICT orthographic FRONT elevation, looking straight at the vehicle’s front, no perspective, perfectly symmetrical. Wheels/tracks sit on a flat imaginary ground line at the bottom.',
  back: 'This is a REAR ELEVATION, NOT a top view: we see the vehicle’s height and width as if standing behind it. STRICT orthographic REAR elevation, looking straight at the vehicle’s back end, no perspective, perfectly symmetrical. Wheels/tracks sit on a flat imaginary ground line at the bottom.',
};

const KIND_STYLE = {
  fallout: 'Retro-futuristic Fallout / 1950s atomic-age design language with rounded chrome-era forms, adapted to the description.',
  generic: 'Realistic proportions and recognizable real-world design for this kind of vehicle.',
  military: 'Render it like a black-and-white military recognition technical diagram / blueprint plan: precise, hard-edged, true to the real vehicle.',
};

const sharedStyle = [
  'Game-token art for a tabletop combat map. One single vehicle only.',
  'Solid pure BLACK silhouette fill for the whole vehicle body on a pure WHITE background.',
  'Details (windows, doors, hatches, panel seams, wheels, tracks, turret rings, cargo beds) are drawn as clean thin pure WHITE lines and shapes inside the black body.',
  'Strictly two colors, black and white: no gray, no gradients, no shading, no texture, no shadows, no ground, no scenery, no text, no logos, no labels, no border, no antennas or whips, no ground line, no dimension lines.',
  'Center the entire vehicle with a small even margin, completely inside the canvas.',
].join(' ');

function exactArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function callGemini(parts) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'] } }),
  });
  if (!response.ok) throw new Error(`Gemini ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const json = await response.json();
  const part = json.candidates?.[0]?.content?.parts?.find(candidate => candidate.inlineData?.data);
  if (!part) throw new Error('Gemini returned no image.');
  return { data: part.inlineData.data, mimeType: part.inlineData.mimeType ?? 'image/png' };
}

function decodePng(base64, mimeType) {
  if (!mimeType.toLowerCase().includes('png')) throw new Error(`Expected PNG, got ${mimeType}.`);
  const decoded = UPNG.decode(exactArrayBuffer(Buffer.from(base64, 'base64')));
  return { width: decoded.width, height: decoded.height, pixels: new Uint8Array(UPNG.toRGBA8(decoded)[0]) };
}

const luma = (p, o) => p[o] * 0.299 + p[o + 1] * 0.587 + p[o + 2] * 0.114;

/** Turn a black-body / white-detail image into a white body mask layer and a white detail layer. */
function processView(view, image, tallProfile = false) {
  const { width, height, pixels } = image;
  const outside = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  let head = 0, tail = 0;
  const seed = index => {
    if (!outside[index] && luma(pixels, index * 4) > 200) { outside[index] = 1; queue[tail++] = index; }
  };
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { seed(y * width); seed(y * width + width - 1); }
  while (head < tail) {
    const i = queue[head++], x = i % width;
    if (x > 0) seed(i - 1);
    if (x + 1 < width) seed(i + 1);
    if (i >= width) seed(i - width);
    if (i + width < width * height) seed(i + width);
  }
  let minX = width, minY = height, maxX = -1, maxY = -1, body = 0, dark = 0;
  for (let i = 0; i < width * height; i++) {
    if (outside[i]) continue;
    body++;
    if (luma(pixels, i * 4) < 110) dark++;
    const x = i % width, y = (i - x) / width;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (body < 2000 || dark < body * 0.35) throw new Error(`${view}: body too small or not black enough (${body}/${dark}).`);
  if (minX <= 1 || minY <= 1 || maxX >= width - 2 || maxY >= height - 2) throw new Error(`${view}: vehicle touches the canvas edge.`);
  const pad = Math.max(6, Math.round(Math.max(maxX - minX, maxY - minY) * 0.03));
  const left = Math.max(0, minX - pad), top = Math.max(0, minY - pad);
  const right = Math.min(width - 1, maxX + pad), bottom = Math.min(height - 1, maxY + pad);
  const cw = right - left + 1, ch = bottom - top + 1;
  const scale = Math.min(1, 640 / Math.max(cw, ch));
  const ow = Math.max(1, Math.round(cw * scale)), oh = Math.max(1, Math.round(ch * scale));
  const fill = new Uint8Array(ow * oh * 4), lines = new Uint8Array(ow * oh * 4);
  let fillCount = 0, lineCount = 0;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    // Area-average the source block so thin white lines survive downscaling.
    const x0 = left + Math.floor(x / scale), x1 = Math.max(x0 + 1, left + Math.floor((x + 1) / scale));
    const y0 = top + Math.floor(y / scale), y1 = Math.max(y0 + 1, top + Math.floor((y + 1) / scale));
    let n = 0, bodyN = 0, light = 0;
    for (let sy = y0; sy < y1 && sy < height; sy++) for (let sx = x0; sx < x1 && sx < width; sx++) {
      const si = sy * width + sx;
      n++;
      if (!outside[si]) { bodyN++; light += luma(pixels, si * 4); }
    }
    if (!n || !bodyN) continue;
    const bodyAlpha = Math.round(255 * bodyN / n);
    const lineAlpha = Math.round(bodyAlpha * Math.max(0, Math.min(1, (light / bodyN - 90) / 120)));
    const o = (y * ow + x) * 4;
    fill[o] = fill[o + 1] = fill[o + 2] = 0; fill[o + 3] = bodyAlpha;
    lines[o] = lines[o + 1] = lines[o + 2] = 255; lines[o + 3] = lineAlpha;
    if (bodyAlpha > 10) fillCount++;
    if (lineAlpha > 10) lineCount++;
  }
  if (fillCount < 1500 || lineCount < 100) throw new Error(`${view}: layers too sparse (fill ${fillCount}, lines ${lineCount}).`);
  if (fillCount / (ow * oh) < 0.07) throw new Error(`${view}: body covers too little of its bounds.`);
  const aspect = ow / oh;
  if (view === 'side' && aspect < 1.1 && !tallProfile) throw new Error(`${view}: side view must be wider than tall (${aspect.toFixed(2)}).`);
  return { fill, lines, width: ow, height: oh, fillCount, lineCount, aspect };
}

const png = (pixels, w, h) => Buffer.from(UPNG.encode([pixels.buffer], w, h, 0));
const suffix = view => (view === 'top' ? '' : `-${view}`);

async function generateSet([id, kind, name, description]) {
  const views = onlyViews ?? ['top', 'front', 'back', 'side'];
  const order = ['top', 'front', 'back', 'side'];
  for (const view of order) {
    if (!views.includes(view)) continue;
    const textFor = refText => `${sharedStyle} ${KIND_STYLE[kind]} ${VIEW_PROMPTS[view]} Vehicle: ${name}. ${description}${refText}`;
    let result;
    for (let attempt = 1; ; attempt++) {
      try {
        const parts = [{ text: textFor('') }];
        const generated = await callGemini(parts);
        const decoded = decodePng(generated.data, generated.mimeType);
        result = processView(view, decoded, ['hot_air_balloon', 'catamaran'].includes(id));
        break;
      } catch (error) {
        if (attempt >= 10) throw new Error(`${id} ${view}: ${error.message}`);
        console.warn(`Retry ${id} ${view} (${attempt}): ${error.message}`);
      }
    }
    if (!views.includes(view)) continue;
    await Promise.all([
      writeFile(resolve(outputDir, `${id}${suffix(view)}-fill.png`), png(result.fill, result.width, result.height)),
      writeFile(resolve(outputDir, `${id}${suffix(view)}-lines.png`), png(result.lines, result.width, result.height)),
    ]);
    console.info(`${id} ${view}: ${result.width}x${result.height} fill ${result.fillCount} lines ${result.lineCount}`);
  }
}

const queue = vehicles.filter(([id]) => !onlyIds || onlyIds.includes(id));
const failures = [];
let next = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (next < queue.length) {
    const vehicle = queue[next++];
    try { await generateSet(vehicle); } catch (error) { failures.push(error.message); console.error(error.message); }
  }
}));
if (failures.length) { console.error(`${failures.length} failures`); process.exit(1); }
console.info(`Generated ${queue.length} vehicle art sets.`);
