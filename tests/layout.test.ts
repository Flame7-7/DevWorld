import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentStreak, pushActivity } from '../src/server/activity.ts';
import { buildLayout, neighborSteps, reachableTiles, roomMood, type RoomMetrics } from '../src/shared/layout.ts';
import { floorplans } from '../src/shared/floorplans.ts';
import { languageProps } from '../src/shared/props/catalog.ts';
import { isWalkable, projectTiles, spawn } from '../src/shared/world.ts';
import { canSeeBubble, ghostPose, ghostRoutes, tileDistance } from '../src/shared/ghosts.ts';
import { watchPushes } from '../src/server/pushes.ts';
import { localLight, movementBlend } from '../src/shared/daylight.ts';

const metrics: RoomMetrics = { languages: ['Rust', 'Python', 'TypeScript'], stars: 71_400, followers: 1700, joined: 2019,
  streak: 11, commits: 500, source: 'calendar', lastActiveAt: Date.now() };

test('the same GitHub input makes the same room, while the handle changes the arrangement', () => {
  const room = buildLayout('tess', metrics, 6);
  assert.deepEqual(room, buildLayout('Tess', metrics, 6));
  assert.notDeepEqual(room.props, buildLayout('zora', metrics, 6).props);
  assert.equal(room.poster, 'RUST');
  assert.ok(room.props.some(prop => prop.kind === 'workbench'));
  assert.ok(room.props.some(prop => prop.kind === 'gold-trophy' && prop.amount === 4));
  assert.ok(room.glow > .8);
});

test('catalog silhouettes are distinct and all three plans keep their open cells connected', () => {
  const catalog = Object.values(languageProps);
  assert.equal(catalog.length, 25);
  assert.equal(new Set(catalog.map(prop => prop.kind)).size, catalog.length);
  const observed = new Set<string>();
  for (let index = 0; index < 50; index++) {
    const language = Object.keys(languageProps)[index % catalog.length];
    const layout = buildLayout(`district-${index}`, { ...metrics, languages: [language], streak: 106 }, 6);
    observed.add(layout.plan!);
    assert.ok(layout.props.some(prop => prop.kind === languageProps[language].kind));
    assert.ok(layout.props.some(prop => prop.kind === 'neon'));
    const open = floorplans[layout.plan!].reduce((sum, strip) => sum + strip.width * strip.depth, 0);
    const blocked = layout.props.reduce((sum, prop) => sum + prop.width * prop.depth, 0);
    assert.equal(reachableTiles({ projects: projectTiles, layout }).size, open - blocked - 6);
  }
  assert.deepEqual(observed, new Set(Object.keys(floorplans)));
});

test('plants wither and lights dim with elapsed inactivity without moving furniture', () => {
  const now = Date.now();
  const later = now + 30 * 86_400_000;
  const recent = roomMood(metrics, now);
  const stale = roomMood(metrics, later);
  assert.ok(stale.vitality < recent.vitality && stale.glow < recent.glow && stale.dusty);
  assert.deepEqual(buildLayout('tess', metrics, 6, now).props, buildLayout('tess', metrics, 6, later).props);
});

test('generated floor plans reserve spawn and a route to every pedestal', () => {
  for (let seed = 0; seed < 40; seed++) {
    const layout = buildLayout(`layout-${seed}`, metrics, 6);
    const room = { projects: projectTiles, layout };
    const walkable = reachableTiles(room);
    assert.equal(isWalkable(spawn, room), true);
    for (const tile of projectTiles) {
      assert.equal(isWalkable(tile, room), false);
      assert.ok(neighborSteps.some(step => walkable.has(`${tile.x + step.x},${tile.y + step.y}`)));
    }
  }
});

test('activity distinguishes observed push dates from unavailable commit counts', () => {
  const now = Date.parse('2026-10-09T10:00:00Z');
  assert.equal(currentStreak(['2026-10-08', '2026-10-07', '2026-10-04', '2026-10-08'], now), 2);
  const event = { id: 'one', type: 'PushEvent', created_at: '2026-10-08T13:00:00Z' };
  assert.deepEqual(pushActivity([event], now), { streak: 1, commits: null, source: 'public-pushes' });
  assert.equal(pushActivity([{ ...event, payload: { size: 3 } }], now).commits, 3);
});

test('ghosts follow repeatable walkable paths and speech has a four-tile radius', () => {
  const room = { id: 'ghost-proof', projects: [], layout: buildLayout('ghost-proof', metrics, 0) };
  const routes = ghostRoutes(room);
  assert.deepEqual(routes, ghostRoutes(room));
  assert.ok(routes.length >= 1 && routes.length <= 3);
  for (const route of routes) route.forEach((tile, index) => {
    assert.ok(isWalkable(tile, room));
    assert.ok(tileDistance(tile, route[(index + 1) % route.length]) <= 1);
    assert.ok(tileDistance(tile, ghostPose(route, index + .5)) <= .5);
  });
  assert.equal(canSeeBubble(spawn, { x: spawn.x + 3, y: spawn.y + 1 }), true);
  assert.equal(canSeeBubble(spawn, { x: spawn.x + 4, y: spawn.y + 1 }), false);
});

test('push polling uses ETags, establishes a baseline, and only delivers new events', async () => {
  const room = { id: 'github-tess', login: 'tess' };
  const initial = { id: '1', type: 'PushEvent', created_at: '2026-12-01', repo: { name: 'tess/first' } };
  const next = { ...initial, id: '2', created_at: '2026-12-02', repo: { name: 'tess/next' } };
  const delivered: string[] = [];
  const reads: (string | undefined)[] = [];
  const poll = watchPushes(async (_login, etag) => {
    reads.push(etag);
    if (reads.length === 1) return { events: [initial], etag: 'one' };
    if (reads.length === 2) return { events: null, etag };
    return { events: [next, initial], etag: 'two' };
  }, (_id, name) => delivered.push(name), 1);
  for (let index = 0; index < 4; index++) await poll([room]);
  assert.deepEqual(reads, [undefined, 'one', 'one', 'two']);
  assert.deepEqual(delivered, ['tess/next']);
});

test('the first poll delivers only activity from the current visit', async () => {
  const occupiedSince = Date.parse('2026-12-01T01:00:00Z');
  const delivered: string[] = [];
  const poll = watchPushes(async () => ({ events: [
    { id: '2', type: 'PushEvent', created_at: '2026-12-01T02:00:00Z', repo: { name: 'tess/new' } },
    { id: '1', type: 'PushEvent', created_at: '2026-12-01T00:00:00Z', repo: { name: 'tess/old' } },
  ], etag: undefined }), (_id, repo) => delivered.push(repo), 1);
  await poll([{ id: 'github-tess', login: 'tess', occupiedSince }]);
  assert.deepEqual(delivered, ['tess/new']);
});

test('light follows local hours and movement responds consistently at different frame rates', () => {
  const labels = [0, 5, 8, 17, 20].map(hour => localLight(new Date(2026, 5, 1, hour)));
  assert.deepEqual(labels, ['night', 'dawn', 'day', 'dusk', 'night']);
  assert.ok(Math.abs(1 - (1 - movementBlend(16)) ** 2 - movementBlend(32)) < .0001);
  assert.equal(movementBlend(0), 0);
});
