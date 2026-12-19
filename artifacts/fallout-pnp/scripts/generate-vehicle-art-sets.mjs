// Generates top, front, back and side art for every built-in vehicle with Gemini, using the
// GEMINI_IMAGE_GENERATION secret directly (never the Replit AI proxy).
// Usage: node scripts/generate-vehicle-art-sets.mjs [--only=id1,id2] [--views=top,side] [--attempts=1]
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
const attemptsArg = arg('attempts')?.[0];
const maxAttempts = attemptsArg === undefined ? 10 : Number(attemptsArg);
if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
  throw new Error('--attempts must be an integer from 1 to 10.');
}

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
  ['dragoon_apc', 'military', 'Dragoon APC', 'A V-100 Commando-style amphibious 4x4 armored personnel carrier: broad faceted hull with steeply sloped nose and rear armor, exactly four large road wheels on each side with visible hubs and wheel arches, crisp horizontal armor-panel seams, roof hatches and periscope blocks, and a compact centered rotating turret with a short machine-gun mount. Keep all eight wheels, hull panels, and turret attached to one coherent vehicle silhouette.'],
  ['lav_150_st', 'military', 'Cadillac-Gage LAV-150 ST', 'A V-150 Commando 4x4 armored car: angular sloped hull, four wheels, a two-man turret with a 20mm cannon.'],
  ['m60a2', 'military', 'M60A2 Patton Tank', 'M60A2 Starship main battle tank: tall angular cast turret with a big commander cupola, short 152mm gun, tracked hull with road wheels.'],
  ['m551_sheridan', 'military', 'M551 Sheridan', 'M551 Sheridan light tank: wide flat turret with a short large-bore 152mm gun, tracked hull, small commander cupola.'],
  ['m1a1_abrams', 'military', 'M1A1 Abrams', 'M1A1 Abrams main battle tank: flat angular turret, long 120mm gun, wide tracks with side skirts.'],
];

const VIEW_PROMPTS = {
  top: 'STRICT orthographic top-down plan view from directly above, no perspective, no tilt. The vehicle FRONT points straight toward the TOP edge, the rear toward the bottom. Perfectly left-right symmetrical about the vertical centerline. Portrait canvas.',
  side: 'This is a SIDE ELEVATION, NOT a top view: we see the vehicle’s wheels/tracks from the side, its height and its profile, exactly like a side blueprint drawing. STRICT orthographic side elevation (profile) from the vehicle’s RIGHT side, no perspective. The FRONT of the vehicle points to the RIGHT edge. Keep every wheel fully visible. No ground line or baseline.',
  front: 'This is a FRONT ELEVATION, NOT a top view: show the complete vehicle’s height and width as if standing directly in front. STRICT orthographic FRONT elevation, no perspective, perfectly symmetrical. Show the vehicle’s front wheels or tracks and clear front armor details. No ground line or baseline.',
  back: 'This is a REAR ELEVATION, NOT a top view: show the complete vehicle’s height and width as if standing directly behind it. STRICT orthographic REAR elevation, no perspective, perfectly symmetrical. Show the rear wheels or tracks and clear rear armor details. No ground line or baseline.',
};

const FOCUSED_VIEW_NOTES = {
  'lav_150_st:front': 'Show a recognizable complete V-150 armored-car front: sloped glacis, two prominent circular tire faces outside the lower left and right hull edges, each with a hub and tread, paired headlights, vision blocks, a central winch, and a defined bumper. The two front tires must be visible.',
  'lav_150_st:back': 'Show a recognizable complete V-150 armored-car rear: two prominent circular tire faces outside the lower left and right hull edges, each with a hub and tread, split rear access doors with hinges and latches, paired tail lights, and a defined bumper. The two rear tires must be visible.',
  'm1a1_abrams:front': 'Show a recognizable complete M1A1 front: centered turret and long main gun pointing toward the viewer, broad sloped glacis, two complete track ends with visible road-wheel circles and tread links, and front lights. Do not show a blank rectangular hull.',
  'dragoon_apc:top': 'For this top token view, override the vehicle description’s wheel count: show no visible wheels, tires, hubs, treads, or wheel arches anywhere. Replace them with smooth, continuous armored side panels. Keep the left and right hull edges symmetrical.',
  'dragoon_apc:front': 'STRICT FRONT ELEVATION of a V-100 armored car. The front face must show a faceted sloped hull with clearly separated armor panels, a pair of vision blocks, paired headlights, a central winch and bumper, plus two complete round tires protruding at the lower left and right, each with visible hub and tread. Do not hide the tires behind a plain rectangular hull. Do not use a mostly blank face or add lines beneath the tires.',
  'dragoon_apc:side': 'STRICT SIDE ELEVATION of a V-100 armored car, long horizontal profile at least 2.5 times wider than tall. Show exactly four complete, evenly spaced large road wheels in one row beneath the hull, centered near 10%, 35%, 65%, and 90% of the vehicle length. Give each wheel a distinct hub and tire tread. Above them draw the faceted armored hull with clear panel seams, roof hatches, and compact turret. All four wheels must be fully visible; no ground line.',
};

