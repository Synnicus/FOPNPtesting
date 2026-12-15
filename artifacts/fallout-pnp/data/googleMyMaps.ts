import type {
  GoogleMapIconCategory,
  GoogleMapLayer,
  GoogleMapPlacemark,
  GoogleMapVisibility,
  GoogleMyMapData,
} from '@/context/types';

export const FALLOUT_UNIVERSE_MID = '1C6SY_pNeBReLVk-nQNZr3hS1BarjYpI';
export const MAX_GOOGLE_PLACEMARKS = 3000;
export const MAX_GOOGLE_ICON_URI_LENGTH = 200_000;
export const MAX_GOOGLE_COORDS = 20_000;

const MID_RE = /^[A-Za-z0-9_-]{10,80}$/;

/** Extract a My Maps id from a pasted URL or a bare id. */
export function extractMyMapsMid(input: string): string | null {
  const text = input.trim();
  if (MID_RE.test(text)) return text;
  const match = /[?&]mid=([A-Za-z0-9_-]{10,80})/.exec(text);
  return match ? match[1] : null;
}

// ─── Minimal XML reader (no DOMParser on native) ──────────────────────────────
interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  });
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; continue; }
    if (m[6] !== undefined) { top.text += decodeEntities(m[6]); continue; }
    if (!m[3]) continue;
    const name = m[3].replace(/^.*:/, '');
    if (m[2]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(m[4]))) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
    const node: XmlNode = { name, attrs, children: [], text: '' };
    top.children.push(node);
    if (!m[5]) stack.push(node);
  }
  return root;
}

const kids = (n: XmlNode, name: string) => n.children.filter(c => c.name === name);
const kid = (n: XmlNode, name: string) => n.children.find(c => c.name === name);
const txt = (n: XmlNode | undefined, name: string) => (n ? kid(n, name)?.text.trim() ?? '' : '');

/** KML colors are aabbggrr. */
export function kmlColorToHex(value: string): string | undefined {
  const v = value.trim().replace('#', '');
  if (!/^[0-9a-f]{8}$/i.test(v)) return undefined;
  return `#${v.slice(6, 8)}${v.slice(4, 6)}${v.slice(2, 4)}`.toUpperCase();
}

function parseCoords(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const part of text.trim().split(/\s+/)) {
    const [lon, lat] = part.split(',').map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push([lon, lat]);
    if (out.length >= MAX_GOOGLE_COORDS) break;
  }
  return out;
}

interface StyleInfo { iconHref?: string; iconColor?: string; lineColor?: string; polyColor?: string }

