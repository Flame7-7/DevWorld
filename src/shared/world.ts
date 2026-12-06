import { onFloor, type Floorplan } from './floorplans.ts';
import type { RoomLayout, RoomMetrics } from './layout.ts';
import type { NeighborDoor } from './city.ts';
import type { RoomObservation } from './replay.ts';

export type Point = { x: number; y: number };
export type Direction = 'nw' | 'ne' | 'sw' | 'se';
export const outfits = ['lilac', 'mint', 'peach', 'blue', 'rose', 'gold'] as const;
export const skins = ['light', 'tan', 'brown', 'deep'] as const;
export const hairstyles = ['crop', 'bob', 'cap', 'ponytail'] as const;
export const characters = ['classic', 'girl'] as const;
export type Avatar = {
  name: string;
  outfit: typeof outfits[number];
  skin: typeof skins[number];
  hair: typeof hairstyles[number];
  character?: typeof characters[number];
};
export const defaultAvatar: Avatar = { name: 'Guest', outfit: 'lilac', skin: 'tan', hair: 'crop' };
export const outfitColors: Record<Avatar['outfit'], string> = {
  lilac: '#9666e5', mint: '#55bd99', peach: '#ee805d', blue: '#629fe6', rose: '#e878a2', gold: '#eeb347',
};
export const skinColors: Record<Avatar['skin'], string> = {
  light: '#ffc8a8', tan: '#dc986e', brown: '#a86342', deep: '#79452e',
};