const VIEW_QUALITY_REQUIREMENTS = {
  'lav_150_st:front': { minimumLineRatio: 0.06 },
  'lav_150_st:back': { minimumLineRatio: 0.06 },
  'm1a1_abrams:front': { minimumLineRatio: 0.035 },
  'dragoon_apc:front': { minimumLineRatio: 0.06 },
  'dragoon_apc:side': { minimumLineRatio: 0.06, minimumAspect: 2.5 },
};

const KIND_STYLE = {
  fallout: 'Retro-futuristic Fallout / 1950s atomic-age design language with rounded chrome-era forms, adapted to the description.',
  generic: 'Realistic proportions and recognizable real-world design for this kind of vehicle.',
  military: 'Render it like a black-and-white military recognition technical diagram / blueprint plan: precise, hard-edged, true to the real vehicle.',
};

const sharedStyle = [
  'Game-token art for a tabletop combat map. One single vehicle only.',
  'The vehicle body is a solid, filled pure BLACK silhouette, not a white-filled body and not an outline-only drawing, on a pure WHITE background.',
  'Draw recognizable mechanical details as thin, crisp pure WHITE strokes inside the black body: panel seams, wheel hubs and tread, hatches, windows, hinges, lights, track links, and turret details. White detail marks must not fill broad body panels.',
  'Strictly two colors, black and white: no gray, gradients, shading, texture, shadows, ground, scenery, text, logos, labels, border, antennas, whips, baselines, ground lines, dimension lines, or detached marks.',
  'Center the complete vehicle with a small even transparent-safe margin, entirely inside the canvas.',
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

function removeDetachedHorizontalEdgeMarks(fill, lines, width, height) {
  const coverage = y => {
    let count = 0;
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (fill[offset + 3] > 10 || lines[offset + 3] > 10) count++;
    }
    return count;
  };
  const rows = Array.from({ length: height }, (_, y) => coverage(y));
  const isEdgeBand = y => y < height * 0.12 || y >= height * 0.85;
  for (let y = 0; y < height;) {
    if (!isEdgeBand(y) || rows[y] < width * 0.82) { y++; continue; }
    const start = y;
    while (y < height && isEdgeBand(y) && rows[y] >= width * 0.82) y++;
    const end = y - 1;
    if (end - start >= 3 || start === 0 || end === height - 1) continue;
    const average = rows.slice(start, end + 1).reduce((sum, count) => sum + count, 0) / (end - start + 1);
    const adjacent = Math.max(rows[start - 1], rows[end + 1]);
    if (average < adjacent * 1.35) continue;
    for (let row = start; row <= end; row++) for (let x = 0; x < width; x++) {
      const offset = (row * width + x) * 4;
      fill[offset + 3] = 0;
      lines[offset + 3] = 0;
    }
  }
}

