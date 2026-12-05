import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, get, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createWorld } from '../src/server/app.ts';
import { createGitHubImporter } from '../src/server/github.ts';
import { animatedRoomSvg, roomSvgLimit } from '../src/server/room-svg.ts';
import { openStore } from '../src/server/store.ts';
import { buildLayout, type RoomMetrics } from '../src/shared/layout.ts';
import { recordRoomObservation, replayDuration, replayPosition, replayStages } from '../src/shared/replay.ts';
import type { Room } from '../src/shared/world.ts';
import { fixtureFetch } from './fixtures.ts';

const execute = promisify(execFile);
const date = (year: number) => Date.UTC(year, 0, 1);
const now = date(2026);
const metrics: RoomMetrics = {
  languages: ['TypeScript', 'Rust'], stars: 1_250, followers: 80, joined: 2017, source: 'calendar', streak: 110, commits: 51,
  lastActiveAt: date(2026),
};
const project = (name: string, language: string, year?: number) => ({
  name, language, description: '', stars: 0, url: `https://github.com/pixeldev/${name}`, ...(year ? { createdAt: date(year) } : {}),
});
const projects = [project('second', 'TypeScript', 2022), project('first', 'TypeScript', 2019), project('legacy', 'Rust')];
const room: Room = {
  id: 'github-pixeldev', name: 'Pixel Room', description: '', theme: 'studio', builtAt: date(2023), refreshedAt: now,
  profile: { login: 'pixeldev', name: 'Pixel Dev', bio: '', publicRepos: 3, url: 'https://github.com/pixeldev' },
  metrics, projects, layout: buildLayout('pixeldev', metrics, projects.length, now), languageYears: { TypeScript: 2019, Rust: 2021 },
  observations: [
    { year: 2023, stars: 110, followers: 30, streak: 3, commits: 12 },
    { year: 2025, stars: 1100, followers: 64, streak: 100, commits: 35 },
    { year: 2026, ...metrics },
  ],
};

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

