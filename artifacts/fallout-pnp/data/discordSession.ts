/** Discord Activity detection helpers with a strict browser/native boundary. */
export interface DiscordActivityContext {
  isActivityFrame: boolean;
  frameId: string | null;
  instanceId: string | null;
}

export function detectDiscordActivityContext(input: {
  platform: string;
  search: string;
  isIframe: boolean;
}): DiscordActivityContext {
  if (input.platform !== 'web' || !input.isIframe) {
    return { isActivityFrame: false, frameId: null, instanceId: null };
  }
  const params = new URLSearchParams(input.search.startsWith('?') ? input.search : `?${input.search}`);
  const frameId = params.get('frame_id')?.trim() || null;
  const instanceId = params.get('instance_id')?.trim() || null;
  return {
    isActivityFrame: Boolean(frameId && instanceId),
    frameId,
    instanceId,
  };
}

/** Do not import or initialize the Discord SDK unless both signals are present. */
export function shouldInitializeDiscordSdk(input: {
  platform: string;
  search: string;
  isIframe: boolean;
  clientId?: string | null;
}): boolean {
  return Boolean(input.clientId?.trim())
    && detectDiscordActivityContext(input).isActivityFrame;
}

export function makeDiscordRoomId(instanceId: string): string {
  return `activity-${instanceId.trim()}`;
}

export function normalizeRoomCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
}

export interface ParsedSessionInvite {
  roomId: string;
  password: string;
  kind: 'discord' | 'manual';
}

/** Validate the GM's self-certifying Trystero room ID and derive its room password. */
export function parseSessionInvite(value: string): ParsedSessionInvite | null {
  const separator = value.lastIndexOf('~');
  if (separator < 1) return null;
  const roomId = value.slice(0, separator);
  const hostUserId = value.slice(separator + 1);
  if (!/^[A-Za-z0-9]{22}$/.test(hostUserId)) return null;
  if (roomId.startsWith('manual-')) {
    const password = roomId.slice('manual-'.length);
    return password.length === 14 && normalizeRoomCode(password) === password
      ? { roomId: value, password, kind: 'manual' }
      : null;
  }
  if (roomId.startsWith('activity-')) {
    const password = roomId.slice('activity-'.length);
    return /^[A-Za-z0-9_-]{1,128}$/.test(password)
      ? { roomId: value, password, kind: 'discord' }
      : null;
  }
  return null;
}

/** Generate a high-entropy shareable room code; never use Math.random for access codes. */
export function createRoomCode(cryptoApi: Pick<Crypto, 'getRandomValues'>): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const random = new Uint8Array(14);
  cryptoApi.getRandomValues(random);
  return Array.from(random, byte => alphabet[byte % alphabet.length]).join('');
}

export function makeRoomShareUrl(currentUrl: string, roomCode: string): string {
  const url = new URL(currentUrl);
  const code = roomCode.includes('~')
    ? roomCode.replace(/[^A-Za-z0-9_~.-]/g, '').slice(0, 192)
    : normalizeRoomCode(roomCode);
  url.searchParams.set('room', code);
  return url.toString();
}

// ─── Passphrase sessions ──────────────────────────────────────────────────────
export const MIN_PASSPHRASE_LENGTH = 4;
export const MAX_PASSPHRASE_LENGTH = 64;

/** Case-, spacing- and accent-insensitive form so "Vault-13" and " vault-13 " match. */
export function normalizePassphrase(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MAX_PASSPHRASE_LENGTH);
}

export function isValidPassphrase(value: string): boolean {
  return normalizePassphrase(value).length >= MIN_PASSPHRASE_LENGTH;
}

/** A passphrase is anything that is not a legacy signed room code or invite link. */
export function looksLikeLegacyInvite(value: string): boolean {
  const text = value.trim();
  return /^https?:\/\//i.test(text) || /~[A-Za-z0-9]{22}$/.test(text);
}

