import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Platform, ScrollView, View } from 'react-native';
import Svg, { Circle, G, Image as SvgImage, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { CampaignMap, GoogleMapVisibility, GoogleMyMapData } from '@/context/types';
import { effectiveVisibility, nextVisibility } from '@/data/googleMyMaps';
import { canCacheImagery, captureMosaic, mapApiBase } from '@/data/mapTileCapture';
import {
  type GridCell,
  type ImageryLayer,
  MAX_SECTORS,
  cellAt,
  computeRegionBounds,
  isSectorCached,
  mercatorAspect,
  mosaicPlacement,
  projectMercator,
  sectorGrid,
  tileDirectUrl,
  tileProxyUrl,
  tileZoomForDisplay,
  visibleTiles,
} from '@/data/mapTiles';

/** Fallout 3 green / New Vegas amber phosphor palettes. */
export const CRT_PALETTES = {
  green: { fg: '#1AFF66', bg: '#041404', dim: '#0C6B2C', grid: '#0A3A18' },
  amber: { fg: '#FFB642', bg: '#170E02', dim: '#7A5416', grid: '#3A2606' },
} as const;

const LABEL: Record<GoogleMapVisibility, string> = { active: 'ACTIVE', dimmed: 'DIMMED', hidden: 'HIDDEN' };
const OPACITY: Record<GoogleMapVisibility, number> = { active: 1, dimmed: 0.25, hidden: 0 };

export default function GoogleMapViewerModal({
  visible,
  map,
  syncing,
  onClose,
  onChange,
  onResync,
}: {
  visible: boolean;
  map: CampaignMap;
  syncing: boolean;
  onClose: () => void;
  onChange: (data: GoogleMyMapData) => void;
  onResync: () => void;
}) {
  const { visualTheme } = useApp();
  const insets = useSafeAreaInsets();
  const palette = visualTheme === 'eastern' ? CRT_PALETTES.green : CRT_PALETTES.amber;
  const data = map.googleMap!;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [legendOpen, setLegendOpen] = useState(true);
  const [expandedLayer, setExpandedLayer] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imagery, setImagery] = useState<ImageryLayer>('map');
  const [gridOn, setGridOn] = useState(false);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [enhancing, setEnhancing] = useState<string | null>(null);
  const [sectorStatus, setSectorStatus] = useState('');
  /** Per-tile load failures: 1 = proxy failed (try direct), 2 = give up so cached imagery shows through. */
  const [tileFail, setTileFail] = useState<Record<string, number>>({});
  const [tilesLoaded, setTilesLoaded] = useState(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const capturingOverview = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragStart = useRef({ x: 0, y: 0 });

  const bounds = useMemo(() => data.region?.bounds ?? computeRegionBounds(data), [data]);
  const aspect = mercatorAspect(bounds);
  const mapW = size.width && size.height ? Math.min(size.width, size.height * aspect) : 0;
  const mapH = mapW ? mapW / aspect : 0;

  // Capture the whole-region snapshot once (web) so the map is available offline.
  useEffect(() => {
    if (!visible || !canCacheImagery() || data.region?.overview || capturingOverview.current) return;
    capturingOverview.current = true;
    captureMosaic(bounds)
      .then(overview => {
        const current = dataRef.current;
        const region = current.region ?? { bounds };
        onChange({ ...current, region: { ...region, overview } });
      })
      .catch(() => { /* offline: the viewer keeps working without a snapshot and retries next open */ })
      .finally(() => { capturingOverview.current = false; });
  }, [visible, bounds, data.region?.overview]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
    onPanResponderGrant: () => { dragStart.current = { x: viewRef.current.x, y: viewRef.current.y }; },
    onPanResponderMove: (_e, g) => setView(v => ({ ...v, x: dragStart.current.x + g.dx, y: dragStart.current.y + g.dy })),
  }), []);

  const setState = (key: string, value: GoogleMapVisibility) => {
    const visibility = { ...data.visibility };
    if (value === 'active') delete visibility[key]; else visibility[key] = value;
    onChange({ ...data, visibility });
  };
  const cycle = (key: string) => setState(key, nextVisibility(data.visibility[key]));

  const px = (lon: number, lat: number) => {
    const [nx, ny] = projectMercator(bounds, lon, lat);
    return [nx * mapW, ny * mapH] as const;
  };
  const iconById = useMemo(() => new Map(data.icons.map(i => [i.id, i])), [data.icons]);
  const selected = data.placemarks.find(p => p.id === selectedId) ?? null;
  const scale = view.zoom;

  const mono = { fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, color: palette.fg } as const;
  const box = { borderWidth: 1, borderColor: palette.fg, backgroundColor: palette.bg } as const;
  const stateColor = (v: GoogleMapVisibility) => (v === 'active' ? palette.fg : v === 'dimmed' ? palette.dim : '#555');

  const grid = useMemo(() => sectorGrid(bounds), [bounds]);
  const sectors = data.region?.sectors;
  const overview = data.region?.overview;
  const centerFx = mapW ? ((0 - view.x) / view.zoom + mapW / 2) / mapW : 0.5;
  const centerFy = mapH ? ((0 - view.y) / view.zoom + mapH / 2) / mapH : 0.5;
  const activeCell: GridCell | null = !gridOn ? null
    : grid.cells.find(c => c.id === selectedCell) ?? (view.zoom >= 3 ? cellAt(grid, centerFx, centerFy) : null);

  const enhanceSector = async (cell: GridCell) => {
    const current = dataRef.current;
    const region = current.region ?? { bounds };
    if (!region.sectors?.[cell.id] && Object.keys(region.sectors ?? {}).length >= MAX_SECTORS) {
      setSectorStatus(`SECTOR LIMIT REACHED (${MAX_SECTORS})`);
      return;
    }
    setEnhancing(cell.id);
    setSectorStatus('');
    try {
      const mosaic = await captureMosaic(cell.bounds);
      const latest = dataRef.current;
      const latestRegion = latest.region ?? { bounds };
      onChange({ ...latest, region: { ...latestRegion, sectors: { ...latestRegion.sectors, [cell.id]: mosaic } } });
      setSectorStatus(`SECTOR ${cell.id} CACHED · OFFLINE READY`);
    } catch (cause) {
      setSectorStatus(cause instanceof Error ? cause.message.toUpperCase() : 'CACHE FAILED');
    } finally {
      setEnhancing(null);
    }
  };

  // Tiles for the part of the map that is on screen (view transform is translate then scale about the map centre).
  const visibleRect = mapW && size.width ? {
    fx0: ((0 - size.width / 2 - view.x) / view.zoom + mapW / 2) / mapW,
    fx1: ((size.width - size.width / 2 - view.x) / view.zoom + mapW / 2) / mapW,
    fy0: ((0 - size.height / 2 - view.y) / view.zoom + mapH / 2) / mapH,
    fy1: ((size.height - size.height / 2 - view.y) / view.zoom + mapH / 2) / mapH,
  } : null;
  const tileZoom = tileZoomForDisplay(bounds, Math.max(1, mapW * view.zoom));
  const liveTiles = visibleRect ? visibleTiles(bounds, tileZoom, visibleRect) : [];
  const absolute = (t: { left: number; top: number; width: number; height: number }) => ({
    position: 'absolute' as const,
    left: t.left * mapW,
    top: t.top * mapH,
    width: t.width * mapW + 0.6,
    height: t.height * mapH + 0.6,
  });
  const crtFilter = Platform.OS === 'web' ? ({ filter: 'grayscale(1) contrast(1.6) brightness(1.1)' } as object) : {};
  const bigOverlay = { position: 'absolute' as const, left: -6000, top: -6000, width: mapW + 12000, height: mapH + 12000 };

  const gridLines: React.ReactNode[] = [];
  for (let i = 0; i <= 10 && mapW && !overview && !tilesLoaded; i += 1) {
    gridLines.push(<Line key={`v${i}`} x1={(mapW / 10) * i} y1={0} x2={(mapW / 10) * i} y2={mapH} stroke={palette.grid} strokeWidth={1 / scale} />);
    gridLines.push(<Line key={`h${i}`} x1={0} y1={(mapH / 10) * i} x2={mapW} y2={(mapH / 10) * i} stroke={palette.grid} strokeWidth={1 / scale} />);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: palette.bg, paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 24 : 40) }} testID="google-map-viewer">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: palette.dim }}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close map" onPress={onClose} style={{ padding: 6 }}>
            <Feather name="arrow-left" size={18} color={palette.fg} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ ...mono, fontWeight: '700', fontSize: 14, letterSpacing: 1.5 }}>{map.name.toUpperCase()}</Text>
            <Text style={{ ...mono, fontSize: 9, opacity: 0.7 }}>
              {data.placemarks.length} LOCATIONS · SYNCED {data.syncedAt ? new Date(data.syncedAt).toLocaleDateString() : 'N/A'} · {overview ? 'OVERVIEW OFFLINE READY' : 'OVERVIEW NOT CACHED'}
            </Text>
          </View>
          {data.mid ? (
            <TouchableOpacity accessibilityRole="button" testID="google-map-resync" onPress={onResync} disabled={syncing} style={{ ...box, paddingHorizontal: 8, paddingVertical: 6, opacity: syncing ? 0.5 : 1 }}>
              <Text style={{ ...mono, fontSize: 10, fontWeight: '700' }}>{syncing ? 'SYNCING…' : 'RE-SYNC MAP'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={{ flex: 1, overflow: 'hidden' }} onLayout={e => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} {...pan.panHandlers}>
          {mapW ? (
            <View style={{ position: 'absolute', left: (size.width - mapW) / 2, top: (size.height - mapH) / 2, width: mapW, height: mapH, transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.zoom }] }}>
              <View pointerEvents="none" style={{ ...bigOverlay, backgroundColor: '#000' }} />
              {/* Imagery: cached overview, cached sectors, then live tiles on top; failed live tiles reveal the cache. */}
              <View pointerEvents="none" testID="google-map-imagery" style={{ position: 'absolute', left: 0, top: 0, width: mapW, height: mapH, ...crtFilter }}>
                {overview?.[imagery] ? <Image source={{ uri: overview[imagery] }} resizeMode="stretch" style={absolute(mosaicPlacement(bounds, overview))} /> : null}
                {Object.entries(sectors ?? {}).map(([id, mosaic]) => mosaic[imagery]
                  ? <Image key={`${id}-${imagery}`} source={{ uri: mosaic[imagery] }} resizeMode="stretch" style={absolute(mosaicPlacement(bounds, mosaic))} />
                  : null)}
                {liveTiles.map(t => {
                  const key = `${imagery}/${t.z}/${t.x}/${t.y}`;
                  const failed = tileFail[key] ?? 0;
                  if (failed >= 2) return null;
                  const uri = failed === 0 ? tileProxyUrl(mapApiBase(), imagery, t.z, t.x, t.y) : tileDirectUrl(imagery, t.z, t.x, t.y);
                  return (
                    <Image
                      key={`${key}#${failed}`}
                      source={{ uri }}
                      resizeMode="stretch"
                      onLoad={() => setTilesLoaded(true)}
                      onError={() => setTileFail(m => ({ ...m, [key]: (m[key] ?? 0) + 1 }))}
                      style={absolute(t)}
                    />
                  );
                })}
              </View>
              {/* Phosphor tint synced to the theme colour (multiply); native adds a desaturating blend. */}
              <View pointerEvents="none" style={{ ...bigOverlay, backgroundColor: palette.fg, mixBlendMode: 'multiply' }} />
              {Platform.OS !== 'web' ? <View pointerEvents="none" style={{ ...bigOverlay, backgroundColor: '#808080', mixBlendMode: 'saturation' }} /> : null}
              <View style={{ position: 'absolute', left: 0, top: 0, width: mapW, height: mapH }}>
              <Svg width={mapW} height={mapH}>
                <Rect x={0} y={0} width={mapW} height={mapH} fill="none" stroke={palette.dim} strokeWidth={1 / scale} />
                {gridLines}
                {gridOn ? grid.cells.map(c => {
                  const isActive = activeCell?.id === c.id;
                  const cached = isSectorCached(sectors, c.id);
                  return (
                    <G key={c.id} onPress={() => setSelectedCell(c.id === selectedCell ? null : c.id)}>
                      <Rect x={c.fx0 * mapW} y={c.fy0 * mapH} width={(c.fx1 - c.fx0) * mapW} height={(c.fy1 - c.fy0) * mapH}
                        fill={isActive ? palette.fg : cached ? palette.fg : 'transparent'} fillOpacity={isActive ? 0.18 : cached ? 0.08 : 1}
                        stroke="#000" strokeOpacity={0.6} strokeWidth={3.2 / scale} />
                      <Rect x={c.fx0 * mapW} y={c.fy0 * mapH} width={(c.fx1 - c.fx0) * mapW} height={(c.fy1 - c.fy0) * mapH}
                        fill="none" stroke={palette.fg} strokeWidth={1.4 / scale} strokeDasharray={`${5 / scale},${3 / scale}`} />
                      <SvgText x={c.fx0 * mapW + 3 / scale} y={c.fy0 * mapH + 12 / scale} fill="#000" stroke="#000" strokeWidth={3 / scale} fontSize={11 / scale} fontWeight="700">
                        {cached ? `${c.id} ◼` : c.id}
                      </SvgText>
                      <SvgText x={c.fx0 * mapW + 3 / scale} y={c.fy0 * mapH + 12 / scale} fill={palette.fg} fontSize={11 / scale} fontWeight="700">
                        {cached ? `${c.id} ◼` : c.id}
                      </SvgText>
                    </G>
                  );
                }) : null}
                {data.placemarks.filter(p => p.kind !== 'point').map(p => {
                  const v = effectiveVisibility(data, p);
                  if (v === 'hidden') return null;
                  const pts = p.coords.map(([lo, la]) => px(lo, la).join(',')).join(' ');
                  return p.kind === 'polygon'
                    ? <Polygon key={p.id} points={pts} fill={palette.fg} fillOpacity={0.12 * OPACITY[v]} stroke={palette.fg} strokeOpacity={OPACITY[v]} strokeWidth={1.4 / scale} onPress={() => setSelectedId(p.id)} />
                    : <Polyline key={p.id} points={pts} fill="none" stroke={palette.fg} strokeOpacity={OPACITY[v]} strokeWidth={1.6 / scale} onPress={() => setSelectedId(p.id)} />;
                })}
                {data.placemarks.filter(p => p.kind === 'point').map(p => {
                  const v = effectiveVisibility(data, p);
                  if (v === 'hidden') return null;
                  const [x, y] = px(p.coords[0][0], p.coords[0][1]);
                  const r = 5 / scale;
                  const icon = p.iconId ? iconById.get(p.iconId) : undefined;
                  const isSel = p.id === selectedId;
                  return (
                    <G key={p.id} opacity={OPACITY[v]} onPress={() => setSelectedId(p.id)}>
                      {icon?.imageDataUri
                        ? <SvgImage x={x - r * 1.4} y={y - r * 1.4} width={r * 2.8} height={r * 2.8} href={icon.imageDataUri} />
                        : <><Circle cx={x} cy={y} r={r} fill={palette.bg} stroke={palette.fg} strokeWidth={1.5 / scale} /><Circle cx={x} cy={y} r={r * 0.35} fill={palette.fg} /></>}
                      {isSel ? <Circle cx={x} cy={y} r={r * 2.2} fill="none" stroke={palette.fg} strokeWidth={1.2 / scale} /> : null}
                      {scale >= 2 || isSel ? <SvgText x={x + r * 1.8} y={y + r * 0.4} fill={palette.fg} fontSize={9 / scale}>{p.name}</SvgText> : null}
                    </G>
                  );
                })}
              </Svg>
              </View>
            </View>
          ) : null}
          {/* CRT scanlines + vignette; never intercepts touches. */}
          <View pointerEvents="none" style={{ position: 'absolute', inset: 0, ...(Platform.OS === 'web' ? {
            backgroundImage: `repeating-linear-gradient(0deg, rgba(0,0,0,0.28) 0px, rgba(0,0,0,0.28) 1px, transparent 1px, transparent 3px), radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.75) 100%)`,
            pointerEvents: 'none',
          } as object : { backgroundColor: 'rgba(0,0,0,0.08)' }) }} />
          <View style={{ position: 'absolute', left: 8, top: 8, gap: 6 }}>
            {([
              { key: 'map', label: 'MAP', active: imagery === 'map', onPress: () => setImagery('map') },
              { key: 'sat', label: 'SAT', active: imagery === 'sat', onPress: () => setImagery('sat') },
              { key: 'grid', label: 'GRID', active: gridOn, onPress: () => setGridOn(g => !g) },
            ] as const).map(b => (
              <TouchableOpacity key={b.key} testID={`google-map-${b.key === 'grid' ? 'grid-toggle' : `mode-${b.key}`}`} accessibilityRole="button"
                accessibilityLabel={b.key === 'grid' ? 'Toggle sector grid' : b.key === 'map' ? 'Street map view' : 'Satellite recon view'}
                onPress={b.onPress}
                style={{ ...box, minWidth: 46, height: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: b.active ? palette.fg : palette.bg }}>
                <Text style={{ ...mono, fontSize: 10, fontWeight: '700', color: b.active ? palette.bg : palette.fg }}>{b.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ position: 'absolute', right: 8, top: 8, gap: 6 }}>
            {(['plus', 'minus', 'maximize'] as const).map(icon => (
              <TouchableOpacity key={icon} accessibilityRole="button" accessibilityLabel={icon === 'plus' ? 'Zoom in' : icon === 'minus' ? 'Zoom out' : 'Reset view'}
                onPress={() => setView(v => icon === 'maximize' ? { zoom: 1, x: 0, y: 0 } : { ...v, zoom: Math.min(40, Math.max(1, v.zoom * (icon === 'plus' ? 1.6 : 1 / 1.6))) })}
                style={{ ...box, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                <Feather name={icon} size={16} color={palette.fg} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {activeCell ? (
          <View style={{ ...box, marginHorizontal: 8, marginTop: 8, padding: 8, gap: 4 }} testID="google-map-sector-panel">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ ...mono, fontWeight: '700', fontSize: 12 }}>SECTOR {activeCell.id}</Text>
              <Text style={{ ...mono, fontSize: 10, color: isSectorCached(sectors, activeCell.id) ? palette.fg : palette.dim }}>
                {isSectorCached(sectors, activeCell.id) ? `CACHED · OFFLINE READY · Z${sectors?.[activeCell.id]?.z}` : 'NOT CACHED'}
              </Text>
            </View>
            <TouchableOpacity
              testID="google-map-enhance-sector"
              accessibilityRole="button"
              disabled={enhancing !== null || !canCacheImagery()}
              onPress={() => void enhanceSector(activeCell)}
              style={{ ...box, alignItems: 'center', paddingVertical: 7, opacity: enhancing !== null || !canCacheImagery() ? 0.5 : 1 }}>
              <Text style={{ ...mono, fontSize: 11, fontWeight: '700' }}>
                {enhancing === activeCell.id ? 'DOWNLOADING TILES…' : `ENHANCE SECTOR (CACHE STREET DETAIL)${isSectorCached(sectors, activeCell.id) ? ' · REFRESH' : ''}`}
              </Text>
            </TouchableOpacity>
            {!canCacheImagery() ? <Text style={{ ...mono, fontSize: 9, opacity: 0.7 }}>OFFLINE SECTOR CACHING IS AVAILABLE IN THE WEB APP.</Text> : null}
            {sectorStatus ? <Text style={{ ...mono, fontSize: 9, opacity: 0.85 }}>{sectorStatus}</Text> : null}
          </View>
        ) : null}

        {selected ? (
          <View style={{ ...box, margin: 8, padding: 8, gap: 2 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ ...mono, fontWeight: '700', fontSize: 12 }}>{selected.name}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close details" onPress={() => setSelectedId(null)}><Feather name="x" size={14} color={palette.fg} /></TouchableOpacity>
            </View>
            {selected.description ? <Text numberOfLines={5} style={{ ...mono, fontSize: 10, opacity: 0.85 }}>{selected.description}</Text> : null}
            <TouchableOpacity accessibilityRole="button" onPress={() => cycle(selected.id)}>
              <Text style={{ ...mono, fontSize: 10, textDecorationLine: 'underline' }}>THIS LOCATION: {LABEL[data.visibility[selected.id] ?? 'active']} (TAP TO CYCLE)</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={{ ...box, marginHorizontal: 8, marginBottom: Math.max(insets.bottom, 8), maxHeight: legendOpen ? 240 : 40 }} testID="google-map-legend">
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Toggle legend" onPress={() => setLegendOpen(o => !o)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10 }}>
            <Text style={{ ...mono, fontWeight: '700', fontSize: 11, letterSpacing: 1.5 }}>MAP LEGEND</Text>
            <Feather name={legendOpen ? 'chevron-down' : 'chevron-up'} size={16} color={palette.fg} />
          </TouchableOpacity>
          {legendOpen ? (
            <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 10, gap: 4 }}>
              <Text style={{ ...mono, fontSize: 9, opacity: 0.7 }}>TAP A ROW TO CYCLE: ACTIVE → DIMMED → HIDDEN</Text>
              {data.layers.map(layer => {
                const v = data.visibility[layer.id] ?? 'active';
                const open = expandedLayer === layer.id;
                const items = data.placemarks.filter(p => p.layerId === layer.id);
                return (
                  <View key={layer.id}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity accessibilityRole="button" onPress={() => setExpandedLayer(open ? null : layer.id)} style={{ padding: 4 }}>
                        <Feather name={open ? 'chevron-down' : 'chevron-right'} size={13} color={palette.fg} />
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${layer.name}: ${LABEL[v]}`} onPress={() => cycle(layer.id)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text numberOfLines={1} style={{ ...mono, flex: 1, fontSize: 11, color: stateColor(v), textDecorationLine: v === 'hidden' ? 'line-through' : 'none' }}>{layer.name} ({items.length})</Text>
                        <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                      </TouchableOpacity>
                    </View>
                    {open ? items.slice(0, 150).map(p => {
                      const pv = data.visibility[p.id] ?? 'active';
                      return (
                        <TouchableOpacity key={p.id} accessibilityRole="button" onPress={() => { cycle(p.id); setSelectedId(p.id); }} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 30, paddingVertical: 2 }}>
                          <Text numberOfLines={1} style={{ ...mono, flex: 1, fontSize: 10, color: stateColor(pv), textDecorationLine: pv === 'hidden' ? 'line-through' : 'none' }}>{p.name}</Text>
                          <Text style={{ ...mono, fontSize: 9, color: stateColor(pv) }}>{LABEL[pv]}</Text>
                        </TouchableOpacity>
                      );
                    }) : null}
                  </View>
                );
              })}
              {data.icons.length ? <Text style={{ ...mono, fontSize: 9, opacity: 0.7, marginTop: 6 }}>MARKER TYPES</Text> : null}
              {data.icons.map(icon => {
                const key = `icon:${icon.id}`;
                const v = data.visibility[key] ?? 'active';
                const count = data.placemarks.filter(p => p.iconId === icon.id).length;
                return (
                  <TouchableOpacity key={icon.id} accessibilityRole="button" accessibilityLabel={`${icon.name}: ${LABEL[v]}`} onPress={() => cycle(key)} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 24, paddingVertical: 2 }}>
                    <Text style={{ ...mono, fontSize: 11, color: stateColor(v), textDecorationLine: v === 'hidden' ? 'line-through' : 'none' }}>◆ {icon.name} ({count})</Text>
                    <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
