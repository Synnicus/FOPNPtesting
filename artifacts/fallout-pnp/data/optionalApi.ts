/**
 * Returns an explicitly configured optional API origin, except when the app is
 * running as a standalone Cloudflare Workers static deployment.
 */
export function optionalApiBase(): string | null {
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
  if (!domain) return null;

  if (typeof window !== 'undefined' && isCloudflareWorkersHost(window.location.hostname)) {
    return null;
  }

  const value = domain.match(/^https?:\/\//i) ? domain : `https://${domain}`;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function isCloudflareWorkersHost(hostname: string): boolean {
  return /\.workers\.dev$/i.test(hostname);
}

export function optionalApiDomain(): string | null {
  const base = optionalApiBase();
  if (!base) return null;
  try {
    return new URL(base).host;
  } catch {
    return null;
  }
}
