import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { NeighborDoor } from '../shared/city.ts';
import { commons, defaultAvatar, emoteLabels, githubLogin, githubRoomId, githubRoomPath, lab, type Avatar, type ClientEvents, type Emote, type Point, type Project, type Reply, type Room, type RoomSummary, type ServerEvents, type Snapshot, type StudioDraft, type WallAccess } from '../shared/world.ts';

type Connection = Socket<ServerEvents, ClientEvents>;
export type Bubble = { text: string; expiresAt: number; kind: 'chat' | 'emote'; emote?: Emote };
export type Delivery = { repo: string; startedAt: number };
type WorldState = {
  snapshot: Snapshot; home: Room | null; library: Project[]; id: string; avatar: Avatar;
  bubbles: Record<string, Bubble>; reactionNotice: { text: string } | null; delivery: Delivery | null;
};
type Status = 'connecting' | 'connected' | 'disconnected';
const startingWorld: WorldState = {
  snapshot: { room: commons, players: [], messages: [] }, home: null, library: [], id: '', avatar: defaultAvatar,
  bubbles: {}, reactionNotice: null, delivery: null,
};
const startingRooms = [commons, lab].map(room => ({ ...room, occupants: 0 }));
const roomFromLocation = () => {
  const login = githubLogin(/^\/u\/([^/]+)\/?$/i.exec(location.pathname)?.[1]);
  return login ? githubRoomId(login) : /^\/room\/([a-z0-9-]+)\/?$/.exec(location.pathname)?.[1] ?? 'commons';
};
export const roomPath = (id: string) => id.startsWith('github-') ? githubRoomPath(id.slice(7)) : `/room/${id}`;
const unavailable = { ok: false, error: 'The connection was interrupted. Try again.' } as const;

function deviceKey() {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  try {
    const existing = localStorage.getItem('devworld.device');
    if (existing && /^[\da-f]{64}$/.test(existing)) return existing;
    localStorage.setItem('devworld.device', key);
  } catch { /* Private storage can be disabled by the browser. */ }
  return key;
}

