import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import { useMultiplayer } from '@/context/MultiplayerContext';
import type { PlayerRequestKind } from '@/data/multiplayer';
import { SpeakingIndicator } from '@/components/PlayerNameplate';
import { normalizePassphrase } from '@/data/discordSession';

function statusLabel(status: string, peerCount: number) {
  if (status === 'hosting') return `HOSTING · ${peerCount} PEER${peerCount === 1 ? '' : 'S'}`;
  if (status === 'connected') return `CONNECTED · ${peerCount} PEER${peerCount === 1 ? '' : 'S'}`;
  if (status === 'joining') return 'CONNECTING';
  if (status === 'error') return 'CONNECTION ERROR';
  return 'OFFLINE';
}

export function MultiplayerStatusPill({ compact = false }: { compact?: boolean }) {
  const c = useColors();
  const multiplayer = useMultiplayer();
  if (!multiplayer.available) return null;
  const color = multiplayer.status === 'error' ? c.destructive
    : multiplayer.status === 'hosting' || multiplayer.status === 'connected' ? c.primary : c.mutedForeground;
  const compactStatus = multiplayer.status === 'hosting'
    ? `HOSTING · ${multiplayer.peers.length}`
    : multiplayer.status === 'connected'
      ? `CONNECTED · ${multiplayer.peers.length}`
      : multiplayer.status === 'joining' ? 'CONNECTING' : 'OFFLINE';
  return (
    <TouchableOpacity
      testID="multiplayer-status-pill"
      accessibilityRole="button"
      accessibilityLabel={`Open multiplayer lobby. ${statusLabel(multiplayer.status, multiplayer.peers.length)}`}
      onPress={multiplayer.openLobby}
      style={{
        minHeight: compact ? 30 : 34,
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: compact ? 7 : 10, borderWidth: 1, borderColor: color,
        borderRadius: 16, backgroundColor: `${color}16`, maxWidth: compact ? 170 : 240,
      }}
    >
      <Feather name={multiplayer.status === 'hosting' || multiplayer.status === 'connected' ? 'users' : 'wifi-off'} size={13} color={color} />
      <Text numberOfLines={1} style={{ color, fontFamily: 'Inter_700Bold', fontSize: compact ? 8 : 9, letterSpacing: 0.5 }}>
        {compact ? `${multiplayer.discordActivity ? 'DISCORD' : 'P2P'} · ${compactStatus}` : statusLabel(multiplayer.status, multiplayer.peers.length)}
      </Text>
    </TouchableOpacity>
  );
}

function SmallButton({ label, onPress, testID, active = false, destructive = false, fullWidth = false }: {
  label: string; onPress: () => void; testID?: string; active?: boolean; destructive?: boolean; fullWidth?: boolean;
}) {
  const c = useColors();
  const color = destructive ? c.destructive : active ? c.primary : c.foreground;
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderColor: active ? c.primary : c.border, borderRadius: 6, backgroundColor: active ? `${c.primary}18` : c.card, marginRight: fullWidth ? 0 : 5, marginBottom: 5, ...(fullWidth ? { alignItems: 'center' as const, width: '100%' as const } : {}) }}
    >
      <Text style={{ color, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.4 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ padding: 10, borderWidth: 1, borderColor: c.border, borderRadius: c.radius, marginTop: 9, gap: 6 }}>
      <Text style={{ color: c.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>{title}</Text>
      {children}
    </View>
  );
}

function displayFieldStyle(c: ReturnType<typeof useColors>) {
  return { color: c.foreground, backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: c.radius, paddingHorizontal: 9, paddingVertical: 8, fontSize: 11 } as const;
}

