import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import Fo3LobbyCard from '@/components/Fo3LobbyCard';
import { useMultiplayer } from '@/context/MultiplayerContext';
import { SpeakingIndicator } from '@/components/PlayerNameplate';
import { normalizePassphrase } from '@/data/discordSession';
import { AppTourTarget } from '@/components/AppTourTarget';

function statusLabel(status: string, peerCount: number) {
  if (status === 'hosting') return `HOSTING · ${peerCount} PEER${peerCount === 1 ? '' : 'S'}`;
  if (status === 'connected') return `CONNECTED · ${peerCount} PEER${peerCount === 1 ? '' : 'S'}`;
  if (status === 'joining') return 'CONNECTING';
  if (status === 'error') return 'CONNECTION ERROR';
  return 'OFFLINE';
}

export function MultiplayerStatusPill({
  compact = false,
  onPress,
}: {
  compact?: boolean;
  onPress?: () => void;
}) {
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
      onPress={onPress ?? multiplayer.openLobby}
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

function SmallButton({ label, onPress, testID, active = false, destructive = false, fullWidth = false, disabled = false }: {
  label: string; onPress: () => void; testID?: string; active?: boolean; destructive?: boolean; fullWidth?: boolean; disabled?: boolean;
}) {
  const c = useColors();
  const color = destructive ? c.destructive : active ? c.primary : c.foreground;
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{ paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderColor: active ? c.primary : c.border, borderRadius: 6, backgroundColor: active ? `${c.primary}18` : c.card, marginRight: fullWidth ? 0 : 5, marginBottom: 5, opacity: disabled ? 0.45 : 1, ...(fullWidth ? { alignItems: 'center' as const, width: '100%' as const } : {}) }}
    >
      <Text style={{ color, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.4 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Section({ title, children, tourTargetId }: { title: string; children: React.ReactNode; tourTargetId?: string }) {
  const c = useColors();
  return (
    <View style={{ padding: 10, borderWidth: 1, borderColor: c.border, borderRadius: c.radius, marginTop: 9, gap: 6 }}>
      {tourTargetId ? (
        <AppTourTarget id={tourTargetId}>
          <Text style={{ color: c.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>{title}</Text>
        </AppTourTarget>
      ) : (
        <Text style={{ color: c.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>{title}</Text>
      )}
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
  const [showSelfAssign, setShowSelfAssign] = useState(false);
  const [selfAssignQuery, setSelfAssignQuery] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [dmComments, setDmComments] = useState<Record<string, string>>({});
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
  const assignedCharacterIds = useMemo(() => new Set(Object.values(m.assignments)), [m.assignments]);
  const visibleSelfAssignCharacters = useMemo(() => {
    const query = selfAssignQuery.trim().toLowerCase();
    return playerCharacters.filter(character => !assignedCharacterIds.has(character.id)
      && (!query || character.name.toLowerCase().includes(query)));
  }, [playerCharacters, assignedCharacterIds, selfAssignQuery]);
  const connectedPlayers = useMemo(
    () => m.peers.filter(peer => !peer.roles.includes('admin')),
    [m.peers],
  );
  const waitingCampaignCopies = connectedPlayers.filter(peer =>
    m.playerCampaignCopyStatuses[peer.userId] !== 'received');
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
        await pipBoyDialog.prompt('Copy this session invite', undefined, text, { confirmLabel: 'DONE' });
      }
    } catch {
      await pipBoyDialog.prompt('Copy this session invite', undefined, text, { confirmLabel: 'DONE' });
    }
  };

  const requestAction = () => run(async () => {
    await m.sendDMMessage(requestMessage);
    setRequestMessage('');
    setNotice('Message sent privately to the DM.');
  });

  const resolveDMMessage = (messageId: string, status: 'confirmed' | 'denied') => {
    m.respondToDMMessage(messageId, status, dmComments[messageId] ?? '');
    setDmComments(current => ({ ...current, [messageId]: '' }));
  };

  if (!m.available) {
    return (
      <View testID="multiplayer-unavailable" style={{ flex: 1, backgroundColor: c.background, padding: 24, paddingTop: Platform.OS === 'web' ? 67 : insets.top + 24 }}>
        <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 14, letterSpacing: 1.3 }}>MULTIPLAYER LOBBY</Text>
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
              <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1.3 }}>MULTIPLAYER LOBBY</Text>
              <Text testID="multiplayer-status-line" style={{ color: m.status === 'error' ? c.destructive : c.mutedForeground, fontSize: 9, marginTop: 3 }}>
                {statusLabel(m.status, m.peers.length)}{m.discordActivity ? ' · DISCORD ACTIVITY' : ''}
              </Text>
            </View>
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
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
                    <SmallButton
                      label="INVITE PARTY"
                      testID="discord-invite-party"
                      active
                      fullWidth
                      onPress={() => void run(async () => {
                        await m.openDiscordInvite();
                        setNotice('Discord invite dialog opened.');
                      })}
                    />
                  </>
                ) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>Starting Discord Activity connection…</Text>}
                {m.discordActivityError ? (
                  <Text testID="discord-activity-error" style={{ color: c.destructive, fontSize: 10, lineHeight: 15 }}>
                    {m.discordActivityError}
                  </Text>
                ) : null}
              </Section>
            )}

            <Fo3LobbyCard />

            {!m.role && m.discordActivity && m.discordReady && (
              <Section title="DISCORD SESSION">
                <Text style={{ color: c.mutedForeground, fontSize: 10, lineHeight: 15 }}>
                  No passphrase needed here. The GM hosts, and players in this Activity join automatically.
                </Text>
                <SmallButton label="HOST DISCORD SESSION" testID="multiplayer-host-discord-top" active fullWidth onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.hostSession(nameInput || undefined)); }} />
                <SmallButton label="JOIN / RECONNECT AS PLAYER" testID="multiplayer-join-discord" fullWidth onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.joinDiscordActivity(nameInput || undefined)); }} />
              </Section>
            )}

            {!m.role ? (
              <>
                <Section title="START A SESSION" tourTargetId="multiplayer.session-setup">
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
                  <Text style={{ color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.8, marginTop: 8 }}>PLAYER: JOIN WITH THE GM’S PASSPHRASE</Text>
                  <TextInput testID="multiplayer-room-code" value={roomInput} onChangeText={setRoomInput} autoCapitalize="none" autoCorrect={false} placeholder="Passphrase" placeholderTextColor={c.mutedForeground} style={displayFieldStyle(c)} />
                  <SmallButton label="JOIN AS PLAYER" testID="multiplayer-join" active fullWidth onPress={() => { if (nameInput.trim()) m.setDisplayName(nameInput); void run(() => m.joinSession(roomInput, nameInput || undefined)); }} />
                  <Text style={{ color: c.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                    Passphrases ignore capitals and extra spaces. Players can choose an unassigned character from the roster; with restrictions on, their choice is sent privately to the GM. Anyone with the passphrase can join, so share it only with your table.
                  </Text>
                </Section>
                {m.status === 'joining' && <Text style={{ color: c.mutedForeground, fontSize: 10, marginTop: 8 }}>Connecting to the peer-to-peer room…</Text>}
              </>
            ) : (
              <>
                <Section title={m.role === 'host' ? 'GM HOST CONTROLS' : 'SESSION CONNECTION'}
                  tourTargetId={m.role === 'host' ? 'multiplayer.host-controls' : undefined}>
                  <Text style={{ color: c.foreground, fontSize: 10 }}>{m.role === 'host' ? 'Your local campaign is authoritative. Player messages are private to you and the player who sent them.' : 'The GM is authoritative. Your local campaign remains unchanged.'}</Text>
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
                  {m.role === 'host' && (
                    <View testID="multiplayer-campaign-push-controls" style={{ marginTop: 4 }}>
                      <SmallButton
                        label="PUSH CAMPAIGN FILES"
                        testID="multiplayer-push-campaign"
                        active
                        disabled={connectedPlayers.length === 0}
                        onPress={() => void run(async () => {
                          await m.pushCampaignCopy();
                          setNotice('Campaign files sent to connected players.');
                        })}
                      />
                      <Text testID="multiplayer-campaign-push-status" style={{ color: waitingCampaignCopies.length ? c.primary : c.mutedForeground, fontSize: 9, lineHeight: 13 }}>
                        {connectedPlayers.length === 0
                          ? 'No players are connected.'
                          : waitingCampaignCopies.length
                            ? `${waitingCampaignCopies.length} player${waitingCampaignCopies.length === 1 ? '' : 's'} waiting for campaign files. Push to send or retry.`
                            : 'All connected players have received the campaign.'}
                      </Text>
                    </View>
                  )}
                  {m.role === 'player' && m.restrictPlayers && <Text testID="multiplayer-restricted-note" style={{ color: c.primary, fontSize: 9 }}>The GM has restricted players to their assigned character and turn.</Text>}
                  {m.discordActivity && m.voiceUnavailable && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Discord voice speaking indicators are unavailable until the Activity is granted voice access.</Text>}
                  <SmallButton label="LEAVE SESSION" testID="multiplayer-leave" destructive onPress={() => void run(m.leaveSession)} />
                </Section>

                <Section title={`PARTY ROSTER · ${m.peers.length + 1}`} tourTargetId="multiplayer.party-roster">
                  <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 5, borderBottomWidth: 1, borderBottomColor: c.border }}>
                    <Text style={{ flex: 1, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>SESSION PLAYER</Text>
                    <Text style={{ flex: 1, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>PLAYER CHARACTER</Text>
                    <Text style={{ width: 62, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>STATUS</Text>
                  </View>
                  <View testID="multiplayer-roster-gm" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontSize: 10 }}>{m.displayName || 'You'} · {m.role === 'host' ? 'GM' : 'YOU'}</Text>
                    {m.role === 'host' ? (
                      <Text style={{ flex: 1, color: c.mutedForeground, fontSize: 9 }}>Session host</Text>
                    ) : m.selfUserId && m.assignments[m.selfUserId] ? (
                      <Text testID="multiplayer-self-assigned-character" numberOfLines={1} style={{ flex: 1, color: c.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>
                        {playerCharacters.find(character => character.id === m.assignments[m.selfUserId!])?.name ?? 'Assigned character'}
                      </Text>
                    ) : m.role === 'player' ? (
                      <TouchableOpacity
                        testID="multiplayer-self-assign-picker"
                        accessibilityRole="button"
                        accessibilityLabel={!m.replicaStatus.campaignCopy ? 'Campaign copy is not ready' : m.restrictPlayers ? 'Request an unassigned player character' : 'Choose an unassigned player character'}
                        disabled={!m.replicaStatus.campaignCopy}
                        onPress={() => { setSelfAssignQuery(''); setShowSelfAssign(true); }}
                        style={{ flex: 1, minHeight: 34, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: c.border, borderRadius: 6, backgroundColor: c.card, opacity: m.replicaStatus.campaignCopy ? 1 : 0.55 }}
                      >
                        <Text numberOfLines={1} style={{ color: m.replicaStatus.campaignCopy ? c.foreground : c.mutedForeground, fontSize: 9 }}>
                          {!m.replicaStatus.campaignCopy ? m.replicaStatus.error ? 'Campaign unavailable' : 'Waiting for campaign' : m.restrictPlayers ? 'Request character' : 'Choose character'}
                        </Text>
                      </TouchableOpacity>
                    ) : <Text style={{ flex: 1, color: c.mutedForeground, fontSize: 9 }}>—</Text>}
                    <Text
                      testID={m.role === 'player' ? 'multiplayer-self-campaign-status' : 'multiplayer-host-campaign-status'}
                      style={{ width: 62, color: m.role === 'player' && m.replicaStatus.error ? c.destructive : m.role === 'player' && m.replicaStatus.campaignCopy ? c.primary : c.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold', textAlign: 'right' }}
                    >
                      {m.role === 'host' ? 'HOST' : m.replicaStatus.campaignCopy ? 'RECEIVED' : m.replicaStatus.error ? 'ERROR' : 'WAITING'}
                    </Text>
                  </View>
                  {m.peers.map(peer => {
                    const assignedCharacter = playerCharacters.find(item => item.id === m.assignments[peer.userId]);
                    const canAssign = m.role === 'host' && !peer.roles.includes('admin');
                    const otherAssignedCharacter = playerCharacters.find(item =>
                      item.id !== assignedCharacter?.id && Object.values(m.assignments).includes(item.id));
                    const canTrade = !!assignedCharacter && !peer.roles.includes('admin')
                      && (m.role === 'player'
                        ? !!m.assignedCharacter && assignedCharacter.id !== m.assignedCharacter.id
                        : !!otherAssignedCharacter);
                    const speaking = !!m.playerForCharacter(m.assignments[peer.userId])?.speaking;
                    const peerCopyStatus = peer.roles.includes('admin')
                      ? 'HOST'
                      : m.role === 'host' ? m.playerCampaignCopyStatuses[peer.userId] ?? 'waiting' : '—';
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
                      <Text
                        testID={`multiplayer-peer-campaign-status-${peer.userId}`}
                        style={{
                          width: 62,
                          color: peerCopyStatus === 'received' ? c.primary : peerCopyStatus === 'error' ? c.destructive : c.mutedForeground,
                          fontSize: 8,
                          fontFamily: 'Inter_700Bold',
                          textAlign: 'right',
                        }}
                      >
                        {peerCopyStatus.toUpperCase()}
                      </Text>
                      {canTrade ? (
                        <TouchableOpacity
                          testID={`multiplayer-trade-${peer.userId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Trade with ${assignedCharacter?.name ?? peer.displayName}`}
                          onPress={() => {
                            if (!assignedCharacter) return;
                            if (m.role === 'player') void m.requestPlayerTrade(assignedCharacter.id);
                            else if (otherAssignedCharacter) m.openPlayerTrade(otherAssignedCharacter.id, assignedCharacter.id);
                          }}
                          style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: c.primary, borderRadius: 6, backgroundColor: c.card }}
                        >
                          <Text style={{ color: c.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>TRADE</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    );
                  })}
                  {m.peers.length === 0 && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>No other players have joined yet.</Text>}
                  {m.role === 'player' && m.intentResult && (
                    <Text testID="multiplayer-roster-intent-result" style={{ color: m.intentResult.ok ? c.primary : c.destructive, fontSize: 9, marginTop: 4 }}>
                      {m.intentResult.message}
                    </Text>
                  )}
                </Section>

                {m.role === 'host' && m.snapshot && (
                  <Section title={`LIVE CAMPAIGN SNAPSHOT · ${m.snapshot.campaignName}`} tourTargetId="multiplayer.live-snapshot">
                    <Text style={{ color: c.foreground, fontSize: 10 }}>Round {m.snapshot.round} · {m.snapshot.activeMapName}{m.snapshot.combatActive ? ' · Combat active' : ''}</Text>
                    {m.snapshot.characters.slice(0, 12).map(character => (
                      <Text key={character.id} style={{ color: c.foreground, fontSize: 9 }}>
                        {character.name} · HP {character.currentHp}/{character.maxHp} · AP {character.currentAP}/{character.maxAP} · RAD {character.accumulatedRadiation}
                        {character.injuries.some(injury => injury.isActive) ? ` · Injuries: ${character.injuries.filter(injury => injury.isActive).map(injury => `${injury.location} ${injury.severity}`).join(', ')}` : ''}
                      </Text>
                    ))}
                    {m.snapshot.initiative.slice(0, 12).map(entry => (
                      <Text key={entry.id} style={{ color: entry.isActive ? c.primary : c.foreground, fontSize: 9 }}>
                        {entry.isActive ? '▶ ' : '· '}{entry.name} · initiative {entry.initiative} · AP {entry.currentAP}/{entry.maxAP} · HP {entry.currentHp}/{entry.maxHp}
                      </Text>
                    ))}
                    {!!m.snapshot.tokens.length && (
                      <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
                        Token positions: {m.snapshot.tokens.slice(0, 24).map(token => `${m.snapshot!.characters.find(character => character.id === token.characterId)?.name ?? token.characterId} (${token.q}, ${token.r}) facing ${token.facing}°`).join(' · ')}
                      </Text>
                    )}
                    {m.snapshot.activeRadioTrack && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Vault Radio: {m.snapshot.activeRadioTrack.title} · {m.snapshot.activeRadioTrack.artist}</Text>}
                    {m.snapshot.combatLog.slice(-8).map(entry => (
                      <Text key={entry.id} style={{ color: c.mutedForeground, fontSize: 8 }}>{entry.text}</Text>
                    ))}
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
                    <Section title="COMBAT VISUALIZER" tourTargetId="multiplayer.combat-visualizer">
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
                      <Section title="LIVE CAMPAIGN SNAPSHOT" tourTargetId="multiplayer.live-snapshot">
                        <Text style={{ color: c.foreground, fontSize: 10 }}>{m.snapshot.campaignName} · Round {m.snapshot.round}{m.snapshot.combatActive ? ' · COMBAT ACTIVE' : ''}</Text>
                        <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
                          {m.snapshot.activeMapName} · {m.snapshot.characters.length} combatants · {m.snapshot.tokens.length} token positions · {m.snapshot.combatLog.length} recent log entries
                        </Text>
                        <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Vault Radio: {m.snapshot.activeRadioTrack?.title ?? 'No track playing'}</Text>
                      </Section>
                    )}
                    <Section title="PRIVATE MESSAGES TO THE DM">
                      <TextInput
                        testID="multiplayer-request-message"
                        accessibilityLabel="Message to the DM"
                        accessibilityHint="Only the DM and you can see this conversation."
                        value={requestMessage}
                        onChangeText={setRequestMessage}
                        placeholder="Write a message to your DM"
                        placeholderTextColor={c.mutedForeground}
                        multiline
                        maxLength={3000}
                        style={{ ...displayFieldStyle(c), minHeight: 82, textAlignVertical: 'top' }}
                      />
                      <SmallButton label="SEND MESSAGE" testID="multiplayer-send-request" active disabled={!requestMessage.trim()} onPress={() => void requestAction()} />
                      {m.dmMessages.length > 0 && (
                        <View testID="multiplayer-private-message-history" style={{ gap: 7, marginTop: 5 }}>
                          <Text style={{ color: c.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>YOUR CONVERSATION</Text>
                          {m.dmMessages.slice(-30).map(message => (
                            <View key={message.id} testID={`multiplayer-player-message-${message.id}`} style={{ padding: 9, borderRadius: 7, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
                              <Text style={{ color: c.foreground, fontSize: 10 }}>{message.message}</Text>
                              <Text style={{ color: message.status === 'denied' ? c.destructive : message.status === 'confirmed' ? c.primary : c.mutedForeground, fontSize: 9, marginTop: 4 }}>
                                {message.status === 'pending' ? 'Waiting for the DM' : message.status === 'confirmed' ? 'Confirmed by the DM' : 'Denied by the DM'}
                              </Text>
                              {!!message.dmComment && <Text style={{ color: c.mutedForeground, fontSize: 9, marginTop: 3 }}>DM: {message.dmComment}</Text>}
                            </View>
                          ))}
                        </View>
                      )}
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
                  <Section title={`PLAYER MESSAGES · ${m.dmMessages.filter(message => message.status === 'pending').length} PENDING`}>
                    {m.dmMessages.length ? m.dmMessages.slice().reverse().map(message => (
                      <View key={message.id} testID={`multiplayer-request-${message.id}`} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 8, gap: 5 }}>
                        <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                          {message.playerName ?? m.peers.find(peer => peer.peerId === message.fromPeerId)?.displayName ?? 'Player'}
                        </Text>
                        <Text style={{ color: c.foreground, fontSize: 10 }}>{message.message}</Text>
                        {message.status === 'pending' ? (
                          <>
                            <TextInput
                              testID={`multiplayer-message-comment-${message.id}`}
                              accessibilityLabel="Optional comment to the player"
                              value={dmComments[message.id] ?? ''}
                              onChangeText={value => setDmComments(current => ({ ...current, [message.id]: value }))}
                              placeholder="Optional comment to the player"
                              placeholderTextColor={c.mutedForeground}
                              multiline
                              maxLength={1000}
                              style={{ ...displayFieldStyle(c), minHeight: 52, textAlignVertical: 'top' }}
                            />
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                              <SmallButton label="CONFIRM" testID={`multiplayer-request-accept-${message.id}`} active onPress={() => resolveDMMessage(message.id, 'confirmed')} />
                              <SmallButton label="DENY" testID={`multiplayer-request-decline-${message.id}`} destructive onPress={() => resolveDMMessage(message.id, 'denied')} />
                            </View>
                          </>
                        ) : (
                          <>
                            <Text style={{ color: message.status === 'confirmed' ? c.primary : c.destructive, fontSize: 9 }}>
                              {message.status === 'confirmed' ? 'CONFIRMED' : 'DENIED'}
                            </Text>
                            {!!message.dmComment && <Text style={{ color: c.mutedForeground, fontSize: 9 }}>Comment: {message.dmComment}</Text>}
                          </>
                        )}
                      </View>
                    )) : <Text style={{ color: c.mutedForeground, fontSize: 9 }}>No player messages yet.</Text>}
                  </Section>
                )}
              </>
            )}
            {!!m.error && <Text testID="multiplayer-error" style={{ color: c.destructive, fontSize: 10, marginTop: 9 }}>{m.error}</Text>}
            {!!notice && <Text testID="multiplayer-notice" style={{ color: c.primary, fontSize: 10, marginTop: 9 }}>{notice}</Text>}
            <Text style={{ color: c.mutedForeground, fontSize: 8, lineHeight: 12, marginTop: 10 }}>Peer traffic uses encrypted WebRTC. Public Nostr relays help exchange connection metadata; they do not host campaign state. Room links grant access to anyone who has them. Local play and saves remain available when no session is connected.</Text>
          </ScrollView>
          </KeyboardAvoidingView>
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
      <Modal visible={showSelfAssign && m.role === 'player'} transparent animationType="fade" onRequestClose={() => setShowSelfAssign(false)}>
        <View style={{ flex: 1, backgroundColor: '#000C', justifyContent: 'center', padding: 14 }}>
          <View testID="multiplayer-self-assign-modal" style={{ maxHeight: '88%', borderWidth: 1, borderColor: c.primary, borderRadius: c.radius + 2, backgroundColor: c.background, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.card }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1.2 }}>
                  {m.restrictPlayers ? 'REQUEST CHARACTER' : 'CHOOSE CHARACTER'}
                </Text>
                <Text style={{ color: c.mutedForeground, fontSize: 10, marginTop: 2 }}>
                  {m.restrictPlayers ? 'The GM will receive a private assignment request.' : 'You will be assigned immediately if the character is still available.'}
                </Text>
              </View>
              <TouchableOpacity testID="multiplayer-self-assign-close" accessibilityLabel="Close character selection" onPress={() => setShowSelfAssign(false)} style={{ padding: 5 }}>
                <Feather name="x" size={20} color={c.mutedForeground} />
              </TouchableOpacity>
            </View>
            <View style={{ padding: 10, gap: 6 }}>
              <TextInput
                testID="multiplayer-self-assign-search"
                value={selfAssignQuery}
                onChangeText={setSelfAssignQuery}
                placeholder="Search unassigned player characters"
                placeholderTextColor={c.mutedForeground}
                style={displayFieldStyle(c)}
              />
            </View>
            <ScrollView contentContainerStyle={{ padding: 10, paddingTop: 0, gap: 6 }}>
              {visibleSelfAssignCharacters.length ? visibleSelfAssignCharacters.map(character => (
                <TouchableOpacity
                  key={character.id}
                  accessibilityRole="button"
                  testID={`multiplayer-self-assign-${character.id}`}
                  onPress={() => void run(async () => {
                    if (m.restrictPlayers) {
                      await m.sendDMMessage(`${m.displayName || 'Player'} is requesting to be assigned to ${character.name}.`);
                      setNotice(`Assignment request for ${character.name} sent privately to the DM.`);
                    } else {
                      await m.requestCharacterAssignment(character.id);
                      setNotice(`Assignment request for ${character.name} sent to the host.`);
                    }
                    setShowSelfAssign(false);
                  })}
                  style={{ padding: 10, borderWidth: 1, borderColor: c.border, borderRadius: c.radius, backgroundColor: c.card }}
                >
                  <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>{character.name}</Text>
                  <Text style={{ color: c.mutedForeground, fontSize: 9, marginTop: 2 }}>
                    CHARACTER · HP {character.currentHp}/{character.maxHp}{character.race ? ` · ${character.race}` : ''}
                  </Text>
                </TouchableOpacity>
              )) : <Text style={{ color: c.mutedForeground, fontSize: 10 }}>No unassigned player characters are available.</Text>}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
