/** Public relays that no longer answer; keep them out so console logs stay clean. */
export const DEAD_RELAY_HOSTS = ['soloco.nl', 'masize.com'] as const;
const RELAY_COUNT = 5;

export function isDeadRelay(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return DEAD_RELAY_HOSTS.some(dead => host === dead || host.endsWith(`.${dead}`));
  } catch {
    return true;
  }
}

/** Every client uses the same ordered list, so host and players always share relays. */
export function selectRelayUrls(defaults: readonly string[]): string[] {
  return defaults.filter(url => !isDeadRelay(url)).slice(0, RELAY_COUNT);
}