export type Project = { name: string; description: string; language: string | null; stars: number; url: string; createdAt?: number };
export function githubLogin(value: unknown) {
  const login = typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '';
  return /^(?!.*--)[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/.test(login) ? login : null;
}
export const githubRoomId = (login: string) => `github-${login}`;
export const githubRoomPath = (login: string) => `/u/${encodeURIComponent(login.toLowerCase())}`;
export type GitHubProfile = { login: string; name: string; bio: string | null; url: string; publicRepos: number };
export type Theme = 'commons' | 'lab' | 'studio';
export const studioStyles = ['loft', 'greenhouse', 'night'] as const;
export type StudioStyle = typeof studioStyles[number];
export type RoomAppearance = Theme | Exclude<StudioStyle, 'loft'>;
export type GuestNote = { id: string; name: string; text: string; at: number; reportedAt?: number; reviewedAt?: number; reportable?: false };
export type WallAccess = { owner: boolean; code?: string; pending?: GuestNote[] };
export type StudioDraft = { name: string; description: string; style: StudioStyle; featured: string[] };
export type Room = {
  id: string;
  name: string;
  description: string;
  theme: Theme;
  style?: StudioStyle;
  projects: Project[];
  profile: GitHubProfile | null;
  builtAt?: number;
  refreshedAt?: number;
  metrics?: RoomMetrics;
  layout?: RoomLayout;
  notes?: GuestNote[];
  languageYears?: Record<string, number>;
  observations?: RoomObservation[];
};
export type RoomSummary = Pick<Room, 'id' | 'name' | 'description' | 'theme'> & { occupants: number; githubLogin?: string };
export type Player = Point & { id: string; avatar: Avatar; direction: Direction };
export type Message = { id: string; playerId: string; name: string; outfit: Avatar['outfit']; text: string; at: number };
export const emotes = ['wave', 'heart', 'celebrate', 'follow', 'dance'] as const;
export type Emote = typeof emotes[number];
export const emoteLabels: Record<Emote, { action: string; caption: string; bubble: string }> = {
  wave: { action: 'Wave', caption: 'waved', bubble: 'Hi!' },
  heart: { action: 'Send a heart', caption: 'sent a heart', bubble: '♥' },
  celebrate: { action: 'Celebrate', caption: 'celebrated', bubble: 'GG!' },
  follow: { action: 'Follow me', caption: 'said follow me', bubble: 'Follow me!' },
  dance: { action: 'Dance', caption: 'danced', bubble: '♪' },
};
export type Reaction = { playerId: string; name: string; emote: Emote };
export type Snapshot = { room: Room; players: Player[]; messages: Message[] };
export type Reply<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
type Ack<T = undefined> = (reply: Reply<T>) => void;

export interface ClientEvents {
  'room:join': (id: string, done: Ack<Snapshot>) => void;
  'player:move': (delta: Point) => void;
  'avatar:save': (avatar: Avatar, done: Ack<Avatar>) => void;
  'chat:send': (text: string, done: Ack) => void;
  'github:import': (login: string, done: Ack<Room>) => void;
  'studio:save': (draft: StudioDraft, done: Ack<Room>) => void;
  'player:emote': (emote: Emote, done: Ack) => void;
  'door:unlock': (login: string, done: Ack<NeighborDoor>) => void;
  'wall:access': (action: 'status' | 'start' | 'verify', done: Ack<WallAccess>) => void;
  'wall:add': (text: string, done: Ack) => void;
  'wall:remove': (id: string, done: Ack) => void;
  'wall:report': (id: string, done: Ack) => void;
  'wall:restore': (id: string, done: Ack) => void;
  'room:delete': (id: string, done: Ack) => void;
}
export interface ServerEvents {
  'world:ready': (data: { self: Player; home: Room; library: Project[]; snapshot: Snapshot; notice?: string }) => void;
  'world:rooms': (rooms: RoomSummary[]) => void;
  'room:players': (data: { roomId: string; players: Player[] }) => void;
  'room:update': (room: Room) => void;
  'player:moved': (data: { roomId: string; player: Player }) => void;
  'chat:message': (data: { roomId: string; message: Message }) => void;
  'room:emote': (data: { roomId: string; reaction: Reaction }) => void;
  'studio:library': (projects: Project[]) => void;
  'room:delivery': (data: { roomId: string; repo: string }) => void;
}

export function roomAppearance(room: Pick<Room, 'theme' | 'style'>): RoomAppearance {
  return room.theme === 'studio' && room.style && room.style !== 'loft' ? room.style : room.theme;
}

const repo = (owner: string, name: string, language: string, description: string): Project => ({
  name, description, language, url: `https://github.com/${owner}/${name}`, stars: 0,
});

export const commons: Room = {
  id: 'commons', name: 'The Commons', description: 'A place to meet, tinker, and share what you’re building.',
  theme: 'commons', profile: null,
  projects: [
    repo('vitejs', 'vite', 'TypeScript', 'Fast frontend tooling with an instant dev server and an optimized production build.'),
    repo('excalidraw', 'excalidraw', 'TypeScript', 'A collaborative whiteboard for sketching diagrams with a hand-drawn feel.'),
    repo('pygame', 'pygame', 'Python', 'A Python library for making games and multimedia applications.'),
  ],
};
export const lab: Room = {
  id: 'lab', name: 'The Lab', description: 'A workroom for experiments and open-source curiosities.',
  theme: 'lab', profile: null,
  projects: [
    repo('rust-lang', 'rust', 'Rust', 'A language for building reliable and efficient software.'),
    repo('godotengine', 'godot', 'C++', 'An open-source engine for 2D and 3D games.'),
    repo('socketio', 'socket.io', 'TypeScript', 'Bidirectional, low-latency communication between browsers and servers.'),
  ],
};

export const roomWidth = 12;
export const roomDepth = 10;
export const spawn: Point = { x: 5, y: 5 };
export const projectTiles: Point[] = [
  { x: 8, y: 2 }, { x: 10, y: 5 }, { x: 4, y: 7 },
  { x: 7, y: 8 }, { x: 2, y: 5 }, { x: 5, y: 3 },
];
const furniture = [
  [0, 0, 2, 4], [0, 4, 1, 1], [0, 7, 2, 2], [1, 2, 2, 2],
  [3, 0, 3, 1], [7, 0, 4, 1], [11, 0, 1, 2], [10, 1, 1, 2], [0, 9, 1, 1], [11, 9, 1, 1],
].map(([x, y, width, depth]) => ({ x, y, width, depth }));

type Floor = number | { projects: unknown[]; layout?: { plan?: Floorplan; props: { x: number; y: number; width: number; depth: number }[] } };

export function isWalkable(point: Point, room: Floor) {
  const count = typeof room === 'number' ? room : room.projects.length;
  const props = typeof room === 'number' ? furniture : room.layout?.props ?? furniture;
  return onFloor(point, typeof room === 'number' ? undefined : room.layout?.plan) &&
    !props.some(({ x, y, width, depth }) => point.x >= x && point.x < x + width && point.y >= y && point.y < y + depth) &&
    !projectTiles.slice(0, count).some(tile => tile.x === point.x && tile.y === point.y);
}

export function movePlayer(player: Player, delta: unknown, room: Floor): Player {
  if (!delta || typeof delta !== 'object' || !('x' in delta) || !('y' in delta)) return player;
  const { x, y } = delta;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x) + Math.abs(y) !== 1) return player;
  const direction: Direction = x === 1 ? 'se' : x === -1 ? 'nw' : y === 1 ? 'sw' : 'ne';
  const next = { x: player.x + x, y: player.y + y };
  return { ...player, ...(isWalkable(next, room) ? next : {}), direction };
}

export function cleanText(value: unknown, length: number) {
  return typeof value === 'string' ? Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()).slice(0, length).join('') : '';
}

export function parseAvatar(value: unknown): Avatar | null {
  const candidate = value as Partial<Avatar> | null;
  if (!candidate || typeof candidate !== 'object') return null;
  const name = cleanText(candidate.name, 24);
  if (!name || !candidate.outfit || !outfits.includes(candidate.outfit) ||
      !candidate.skin || !skins.includes(candidate.skin) || !candidate.hair || !hairstyles.includes(candidate.hair)) return null;
  if (candidate.character !== undefined && !characters.includes(candidate.character)) return null;
  return { name, outfit: candidate.outfit, skin: candidate.skin, hair: candidate.hair,
    ...(candidate.character === undefined ? {} : { character: candidate.character }) };
}