export default function MultiplayerLobby() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const m = useMultiplayer();
  const [roomInput, setRoomInput] = useState(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('room') ?? '';
  });
  const [nameInput, setNameInput] = useState('');
  const lastAutoName = useRef('');
  const [hostPassphrase, setHostPassphrase] = useState('');
  const [assignPeerId, setAssignPeerId] = useState<string | null>(null);
  const [assignQuery, setAssignQuery] = useState('');
  const [requestKind, setRequestKind] = useState<PlayerRequestKind>('roll');
  const [requestSummary, setRequestSummary] = useState('Request a roll');
  const [requestDetails, setRequestDetails] = useState('');
  const [moveQ, setMoveQ] = useState('');
  const [moveR, setMoveR] = useState('');
  const [notice, setNotice] = useState('');
  const characters = useMemo(() => app.characters.filter(character => !character.combatDevice), [app.characters]);
  const playerCharacters = useMemo(
    () => characters.filter(character => character.type === 'pc' && !character.inStorage),
    [characters],
  );
  const assignPeer = m.peers.find(peer => peer.userId === assignPeerId) ?? null;
  const visibleCharacters = useMemo(() => {
    const query = assignQuery.trim().toLowerCase();
    return playerCharacters.filter(character => !query || character.name.toLowerCase().includes(query));
  }, [playerCharacters, assignQuery]);
  const assignedPlayerName = (characterId: string) => {
    const userId = Object.keys(m.assignments).find(id => m.assignments[id] === characterId);
    return userId ? m.peers.find(peer => peer.userId === userId)?.displayName ?? null : null;
  };

  useEffect(() => {
    const discordName = m.discordActivity ? m.discordCurrentUserName : null;
    if (!discordName) return;
    setNameInput(current => {
      if (!current.trim() || current === lastAutoName.current) {
        lastAutoName.current = discordName;
        return discordName;
      }
      return current;
    });
  }, [m.discordActivity, m.discordCurrentUserName]);

  const run = async (action: () => Promise<void>) => {
    setNotice('');
    try { await action(); }
    catch (cause) { setNotice(cause instanceof Error ? cause.message : 'Could not complete the request.'); }
  };

  const copyText = async (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setNotice('Copied to clipboard.');
      } else {
        window.prompt('Copy this session invite', text);
      }
    } catch {
      window.prompt('Copy this session invite', text);
    }
  };

  const requestAction = () => run(async () => {
    const cell = requestKind === 'token-move'
      ? { q: Number(moveQ), r: Number(moveR) }
      : undefined;
    if (requestKind === 'token-move' && (!Number.isInteger(cell?.q) || !Number.isInteger(cell?.r))) {
      throw new Error('Enter whole-number grid coordinates.');
    }
    await m.submitRequest({
      kind: requestKind,
      characterId: m.assignedCharacter?.id ?? null,
      summary: requestSummary.trim() || (requestKind === 'roll' ? 'Request a roll' : 'Request an action'),
      ...(requestDetails.trim() ? { details: requestDetails.trim() } : {}),
      ...(cell ? { requestedTokenCell: cell } : {}),
    });
    setNotice('Request sent to the GM.');
  });

  if (!m.available) {
    return (
      <View testID="multiplayer-unavailable" style={{ flex: 1, backgroundColor: c.background, padding: 24, paddingTop: Platform.OS === 'web' ? 67 : insets.top + 24 }}>
        <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 14, letterSpacing: 1.3 }}>PIP-BOY MULTIPLAYER</Text>
        <Text style={{ color: c.mutedForeground, fontSize: 11, marginTop: 8, lineHeight: 16 }}>
          Peer-to-peer sessions and Discord Activities are available in web browsers. Local play and saves work normally here.
        </Text>
      </View>
    );
  }
  return (
    <>
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <View testID="multiplayer-lobby" style={{ flex: 1, backgroundColor: c.background, paddingTop: Platform.OS === 'web' ? 56 : insets.top, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.card }}>
            <Feather name="users" size={18} color={c.primary} style={{ marginRight: 9 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1.3 }}>PIP-BOY MULTIPLAYER</Text>
              <Text testID="multiplayer-status-line" style={{ color: m.status === 'error' ? c.destructive : c.mutedForeground, fontSize: 9, marginTop: 3 }}>
                {statusLabel(m.status, m.peers.length)}{m.discordActivity ? ' · DISCORD ACTIVITY' : ''}
              </Text>
            </View>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, paddingBottom: 20 }}>
            {m.discordActivity && (
              <Section title="DISCORD ACTIVITY">
                {m.discordConfigMissing ? (
                  <Text style={{ color: c.destructive, fontSize: 10, lineHeight: 15 }}>Discord mode is detected, but this project has no EXPO_PUBLIC_DISCORD_CLIENT_ID configured. Ordinary browser sessions and local play still work.</Text>
                ) : m.discordReady ? (
                  <>
                  <Text style={{ color: c.mutedForeground, fontSize: 10 }}>
                    Connected participants{m.discordChannelId ? ` · channel ${m.discordChannelId}` : ''}:
                  </Text>
                    {m.discordParticipants.length ? m.discordParticipants.map(participant => (
                      <View key={participant.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                        {participant.avatarUrl
                          ? <Image source={{ uri: participant.avatarUrl }} style={{ width: 25, height: 25, borderRadius: 13, marginRight: 8 }} />
                          : <View style={{ width: 25, height: 25, borderRadius: 13, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}><Feather name="user" size={13} color={c.mutedForeground} /></View>}
                        <Text style={{ color: c.foreground, fontSize: 10, flex: 1 }}>{participant.nickname || participant.username}</Text>
                        <SmallButton label="USE THIS NAME" testID={`discord-profile-${participant.id}`} onPress={() => { m.setDiscordIdentity(participant.id); setNameInput(participant.nickname || participant.username); }} />
                      </View>
                    )) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>No other Activity participants are connected yet.</Text>}
                  </>
                ) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>Starting Discord Activity connection…</Text>}
              </Section>
            )}

            {!m.role ? (
              <>
                <Section title="START A SESSION">
                  <Text style={{ color: c.mutedForeground, fontSize: 10, lineHeight: 15 }}>
                    Host state stays on this device. Peers connect directly with encrypted WebRTC; public relays only help peers find each other.
                  </Text>
                  <TextInput testID="multiplayer-display-name" value={nameInput} onChangeText={setNameInput} placeholder="Your display name" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                  {m.lastSession && (
                    <SmallButton
                      label={`RECONNECT AS ${m.lastSession.role === 'host' ? 'GM' : 'PLAYER'} · ${m.lastSession.passphrase}`}
                      testID="multiplayer-reconnect"
                      active
                      onPress={() => {
                        const last = m.lastSession!;
                        const name = nameInput.trim() || last.displayName || undefined;
                        void run(() => last.role === 'host' ? m.hostSession(name, last.passphrase) : m.joinSession(last.passphrase, name));
                      }}
                    />
                  )}
                  <Text style={{ color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.8, marginTop: 4 }}>GM: HOST WITH A PASSPHRASE</Text>
                  <TextInput testID="multiplayer-host-passphrase" value={hostPassphrase} onChangeText={setHostPassphrase} autoCapitalize="none" autoCorrect={false} placeholder="Session passphrase, e.g. vault-13" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                  <SmallButton label="HOST SESSION" testID="multiplayer-host" active fullWidth onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.hostSession(nameInput || undefined, hostPassphrase)); }} />
                  {m.discordActivity && (
                    <SmallButton label="HOST THIS DISCORD ACTIVITY (NO PASSPHRASE)" testID="multiplayer-host-discord" onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.hostSession(nameInput || undefined)); }} />
                  )}
                  <Text style={{ color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.8, marginTop: 8 }}>PLAYER: JOIN WITH THE GM’S PASSPHRASE</Text>
                  <TextInput testID="multiplayer-room-code" value={roomInput} onChangeText={setRoomInput} autoCapitalize="none" autoCorrect={false} placeholder="Passphrase" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                  <SmallButton label="JOIN AS PLAYER" testID="multiplayer-join" active fullWidth onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.joinSession(roomInput, nameInput || undefined)); }} />
                  <Text style={{ color: c.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                    Passphrases ignore capitals and extra spaces. Players join unassigned; the GM assigns characters from the roster. Anyone who knows the passphrase can join, so share it only with your table.
                  </Text>
                </Section>
                {m.status === 'joining' && <Text style={{ color: c.mutedForeground, fontSize: 10, marginTop: 8 }}>Connecting to the peer-to-peer room…</Text>}
              </>
            ) : (
              <>
                <Section title={m.role === 'host' ? 'GM HOST CONTROLS' : 'SESSION CONNECTION'}>
                  <Text style={{ color: c.foreground, fontSize: 10 }}>{m.role === 'host' ? 'Your local campaign is authoritative. Incoming requests remain pending until you accept or decline them.' : 'The GM is authoritative. Your local campaign remains unchanged.'}</Text>
                  {m.passphrase ? <Text style={{ color: c.mutedForeground, fontSize: 9 }}>SESSION PASSPHRASE</Text> : null}
                  {m.roomCode ? <Text testID="multiplayer-room-code-display" selectable style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: 1.2, marginTop: 3 }}>{m.roomCode}</Text> : null}
                  {m.shareUrl ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
                      <Text numberOfLines={2} style={{ color: c.mutedForeground, fontSize: 9, flex: 1, minWidth: 180 }}>{m.shareUrl}</Text>
                      <SmallButton label="COPY INVITE LINK" testID="multiplayer-copy-invite" onPress={() => void copyText(m.shareUrl)} />
                    </View>
                  ) : null}
                  {m.role === 'host' && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>{m.passphrase ? 'Players type this passphrase to join, and to reconnect after a reload.' : 'Share the code or invite link with players. They must use this same code to join.'}</Text>}
                  {m.role === 'host' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>Restrict Players to Assigned Character & Turn</Text>
                        <Text style={{ color: c.mutedForeground, fontSize: 9, lineHeight: 13 }}>Players can browse catalogs, campaign and maps read-only, manage only their own character, and act only on its turn.</Text>
                      </View>
                      <Switch testID="multiplayer-restrict-players" value={m.restrictPlayers} onValueChange={m.setRestrictPlayers} trackColor={{ true: c.primary, false: c.border }} />
                    </View>
                  )}
                  {m.role === 'host' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>Auto-Accept Player Sheet Edits</Text>
                        <Text style={{ color: c.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                          Off prompts you to approve each assigned character edit. On applies valid edits immediately.
                        </Text>
                      </View>
                      <Switch testID="multiplayer-auto-accept-sheet-edits" value={m.autoAcceptPlayerSheetEdits}
                        onValueChange={m.setAutoAcceptPlayerSheetEdits} trackColor={{ true: c.primary, false: c.border }} />
                    </View>
                  )}
                  {m.role === 'player' && m.restrictPlayers && <Text testID="multiplayer-restricted-note" style={{ color: c.primary, fontSize: 9 }}>The GM has restricted players to their assigned character and turn.</Text>}
                  {m.discordActivity && m.voiceUnavailable && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Discord voice speaking indicators are unavailable until the Activity is granted voice access.</Text>}
                  <SmallButton label="LEAVE SESSION" testID="multiplayer-leave" destructive onPress={() => void run(m.leaveSession)} />
                </Section>

                <Section title={`PARTY ROSTER · ${m.peers.length + 1}`}>
                  <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 5, borderBottomWidth: 1, borderBottomColor: c.border }}>
                    <Text style={{ flex: 1, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>SESSION PLAYER</Text>
                    <Text style={{ flex: 1, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>PLAYER CHARACTER</Text>
                  </View>
                  <View testID="multiplayer-roster-gm" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                    <Text style={{ flex: 1, color: c.foreground, fontSize: 10 }}>{nameInput.trim() || 'You'} · GM</Text>
                    <Text style={{ flex: 1, color: c.mutedForeground, fontSize: 9 }}>Session host</Text>
                  </View>
                  {m.peers.map(peer => {
                    const assignedCharacter = playerCharacters.find(item => item.id === m.assignments[peer.userId]);
                    const canAssign = m.role === 'host' && !peer.roles.includes('admin');
                    const speaking = !!m.playerForCharacter(m.assignments[peer.userId])?.speaking;
                    return (
                    <View key={peer.peerId} testID={`multiplayer-peer-${peer.userId}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 7, marginTop: 4 }}>
                      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }}>
                        {peer.avatarUrl
                          ? <Image source={{ uri: peer.avatarUrl }} style={{ width: 24, height: 24, borderRadius: 12, marginRight: 6 }} />
                          : <Feather name="user" size={14} color={c.mutedForeground} style={{ marginRight: 6 }} />}
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 10 }}>{peer.displayName}{peer.discordUserId ? ' · Discord' : ''}</Text>
                          {speaking ? <View style={{ marginTop: 2 }}><SpeakingIndicator size={11} /></View> : null}
                        </View>
                      </View>
                      {canAssign ? (
                        <TouchableOpacity
                          testID={`multiplayer-assign-picker-${peer.userId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Choose a player character for ${peer.displayName}`}
                          onPress={() => { setAssignQuery(''); setAssignPeerId(peer.userId); }}
                          style={{ flex: 1, minHeight: 34, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: assignedCharacter ? c.primary : c.border, borderRadius: 6, backgroundColor: assignedCharacter ? `${c.primary}18` : c.card }}
                        >
                          <Text numberOfLines={1} style={{ color: assignedCharacter ? c.primary : c.mutedForeground, fontSize: 9, fontFamily: assignedCharacter ? 'Inter_700Bold' : 'Inter_400Regular' }}>
                            {assignedCharacter?.name ?? 'Select character'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <Text numberOfLines={1} style={{ flex: 1, color: assignedCharacter ? c.primary : c.mutedForeground, fontSize: 9 }}>
                          {assignedCharacter?.name ?? (peer.roles.includes('admin') ? 'Session host' : 'Unassigned')}
                        </Text>
                      )}
                    </View>
                    );
                  })}
                  {m.peers.length === 0 && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>No other players have joined yet.</Text>}
                </Section>

                {m.role === 'host' && m.snapshot && (
                  <Section title="LIVE CAMPAIGN SNAPSHOT">
                    <Text style={{ color: c.foreground, fontSize: 10 }}>{m.snapshot.campaignName} · Round {m.snapshot.round}{m.snapshot.combatActive ? ' · COMBAT ACTIVE' : ''}</Text>
                    <Text style={{ color: c.mutedForeground, fontSize: 9 }}>{m.snapshot.activeMapName} · {m.snapshot.characters.length} combatants · {m.snapshot.tokens.length} token positions · {m.snapshot.combatLog.length} recent log entries</Text>
                    <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Vault Radio: {m.snapshot.activeRadioTrack?.title ?? 'No track playing'}</Text>
                  </Section>
                )}

                {m.role === 'player' && (
                  <>
                    <Section title="YOUR ASSIGNED CHARACTER">
                      {m.assignedCharacter ? (
                        <>
                          <Text testID="multiplayer-assigned-character-name" style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 13 }}>{m.assignedCharacter.name} · Level {m.assignedCharacter.level} {m.assignedCharacter.race}</Text>
                          <Text style={{ color: c.mutedForeground, fontSize: 10 }}>HP {m.assignedCharacter.currentHp}/{m.assignedCharacter.maxHp} · AP {m.assignedCharacter.currentAP}/{m.assignedCharacter.maxAP} · Radiation {m.assignedCharacter.accumulatedRadiation}</Text>
                          <Text style={{ color: c.foreground, fontSize: 10 }}>S.P.E.C.I.A.L.: {Object.entries(m.assignedCharacter.special).map(([key, value]) => `${key.slice(0, 3).toUpperCase()} ${value}`).join(' · ')}</Text>
                          <Text style={{ color: c.foreground, fontSize: 10 }}>Skills: {Object.entries(m.assignedCharacter.skills).map(([key, value]) => `${key} ${value}%`).join(' · ')}</Text>
                          <Text style={{ color: c.foreground, fontSize: 10 }}>Traits: {m.assignedCharacter.traits.join(', ') || 'None'} · Perks: {m.assignedCharacter.perks.map(perk => perk.perkId).join(', ') || 'None'}</Text>
                          <Text style={{ color: c.foreground, fontSize: 10 }}>Weapon: {m.assignedCharacter.equippedWeapon ?? 'None'} · Armor: {m.assignedCharacter.equippedArmor.join(', ') || 'None'}</Text>
                          {m.assignedCharacter.injuries.length > 0 && <Text style={{ color: c.foreground, fontSize: 10 }}>Injuries: {m.assignedCharacter.injuries.map(injury => `${injury.location} (${injury.severity})`).join(', ')}</Text>}
                        </>
                      ) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>Ask the GM to assign your character from the party roster.</Text>}
                    </Section>
                    <Section title="COMBAT VISUALIZER">
                      <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
                        Open the host’s interactive tactical board for 2D or 3D viewing, camera controls, and your assigned character’s turn actions.
                      </Text>
                      <SmallButton label="OPEN COMBAT VISUALIZER" active onPress={m.requestCombatVisualizer} />
                      {m.intentResult && (
                        <Text testID="multiplayer-intent-result" style={{ color: m.intentResult.ok ? c.primary : c.destructive, fontSize: 9 }}>
                          {m.intentResult.message}
                        </Text>
                      )}
                    </Section>
                    {m.snapshot && (
                      <Section title={`GM LIVE STATE · ${m.snapshot.campaignName}`}>
                        <Text style={{ color: c.foreground, fontSize: 10 }}>Round {m.snapshot.round} · {m.snapshot.activeMapName}{m.snapshot.combatActive ? ' · Combat active' : ''}</Text>
                        {m.snapshot.characters.slice(0, 12).map(character => (
                          <Text key={character.id} style={{ color: c.foreground, fontSize: 9 }}>
                            {character.name} · HP {character.currentHp}/{character.maxHp} · AP {character.currentAP}/{character.maxAP} · RAD {character.accumulatedRadiation}
                            {character.injuries.some(injury => injury.isActive) ? ` · Injuries: ${character.injuries.filter(injury => injury.isActive).map(injury => `${injury.location} ${injury.severity}`).join(', ')}` : ''}
                          </Text>
                        ))}
                        {m.snapshot.initiative.slice(0, 12).map(entry => (
                          <Text key={entry.id} style={{ color: entry.isActive ? c.primary : c.foreground, fontSize: 9 }}>{entry.isActive ? '▶ ' : '· '}{entry.name} · initiative {entry.initiative} · AP {entry.currentAP}/{entry.maxAP} · HP {entry.currentHp}/{entry.maxHp}</Text>
                        ))}
                        {!!m.snapshot.tokens.length && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Token positions: {m.snapshot.tokens.slice(0, 24).map(token => `${m.snapshot!.characters.find(character => character.id === token.characterId)?.name ?? token.characterId} (${token.q}, ${token.r}) facing ${token.facing}°`).join(' · ')}</Text>}
                        {m.snapshot.activeRadioTrack && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Vault Radio: {m.snapshot.activeRadioTrack.title} · {m.snapshot.activeRadioTrack.artist}</Text>}
                      </Section>
                    )}
                    <Section title="SEND A REQUEST TO THE GM">
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                        {(['roll', 'action', 'token-move'] as PlayerRequestKind[]).map(kind => <SmallButton key={kind} label={kind === 'token-move' ? 'TOKEN MOVE' : kind.toUpperCase()} active={requestKind === kind} onPress={() => setRequestKind(kind)} />)}
                      </View>
                      <TextInput testID="multiplayer-request-summary" value={requestSummary} onChangeText={setRequestSummary} placeholder="What do you want to do?" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                      <TextInput testID="multiplayer-request-details" value={requestDetails} onChangeText={setRequestDetails} placeholder="Optional details for the GM" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                      {requestKind === 'token-move' && (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TextInput testID="multiplayer-move-q" value={moveQ} onChangeText={setMoveQ} keyboardType="number-pad" placeholder="Grid Q" placeholderTextColor={c.mutedForeground} style={{ ...displayFieldStyle(c), flex: 1 }} />
                          <TextInput testID="multiplayer-move-r" value={moveR} onChangeText={setMoveR} keyboardType="number-pad" placeholder="Grid R" placeholderTextColor={c.mutedForeground} style={{ ...displayFieldStyle(c), flex: 1 }} />
                        </View>
                      )}
                      <SmallButton label="SEND REQUEST" testID="multiplayer-send-request" active onPress={() => void requestAction()} />
                    </Section>
                  </>
                )}

                {m.role === 'host' && (
                  <Section title={`PLAYER SHEET EDITS · ${m.pendingCharacterEdits.length} PENDING`}>
                    {m.pendingCharacterEdits.length ? m.pendingCharacterEdits.slice().reverse().map(edit => (
                      <View key={edit.id} testID={`multiplayer-sheet-edit-${edit.id}`} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 7 }}>
                        <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                          {edit.playerName} · {edit.characterName}
                        </Text>
                        <Text style={{ color: c.mutedForeground, fontSize: 9, marginTop: 2 }}>{edit.summary}</Text>
                        <View style={{ flexDirection: 'row', marginTop: 5 }}>
                          <SmallButton label="ACCEPT SHEET EDIT" testID={`multiplayer-sheet-edit-accept-${edit.id}`} active
                            onPress={() => m.resolveCharacterEdit(edit.id, true)} />
                          <SmallButton label="DECLINE" testID={`multiplayer-sheet-edit-decline-${edit.id}`} destructive
                            onPress={() => m.resolveCharacterEdit(edit.id, false)} />
                        </View>
                      </View>
                    )) : <Text style={{ color: c.mutedForeground, fontSize: 9 }}>No player sheet edits are waiting.</Text>}
                  </Section>
                )}

                {m.role === 'host' && (
                  <Section title={`PLAYER REQUESTS · ${m.requests.filter(request => request.status === 'pending').length} PENDING`}>
                    {m.requests.length ? m.requests.slice().reverse().map(request => (
                      <View key={request.id} testID={`multiplayer-request-${request.id}`} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 7 }}>
                        <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>{request.kind.toUpperCase()} · {m.peers.find(peer => peer.peerId === request.fromPeerId)?.displayName ?? 'Player'}</Text>
                        <Text style={{ color: c.foreground, fontSize: 10, marginTop: 2 }}>{request.summary}</Text>
                        {!!request.details && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>{request.details}</Text>}
                        {!!request.requestedTokenCell && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Requested token cell: {request.requestedTokenCell.q}, {request.requestedTokenCell.r}</Text>}
                        {request.status === 'pending'
                          ? <View style={{ flexDirection: 'row', marginTop: 5 }}><SmallButton label="ACCEPT REQUEST" testID={`multiplayer-request-accept-${request.id}`} active onPress={() => m.resolveRequest(request.id, true)} /><SmallButton label="DECLINE" testID={`multiplayer-request-decline-${request.id}`} destructive onPress={() => m.resolveRequest(request.id, false)} /></View>
                          : <Text style={{ color: request.status === 'approved' ? c.primary : c.destructive, fontSize: 9, marginTop: 4 }}>{request.status.toUpperCase()} · Resolve approved actions in the Combat screen.</Text>}
                      </View>
                    )) : <Text style={{ color: c.mutedForeground, fontSize: 9 }}>No player requests yet.</Text>}
                  </Section>
                )}

                {m.role === 'player' && m.requests.length > 0 && (
                  <Section title="YOUR REQUESTS">
                    {m.requests.slice(-8).reverse().map(request => <Text key={request.id} style={{ color: request.status === 'declined' ? c.destructive : c.foreground, fontSize: 9 }}>{request.summary} · {request.status.toUpperCase()}</Text>)}
                  </Section>
                )}
              </>
            )}
            {!!m.error && <Text testID="multiplayer-error" style={{ color: c.destructive, fontSize: 10, marginTop: 9 }}>{m.error}</Text>}
            {!!notice && <Text testID="multiplayer-notice" style={{ color: c.primary, fontSize: 10, marginTop: 9 }}>{notice}</Text>}
            <Text style={{ color: c.mutedForeground, fontSize: 8, lineHeight: 12, marginTop: 10 }}>Peer traffic uses encrypted WebRTC. Public Nostr relays help exchange connection metadata; they do not host campaign state. Room links grant access to anyone who has them. Local play and saves remain available when no session is connected.</Text>
          </ScrollView>
        </View>
      </View>
      <Modal visible={!!assignPeer} transparent animationType="fade" onRequestClose={() => setAssignPeerId(null)}>
        <View style={{ flex: 1, backgroundColor: '#000C', justifyContent: 'center', padding: 14 }}>
          {assignPeer ? (
            <View testID="multiplayer-assign-modal" style={{ maxHeight: '88%', borderWidth: 1, borderColor: c.primary, borderRadius: c.radius + 2, backgroundColor: c.background, overflow: 'hidden' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.card }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1.2 }}>ASSIGN CHARACTER</Text>
                  <Text style={{ color: c.mutedForeground, fontSize: 10, marginTop: 2 }}>
                    {assignPeer.displayName}{m.assignments[assignPeer.userId] ? ` · currently ${characters.find(item => item.id === m.assignments[assignPeer.userId])?.name ?? 'unknown'}` : ' · unassigned'}
                  </Text>
                </View>
                <TouchableOpacity testID="multiplayer-assign-close" accessibilityLabel="Close assignment" onPress={() => setAssignPeerId(null)} style={{ padding: 5 }}>
                  <Feather name="x" size={20} color={c.mutedForeground} />
                </TouchableOpacity>
              </View>
              <View style={{ padding: 10, gap: 6 }}>
                <TextInput testID="multiplayer-assign-search" value={assignQuery} onChangeText={setAssignQuery} placeholder="Search player characters" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                {m.assignments[assignPeer.userId] ? (
                  <SmallButton label="UNASSIGN PLAYER" testID="multiplayer-unassign" destructive onPress={() => { m.assignCharacter(assignPeer.userId, null); setAssignPeerId(null); }} />
                ) : null}
              </View>
              <ScrollView contentContainerStyle={{ padding: 10, paddingTop: 0, gap: 6 }}>
                {visibleCharacters.length ? visibleCharacters.map(character => {
                  const holder = assignedPlayerName(character.id);
                  const mine = m.assignments[assignPeer.userId] === character.id;
                  return (
                    <TouchableOpacity
                      key={character.id}
                      accessibilityRole="button"
                      testID={`multiplayer-assign-${assignPeer.userId}-${character.id}`}
                      onPress={() => { m.assignCharacter(assignPeer.userId, character.id); setAssignPeerId(null); }}
                      style={{ padding: 10, borderWidth: 1, borderColor: mine ? c.primary : c.border, borderRadius: c.radius, backgroundColor: mine ? `${c.primary}18` : c.card }}
                    >
                      <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>{character.name}</Text>
                      <Text style={{ color: c.mutedForeground, fontSize: 9, marginTop: 2 }}>
                        {character.type === 'npc' ? 'NPC' : 'CHARACTER'} · HP {character.currentHp}/{character.maxHp}{holder && !mine ? ` · played by ${holder} (will be reassigned)` : mine ? ' · assigned' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                }) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>No player characters match.</Text>}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}
