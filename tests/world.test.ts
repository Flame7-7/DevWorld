import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { io, type Socket } from 'socket.io-client';
import { createWorld } from '../src/server/app.ts';
import { createGitHubImporter } from '../src/server/github.ts';
import { openStore } from '../src/server/store.ts';
import { cleanText, defaultAvatar, isWalkable, movePlayer, parseAvatar, spawn, type ClientEvents, type Player, type Reply, type Room, type ServerEvents, type Snapshot } from '../src/shared/world.ts';
import { fixtureFetch } from './fixtures.ts';

type Client = Socket<ServerEvents, ClientEvents>;
function event<K extends keyof ServerEvents>(client: Client, name: K) {
  return new Promise<Parameters<ServerEvents[K]>[0]>(resolve => {
    client.once(name, resolve as never);
  });
}
function value<T>(reply: Reply<T>): T {
  if (!reply.ok) assert.fail(reply.error);
  return reply.value;
}

test('movement is cardinal, respects map bounds, furniture and occupied project stands', () => {
  const player: Player = { ...spawn, id: 'test', direction: 'se', avatar: defaultAvatar };
  assert.deepEqual(movePlayer(player, { x: -1, y: 0 }, 3), { ...player, x: 4, direction: 'nw' });
  assert.equal(movePlayer(player, { x: 2, y: 0 }, 3), player);
  assert.equal(movePlayer(player, { x: 1, y: 1 }, 3), player);
  assert.equal(movePlayer(player, { x: NaN, y: 0 }, 3), player);
  assert.equal(isWalkable({ x: -1, y: 4 }, 0), false);
  assert.equal(isWalkable({ x: 0, y: 0 }, 0), false);
  assert.equal(isWalkable({ x: 4, y: 7 }, 3), false);
  assert.equal(isWalkable({ x: 4, y: 7 }, 2), true);
});

test('avatar options, names and messages are validated', () => {
  assert.deepEqual(parseAvatar({ ...defaultAvatar, name: '  Ada  ' }), { ...defaultAvatar, name: 'Ada' });
  assert.equal(parseAvatar({ ...defaultAvatar, name: ' ' }), null);
  assert.equal(parseAvatar({ ...defaultAvatar, hair: 'unknown' }), null);
  assert.equal(parseAvatar({ ...defaultAvatar, character: 'unknown' }), null);
  const girl = { ...defaultAvatar, character: 'girl', hair: 'ponytail' };
  assert.deepEqual(parseAvatar(girl), girl);
  assert.equal(cleanText('  hi\nDevWorld  ', 10), 'hi DevWorl');
  assert.equal(cleanText('🌱🌱', 1), '🌱');
});

test('GitHub importer caches results, sorts repositories and filters forks and private repos', async () => {
  let calls = 0;
  const importer = createGitHubImporter(undefined, (input, init) => { calls++; return fixtureFetch(input, init); });
  const [first, second] = await Promise.all([importer('@TestDev'), importer('testdev')]);
  assert.deepEqual(first, second);
  assert.deepEqual(first.projects.map(repo => repo.name), ['pixel-playground', 'little-tools']);
  assert.equal(first.profile.url, 'https://github.com/testdev');
  assert.equal(first.projects[0].url, 'https://github.com/testdev/pixel-playground');
  assert.deepEqual(await importer('testdev'), first);
  assert.equal(calls, 2);
  assert.equal((await importer('gallerydev')).projects.length, 24);
  await assert.rejects(importer('bad/user'), /valid GitHub username/);
  await assert.rejects(importer('missing'), /No public GitHub profile/);
});

test('GitHub rate limits and network failures return actionable errors', async () => {
  const limited = createGitHubImporter(undefined, async () => new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }));
  const offline = createGitHubImporter(undefined, async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(limited('testdev'), /rate limit/);
  await assert.rejects(offline('testdev'), /unreachable/);
});