export function useWorld(initialRoom?: Room) {
  const [world, setWorld] = useState(() => initialRoom ? { ...startingWorld, snapshot: { ...startingWorld.snapshot, room: initialRoom } } : startingWorld);
  const [rooms, setRooms] = useState<RoomSummary[]>(startingRooms);
  const [status, setStatus] = useState<Status>('connecting');
  const [notice, setNotice] = useState('');
  const [key] = useState(deviceKey);
  const socket = useRef<Connection | null>(null);

  const join = useCallback(async (id: string, navigate = true): Promise<Reply<Snapshot>> => {
    const connection = socket.current;
    if (!connection?.connected) return unavailable;
    let reply: Reply<Snapshot>;
    try { reply = await connection.timeout(5000).emitWithAck('room:join', id); }
    catch { return unavailable; }
    if (reply.ok) {
      setWorld(current => ({ ...current, snapshot: reply.value, bubbles: {}, reactionNotice: null, delivery: null }));
      setNotice('');
      if (navigate && location.pathname !== roomPath(id)) history.pushState(null, '', roomPath(id));
    }
    return reply;
  }, []);

  useEffect(() => {
    const connection: Connection = io({ autoConnect: false, auth: done => done({ key, room: roomFromLocation() }) });
    socket.current = connection;
    connection.on('world:ready', ({ self, home, library, snapshot, notice: warning }) => {
      setWorld({ snapshot, home, library: library ?? home.projects, id: self.id, avatar: self.avatar, bubbles: {}, reactionNotice: null, delivery: null });
      setStatus('connected');
      setNotice(warning ?? '');
      if (warning) history.replaceState(null, '', roomPath(snapshot.room.id));
    });
    connection.on('world:rooms', setRooms);
    connection.on('room:players', ({ roomId, players }) => setWorld(current => {
      if (current.snapshot.room.id !== roomId) return current;
      const present = new Set(players.map(player => player.id));
      const bubbles = Object.fromEntries(Object.entries(current.bubbles).filter(([id]) => present.has(id)));
      return { ...current, bubbles, avatar: players.find(player => player.id === current.id)?.avatar ?? current.avatar, snapshot: { ...current.snapshot, players } };
    }));
    connection.on('studio:library', library => setWorld(current => ({ ...current, library })));
    connection.on('room:update', room => setWorld(current => ({
      ...current, home: current.home?.id === room.id ? room : current.home,
      snapshot: current.snapshot.room.id === room.id ? { ...current.snapshot, room } : current.snapshot,
    })));
    connection.on('player:moved', ({ roomId, player }) => setWorld(current => {
      if (current.snapshot.room.id !== roomId) return current;
      const players = current.snapshot.players.map(previous => previous.id === player.id ? player : previous);
      return { ...current, snapshot: { ...current.snapshot, players } };
    }));
    connection.on('chat:message', ({ roomId, message }) => {
      const bubble: Bubble = { text: message.text, expiresAt: performance.now() + 4800, kind: 'chat' };
      setWorld(current => current.snapshot.room.id === roomId ? {
        ...current, snapshot: { ...current.snapshot, messages: [...current.snapshot.messages.slice(-39), message] },
        bubbles: { ...current.bubbles, [message.playerId]: bubble },
      } : current);
    });
    connection.on('room:emote', ({ roomId, reaction }) => {
      const { caption, bubble: text } = emoteLabels[reaction.emote];
      const bubble: Bubble = { text, expiresAt: performance.now() + 2800, kind: 'emote', emote: reaction.emote };
      setWorld(current => current.snapshot.room.id === roomId ? {
        ...current, bubbles: { ...current.bubbles, [reaction.playerId]: bubble },
        reactionNotice: { text: `${reaction.name} ${caption}.` },
      } : current);
    });
    connection.on('room:delivery', ({ roomId, repo }) => {
      const delivery = { repo, startedAt: performance.now() };
      setWorld(current => current.snapshot.room.id === roomId ? { ...current, delivery } : current);
    });
    connection.on('disconnect', () => setStatus('disconnected'));
    connection.on('connect_error', error => {
      setStatus('disconnected');
      if (!connection.active) setNotice(error.message);
    });
    connection.io.on('reconnect_attempt', () => setStatus('connecting'));
    const pop = async () => {
      if (!connection.connected) return;
      const reply = await join(roomFromLocation(), false);
      if (!reply.ok) setNotice(reply.error);
    };
    window.addEventListener('popstate', pop);
    connection.connect();
    return () => { window.removeEventListener('popstate', pop); connection.disconnect(); socket.current = null; };
  }, [join, key]);

  function move(delta: Point) { if (socket.current?.connected) socket.current.emit('player:move', delta); }
  async function chat(text: string): Promise<Reply> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(4500).emitWithAck('chat:send', text); }
    catch { return unavailable; }
  }
  async function save(avatar: Avatar): Promise<Reply<Avatar>> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(4500).emitWithAck('avatar:save', avatar); }
    catch { return unavailable; }
  }
  async function importGitHub(login: string): Promise<Reply<Room>> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(20_000).emitWithAck('github:import', login); }
    catch { return unavailable; }
  }
  async function saveStudio(draft: StudioDraft): Promise<Reply<Room>> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(4500).emitWithAck('studio:save', draft); }
    catch { return unavailable; }
  }
  async function react(emote: Emote): Promise<Reply> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(4500).emitWithAck('player:emote', emote); }
    catch { return unavailable; }
  }

  async function wallAccess(action: 'status' | 'start' | 'verify'): Promise<Reply<WallAccess>> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(9000).emitWithAck('wall:access', action); } catch { return unavailable; }
  }
  async function wallNote(action: 'wall:add' | 'wall:remove' | 'wall:report' | 'wall:restore', value: string): Promise<Reply> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(5000).emitWithAck(action, value); } catch { return unavailable; }
  }
  async function unlockDoor(login: string): Promise<Reply<NeighborDoor>> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(45_000).emitWithAck('door:unlock', login); } catch { return unavailable; }
  }
  async function deleteRoom(id: string): Promise<Reply> {
    if (!socket.current?.connected) return unavailable;
    try { return await socket.current.timeout(5000).emitWithAck('room:delete', id); } catch { return unavailable; }
  }

  return { ...world, rooms, status, notice, setNotice, join, move, chat, save, importGitHub, saveStudio, react, wallAccess, wallNote, unlockDoor, deleteRoom };
}
