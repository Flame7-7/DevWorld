import type { Activity } from '../shared/layout.ts';

type Event = { id: string; type: string; created_at: string; repo?: { name: string }; payload?: { distinct_size?: number; size?: number } };
type ContributionGroup = { repository: { visibility: string }; contributions: { totalCount: number; nodes: ({ occurredAt: string } | null)[] } };
const dayMs = 86_400_000;

export function currentStreak(dates: string[], now = Date.now()) {
  const days = new Set(dates.map(value => Math.floor(Date.parse(value) / dayMs)).filter(Number.isFinite));
  const today = Math.floor(now / dayMs);
  let cursor = days.has(today) ? today : today - 1;
  let length = 0;
  while (days.has(cursor--)) length++;
  return length;
}

function activityDates(dates: string[]) {
  const latest = Math.max(0, ...dates.map(value => Date.parse(value)).filter(Number.isFinite));
  return latest > 0 ? { lastActiveAt: latest, observedAt: Date.now() } : { observedAt: Date.now() };
}

export function pushActivity(events: Event[], now = Date.now()): Activity {
  const pushes = [...new Map(events.filter(event => event.type === 'PushEvent').map(event => [event.id, event])).values()];
  const counts = pushes.map(event => event.payload?.distinct_size ?? event.payload?.size);
  return { source: 'public-pushes', streak: currentStreak(pushes.map(event => event.created_at), now),
    commits: counts.every((count): count is number => typeof count === 'number') ? counts.reduce((sum, count) => sum + count, 0) : null };
}

export function githubActivity(token?: string, request = fetch) {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'DevWorld' };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function events(login: string, etag?: string) {
    const response = await request(`https://api.github.com/users/${encodeURIComponent(login)}/events/public?per_page=100`, {
      headers: { ...headers, ...(etag ? { 'If-None-Match': etag } : {}) }, signal: AbortSignal.timeout(3500),
    });
    if (response.status === 304) return { events: null, etag };
    if (!response.ok) throw new Error(`GitHub events returned ${response.status}.`);
    return { events: await response.json() as Event[], etag: response.headers.get('etag') ?? undefined };
  }

  async function summary(login: string): Promise<Activity> {
    if (token) {
      try {
        const response = await request('https://api.github.com/graphql', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(3500), body: JSON.stringify({ query: `query($login:String!){user(login:$login){contributionsCollection{commitContributionsByRepository(maxRepositories:100){repository{visibility} contributions(first:100){totalCount nodes{occurredAt}}}}}}`, variables: { login } }) });
        const json = response.ok ? await response.json() : null;
        const contributions = json?.data?.user?.contributionsCollection?.commitContributionsByRepository as ContributionGroup[] | undefined;
        if (Array.isArray(contributions) && !json.errors) {
          const visible = contributions.filter(group => group.repository.visibility === 'PUBLIC');
          const dates = visible.flatMap(group => group.contributions.nodes.flatMap(node => node?.occurredAt ?? []));
          return { source: 'calendar', commits: visible.reduce((sum, group) => sum + group.contributions.totalCount, 0),
            streak: currentStreak(dates), ...activityDates(dates) };
        }
      } catch { /* Fall back to public activity if the token lacks GraphQL access. */ }
    }
    try {
      const recent = (await events(login)).events ?? [];
      const dates = recent.filter(event => ['PushEvent', 'PullRequestEvent', 'IssuesEvent', 'CreateEvent', 'ReleaseEvent'].includes(event.type)).map(event => event.created_at);
      return { ...pushActivity(recent), ...activityDates(dates) };
    }
    catch { return { source: 'unavailable', streak: null, commits: null }; }
  }

  return { events, summary };
}
