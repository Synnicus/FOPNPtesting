import React from 'react';
import { Platform, ScrollView, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import { useColors } from '@/hooks/useColors';
import CombatantPortrait from './CombatantPortrait';
import { calculateCombatHudSizing } from './combatHudSizing';
import { tr } from './i18n';

export interface CombatHudModeCost {
  key: 'S' | 'A' | 'B' | 'D';
  name: 'Single' | 'Targeted' | 'Burst' | 'Double';
  ap: number;
}

export interface CombatHudWeaponSlot {
  id: string;
  hand: string;
  name: string;
  isMounted?: boolean;
  areaProfileId?: string;
  modes: CombatHudModeCost[];
  currentAmmo?: number;
  magazineSize?: number;
  reloadApCost?: number;
  canReload?: boolean;
}

export interface CombatHudVehicleStats {
  currentSpeedKph: number;
  topSpeedKph: number | null;
  accelerationKphPerRound: number | null;
  brakingKphPerRound: number | null;
  turningRadiusMeters: number | null;
}

interface CombatHudDockProps {
  attacker: Character | null;
  hasSelectedCharacter: boolean;
  calculatorAttackerId: string | null;
  active: boolean;
  currentAP: number;
  maxAP: number;
  weaponSlots: CombatHudWeaponSlot[];
  selectedWeaponId: string | null;
  selectedFireMode: CombatHudModeCost['key'];
  logEntries: string[];
  onOpenCombatLog: () => void;
  showLogButton?: boolean;
  compact: boolean;
  landscape: boolean;
  desktop?: boolean;
  portraitCompact?: boolean;
  horizontalLayout: boolean;
  horizontalLayoutWidth: number;
  bottomInset: number;
  onSelectWeapon: (id: string) => void;
  onToggleWeapon: () => void;
  onReloadSelectedWeapon: (weaponId?: string) => void;
  onSelectFireMode: (mode: CombatHudModeCost['key']) => void;
  onOpenTargetedAttack: () => void;
  onCloseTargetedAttack: () => void;
  targeting: boolean;
  canAttack: boolean;
  onTarget: () => void;
  movementMode: boolean;
  canMove: boolean;
  movementPreviewAP: number | null;
  movementPreviewInvalid: boolean;
  movementStyle: 'grid-snap' | 'free';
  canChangeMovementStyle: boolean;
  onMovementStyleChange: (style: 'grid-snap' | 'free') => void;
  onToggleMove: () => void;
  onAttack: () => void;
  onOpenBlastPlacement: (profileId?: string) => void;
  onOpenActions: () => void;
  onEndTurn: () => void;
  endTurnLabel?: string;
  canEndTurn: boolean;
  canOpenTokenControls: boolean;
  onOpenTokenControls: () => void;
  crewPanelOpen: boolean;
  vehicleStatusPanelOpen: boolean;
  characterStatusPanelOpen: boolean;
  drivingPanelOpen: boolean;
  driveControlAvailable: boolean;
  vehicleCapsized: boolean;
  vehicleStats?: CombatHudVehicleStats;
  showHelpCrew: boolean;
  onHelpCrew: () => void;
  canEndSwimming: boolean;
  onEndSwimming: () => void;
  onOpenCrew: () => void;
  onOpenVehicleStatus: () => void;
  onOpenCharacterStatus: () => void;
  onOpenDriving: () => void;
  onDetonateDevice: () => void;
  onToggleDeviceArmed: () => void;
}

export function CombatHudLogButton({
  logEntries,
  onPress,
  compact,
  landscape,
  iconOnly = false,
  compactLabel = false,
  buttonWidth,
  miniature = false,
  desktop = false,
}: {
  logEntries: string[];
  onPress: () => void;
  compact: boolean;
  landscape: boolean;
  iconOnly?: boolean;
  compactLabel?: boolean;
  buttonWidth?: number;
  miniature?: boolean;
  desktop?: boolean;
}) {
  const colors = useColors();
  const { width: viewportWidth } = useWindowDimensions();
  const logReadoutRef = React.useRef<ScrollView>(null);
  const logReadoutAtEndRef = React.useRef(true);
  const logWidth = landscape
    ? Math.min(110, Math.max(78, Math.round(viewportWidth * 0.115)))
    : Math.min(190, Math.max(70, Math.round(viewportWidth * 0.18)));
  const resolvedWidth = buttonWidth ?? logWidth;
  return (
    <TouchableOpacity
      testID="combat-hud-log"
      accessibilityRole="button"
      accessibilityLabel={tr('Open full combat log')}
      onPress={onPress}
      activeOpacity={0.8}
      style={{
        width: iconOnly ? 40 : resolvedWidth,
        minWidth: iconOnly ? 40 : resolvedWidth,
        height: iconOnly ? 40 : undefined,
        minHeight: compactLabel ? 21 : undefined,
        alignSelf: miniature ? 'stretch' : undefined,
        flexDirection: compactLabel ? 'row' : 'column',
        paddingHorizontal: miniature ? 6 : compactLabel ? 4 : 6,
        paddingVertical: miniature ? 6 : compactLabel ? 0 : 5,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: miniature ? 7 : 5,
        backgroundColor: colors.background,
        justifyContent: miniature ? 'flex-start' : 'center',
        alignItems: miniature ? 'stretch' : iconOnly || compactLabel ? 'center' : undefined,
        gap: compactLabel ? 4 : undefined,
        overflow: miniature ? 'hidden' : undefined,
      }}
    >
      {iconOnly ? (
        <Feather name="book-open" size={17} color={colors.primary} />
      ) : compactLabel ? (
        <>
           <Feather name="book-open" size={desktop ? 14 : compact ? 10 : 12} color={colors.primary} />
           <Text style={{ color: colors.primary, fontSize: desktop ? 10 : compact ? 6 : 7, fontWeight: '900', letterSpacing: 0.3 }}>
            {tr('LOG')}
          </Text>
        </>
      ) : miniature ? (
        <ScrollView
          ref={logReadoutRef}
          testID="combat-hud-log-readout"
          nestedScrollEnabled
          showsVerticalScrollIndicator
          scrollEventThrottle={50}
          onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
            logReadoutAtEndRef.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 12;
          }}
          onContentSizeChange={() => {
            if (logReadoutAtEndRef.current) logReadoutRef.current?.scrollToEnd({ animated: false });
          }}
          style={{ flex: 1, minHeight: 0, width: '100%' }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 3, paddingVertical: 2 }}
        >
          {logEntries.length ? logEntries.map((entry, index) => (
            <Text
              key={`${index}-${entry}`}
              style={{
                width: '100%',
                flexShrink: 1,
                color: index === logEntries.length - 1 ? colors.foreground : colors.mutedForeground,
                 fontSize: desktop ? 9 : compact ? 7 : 8,
                 lineHeight: desktop ? 12 : compact ? 9 : 10,
              }}
            >
              {entry}
            </Text>
          )) : (
            <Text style={{ color: colors.mutedForeground, fontSize: desktop ? 9 : compact ? 7 : 8 }}>
              {tr('No combat log entries yet.')}
            </Text>
          )}
        </ScrollView>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3 }}>
            <Text style={{ color: colors.primary, fontSize: desktop ? 10 : compact ? 7 : 9, fontWeight: '900', letterSpacing: 1 }}>
              {tr('COMBAT LOG')}
            </Text>
            <Feather name="maximize-2" size={compact ? 9 : 11} color={colors.primary} />
          </View>
          <View style={{ marginTop: 3, gap: 2 }}>
            {logEntries.slice(-2).reverse().map((entry, index) => (
              <Text
                key={`${index}-${entry}`}
                style={{
                  width: '100%',
                  flexShrink: 1,
                  color: index === 0 ? colors.foreground : colors.mutedForeground,
                  fontSize: desktop ? 10 : compact ? 8 : 10,
                  lineHeight: desktop ? 13 : compact ? 10 : 13,
                  opacity: index === 0 ? 1 : 0.72,
                }}
              >
                {entry}
              </Text>
            ))}
          </View>
        </>
      )}
    </TouchableOpacity>
  );
}

