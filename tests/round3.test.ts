import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { io, type Socket } from 'socket.io-client';
import { createWorld } from '../src/server/app.ts';
import { createGitHubImporter, GitHubError, githubRetryAfter } from '../src/server/github.ts';
import { guestNoteAllowed, normalizeNote } from '../src/server/limits.ts';
import { openStore } from '../src/server/store.ts';
import { cityLanguage, roomNeighbors } from '../src/shared/city.ts';
import { defaultAvatar, githubLogin, type ClientEvents, type Room, type ServerEvents } from '../src/shared/world.ts';
import { fixtureFetch } from './fixtures.ts';

const execute = promisify(execFile);
const publicRoom: Room = {
  id: 'github-ada', name: 'Ada’s Room', description: '', theme: 'studio', projects: [], builtAt: 1,
  profile: { login: 'ada', name: 'Ada', bio: null, url: 'https://github.com/ada', publicRepos: 0 },
  notes: [{ id: 'note', at: 10, name: 'Guest', text: 'Hidden sticky', reportedAt: 11 }],
};

test('SQLite migrates rooms, guest profiles, owners, reports and opt-outs once and makes a live backup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devworld-migration-'));
  const legacy = join(root, 'world.json');
  const database = join(root, 'world.sqlite');
  const destination = join(root, 'backup.sqlite');
  const home: Room = { id: 'studio-ada', name: 'Ada’s Studio', description: '', projects: [], profile: null, theme: 'studio' };
  const data = JSON.stringify({ version: 2, profiles: { owner: { avatar: defaultAvatar, home } },
    publicRooms: { [publicRoom.id]: publicRoom }, wallOwners: { [publicRoom.id]: 'owner' }, deletedRooms: { 'github-away': true } });
  const script = fileURLToPath(new URL('../scripts/backup.mjs', import.meta.url));
  try {
    await writeFile(legacy, data);
    const store = await openStore(database);
    try {
      assert.deepEqual(store.get('owner').home, home);
      assert.deepEqual(store.room(publicRoom.id), publicRoom);
      assert.equal(store.wallOwner(publicRoom.id), 'owner');
      assert.ok(store.isDeleted('github-away'));
      assert.equal(await readFile(legacy, 'utf8'), data);
      await store.updatePublic(publicRoom.id, room => ({ ...room, name: 'Changed in SQLite' }));
      await execute(process.execPath, [script, destination, database]);
      await assert.rejects(execute(process.execPath, [script, destination, database]));
    } finally { store.close(); }
    for (const path of [database, destination]) {
      const opened = await openStore(path);
      try {
        assert.equal(opened.room(publicRoom.id)?.name, 'Changed in SQLite');
        assert.equal(opened.wallOwner(publicRoom.id), 'owner');
        assert.deepEqual(opened.room(publicRoom.id)?.notes, publicRoom.notes);
      } finally { opened.close(); }
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('guest notes allow ordinary conversation and block links, targeted slurs and repeated spam', () => {
  for (const text of ['Nice room, Ada! 🪴', 'Thanks for the socket.io and Node.js tips', 'Nice. Thanks for the tour!', '🪴❤️']) {
    assert.ok(guestNoteAllowed(text), text);
  }
  for (const text of ['visit https://example.com', 'example[.]com', 'visit ex\u200bample.com', '1.2.3.4',
    'buy now buy now', 'oooooooo', 'join join join join', 'f4ggot', 'f a g g o t']) {
    assert.equal(guestNoteAllowed(text), false, text);
  }
  assert.equal(normalizeNote('  HeＬlo, DevWorld! '), 'hello devworld');
});

test('locked doors use the room import queue, reject unlinked targets and are limited per visitor', async t => {
  const peers = ['door-dev', 'other-dev', 'second-dev', 'third-dev', 'fourth-dev'];
  let unrelatedReads = 0;
  let builds = 0;
  const world = await createWorld({ fetch: async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/users/testdev/followers') return Response.json(peers.map(login => ({ login })));
    if (path === '/users/analyticsdev') unrelatedReads++;
    if (path === '/users/door-dev') builds++;
    return fixtureFetch(input, init);
  } });
  const { http } = world;
  t.after(() => world.io.close());
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const room = await (await fetch(`${url}/api/u/testdev`)).json() as Room;
  const firstCard = Buffer.from(await (await fetch(`${url}/og/testdev.png`)).arrayBuffer());
  const visitor: Socket<ServerEvents, ClientEvents> = io(url, { auth: { key: 'a'.repeat(64), room: room.id }, autoConnect: false });
  t.after(() => { visitor.disconnect(); });
  const ready = new Promise<void>(resolve => visitor.once('world:ready', () => resolve()));
  visitor.connect();
  await ready;
  const unlock = (login: string) => visitor.timeout(2000).emitWithAck('door:unlock', login);
  assert.equal((await unlock('analyticsdev')).ok, false);
  assert.equal(unrelatedReads, 0);
  const opened = await unlock('door-dev');
  assert.ok(opened.ok && !opened.value.locked);
  assert.equal(opened.value.relationship, 'Mutual');
  assert.equal(builds, 1);
  assert.equal(cityLanguage(room), 'TypeScript');
  const doors = await (await fetch(`${url}/api/u/testdev/doors`)).json();
  assert.equal(doors.find((door: { login: string }) => door.login === 'door-dev')?.locked, false);
  const updatedCard = Buffer.from(await (await fetch(`${url}/og/testdev.png`)).arrayBuffer());
  const footer = async (png: Buffer) => {
    const ctx = createCanvas(1200, 630).getContext('2d');
    ctx.drawImage(await loadImage(png), 0, 0);
    return ctx.getImageData(530, 540, 630, 40).data;
  };
  assert.notDeepEqual(await footer(updatedCard), await footer(firstCard));
  for (const login of ['other-dev', 'second-dev']) assert.equal((await unlock(login)).ok, false);
  const limited = await unlock('third-dev');
  assert.ok(!limited.ok && /unlocked several/.test(limited.error));
  visitor.disconnect();
});

test('social neighbors normalize names, exclude deleted rooms and count mutual relationships once', () => {
  assert.deepEqual(roomNeighbors('github-self', ['ADA', 'gone', 'self'], ['ada', 'a-lot'], [publicRoom], id => id === 'github-gone')
    .map(door => [door.login, door.relationship, door.locked]), [['ada', 'Mutual', false], ['a-lot', 'Following', true]]);
});

test('GitHub retry delay honors primary resets and secondary backoff', async () => {
  const now = 1_800_000_000_000;
  assert.equal(githubRetryAfter(new Headers({ 'retry-after': '85' }), now), 85);
  assert.equal(githubRetryAfter(new Headers({ 'retry-after': '40', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000360' }), now), 360);
  assert.equal(githubRetryAfter(new Headers({ 'retry-after': new Date(now + 90_000).toUTCString() }), now), 90);
  const importer = createGitHubImporter('test-token', async (_input, init) => {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-token');
    return Response.json({ message: 'You have exceeded a secondary rate limit.' }, { status: 403 });
  }, () => now);
  await assert.rejects(importer('testdev'), error => error instanceof GitHubError && error.status === 429 && error.retryAfterSeconds === 60);
});

test('city seeding checkpoints successful rooms and backs off across restarts', async () => {
  const curated = (await readFile(new URL('../data/seed-users.txt', import.meta.url), 'utf8')).split(/\r?\n/)
    .map(line => line.split('#')[0].trim()).filter(Boolean).map(githubLogin);
  assert.equal(curated.length, 200);
  assert.equal(new Set(curated).size, 200);
  assert.ok(curated.every(Boolean));
  const root = await mkdtemp(join(tmpdir(), 'devworld-seed-'));
  const list = join(root, 'names.txt');
  const progress = join(root, 'progress.json');
  const script = fileURLToPath(new URL('../scripts/seed.mjs', import.meta.url));
  const requests: Array<[string, string | undefined]> = [];
  let limit = true;
  const server = createServer((request, response) => {
    const login = request.url!.split('/').at(-1)!;
    requests.push([login, request.headers.authorization]);
    response.setHeader('Content-Type', 'application/json');
    if (login === 'two' && limit) {
      response.writeHead(429, { 'Retry-After': '60' }).end(JSON.stringify({ error: 'Wait for GitHub' }));
    } else if (login === 'missing') {
      response.writeHead(404).end(JSON.stringify({ error: 'Unknown GitHub handle' }));
    } else response.end(JSON.stringify({ id: `github-${login}` }));
  });
  try {
    await writeFile(list, 'one\ntwo\nmissing\n');
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const run = () => execute(process.execPath, [script, origin, list, '--no-wait'], { env: { ...process.env, DEVWORLD_SEED_STATE: progress, GITHUB_TOKEN: 'test-secret' } });
    assert.match((await run()).stdout, /Paused until/);
    assert.match((await run()).stdout, /Paused until/);
    assert.deepEqual(requests, [['one', undefined], ['two', undefined]]);
    const checkpoint = JSON.parse(await readFile(progress, 'utf8'));
    assert.ok(checkpoint[origin].retryAt > Date.now());
    checkpoint[origin].retryAt = 0;
    await writeFile(progress, JSON.stringify(checkpoint));
    limit = false;
    assert.match((await run()).stdout, /2 built, 1 unavailable/);
    await run();
    assert.deepEqual(requests.slice(2), [['two', undefined], ['missing', undefined]]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