function stripHtml(value: string): string {
  return decodeEntities(value.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

/** Parse KML text into campaign map data (icons are not yet cached). */
export function parseKml(kml: string): Omit<GoogleMyMapData, 'syncedAt' | 'visibility'> & { name: string; description: string } {
  const tree = parseXml(kml);
  const kmlNode = kid(tree, 'kml');
  const doc = (kmlNode && (kid(kmlNode, 'Document') ?? kmlNode)) ?? tree;

  const styles = new Map<string, StyleInfo>();
  const styleMaps = new Map<string, string>();
  const collectStyles = (node: XmlNode) => {
    for (const s of kids(node, 'Style')) {
      const sid = s.attrs.id;
      if (!sid) continue;
      const icon = kid(s, 'IconStyle');
      styles.set(sid, {
        iconHref: icon ? txt(kid(icon, 'Icon'), 'href') || undefined : undefined,
        iconColor: icon ? kmlColorToHex(txt(icon, 'color')) : undefined,
        lineColor: kmlColorToHex(txt(kid(s, 'LineStyle'), 'color')),
        polyColor: kmlColorToHex(txt(kid(s, 'PolyStyle'), 'color')),
      });
    }
    for (const sm of kids(node, 'StyleMap')) {
      const sid = sm.attrs.id;
      const normal = kids(sm, 'Pair').find(p => txt(p, 'key') === 'normal');
      const url = normal ? txt(normal, 'styleUrl').replace('#', '') : '';
      if (sid && url) styleMaps.set(sid, url);
    }
  };
  const resolveStyle = (url: string): StyleInfo => {
    let id = url.replace('#', '');
    for (let i = 0; i < 3 && styleMaps.has(id); i += 1) id = styleMaps.get(id)!;
    return styles.get(id) ?? {};
  };

  const layers: GoogleMapLayer[] = [];
  const placemarks: GoogleMapPlacemark[] = [];
  const icons = new Map<string, GoogleMapIconCategory>();
  let layerCounter = 0;
  let placemarkCounter = 0;

  const iconFor = (style: StyleInfo): string | undefined => {
    const key = style.iconHref ?? (style.iconColor ? `color:${style.iconColor}` : undefined);
    if (!key) return undefined;
    let cat = Array.from(icons.values()).find(i => (i.href ?? `color:${i.color}`) === key);
    if (!cat) {
      cat = {
        id: `icon-${icons.size + 1}`,
        name: `Marker type ${icons.size + 1}`,
        ...(style.iconHref ? { href: style.iconHref } : {}),
        color: style.iconColor ?? '#FFFFFF',
      };
      icons.set(cat.id, cat);
    }
    return cat.id;
  };

  const addPlacemark = (pm: XmlNode, layerId: string) => {
    if (placemarks.length >= MAX_GOOGLE_PLACEMARKS) return;
    const style = resolveStyle(txt(pm, 'styleUrl'));
    const base = {
      name: txt(pm, 'name') || 'Unnamed',
      description: stripHtml(txt(pm, 'description')).slice(0, 2000),
      layerId,
    };
    const emit = (kind: GoogleMapPlacemark['kind'], coords: [number, number][], color?: string) => {
      if (!coords.length || placemarks.length >= MAX_GOOGLE_PLACEMARKS) return;
      placemarkCounter += 1;
      placemarks.push({
        id: `pm-${placemarkCounter}`, ...base, kind, coords,
        ...(kind === 'point' ? { iconId: iconFor(style) } : {}),
        ...(color ? { color } : {}),
      });
    };
    const visit = (node: XmlNode) => {
      for (const c of node.children) {
        if (c.name === 'Point') emit('point', parseCoords(txt(c, 'coordinates')).slice(0, 1), style.iconColor);
        else if (c.name === 'LineString') emit('line', parseCoords(txt(c, 'coordinates')), style.lineColor);
        else if (c.name === 'Polygon') {
          const ring = kid(kid(c, 'outerBoundaryIs') ?? c, 'LinearRing');
          emit('polygon', parseCoords(txt(ring, 'coordinates')), style.polyColor ?? style.lineColor);
        } else if (c.name === 'MultiGeometry') visit(c);
      }
    };
    visit(pm);
  };

  const walk = (node: XmlNode, layerId: string | null) => {
    collectStyles(node);
    for (const c of node.children) {
      if (c.name === 'Folder') {
        layerCounter += 1;
        const layer = { id: `layer-${layerCounter}`, name: txt(c, 'name') || `Layer ${layerCounter}` };
        layers.push(layer);
        walk(c, layer.id);
      } else if (c.name === 'Placemark') {
        let id = layerId;
        if (!id) {
          let def = layers.find(l => l.id === 'layer-default');
          if (!def) { def = { id: 'layer-default', name: 'Map' }; layers.push(def); }
          id = def.id;
        }
        addPlacemark(c, id);
      }
    }
  };
  walk(doc, null);

  return {
    name: txt(doc, 'name').slice(0, 120) || 'Google Map',
    description: stripHtml(txt(doc, 'description')).slice(0, 2000),
    layers: layers.filter(l => placemarks.some(p => p.layerId === l.id)),
    icons: Array.from(icons.values()),
    placemarks,
  };
}

// ─── Visibility ───────────────────────────────────────────────────────────────
const ORDER: GoogleMapVisibility[] = ['active', 'dimmed', 'hidden'];
export const nextVisibility = (v: GoogleMapVisibility | undefined): GoogleMapVisibility =>
  ORDER[(ORDER.indexOf(v ?? 'active') + 1) % ORDER.length];

export function effectiveVisibility(data: GoogleMyMapData, pm: GoogleMapPlacemark): GoogleMapVisibility {
  const states = [
    data.visibility[pm.layerId],
    pm.iconId ? data.visibility[`icon:${pm.iconId}`] : undefined,
    data.visibility[pm.id],
  ];
  if (states.includes('hidden')) return 'hidden';
  return states.includes('dimmed') ? 'dimmed' : 'active';
}

/** Re-sync keeps GM visibility choices for items that still exist. */
export function mergeResync(
  previous: GoogleMyMapData,
  fresh: Omit<GoogleMyMapData, 'visibility' | 'syncedAt'>,
  syncedAt: number,
): GoogleMyMapData {
  const valid = new Set<string>([
    ...fresh.layers.map(l => l.id),
    ...fresh.icons.map(i => `icon:${i.id}`),
    ...fresh.placemarks.map(p => p.id),
  ]);
  const visibility = Object.fromEntries(Object.entries(previous.visibility).filter(([k]) => valid.has(k)));
  return { ...fresh, mid: previous.mid, sourceUrl: previous.sourceUrl, syncedAt, visibility };
}

// ─── Projection to an offline vector canvas ───────────────────────────────────
export interface GoogleMapBounds { minLon: number; maxLon: number; minLat: number; maxLat: number }

export function googleMapBounds(data: GoogleMyMapData): GoogleMapBounds {
  let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
  for (const p of data.placemarks) for (const [lon, lat] of p.coords) {
    minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
  }
  if (minLon > maxLon) return { minLon: -180, maxLon: 180, minLat: -85, maxLat: 85 };
  const padLon = Math.max((maxLon - minLon) * 0.06, 0.01);
  const padLat = Math.max((maxLat - minLat) * 0.06, 0.01);
  return { minLon: minLon - padLon, maxLon: maxLon + padLon, minLat: minLat - padLat, maxLat: maxLat + padLat };
}

/** Equirectangular projection into [0,1] with y down. */
export function projectPoint(b: GoogleMapBounds, lon: number, lat: number): [number, number] {
  return [(lon - b.minLon) / (b.maxLon - b.minLon), 1 - (lat - b.minLat) / (b.maxLat - b.minLat)];
}

// ─── Persistence normalization ────────────────────────────────────────────────
const HEX = /^#[0-9A-Fa-f]{6}$/;
const DATA_URI = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export function normalizeGoogleMapData(value: unknown): GoogleMyMapData | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Partial<GoogleMyMapData>;
  if (!Array.isArray(raw.layers) || !Array.isArray(raw.placemarks)) return undefined;
  const layers = raw.layers.flatMap(l => l && typeof l.id === 'string' && l.id
    ? [{ id: l.id.slice(0, 64), name: str(l.name, 120) || 'Layer' }] : []);
  const layerIds = new Set(layers.map(l => l.id));
  const icons = (Array.isArray(raw.icons) ? raw.icons : []).flatMap(i => i && typeof i.id === 'string' && i.id
    ? [{
      id: i.id.slice(0, 64),
      name: str(i.name, 80) || 'Marker',
      ...(typeof i.href === 'string' && /^https:\/\//.test(i.href) ? { href: i.href.slice(0, 600) } : {}),
      ...(typeof i.imageDataUri === 'string' && i.imageDataUri.length <= MAX_GOOGLE_ICON_URI_LENGTH && DATA_URI.test(i.imageDataUri)
        ? { imageDataUri: i.imageDataUri } : {}),
      color: typeof i.color === 'string' && HEX.test(i.color) ? i.color : '#FFFFFF',
    }] : []).slice(0, 100);
  const placemarks = raw.placemarks.slice(0, MAX_GOOGLE_PLACEMARKS).flatMap(p => {
    if (!p || typeof p.id !== 'string' || !layerIds.has(p.layerId) || !['point', 'line', 'polygon'].includes(p.kind)
      || !Array.isArray(p.coords)) return [];
    const coords = p.coords.slice(0, MAX_GOOGLE_COORDS).filter((c): c is [number, number] =>
      Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90);
    if (!coords.length) return [];
    return [{
      id: p.id.slice(0, 64), name: str(p.name, 120), description: str(p.description, 2000),
      layerId: p.layerId, kind: p.kind, coords,
      ...(typeof p.iconId === 'string' ? { iconId: p.iconId.slice(0, 64) } : {}),
      ...(typeof p.color === 'string' && HEX.test(p.color) ? { color: p.color } : {}),
    }];
  });
  const visibility: GoogleMyMapData['visibility'] = {};
  for (const [k, v] of Object.entries(raw.visibility ?? {}).slice(0, 8000)) {
    if (v === 'dimmed' || v === 'hidden') visibility[k.slice(0, 80)] = v;
  }
  return {
    ...(typeof raw.mid === 'string' && MID_RE.test(raw.mid) ? { mid: raw.mid } : {}),
    ...(typeof raw.sourceUrl === 'string' ? { sourceUrl: raw.sourceUrl.slice(0, 600) } : {}),
    syncedAt: typeof raw.syncedAt === 'number' && Number.isFinite(raw.syncedAt) ? raw.syncedAt : 0,
    layers, icons, placemarks, visibility,
  };
}
