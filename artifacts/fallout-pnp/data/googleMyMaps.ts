import { computeRegionBounds, MAX_SECTORS, MAX_TILE_ZOOM, sameBounds } from './mapTiles.ts';
import type {
  GoogleMapGeoBounds,
  GoogleMapDisplaySettings,
  GoogleMapIconCategory,
  GoogleMapLayer,
  GoogleMapMosaic,
  GoogleMapPlacemark,
  GoogleMapRegion,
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
  // Keep player-authored legend edits for IDs that still exist in the refreshed map.
  const previousLayers = new Map(previous.layers.map(layer => [layer.id, layer.name]));
  const previousIcons = new Map(previous.icons.map(icon => [icon.id, icon.name]));
  const previousPlacemarks = new Map(previous.placemarks.map(placemark => [placemark.id, placemark]));
  const layers = fresh.layers.map(layer => ({
    ...layer,
    name: previousLayers.get(layer.id) ?? layer.name,
  }));
  const icons = fresh.icons.map(icon => ({
    ...icon,
    name: previousIcons.get(icon.id) ?? icon.name,
  }));
  const placemarks = fresh.placemarks.map(placemark => {
    const old = previousPlacemarks.get(placemark.id);
    return old ? { ...placemark, name: old.name, description: old.description } : placemark;
  });
  const refreshed = {
    ...fresh,
    layers,
    icons,
    placemarks,
    displaySettings: previous.displaySettings ?? fresh.displaySettings,
  };
  const valid = new Set<string>([
    ...layers.map(l => l.id),
    ...icons.map(i => `icon:${i.id}`),
    ...placemarks.map(p => p.id),
  ]);
  const visibility = Object.fromEntries(Object.entries(previous.visibility).filter(([k]) => valid.has(k)));
  // Refit the region to the fresh placemarks. Grid cell ids follow the bounds, so a changed
  // region drops the cell-keyed sector caches and the stale overview (it is recaptured on demand).
  const bounds = computeRegionBounds(refreshed);
  const region: GoogleMapRegion = previous.region && sameBounds(previous.region.bounds, bounds)
    ? previous.region
    : { bounds };
  return { ...refreshed, mid: previous.mid, sourceUrl: previous.sourceUrl, syncedAt, visibility, region };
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

// ─── Persistence normalization of the offline imagery region ──────────────────
const MAX_MOSAIC_URI_LENGTH = 4_000_000;
const MOSAIC_URI_PREFIX = /^data:image\/(?:jpeg|png|webp);base64,/;
const MAX_MOSAIC_SPAN = 8;

function normalizeBounds(value: unknown): GoogleMapGeoBounds | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const b = value as Partial<GoogleMapGeoBounds>;
  const nums = [b.minLon, b.maxLon, b.minLat, b.maxLat];
  if (!nums.every(n => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const { minLon, maxLon, minLat, maxLat } = b as GoogleMapGeoBounds;
  if (minLon >= maxLon || minLat >= maxLat || minLon < -180 || maxLon > 180 || minLat < -86 || maxLat > 86) return undefined;
  return { minLon, maxLon, minLat, maxLat };
}

function normalizeMosaic(value: unknown): GoogleMapMosaic | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const m = value as Partial<GoogleMapMosaic>;
  const ints = [m.z, m.x0, m.y0, m.x1, m.y1];
  if (!ints.every(n => typeof n === 'number' && Number.isInteger(n))) return undefined;
  const { z, x0, y0, x1, y1 } = m as GoogleMapMosaic;
  const n = 2 ** z;
  if (z < 0 || z > MAX_TILE_ZOOM || x0 < 0 || y0 < 0 || x1 < x0 || y1 < y0 || x1 >= n || y1 >= n
    || x1 - x0 >= MAX_MOSAIC_SPAN || y1 - y0 >= MAX_MOSAIC_SPAN) return undefined;
  const uri = (v: unknown) => (typeof v === 'string' && v.length <= MAX_MOSAIC_URI_LENGTH && MOSAIC_URI_PREFIX.test(v.slice(0, 40)) ? v : undefined);
  const map = uri(m.map);
  const sat = uri(m.sat);
  if (!map && !sat) return undefined;
  return { z, x0, y0, x1, y1, ...(map ? { map } : {}), ...(sat ? { sat } : {}), cachedAt: typeof m.cachedAt === 'number' && Number.isFinite(m.cachedAt) ? m.cachedAt : 0 };
}

export function normalizeRegion(value: unknown): GoogleMapRegion | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<GoogleMapRegion>;
  const bounds = normalizeBounds(raw.bounds);
  if (!bounds) return undefined;
  const overview = normalizeMosaic(raw.overview);
  const sectors: Record<string, GoogleMapMosaic> = {};
  for (const [id, mosaic] of Object.entries(raw.sectors && typeof raw.sectors === 'object' ? raw.sectors : {}).slice(0, MAX_SECTORS)) {
    const normalized = /^[A-Z]{1,2}\d{1,3}$/.test(id) ? normalizeMosaic(mosaic) : undefined;
    if (normalized) sectors[id] = normalized;
  }
  return { bounds, ...(overview ? { overview } : {}), ...(Object.keys(sectors).length ? { sectors } : {}) };
}

// ─── Persistence normalization ────────────────────────────────────────────────
const HEX = /^#[0-9A-Fa-f]{6}$/;
const DATA_URI = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export const DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS: GoogleMapDisplaySettings = {
  markerScale: 1.5,
  labelScale: 1.5,
};
const MIN_GOOGLE_MAP_DISPLAY_SCALE = 0.8;
const MAX_GOOGLE_MAP_DISPLAY_SCALE = 3;

export function normalizeGoogleMapDisplaySettings(value: unknown): GoogleMapDisplaySettings {
  const raw = value && typeof value === 'object' ? value as Partial<GoogleMapDisplaySettings> : {};
  const scale = (candidate: unknown, fallback: number) => typeof candidate === 'number' && Number.isFinite(candidate)
    ? Math.min(MAX_GOOGLE_MAP_DISPLAY_SCALE, Math.max(MIN_GOOGLE_MAP_DISPLAY_SCALE, candidate))
    : fallback;
  return {
    markerScale: scale(raw.markerScale, DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS.markerScale),
    labelScale: scale(raw.labelScale, DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS.labelScale),
  };
}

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
    displaySettings: normalizeGoogleMapDisplaySettings(raw.displaySettings),
    ...(normalizeRegion(raw.region) ? { region: normalizeRegion(raw.region) } : {}),
  };
}
