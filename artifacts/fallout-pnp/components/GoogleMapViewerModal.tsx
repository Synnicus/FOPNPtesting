import React, { useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Platform, ScrollView, View } from 'react-native';
import Svg, { Circle, G, Image as SvgImage, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { CampaignMap, GoogleMapVisibility, GoogleMyMapData } from '@/context/types';
import {
  effectiveVisibility,
  googleMapBounds,
  nextVisibility,
  projectPoint,
} from '@/data/googleMyMaps';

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
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragStart = useRef({ x: 0, y: 0 });

  const bounds = useMemo(() => googleMapBounds(data), [data]);
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const lonSpan = (bounds.maxLon - bounds.minLon) * Math.cos((midLat * Math.PI) / 180);
  const aspect = Math.max(0.05, lonSpan / (bounds.maxLat - bounds.minLat));
  const mapW = size.width && size.height ? Math.min(size.width, size.height * aspect) : 0;
  const mapH = mapW ? mapW / aspect : 0;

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
    const [nx, ny] = projectPoint(bounds, lon, lat);
    return [nx * mapW, ny * mapH] as const;
  };
  const iconById = useMemo(() => new Map(data.icons.map(i => [i.id, i])), [data.icons]);
  const selected = data.placemarks.find(p => p.id === selectedId) ?? null;
  const scale = view.zoom;

  const mono = { fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, color: palette.fg } as const;
  const box = { borderWidth: 1, borderColor: palette.fg, backgroundColor: palette.bg } as const;
  const stateColor = (v: GoogleMapVisibility) => (v === 'active' ? palette.fg : v === 'dimmed' ? palette.dim : '#555');

  const gridLines: React.ReactNode[] = [];
  for (let i = 0; i <= 10 && mapW; i += 1) {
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
              {data.placemarks.length} LOCATIONS · SYNCED {data.syncedAt ? new Date(data.syncedAt).toLocaleDateString() : 'N/A'} · OFFLINE CACHE
            </Text>
          </View>
          {data.mid ? (
            <TouchableOpacity accessibilityRole="button" testID="google-map-resync" onPress={onResync} disabled={syncing} style={{ ...box, paddingHorizontal: 8, paddingVertical: 6, opacity: syncing ? 0.5 : 1 }}>
              <Text style={{ ...mono, fontSize: 10, fontWeight: '700' }}>{syncing ? 'SYNCING…' : 'RE-SYNC MAP'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={{ flex: 1 }} onLayout={e => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} {...pan.panHandlers}>
          {mapW ? (
            <View style={{ position: 'absolute', left: (size.width - mapW) / 2, top: (size.height - mapH) / 2, width: mapW, height: mapH, transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.zoom }] }}>
              <Svg width={mapW} height={mapH}>
                <Rect x={0} y={0} width={mapW} height={mapH} fill="#000" stroke={palette.dim} strokeWidth={1 / scale} />
                {gridLines}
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
          ) : null}
          {/* CRT scanlines + vignette; never intercepts touches. */}
          <View pointerEvents="none" style={{ position: 'absolute', inset: 0, ...(Platform.OS === 'web' ? {
            backgroundImage: `repeating-linear-gradient(0deg, rgba(0,0,0,0.28) 0px, rgba(0,0,0,0.28) 1px, transparent 1px, transparent 3px), radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.75) 100%)`,
            pointerEvents: 'none',
          } as object : { backgroundColor: 'rgba(0,0,0,0.08)' }) }} />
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
