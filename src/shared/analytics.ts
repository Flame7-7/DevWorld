export type AnalyticsEvent = 'room_created' | 'share_clicked' | 'export_clicked';
export type AnalyticsConfig = { provider: 'plausible'; script: string } | { provider: 'umami'; script: string; websiteId: string };

export function analyticsConfig(env: Record<string, string | undefined>): AnalyticsConfig | null {
  const provider = env.DEVWORLD_ANALYTICS_PROVIDER?.trim().toLowerCase();
  const script = env.DEVWORLD_ANALYTICS_SCRIPT_URL?.trim();
  if (!script || (provider !== 'plausible' && provider !== 'umami')) return null;
  try {
    const url = new URL(script);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!(url.protocol === 'https:' || local && url.protocol === 'http:') || url.username || url.password) return null;
    if (provider === 'plausible') return { provider, script: url.href };
    const websiteId = env.DEVWORLD_UMAMI_WEBSITE_ID?.trim();
    return websiteId && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(websiteId) ? { provider, script: url.href, websiteId } : null;
  } catch { return null; }
}

export function analyticsPath(path: string) {
  if (path.startsWith('/u/')) return '/u/:user';
  if (path.startsWith('/room/')) return '/room/:id';
  return path === '/city' ? '/city' : '/';
}
