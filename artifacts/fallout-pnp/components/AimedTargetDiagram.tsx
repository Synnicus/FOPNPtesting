import React, { useMemo, useState } from 'react';
import { Image, type ImageSourcePropType, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';
import { LocalizedText, LocalizedTouchableOpacity } from '@/components/LocalizedText';

export type AimedTargetArchetype =
  | 'humanoid'
  | 'dog'
  | 'robot'
  | 'deathclaw'
  | 'radscorpion'
  | 'brahmin'
  | 'car'
  | 'militaryCar'
  | 'tank';

export type AimedTargetOption = {
  key: string;
  label: string;
  region: string;
  hitPenalty: number;
  critBonus: number;
  selected: boolean;
  equipmentLabel?: string;
  disabled?: boolean;
};

export type AimedTargetDiagramProps = {
  archetype: AimedTargetArchetype;
  artwork?: ImageSourcePropType;
  title: string;
  options: readonly AimedTargetOption[];
  onSelect(key: string): void;
};

const FIGURE_WIDTH = 112;
const FIGURE_HEIGHT = 220;
const ROW_HEIGHT = 62;
const MIN_STAGE_HEIGHT = 248;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function VehicleFigureArt({ archetype, colors }: { archetype: AimedTargetArchetype; colors: ReturnType<typeof useColors> }) {
  const fill = colors.primary;
  const detail = colors.primaryForeground;
  const stroke = colors.primary;

  if (archetype === 'tank') {
    return (
      <>
        <Path d="M10 119 17 91q4-12 16-12h57q13 0 18 12l8 28-12 14H21Z" fill={fill} />
        <Path d="m32 78 9-20q5-9 15-9h22q10 0 15 10l7 19Z" fill={fill} />
        <Rect x="55" y="40" width="41" height="7" rx="3" fill={fill} />
        <Path d="M24 92h77M21 118h88" stroke={detail} strokeWidth="2" opacity={0.7} />
        <Circle cx="34" cy="119" r="8" fill={colors.background} stroke={stroke} strokeWidth="4" />
        <Circle cx="57" cy="119" r="8" fill={colors.background} stroke={stroke} strokeWidth="4" />
        <Circle cx="81" cy="119" r="8" fill={colors.background} stroke={stroke} strokeWidth="4" />
        <Circle cx="103" cy="119" r="8" fill={colors.background} stroke={stroke} strokeWidth="4" />
      </>
    );
  }

  return (
    <>
      <Path d="m12 115 7-22q3-8 12-10l12-19q5-8 15-8h24q9 0 15 9l13 18q9 3 10 12l2 20-9 7H17Z" fill={fill} />
      <Path d="m48 70-10 15h48L77 68q-2-3-7-3H57q-5 0-9 5Z" fill={detail} opacity={0.32} />
      <Path d="M44 66 39 86m43-20 10 21M13 101h106" fill="none" stroke={detail} strokeWidth="2" opacity={0.7} />
      <Circle cx="37" cy="117" r="12" fill={colors.background} stroke={stroke} strokeWidth="5" />
      <Circle cx="94" cy="117" r="12" fill={colors.background} stroke={stroke} strokeWidth="5" />
      {archetype === 'militaryCar' ? (
        <>
          <Rect x="56" y="43" width="17" height="10" rx="2" fill={fill} />
          <Line x1="65" y1="43" x2="65" y2="31" stroke={stroke} strokeWidth="3" />
        </>
      ) : null}
    </>
  );
}

function regionPoint(archetype: AimedTargetArchetype, region: string): { x: number; y: number } {
  const value = region.toLowerCase();
  const y =
    /head|eye|horn|antenna|sensor|turret|driver|windshield/.test(value) ? 31 :
    /arm|claw|front leg|left leg|right leg|wheel|track|tire/.test(value) ? 95 :
    /hand|weapon|tail|stinger|rear leg|back leg/.test(value) ? 147 :
    /foot|leg|engine|rear|hull/.test(value) ? 188 :
    /torso|body|chest|abdomen|core|cabin|door/.test(value) ? 105 : 72;

  const x =
    /head|eye|horn|antenna|sensor|turret|driver|windshield/.test(value) ? 56 :
    /arm|claw|front leg|left leg|right leg/.test(value) ? 38 :
    /hand|weapon|tail|stinger|rear leg|back leg/.test(value) ? 82 :
    /wheel|track|tire/.test(value) ? 82 :
    /torso|body|chest|abdomen|core|cabin|door|engine|hull/.test(value) ? 59 : 60;

  if (archetype === 'dog' || archetype === 'brahmin' || archetype === 'radscorpion') {
    return { x: y < 60 ? 82 : y > 140 ? 38 : x, y: y < 60 ? 71 : y > 140 ? 162 : y };
  }
  if (archetype === 'car' || archetype === 'militaryCar' || archetype === 'tank') {
    return { x: /wheel|track|tire/.test(value) ? 34 : /rear|engine/.test(value) ? 95 : x, y: y < 60 ? 78 : y > 140 ? 143 : 112 };
  }
  return { x, y };
}

export default function AimedTargetDiagram({
  archetype,
  artwork,
  title,
  options,
  onSelect,
}: AimedTargetDiagramProps) {
  const colors = useColors();
  const [stageWidth, setStageWidth] = useState(0);
  const figureWidth = clamp(stageWidth * 0.32, 88, FIGURE_WIDTH);
  const stageHeight = Math.max(MIN_STAGE_HEIGHT, options.length * ROW_HEIGHT);
  const figureTop = (stageHeight - FIGURE_HEIGHT) / 2;
  const scanLines = useMemo(() => Array.from({ length: 35 }, (_, index) => index * 6 + 4), []);

  const onLayout = (event: LayoutChangeEvent) => setStageWidth(event.nativeEvent.layout.width);

  return (
    <View
      testID="aimed-target-diagram"
      style={[styles.root, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.headerMark}>
          <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
          <LocalizedText style={[styles.eyebrow, { color: colors.mutedForeground }]}>TARGETING</LocalizedText>
        </View>
        <LocalizedText style={[styles.title, { color: colors.text }]} numberOfLines={2}>{title}</LocalizedText>
      </View>

      <View style={styles.stage} onLayout={onLayout}>
        {stageWidth > 0 ? (
          <>
            <Svg
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              width={stageWidth}
              height={stageHeight}
              viewBox={`0 0 ${stageWidth} ${stageHeight}`}
            >
              {options.map((option, index) => {
                const point = regionPoint(archetype, option.region);
                const startX = figureWidth * (point.x / 120);
                const startY = figureTop + point.y;
                const endY = index * ROW_HEIGHT + ROW_HEIGHT / 2;
                const bendX = figureWidth + 8;
                return (
                  <Path
                    key={`link-${option.key}`}
                    d={`M ${startX} ${startY} L ${bendX} ${startY} L ${bendX + 8} ${endY} L ${figureWidth + 12} ${endY}`}
                    fill="none"
                    stroke={option.selected ? colors.primary : colors.border}
                    strokeWidth={option.selected ? 1.8 : 1}
                    opacity={option.disabled ? 0.35 : 0.8}
                  />
                );
              })}
            </Svg>
            <View
              testID="aimed-target-diagram-figure"
              accessibilityLabel={`${archetype} target silhouette`}
              style={[styles.figureFrame, { width: figureWidth, height: stageHeight }]}
              pointerEvents="none"
            >
              <Svg width={figureWidth} height={stageHeight} viewBox={`0 0 120 ${stageHeight}`} preserveAspectRatio="xMidYMid meet" style={StyleSheet.absoluteFill}>
                <Rect x="5" y={figureTop - 5} width="110" height={FIGURE_HEIGHT + 10} rx="5" fill={colors.secondary} opacity={0.34} />
              </Svg>
              {artwork ? (
                <Image
                  testID="aimed-target-diagram-art"
                  source={artwork}
                  resizeMode="contain"
                  tintColor={colors.primary}
                  accessible
                  accessibilityLabel={`${archetype} target artwork`}
                  style={[styles.figureArt, {
                    left: 0,
                    top: figureTop,
                    width: figureWidth,
                    height: FIGURE_HEIGHT,
                  }]}
                />
              ) : (
                <Svg width={figureWidth} height={stageHeight} viewBox={`0 0 120 ${stageHeight}`} preserveAspectRatio="xMidYMid meet" style={StyleSheet.absoluteFill}>
                  <G transform={`translate(0 ${figureTop})`}>
                    <VehicleFigureArt archetype={archetype} colors={colors} />
                  </G>
                </Svg>
              )}
              <Svg width={figureWidth} height={stageHeight} viewBox={`0 0 120 ${stageHeight}`} preserveAspectRatio="xMidYMid meet" style={StyleSheet.absoluteFill}>
                <Line x1="60" y1={figureTop - 1} x2="60" y2={figureTop + FIGURE_HEIGHT + 1} stroke={colors.border} strokeWidth="0.7" strokeDasharray="2 5" />
                <Line x1="8" y1={figureTop + 110} x2="112" y2={figureTop + 110} stroke={colors.border} strokeWidth="0.7" strokeDasharray="2 5" />
                {scanLines.map((y) => (
                  <Line key={`scan-${y}`} x1="5" y1={figureTop + y} x2="115" y2={figureTop + y} stroke={colors.card} strokeWidth="1" opacity={0.27} />
                ))}
                {options.map((option) => {
                  const point = regionPoint(archetype, option.region);
                  return (
                    <Circle
                      key={`node-${option.key}`}
                      cx={point.x}
                      cy={figureTop + point.y}
                      r={option.selected ? 4.5 : 3}
                      fill={option.selected ? colors.primary : colors.card}
                      stroke={option.selected ? colors.primaryForeground : colors.primary}
                      strokeWidth="1.4"
                    />
                  );
                })}
              </Svg>
            </View>

            <View style={[styles.optionList, { marginLeft: 6 }]}>
              {options.map((option) => (
                <LocalizedTouchableOpacity
                  key={option.key}
                  testID={`aimed-target-option-${option.key}`}
                  accessibilityRole="radio"
                  accessibilityLabel={`${option.label}. ${option.hitPenalty ? `${option.hitPenalty}% hit penalty` : 'No hit penalty'}${option.critBonus ? `, ${option.critBonus}% critical bonus` : ''}${option.equipmentLabel ? `, ${option.equipmentLabel} occupied` : ''}`}
                  accessibilityState={{ selected: option.selected, disabled: Boolean(option.disabled) }}
                  disabled={option.disabled}
                  activeOpacity={0.78}
                  onPress={() => onSelect(option.key)}
                  style={[
                    styles.option,
                    {
                      height: ROW_HEIGHT,
                      borderColor: option.selected ? colors.primary : colors.border,
                      backgroundColor: option.selected ? colors.secondary : colors.background,
                      opacity: option.disabled ? 0.48 : 1,
                    },
                  ]}
                >
                  <View style={styles.optionText}>
                    <LocalizedText numberOfLines={1} style={[styles.optionLabel, { color: option.selected ? colors.primary : colors.text }]}>
                      {option.label}
                    </LocalizedText>
                    <View style={styles.statsLine}>
                      <LocalizedText style={[styles.stat, { color: colors.mutedForeground }]}>
                        {option.hitPenalty ? `−${option.hitPenalty}% HIT` : 'NO PENALTY'}
                      </LocalizedText>
                      {option.critBonus ? (
                        <LocalizedText style={[styles.stat, { color: colors.success }]}>+{option.critBonus}% CRIT</LocalizedText>
                      ) : null}
                    </View>
                    {option.equipmentLabel ? (
                      <LocalizedText numberOfLines={1} style={[styles.equipment, { color: colors.mutedForeground }]}>
                        {option.equipmentLabel}
                      </LocalizedText>
                    ) : null}
                  </View>
                  <View style={[styles.radio, { borderColor: option.selected ? colors.primary : colors.mutedForeground }]}>
                    {option.selected ? <View style={[styles.radioFill, { backgroundColor: colors.primary }]} /> : null}
                  </View>
                </LocalizedTouchableOpacity>
              ))}
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    overflow: 'hidden',
    borderWidth: 1,
    borderRadius: 8,
  },
  header: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 5,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  eyebrow: { fontSize: 9, fontWeight: '800', letterSpacing: 1.35 },
  title: { fontSize: 17, fontWeight: '800', letterSpacing: 0.1 },
  stage: {
    flexDirection: 'row',
    alignItems: 'stretch',
    position: 'relative',
    paddingRight: 7,
  },
  figureFrame: {
    justifyContent: 'center',
    position: 'relative',
    zIndex: 1,
  },
  figureArt: { position: 'absolute' },
  optionList: {
    flex: 1,
    gap: 0,
    zIndex: 2,
  },
  option: {
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 6,
  },
  optionText: { flex: 1, minWidth: 0, justifyContent: 'center' },
  optionLabel: { fontSize: 12, lineHeight: 16, fontWeight: '800' },
  statsLine: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, alignItems: 'center' },
  stat: { fontSize: 9, lineHeight: 13, fontWeight: '700', letterSpacing: 0.25 },
  equipment: { fontSize: 9, lineHeight: 12, fontWeight: '600' },
  radio: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioFill: { width: 7, height: 7, borderRadius: 4 },
});
