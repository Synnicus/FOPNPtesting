import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  BACKGROUND_SCENERY_PRESETS,
  resolveBackgroundSceneryId,
} from '@/data/backgroundScenery';
import { ColorControl } from './ModelColorPicker';
import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION, DEFAULT_TACTICAL_MOON_PHASE,
  DEFAULT_TACTICAL_NORTH_DIRECTION, TACTICAL_MOON_PHASES, TACTICAL_NORTH_DIRECTIONS,
  TACTICAL_WEATHER_GROUPS, TACTICAL_WEATHER_PRESETS, tacticalLightingPenalty,
  tacticalTimeOfDayForConditions, tacticalTimeOfDayForWeatherPreset, tacticalWeatherPresetSelection,
  type TacticalWeatherPresetId,
} from '@/data/combatLighting';
import {
  DEFAULT_TACTICAL_GRID_LINE_WIDTH, MAX_BOARD_TOTAL_ASSETS, MAX_TACTICAL_GRID_LINE_WIDTH,
  MIN_TACTICAL_GRID_LINE_WIDTH, type TacticalBoard, withTacticalBoardMovementMode,
} from '@/data/tacticalBoard';
import { DEFAULT_PILOT_TERRAIN_ID } from '@/data/vehicles';
import type { FogBrushMode, FogBrushSize } from '@/data/fogOfWar';
import { Btn, Label, Note, NumInput, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { boardImageAssetTotal, pickBoardImage } from './boardAssets';
import PilotTerrainPicker from './PilotTerrainPicker';
import MovementModeToggle from './MovementModeToggle';

export default function SettingsPanel(props: {
  board: TacticalBoard; update: (fn: (b: TacticalBoard) => TacticalBoard) => void;
  isGM?: boolean; fogBrushMode?: FogBrushMode | null; fogBrushSize?: FogBrushSize;
  onFogBrushModeChange?: (mode: FogBrushMode | null) => void;
  onFogBrushSizeChange?: (size: FogBrushSize) => void;
  onResetFog?: () => void; onRevealAllFog?: () => void;
}) {
  const c = useColors();
  const { board } = props;
  const [msg, setMsg] = useState('');
  const [backgroundSceneryPickerOpen, setBackgroundSceneryPickerOpen] = useState(false);
  const set = (p: Partial<TacticalBoard>) => props.update(b => ({ ...b, ...p }));
  const resize = (dimension: 'columns' | 'rows', value: number) => {
    if (!Number.isInteger(value) || value < 10 || value > 200) return;
    const textureBounds = board.backgroundTextureColumns === undefined || board.backgroundTextureRows === undefined
      ? { backgroundTextureColumns: board.columns, backgroundTextureRows: board.rows }
      : {};
    set({ ...textureBounds, [dimension]: value });
  };
  const upBg = async () => {
    const r = await pickBoardImage(board, board.backgroundDataUri?.length ?? 0, 0.8);
    if (!r) return; if ('error' in r) setMsg(r.error); else {
      setMsg('');
      set({
        backgroundDataUri: r.uri,
        backgroundTextureColumns: board.columns,
        backgroundTextureRows: board.rows,
      });
    }
  };
  const lightingCondition = board.lightingCondition ?? DEFAULT_TACTICAL_LIGHTING_CONDITION;
  const selectedWeatherPresetId = tacticalWeatherPresetSelection(board.weatherPresetId, lightingCondition);
  const moonPhase = board.moonPhase ?? DEFAULT_TACTICAL_MOON_PHASE;
  const northDirection = board.northDirection ?? DEFAULT_TACTICAL_NORTH_DIRECTION;
  const automaticTimeOfDay = board.weatherPresetId
    ? tacticalTimeOfDayForWeatherPreset(board.weatherPresetId, moonPhase)
    : tacticalTimeOfDayForConditions(lightingCondition, moonPhase);
  const legacyMixedWeather = !board.weatherPresetId && [
    'light_rain_dust',
    'medium_rain_dust',
    'heavy_rain_dust',
    'downpour_dust_storm_flare',
    'blizzard_hurricane_tornado',
  ].includes(lightingCondition);
  const skyboxEnabled = board.skyboxEnabled !== false;
  const backgroundSceneryId = resolveBackgroundSceneryId(board.backgroundSceneryId, board.terrainPresetId);
  const selectedBackgroundScenery = BACKGROUND_SCENERY_PRESETS.find(preset => preset.id === backgroundSceneryId)!;
  const weatherLightingEnabled = board.weatherLightingEnabled !== false;
  const atmosphericSoundEnabled = board.atmosphericSoundEnabled !== false;
  const fogEnabled = board.fogOfWarEnabled === true;
  const scenePenalty = tacticalLightingPenalty(lightingCondition, moonPhase);
  return (
    <View style={{ gap: 8 }}>
      <MovementModeToggle
        value={board.movementMode ?? 'grid-snap'}
        disabled={props.isGM === false}
        testID="combat-map-movement-mode"
        onChange={mode => props.update(current => withTacticalBoardMovementMode(current, mode))}
      />
      <Section title="TERRAIN IMAGE">
        <Row>
          <Btn icon="image" label="UPLOAD TERRAIN" onPress={() => void upBg()} />
          {board.backgroundDataUri ? <Btn icon="rotate-ccw" label={board.terrainPresetId ? 'USE TERRAIN PRESET' : 'USE DEFAULT DESERT'} onPress={() => set({
            backgroundDataUri: undefined,
            backgroundTextureColumns: board.columns,
            backgroundTextureRows: board.rows,
          })} /> : null}
        </Row>
        <Stepper label="TERRAIN SCALE" value={board.backgroundScale} min={0.1} max={10} step={0.1} onChange={n => set({ backgroundScale: n })} />
        <Label>{tr('Image budget {0} / {1} MB', (boardImageAssetTotal(board) / 1e6).toFixed(1), (MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0))}</Label>
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      {props.isGM !== false && <Section title="FOG OF WAR">
        <Btn
          icon="eye"
          label={fogEnabled ? 'FOG OF WAR: ON' : 'FOG OF WAR: OFF'}
          active={fogEnabled}
          testID="combat-fog-of-war-toggle"
          onPress={() => {
            props.update(b => ({ ...b, fogOfWarEnabled: !fogEnabled }));
            if (!fogEnabled) props.onFogBrushModeChange?.(null);
          }}
        />
        {fogEnabled && <>
          <NumInput
            label="BASE VISION (CELLS)"
            value={board.baseVisionRange ?? 8}
            onChange={value => Number.isInteger(value) && value >= 1 && value <= 200 && set({ baseVisionRange: value })}
          />
          <Note>Player characters gain 1 vision cell for every 2 Perception points above 5. Solid walls and closed doors block sight; climbable-only cover does not.</Note>
          <Label>GM REVEAL / HIDE BRUSH</Label>
          <Row>
            <Btn
              compact
              icon="eye"
              label="REVEAL"
              active={props.fogBrushMode === 'reveal'}
              testID="combat-fog-brush-reveal"
              onPress={() => props.onFogBrushModeChange?.(props.fogBrushMode === 'reveal' ? null : 'reveal')}
            />
            <Btn
              compact
              icon="eye-off"
              label="HIDE"
              active={props.fogBrushMode === 'hide'}
              testID="combat-fog-brush-hide"
              onPress={() => props.onFogBrushModeChange?.(props.fogBrushMode === 'hide' ? null : 'hide')}
            />
          </Row>
          <Row>
            {([1, 3, 5] as const).map(size => (
              <Btn
                key={size}
                compact
                label={`${size}×`}
                active={(props.fogBrushSize ?? 1) === size}
                testID={`combat-fog-brush-size-${size}`}
                onPress={() => props.onFogBrushSizeChange?.(size)}
              />
            ))}
          </Row>
          <Row>
            <Btn compact label="RESET FOG" testID="combat-fog-reset" onPress={() => props.onResetFog?.()} />
            <Btn compact label="REVEAL ALL" testID="combat-fog-reveal-all" onPress={() => props.onRevealAllFog?.()} />
          </Row>
          {props.fogBrushMode && <Note>Tap or drag across board cells to {props.fogBrushMode} them. Select the active brush again to stop.</Note>}
        </>}
      </Section>}
      {board.movementMode !== 'free' && <Section title="GRID">
        <Row>
          <Btn label="HEX" active={board.grid === 'hex'} onPress={() => set({ grid: 'hex' })} />
          <Btn label="SQUARE" active={board.grid === 'square'} onPress={() => set({ grid: 'square' })} />
        </Row>
        <Row>
          <NumInput label="METERS PER CELL" value={board.metersPerCell} onChange={n => n >= 0.25 && n <= 100 && set({ metersPerCell: n })} width={90} />
          <NumInput label="COLUMNS" value={board.columns} onChange={n => resize('columns', n)} />
          <NumInput label="ROWS" value={board.rows} onChange={n => resize('rows', n)} />
        </Row>
        <Stepper
          label={tr('GRID LINE WIDTH')}
          value={board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH}
          min={MIN_TACTICAL_GRID_LINE_WIDTH}
          max={MAX_TACTICAL_GRID_LINE_WIDTH}
          step={0.1}
          fmt={n => n.toFixed(1)}
          onChange={n => set({ gridLineWidth: n })}
        />
        <View style={{ gap: 5 }}>
          <Label>{tr('GRID LINE COLOR')}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 7 }}>
            <Touch
              testID="combat-map-grid-color-default"
              accessibilityRole="button"
              accessibilityLabel={tr('Grid line color {0}', tr('Default'))}
              onPress={() => set({ gridLineColor: undefined })}
              style={{ minWidth: 48, minHeight: 40, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 5, borderWidth: 1, borderColor: !board.gridLineColor ? c.primary : c.border, borderRadius: 7, backgroundColor: c.background }}
            >
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: c.text, borderWidth: 1, borderColor: c.border }} />
              <Text style={{ color: c.mutedForeground, fontSize: 8, fontWeight: '700' }}>{tr('Default')}</Text>
            </Touch>
            <ColorControl
              title={tr('GRID LINE COLOR')}
              value={board.gridLineColor ?? c.text}
              testID="combat-map-grid-color-wheel"
              hideTitle
              onChange={color => set({ gridLineColor: color })}
            />
          </View>
        </View>
        <Label>DIFFICULT TERRAIN (AP MULTIPLIER)</Label>
        <Row>{([1, 2, 3] as const).map(t => <Btn key={t} compact label={`x${t}`} active={board.movementTerrain === t} onPress={() => set({ movementTerrain: t })} />)}</Row>
        <Note>{board.grid === 'square' ? 'Square grids count diagonal steps as one cell (Chebyshev distance).' : 'Hex distance counts cells center to center; range uses the nearest footprint cells.'}</Note>
      </Section>}
      <Section title={tr('LIGHTING & ATMOSPHERE')}>
        <View style={{ gap: 6 }}>
          <Btn
            icon="image"
            label={tr('3D SKYBOX')}
            active={skyboxEnabled}
            testID="combat-map-skybox-toggle"
            onPress={() => set({ skyboxEnabled: !skyboxEnabled })}
          />
          <View style={{ alignSelf: 'stretch' }}>
            <Btn
              icon="layers"
              label={tr('BACKGROUND SCENERY: {0}', tr(selectedBackgroundScenery.label))}
              disabled={!skyboxEnabled || props.isGM === false}
              testID="combat-background-scenery-open"
              a11y={tr('BACKGROUND SCENERY: {0}', tr(selectedBackgroundScenery.label))}
              onPress={() => setBackgroundSceneryPickerOpen(true)}
            />
          </View>
          <Btn
            icon="cloud"
            label={tr('3D WEATHER & SOLAR LIGHTING')}
            active={weatherLightingEnabled}
            testID="combat-map-weather-solar-toggle"
            onPress={() => set({
              weatherLightingEnabled: !weatherLightingEnabled,
              ...(!weatherLightingEnabled ? { timeOfDay: automaticTimeOfDay } : {}),
            })}
          />
        </View>
        <Note>{tr('These switches affect 3D visuals only. Combat lighting penalties remain unchanged.')}</Note>
        <Btn
          icon={atmosphericSoundEnabled ? 'volume-2' : 'volume-x'}
          label={tr('ATMOSPHERIC SOUND')}
          active={atmosphericSoundEnabled}
          disabled={props.isGM === false}
          testID="combat-map-atmospheric-sound-toggle"
          onPress={() => set({ atmosphericSoundEnabled: !atmosphericSoundEnabled })}
        />
        <Note>{tr('Procedural weather audio follows the selected weather and respects sound settings.')}</Note>
        <Label>{`${tr('TIME OF DAY')}: ${tr(automaticTimeOfDay[0].toUpperCase() + automaticTimeOfDay.slice(1))}`}</Label>
        <Label>{tr('MAP NORTH ORIENTATION')}</Label>
        <Row>
          {TACTICAL_NORTH_DIRECTIONS.map(direction => (
            <Btn
              key={direction.id}
              compact
              label={tr(direction.label)}
              active={northDirection === direction.id}
              testID={`combat-map-north-${direction.id}`}
              onPress={() => set({ northDirection: direction.id })}
            />
          ))}
        </Row>
        <View style={{ gap: 8 }}>
          <Label>{tr('WEATHER / LIGHTING')}</Label>
          {TACTICAL_WEATHER_GROUPS.map(group => (
            <View key={group.id} style={{ gap: 5 }}>
              <Label>{tr(group.label)}</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {TACTICAL_WEATHER_PRESETS.filter(preset => preset.group === group.id).map(preset => {
                  const active = selectedWeatherPresetId === preset.id;
                  return (
                    <Touch
                      key={preset.id}
                      testID={`combat-map-weather-${preset.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={tr('{0}, to-hit penalty {1} percent', tr(preset.label), preset.penalty)}
                      accessibilityState={{ selected: active }}
                      onPress={() => set({
                        weatherPresetId: preset.id as TacticalWeatherPresetId,
                        lightingCondition: preset.lightingCondition,
                        timeOfDay: tacticalTimeOfDayForWeatherPreset(preset.id, moonPhase),
                      })}
                      style={{
                        width: '48%',
                        flexGrow: 1,
                        minHeight: 40,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                        borderWidth: 1,
                        borderColor: active ? c.primary : c.border,
                        borderRadius: 8,
                        backgroundColor: active ? c.primary + '18' : c.background,
                      }}
                    >
                      <Text numberOfLines={2} style={{ flex: 1, color: active ? c.primary : c.text, fontSize: 9, fontWeight: '700' }}>
                        {tr(preset.label)}
                      </Text>
                      <Text style={{ color: preset.penalty === 0 ? c.primary : c.destructive, fontSize: 10, fontWeight: '800' }}>
                        {preset.penalty === 0 ? '0%' : `−${preset.penalty}%`}
                      </Text>
                    </Touch>
                  );
                })}
              </View>
            </View>
          ))}
          {legacyMixedWeather && (
            <Note>{tr('Older saved maps with combined weather keep their original mixed particles until you choose a new preset.')}</Note>
          )}
          <Label>{tr('MOON PHASE (ADDITIONAL AT NIGHT)')}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {TACTICAL_MOON_PHASES.map(phase => {
              const active = moonPhase === phase.id;
              return (
                <Touch
                  key={phase.id}
                  testID={`combat-map-moon-${phase.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={tr('{0}, additional to-hit penalty {1} percent', tr(phase.label), phase.penalty)}
                  accessibilityState={{ selected: active }}
                  onPress={() => set({
                    moonPhase: phase.id,
                    timeOfDay: board.weatherPresetId
                      ? tacticalTimeOfDayForWeatherPreset(board.weatherPresetId, phase.id)
                      : tacticalTimeOfDayForConditions(lightingCondition, phase.id),
                  })}
                  style={{
                    width: '48%',
                    flexGrow: 1,
                    minHeight: 36,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    borderWidth: 1,
                    borderColor: active ? c.primary : c.border,
                    borderRadius: 8,
                    backgroundColor: active ? c.primary + '18' : c.background,
                  }}
                >
                  <Text numberOfLines={1} style={{ flex: 1, color: active ? c.primary : c.text, fontSize: 9, fontWeight: '700' }}>
                    {tr(phase.label)}
                  </Text>
                  <Text style={{ color: phase.penalty === 0 ? c.primary : c.destructive, fontSize: 10, fontWeight: '800' }}>
                    {phase.penalty === 0 ? '0%' : `−${phase.penalty}%`}
                  </Text>
                </Touch>
              );
            })}
          </View>
          <Note>{tr('Mapped attackers use this automatic to-hit penalty: {0}. Moon phase adds its listed penalty. Clear / sunny is the default.', scenePenalty === 0 ? '0%' : `−${scenePenalty}%`)}</Note>
        </View>
        <PilotTerrainPicker
          value={board.pilotTerrainId ?? DEFAULT_PILOT_TERRAIN_ID}
          testID="combat-map-driving-terrain"
          label="DRIVING TERRAIN"
          onChange={pilotTerrainId => set({ pilotTerrainId })}
        />
        <Note>{tr('This terrain modifier applies to every vehicle on this map.')}</Note>
      </Section>
      <Section title={tr('VISUAL OPTIONS')}>
        <Btn
          compact
          icon="circle"
          label={tr('REMOVE BASES')}
          a11y={tr(board.removeBases ? 'Restore character bases' : 'Remove character bases')}
          active={!!board.removeBases}
          testID="combat-map-remove-bases-toggle"
          onPress={() => set({ removeBases: !board.removeBases })}
        />
        <Note>{tr('In 3D, characters stand directly on the map. Facing arrows remain visible within their hex.')}</Note>
        <Btn
          compact
          icon="film"
          label={tr('ANIMATE STANDEE GIFS')}
          a11y={tr(board.animateStandeeGifs ? 'Disable standee GIF animation' : 'Enable standee GIF animation')}
          active={!!board.animateStandeeGifs}
          testID="combat-map-animate-standee-gifs-toggle"
          onPress={() => set({ animateStandeeGifs: !board.animateStandeeGifs })}
        />
        <Note>{tr('When off, GIF standees display only their first frame. This option affects 3D standee art; unsupported or oversized GIFs stay on frame one.')}</Note>
        <Btn
          compact
          icon="video"
          label={tr('CINEMATIC CAMERA')}
          a11y={tr(board.cinematicCameraEnabled ? 'Disable cinematic camera' : 'Enable cinematic camera')}
          active={!!board.cinematicCameraEnabled}
          testID="combat-map-cinematic-camera-toggle"
          onPress={() => set({ cinematicCameraEnabled: !board.cinematicCameraEnabled })}
        />
        <Note>{tr('In 3D, attacks focus on the attacker, follow the first projectile in slow motion, then hold an isometric view of the defender. The camera is inactive in 2D.')}</Note>
      </Section>
      <Modal
        visible={backgroundSceneryPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setBackgroundSceneryPickerOpen(false)}
        testID="background-scenery-picker"
      >
        <View style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 14,
          paddingVertical: 20,
          backgroundColor: 'rgba(0,0,0,0.78)',
        }}>
          <View
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: 560,
              maxHeight: '86%',
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: c.primary,
              borderRadius: 10,
              backgroundColor: c.background,
            }}
          >
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderBottomWidth: 1,
              borderBottomColor: c.border,
              backgroundColor: c.card,
            }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  accessibilityRole="header"
                  style={{ color: c.primary, fontSize: 13, fontWeight: '900', letterSpacing: 0.8 }}
                >
                  {tr('SELECT BACKGROUND SCENERY')}
                </Text>
              </View>
              <Btn
                compact
                square
                icon="x"
                a11y={tr('Close')}
                testID="combat-background-scenery-close"
                onPress={() => setBackgroundSceneryPickerOpen(false)}
              />
            </View>
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ gap: 8, padding: 10 }}
              keyboardShouldPersistTaps="handled"
            >
              {BACKGROUND_SCENERY_PRESETS.map(preset => {
                const active = backgroundSceneryId === preset.id;
                return (
                  <Touch
                    key={preset.id}
                    testID={`combat-background-scenery-option-${preset.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${tr(preset.label)}. ${tr(preset.description)}`}
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      props.update(boardValue => ({ ...boardValue, backgroundSceneryId: preset.id }));
                      setBackgroundSceneryPickerOpen(false);
                    }}
                    style={{
                      minHeight: 64,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingHorizontal: 11,
                      paddingVertical: 9,
                      borderWidth: 1,
                      borderColor: active ? c.primary : c.border,
                      borderRadius: 8,
                      backgroundColor: active ? c.primary + '18' : c.card,
                    }}
                  >
                    <Feather name={active ? 'check-circle' : 'circle'} size={18} color={active ? c.primary : c.mutedForeground} />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={{ color: active ? c.primary : c.text, fontSize: 11, fontWeight: '800' }}>
                        {tr(preset.label)}
                      </Text>
                      <Text style={{ color: c.mutedForeground, fontSize: 10, lineHeight: 15 }}>
                        {tr(preset.description)}
                      </Text>
                    </View>
                  </Touch>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