export interface PassphraseRoom {
  /** Room name the GM signs with the roles plugin; players append "~<hostUserId>". */
  roomName: string;
  /** Unsigned discovery room where the GM announces its signed room ID. */
  lobbyName: string;
  password: string;
}

async function sha256Hex(text: string, cryptoApi: Pick<Crypto, 'subtle'>): Promise<string> {
  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Deterministically derive every Trystero identifier from the normalized passphrase. */
export async function derivePassphraseRoom(
  passphrase: string,
  cryptoApi: Pick<Crypto, 'subtle'> = globalThis.crypto,
): Promise<PassphraseRoom> {
  const normalized = normalizePassphrase(passphrase);
  if (normalized.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const [room, lobby, password] = await Promise.all([
    sha256Hex(`fallout-pnp:room:${normalized}`, cryptoApi),
    sha256Hex(`fallout-pnp:lobby:${normalized}`, cryptoApi),
    sha256Hex(`fallout-pnp:password:${normalized}`, cryptoApi),
  ]);
  return { roomName: `pp-${room.slice(0, 32)}`, lobbyName: `pl-${lobby.slice(0, 32)}`, password };
}

/** Accept only the host-signed form of this passphrase's room. */
export function isSignedPassphraseRoomId(value: unknown, roomName: string): value is string {
  if (typeof value !== 'string') return false;
  const separator = value.lastIndexOf('~');
  return separator > 0
    && value.slice(0, separator) === roomName
    && /^[A-Za-z0-9]{22}$/.test(value.slice(separator + 1));
}

export interface DiscordUrlMapping {
  prefix: string;
  target: string;
}

export type DiscordActivityCommands = Pick<
  import('@discord/embedded-app-sdk').DiscordSDK['commands'],
  'openInviteDialog' | 'setActivity'
>;

export interface DiscordActivityPresence {
  type: 0;
  details: string;
  state: string;
}

export function canUseDiscordActivityCommands(
  isActivityFrame: boolean,
  ready: boolean,
  commandsAvailable: boolean,
): boolean {
  return isActivityFrame && ready && commandsAvailable;
}

export function buildDiscordActivityPresence(campaignName: string, combatRound: number): DiscordActivityPresence {
  const details = campaignName.trim().slice(0, 128) || 'Fallout PnP';
  const round = Number.isFinite(combatRound) ? Math.max(1, Math.floor(combatRound)) : 1;
  return { type: 0, details, state: `Combat · Round ${round}` };
}

export async function openDiscordActivityInviteDialog(
  commands: DiscordActivityCommands | null,
  ready: boolean,
): Promise<void> {
  if (!commands || !ready) {
    throw new Error('Discord Activity is not ready. Wait for it to connect, then try again.');
  }
  await commands.openInviteDialog();
}

export async function publishDiscordActivityPresence(
  commands: DiscordActivityCommands,
  campaignName: string,
  combatRound: number,
): Promise<void> {
  await commands.setActivity({ activity: buildDiscordActivityPresence(campaignName, combatRound) });
}

export async function clearDiscordActivityPresence(commands: DiscordActivityCommands): Promise<void> {
  await commands.setActivity({ activity: null });
}

/**
 * Hosts a Discord Activity must reach, as the URL mappings to register in the Developer Portal
 * (Activities > URL Mappings) and pass to the SDK's patchUrlMappings. Discord's iframe CSP blocks
 * every external host that is not mapped, including the Nostr relays Trystero uses for signaling.
 */
export function buildDiscordUrlMappings(relayUrls: readonly string[], apiDomain?: string | null): DiscordUrlMapping[] {
  const hosts: string[] = [];
  for (const url of relayUrls) {
    try {
      const host = new URL(url).host.toLowerCase();
      if (host && !hosts.includes(host)) hosts.push(host);
    } catch { /* ignore malformed relay URLs */ }
  }
  const mappings = hosts.map((target, index) => ({ prefix: `/relay${index}`, target }));
  const api = apiDomain?.trim();
  if (api && !hosts.includes(api.toLowerCase())) mappings.push({ prefix: '/api-host', target: api });
  return mappings;
}
