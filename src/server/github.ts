import { cleanText, githubLogin, type GitHubProfile, type Project } from '../shared/world.ts';
import type { RoomMetrics } from '../shared/layout.ts';

type Showcase = {
  profile: GitHubProfile; projects: Project[]; metrics: Pick<RoomMetrics, 'languages' | 'stars' | 'followers' | 'joined'>;
  languageYears: Record<string, number>;
};
type GitHubUser = { login: string; name: string | null; bio: string | null; public_repos: number; followers?: number; created_at?: string };
type GitHubRepo = { name: string; private: boolean; fork: boolean; description: string | null; language: string | null; stargazers_count: number; created_at?: string };
export class GitHubError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfterSeconds?: number) { super(message); }
}

export function githubRetryAfter(headers: Headers, now = Date.now()) {
  const retry = headers.get('retry-after');
  const delay = retry && (/^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - now) / 1000);
  const reset = headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset')) * 1000 : 0;
  return Math.max(1, Math.ceil(Math.max(Number(delay) || 0, (reset - now) / 1000) || 60));
}

export function createGitHubImporter(token?: string, request = fetch, now = Date.now) {
  const cache = new Map<string, { value: Showcase; expires: number; staleUntil: number; retryAt?: number }>();
  const relationships = new Map<string, { expires: number; result: Promise<{ followers: string[]; following: string[] }> }>();
  const pending = new Map<string, Promise<Showcase>>();
  const headers: HeadersInit = { Accept: 'application/vnd.github+json', 'User-Agent': 'DevWorld' };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function get(path: string, fresh = false) {
    let response: Response;
    try {
      response = await request(`https://api.github.com${path}`, { headers, cache: fresh ? 'no-store' : 'default', signal: AbortSignal.timeout(8000) });
    } catch {
      throw new Error('GitHub is unreachable. Try again in a moment.');
    }
    if (response.status === 404) throw new GitHubError(404, 'No public GitHub profile found for that username.');
    if (response.status === 429 || response.status === 403 && (
      response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after') ||
      /rate limit/i.test(await response.text())
    )) {
      throw new GitHubError(429, 'GitHub’s rate limit was reached. Try again later.', githubRetryAfter(response.headers, now()));
    }
    if (!response.ok) throw new Error('GitHub could not return this showcase. Try again later.');
    return response.json();
  }

  async function importShowcase(value: unknown, forceFresh = false): Promise<Showcase> {
    const login = githubLogin(value);
    if (!login) throw new GitHubError(400, 'Enter a valid GitHub username.');
    const cached = cache.get(login);
    const time = now();
    if (cached && cached.expires > time) return cached.value;
    const stale = !forceFresh && cached && cached.staleUntil > time ? cached : undefined;
    if (stale?.retryAt && stale.retryAt > time) return stale.value;
    const existing = pending.get(login);
    if (existing) return stale?.value ?? existing;

    const work = (async () => {
      const user: GitHubUser = await get(`/users/${login}`);
      const repos: GitHubRepo[] = await get(`/users/${login}/repos?type=owner&sort=pushed&per_page=60`);
      const profile: GitHubProfile = {
        login: user.login, name: cleanText(user.name, 80) || user.login, bio: cleanText(user.bio, 240) || null,
        url: `https://github.com/${encodeURIComponent(user.login)}`, publicRepos: user.public_repos,
      };
      const eligible = repos.filter(repo => !repo.private && !repo.fork);
      const rankedLanguages = new Map<string, { repos: number; stars: number; year: number }>();
      for (const repo of eligible) {
        if (!repo.language) continue;
        const previous = rankedLanguages.get(repo.language) ?? { repos: 0, stars: 0, year: Infinity };
        const year = new Date(repo.created_at ?? '').getUTCFullYear();
        rankedLanguages.set(repo.language, {
          repos: previous.repos + 1, stars: previous.stars + repo.stargazers_count,
          year: Number.isFinite(year) ? Math.min(previous.year, year) : previous.year,
        });
      }
      const languages = [...rankedLanguages.entries()].sort(([a, first], [b, second]) => second.repos - first.repos || second.stars - first.stars || a.localeCompare(b)).slice(0, 3).map(([language]) => language);
      const year = new Date(user.created_at ?? '').getUTCFullYear();
      const metrics = { languages, stars: eligible.reduce((total, repo) => total + repo.stargazers_count, 0), followers: user.followers ?? 0, joined: Number.isFinite(year) ? year : null };
      const languageYears = Object.fromEntries(languages.flatMap(language => {
        const year = rankedLanguages.get(language)!.year;
        return Number.isFinite(year) ? [[language, year]] : [];
      }));
      const projects = eligible
        .sort((a, b) => b.stargazers_count - a.stargazers_count || a.name.localeCompare(b.name)).slice(0, 24)
        .map(repo => {
          const createdAt = Date.parse(repo.created_at ?? '');
          return {
            name: repo.name, description: cleanText(repo.description, 240), language: repo.language,
            stars: repo.stargazers_count, url: `${profile.url}/${encodeURIComponent(repo.name)}`,
            ...(Number.isFinite(createdAt) ? { createdAt } : {}),
          };
        });
      const showcase = { profile, projects, metrics, languageYears };
      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      const completed = now();
      cache.set(login, { value: showcase, expires: completed + 600_000, staleUntil: completed + 86_400_000 });
      return showcase;
    })();
    pending.set(login, work);
    void work.then(() => { pending.delete(login); }, () => {
      if (cached) cached.retryAt = now() + 120_000;
      pending.delete(login);
    });
    return stale?.value ?? work;
  }

  return Object.assign(importShowcase, { async verifyBio(login: string, code: string) {
    const user: GitHubUser = await get(`/users/${login}`, true);
    return user.login.toLowerCase() === login && (user.bio ?? '').includes(code);
  }, relations(login: string) {
    const existing = relationships.get(login);
    if (existing && existing.expires > Date.now()) return existing.result;
    const read = async (kind: 'followers' | 'following') => {
      const people: { login: string }[] = await get(`/users/${login}/${kind}?per_page=30`);
      return people.flatMap(person => githubLogin(person.login) ?? []);
    };
    const result = Promise.allSettled([read('followers'), read('following')]).then(([followers, following]) => {
      if (followers.status === 'rejected' && following.status === 'rejected') throw followers.reason;
      return { followers: followers.status === 'fulfilled' ? followers.value : [], following: following.status === 'fulfilled' ? following.value : [] };
    });
    if (relationships.size >= 128) relationships.delete(relationships.keys().next().value!);
    relationships.set(login, { expires: Date.now() + 3_600_000, result });
    void result.catch(() => {
      const cached = relationships.get(login);
      if (cached?.result === result) cached.expires = Date.now() + 300_000;
    });
    return result;
  } });
}
