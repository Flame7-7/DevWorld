import type { Point } from './world.ts';

const shape = (width: number, depth: number, y = 0) => ({ x: 0, y, width, depth });
export const floorplans = {
  rectangle: [shape(12, 10)],
  'l-shape': [shape(12, 7), shape(9, 3, 7)],
  loft: [shape(12, 6), shape(11, 2, 6), shape(10, 2, 8)],
} as const;
export type Floorplan = keyof typeof floorplans;
export const floorplanNames = { rectangle: 'Rectangle', 'l-shape': 'L-shape', loft: 'Loft' } as const;

export function onFloor(point: Point, plan: Floorplan = 'rectangle') {
  return floorplans[plan].some(({ x, y, width, depth }) => point.x >= x && point.y >= y && point.x < x + width && point.y < y + depth);
}
