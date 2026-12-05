import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import { analyticsConfig, analyticsPath } from '../src/shared/analytics.ts';
import { cityDistricts, linkedRooms } from '../src/shared/city.ts';
import { buildLayout, type RoomMetrics } from '../src/shared/layout.ts';
import type { Room } from '../src/shared/world.ts';
import { createWorld } from '../src/server/app.ts';
import { createGitHubImporter } from '../src/server/github.ts';
import { QueueFullError, requestQueue } from '../src/server/queue.ts';
import { rarityLine, roastLine } from '../src/server/share.ts';
import { openStore } from '../src/server/store.ts';
import { fixtureFetch } from './fixtures.ts';

function githubRoom(login: string, stars: number, language = 'Rust'): Room {
  const metrics: RoomMetrics = { languages: [language], stars, followers: stars, joined: 2019, source: 'calendar', streak: 5, commits: 9, lastActiveAt: Date.now() };
  return { id: `github-${login}`, name: login, description: '', projects: [], theme: 'studio',
    profile: { login, name: login, bio: null, url: `https://github.com/${login}`, publicRepos: 0 },
    builtAt: 1, refreshedAt: 1, metrics, layout: buildLayout(login, metrics, 0) };
}

test('city districts have stable ordering and social doors rank rooms that actually exist', () => {
  const rooms = [githubRoom('a', 10), githubRoom('b', 30), githubRoom('c', 20, 'Ruby')];
  const doors = linkedRooms('github-a', ['missing', 'c', 'B'], ['b'], rooms);
  assert.deepEqual(doors.map(door => [door.login, door.relationship, door.locked]), [['b', 'Mutual', false], ['c', 'Follower', false], ['missing', 'Follower', true]]);
  const cards = rooms.map(room => ({ ...room, language: room.metrics!.languages[0], stars: room.metrics!.stars, occupants: 0 }));
  assert.deepEqual(cityDistricts(cards), cityDistricts([...cards].reverse()));
  assert.deepEqual(cityDistricts(cards).map(district => [district.language, district.buildings.length]), [['Ruby', 1], ['Rust', 2]]);
});

test('rarity handles ties and roast text responds to real inactivity', () => {
  const rooms = [githubRoom('a', 1), githubRoom('b', 100), githubRoom('c', 100), githubRoom('d', 200)];
  assert.equal(rarityLine(rooms[1], rooms), 'Top 50% by stars · 4 rooms');
  assert.equal(rarityLine(rooms[2], rooms), rarityLine(rooms[1], rooms));
  assert.equal(roastLine(rooms[0], Date.now() + 40 * 86_400_000), 'The cobwebs have been promoted to maintainers.');
});

test('the import queue bounds active work and backlog and advances after failure', async () => {
  const schedule = requestQueue(2, 2);
  let active = 0, peak = 0;
  const jobs = Array.from({ length: 4 }, (_, index) => schedule(async () => {
    active++; peak = Math.max(peak, active);
    await setTimeout(10);
    active--;
    if (index === 0) throw new Error('simulated upstream failure');
    return index;
  }));
  const results = Promise.allSettled(jobs);
  await assert.rejects(schedule(async () => 4), QueueFullError);
  assert.deepEqual((await results).map(result => result.status), ['rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
  assert.equal(peak, 2);
});

test('GitHub metadata returns stale results immediately and merges a single refresh', async () => {
  let now = 1;
  let name = 'Old name';
  let profileReads = 0;
  let release = () => {};
  let gate = Promise.resolve();
  const importer = createGitHubImporter(undefined, async (input, init) => {
    if (new URL(String(input)).pathname !== '/users/testdev') return fixtureFetch(input, init);
    profileReads++;
    await gate;
    return Response.json({ login: 'testdev', name, public_repos: 2 });
  }, () => now);
  assert.equal((await importer('testdev')).profile.name, 'Old name');
  now += 650_000;
  name = 'New name';
  gate = new Promise(resolve => { release = resolve; });
  assert.equal((await importer('testdev')).profile.name, 'Old name');
  assert.equal((await importer('testdev')).profile.name, 'Old name');
  const fresh = importer('testdev', true);
  release();
  assert.equal((await fresh).profile.name, 'New name');
  assert.equal(profileReads, 2);
});

test('persisted rooms remain visitable while revalidation waits upstream and refresh keeps notes', { timeout: 8000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'devworld-refresh-'));
  const dataPath = join(root, 'world.json');
  const original = githubRoom('testdev', 9);
  const notes = [{ id: 'note', text: 'Keep this note', name: 'Ada', at: 1 }];
  const initial = await openStore(dataPath);
  try { await initial.savePublic({ ...original, notes }); } finally { initial.close(); }
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const server = await createWorld({ dataPath, fetch: async (input, init) => { await gate; return fixtureFetch(input, init); } });
  t.after(async () => { release(); await server.io.close(); await rm(root, { recursive: true, force: true }); });
  await new Promise<void>(resolve => server.http.listen(0, '127.0.0.1', resolve));
  const address = server.http.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/u/testdev`;
  const served = await (await fetch(url, { signal: AbortSignal.timeout(1000) })).json() as Room;
  assert.equal(served.metrics?.stars, 9);
  release();
  let updated = served;
  for (let retry = 0; updated.refreshedAt === 1 && retry < 25; retry++) {
    await setTimeout(25);
    updated = await (await fetch(url)).json() as Room;
  }
  assert.equal(updated.metrics?.stars, 20);
  assert.equal(updated.builtAt, original.builtAt);
  assert.deepEqual(updated.notes, notes);
});

test('deletion records a durable opt-out and rejects a queued rebuild', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devworld-delete-'));
  const path = join(root, 'world.json');
  try {
    const room = githubRoom('do-not-build', 100);
    const store = await openStore(path);
    try {
      await store.savePublic(room);
      await store.updatePublic(room.id, current => current, 'owner');
      await assert.rejects(store.deletePublic(room.id, 'guest'));
      await store.deletePublic(room.id, 'owner');
    } finally { store.close(); }
    const reopened = await openStore(path);
    try {
      assert.equal(reopened.room(room.id), undefined);
      assert.equal(reopened.wallOwner(room.id), undefined);
      assert.ok(reopened.isDeleted(room.id));
      await assert.rejects(reopened.savePublic(room));
      await assert.rejects(reopened.updatePublic(room.id, current => current));
    } finally { reopened.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('analytics is opt-in and room paths are anonymized', () => {
  assert.equal(analyticsConfig({}), null);
  assert.equal(analyticsConfig({ DEVWORLD_ANALYTICS_PROVIDER: 'plausible', DEVWORLD_ANALYTICS_SCRIPT_URL: 'javascript:alert(1)' }), null);
  assert.deepEqual(analyticsConfig({ DEVWORLD_ANALYTICS_PROVIDER: 'plausible', DEVWORLD_ANALYTICS_SCRIPT_URL: 'https://stats.example.org/script.js' }),
    { provider: 'plausible', script: 'https://stats.example.org/script.js' });
  assert.equal(analyticsPath('/u/testdev'), '/u/:user');
  assert.equal(analyticsPath('/room/studio-fc730'), '/room/:id');
});
