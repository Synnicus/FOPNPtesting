import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Platform, ScrollView, View } from 'react-native';
import Svg, { Circle, G, Image as SvgImage, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { CampaignMap, GoogleMapVisibility, GoogleMyMapData } from '@/context/types';
import { DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS, effectiveVisibility, nextVisibility } from '@/data/googleMyMaps';
import { canCacheImagery, captureMosaic, mapApiBase } from '@/data/mapTileCapture';
import { centerMapOnPoint, pinchZoom, wheelZoom, zoomMapAtPoint, type MapGestureView } from '@/data/mapViewportGestures';
import MapSizeSlider from '@/components/MapSizeSlider';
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
  maxViewZoom,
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

interface MapPointerEvent {
  nativeEvent?: {
    button?: number;
    pointerId?: number;
    clientX?: number;
    clientY?: number;
    locationX?: number;
    locationY?: number;
    deltaY?: number;
    touches?: Array<{ pageX: number; pageY: number }>;
  };
  button?: number;
  pointerId?: number;
  clientX?: number;
  clientY?: number;
  locationX?: number;
  locationY?: number;
  deltaY?: number;
  currentTarget?: {
    setPointerCapture?: (pointerId: number) => void;
    releasePointerCapture?: (pointerId: number) => void;
    getBoundingClientRect?: () => { left: number; top: number };
  };
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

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
  const [legendEditing, setLegendEditing] = useState(false);
  const [expandedLayer, setExpandedLayer] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imagery, setImagery] = useState<ImageryLayer>('sat');
  const [gridOn, setGridOn] = useState(true);
  const [selectedCell, setSelectedCell] = useState<string | null>(null);
  const [enhancing, setEnhancing] = useState<string | null>(null);
  const [sectorStatus, setSectorStatus] = useState('');
  /** Per-tile load failures: 1 = proxy failed (try direct), 2 = give up so cached imagery shows through. */
  const [tileFail, setTileFail] = useState<Record<string, number>>({});
  const [tilesLoaded, setTilesLoaded] = useState(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const updateMapData = (update: (current: GoogleMyMapData) => GoogleMyMapData) => {
    const next = update(dataRef.current);
    dataRef.current = next;
    onChange(next);
  };
  const capturingOverview = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const dragStart = useRef({ x: 0, y: 0 });
  const pinchStartRef = useRef<{ distance: number; view: MapGestureView } | null>(null);
  const pinchingRef = useRef(false);
  const panGestureBaseRef = useRef({ dx: 0, dy: 0 });
  const middleDragRef = useRef<{ pointerId: number; x: number; y: number; view: { x: number; y: number } } | null>(null);
  const legendFocusedRef = useRef(false);

  const bounds = useMemo(() => data.region?.bounds ?? computeRegionBounds(data), [data]);
  const aspect = mercatorAspect(bounds);
  const markerScale = data.displaySettings?.markerScale ?? DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS.markerScale;
  const labelScale = data.displaySettings?.labelScale ?? DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS.labelScale;
  const mapW = size.width && size.height ? Math.min(size.width, size.height * aspect) : 0;
  const mapH = mapW ? mapW / aspect : 0;
  const maxZoom = mapW ? maxViewZoom(bounds, mapW) : 40;
  const maxZoomRef = useRef(maxZoom);
  maxZoomRef.current = maxZoom;
  const tileTheme = visualTheme === 'eastern' ? 'green' : 'amber';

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

  useEffect(() => {
    setLegendEditing(false);
    setExpandedLayer(null);
    setSelectedId(null);
    legendFocusedRef.current = false;
  }, [map.id]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: event => (event.nativeEvent.touches?.length ?? 0) >= 2,
    onStartShouldSetPanResponderCapture: event => (event.nativeEvent.touches?.length ?? 0) >= 2,
    onMoveShouldSetPanResponder: (event, gesture) =>
      (event.nativeEvent.touches?.length ?? 0) >= 2 || Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
    onMoveShouldSetPanResponderCapture: event => (event.nativeEvent.touches?.length ?? 0) >= 2,
    onPanResponderGrant: event => {
      dragStart.current = { x: viewRef.current.x, y: viewRef.current.y };
      panGestureBaseRef.current = { dx: 0, dy: 0 };
      const touches = event.nativeEvent.touches ?? [];
      if (touches.length < 2) legendFocusedRef.current = false;
      if (touches.length >= 2) {
        pinchStartRef.current = {
          distance: Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY),
          view: { ...viewRef.current },
        };
        pinchingRef.current = true;
      }
    },
    onPanResponderMove: (event, gesture) => {
      const touches = event.nativeEvent.touches ?? [];
      if (touches.length >= 2) {
        const distance = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
        if (!pinchStartRef.current) {
          pinchStartRef.current = { distance, view: { ...viewRef.current } };
        } else {
          const start = pinchStartRef.current;
          const next = pinchZoom(start.view, sizeRef.current, start.distance, distance, 1, maxZoomRef.current);
          viewRef.current = next;
          setView(next);
        }
        pinchingRef.current = true;
        return;
      }
      if (pinchingRef.current) {
        pinchingRef.current = false;
        pinchStartRef.current = null;
        dragStart.current = { x: viewRef.current.x, y: viewRef.current.y };
        panGestureBaseRef.current = { dx: gesture.dx, dy: gesture.dy };
        return;
      }
      const next = {
        ...viewRef.current,
        x: dragStart.current.x + gesture.dx - panGestureBaseRef.current.dx,
        y: dragStart.current.y + gesture.dy - panGestureBaseRef.current.dy,
      };
      viewRef.current = next;
      setView(next);
    },
    onPanResponderRelease: () => {
      pinchStartRef.current = null;
      pinchingRef.current = false;
      dragStart.current = { x: viewRef.current.x, y: viewRef.current.y };
    },
    onPanResponderTerminate: () => {
      pinchStartRef.current = null;
      pinchingRef.current = false;
      dragStart.current = { x: viewRef.current.x, y: viewRef.current.y };
    },
  }), []);

  const webMapInput = Platform.OS === 'web' ? {
    onWheel: (event: MapPointerEvent) => {
      const native = event.nativeEvent ?? event;
      const deltaY = native.deltaY ?? event.deltaY;
      if (deltaY === undefined) return;
      event.preventDefault?.();
      const rect = event.currentTarget?.getBoundingClientRect?.();
      const pointerAnchor = {
        x: (native.clientX ?? event.clientX ?? NaN) - (rect?.left ?? 0),
        y: (native.clientY ?? event.clientY ?? NaN) - (rect?.top ?? 0),
      };
      const safeAnchor = {
        x: Number.isFinite(pointerAnchor.x) ? pointerAnchor.x : size.width / 2,
        y: Number.isFinite(pointerAnchor.y) ? pointerAnchor.y : size.height / 2,
      };
      const wheelAnchor = legendFocusedRef.current
        ? { x: size.width / 2, y: size.height / 2 }
        : safeAnchor;
      const next = wheelZoom(viewRef.current, size, deltaY, 1, maxZoomRef.current, wheelAnchor);
      viewRef.current = next;
      setView(next);
    },
    onPointerDown: (event: MapPointerEvent) => {
      const native = event.nativeEvent ?? event;
      if (native.button !== 1) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      legendFocusedRef.current = false;
      if (native.pointerId !== undefined) event.currentTarget?.setPointerCapture?.(native.pointerId);
      middleDragRef.current = {
        pointerId: native.pointerId ?? -1,
        x: native.clientX ?? event.clientX ?? 0,
        y: native.clientY ?? event.clientY ?? 0,
        view: { x: viewRef.current.x, y: viewRef.current.y },
      };
    },
    onPointerMove: (event: MapPointerEvent) => {
      const drag = middleDragRef.current;
      if (!drag) return;
      const native = event.nativeEvent ?? event;
      if (drag.pointerId !== -1 && native.pointerId !== drag.pointerId) return;
      const next = {
        ...viewRef.current,
        x: drag.view.x + (native.clientX ?? event.clientX ?? drag.x) - drag.x,
        y: drag.view.y + (native.clientY ?? event.clientY ?? drag.y) - drag.y,
      };
      viewRef.current = next;
      setView(next);
      event.preventDefault?.();
    },
    onPointerUp: (event: MapPointerEvent) => {
      const drag = middleDragRef.current;
      if (!drag) return;
      const native = event.nativeEvent ?? event;
      if (drag.pointerId !== -1 && native.pointerId !== drag.pointerId) return;
      if (native.pointerId !== undefined) event.currentTarget?.releasePointerCapture?.(native.pointerId);
      middleDragRef.current = null;
    },
    onPointerCancel: () => { middleDragRef.current = null; },
  } : {};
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
  const focusPlacemark = (placemark: GoogleMyMapData['placemarks'][number]) => {
    setSelectedId(placemark.id);
    if (!mapW || !mapH || placemark.coords.length === 0) return;
    const points = placemark.coords.map(([lon, lat]) => px(lon, lat));
    const center = points.reduce((total, point) => ({
      x: total.x + point[0] / points.length,
      y: total.y + point[1] / points.length,
    }), { x: 0, y: 0 });
    legendFocusedRef.current = true;
    const next = centerMapOnPoint(viewRef.current, { width: mapW, height: mapH }, center);
    viewRef.current = next;
    setView(next);
  };
  const selectMapPlacemark = (id: string) => {
    legendFocusedRef.current = false;
    setSelectedId(id);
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
  const apiBase = mapApiBase();

  const liveTileNodes = liveTiles.map(t => {
    const key = `${imagery}/${tileTheme}/${t.z}/${t.x}/${t.y}`;
    const failed = tileFail[key] ?? 0;
    if (failed >= 2) return null;
    const uri = failed === 0 && apiBase
      ? tileProxyUrl(apiBase, imagery, t.z, t.x, t.y, tileTheme)
      : tileDirectUrl(imagery, t.z, t.x, t.y, tileTheme);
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
  });

  // Screen-space label decluttering: constant pixel size, greedy placement, selected first, hidden at low zoom.
  const labelPx = 11 * labelScale;
  const labelH = labelPx + 6;
  const labelOffset = 5 * markerScale * 1.8;
  const labelWidth = (name: string) => Math.min(260, name.length * labelPx * 0.62 + 12);
  const shownLabels = new Set<string>();
  if (mapW && visibleRect) {
    const taken: Array<[number, number, number, number]> = [];
    const candidates = data.placemarks
      .filter(p => p.kind === 'point' && p.coords.length > 0 && effectiveVisibility(data, p) !== 'hidden')
      .map(p => {
        const [x, y] = px(p.coords[0][0], p.coords[0][1]);
        return { p, sx: x * scale, sy: y * scale, fx: x / mapW, fy: y / mapH };
      })
      .filter(c => c.fx >= visibleRect.fx0 - 0.02 && c.fx <= visibleRect.fx1 + 0.02 && c.fy >= visibleRect.fy0 - 0.02 && c.fy <= visibleRect.fy1 + 0.02)
      .sort((a, b) => Number(b.p.id === selectedId) - Number(a.p.id === selectedId));
    for (const c of candidates) {
      const isSel = c.p.id === selectedId;
      if (!isSel && (scale < 1.5 || shownLabels.size >= 150)) continue;
      const w = labelWidth(c.p.name);
      const rect: [number, number, number, number] = [c.sx + labelOffset, c.sy - labelH / 2, c.sx + labelOffset + w, c.sy + labelH / 2];
      const clash = taken.some(t => rect[0] < t[2] + 3 && rect[2] > t[0] - 3 && rect[1] < t[3] + 2 && rect[3] > t[1] - 2);
      if (clash && !isSel) continue;
      taken.push(rect);
      shownLabels.add(c.p.id);
    }
  }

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

        <View
          style={{ flex: 1, position: 'relative', overflow: 'hidden', ...(Platform.OS === 'web' ? { touchAction: 'none' } as object : {}) }}
          onLayout={e => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
          {...pan.panHandlers}
          {...(webMapInput as object)}
        >
          {mapW ? (
            <View style={{ position: 'absolute', left: (size.width - mapW) / 2, top: (size.height - mapH) / 2, width: mapW, height: mapH, transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.zoom }] }}>
              <View pointerEvents="none" style={{ ...bigOverlay, backgroundColor: '#000' }} />
              {/* Imagery: cached overview, cached sectors, then live tiles on top; failed live tiles reveal the cache. */}
              <View pointerEvents="none" testID="google-map-imagery" style={{ position: 'absolute', left: 0, top: 0, width: mapW, height: mapH, ...crtFilter }}>
                {overview?.[imagery] ? <Image source={{ uri: overview[imagery] }} resizeMode="stretch" style={absolute(mosaicPlacement(bounds, overview))} /> : null}
                {Object.entries(sectors ?? {}).map(([id, mosaic]) => mosaic[imagery]
                  ? <Image key={`${id}-${imagery}`} source={{ uri: mosaic[imagery] }} resizeMode="stretch" style={absolute(mosaicPlacement(bounds, mosaic))} />
                  : null)}
                {imagery === 'sat' ? liveTileNodes : null}
              </View>
              {/* Phosphor tint synced to the theme colour (multiply); native adds a desaturating blend. */}
              <View pointerEvents="none" style={{ ...bigOverlay, backgroundColor: palette.fg, mixBlendMode: 'multiply' }} />
              {imagery === 'map' ? (
                <View pointerEvents="none" testID="google-map-themed-tiles" style={{ position: 'absolute', left: 0, top: 0, width: mapW, height: mapH }}>{liveTileNodes}</View>
              ) : null}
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
                    ? <Polygon key={p.id} points={pts} fill={palette.fg} fillOpacity={0.12 * OPACITY[v]} stroke={palette.fg} strokeOpacity={OPACITY[v]} strokeWidth={1.4 / scale} onPress={() => selectMapPlacemark(p.id)} />
                    : <Polyline key={p.id} points={pts} fill="none" stroke={palette.fg} strokeOpacity={OPACITY[v]} strokeWidth={1.6 / scale} onPress={() => selectMapPlacemark(p.id)} />;
                })}
                {data.placemarks.filter(p => p.kind === 'point').map(p => {
                  const v = effectiveVisibility(data, p);
                  if (v === 'hidden') return null;
                  const [x, y] = px(p.coords[0][0], p.coords[0][1]);
                  const r = (5 * markerScale) / scale;
                  const icon = p.iconId ? iconById.get(p.iconId) : undefined;
                  const isSel = p.id === selectedId;
                  return (
                    <G key={p.id} opacity={OPACITY[v]} onPress={() => selectMapPlacemark(p.id)}>
                      {icon?.imageDataUri
                        ? <SvgImage x={x - r * 1.4} y={y - r * 1.4} width={r * 2.8} height={r * 2.8} href={icon.imageDataUri} />
                        : <><Circle cx={x} cy={y} r={r} fill={palette.bg} stroke={palette.fg} strokeWidth={1.5 / scale} /><Circle cx={x} cy={y} r={r * 0.35} fill={palette.fg} /></>}
                      {isSel ? <Circle cx={x} cy={y} r={r * 2.2} fill="none" stroke={palette.fg} strokeWidth={1.2 / scale} /> : null}
                      {shownLabels.has(p.id) ? (
                        <>
                          <Rect x={x + labelOffset / scale} y={y - labelH / 2 / scale} width={labelWidth(p.name) / scale} height={labelH / scale} rx={3 / scale}
                            fill={palette.bg} fillOpacity={0.88} stroke={palette.dim} strokeWidth={1 / scale} />
                          <SvgText x={x + (labelOffset + 6) / scale} y={y + labelPx * 0.35 / scale} fill={palette.fg} fontSize={labelPx / scale} fontWeight="700">{p.name}</SvgText>
                        </>
                      ) : null}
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
                onPress={() => {
                  if (icon === 'maximize') {
                    legendFocusedRef.current = false;
                    const reset = { zoom: 1, x: 0, y: 0 };
                    viewRef.current = reset;
                    setView(reset);
                    return;
                  }
                  setView(current => {
                    const zoom = Math.min(maxZoomRef.current, Math.max(1, current.zoom * (icon === 'plus' ? 1.6 : 1 / 1.6)));
                    const next = legendFocusedRef.current
                      ? zoomMapAtPoint(current, sizeRef.current, zoom, { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 })
                      : { ...current, zoom };
                    viewRef.current = next;
                    return next;
                  });
                }}
                style={{ ...box, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                <Feather name={icon} size={16} color={palette.fg} />
              </TouchableOpacity>
            ))}
          </View>
          {/* Floating overlays: absolutely positioned so opening or closing them never resizes the map viewport. */}
          <View pointerEvents="box-none" testID="google-map-overlays" style={{ position: 'absolute', left: 8, right: 8, bottom: Math.max(insets.bottom, 8), maxHeight: '75%', gap: 6, zIndex: 20 }}>
        {activeCell ? (
          <View style={{ ...box, padding: 8, gap: 4 }} testID="google-map-sector-panel">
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

        {selected && !legendEditing ? (
          <View style={{ ...box, padding: 8, gap: 2 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ ...mono, fontWeight: '700', fontSize: 12 }}>{selected.name}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close details" onPress={() => setSelectedId(null)}><Feather name="x" size={14} color={palette.fg} /></TouchableOpacity>
            </View>
            {selected.description ? <Text numberOfLines={5} style={{ ...mono, fontSize: 10, opacity: 0.85 }}>{selected.description}</Text> : null}
            <Text style={{ ...mono, fontSize: 10 }}>LOCATION VISIBILITY: {LABEL[data.visibility[selected.id] ?? 'active']}</Text>
          </View>
        ) : null}

        <View style={{ ...box, maxHeight: legendOpen ? 240 : 40 }} testID="google-map-legend">
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 6 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Toggle legend"
              onPress={() => setLegendOpen(open => !open)}
              style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10 }}
            >
              <Text style={{ ...mono, fontWeight: '700', fontSize: 11, letterSpacing: 1.5 }}>MAP LEGEND</Text>
              <Feather name={legendOpen ? 'chevron-down' : 'chevron-up'} size={16} color={palette.fg} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={legendEditing ? 'Finish editing map legend' : 'Edit map legend'}
              accessibilityHint="Edit group names and location names or descriptions."
              accessibilityState={{ selected: legendEditing }}
              testID="google-map-legend-edit-toggle"
              onPress={() => {
                if (!legendEditing) {
                  setLegendOpen(true);
                  if (!expandedLayer && data.layers[0]) setExpandedLayer(data.layers[0].id);
                }
                setLegendEditing(editing => !editing);
              }}
              style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.dim }}
            >
              <Feather name={legendEditing ? 'check' : 'settings'} size={15} color={palette.fg} />
            </TouchableOpacity>
          </View>
          {legendOpen ? (
            <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 10, gap: 4 }}>
              {legendEditing ? (
                <View style={{ gap: 8, padding: 8, borderWidth: 1, borderColor: palette.dim, backgroundColor: palette.bg }}>
                  <Text style={{ ...mono, fontSize: 9, fontWeight: '700', letterSpacing: 1 }}>MAP DISPLAY SIZE</Text>
                  <MapSizeSlider
                    testID="google-map-marker-size"
                    label="Marker icon size"
                    min={0.8}
                    max={3}
                    value={markerScale}
                    foreground={palette.fg}
                    muted={palette.dim}
                    trackColor={palette.grid}
                    onChange={markerScale => updateMapData(current => ({
                      ...current,
                      displaySettings: { ...DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS, ...current.displaySettings, markerScale },
                    }))}
                  />
                  <MapSizeSlider
                    testID="google-map-label-size"
                    label="Location text size"
                    min={0.8}
                    max={3}
                    value={labelScale}
                    foreground={palette.fg}
                    muted={palette.dim}
                    trackColor={palette.grid}
                    onChange={labelScale => updateMapData(current => ({
                      ...current,
                      displaySettings: { ...DEFAULT_GOOGLE_MAP_DISPLAY_SETTINGS, ...current.displaySettings, labelScale },
                    }))}
                  />
                </View>
              ) : null}
              <Text style={{ ...mono, fontSize: 9, opacity: 0.7 }}>
                {legendEditing ? 'EDIT GROUP NAMES AND LOCATION DETAILS · CHANGES SAVE WITH THE CAMPAIGN' : 'TAP A ROW TO CYCLE: ACTIVE → DIMMED → HIDDEN'}
              </Text>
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
                      {legendEditing ? (
                        <>
                          <TextInput
                            testID={`google-map-edit-layer-${layer.id}`}
                            accessibilityLabel={`Group name for ${layer.name}`}
                            value={layer.name}
                            maxLength={120}
                            onChangeText={name => updateMapData(current => ({
                              ...current,
                              layers: current.layers.map(item => item.id === layer.id ? { ...item, name } : item),
                            }))}
                            style={{ ...mono, flex: 1, minWidth: 0, fontSize: 11, borderWidth: 1, borderColor: palette.dim, paddingHorizontal: 6, paddingVertical: 4 }}
                          />
                          <Text style={{ ...mono, fontSize: 9, color: palette.dim }}>{items.length}</Text>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Visibility: ${LABEL[v]}`} onPress={() => cycle(layer.id)} style={{ padding: 4 }}>
                            <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                          </TouchableOpacity>
                        </>
                      ) : (
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${layer.name}: ${LABEL[v]}`} onPress={() => cycle(layer.id)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text numberOfLines={1} style={{ ...mono, flex: 1, fontSize: 11, color: stateColor(v), textDecorationLine: v === 'hidden' ? 'line-through' : 'none' }}>{layer.name} ({items.length})</Text>
                          <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {open ? (legendEditing ? items : items.slice(0, 150)).map(p => {
                      const pv = data.visibility[p.id] ?? 'active';
                      return (
                        <View key={p.id} style={{ paddingLeft: 30 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }}>
                            <TouchableOpacity
                              accessibilityRole="button"
                              accessibilityLabel={legendEditing ? `Edit ${p.name}` : `Center map on ${p.name}`}
                              testID={`google-map-legend-entry-${p.id}`}
                              onPress={() => {
                                if (legendEditing) setSelectedId(p.id);
                                else focusPlacemark(p);
                              }}
                              style={{ flex: 1, minWidth: 0, paddingVertical: 3 }}
                            >
                              <Text numberOfLines={1} style={{ ...mono, fontSize: 10, color: stateColor(pv), textDecorationLine: pv === 'hidden' ? 'line-through' : 'none' }}>{p.name}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              accessibilityRole="button"
                              accessibilityLabel={`${p.name} visibility: ${LABEL[pv]}`}
                              accessibilityHint="Cycle between active, dimmed, and hidden."
                              testID={`google-map-legend-visibility-${p.id}`}
                              onPress={() => cycle(p.id)}
                              style={{ ...box, minWidth: 62, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 3 }}
                            >
                              <Text style={{ ...mono, fontSize: 9, fontWeight: '700', color: stateColor(pv) }}>{LABEL[pv]}</Text>
                            </TouchableOpacity>
                          </View>
                          {legendEditing && selectedId === p.id ? (
                            <View style={{ gap: 5, paddingTop: 4, paddingBottom: 7 }}>
                              <TextInput
                                testID={`google-map-edit-placemark-name-${p.id}`}
                                accessibilityLabel={`Location name for ${p.name}`}
                                placeholder="Location name"
                                value={p.name}
                                maxLength={120}
                                onChangeText={name => updateMapData(current => ({
                                  ...current,
                                  placemarks: current.placemarks.map(item => item.id === p.id ? { ...item, name } : item),
                                }))}
                                style={{ ...mono, fontSize: 10, borderWidth: 1, borderColor: palette.dim, paddingHorizontal: 6, paddingVertical: 5 }}
                              />
                              <TextInput
                                testID={`google-map-edit-placemark-description-${p.id}`}
                                accessibilityLabel={`Description for ${p.name}`}
                                placeholder="Location description"
                                value={p.description}
                                maxLength={2000}
                                multiline
                                onChangeText={description => updateMapData(current => ({
                                  ...current,
                                  placemarks: current.placemarks.map(item => item.id === p.id ? { ...item, description } : item),
                                }))}
                                style={{ ...mono, minHeight: 54, fontSize: 10, textAlignVertical: 'top', borderWidth: 1, borderColor: palette.dim, paddingHorizontal: 6, paddingVertical: 5 }}
                              />
                            </View>
                          ) : null}
                        </View>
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
                  <View key={icon.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 24, paddingVertical: 2 }}>
                    {legendEditing ? (
                      <>
                        <TextInput
                          testID={`google-map-edit-icon-category-${icon.id}`}
                          accessibilityLabel={`Marker type name for ${icon.name}`}
                          value={icon.name}
                          maxLength={80}
                          onChangeText={name => updateMapData(current => ({
                            ...current,
                            icons: current.icons.map(item => item.id === icon.id ? { ...item, name } : item),
                          }))}
                          style={{ ...mono, flex: 1, minWidth: 0, fontSize: 11, borderWidth: 1, borderColor: palette.dim, paddingHorizontal: 6, paddingVertical: 4 }}
                        />
                        <Text style={{ ...mono, fontSize: 9, color: palette.dim }}>{count}</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Visibility: ${LABEL[v]}`} onPress={() => cycle(key)} style={{ padding: 4 }}>
                          <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${icon.name}: ${LABEL[v]}`} onPress={() => cycle(key)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ ...mono, fontSize: 11, color: stateColor(v), textDecorationLine: v === 'hidden' ? 'line-through' : 'none' }}>◆ {icon.name} ({count})</Text>
                        <Text style={{ ...mono, fontSize: 9, color: stateColor(v) }}>{LABEL[v]}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
          </View>
        </View>

      </View>
    </Modal>
  );
}
