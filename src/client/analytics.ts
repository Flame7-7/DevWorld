import { analyticsPath, type AnalyticsConfig, type AnalyticsEvent } from '../shared/analytics.ts';

type Send = (event: AnalyticsEvent, kind: string) => void;
type Plausible = ((event: string, options: object) => void) & { q?: unknown[][]; o?: object; init?: (settings: object) => void };
type Providers = Window & { plausible?: Plausible; umami?: { track: (callback: (defaults: object) => object) => void | Promise<void> } };
let loading: Promise<Send | null> | undefined;

async function tracker(): Promise<Send | null> {
  if (navigator.doNotTrack === '1') return null;
  try {
    const response = await fetch('/api/analytics');
    if (!response.ok || response.status === 204) return null;
    const config: AnalyticsConfig = await response.json();
    const providers = window as Providers;
    const script = document.createElement('script');
    script.src = config.script;
    script.async = true;
    if (config.provider === 'umami') {
      script.dataset.websiteId = config.websiteId;
      script.dataset.autoTrack = 'false';
      script.dataset.excludeSearch = 'true';
      script.dataset.excludeHash = 'true';
    } else {
      const stub: Plausible = (...args) => (stub.q ??= []).push(args);
      stub.init = settings => { stub.o = settings; };
      providers.plausible ??= stub;
      providers.plausible.init?.({ autoCapturePageviews: false });
    }
    const loaded = await new Promise<boolean>(resolve => {
      const timer = window.setTimeout(() => resolve(false), 5000);
      const settled = (ok: boolean) => { window.clearTimeout(timer); resolve(ok); };
      script.onload = () => settled(true);
      script.onerror = () => settled(false);
      document.head.append(script);
    });
    if (!loaded) return null;
    return (name, kind) => {
      const path = analyticsPath(location.pathname);
      if (config.provider === 'umami') {
        void Promise.resolve(providers.umami?.track(payload => ({ ...payload, name, url: path, referrer: '', data: { kind } }))).catch(() => {});
      } else providers.plausible?.(name, { url: new URL(path, location.origin).href, props: { kind } });
    };
  } catch { return null; }
}

export function track(event: AnalyticsEvent, kind: string) {
  loading ??= tracker();
  void loading.then(send => send?.(event, kind)).catch(() => {});
}