export default function CombatHudDock({
  attacker, hasSelectedCharacter, calculatorAttackerId, active, currentAP, maxAP, weaponSlots, selectedWeaponId,
  selectedFireMode, logEntries, onOpenCombatLog, showLogButton = true, compact, landscape, desktop = false,
  portraitCompact = false,
  horizontalLayout, horizontalLayoutWidth, bottomInset, onSelectWeapon, onToggleWeapon,
  onReloadSelectedWeapon, onSelectFireMode, onOpenTargetedAttack, onCloseTargetedAttack,
  targeting, canAttack, onTarget, movementMode, canMove, movementPreviewAP, movementPreviewInvalid,
  movementStyle, canChangeMovementStyle, onMovementStyleChange,
  onToggleMove, onAttack, onOpenBlastPlacement, onOpenActions, onEndTurn, endTurnLabel = 'END TURN', canEndTurn,
  canOpenTokenControls, onOpenTokenControls, crewPanelOpen, vehicleStatusPanelOpen,
  characterStatusPanelOpen, drivingPanelOpen, onOpenCrew, onOpenVehicleStatus,
  onOpenCharacterStatus, onOpenDriving, driveControlAvailable, vehicleCapsized, vehicleStats, showHelpCrew,
  onHelpCrew, canEndSwimming, onEndSwimming,
  onDetonateDevice, onToggleDeviceArmed,
}: CombatHudDockProps) {
  const colors = useColors();
  const { width: viewportWidth } = useWindowDimensions();
  const isCalculatorAttacker = attacker?.id === calculatorAttackerId;
  const isVehicle = !!attacker?.vehicle;
  const isCombatDevice = !!attacker?.combatDevice;
  const deviceStatus = attacker?.combatDevice?.status;
  const hasDriveControl = isVehicle || driveControlAvailable;
  const isVehicleCapsized = vehicleCapsized || !!attacker?.vehicle?.capsized;
  const isWreckageEscaping = !!attacker?.wreckageEscape;
  const selectedHudWeapon = weaponSlots.find(slot => slot.id === selectedWeaponId);
  const canOpenBlastPlacement = !!selectedHudWeapon?.areaProfileId
    || !!selectedHudWeapon?.modes.some(mode => mode.key === 'B');
  const vehicleStatRows = [
    { id: 'current-speed', label: tr('CURRENT SPEED'), value: `${vehicleStats?.currentSpeedKph ?? 0} KPH` },
    { id: 'top-speed', label: tr('TOP SPEED'), value: vehicleStats?.topSpeedKph == null ? '—' : `${vehicleStats.topSpeedKph} KPH` },
    { id: 'acceleration', label: tr('ACCELERATION'), value: vehicleStats?.accelerationKphPerRound == null ? '—' : `${vehicleStats.accelerationKphPerRound} KPH/ROUND` },
    { id: 'braking', label: tr('BRAKING'), value: vehicleStats?.brakingKphPerRound == null ? '—' : `${vehicleStats.brakingKphPerRound} KPH/ROUND` },
    { id: 'turn-radius', label: tr('TURN RADIUS'), value: vehicleStats?.turningRadiusMeters == null ? '—' : `${vehicleStats.turningRadiusMeters} M` },
  ];
  const vehicleButtonWidth = horizontalLayout
    ? desktop ? 108 : Math.min(88, Math.max(64, Math.round(horizontalLayoutWidth * 0.1)))
    : Math.min(72, Math.max(58, Math.round(viewportWidth * 0.18)));
  const portraitWidth = horizontalLayout
    ? portraitCompact
      ? Math.min(58, Math.max(42, Math.round(horizontalLayoutWidth * 0.13)))
      : Math.min(124, Math.max(62, Math.round(horizontalLayoutWidth * 0.16)))
    : landscape
      ? Math.min(76, Math.max(58, Math.round(viewportWidth * 0.08)))
      : compact
        ? Math.min(76, Math.max(62, Math.round(viewportWidth * 0.16)))
        : Math.min(96, Math.max(72, Math.round(viewportWidth * 0.12)));
  const portraitHeight = portraitCompact ? 42 : desktop ? 62 : landscape ? 46 : compact ? 50 : 64;
  const [portraitSlotHeight, setPortraitSlotHeight] = React.useState(portraitHeight);
  const [measuredCenterControlsWidth, setMeasuredCenterControlsWidth] = React.useState(0);
  const portraitDisplayHeight = Math.max(
    portraitHeight,
    Math.min(portraitSlotHeight, Math.round(portraitWidth * 1.25)),
  );
  const portraitFrameWidth = Math.min(portraitWidth - 6, Math.round(portraitDisplayHeight * 0.86));
  const actionWidth = portraitCompact
    ? Math.min(112, Math.max(92, Math.round(viewportWidth * 0.27)))
    : desktop
    ? Math.min(168, Math.max(144, Math.round(Math.min(viewportWidth, horizontalLayout ? horizontalLayoutWidth : viewportWidth) * 0.24)))
    : landscape
    ? Math.min(136, Math.max(72, Math.round(Math.min(viewportWidth, horizontalLayout ? horizontalLayoutWidth : viewportWidth) * 0.21)))
    : Math.min(166, Math.max(128, Math.round(viewportWidth * 0.32)));
  const horizontalCharacterPanelWidth = portraitCompact
    ? hasSelectedCharacter
      ? Math.min(118, Math.max(92, Math.round(horizontalLayoutWidth * 0.29)))
      : 80
    : horizontalLayout
    ? desktop
      ? Math.min(360, Math.max(192, Math.round(horizontalLayoutWidth * 0.34)))
      : Math.min(320, Math.max(144, Math.round(horizontalLayoutWidth * 0.34)))
    : portraitWidth;
  const horizontalLogSize = horizontalLayout
    ? portraitCompact
      ? Math.max(36, horizontalCharacterPanelWidth - portraitWidth - 4)
      : Math.max(80, horizontalCharacterPanelWidth - portraitWidth - 6)
    : undefined;
  const horizontalDockGap = portraitCompact ? 4 : desktop ? 10 : landscape ? 6 : compact ? 7 : 10;
  const horizontalDockPadding = portraitCompact ? 5 : desktop ? 12 : landscape ? 6 : compact ? 7 : 12;
  const horizontalCenterWidth = horizontalLayout
    ? Math.max(0, horizontalLayoutWidth - horizontalCharacterPanelWidth - actionWidth - horizontalDockGap * 2 - horizontalDockPadding * 2)
    : Math.max(0, viewportWidth - horizontalCharacterPanelWidth - actionWidth - horizontalDockGap * 2 - horizontalDockPadding * 2);
  const centerControlsWidth = measuredCenterControlsWidth > 0
    ? measuredCenterControlsWidth
    : horizontalCenterWidth;
  const ap = Math.max(0, currentAP);
  const shownAP = movementPreviewAP === null ? ap : Math.max(0, movementPreviewAP);
  const apDotCount = Math.max(0, Math.min(20, Math.floor(shownAP)));
  const apDotGap = desktop ? 3 : compact ? 1 : 2;
  const apReadoutWidth = desktop ? 64 : compact ? 36 : 44;
  const apDotsAvailableWidth = Math.max(0, centerControlsWidth - apReadoutWidth - 12);
  const apDotSize = apDotCount > 0
    ? Math.max(2, Math.min(desktop ? 8 : compact ? 5 : 6, (
      apDotsAvailableWidth - Math.max(0, apDotCount - 1) * apDotGap
    ) / apDotCount))
    : desktop ? 6 : compact ? 4 : 5;
  const selectedWeaponSlot = weaponSlots.find(slot => slot.id === selectedWeaponId);
  const controlSizing = calculateCombatHudSizing({
    availableWidth: centerControlsWidth,
    weaponCount: weaponSlots.length,
    modeCount: selectedWeaponSlot?.modes.length ?? 0,
    hasReload: (selectedWeaponSlot?.magazineSize ?? 0) > 0,
    compact,
    horizontalLayout,
  });
  const orderedWeaponSlots = selectedWeaponSlot
    ? [selectedWeaponSlot, ...weaponSlots.filter(slot => slot !== selectedWeaponSlot)]
    : weaponSlots;
  const canSwitchHeldWeapon = hasSelectedCharacter && !attacker?.vehicle && !isWreckageEscaping
    && weaponSlots.some(slot => slot.id !== selectedWeaponId && !slot.isMounted);
  const movementStyleControl = (
    <View
      testID="combat-hud-movement-style"
      accessibilityLabel={tr('Movement mode')}
      style={{ flexDirection: 'row', gap: portraitCompact ? 3 : 4, alignSelf: portraitCompact ? 'stretch' : undefined }}
    >
      {([
        { value: 'grid-snap' as const, label: 'GRID SNAP', compactLabel: 'GRID' },
        { value: 'free' as const, label: 'FREE MOVEMENT', compactLabel: 'FREE' },
      ]).map(option => {
        const selected = movementStyle === option.value;
        return (
          <TouchableOpacity
            key={option.value}
            testID={`combat-hud-movement-style-${option.value}`}
            accessibilityRole="button"
            accessibilityLabel={tr(option.label)}
            accessibilityState={{ selected, disabled: !canChangeMovementStyle }}
            disabled={!canChangeMovementStyle}
            onPress={() => onMovementStyleChange(option.value)}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: portraitCompact ? 22 : desktop ? 30 : 25,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: selected ? colors.primary : colors.border,
              borderRadius: portraitCompact ? 11 : 4,
              backgroundColor: selected ? colors.primary : colors.background,
              opacity: canChangeMovementStyle ? 1 : 0.72,
            }}
          >
            <Text numberOfLines={1} style={{
              color: selected ? colors.primaryForeground : colors.mutedForeground,
              fontSize: portraitCompact ? 7 : desktop ? 9 : compact ? 6 : 7,
              fontWeight: '900',
              letterSpacing: 0.35,
            }}>{tr(portraitCompact ? option.compactLabel : option.label)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
  const swimmingStatus = attacker?.isSwimming ? (
    <View testID="combat-hud-swimming-status" style={{ gap: 3 }}>
      <Text style={{ color: colors.primary, fontSize: desktop ? 10 : 8, fontWeight: '900' }}>{tr('SWIMMING · MOVEMENT COST ×3 AP')}</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: desktop ? 9 : 8 }}>{tr('Keep one hand free; apply the Swimming flotation limit.')}</Text>
      {canEndSwimming ? (
        <TouchableOpacity
          testID="combat-hud-end-swimming"
          accessibilityRole="button"
          onPress={onEndSwimming}
          style={{ minHeight: desktop ? 34 : 25, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 5, backgroundColor: colors.background }}
        >
          <Text style={{ color: colors.primary, fontSize: desktop ? 10 : 8, fontWeight: '900' }}>{tr('GM: MARK SAFE ASHORE')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : null;
  const helpCrewButton = showHelpCrew ? (
    <TouchableOpacity
      testID="combat-hud-help-crew"
      accessibilityRole="button"
      accessibilityLabel={tr('Help a trapped ally; spend this turn')}
      onPress={onHelpCrew}
      style={{ minHeight: desktop ? 38 : 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderColor: colors.primary, borderRadius: 5, backgroundColor: colors.background }}
    >
      <Feather name="user-plus" size={desktop ? 15 : 12} color={colors.primary} />
      <Text style={{ color: colors.primary, fontSize: desktop ? 10 : 8, fontWeight: '900' }}>{tr('HELP CREW · SPEND TURN')}</Text>
    </TouchableOpacity>
  ) : null;

  return (
    <View
      testID="combat-hud-dock"
      style={{
        flexDirection: 'row',
        alignItems: 'stretch',
        width: hasSelectedCharacter ? '100%' : undefined,
        gap: horizontalDockGap,
        paddingHorizontal: portraitCompact ? 5 : desktop ? 12 : landscape ? 6 : compact ? 7 : 12,
        paddingTop: portraitCompact ? 4 : desktop ? 9 : landscape ? 5 : 7,
        paddingBottom: portraitCompact ? Math.max(bottomInset, 5) : desktop ? Math.max(bottomInset, 8) : landscape ? Math.max(bottomInset, 4) : Math.max(bottomInset, Platform.OS === 'web' ? 12 : 7),
        borderWidth: landscape || desktop ? 1 : 0,
        borderColor: landscape || desktop ? colors.border : undefined,
        borderRadius: landscape || desktop ? 8 : 0,
        borderTopWidth: 2,
        borderTopColor: colors.primary,
        backgroundColor: colors.card,
      }}
    >
      {showLogButton && !hasSelectedCharacter ? (
        <CombatHudLogButton
          logEntries={logEntries}
          onPress={onOpenCombatLog}
          compact={compact}
          landscape={landscape}
          desktop={desktop}
          miniature={horizontalLayout}
          buttonWidth={horizontalLayout ? Math.min(130, Math.max(80, horizontalLogSize ?? 100)) : undefined}
        />
      ) : null}

      {hasSelectedCharacter ? (
        <>
      <View
        testID="combat-hud-selected-character-panel"
        style={{
          width: horizontalLayout ? horizontalCharacterPanelWidth : portraitWidth,
          flexDirection: horizontalLayout ? 'row' : 'column',
          alignItems: horizontalLayout ? 'stretch' : 'center',
          justifyContent: horizontalLayout ? 'flex-start' : 'space-between',
          alignSelf: 'stretch',
          flexShrink: 0,
                 gap: horizontalLayout ? desktop ? 9 : 6 : 0,
        }}
      >
        {horizontalLayout && showLogButton ? (
          <CombatHudLogButton
            logEntries={logEntries}
            onPress={onOpenCombatLog}
            compact={compact}
            landscape={landscape}
            desktop={desktop}
            miniature
            buttonWidth={horizontalLogSize}
          />
        ) : null}
        <View
          style={{
            width: portraitWidth,
            alignItems: 'center',
            justifyContent: 'space-between',
            alignSelf: 'stretch',
            flexShrink: 0,
          }}
        >
        <View style={{ width: portraitWidth, flex: 1, minHeight: portraitHeight + 12, alignItems: 'center', gap: 3 }}>
          {horizontalLayout ? (
            <Text
              testID="combat-hud-selected-character-name"
              numberOfLines={1}
              style={{
                width: portraitWidth,
                color: colors.foreground,
                fontSize: desktop ? 12 : landscape ? 8 : compact ? 7 : 9,
                fontWeight: '700',
                textAlign: 'center',
                paddingTop: 2,
                paddingBottom: 3,
              }}
            >
              {attacker?.name ?? tr('No attacker')}
            </Text>
          ) : null}
          <TouchableOpacity
            testID="combat-hud-token-settings"
            accessibilityRole="button"
            accessibilityLabel={tr('Open board settings for {0}', attacker?.name ?? tr('No attacker'))}
            accessibilityState={{ disabled: !canOpenTokenControls }}
            disabled={!canOpenTokenControls}
            onPress={onOpenTokenControls}
            onLayout={event => {
              const nextHeight = event.nativeEvent.layout.height;
              setPortraitSlotHeight(current => Math.abs(current - nextHeight) < 1 ? current : nextHeight);
            }}
            style={{
              width: portraitWidth,
              flex: 1,
              minHeight: portraitHeight,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: canOpenTokenControls ? 1 : 0.5,
            }}
          >
            <CombatantPortrait
              character={attacker ?? undefined}
              size={portraitDisplayHeight}
              frameWidth={portraitFrameWidth}
              active={active}
              variant="portrait"
              showFallbackCharacterArtwork
              animated={!!attacker && !attacker.vehicle}
            />
          </TouchableOpacity>
          {!horizontalLayout ? (
            <Text
              testID="combat-hud-selected-character-name"
              numberOfLines={1}
              style={{
                maxWidth: portraitWidth,
                color: colors.foreground,
                fontSize: landscape ? 8 : compact ? 7 : 9,
                fontWeight: '700',
                textAlign: 'center',
                paddingVertical: 4,
                marginBottom: 3,
              }}
            >
              {attacker?.name ?? tr('No attacker')}
            </Text>
          ) : null}
        </View>
        <View testID="combat-hud-character-utility-buttons" style={{ width: portraitWidth, gap: 3, justifyContent: 'flex-end' }}>
          {attacker && !attacker.vehicle && !attacker.combatDevice ? (
            <TouchableOpacity
              testID="combat-hud-character-status"
              accessibilityRole="button"
              accessibilityLabel={tr('Open character status for {0}', attacker.name)}
              accessibilityState={{ selected: characterStatusPanelOpen }}
              onPress={onOpenCharacterStatus}
              style={{
                width: portraitWidth,
                minHeight: desktop ? 30 : 21,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                paddingHorizontal: 4,
                borderWidth: 1,
                borderColor: characterStatusPanelOpen ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: characterStatusPanelOpen ? colors.primary : colors.background,
              }}
            >
              <Feather name="activity" size={desktop ? 14 : compact ? 10 : 12} color={characterStatusPanelOpen ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: characterStatusPanelOpen ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 7, fontWeight: '900', letterSpacing: 0.3 }}>
                {tr('STATUS')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {attacker?.vehicle ? (
            <TouchableOpacity
              testID="combat-hud-vehicle-status"
              accessibilityRole="button"
              accessibilityLabel={tr('Open vehicle status')}
              accessibilityState={{ selected: vehicleStatusPanelOpen }}
              onPress={onOpenVehicleStatus}
              style={{
                width: portraitWidth,
                minHeight: desktop ? 30 : 21,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                paddingHorizontal: 4,
                borderWidth: 1,
                borderColor: vehicleStatusPanelOpen ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: vehicleStatusPanelOpen ? colors.primary : colors.background,
              }}
            >
              <Feather name="activity" size={desktop ? 14 : compact ? 10 : 12} color={vehicleStatusPanelOpen ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: vehicleStatusPanelOpen ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 7, fontWeight: '900', letterSpacing: 0.3 }}>
                {tr('STATUS')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {showLogButton && hasSelectedCharacter && !horizontalLayout ? (
            <CombatHudLogButton
              logEntries={logEntries}
              onPress={onOpenCombatLog}
              compact={compact}
              landscape={landscape}
              desktop={desktop}
              compactLabel
              buttonWidth={portraitWidth}
            />
          ) : null}
        </View>
        </View>
      </View>

      {isVehicle ? (
        <View
          testID="combat-hud-vehicle-controls"
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignSelf: 'stretch', gap: 6 }}
        >
          <View
            testID="combat-hud-vehicle-buttons"
            style={{ width: vehicleButtonWidth, flexShrink: 0, justifyContent: 'center', gap: 4 }}
          >
            <TouchableOpacity
              testID="combat-hud-vehicle-crew"
              accessibilityRole="button"
              accessibilityLabel={tr('Open vehicle crew seats')}
              accessibilityState={{ selected: crewPanelOpen }}
              onPress={onOpenCrew}
              style={{
                 minHeight: desktop ? 38 : 28,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                borderWidth: 1,
                borderColor: crewPanelOpen ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: crewPanelOpen ? colors.primary : colors.background,
              }}
            >
              <Feather name="users" size={desktop ? 14 : compact ? 10 : 12} color={crewPanelOpen ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: crewPanelOpen ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
                {tr('CREW')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="combat-hud-drive"
              accessibilityRole="button"
              accessibilityLabel={tr(isVehicleCapsized ? 'Vehicle is capsized' : 'Open vehicle driving controls')}
              accessibilityState={{ selected: drivingPanelOpen, disabled: isWreckageEscaping || isVehicleCapsized }}
              disabled={isWreckageEscaping || isVehicleCapsized}
              onPress={onOpenDriving}
              style={{
                 minHeight: desktop ? 38 : 28,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                borderWidth: 1,
                borderColor: drivingPanelOpen ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: drivingPanelOpen ? colors.primary : colors.background,
                opacity: isWreckageEscaping || isVehicleCapsized ? 0.5 : 1,
              }}
            >
              <Feather name="navigation" size={desktop ? 14 : compact ? 10 : 12} color={drivingPanelOpen ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: drivingPanelOpen ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
                {tr(isVehicleCapsized ? 'CAPSIZED' : 'DRIVE')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="combat-hud-end-turn"
              accessibilityRole="button"
              accessibilityLabel={tr(endTurnLabel === 'END VEHICLE TURN' ? 'End vehicle turn' : 'End turn')}
              accessibilityState={{ disabled: !canEndTurn }}
              disabled={!canEndTurn}
              onPress={onEndTurn}
              style={{
                 minHeight: desktop ? 38 : 28,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 5,
                backgroundColor: colors.background,
                opacity: canEndTurn ? 1 : 0.5,
              }}
            >
              <Feather name="skip-forward" size={desktop ? 14 : compact ? 10 : 12} color={colors.primary} />
              <Text numberOfLines={1} style={{ color: colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900', letterSpacing: 0.2 }}>
                {tr(endTurnLabel)}
              </Text>
            </TouchableOpacity>
          </View>
          <View
            testID="combat-hud-vehicle-stats"
            style={{
              flex: 1,
              minWidth: 0,
              justifyContent: 'center',
              paddingHorizontal: desktop ? 10 : compact ? 6 : 9,
              paddingVertical: 4,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 6,
              backgroundColor: colors.background,
            }}
          >
            {vehicleStatRows.map((row, index) => (
              <View
                key={row.id}
                testID={`combat-hud-vehicle-stat-${row.id}`}
                style={{
                  minHeight: desktop ? 18 : 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 5,
                  borderBottomWidth: index === vehicleStatRows.length - 1 ? 0 : 1,
                  borderBottomColor: colors.border,
                }}
              >
                <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.mutedForeground, fontSize: desktop ? 9 : compact ? 5 : 7, fontWeight: '800', letterSpacing: 0.3 }}>
                  {row.label}
                </Text>
                <Text numberOfLines={1} style={{ color: colors.primary, fontSize: desktop ? 11 : compact ? 7 : 9, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {isCombatDevice ? (
        <View
          testID="combat-hud-device-controls"
          style={{ flex: 1, minWidth: 0, alignSelf: 'stretch', justifyContent: 'center', gap: 5 }}
        >
          <TouchableOpacity
            testID="combat-hud-device-detonate"
            accessibilityRole="button"
            accessibilityLabel={tr(deviceStatus === 'armed' ? 'Detonate mine or trap' : 'Mine or trap cannot be detonated')}
            accessibilityState={{ disabled: deviceStatus !== 'armed' }}
            disabled={deviceStatus !== 'armed'}
            onPress={onDetonateDevice}
            style={{
              minHeight: desktop ? 42 : 34,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              borderWidth: 1,
              borderColor: deviceStatus === 'armed' ? colors.destructive : colors.border,
              borderRadius: 5,
              backgroundColor: colors.background,
              opacity: deviceStatus === 'armed' ? 1 : 0.45,
            }}
          >
            <Feather name="zap" size={desktop ? 16 : compact ? 12 : 14} color={deviceStatus === 'armed' ? colors.destructive : colors.mutedForeground} />
            <Text numberOfLines={1} style={{ color: deviceStatus === 'armed' ? colors.destructive : colors.mutedForeground, fontSize: desktop ? 11 : compact ? 7 : 9, fontWeight: '900' }}>
              {tr(deviceStatus === 'triggered' ? 'TRIGGERED' : 'DETONATE')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="combat-hud-device-toggle-armed"
            accessibilityRole="button"
            accessibilityLabel={tr(deviceStatus === 'armed' ? 'Disarm mine or trap' : 'Arm mine or trap')}
            accessibilityState={{ disabled: deviceStatus === 'triggered' }}
            disabled={deviceStatus === 'triggered'}
            onPress={onToggleDeviceArmed}
            style={{
              minHeight: desktop ? 42 : 34,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              borderWidth: 1,
              borderColor: deviceStatus === 'triggered' ? colors.border : colors.primary,
              borderRadius: 5,
              backgroundColor: deviceStatus === 'armed' ? colors.secondary : colors.background,
              opacity: deviceStatus === 'triggered' ? 0.45 : 1,
            }}
          >
            <Feather name={deviceStatus === 'armed' ? 'unlock' : 'lock'} size={desktop ? 15 : compact ? 11 : 13} color={deviceStatus === 'triggered' ? colors.mutedForeground : colors.primary} />
            <Text numberOfLines={1} style={{ color: deviceStatus === 'triggered' ? colors.mutedForeground : colors.primary, fontSize: desktop ? 11 : compact ? 7 : 9, fontWeight: '900' }}>
              {tr(deviceStatus === 'triggered' ? 'SPENT' : deviceStatus === 'armed' ? 'DISARM' : 'ARM')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!isVehicle && !isCombatDevice ? (
      <View
        testID="combat-hud-center-controls"
        onLayout={event => {
          const width = event.nativeEvent.layout.width;
          setMeasuredCenterControlsWidth(current => Math.abs(current - width) < 1 ? current : width);
        }}
        style={{
          flex: 1,
          flexBasis: horizontalLayout ? 0 : undefined,
          minWidth: 0,
          overflow: horizontalLayout ? 'hidden' : undefined,
          justifyContent: horizontalLayout ? 'flex-start' : 'center',
          alignItems: 'stretch',
          gap: portraitCompact ? 4 : 6,
        }}
      >
        <View
          testID="combat-hud-ap-status"
          style={{
            minHeight: desktop ? 22 : compact ? 14 : 18,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <View
            testID="combat-hud-ap-dots"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: apDotGap }}
          >
            {Array.from({ length: apDotCount }, (_, index) => (
              <View
                key={`combat-hud-ap-${index}`}
                style={{
                  width: apDotSize,
                  height: apDotSize,
                  borderRadius: apDotSize / 2,
                  backgroundColor: movementPreviewAP !== null && movementPreviewInvalid
                    ? colors.destructive
                    : colors.targetInRange,
                  borderWidth: 0.5,
                  borderColor: colors.background,
                }}
              />
            ))}
          </View>
          <Text
            testID="combat-hud-ap-readout"
            accessibilityLabel={tr(
              movementPreviewAP === null ? 'AP {0}/{1}' : 'AP AFTER MOVE {0}/{1}',
              Math.floor(shownAP),
              Math.floor(maxAP),
            )}
            style={{
              minWidth: apReadoutWidth,
              color: movementPreviewAP !== null && movementPreviewInvalid ? colors.destructive : colors.primary,
              fontSize: desktop ? 13 : compact ? 9 : 11,
              fontWeight: '900',
              fontVariant: ['tabular-nums'],
              textAlign: 'right',
            }}
          >
            {Math.floor(shownAP)}/{Math.floor(maxAP)}
          </Text>
        </View>
        {!horizontalLayout ? <View style={{ gap: 3 }}>
          {attacker ? (
            <Text
              testID="combat-hud-selected-unit-info"
              numberOfLines={1}
              style={{ color: colors.mutedForeground, fontSize: desktop ? 10 : compact ? 7 : 9 }}
            >
              {tr('HP {0}/{1}', attacker.currentHp, attacker.maxHp)}
              {active ? ` · ${tr('ACTIVE TURN')}` : ''}
            </Text>
          ) : null}
        </View> : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ width: '100%', maxWidth: '100%', flexShrink: 1, overflow: 'hidden' }}
          contentContainerStyle={{
            gap: controlSizing.weaponGap,
            alignItems: 'stretch',
            flexGrow: horizontalLayout ? 1 : undefined,
            justifyContent: horizontalLayout ? 'center' : 'flex-start',
          }}
        >
          {weaponSlots.length ? orderedWeaponSlots.map(slot => {
            const selected = slot.id === selectedWeaponId;
            const canToggleThisHeldWeapon = slot === selectedWeaponSlot
              && canSwitchHeldWeapon
              && !slot.isMounted;
            const canReload = slot.canReload && !isWreckageEscaping;
            const magazineSize = Math.max(0, Math.floor(slot.magazineSize ?? 0));
            const currentAmmo = Math.max(0, Math.floor(slot.currentAmmo ?? 0));
            const ammoSummary = magazineSize > 0 ? `${currentAmmo}/${magazineSize}` : '—';
            const accessibleAmmo = magazineSize > 0
              ? `${currentAmmo} of ${magazineSize} shots in magazine`
              : 'No magazine';
            const accessibleModes = slot.modes.map(mode => `${tr(mode.name)} ${mode.ap} AP`).join(', ');
            const reloadButton = slot === selectedWeaponSlot && (slot.magazineSize ?? 0) > 0 ? (
              <TouchableOpacity
                testID="combat-hud-reload"
                accessibilityRole="button"
                accessibilityLabel={tr('Reload selected weapon')}
                accessibilityHint={tr(
                  'Reload {0}/{1} · {2} AP',
                  slot.currentAmmo ?? 0,
                  slot.magazineSize ?? 0,
                  slot.reloadApCost ?? 0,
                )}
                accessibilityState={{ disabled: !canReload }}
                disabled={!canReload}
                onPress={() => onReloadSelectedWeapon(slot.id)}
                style={{
                  width: horizontalLayout ? '100%' : controlSizing.reloadButtonWidth,
                  minWidth: 0,
                  maxWidth: horizontalLayout ? '100%' : controlSizing.reloadButtonWidth,
                  minHeight: desktop ? 42 : horizontalLayout ? (compact ? 30 : 34) : compact ? 38 : 42,
                  paddingHorizontal: 0,
                  paddingVertical: desktop ? 7 : horizontalLayout ? (compact ? 3 : 4) : 7.5,
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  borderWidth: 1,
                  borderColor: canReload ? colors.primary : colors.border,
                  borderRadius: 4,
                  backgroundColor: canReload ? colors.secondary : colors.background,
                  opacity: canReload ? 1 : 0.45,
                }}
              >
                <Feather
                  name="refresh-cw"
                  size={desktop ? 14 : horizontalLayout ? compact ? 8 : 10 : compact ? 10 : 12}
                  color={canReload ? colors.primary : colors.mutedForeground}
                />
                <Text
                  testID="combat-hud-reload-label"
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{
                    width: '100%',
                    minWidth: 0,
                    flexShrink: 1,
                    color: canReload ? colors.primary : colors.mutedForeground,
                    fontSize: desktop ? 9 : horizontalLayout ? compact ? 5 : 7 : compact ? 6 : 8,
                    fontWeight: '900',
                    fontVariant: ['tabular-nums'],
                    textAlign: 'center',
                  }}
                >
                  {horizontalLayout
                    ? tr('RELOAD')
                    : tr('Reload {0}/{1} · {2} AP', slot.currentAmmo ?? 0, slot.magazineSize ?? 0, slot.reloadApCost ?? 0)}
                </Text>
              </TouchableOpacity>
            ) : null;
            const weaponButtonWidth = slot === selectedWeaponSlot
              ? controlSizing.selectedWeaponButtonWidth
              : controlSizing.weaponButtonWidth;
            const weaponButton = (
              <TouchableOpacity
                testID={`combat-hud-weapon-${slot.id}`}
                accessibilityRole="button"
                accessibilityLabel={selected && canToggleThisHeldWeapon
                  ? tr('Switch to the other held weapon')
                  : tr('Select weapon {0}', `${slot.hand}, ${slot.name}. ${accessibleAmmo}. ${accessibleModes}`)}
                accessibilityState={{ selected, disabled: isWreckageEscaping }}
                disabled={isWreckageEscaping}
                onPress={() => selected && canToggleThisHeldWeapon ? onToggleWeapon() : onSelectWeapon(slot.id)}
                style={{
                  width: weaponButtonWidth,
                  minWidth: 0,
                  maxWidth: weaponButtonWidth,
                  marginTop: 0,
                  marginBottom: 0,
                  paddingHorizontal: horizontalLayout ? 7 : 5,
                  paddingVertical: horizontalLayout ? (compact ? 5 : 6) : 18,
                  justifyContent: 'center',
                  borderWidth: selected ? 1.5 : 1,
                  borderColor: isWreckageEscaping ? colors.border : selected ? colors.primary : colors.border,
                  borderRadius: 4,
                  backgroundColor: isWreckageEscaping ? colors.background : selected ? colors.secondary : colors.background,
                  opacity: isWreckageEscaping ? 0.45 : attacker ? 1 : 0.55,
                  alignSelf: horizontalLayout && slot === selectedWeaponSlot ? 'center' : undefined,
                   minHeight: desktop ? 84 : horizontalLayout ? (compact ? 68 : 72) : undefined,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3, marginBottom: 2 }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: isWreckageEscaping ? colors.mutedForeground : selected ? colors.primary : colors.mutedForeground, fontSize: desktop ? 8 : 7, fontWeight: '800', letterSpacing: 0.5 }}>
                    {slot.hand.toUpperCase()}
                  </Text>
                  {selected && canToggleThisHeldWeapon ? (
                    <Feather name="repeat" size={compact ? 8 : 10} color={colors.primary} />
                  ) : null}
                </View>
                <Text
                  testID="combat-hud-weapon-name"
                  numberOfLines={2}
                  ellipsizeMode="tail"
                  style={{
                    width: '100%',
                    minWidth: 0,
                    flexShrink: 1,
                    color: isWreckageEscaping ? colors.mutedForeground : colors.foreground,
                    fontSize: desktop ? 11 : compact ? 8 : 10,
                    fontWeight: '800',
                  }}
                >
                  {slot.name}
                </Text>
                <Text
                  testID="combat-hud-weapon-ammo-summary"
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{
                    width: '100%',
                    minWidth: 0,
                    flexShrink: 1,
                    color: selected ? colors.primary : colors.mutedForeground,
                    fontSize: desktop ? 9 : 7,
                    fontWeight: '800',
                    fontVariant: ['tabular-nums'],
                    textAlign: 'center',
                  }}
                >
                  {ammoSummary}
                </Text>
              </TouchableOpacity>
            );
            const reloadControls = horizontalLayout && slot === selectedWeaponSlot && reloadButton ? (
              <View
                testID="combat-hud-reload-controls"
                style={{
                  width: controlSizing.reloadButtonWidth,
                  maxWidth: controlSizing.reloadButtonWidth,
                  marginRight: 0,
                  paddingLeft: 0,
                  paddingRight: 0,
                  flexShrink: 0,
                  alignSelf: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {reloadButton}
              </View>
            ) : null;
            if (slot === selectedWeaponSlot && reloadButton && controlSizing.stackSelectedControls) {
              return (
                <View
                  key={`${slot.hand}-${slot.id}`}
                  style={{
                    width: controlSizing.availableWidth,
                    maxWidth: controlSizing.availableWidth,
                    flexShrink: 0,
                    gap: 3,
                    justifyContent: 'center',
                  }}
                >
                  {weaponButton}
                  <View
                    testID="combat-hud-reload-controls"
                    style={{
                      width: controlSizing.reloadButtonWidth,
                      maxWidth: controlSizing.reloadButtonWidth,
                      flexShrink: 0,
                      alignSelf: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {reloadButton}
                  </View>
                </View>
              );
            }
            return (
              <React.Fragment key={`${slot.hand}-${slot.id}`}>
                {weaponButton}
                {horizontalLayout ? reloadControls : slot === selectedWeaponSlot ? reloadButton : null}
              </React.Fragment>
            );
          }) : !attacker?.vehicle ? (
            <View style={{ justifyContent: 'center', paddingHorizontal: 8 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                {isCalculatorAttacker ? tr('No weapons in hand') : tr('Choose a defender with TARGET to set this attacker.')}
              </Text>
            </View>
          ) : null}
        </ScrollView>
        {(() => {
          const selected = weaponSlots.find(slot => slot.id === selectedWeaponId);
          return selected?.modes.length ? (
              <View
                testID="combat-hud-fire-modes"
                style={{
                  width: '100%',
                  maxWidth: '100%',
                  flexShrink: 1,
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: controlSizing.modeGap,
                  alignItems: 'center',
                  justifyContent: horizontalLayout ? 'center' : 'flex-start',
                }}
              >
              {selected.modes.map(mode => {
                const isSelected = mode.key === selectedFireMode;
                return (
                  <TouchableOpacity
                    key={mode.key}
                    testID={`combat-hud-fire-mode-${mode.key.toLowerCase()}`}
                    accessibilityRole="button"
                    accessibilityLabel={tr('Select {0} attack mode, {1} AP', tr(mode.name), mode.ap)}
                    accessibilityState={{ selected: isSelected, disabled: isWreckageEscaping }}
                    disabled={isWreckageEscaping}
                    onPress={() => {
                      onSelectFireMode(mode.key);
                      if (mode.key === 'A') onOpenTargetedAttack();
                      else onCloseTargetedAttack();
                    }}
                    style={{
                      width: controlSizing.modeButtonWidth,
                      minWidth: 0,
                      maxWidth: controlSizing.modeButtonWidth,
                      paddingHorizontal: 1,
                      paddingVertical: desktop ? 6 : 4,
                      borderWidth: 1,
                      borderColor: isWreckageEscaping ? colors.border : isSelected ? colors.primary : colors.border,
                      borderRadius: 4,
                      backgroundColor: isWreckageEscaping ? colors.background : isSelected ? colors.primary : colors.background,
                      alignItems: 'center',
                      opacity: isWreckageEscaping ? 0.45 : attacker ? 1 : 0.55,
                    }}
                  >
                    <Text
                      testID={`combat-hud-fire-mode-label-${mode.key.toLowerCase()}`}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={{
                        width: '100%',
                        minWidth: 0,
                        flexShrink: 1,
                        color: isSelected && !isWreckageEscaping ? colors.primaryForeground : colors.mutedForeground,
                         fontSize: desktop ? 10 : compact ? 6 : 8,
                        fontWeight: '900',
                        letterSpacing: 0.3,
                        textAlign: 'center',
                      }}
                    >
                      {tr(mode.name).toUpperCase()}
                    </Text>
                    <Text
                      testID={`combat-hud-fire-mode-ap-${mode.key.toLowerCase()}`}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={{
                        width: '100%',
                        minWidth: 0,
                        flexShrink: 1,
                        color: isSelected && !isWreckageEscaping ? colors.primaryForeground : colors.mutedForeground,
                         fontSize: desktop ? 9 : compact ? 6 : 7,
                        textAlign: 'center',
                      }}
                    >
                      {mode.ap} AP
                    </Text>
                  </TouchableOpacity>
                );
              })}
              </View>
          ) : null;
        })()}
        {portraitCompact ? (
          <View style={{ gap: 4 }}>
            {swimmingStatus}
            {helpCrewButton}
            {movementStyleControl}
          </View>
        ) : null}
      </View>
      ) : null}

      {!isVehicle && !isCombatDevice ? (
      <>
      {!portraitCompact ? swimmingStatus : null}
      {!portraitCompact ? helpCrewButton : null}
      {!portraitCompact ? movementStyleControl : null}
      <View testID="combat-hud-action-controls" style={{ width: actionWidth, gap: 5 }}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          <TouchableOpacity
            testID="combat-hud-target"
            accessibilityRole="button"
            accessibilityLabel={tr(targeting ? 'Cancel target selection' : 'Select a defender')}
            accessibilityState={{ selected: targeting, disabled: isWreckageEscaping }}
            disabled={isWreckageEscaping}
            onPress={onTarget}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: desktop ? 42 : 34,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              borderWidth: 1,
              borderColor: isWreckageEscaping ? colors.border : targeting ? colors.primary : colors.border,
              borderRadius: 5,
              backgroundColor: isWreckageEscaping ? colors.background : targeting ? colors.primary : colors.background,
              opacity: isWreckageEscaping ? 0.45 : 1,
            }}
          >
            <Feather name="target" size={desktop ? 18 : compact ? 12 : 15} color={isWreckageEscaping ? colors.mutedForeground : targeting ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: isWreckageEscaping ? colors.mutedForeground : targeting ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
              {tr('TARGET')}
            </Text>
          </TouchableOpacity>
          {hasDriveControl ? (
            <TouchableOpacity
              testID="combat-hud-drive"
              accessibilityRole="button"
              accessibilityLabel={tr(isVehicleCapsized ? 'Vehicle is capsized' : 'Open vehicle driving controls')}
              accessibilityState={{ selected: drivingPanelOpen, disabled: isWreckageEscaping || isVehicleCapsized }}
              disabled={isWreckageEscaping || isVehicleCapsized}
              onPress={onOpenDriving}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: desktop ? 42 : 34,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                borderWidth: 1,
                borderColor: isWreckageEscaping ? colors.border : drivingPanelOpen ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: isWreckageEscaping ? colors.background : drivingPanelOpen ? colors.primary : colors.background,
                opacity: isWreckageEscaping ? 0.45 : 1,
              }}
            >
              <Feather name="navigation" size={desktop ? 18 : compact ? 12 : 15} color={isWreckageEscaping ? colors.mutedForeground : drivingPanelOpen ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: isWreckageEscaping ? colors.mutedForeground : drivingPanelOpen ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
                {tr(isVehicleCapsized ? 'CAPSIZED' : 'DRIVE')}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              testID="combat-hud-move"
              accessibilityRole="button"
              accessibilityLabel={tr(movementMode ? 'Cancel movement' : 'Move selected attacker')}
              accessibilityState={{ selected: movementMode, disabled: !canMove || isWreckageEscaping }}
              disabled={!canMove || isWreckageEscaping}
              onPress={onToggleMove}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: desktop ? 42 : 34,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                borderWidth: 1,
                borderColor: isWreckageEscaping ? colors.border : movementMode ? colors.primary : colors.border,
                borderRadius: 5,
                backgroundColor: isWreckageEscaping ? colors.background : movementMode ? colors.primary : colors.background,
                opacity: canMove && !isWreckageEscaping ? 1 : 0.45,
              }}
            >
              <Feather name="move" size={desktop ? 18 : compact ? 12 : 15} color={isWreckageEscaping ? colors.mutedForeground : movementMode ? colors.primaryForeground : colors.primary} />
              <Text numberOfLines={1} style={{ color: isWreckageEscaping ? colors.mutedForeground : movementMode ? colors.primaryForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
                {tr('MOVE')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          <TouchableOpacity
            testID="combat-hud-attack"
            accessibilityRole="button"
            accessibilityLabel={tr('Open attack roll')}
            accessibilityState={{ disabled: !canAttack || isWreckageEscaping }}
            disabled={!canAttack || isWreckageEscaping}
            onPress={onAttack}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: desktop ? 42 : 34,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              borderWidth: 1,
              borderColor: isWreckageEscaping ? colors.border : colors.primary,
              borderRadius: 5,
              backgroundColor: isWreckageEscaping ? colors.background : colors.secondary,
              opacity: canAttack && !isWreckageEscaping ? 1 : 0.45,
            }}
          >
            <Feather name="crosshair" size={desktop ? 18 : compact ? 12 : 15} color={isWreckageEscaping ? colors.mutedForeground : colors.primary} />
            <Text numberOfLines={1} style={{ color: isWreckageEscaping ? colors.mutedForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
              {tr('ATTACK')}
            </Text>
          </TouchableOpacity>
          {canOpenBlastPlacement ? (
            <TouchableOpacity
              testID="combat-hud-open-blast"
              accessibilityRole="button"
              accessibilityLabel={tr('Open blast zone placer')}
              onPress={() => onOpenBlastPlacement(selectedHudWeapon?.areaProfileId)}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: desktop ? 42 : 34,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                borderWidth: 1,
                borderColor: colors.primary,
                borderRadius: 5,
                backgroundColor: colors.secondary,
              }}
            >
              <Feather name="target" size={desktop ? 18 : compact ? 12 : 15} color={colors.primary} />
              <Text numberOfLines={1} style={{ color: colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900' }}>
                {tr('BLAST')}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
          testID="combat-hud-open-actions"
          accessibilityRole="button"
          accessibilityLabel={tr('Open combat actions')}
              accessibilityState={{ disabled: !attacker || isVehicle || !!attacker.combatDevice || isWreckageEscaping }}
              disabled={!attacker || isVehicle || !!attacker.combatDevice || isWreckageEscaping}
          onPress={onOpenActions}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: desktop ? 42 : 34,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            borderWidth: 1,
            borderColor: isWreckageEscaping ? colors.border : colors.primary,
            borderRadius: 5,
            backgroundColor: isWreckageEscaping ? colors.background : colors.secondary,
              opacity: !attacker || isVehicle || attacker.combatDevice || isWreckageEscaping ? 0.45 : 1,
          }}
        >
          <Feather name="menu" size={desktop ? 19 : compact ? 15 : 18} color={isWreckageEscaping ? colors.mutedForeground : colors.primary} />
          <Text numberOfLines={1} style={{ color: isWreckageEscaping ? colors.mutedForeground : colors.primary, fontSize: desktop ? 10 : compact ? 6 : 8, fontWeight: '900', letterSpacing: compact ? 0.2 : 0.8 }}>
            {tr('ACTIONS')}
          </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          testID="combat-hud-end-turn"
          accessibilityRole="button"
          accessibilityLabel={tr(endTurnLabel === 'END VEHICLE TURN' ? 'End vehicle turn' : 'End turn')}
          accessibilityState={{ disabled: !canEndTurn }}
          disabled={!canEndTurn}
          onPress={onEndTurn}
          style={{
            minHeight: desktop ? 40 : 31,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 5,
            backgroundColor: colors.background,
            opacity: canEndTurn ? 1 : 0.5,
          }}
        >
          <Feather name="skip-forward" size={desktop ? 16 : compact ? 12 : 14} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: desktop ? 11 : compact ? 6 : 8, fontWeight: '900', letterSpacing: 0.3 }}>
            {tr(endTurnLabel)}
          </Text>
        </TouchableOpacity>
      </View>
      </>
      ) : null}
        </>
      ) : null}
    </View>
  );
}
