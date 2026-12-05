import { isWalkable, projectTiles, type Point, type Room } from '../src/shared/world.ts';

export const caption = {
  landing: 'Type any GitHub username',
  room: 'Get your room, built from your repos',
  walk: 'Walk around. Open your projects.',
  city: 'Explore the whole city',
};

export const gifProfiles = [
  { width: 720, fps: 15 }, { width: 720, fps: 12 }, { width: 640, fps: 12 },
  { width: 560, fps: 10 }, { width: 480, fps: 8 }, { width: 360, fps: 6 }, { width: 240, fps: 4 },
];

const arrows = [
  { key: 'ArrowRight', dx: 1, dy: 0 },
  { key: 'ArrowDown', dx: 0, dy: 1 },
  { key: 'ArrowLeft', dx: -1, dy: 0 },
  { key: 'ArrowUp', dx: 0, dy: -1 },
] as const;
type Step = { key: typeof arrows[number]['key']; position: Point };

export function demoWalk(room: Pick<Room, 'layout' | 'projects'>, start: Point) {
  const trophy = room.layout?.props.find(prop => prop.kind === 'trophy' || prop.kind === 'gold-trophy');
  const projects = projectTiles.slice(0, room.projects.length);
  if (!projects.length) throw new Error('Pick a GitHub user with at least one displayed repository.');
  if (!trophy) throw new Error('Pick a GitHub user whose room has a trophy shelf.');
  const nearTrophy = ({ x, y }: Point) =>
    Math.max(trophy.x - x, x - (trophy.x + trophy.width - 1), 0) +
    Math.max(trophy.y - y, y - (trophy.y + trophy.depth - 1), 0) <= 1;
  const search = [{ position: start, steps: [] as Step[], trophyStep: nearTrophy(start) ? 0 : null as number | null }];
  const seen = new Set<string>();
  for (const { position, steps, trophyStep } of search) {
    const state = `${position.x},${position.y},${trophyStep !== null}`;
    if (seen.has(state)) continue;
    seen.add(state);
    const projectIndex = projects.findIndex(tile => Math.abs(position.x - tile.x) + Math.abs(position.y - tile.y) <= 1);
    if (trophyStep !== null && projectIndex !== -1) return { steps, trophyStep, projectIndex };

    for (const { key, dx, dy } of arrows) {
      const next = { x: position.x + dx, y: position.y + dy };
      if (!isWalkable(next, room)) continue;
      const path = [...steps, { key, position: next }];
      search.push({ position: next, steps: path, trophyStep: trophyStep ?? (nearTrophy(next) ? path.length : null) });
    }
  }
  throw new Error('Could not find a walkable route from the avatar to the trophy shelf and a project.');
}
