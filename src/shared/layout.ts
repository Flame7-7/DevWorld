import { fallbackProp, languageProps, type PropSpec } from './props/catalog.ts';
import { seededRandom } from './random.ts';
import { floorplans, onFloor, type Floorplan } from './floorplans.ts';
import { isWalkable, projectTiles, spawn, type Point } from './world.ts';

export type Activity = { streak: number | null; commits: number | null; source: 'calendar' | 'public-pushes' | 'unavailable'; lastActiveAt?: number; observedAt?: number };
export type RoomMetrics = Activity & { languages: string[]; stars: number; followers: number; joined: number | null };
export type PlacedProp = Point & PropSpec & { amount?: number };
export type RoomLayout = { props: PlacedProp[]; walls: [string, string]; poster: string; glow: number; dusty: boolean; plan?: Floorplan; vitality?: number };
const dayMs = 86_400_000;
export const trophyCount = (stars: number) => stars > 0 ? Math.min(4, 1 + Math.floor(Math.log10(stars))) : 0;
export const plantCount = (metrics: Pick<Activity, 'streak' | 'commits'>) =>
  Math.min(5, 1 + Math.floor((metrics.streak ?? 0) / 2) + Number((metrics.commits ?? 0) >= 20));
export const seatCount = (followers: number) => Math.min(5, 1 + Math.floor(Math.log10(1 + followers)));

export function inactivityDays(metrics: Activity, now = Date.now()) {
  if (metrics.lastActiveAt !== undefined) return Math.max(0, Math.floor((now - metrics.lastActiveAt) / dayMs));
  if (metrics.observedAt !== undefined && metrics.source !== 'unavailable') {
    return (metrics.source === 'calendar' ? 365 : 30) + Math.max(0, Math.floor((now - metrics.observedAt) / dayMs));
  }
  return null;
}

export function roomMood(metrics: Activity, now = Date.now()) {
  const days = inactivityDays(metrics, now);
  const vitality = days === null ? .7 : Math.max(.14, 1 - days / 46);
  const glow = Math.min(1, .28 + (metrics.streak ?? 0) * .1 + Math.log10(1 + (metrics.commits ?? 0)) * .14) * (.3 + .7 * vitality);
  return { vitality, glow, dusty: days === null ? metrics.streak === 0 && metrics.commits === 0 : days >= 21 };
}
export const neighborSteps = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const backSlots: Point[] = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 6, y: 0 }, { x: 9, y: 0 }];
const edgeSlots: Point[] = [
  ...backSlots, { x: 0, y: 2 }, { x: 0, y: 4 }, { x: 0, y: 6 }, { x: 0, y: 8 },
  { x: 2, y: 9 }, { x: 4, y: 9 }, { x: 6, y: 9 }, { x: 8, y: 9 }, { x: 10, y: 9 },
  { x: 11, y: 1 }, { x: 11, y: 3 }, { x: 11, y: 5 }, { x: 11, y: 7 },
  { x: 1, y: 7 }, { x: 8, y: 7 }, { x: 2, y: 3 }, { x: 9, y: 3 },
];

export function reachableTiles(room: { projects: unknown[]; layout: Pick<RoomLayout, 'props' | 'plan'> }) {
  const seen = new Set<string>();
  if (!isWalkable(spawn, room)) return seen;
  const queue = [spawn];
  for (const tile of queue) {
    const key = `${tile.x},${tile.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const step of neighborSteps) {
      const next = { x: tile.x + step.x, y: tile.y + step.y };
      if (isWalkable(next, room) && !seen.has(`${next.x},${next.y}`)) queue.push(next);
    }
  }
  return seen;
}

export function buildLayout(login: string, metrics: RoomMetrics, projectCount: number, now = Date.now()): RoomLayout {
  const rng = seededRandom(login.toLowerCase());
  const lead = metrics.languages[0];
  const signature = Object.hasOwn(languageProps, lead) ? languageProps[lead] : fallbackProp;
  const plan = (Object.keys(floorplans) as Floorplan[])[Math.floor(rng() * 3)];
  const layout: RoomLayout = {
    props: [], walls: signature.wall, poster: signature === fallbackProp ? lead?.toUpperCase() ?? signature.poster : signature.poster,
    plan, ...roomMood(metrics, now),
  };
  const tiles = floorplans[plan].reduce((total, strip) => total + strip.width * strip.depth, 0);
  const projects = projectTiles.slice(0, projectCount);
  function place(spec: PropSpec, slots: Point[], amount?: number) {
    const ordered = slots.map(position => ({ position, roll: rng() })).sort((a, b) => a.roll - b.roll);
    for (const { position } of ordered) {
      const prop = { ...position, ...spec, amount };
      const { x, y, width, depth } = prop;
      if (!onFloor({ x, y }, plan) || !onFloor({ x: x + width - 1, y: y + depth - 1 }, plan) ||
          layout.props.some(other => x < other.x + other.width && x + width > other.x && y < other.y + other.depth && y + depth > other.y) ||
          projects.some(tile => tile.x >= x && tile.x < x + width && tile.y >= y && tile.y < y + depth)) continue;
      layout.props.push(prop);
      const seen = reachableTiles({ projects, layout });
      if (seen.size === tiles - projects.length - layout.props.reduce((sum, item) => sum + item.width * item.depth, 0) &&
          projects.every(tile => neighborSteps.some(step => seen.has(`${tile.x + step.x},${tile.y + step.y}`)))) return;
      layout.props.pop();
    }
  }
  const single = (kind: PropSpec['kind'], accent: string) => ({ kind, width: 1, depth: 1, accent });
  place(signature, backSlots);
  if (metrics.stars > 0) {
    const trophies = trophyCount(metrics.stars);
    place({ ...single(metrics.stars >= 1000 ? 'gold-trophy' : 'trophy', '#ffd277'), width: trophies > 2 ? 3 : 2 }, edgeSlots, trophies);
  }
  if ((metrics.streak ?? 0) >= 100) place(single('neon', '#f193ff'), backSlots);
  for (const language of metrics.languages.slice(1, 3)) {
    const spec = Object.hasOwn(languageProps, language) ? languageProps[language] : null;
    if (spec && !layout.props.some(prop => prop.kind === spec.kind)) place(spec, backSlots);
  }
  place(single('lamp', '#ffc784'), edgeSlots);
  const plants = plantCount(metrics);
  for (let index = 0; index < plants; index++) place(single('plant', '#8ebe84'), edgeSlots, 1 + rng() * .25);
  const seats = seatCount(metrics.followers);
  for (let index = 0; index < seats; index++) place(single('seat', '#bf91cb'), edgeSlots);
  return layout;
}