test('animated SVG is deterministic, self-contained, and stays below 150 KB for dense rooms', () => {
  for (const language of ['TypeScript', 'Rust', 'Lua', 'Ruby', 'Java', 'Julia']) {
    const data = { ...metrics, languages: [language] };
    const input = { ...room, layout: buildLayout(language, data, 6, now), projects: [...projects, ...projects], metrics: data };
    const svg = animatedRoomSvg(input);
    assert.equal(svg, animatedRoomSvg(input));
    assert.ok(Buffer.byteLength(svg) < roomSvgLimit);
    for (const name of ['glow', 'sway', 'walk', 'step']) assert.ok(svg.includes(`@keyframes ${name}`));
    assert.match(svg, /prefers-reduced-motion/);
    assert.match(svg, /class="plant"/);
    assert.match(svg, /class="lamp"/);
    assert.ok([...svg.matchAll(/\shref="([^"]+)"/g)].every(([, href]) => href.startsWith('data:image/png;base64,')));
  }
});

test('room SVG alias, badge and Discord card use the same generated room and cache successful responses', async t => {
  const { http, io } = await createWorld({ fetch: fixtureFetch, publicOrigin: 'https://rooms.example.test' });
  t.after(() => io.close());
  const url = await listen(http);
  const svg = await fetch(`${url}/badge/testdev/room.svg`);
  assert.equal(svg.status, 200);
  assert.match(svg.headers.get('content-type') ?? '', /^image\/svg\+xml/);
  assert.match(svg.headers.get('cache-control') ?? '', /max-age=3600/);
  const text = await svg.text();
  assert.equal(await (await fetch(`${url}/api/rooms/TestDev`)).text(), text);
  const etag = svg.headers.get('etag');
  assert.ok(etag);
  const cached = await new Promise<number | undefined>((resolve, reject) => {
    get(`${url}/badge/testdev/room.svg`, { headers: { 'If-None-Match': etag } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).once('error', reject);
  });
  assert.equal(cached, 304);

  const card = await fetch(`${url}/api/card/TestDev.json`);
  assert.match(card.headers.get('cache-control') ?? '', /max-age=3600/);
  assert.deepEqual(await card.json(), {
    title: '@testdev’s DevWorld room',
    description: 'TypeScript district · 2 projects · 20 GitHub stars. Walk through this pixel room on DevWorld.',
    imageUrl: 'https://rooms.example.test/og/testdev.png',
    roomUrl: 'https://rooms.example.test/u/testdev',
  });
  for (const path of ['/api/rooms/missing', '/badge/missing/room.svg', '/api/card/missing.json']) {
    const reply = await fetch(url + path);
    assert.equal(reply.status, 404);
    assert.equal(reply.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await fetch(`${url}/api/card/invalid_handle.json`)).status, 400);
});

test('replay uses measured milestones, dated projects and stable stand indices', () => {
  const stages = replayStages(room, now);
  assert.deepEqual(stages.map(stage => stage.year), Array.from({ length: 10 }, (_, index) => 2017 + index));
  const before = stages[0];
  const first = stages.find(stage => stage.year === 2019)!;
  const both = stages.find(stage => stage.year === 2022)!;
  const bronze = stages.find(stage => stage.year === 2023)!;
  const gold = stages.find(stage => stage.year === 2025)!;
  assert.deepEqual(before.projectIndices, []);
  assert.deepEqual(before.layout.props.map(prop => prop.kind), ['lamp']);
  assert.deepEqual(first.projectIndices, [1]);
  assert.ok(first.layout.props.some(prop => prop.kind === 'monitors'));
  assert.equal(first.layout.props.filter(prop => prop.kind === 'plant').length, 1);
  assert.deepEqual(both.projectIndices, [0, 1]);
  assert.ok(both.layout.props.some(prop => prop.kind === 'workbench'));
  assert.ok(bronze.layout.props.some(prop => prop.kind === 'trophy' && prop.amount === 3));
  assert.ok(gold.layout.props.some(prop => prop.kind === 'gold-trophy'));
  assert.ok(gold.layout.props.some(prop => prop.kind === 'neon'));
  assert.deepEqual(stages.at(-1)?.projectIndices, [0, 1, 2]);
  assert.equal(stages.at(-1)?.layout, room.layout);
  assert.equal(replayPosition(0, stages.length), 0);
  assert.equal(replayPosition(replayDuration / 2, stages.length), 5);
  assert.equal(replayPosition(replayDuration, stages.length), 9);
  assert.equal(replayPosition(replayDuration, 1), 0);
  const decreased = { ...metrics, stars: 0, streak: 0 };
  const formerTrophy = replayStages({ ...room, metrics: decreased, layout: buildLayout('pixeldev', decreased, 3, now) }, now);
  assert.ok(formerTrophy.find(stage => stage.year === 2025)?.layout.props.some(prop => prop.kind === 'gold-trophy'));
  assert.equal(formerTrophy.at(-1)?.layout.props.some(prop => prop.kind.includes('trophy')), false);
});

test('replay falls back to dated projects, keeps one observation per year, and ignores future dates', () => {
  const legacy = { ...room, metrics: { ...metrics, joined: null }, observations: undefined,
    projects: [project('earliest', 'TypeScript', 2024), project('future', 'Rust', 2040)],
    refreshedAt: date(2025),
  };
  assert.deepEqual(replayStages(legacy, now).map(stage => [stage.year, stage.projectIndices]), [[2024, [0]], [2025, [0]], [2026, [0, 1]]]);
  assert.equal(replayStages({ ...legacy, projects: [] }, now).length, 1);
  const next = recordRoomObservation(legacy, metrics, now);
  assert.deepEqual(next.map(entry => entry.year), [2025, 2026]);
  const sameYear = recordRoomObservation({ ...legacy, observations: next }, { ...metrics, stars: 1300 }, now);
  assert.equal(sameYear.length, 2);
  assert.equal(sameYear[1].stars, 1300);
});

test('the GitHub importer excludes private and fork creation years and a legacy replay backfills dated repositories', async t => {
  const showcase = await createGitHubImporter(undefined, fixtureFetch)('testdev');
  assert.deepEqual(showcase.languageYears, { TypeScript: 2021 });
  assert.deepEqual(showcase.projects.map(project => new Date(project.createdAt!).getUTCFullYear()), [2023, 2021]);
  const root = await mkdtemp(join(tmpdir(), 'devworld-replay-'));
  const path = join(root, 'world.sqlite');
  const store = await openStore(path);
  try {
    await store.savePublic({ ...room, id: 'github-testdev', profile: showcase.profile, projects: [], observations: undefined,
      languageYears: undefined, builtAt: date(2023), refreshedAt: Date.now() });
  } finally { store.close(); }
  const { http, io } = await createWorld({ dataPath: path, fetch: fixtureFetch });
  t.after(async () => { await io.close(); await rm(root, { recursive: true, force: true }); });
  const url = await listen(http);
  const result = await (await fetch(`${url}/api/u/testdev?replay=1`)).json() as Room;
  assert.equal(result.builtAt, date(2023));
  assert.deepEqual(result.languageYears, { TypeScript: 2021 });
  assert.ok(result.observations?.length);
  assert.equal(result.projects.length, 2);
});

test('profile Action commits the SVG once, publishes the branch and rejects oversized images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devworld-action-'));
  const repo = join(root, 'profile');
  const remote = join(root, 'remote.git');
  const action = new URL('../action/update.mjs', import.meta.url);
  const windows = process.platform === 'win32';
  let payload = animatedRoomSvg(room);
  const server = createServer((req, res) => {
    assert.equal(req.url, '/api/rooms/pixeldev');
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(payload);
  });
  const git = (...args: string[]) => execute('git', args);
  try {
    if (!windows) await git('init', '--bare', remote);
    await git('init', '-b', 'main', repo);
    await writeFile(join(repo, 'README.md'), '# Profile\n');
    await git('-C', repo, 'add', 'README.md');
    await git('-C', repo, '-c', 'user.name=Tests', '-c', 'user.email=tests@example.test', 'commit', '-m', 'Create profile');
    if (!windows) await git('-C', repo, 'remote', 'add', 'origin', remote);
    const origin = await listen(server);
    const args = windows ? ['--input-type=module', '-e', `
      const { updateProfileRoom } = await import(${JSON.stringify(action.href)});
      console.log(await updateProfileRoom(process.env, (checkout, branch) => console.log('Push', checkout, branch)));
    `] : [fileURLToPath(action)];
    const run = () => execute(process.execPath, args, { cwd: repo,
      env: { ...process.env, DEVWORLD_ORIGIN: origin, GITHUB_REPOSITORY: 'pixeldev/pixeldev' } });
    const result = await run();
    assert.match(result.stdout, /Published/);
    assert.equal(await readFile(join(repo, 'devworld-room.svg'), 'utf8'), payload);
    assert.equal((await git('-C', repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).stdout.trim(), 'devworld-room.svg');
    if (windows) assert.match(result.stdout, /Push .+\/profile main/);
    else assert.equal((await git('--git-dir', remote, 'rev-list', '--count', 'main')).stdout.trim(), '2');
    assert.match((await run()).stdout, /is current/);
    assert.equal((await git('-C', repo, 'rev-list', '--count', 'HEAD')).stdout.trim(), '2');
    payload = `<svg>${' '.repeat(roomSvgLimit)}</svg>`;
    await assert.rejects(run(), /under 150 KB/);
    assert.equal((await git('-C', repo, 'status', '--porcelain')).stdout, '');
  } finally {
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
