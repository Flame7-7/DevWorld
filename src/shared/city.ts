import { fallbackProp, languageProps } from './props/catalog.ts';
import { githubLogin, githubRoomId, type Room, type RoomSummary } from './world.ts';

export type CityRoom = RoomSummary & { language: string; stars: number };
export type NeighborDoor = { id: string; name: string; login: string; relationship: 'Follower' | 'Following' | 'Mutual'; locked: boolean };

export const cityLanguage = (room: Room) => room.metrics?.languages[0] ?? room.projects[0]?.language ?? 'Neighborhood';

export function roomNeighbors(origin: string, followers: string[], following: string[], rooms: Room[], removed = (id: string) => false): NeighborDoor[] {
  const loginSet = (values: string[]) => new Set(values.flatMap(value => githubLogin(value) ?? []));
  const incoming = loginSet(followers);
  const outgoing = loginSet(following);
  const known = new Map<string, Room>();
  for (const room of rooms) {
    if (!room.builtAt || !room.profile) continue;
    known.set(room.id.slice('github-'.length), room);
    known.set(room.profile.login.toLowerCase(), room);
  }
  const doors = new Map<string, NeighborDoor>();
  for (const login of new Set([...incoming, ...outgoing])) {
    const room = known.get(login);
    const id = room?.id ?? githubRoomId(login);
    if (id === origin || removed(id)) continue;
    const relationship = incoming.has(login) && outgoing.has(login) ? 'Mutual' : incoming.has(login) ? 'Follower' : 'Following';
    const previous = doors.get(id);
    doors.set(id, { id, name: room?.name ?? `@${login}`, login: id.slice('github-'.length), locked: !room,
      relationship: previous && previous.relationship !== relationship ? 'Mutual' : relationship });
  }
  return [...doors.values()].sort((a, b) =>
    Number(a.locked) - Number(b.locked) ||
    (known.get(b.login)?.metrics?.followers ?? 0) - (known.get(a.login)?.metrics?.followers ?? 0) ||
    a.login.localeCompare(b.login));
}

export function visibleDoors(neighbors: NeighborDoor[]) {
  const locked = neighbors.filter(door => door.locked);
  const open = neighbors.filter(door => !door.locked);
  const diverse = (doors: NeighborDoor[], count: number) => {
    const first = doors.find(door => door.relationship !== 'Following');
    const second = doors.find(door => door.relationship !== 'Follower' && door !== first);
    return [...new Set([first, second, ...doors].filter(door => door !== undefined))].slice(0, count);
  };
  return [...diverse(open, locked.length ? 2 : 4), ...diverse(locked, Math.max(2, 4 - open.length))];
}

export const linkedRooms = (...args: Parameters<typeof roomNeighbors>) => visibleDoors(roomNeighbors(...args));

export const cityProject = (x: number, y: number, z = 0) => ({ x: (x - y) * 39, y: (x + y) * 19 - z });

export function cityDistricts(rooms: CityRoom[]) {
  const groups = new Map<string, CityRoom[]>();
  for (const room of rooms) {
    const group = groups.get(room.language) ?? [];
    group.push(room);
    groups.set(room.language, group);
  }
  const districts = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const columns = Math.max(1, Math.ceil(Math.sqrt(districts.length)));
  const length = Math.max(6, ...[...groups.values()].map(group => Math.ceil(group.length / 4) + 3));
  return districts.map(([language, group], index) => {
    const x = index % columns * 7;
    const y = Math.floor(index / columns) * (length + 1);
    const accent = Object.hasOwn(languageProps, language) ? languageProps[language].accent : fallbackProp.accent;
    return { language, accent, x, y, width: 6, depth: Math.max(4, Math.ceil(group.length / 4) + 2),
      buildings: [...group].sort((a, b) => a.id.localeCompare(b.id)).map((room, i) => ({ room, x: x + 1.15 + i % 4 * 1.18, y: y + 1.35 + Math.floor(i / 4) })) };
  });
}
