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
