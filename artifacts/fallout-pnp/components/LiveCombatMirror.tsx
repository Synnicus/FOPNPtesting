import React from 'react';
import { ScrollView, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useMultiplayer } from '@/context/MultiplayerContext';

interface Props {
  onOpenVisualizer: () => void;
  compact?: boolean;
}

const MODE_LABEL = { single: 'Single shot', burst: 'Burst', targeted: 'Aimed shot', melee: 'Melee / unarmed' } as const;

/**
 * Read-only combat monitor for peers. Every field comes from the host-relayed live stream, so each
 * actor's selections, modifiers, rolls, damage results, and combat-log steps stay current.
 */
export default function LiveCombatMirror({ onOpenVisualizer, compact = false }: Props) {
  const c = useColors();
  const m = useMultiplayer();
  const snapshot = m.snapshot;
  const live = m.liveCombat;
  const liveSessions = m.liveCombatSessions;
  const nameOf = (id: string | null | undefined) => {
    if (!id) return '—';
    return snapshot?.characters.find(character => character.id === id)?.name ?? 'Unknown';
  };
  const activeEntry = snapshot?.initiative.find(entry => entry.id === snapshot.activeEntryId);
  const ownId = m.assignedCharacter?.id ?? null;
  const card = { borderWidth: 1, borderColor: c.border, borderRadius: c.radius, padding: 12, gap: 6, backgroundColor: c.secondary } as const;
  const label = { fontSize: 10, letterSpacing: 1, fontFamily: 'Inter_700Bold', color: c.mutedForeground } as const;
  const value = { fontSize: 13, color: c.foreground } as const;
  const currentAttack = live && (live.attackerId || live.defenderId) ? (
    <>
      <Text style={value}>{nameOf(live.attackerId)} → {nameOf(live.defenderId)}</Text>
      <Text style={value}>
        {live.weaponName ?? 'No weapon'}{live.ammoName ? ` · ${live.ammoName}` : ''}
        {live.fireMode ? ` · ${MODE_LABEL[live.fireMode]}` : ''}{live.burstShots ? ` (${live.burstShots} shots)` : ''}
        {live.doubleShot ? ' · double shot' : ''}
      </Text>
      {live.targetedPart ? <Text style={value}>Aimed at: {live.targetedPart}</Text> : null}
      {live.modifiers.length > 0 && (
        <Text style={{ ...value, color: c.mutedForeground }}>
          {live.modifiers.map(item => `${item.label} ${item.value > 0 ? '+' : ''}${item.value}%`).join(' · ')}
        </Text>
      )}
      <Text style={{ ...value, fontFamily: 'Inter_700Bold' }}>
        Chance to hit: {live.chanceToHit === null ? '—' : `${Math.round(live.chanceToHit)}%`}
        {live.roll !== null ? ` · rolled ${live.roll}` : ''}
      </Text>
      {live.outcome ? <Text style={{ ...value, color: c.primary }}>Result: {live.outcome}</Text> : null}
      {live.damage.map(item => (
        <Text key={item.shot} style={value}>
          Shot {item.shot + 1}: {item.dmg} base{item.crit > 1 ? ` ×${item.crit}` : ''} − DT {item.dt}, DR {item.dr}% = {item.final} damage
        </Text>
      ))}
      {live.damageApplied ? <Text style={{ ...value, color: c.destructive }}>Damage applied.</Text> : null}
    </>
  ) : <Text style={{ ...value, color: c.mutedForeground }}>No attack has been selected yet.</Text>;
  const recentLog = snapshot?.combatLog.slice(-12).reverse() ?? [];
  const otherSessions = liveSessions.filter(item => item.attackerId !== live?.attackerId);
  const sessionSummaries = otherSessions.map(item => (
    <Text key={item.attackerId} style={value}>
      {nameOf(item.attackerId)} → {nameOf(item.defenderId)} · {item.weaponName ?? 'No weapon'}
      {item.fireMode ? ` · ${MODE_LABEL[item.fireMode]}` : ''}
      {item.chanceToHit === null ? '' : ` · ${Math.round(item.chanceToHit)}%`}
      {item.outcome ? ` · ${item.outcome}` : ''}
      {item.damageApplied ? ' · damage applied' : ''}
    </Text>
  ));

  if (compact) {
    return (
      <View testID="live-combat-monitor" style={{ gap: 8 }}>
        <View style={card}>
          <Text style={label}>{m.role === 'host' ? 'LIVE COMBAT · PEER VIEW' : 'LIVE COMBAT · TABLE VIEW'}</Text>
          <Text style={value}>
            {snapshot
              ? snapshot.combatActive
                ? `Round ${snapshot.round} · ${activeEntry ? `${activeEntry.name}'s turn${activeEntry.characterId === ownId ? ' (you)' : ''}` : 'waiting for a turn'}`
                : 'No combat is running.'
              : 'Waiting for the GM to share the campaign.'}
          </Text>
          {m.role === 'player' ? (
            <Text testID="replica-status" style={{ fontSize: 10, color: c.mutedForeground }}>
              Campaign copy {m.replicaStatus.campaignCopy ? 'received' : 'waiting'} · board {m.replicaStatus.board ? 'received' : 'waiting'}
            </Text>
          ) : (
            <Text style={{ fontSize: 10, color: c.mutedForeground }}>Live calculator states from {liveSessions.length} character(s).</Text>
          )}
          {m.replicaStatus.error ? <Text testID="replica-status-error" style={{ fontSize: 10, color: c.destructive }}>{m.replicaStatus.error}</Text> : null}
          <Touch accessibilityRole="button" accessibilityLabel="Open combat visualizer" onPress={onOpenVisualizer}
            style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, borderWidth: 1, borderColor: c.primary }}>
            <Text style={{ color: c.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>OPEN VISUALIZER</Text>
          </Touch>
        </View>
        <View style={card} testID="live-combat-selection">
          <Text style={label}>CURRENT ATTACK</Text>
          {currentAttack}
          {sessionSummaries}
        </View>
        {recentLog.length > 0 ? (
          <View style={card} testID="live-combat-monitor-log">
            <Text style={label}>COMBAT LOG · LIVE</Text>
            {recentLog.map(entry => <Text key={entry.id} style={{ fontSize: 12, color: c.foreground }}>{entry.text}</Text>)}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <ScrollView testID="live-combat-mirror" style={{ flex: 1, backgroundColor: c.background }} contentContainerStyle={{ padding: 14, gap: 12 }}>
      <View style={card}>
        <Text style={label}>{m.role === 'host' ? 'LIVE COMBAT · PEER VIEW' : 'LIVE COMBAT · TABLE VIEW'}</Text>
        <Text style={value}>
          {snapshot
            ? snapshot.combatActive
              ? `Round ${snapshot.round} · ${activeEntry ? `${activeEntry.name}'s turn${activeEntry.characterId === ownId ? ' (you)' : ''}` : 'waiting for a turn'}`
              : 'No combat is running.'
            : 'Waiting for the GM to share the campaign.'}
        </Text>
        {m.role === 'player' ? (
          <Text testID="replica-status" style={{ fontSize: 10, color: c.mutedForeground }}>
            Full GM screens: campaign copy {m.replicaStatus.campaignCopy ? 'received' : 'waiting'} · board {m.replicaStatus.board ? 'received' : 'waiting'}
          </Text>
        ) : (
          <Text style={{ fontSize: 10, color: c.mutedForeground }}>Live calculator states from {liveSessions.length} character(s).</Text>
        )}
        {m.replicaStatus.error ? (
          <Text testID="replica-status-error" style={{ fontSize: 10, color: c.destructive }}>
            {m.replicaStatus.error}
          </Text>
        ) : null}
        <Touch accessibilityRole="button" accessibilityLabel="Open combat visualizer" onPress={onOpenVisualizer}
          style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, borderWidth: 1, borderColor: c.primary }}>
          <Text style={{ color: c.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>OPEN VISUALIZER</Text>
        </Touch>
      </View>

      {snapshot && snapshot.initiative.length > 0 && (
        <View style={card}>
          <Text style={label}>INITIATIVE ORDER</Text>
          {[...snapshot.initiative].sort((a, b) => a.sequence - b.sequence).map(entry => (
            <Text key={entry.id} style={{ ...value, fontFamily: entry.isActive ? 'Inter_700Bold' : undefined, color: entry.isActive ? c.primary : c.foreground }}>
              {entry.isActive ? '▶ ' : ''}{entry.name} · init {entry.initiative} · HP {entry.currentHp}/{entry.maxHp} · AP {entry.currentAP}/{entry.maxAP}{entry.hasActed ? ' · acted' : ''}
            </Text>
          ))}
        </View>
      )}

      <View style={card} testID="live-combat-selection">
        <Text style={label}>CURRENT ATTACK</Text>
        {currentAttack}
        {sessionSummaries}
      </View>

      {recentLog.length > 0 && (
        <View style={card}>
          <Text style={label}>COMBAT LOG</Text>
          {recentLog.map(entry => (
            <Text key={entry.id} style={{ fontSize: 12, color: c.foreground }}>{entry.text}</Text>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