/** Turn a black-body / white-detail image into a white body mask layer and a white detail layer. */
function processView(view, image, tallProfile = false, minimumLineRatio = 0, minimumAspect = 0) {
  const { width, height, pixels } = image;
  const foreground = new Uint8Array(width * height);
  const componentQueue = new Uint32Array(width * height);
  let largestSize = 0;
  let mainBounds = null;
  for (let index = 0; index < foreground.length; index++) {
    if (luma(pixels, index * 4) < 110) foreground[index] = 1;
  }
  for (let index = 0; index < foreground.length; index++) {
    if (foreground[index] !== 1) continue;
    let head = 0, tail = 0;
    componentQueue[tail++] = index;
    foreground[index] = 2;
    let minComponentX = width, minComponentY = height, maxComponentX = -1, maxComponentY = -1;
    while (head < tail) {
      const current = componentQueue[head++];
      const x = current % width, y = Math.floor(current / width);
      minComponentX = Math.min(minComponentX, x); minComponentY = Math.min(minComponentY, y);
      maxComponentX = Math.max(maxComponentX, x); maxComponentY = Math.max(maxComponentY, y);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const neighbor = ny * width + nx;
        if (foreground[neighbor] !== 1) continue;
        foreground[neighbor] = 2;
        componentQueue[tail++] = neighbor;
      }
    }
    if (tail > largestSize) {
      largestSize = tail;
      mainBounds = { minX: minComponentX, minY: minComponentY, maxX: maxComponentX, maxY: maxComponentY };
    }
  }
  if (!mainBounds || largestSize < 2000) throw new Error(`${view}: no coherent vehicle silhouette found.`);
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
  const { minX, minY, maxX, maxY } = mainBounds;
  let body = 0, dark = largestSize;
  for (let i = 0; i < width * height; i++) {
    if (i % width < minX || i % width > maxX || Math.floor(i / width) < minY
      || Math.floor(i / width) > maxY || outside[i]) continue;
    body++;
  }
  if (body < 2000 || dark < body * 0.12) throw new Error(`${view}: body too small or not black enough (${body}/${dark}).`);
  if (minX <= 1 || minY <= 1 || maxX >= width - 2 || maxY >= height - 2) throw new Error(`${view}: vehicle touches the canvas edge.`);
  const pad = Math.max(6, Math.round(Math.max(maxX - minX, maxY - minY) * 0.03));
  const left = Math.max(0, minX - pad), top = Math.max(0, minY - pad);
  const right = Math.min(width - 1, maxX + pad), bottom = Math.min(height - 1, maxY + pad);
  const cw = right - left + 1, ch = bottom - top + 1;
  const scale = Math.min(1, 640 / Math.max(cw, ch));
  const ow = Math.max(1, Math.round(cw * scale)), oh = Math.max(1, Math.round(ch * scale));
  const fill = new Uint8Array(ow * oh * 4), lines = new Uint8Array(ow * oh * 4);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    // Area-average the source block so thin white lines survive downscaling.
    const x0 = left + Math.floor(x / scale), x1 = Math.max(x0 + 1, left + Math.floor((x + 1) / scale));
    const y0 = top + Math.floor(y / scale), y1 = Math.max(y0 + 1, top + Math.floor((y + 1) / scale));
    let n = 0, bodyN = 0, light = 0;
    for (let sy = y0; sy < y1 && sy < height; sy++) for (let sx = x0; sx < x1 && sx < width; sx++) {
      const si = sy * width + sx;
      n++;
      const sxInVehicleBounds = sx >= minX && sx <= maxX && sy >= minY && sy <= maxY;
      if (sxInVehicleBounds && !outside[si]) { bodyN++; light += luma(pixels, si * 4); }
    }
    if (!n || !bodyN) continue;
    const bodyAlpha = Math.round(255 * bodyN / n);
    const lineAlpha = Math.round(bodyAlpha * Math.max(0, Math.min(1, (light / bodyN - 90) / 120)));
    const o = (y * ow + x) * 4;
    fill[o] = fill[o + 1] = fill[o + 2] = 0; fill[o + 3] = bodyAlpha;
    lines[o] = lines[o + 1] = lines[o + 2] = 255; lines[o + 3] = lineAlpha;
  }
  removeDetachedHorizontalEdgeMarks(fill, lines, ow, oh);
  let fillCount = 0, lineCount = 0;
  for (let offset = 3; offset < fill.length; offset += 4) {
    if (fill[offset] > 10) fillCount++;
    if (lines[offset] > 10) lineCount++;
  }
  if (fillCount < 1500 || lineCount < 100) throw new Error(`${view}: layers too sparse (fill ${fillCount}, lines ${lineCount}).`);
  if (fillCount / (ow * oh) < 0.07) throw new Error(`${view}: body covers too little of its bounds.`);
  if (minimumLineRatio > 0 && lineCount / fillCount < minimumLineRatio) {
    throw new Error(`${view}: insufficient legible detail (${(lineCount / fillCount).toFixed(3)} line-to-body ratio).`);
  }
  for (let x = 0; x < ow; x++) {
    if (fill[(0 * ow + x) * 4 + 3] || fill[((oh - 1) * ow + x) * 4 + 3]
      || lines[(0 * ow + x) * 4 + 3] || lines[((oh - 1) * ow + x) * 4 + 3]) {
      throw new Error(`${view}: crop left visible pixels on a canvas edge.`);
    }
  }
  const aspect = ow / oh;
  if (minimumAspect > 0 && aspect < minimumAspect) {
    throw new Error(`${view}: vehicle profile is too short (${aspect.toFixed(2)} aspect; expected at least ${minimumAspect.toFixed(2)}).`);
  }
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
    const textFor = refText => `${sharedStyle} ${KIND_STYLE[kind]} ${VIEW_PROMPTS[view]} Vehicle: ${name}. ${description} ${FOCUSED_VIEW_NOTES[`${id}:${view}`] ?? ''}${refText}`;
    let result;
    for (let attempt = 1; ; attempt++) {
      try {
        const parts = [{ text: textFor('') }];
        const generated = await callGemini(parts);
        const decoded = decodePng(generated.data, generated.mimeType);
        const quality = VIEW_QUALITY_REQUIREMENTS[`${id}:${view}`] ?? {};
        result = processView(
          view,
          decoded,
          ['hot_air_balloon', 'catamaran'].includes(id),
          quality.minimumLineRatio ?? 0,
          quality.minimumAspect ?? 0,
        );
        break;
      } catch (error) {
        if (attempt >= maxAttempts) throw new Error(`${id} ${view}: ${error.message}`);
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
