import React, { useMemo } from 'react';
import { FlatList, Image, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useMultiplayer } from '@/context/MultiplayerContext';
import type { SessionPublicCharacter } from '@/data/multiplayer';

const DAMAGE_TYPES = ['N', 'L', 'F', 'P', 'E'] as const;

export default function LiveCharactersRoster({ onEditOwn, onCreateOwn }: { onEditOwn?: () => void; onCreateOwn?: () => void }) {

function protectionLine(character: SessionPublicCharacter): string | null {
  const dt = character.dt;
  const dr = character.dr;
  if (!dt || !dr || dt.length !== 5 || dr.length !== 5) return null;
  return DAMAGE_TYPES.map((label, index) => `${label} ${dt[index] ?? 0}/${dr[index] ?? 0}%`).join('  ');
}

/**
 * Characters tab for connected players: the host's live, public character state replaces the
 * player's own local list. Private GM data never reaches this view (see buildSessionSnapshot).
 */
  const c = useColors();
  const insets = useSafeAreaInsets();
  const m = useMultiplayer();
  const snapshot = m.snapshot;
  const ownId = m.assignedCharacter?.id ?? null;
  const portraitById = useMemo(
    () => new Map((m.syncedBoard?.characters ?? []).map(item => [item.id, item.portrait])),
    [m.syncedBoard?.characters],
  );
  const activeId = snapshot?.initiative.find(entry => entry.id === snapshot.activeEntryId)?.characterId ?? null;
  const data = useMemo(() => {
    const list = [...(snapshot?.characters ?? [])];
    // Own character first, then the active combatant, then the rest in the GM's order.
    return list.sort((a, b) => Number(b.id === ownId) - Number(a.id === ownId)
      || Number(b.id === activeId) - Number(a.id === activeId));
  }, [snapshot?.characters, ownId, activeId]);

  const muted = { fontSize: 11, color: c.mutedForeground } as const;

  return (
    <View testID="live-characters-roster" style={{ flex: 1, backgroundColor: c.background, paddingTop: 12 }}>
      <View style={{ padding: 16, gap: 4 }}>
        <Text style={{ fontSize: 22, fontFamily: 'Inter_700Bold', color: c.primary, letterSpacing: 2, textAlign: 'center' }}>CHARACTERS</Text>
        <Text style={{ ...muted, textAlign: 'center' }}>
          Live from the GM{snapshot ? ` · ${snapshot.campaignName}` : ''}. Updates as the GM changes anything.
        </Text>
      </View>
      {!m.assignedCharacter && onCreateOwn ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          <Touch testID="player-create-character" accessibilityRole="button" onPress={onCreateOwn}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 13, borderRadius: 8, borderWidth: 1, borderColor: c.primary, backgroundColor: c.primary + '18' }}>
            <Feather name="user-plus" size={15} color={c.primary} />
            <Text style={{ color: c.primary, fontSize: 11, fontFamily: 'Inter_700Bold' }}>CREATE YOUR CHARACTER</Text>
          </Touch>
          <Text style={{ ...muted, textAlign: 'center', marginTop: 5 }}>
            The GM host adds and assigns your character when you save.
          </Text>
        </View>
      ) : null}
      <FlatList
        data={data}
        keyExtractor={item => item.id}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 80 }}
        ListEmptyComponent={(
          <Text style={{ ...muted, textAlign: 'center', paddingTop: 40 }}>
            {snapshot ? 'The GM has no active characters yet.' : 'Waiting for the GM to share the campaign.'}
          </Text>
        )}
        renderItem={({ item }) => {
          const own = item.id === ownId;
          const hpFraction = item.maxHp > 0 ? Math.max(0, Math.min(1, item.currentHp / item.maxHp)) : 0;
          const portrait = portraitById.get(item.id);
          const injuries = (item.injuries ?? []).filter(injury => injury.isActive);
          const protection = protectionLine(item);
          const sheet = own ? m.assignedCharacter : null;
          return (
            <View testID={`live-character-${item.id}`} style={{
              borderWidth: 1, borderColor: own ? c.primary : c.border, borderRadius: c.radius,
              padding: 12, gap: 6, backgroundColor: c.secondary,
            }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                {portrait && !portrait.startsWith('asset:') ? (
                  <Image source={{ uri: portrait }} style={{ width: 44, height: 44, borderRadius: 6 }} />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: item.id === activeId ? c.primary : c.foreground }}>
                    {item.name}{own ? ' · YOU' : ''}{item.id === activeId ? ' · ACTIVE TURN' : ''}
                  </Text>
                  <Text style={muted}>
                    {item.type === 'pc' ? 'Player' : 'NPC'} · {item.race}{item.level ? ` · Level ${item.level}` : ''}
                    {item.position && item.position !== 'standing' ? ` · ${item.position}` : ''}
                    {item.isKnockedOut ? ' · KNOCKED OUT' : ''}
                  </Text>
                </View>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border, overflow: 'hidden' }}>
                <View style={{ width: `${Math.round(hpFraction * 100)}%`, height: 8, backgroundColor: hpFraction > 0.5 ? c.primary : c.destructive }} />
              </View>
              <Text style={{ fontSize: 12, color: c.foreground }}>
                HP {item.currentHp}/{item.maxHp} · AP {item.currentAP}/{item.maxAP}
                {item.armorClass !== undefined ? ` · AC ${item.armorClass + (item.tempAC ?? 0)}` : ''}
                {item.accumulatedRadiation > 0 ? ` · Rad ${item.accumulatedRadiation}` : ''}
              </Text>
              {protection ? <Text style={muted}>DT/DR  {protection}</Text> : null}
              {item.equippedWeapon || (item.equippedArmor?.length ?? 0) > 0 ? (
                <Text style={muted}>
                  {item.equippedWeapon ? `Weapon: ${item.equippedWeapon}` : 'Unarmed'}
                  {(item.equippedArmor?.length ?? 0) > 0 ? ` · Armor: ${item.equippedArmor!.join(', ')}` : ''}
                </Text>
              ) : null}
              {(item.conditions?.length ?? 0) > 0 ? <Text style={muted}>Conditions: {item.conditions!.join(', ')}</Text> : null}
              {(item.effects?.length ?? 0) > 0 ? <Text style={muted}>Effects: {item.effects!.join(', ')}</Text> : null}
              {injuries.length > 0 ? (
                <Text style={{ ...muted, color: c.destructive }}>
                  Injuries: {injuries.map(injury => `${injury.location} (${injury.severity})`).join(', ')}
                </Text>
              ) : null}
              {sheet ? (
                <Text style={muted}>
                  S{sheet.special.strength} P{sheet.special.perception} E{sheet.special.endurance} C{sheet.special.charisma} I{sheet.special.intelligence} A{sheet.special.agility} L{sheet.special.luck}
                  {sheet.traits.length ? ` · Traits: ${sheet.traits.length}` : ''}{sheet.perks.length ? ` · Perks: ${sheet.perks.length}` : ''}
                </Text>
              ) : null}
              {own && m.assignedCharacter && onEditOwn ? (
                <Touch testID="player-edit-assigned-character" accessibilityRole="button" onPress={onEditOwn}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 9, marginTop: 3, borderRadius: 7, borderWidth: 1, borderColor: c.primary }}>
                  <Feather name="edit-3" size={13} color={c.primary} />
                  <Text style={{ color: c.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>EDIT YOUR CHARACTER</Text>
                </Touch>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}