test('concurrent profile writes are serialized and survive reopening the store', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'devworld-test-'));
  const path = join(directory, 'world.json');
  try {
    const store = await openStore(path);
    const key = createHash('sha256').update('test key').digest('hex');
    const id = store.get(key).home.id;
    try {
      await Promise.all([
        store.update(key, profile => ({ ...profile, avatar: { ...profile.avatar, name: 'Ada' } })),
        store.update(key, profile => ({ ...profile, home: { ...profile.home, name: `${profile.avatar.name}’s Studio` } })),
      ]);
    } finally { store.close(); }
    const reopened = await openStore(path);
    try {
      assert.equal(reopened.get(key).avatar.name, 'Ada');
      assert.equal(reopened.get(key).home.name, 'Ada’s Studio');
      assert.equal(reopened.get(key).home.id, id);
    } finally { reopened.close(); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('two clients share a room, then isolate movement and chat by room and visit a showcase', { timeout: 12_000 }, async t => {
  const { http, io: server } = await createWorld({ fetch: fixtureFetch });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const connect = (key: string): Client => io(url, { auth: { key }, autoConnect: false, reconnection: false, transports: ['websocket'] });
  const a = connect('a'.repeat(64));
  const b = connect('b'.repeat(64));
  t.after(async () => { a.disconnect(); b.disconnect(); await server.close(); });
  const first = event(a, 'world:ready');
  a.connect();
  const ready = await first;
  assert.equal(ready.snapshot.room.id, 'commons');
  const second = event(b, 'world:ready');
  b.connect();
  assert.equal((await second).snapshot.players.length, 2);
  const move = event(b, 'player:moved');
  a.emit('player:move', { x: 1, y: 0 });
  assert.equal((await move).player.x, spawn.x + 1);
  const chat = event(b, 'chat:message');
  assert.ok((await a.timeout(1000).emitWithAck('chat:send', 'Hello there')).ok);
  assert.equal((await chat).message.text, 'Hello there');
  const wave = event(b, 'room:emote');
  assert.ok((await a.timeout(1000).emitWithAck('player:emote', 'wave')).ok);
  assert.equal((await wave).reaction.playerId, ready.self.id);
  const heart = event(b, 'room:emote');
  assert.ok((await a.timeout(1000).emitWithAck('player:emote', 'heart')).ok);
  assert.equal((await heart).reaction.emote, 'heart');
  const dance = event(b, 'room:emote');
  assert.ok((await a.timeout(1000).emitWithAck('chat:send', '/dance')).ok);
  assert.equal((await dance).reaction.emote, 'dance');
  const laboratory = value<Snapshot>(await b.timeout(1000).emitWithAck('room:join', 'lab'));
  assert.equal(laboratory.players.length, 1);
  assert.deepEqual(laboratory.messages, []);
  let leak = false;
  a.once('chat:message', () => { leak = true; });
  a.once('room:emote', () => { leak = true; });
  assert.ok((await b.timeout(1000).emitWithAck('chat:send', 'Only in the Lab')).ok);
  assert.ok((await b.timeout(1000).emitWithAck('player:emote', 'celebrate')).ok);
  assert.equal(leak, false);
  assert.ok((await a.timeout(1000).emitWithAck('avatar:save', { ...defaultAvatar, name: 'Ada' })).ok);
  const home = value<Room>(await a.timeout(1500).emitWithAck('github:import', 'testdev'));
  assert.equal(home.name, 'Ada’s Studio');
  assert.equal(home.id, ready.home.id);
  const visit = value<Snapshot>(await b.timeout(1000).emitWithAck('room:join', home.id));
  assert.equal(visit.room.projects[0].name, 'pixel-playground');
  const joined = event(b, 'room:players');
  assert.ok((await a.timeout(1000).emitWithAck('room:join', home.id)).ok);
  assert.equal((await joined).players.length, 2);
  const departed = event(b, 'room:players');
  a.disconnect();
  assert.equal((await departed).players.length, 1);
});

test('studio settings and hidden repositories survive restart and GitHub refresh', { timeout: 12_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devworld-studios-'));
  const dataPath = join(directory, 'world.json');
  const clients: Client[] = [];
  const servers: Awaited<ReturnType<typeof createWorld>>[] = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    for (const server of servers) await server.io.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function open() {
    const world = await createWorld({ fetch: fixtureFetch, dataPath });
    servers.push(world);
    await new Promise<void>(resolve => world.http.listen(0, '127.0.0.1', resolve));
    const address = world.http.address();
    assert.ok(address && typeof address !== 'string');
    const client: Client = io(`http://127.0.0.1:${address.port}`, { auth: { key: 'c'.repeat(64) }, autoConnect: false });
    clients.push(client);
    const ready = event(client, 'world:ready');
    client.connect();
    return { world, client, ready: await ready };
  }

  const { world, client } = await open();
  const imported = value<Room>(await client.timeout(1000).emitWithAck('github:import', 'gallerydev'));
  assert.equal(imported.projects.length, 6);
  const featured = ['gallery-9', 'gallery-3'].map(name => `https://github.com/gallerydev/${name}`);
  const draft = { name: 'Tiny Tools', description: 'An open-source workshop.', style: 'night' as const, featured };
  const saved = value<Room>(await client.timeout(1000).emitWithAck('studio:save', draft));
  assert.equal(saved.style, 'night');
  assert.deepEqual(saved.projects.map(project => project.name), ['gallery-9', 'gallery-3']);
  client.disconnect();
  await world.io.close();
  servers.pop();

  const reopened = await open();
  assert.equal(reopened.ready.home.name, 'Tiny Tools');
  assert.equal(reopened.ready.library.length, 24);
  assert.ok((await reopened.client.timeout(1000).emitWithAck('avatar:save', { ...defaultAvatar, name: 'New Name' })).ok);
  const refreshed = value<Room>(await reopened.client.timeout(1000).emitWithAck('github:import', 'gallerydev'));
  assert.equal(refreshed.name, 'Tiny Tools');
  assert.equal(refreshed.description, draft.description);
  assert.deepEqual(refreshed.projects.map(project => project.url), featured);
});

test('opening a public room deduplicates concurrent builds and saves the room', { timeout: 8000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'devworld-public-'));
  const dataPath = join(directory, 'world.json');
  let requests = 0;
  const world = await createWorld({ dataPath, fetch: (input, options) => { requests++; return fixtureFetch(input, options); } });
  t.after(async () => { await world.io.close(); await rm(directory, { recursive: true, force: true }); });
  await new Promise<void>(resolve => world.http.listen(0, '127.0.0.1', resolve));
  const address = world.http.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/u/`;
  const replies = await Promise.all([fetch(`${url}gallerydev`), fetch(`${url}GalleryDev`)]);
  const [first, second] = await Promise.all(replies.map(reply => reply.json() as Promise<Room>));
  assert.equal(first.id, 'github-gallerydev');
  assert.equal(first.projects.length, 6);
  assert.deepEqual(first, second);
  assert.equal(requests, 3);
  const saved = await openStore(dataPath);
  try { assert.deepEqual(saved.room(first.id), first); } finally { saved.close(); }
  assert.equal((await fetch(`${url}does-not-exist`)).status, 404);
});

test('only proof of profile ownership grants wall deletion', { timeout: 9000 }, async t => {
  let bio = '';
  const world = await createWorld({ fetch: async (input, options) => {
    const response = await fixtureFetch(input, options);
    if (new URL(String(input)).pathname !== '/users/testdev') return response;
    return Response.json({ ...await response.json(), bio });
  } });
  await new Promise<void>(resolve => world.http.listen(0, '127.0.0.1', resolve));
  const address = world.http.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const room = await (await fetch(`${url}/api/u/testdev`)).json() as Room;
  const connect = (character: string): Client => io(url, { auth: { key: character.repeat(64), room: room.id }, autoConnect: false });
  const guest = connect('a');
  const owner = connect('b');
  t.after(async () => { guest.disconnect(); owner.disconnect(); await world.io.close(); });
  const appeared = [event(guest, 'world:ready'), event(owner, 'world:ready')];
  guest.connect(); owner.connect(); await Promise.all(appeared);
  const notice = event(owner, 'room:update');
  assert.ok((await guest.timeout(1000).emitWithAck('wall:add', 'hello from the workshop')).ok);
  assert.equal((await guest.timeout(1000).emitWithAck('wall:add', 'too fast')).ok, false);
  const note = (await notice).notes?.[0];
  assert.ok(note);
  assert.equal((await guest.timeout(1000).emitWithAck('wall:remove', note.id)).ok, false);
  const hidden = event(owner, 'room:update');
  assert.ok((await guest.timeout(1000).emitWithAck('wall:report', note.id)).ok);
  assert.deepEqual((await hidden).notes, []);
  assert.deepEqual((await (await fetch(`${url}/api/u/testdev`)).json()).notes, []);
  assert.deepEqual((await guest.timeout(1000).emitWithAck('wall:access', 'status')).value, { owner: false });
  assert.equal((await guest.timeout(1000).emitWithAck('wall:restore', note.id)).ok, false);
  const claim = await owner.timeout(1000).emitWithAck('wall:access', 'start');
  assert.ok(claim.ok && claim.value.code);
  bio = `Verification: ${claim.value.code}`;
  const verified = await owner.timeout(1000).emitWithAck('wall:access', 'verify');
  assert.ok(verified.ok && verified.value.owner);
  assert.equal(verified.value.pending?.[0]?.id, note.id);
  const restored = event(guest, 'room:update');
  assert.ok((await owner.timeout(1000).emitWithAck('wall:restore', note.id)).ok);
  assert.deepEqual((await restored).notes, [{ ...note, reportable: false }]);
  assert.equal((await guest.timeout(1000).emitWithAck('wall:report', note.id)).ok, false);
  const removal = event(guest, 'room:update');
  assert.ok((await owner.timeout(1000).emitWithAck('wall:remove', note.id)).ok);
  assert.deepEqual((await removal).notes, []);
  const png = await fetch(`${url}/og/testdev.png`);
  assert.equal(png.status, 200);
  const bytes = Buffer.from(await png.arrayBuffer());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, 630]);
  assert.match(await (await fetch(`${url}/badge/testdev.svg`)).text(), /2 online/);
  const roast = await fetch(`${url}/og/testdev/roast.png`);
  assert.equal(roast.status, 200);
  assert.match(roast.headers.get('cache-control') ?? '', /max-age=86400/);
  const roastBytes = Buffer.from(await roast.arrayBuffer());
  assert.deepEqual([roastBytes.readUInt32BE(16), roastBytes.readUInt32BE(20)], [1200, 630]);
  assert.notDeepEqual(roastBytes, bytes);
  assert.equal((await guest.timeout(1000).emitWithAck('room:delete', room.id)).ok, false);
  const relocated = event(guest, 'world:ready');
  assert.ok((await owner.timeout(1000).emitWithAck('room:delete', room.id)).ok);
  assert.equal((await relocated).snapshot.room.id, 'commons');
  for (const path of ['/api/u/testdev', '/og/testdev.png', '/og/testdev/roast.png', '/badge/testdev.svg',
    '/badge/testdev/room.svg', '/api/rooms/testdev', '/api/card/testdev.json']) {
    assert.equal((await fetch(url + path)).status, 410);
  }
});
