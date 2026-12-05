import express, { type Request, type Response } from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { Server, type Socket } from 'socket.io';
import {
  cleanText, commons, emotes, githubLogin, githubRoomId, lab, isWalkable, movePlayer, parseAvatar, projectTiles, spawn, studioStyles,
  type ClientEvents, type Message, type Player, type Room, type ServerEvents, type Snapshot,
} from '../shared/world.ts';
import { createGitHubImporter, GitHubError } from './github.ts';
import { githubActivity } from './activity.ts';
import { buildLayout, inactivityDays, roomMood } from '../shared/layout.ts';
import { recordRoomObservation } from '../shared/replay.ts';
import { cityLanguage, roomNeighbors, visibleDoors } from '../shared/city.ts';
import type { AnalyticsConfig } from '../shared/analytics.ts';
import { badge, discoverRooms, drawShareCard, rarityLine, roastLine, roomCard, socialHead } from './share.ts';
import { animatedRoomSvg } from './room-svg.ts';
import { watchPushes } from './pushes.ts';
import { guestNoteAllowed, limitByKey, normalizeNote, textAllowed } from './limits.ts';
import { openStore } from './store.ts';
import { QueueFullError, requestQueue } from './queue.ts';

type WorldSocket = Socket<ClientEvents, ServerEvents>;
type Session = { key: string; room: string; player: Player; lastMove: number; lastChat: number; lastEmote: number; lastImport: number; lastSave: number; pendingImport: boolean;
  claim?: { roomId: string; code: string; expiresAt: number; checkedAt: number } };
const missingProjects = 'Your project library changed. Reopen the editor and choose from the current repositories.';

