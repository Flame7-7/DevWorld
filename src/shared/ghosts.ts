import { neighborSteps } from './layout.ts';
import { seededRandom } from './random.ts';
import { isWalkable, roomDepth, roomWidth, spawn, type Direction, type Point, type Room } from './world.ts';

export const tileDistance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const canSeeBubble = (viewer: Point, speaker: Point) => tileDistance(viewer, speaker) <= 4;

export function ghostRoutes(room: Pick<Room, 'id' | 'projects' | 'layout'>) {
  const rng = seededRandom(`ghosts:${room.id}`);
  const choices = Array.from({ length: roomWidth * roomDepth }, (_, index) => ({ x: index % roomWidth, y: Math.floor(index / roomWidth) }))
    .filter(tile => isWalkable(tile, room) && tileDistance(tile, spawn) > 1);
  if (!choices.length) return [];
  return Array.from({ length: 1 + Math.floor(rng() * 3) }, () => {
    const path = [choices[Math.floor(rng() * choices.length)]];
    while (path.length < 9) {
      const from = path.at(-1)!;
      const options = neighborSteps.map(step => ({ x: from.x + step.x, y: from.y + step.y })).filter(tile =>
        isWalkable(tile, room) && tileDistance(tile, spawn) > 1 && !path.some(previous => tileDistance(tile, previous) === 0));
      if (!options.length) break;
      path.push(options[Math.floor(rng() * options.length)]);
    }
    return [...path, ...path.slice(1, -1).reverse()];
  });
}

export function ghostPose(path: Point[], seconds: number): Point & { direction: Direction } {
  const cursor = Math.floor(seconds) % path.length;
  const weight = seconds % 1;
  const [a, b] = [path[cursor], path[(cursor + 1) % path.length]];
  return { x: a.x + (b.x - a.x) * weight, y: a.y + (b.y - a.y) * weight,
    direction: b.x > a.x ? 'se' : b.x < a.x ? 'nw' : b.y > a.y ? 'sw' : 'ne' };
}