export async function createWorld(options: { dataPath?: string; githubToken?: string; fetch?: typeof fetch; staticDir?: string; publicOrigin?: string; trustProxy?: boolean; analytics?: AnalyticsConfig | null } = {}) {
  const store = await openStore(options.dataPath);
  const importShowcase = createGitHubImporter(options.githubToken, options.fetch);
  const activity = githubActivity(options.githubToken, options.fetch);
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy) app.set('trust proxy', 1);
  const canonicalOrigin = options.publicOrigin ? new URL(options.publicOrigin).origin : undefined;
  const allowImport = limitByKey(9, 600_000);
  const allowRefresh = limitByKey(options.githubToken ? 10 : 1, options.githubToken ? 60_000 : 300_000);
  const allowNote = limitByKey(1, 15_000);
  const allowNoteAddress = limitByKey(12, 60_000);
  const allowReport = limitByKey(3, 60_000);
  const allowReportAddress = limitByKey(12, 60_000);
  const allowUnlock = limitByKey(3, 600_000);
  const allowUnlockAddress = limitByKey(8, 600_000);
  const allowClaimAddress = limitByKey(8, 600_000);
  const queueImport = requestQueue(3, 18);
  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  app.get('/api/analytics', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (options.analytics) res.json(options.analytics);
    else res.sendStatus(204);
  });
  app.get('/api/discover', (_req, res) => { res.json(discoverRooms(store.rooms())); });
  app.get('/api/city', (_req, res) => {
    const counts = onlineCounts();
    res.json([...builtInRooms.values(), ...store.rooms()].map(room => ({
      id: room.id, name: room.name, description: room.description, theme: room.theme, occupants: counts.get(room.id) ?? 0,
      githubLogin: room.profile?.login, stars: room.metrics?.stars ?? 0,
      language: cityLanguage(room),
    })));
  });
  app.get('/api/u/:user/doors', async (req, res) => {
    const login = githubLogin(req.params.user);
    const room = login && findRoom(githubRoomId(login));
    if (!room || !room.profile || !room.builtAt) { res.json([]); return; }
    try {
      res.json(visibleDoors(await getNeighbors(room)));
    } catch { res.json([]); }
  });
  const cards = new Map<string, { version: string; png: Buffer }>();
  const animatedCards = new Map<string, { version: string; svg: string }>();
  const cardCache = 'public, max-age=3600, stale-while-revalidate=86400';
  const originFor = (req: Request) => canonicalOrigin ?? new URL(`${req.protocol}://${req.get('host')}`).origin;
  function roomError(res: Response, error: unknown) {
    res.set('Cache-Control', 'no-store');
    if (error instanceof GitHubError && error.status === 429) res.set('Retry-After', String(error.retryAfterSeconds ?? 60));
    if (error instanceof QueueFullError) res.set('Retry-After', '15');
    res.status(error instanceof GitHubError ? error.status : error instanceof QueueFullError ? 429 : 503)
      .json({ error: error instanceof GitHubError || error instanceof QueueFullError ? error.message : 'GitHub or the workshop is unavailable. Try again shortly.' });
  }
  app.get(['/api/rooms/:user', '/badge/:user/room.svg'], async (req, res) => {
    try {
      const room = await openPublicRoom(req.params.user, req.ip ?? 'unknown');
      const version = `${room.builtAt}:${room.refreshedAt}:${room.layout?.vitality}`;
      let card = animatedCards.get(room.id);
      if (!card || card.version !== version) {
        card = { version, svg: animatedRoomSvg(room) };
        if (animatedCards.size >= 64) animatedCards.delete(animatedCards.keys().next().value!);
        animatedCards.set(room.id, card);
      }
      res.set('Cache-Control', cardCache)
        .set('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox")
        .set('X-Content-Type-Options', 'nosniff').type('svg').send(card.svg);
    } catch (error) { roomError(res, error); }
  });
  app.get('/api/card/:user.json', async (req, res) => {
    try {
      const room = await openPublicRoom(req.params.user, req.ip ?? 'unknown');
      res.set('Cache-Control', cardCache).json(roomCard(originFor(req), room));
    } catch (error) { roomError(res, error); }
  });
  app.get(['/og/:user.png', '/og/:user/roast.png'], async (req, res) => {
    try {
      const room = await openPublicRoom(req.params.user, req.ip ?? 'unknown');
      const roast = req.path.endsWith('/roast.png') ? roastLine(room) : undefined;
      const rarity = rarityLine(room, store.rooms());
      const neighbors = await getNeighbors(room).then(doors => doors.filter(door => !door.locked).length, () => undefined);
      const variant = `${room.id}:${roast ? 'roast' : 'room'}`;
      const version = `${room.builtAt}:${room.refreshedAt}:${room.metrics ? inactivityDays(room.metrics) : ''}:${roast ?? rarity}:${neighbors}`;
      let saved = cards.get(variant);
      if (!saved || saved.version !== version) {
        saved = { version, png: drawShareCard(room, { rarity, roast, neighbors }) };
        if (cards.size >= 48) cards.delete(cards.keys().next().value!);
        cards.set(variant, saved);
      }
      res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800').type('png').send(saved.png);
    } catch (error) { res.set('Cache-Control', 'no-store').sendStatus(error instanceof GitHubError ? error.status : 503); }
  });
  app.get('/badge/:user.svg', (req, res) => {
    const login = githubLogin(req.params.user);
    if (!login) { res.sendStatus(400); return; }
    if (store.isDeleted(githubRoomId(login))) { res.set('Cache-Control', 'no-store').sendStatus(410); return; }
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800').type('svg').send(badge(playersIn(githubRoomId(login)).length));
  });
  app.get('/api/u/:user', async (req, res) => {
    const login = githubLogin(req.params.user);
    const id = login && githubRoomId(login);
    const newBuild = id && !findRoom(id) && !generating.has(id);
    try {
      const room = await openPublicRoom(req.params.user, req.ip ?? 'unknown', req.query.replay === '1');
      if (newBuild) res.set('X-DevWorld-Room-Created', '1');
      res.set('Cache-Control', 'no-store').json(room);
    }
    catch (error) {
      roomError(res, error);
    }
  });
  app.use('/api', (_req, res) => { res.sendStatus(404); });
  if (options.staticDir) {
    app.use(express.static(options.staticDir));
    const index = resolve(join(options.staticDir, 'index.html'));
    app.get(['/room/:id', '/city'], (_req, res) => { res.sendFile(index); });
    app.get('/u/:user', async (req, res) => {
      const login = githubLogin(req.params.user);
      if (!login) { res.sendFile(index); return; }
      if (store.isDeleted(githubRoomId(login))) { res.set('Cache-Control', 'no-store').status(410).sendFile(index); return; }
      const origin = originFor(req);
      const html = await readFile(index, 'utf8');
      res.type('html').send(html.replace('</head>', `${socialHead(origin, login)}</head>`));
    });
  }
  const http = createServer(app);
  const io = new Server<ClientEvents, ServerEvents>(http, { maxHttpBufferSize: 4096 });
  const sessions = new Map<string, Session>();
  const messages = new Map<string, Message[]>();
  const occupiedSince = new Map<string, number>();
  const homeChannel = (key: string) => `home:${key}`;
  const roomChannel = (id: string) => `room:${id}`;

  const builtInRooms = new Map([[commons.id, commons], [lab.id, lab]]);
  const findRoom = (id: string) => builtInRooms.get(id) ?? store.room(id);
  const pollPushes = watchPushes(activity.events, (roomId, repo) => io.to(roomChannel(roomId)).emit('room:delivery', { roomId, repo }), options.githubToken ? 8 : 1);
  const clock = setInterval(() => {
    const active = [...new Set([...sessions.values()].map(session => session.room))];
    void pollPushes(active.flatMap(id => {
      const room = findRoom(id);
      return room?.builtAt && room.profile ? [{ id, login: room.profile.login.toLowerCase(), occupiedSince: occupiedSince.get(id) }] : [];
    }));
  }, 180_000);
  clock.unref();
  http.once('close', () => { clearInterval(clock); store.close(); });
  async function getNeighbors(room: Room) {
    if (!room.profile) return [];
    const relations = await queueImport(() => importShowcase.relations(room.profile!.login.toLowerCase()));
    return roomNeighbors(room.id, relations.followers, relations.following, store.rooms(), store.isDeleted);
  }
  const generating = new Map<string, Promise<Room>>();
  async function openPublicRoom(value: unknown, address: string, replay = false) {
    const login = githubLogin(value);
    if (!login) throw new GitHubError(400, 'Enter a valid GitHub username.');
    const id = githubRoomId(login);
    const removed = () => new GitHubError(410, 'The owner removed this room. Try another GitHub username.');
    if (store.isDeleted(id)) throw removed();
    let existing = findRoom(id);
    if (existing?.layout && !existing.layout.plan && existing.metrics) {
      existing = await store.updatePublic(id, room => ({ ...room, layout: buildLayout(login, room.metrics!, room.projects.length) }));
      syncPublicRoom(existing);
    }
    if (existing?.layout) {
      if (replay && !existing.observations) {
        const pending = generating.get(id) ?? (allowRefresh('background') ? scheduleBuild(login, id, true) : undefined);
        if (pending) {
          const room = await pending.catch(() => existing!);
          if (store.isDeleted(id)) throw removed();
          return visibleRoom(room);
        }
      }
      if (Date.now() - (existing.refreshedAt ?? existing.builtAt ?? 0) >= 600_000 && !generating.has(id) && allowRefresh('background')) {
        void scheduleBuild(login, id, true).catch(() => {});
      }
      return visibleRoom(existing);
    }
    const pending = generating.get(id);
    if (pending) return visibleRoom(await pending);
    if (generating.size >= 12) throw new GitHubError(429, 'The workshop is full. Try again shortly.', 15);
    if (!allowImport(address)) throw new GitHubError(429, 'The workshop needs a breather. Try that room again in a little while.', 600);
    return visibleRoom(await scheduleBuild(login, id, !!existing));
  }
  function scheduleBuild(login: string, id: string, refresh: boolean) {
    const build = queueImport(async () => {
      const [showcase, recent] = await Promise.all([importShowcase(login, true), activity.summary(login)]);
      const { profile } = showcase;
      const projects = showcase.projects.slice(0, projectTiles.length);
      const create = (current?: Room): Room => {
        const now = Date.now();
        const observed = recent.source === 'unavailable' && current?.metrics ? current.metrics : recent;
        const metrics = { streak: observed.streak, commits: observed.commits, source: observed.source,
          lastActiveAt: observed.lastActiveAt, observedAt: observed.observedAt, ...showcase.metrics };
        return { ...current, id, name: `${profile.login}’s Room`, description: profile.bio ?? 'A room built from public GitHub activity.',
          theme: 'studio', profile, projects, builtAt: current?.builtAt ?? now, refreshedAt: now, metrics,
          languageYears: showcase.languageYears, observations: recordRoomObservation(current, metrics, now),
          layout: buildLayout(login, metrics, projects.length, now) };
      };
      const room = refresh ? await store.updatePublic(id, create) : await store.savePublic(create());
      syncPublicRoom(room);
      return room;
    });
    generating.set(id, build);
    void build.then(() => generating.delete(id), () => generating.delete(id));
    return build;
  }
  function playersIn(roomId: string) {
    return [...sessions.values()].filter(session => session.room === roomId).map(session => session.player);
  }
  function onlineCounts() {
    const counts = new Map<string, number>();
    for (const { room } of sessions.values()) counts.set(room, (counts.get(room) ?? 0) + 1);
    return counts;
  }
  function visibleRoom(room: Room): Room {
    const notes = room.notes?.filter(note => !note.reportedAt).map(({ id, name, text, at, reviewedAt }) => ({
      id, name, text, at, ...(reviewedAt ? { reportable: false as const } : {}),
    }));
    const visible = notes ? { ...room, notes } : room;
    return room.layout && room.metrics ? { ...visible, layout: { ...room.layout, ...roomMood(room.metrics) } } : visible;
  }
  function syncPublicRoom(room: Room) {
    for (const session of sessions.values()) if (session.room === room.id && !isWalkable(session.player, room)) {
      session.player = { ...session.player, ...availableSpawn(room) };
    }
    io.to(roomChannel(room.id)).emit('room:update', visibleRoom(room));
    publishPlayers(room.id);
    publishRooms();
  }
  function publishRooms() {
    const counts = onlineCounts();
    io.emit('world:rooms', [...builtInRooms.values(), ...store.rooms()].filter(room => room.theme !== 'studio' || room.profile || room.style || counts.has(room.id)).map(room => ({
      id: room.id, name: room.name, description: room.description, theme: room.theme, occupants: counts.get(room.id) ?? 0,
      githubLogin: room.profile?.login,
    })));
  }
  function publishPlayers(roomId: string) {
    const players = playersIn(roomId);
    if (players.length === 0) { messages.delete(roomId); occupiedSince.delete(roomId); }
    io.to(roomChannel(roomId)).emit('room:players', { roomId, players });
  }
  function availableSpawn(room: Room) {
    const occupants = playersIn(room.id);
    const positions = [spawn, { x: 6, y: 4 }, { x: 4, y: 6 }, { x: 7, y: 5 }, { x: 3, y: 4 }, { x: 6, y: 6 }];
    return positions.find(point => isWalkable(point, room) && !occupants.some(player => player.x === point.x && player.y === point.y)) ?? spawn;
  }
  function enter(socket: WorldSocket, session: Session, room: Room): Snapshot {
    const previous = session.room;
    if (previous !== room.id) {
      if (previous) void socket.leave(roomChannel(previous));
      session.player = { ...session.player, ...availableSpawn(room), direction: 'se' };
      if (!occupiedSince.has(room.id)) occupiedSince.set(room.id, Date.now());
      session.room = room.id;
      void socket.join(roomChannel(room.id));
      if (previous) publishPlayers(previous);
    }
    return { room: visibleRoom(room), players: playersIn(room.id), messages: messages.get(room.id) ?? [] };
  }
  function publishHome(home: Room, key: string) {
    for (const session of sessions.values()) {
      if (session.room === home.id && !isWalkable(session.player, home)) {
        session.player = { ...session.player, ...availableSpawn(home) };
      }
    }
    io.to([roomChannel(home.id), homeChannel(key)]).emit('room:update', home);
    publishPlayers(home.id);
    publishRooms();
  }

  io.use((socket, next) => {
    const { key } = socket.handshake.auth;
    if (typeof key !== 'string' || !/^[\da-f]{64}$/.test(key)) return next(new Error('This session could not be identified. Refresh to try again.'));
    next();
  });

  io.on('connection', socket => {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    const address = options.trustProxy && typeof forwarded === 'string' ? forwarded.split(',').at(-1)?.trim() || socket.handshake.address : socket.handshake.address;
    const key = createHash('sha256').update(socket.handshake.auth.key).digest('hex');
    const { avatar, home, library } = store.get(key);
    const requested = socket.handshake.auth.room;
    const initial = typeof requested === 'string' ? findRoom(requested) : undefined;
    const session: Session = {
      key, room: '', player: { id: socket.id, ...spawn, avatar, direction: 'se' },
      lastMove: 0, lastChat: 0, lastEmote: 0, lastImport: 0, lastSave: 0, pendingImport: false,
    };
    sessions.set(socket.id, session);
    void socket.join(homeChannel(key));
    const snapshot = enter(socket, session, initial ?? commons);
    socket.emit('world:ready', {
      self: session.player, home, library: library ?? home.projects, snapshot,
      notice: requested && !initial ? 'That room could not be found. You’re in The Commons.' : undefined,
    });
    publishPlayers(session.room);
    publishRooms();

    socket.on('room:join', async (id, done) => {
      if (typeof done !== 'function' || typeof id !== 'string') return;
      let room = findRoom(id);
      if (!room && id === store.get(key).home.id) {
        try { room = (await store.update(key, profile => profile)).home; }
        catch { return done({ ok: false, error: 'Your studio could not be opened. Try again.' }); }
      }
      if (!socket.connected) return;
      if (!room) return done({ ok: false, error: 'That room could not be found.' });
      done({ ok: true, value: enter(socket, session, room) });
      publishPlayers(room.id);
      publishRooms();
    });

    socket.on('player:move', delta => {
      const now = Date.now();
      if (now - session.lastMove < 70) return;
      session.lastMove = now;
      const room = findRoom(session.room);
      if (!room) return;
      const player = movePlayer(session.player, delta, room);
      if (player === session.player) return;
      session.player = player;
      io.to(roomChannel(room.id)).emit('player:moved', { roomId: room.id, player });
    });

    socket.on('avatar:save', async (value, done) => {
      if (typeof done !== 'function') return;
      const avatar = parseAvatar(value);
      if (!avatar || !textAllowed(avatar.name, false)) return done({ ok: false, error: 'Enter a display name and choose an outfit, skin tone, and hairstyle.' });
      if (Date.now() - session.lastSave < 350) return done({ ok: false, error: 'Give your last change a moment to save.' });
      session.lastSave = Date.now();
      let home: Room;
      try {
        ({ home } = await store.update(key, profile => ({ ...profile, avatar, home: {
          ...profile.home, name: profile.customName ? profile.home.name : `${avatar.name}’s Studio`,
        } })));
      } catch {
        return done({ ok: false, error: 'Your avatar could not be saved. Try again.' });
      }
      const touchedRooms = new Set<string>();
      for (const other of sessions.values()) {
        if (other.key !== key) continue;
        other.player = { ...other.player, avatar };
        touchedRooms.add(other.room);
      }
      for (const roomId of touchedRooms) if (roomId !== home.id) publishPlayers(roomId);
      publishHome(home, key);
      done({ ok: true, value: avatar });
    });

    function sendEmote(emote: typeof emotes[number]) {
      const now = Date.now();
      if (now - session.lastEmote < 1200) return { ok: false, error: 'Wait a moment before reacting again.' } as const;
      session.lastEmote = now;
      const { id: playerId, avatar: { name } } = session.player;
      io.to(roomChannel(session.room)).emit('room:emote', { roomId: session.room, reaction: { playerId, name, emote } });
      return { ok: true, value: undefined } as const;
    }

    socket.on('chat:send', (value, done) => {
      if (typeof done !== 'function') return;
      const text = cleanText(value, 240);
      if (!text) return done({ ok: false, error: 'Write a message first.' });
      if (text.toLowerCase() === '/dance') return done(sendEmote('dance'));
      if (!textAllowed(text)) return done({ ok: false, error: 'That message was blocked. Keep chat friendly.' });
      const now = Date.now();
      if (now - session.lastChat < 650) return done({ ok: false, error: 'Wait a moment before sending another message.' });
      session.lastChat = now;
      const { name, outfit } = session.player.avatar;
      const message: Message = { id: randomUUID(), playerId: socket.id, name, outfit, text, at: now };
      messages.set(session.room, [...(messages.get(session.room) ?? []).slice(-39), message]);
      io.to(roomChannel(session.room)).emit('chat:message', { roomId: session.room, message });
      done({ ok: true, value: undefined });
    });

    socket.on('player:emote', (emote, done) => {
      if (typeof done !== 'function') return;
      if (!emotes.includes(emote)) return done({ ok: false, error: 'Choose a reaction.' });
      done(sendEmote(emote));
    });

    socket.on('door:unlock', async (value, done) => {
      if (typeof done !== 'function') return;
      const login = githubLogin(value);
      const room = findRoom(session.room);
      if (!login || !room?.builtAt || !room.profile) return done({ ok: false, error: 'Choose a door in a GitHub room.' });
      try {
        const door = (await getNeighbors(room)).find(candidate => candidate.login === login);
        if (!door || session.room !== room.id) return done({ ok: false, error: 'That door is unavailable.' });
        if (!door.locked) return done({ ok: true, value: door });
        if (!allowUnlock(key) || !allowUnlockAddress(address)) return done({ ok: false, error: 'You’ve unlocked several doors. Try again in a few minutes.' });
        const neighbor = await openPublicRoom(login, address);
        done({ ok: true, value: { ...door, locked: false, name: neighbor.name } });
      } catch (error) {
        done({ ok: false, error: error instanceof GitHubError || error instanceof QueueFullError ? error.message : 'The workshop couldn’t open that door. Try again shortly.' });
      }
    });

    const pendingNotes = (room: Room) => (room.notes ?? []).filter(note => note.reportedAt);
    socket.on('wall:access', async (action, done) => {
      if (typeof done !== 'function') return;
      const room = findRoom(session.room);
      if (!room?.builtAt || !room.profile) return done({ ok: false, error: 'This room has no guestbook.' });
      if (store.wallOwner(room.id) === key) return done({ ok: true, value: { owner: true, pending: pendingNotes(room) } });
      if (action === 'status') return done({ ok: true, value: { owner: false } });
      const now = Date.now();
      if (action === 'start') {
        if (session.claim?.roomId !== room.id || session.claim.expiresAt <= now) {
          session.claim = { roomId: room.id, code: `devworld-${randomBytes(12).toString('hex')}`, expiresAt: now + 15 * 60_000, checkedAt: 0 };
        }
        return done({ ok: true, value: { owner: false, code: session.claim.code } });
      }
      const claim = session.claim;
      if (action !== 'verify' || claim?.roomId !== room.id || claim.expiresAt <= now) return done({ ok: false, error: 'Get a fresh verification code first.' });
      if (now - claim.checkedAt < 5000) return done({ ok: false, error: 'Wait a few seconds before checking again.' });
      if (!allowClaimAddress(address)) return done({ ok: false, error: 'Too many bio checks. Try again later.' });
      claim.checkedAt = now;
      try {
        if (!await queueImport(() => importShowcase.verifyBio(room.profile!.login.toLowerCase(), claim.code))) return done({ ok: false, error: 'The code isn’t visible in the GitHub bio yet.' });
        if (session.claim !== claim || session.room !== room.id || claim.expiresAt <= Date.now()) return done({ ok: false, error: 'This code expired. Get a fresh verification code.' });
        const updated = await store.updatePublic(room.id, current => current, key);
        session.claim = undefined;
        done({ ok: true, value: { owner: true, pending: pendingNotes(updated) } });
      } catch { done({ ok: false, error: 'GitHub could not verify the code. Try again later.' }); }
    });

    socket.on('wall:add', async (value, done) => {
      if (typeof done !== 'function') return;
      const room = findRoom(session.room);
      if (!room?.builtAt) return done({ ok: false, error: 'This room has no guestbook.' });
      const note = cleanText(value, 80);
      if (!note) return done({ ok: false, error: 'Write a note first.' });
      if (!guestNoteAllowed(note)) return done({ ok: false, error: 'Keep sticky notes friendly and leave out links or repeated spam.' });
      const now = Date.now();
      if (!allowNote(key, now) || !allowNoteAddress(address, now)) return done({ ok: false, error: 'Wait a moment before leaving another note.' });
      try {
        const updated = await store.updatePublic(room.id, current => {
          const notes = current.notes ?? [];
          if (notes.length >= 12) throw new Error('The wall is full.');
          if (notes.some(existing => normalizeNote(existing.text) === normalizeNote(note))) throw new Error('That note is already on the wall.');
          return { ...current, notes: [...notes, { id: randomUUID(), text: note, name: session.player.avatar.name, at: now }] };
        });
        io.to(roomChannel(room.id)).emit('room:update', visibleRoom(updated));
        done({ ok: true, value: undefined });
      } catch (error) {
        const reasons = ['The wall is full.', 'That note is already on the wall.'];
        done({ ok: false, error: error instanceof Error && reasons.includes(error.message) ? error.message : 'The note could not be saved.' });
      }
    });

    socket.on('wall:report', async (id, done) => {
      if (typeof done !== 'function') return;
      const room = findRoom(session.room);
      const note = room?.notes?.find(note => note.id === id && !note.reportedAt && !note.reviewedAt);
      if (!room?.builtAt || !note) return done({ ok: false, error: 'That note is unavailable or has already been reviewed.' });
      if (!allowReport(key) || !allowReportAddress(address)) return done({ ok: false, error: 'You’ve reported several notes. Try again in a minute.' });
      try {
        const updated = await store.updatePublic(room.id, current => ({
          ...current, notes: current.notes?.map(note => note.id === id && !note.reportedAt && !note.reviewedAt ? { ...note, reportedAt: Date.now() } : note),
        }));
        io.to(roomChannel(room.id)).emit('room:update', visibleRoom(updated));
        done({ ok: true, value: undefined });
      } catch { done({ ok: false, error: 'The report could not be saved.' }); }
    });

    function reviewNote(restore: boolean): ClientEvents['wall:remove'] {
      return async (id, done) => {
        if (typeof done !== 'function') return;
        const roomId = session.room;
        if (store.wallOwner(roomId) !== key) return done({ ok: false, error: 'Only the room owner can review notes.' });
        try {
          const updated = await store.updatePublic(roomId, room => {
            if (store.wallOwner(roomId) !== key) throw new Error('Owner changed');
            if (restore) return { ...room, notes: room.notes?.map(note =>
              note.id === id && note.reportedAt ? { id: note.id, name: note.name, text: note.text, at: note.at, reviewedAt: Date.now() } : note) };
            return { ...room, notes: room.notes?.filter(note => note.id !== id) };
          });
          io.to(roomChannel(roomId)).emit('room:update', visibleRoom(updated));
          done({ ok: true, value: undefined });
        } catch { done({ ok: false, error: 'The note could not be updated.' }); }
      };
    }
    socket.on('wall:remove', reviewNote(false));
    socket.on('wall:restore', reviewNote(true));

    socket.on('room:delete', async (id, done) => {
      if (typeof done !== 'function') return;
      if (id !== session.room || store.wallOwner(id) !== key) return done({ ok: false, error: 'Only the verified room owner can delete this room.' });
      try {
        await store.deletePublic(id, key);
        for (const variant of [`${id}:room`, `${id}:roast`]) cards.delete(variant);
        animatedCards.delete(id);
        for (const [socketId, guest] of sessions) {
          if (guest.room !== id) continue;
          const occupant = io.sockets.sockets.get(socketId);
          if (!occupant) continue;
          const { home, library } = store.get(guest.key);
          const snapshot = enter(occupant, guest, commons);
          occupant.emit('world:ready', { self: guest.player, home, library: library ?? home.projects,
            snapshot, notice: 'The owner removed this room. You’re in The Commons.' });
        }
        publishPlayers(commons.id);
        publishRooms();
        done({ ok: true, value: undefined });
      } catch { done({ ok: false, error: 'The room could not be removed.' }); }
    });

    socket.on('studio:save', async (draft, done) => {
      if (typeof done !== 'function') return;
      if (!draft || typeof draft !== 'object') return done({ ok: false, error: 'Check your studio settings.' });
      const { style, featured } = draft;
      const name = cleanText(draft.name, 40);
      const description = cleanText(draft.description, 140);
      if (!textAllowed(name, false) || !textAllowed(description, false)) return done({ ok: false, error: 'Keep the room name and description friendly and leave out links.' });
      if (!name || !studioStyles.includes(style) || !Array.isArray(featured) || featured.length > projectTiles.length ||
          !featured.every(url => typeof url === 'string') || new Set(featured).size !== featured.length) {
        return done({ ok: false, error: 'Enter a room name, choose a theme, and select up to six projects.' });
      }
      if (Date.now() - session.lastSave < 350) return done({ ok: false, error: 'Give your last change a moment to save.' });
      session.lastSave = Date.now();
      try {
        const { home } = await store.update(key, profile => {
          const library = new Map((profile.library ?? profile.home.projects).map(project => [project.url, project]));
          const projects = featured.map(url => {
            const project = library.get(url);
            if (!project) throw new Error(missingProjects);
            return project;
          });
          return { ...profile, library: [...library.values()], customName: true, curated: true, home: { ...profile.home, name, description, style, projects } };
        });
        publishHome(home, key);
        done({ ok: true, value: home });
      } catch (error) {
        done({ ok: false, error: error instanceof Error && error.message === missingProjects ? missingProjects : 'Your studio could not be saved. Try again.' });
      }
    });

    socket.on('github:import', async (login, done) => {
      if (typeof done !== 'function') return;
      if (!githubLogin(login)) return done({ ok: false, error: 'Enter a valid GitHub username.' });
      if (session.pendingImport || Date.now() - session.lastImport < 1500) return done({ ok: false, error: 'Wait a moment before importing again.' });
      if (!allowImport(address)) return done({ ok: false, error: 'The workshop needs a breather. Try another import later.' });
      session.lastImport = Date.now();
      session.pendingImport = true;
      try {
        const showcase = await queueImport(() => importShowcase(login, true));
        const { home } = await store.update(key, profile => {
          const curated = !!profile.curated && profile.home.profile?.login.toLowerCase() === showcase.profile.login.toLowerCase();
          const available = new Map(showcase.projects.map(project => [project.url, project]));
          const projects = curated ? profile.home.projects.flatMap(({ url }) => available.get(url) ?? []) : showcase.projects.slice(0, projectTiles.length);
          return { ...profile, curated, library: showcase.projects, home: { ...profile.home, profile: showcase.profile, projects } };
        });
        io.to(homeChannel(key)).emit('studio:library', showcase.projects);
        publishHome(home, key);
        done({ ok: true, value: home });
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        done({ ok: false, error: /^(GitHub|No public|Enter a valid)/.test(reason) ? reason : 'The showcase could not be saved. Try again.' });
      } finally {
        session.pendingImport = false;
      }
    });

    socket.on('disconnect', () => {
      sessions.delete(socket.id);
      publishPlayers(session.room);
      publishRooms();
    });
  });

  return { http, io };
}
