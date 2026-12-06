import { outfitColors, projectTiles, roomDepth, roomWidth, skinColors, type Avatar, type Direction, type GuestNote, type Point, type RoomAppearance } from '../shared/world.ts';
import type { PlacedProp, RoomLayout, RoomMetrics } from '../shared/layout.ts';
import { roomLights, type RoomLight } from '../shared/daylight.ts';
import { floorplans, type Floorplan } from '../shared/floorplans.ts';
import { curios } from '../shared/props/catalog.ts';
import type { NeighborDoor } from '../shared/city.ts';

export const artWidth = 480;
export const artHeight = 310;
type Vertex = [x: number, y: number];
type Surface = readonly [top: string, front: string, side: string];
type Space = [x: number, y: number, z: number];
const wood: Surface = ['#c88f65', '#a46849', '#845038'];
const paleWood: Surface = ['#e8ae73', '#bd7d50', '#9d6144'];
const dark: Surface = ['#745270', '#51405d', '#41334c'];
const purple: Surface = ['#a68bba', '#80678e', '#675271'];
const cushion: Surface = ['#c7acd4', '#a789bc', '#8d72a4'];
const plantPot: Surface = ['#f0ab86', '#d48562', '#b46954'];
const metal: Surface = ['#6b687e', '#49465c', '#363548'];
export const projectColors = ['#a585f1', '#82d8bb', '#f2b65e', '#ee91b7', '#77bbeb', '#f09776'];

export function project(x: number, y: number, z = 0): Vertex {
  return [Math.round(225 + (x - y) * 16.7), Math.round(95 + (x + y) * 8.5 - z)];
}

function poly(ctx: CanvasRenderingContext2D, coordinates: Vertex[], color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  coordinates.forEach(([x, y], index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
  ctx.closePath();
  ctx.fill();
}

function face(ctx: CanvasRenderingContext2D, vertices: Space[], color: string) {
  poly(ctx, vertices.map(([x, y, z]) => project(x, y, z)), color);
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function block(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, d: number, bottom: number, height: number, colors: Surface) {
  const X = x + w;
  const Y = y + d;
  const top = bottom + height;
  face(ctx, [[x, Y, bottom], [X, Y, bottom], [X, Y, top], [x, Y, top]], colors[1]);
  face(ctx, [[X, y, bottom], [X, Y, bottom], [X, Y, top], [X, y, top]], colors[2]);
  face(ctx, [[x, y, top], [X, y, top], [X, Y, top], [x, Y, top]], colors[0]);
}

function wall(ctx: CanvasRenderingContext2D, side: 'left' | 'right', start: number, end: number, bottom: number, top: number, color: string) {
  face(ctx, side === 'left'
    ? [[0, start, bottom], [0, end, bottom], [0, end, top], [0, start, top]]
    : [[start, 0, bottom], [end, 0, bottom], [end, 0, top], [start, 0, top]], color);
}

function wallWindow(ctx: CanvasRenderingContext2D, side: 'left' | 'right', start: number, end: number, bottom: number, top: number, light: RoomLight) {
  const night = light === 'night';
  const colors = roomLights[light];
  wall(ctx, side, start - .12, end + .11, bottom - 3, top + 3, '#533e54');
  wall(ctx, side, start, end, bottom, top, colors.sky);
  wall(ctx, side, start, end, top - 8, top, colors.high);
  for (let index = 0; index < 11; index++) {
    const x = start + (end - start) * index / 11;
    const x2 = x + (end - start) / 11;
    const height = 4 + (index * 7 % 11);
    wall(ctx, side, x, x2, bottom, bottom + height, night ? '#37354f' : index % 3 === 0 ? '#7194a6' : '#8eabb6');
    if (night && index % 2 === 0) wall(ctx, side, x + .1, x + .17, bottom + height - 2, bottom + height - 1, '#f6bd95');
  }
  const mid = (start + end) / 2;
  wall(ctx, side, mid - .045, mid + .045, bottom, top, '#6b5360');
  wall(ctx, side, start, end, bottom + (top - bottom) * .48, bottom + (top - bottom) * .48 + 1.5, '#6b5360');
  wall(ctx, side, start - .21, end + .21, bottom - 3.5, bottom + 1, '#b9836b');
  wall(ctx, side, start - .19, end + .19, bottom + .4, bottom + 1.6, '#edbd99');
  const [mx, my] = side === 'left' ? project(0, start + .63, top - 7) : project(start + .62, 0, top - 7);
  rect(ctx, mx - 2, my - 2, 5, 5, colors.windows);
  rect(ctx, mx - 1, my - 3, 3, 7, colors.windows);
}

const wallColors: Record<RoomAppearance, [string, string]> = {
  commons: ['#ae7e80', '#ce9b8e'], lab: ['#75928d', '#92aaa1'], studio: ['#a587a3', '#c5a9c0'],
  greenhouse: ['#6a9279', '#a0ac7e'], night: ['#635577', '#847293'],
};

function walls(ctx: CanvasRenderingContext2D, theme: RoomAppearance, light: RoomLight, layout?: RoomLayout, joined?: number | null) {
  const [left, right] = layout?.walls ?? wallColors[theme];
  wall(ctx, 'left', 0, roomDepth, 0, 68, left);
  wall(ctx, 'right', 0, roomWidth, 0, 68, right);
  for (const side of ['left', 'right'] as const) {
    const size = side === 'left' ? roomDepth : roomWidth;
    const ink = side === 'left' ? '#725361' : '#98685f';
    const panel = side === 'left' ? '#896369' : '#b17d70';
    wall(ctx, side, 0, size, 0, 18, panel);
    wall(ctx, side, 0, size, 17, 19, ink);
    wall(ctx, side, 0, size, 0, 4, ink);
    wall(ctx, side, 0, size, 66, 69, '#63485c');
    wall(ctx, side, 0, size, 68, 70, '#e2b09a');
    for (let i = .25; i < size; i += .96) wall(ctx, side, i, i + .035, 4, 17, ink);
  }
  face(ctx, [[0, roomDepth, 0], [-.14, roomDepth, 0], [-.14, roomDepth, 68], [0, roomDepth, 69]], '#5b4258');
  face(ctx, [[roomWidth, 0, 0], [roomWidth, -.14, 0], [roomWidth, -.14, 68], [roomWidth, 0, 69]], '#754f61');
  wallWindow(ctx, 'left', 3.1, 6.4, 30, 60, light);
  wallWindow(ctx, 'right', 3.25, 6.58, 30, 60, light);
  wall(ctx, 'right', 8.15, 10.55, 40, 60, '#59445f');
  wall(ctx, 'right', 8.3, 10.4, 42, 58, theme === 'lab' ? '#4e7977' : '#75577c');
  wall(ctx, 'right', 8.53, 9.18, 48, 50, '#facd9f');
  wall(ctx, 'right', 9.34, 10.14, 50, 52, '#c3e6df');
  wall(ctx, 'right', 8.53, 9.83, 45, 46.5, '#b58bdd');
  wall(ctx, 'right', 9.02, 9.43, 54, 55.5, '#f9c795');
  if (layout) {
    const [px, py] = project(9.36, 0, 50);
    rect(ctx, px - 29, py - 4, 58, 11, '#44334d');
    ctx.fillStyle = '#ffe1a9'; ctx.font = 'bold 5px monospace'; ctx.textAlign = 'center';
    ctx.fillText(layout.poster.slice(0, 15), px, py + 3, 54);
  }
  wall(ctx, 'left', 7.65, 9.24, 26, 49, '#624657');
  wall(ctx, 'left', 7.77, 9.12, 28, 47, '#e3be95');
  wall(ctx, 'left', 7.96, 8.94, 35, 44, '#a594b4');
  wall(ctx, 'left', 8.1, 8.8, 31, 33, '#ae735e');
  if (joined) {
    const [px, py] = project(0, 8.4, 48);
    rect(ctx, px - 7, py - 8, 14, 14, '#523846');
    rect(ctx, px - 5, py - 6, 10, 10, '#f9e4b4');
    rect(ctx, px, py - 4, 1, 5, '#68505f'); rect(ctx, px, py, 4, 1, '#68505f');
    rect(ctx, px - 22, py + 8, 44, 10, '#513946');
    ctx.fillStyle = '#ffdfae'; ctx.textAlign = 'center'; ctx.font = '6px monospace'; ctx.fillText(`Joined ${joined}`, px, py + 15);
  }

  const lights = [[.35, 0, 59], [1.13, 0, 52], [1.9, 0, 50], [2.65, 0, 53], [0, .42, 58], [0, 1.18, 50], [0, 1.97, 49], [0, 2.69, 53]] as Space[];
  for (let index = 0; index < lights.length; index++) {
    const [x, y] = project(...lights[index]);
    const next = lights[index + 1];
    if (next && index !== 3) {
      const [nx, ny] = project(...next);
      ctx.strokeStyle = '#70535d';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke();
    }
    rect(ctx, x - 2, y, 5, 4, '#eab091');
    rect(ctx, x - 1, y, 3, 2, layout && layout.glow < .4 ? '#e7bc9c' : '#fff0b8');
  }
  if (layout?.dusty) {
    const [x, y] = project(0, .65, 63);
    ctx.strokeStyle = '#d9c9c69f';
    for (const [dx, dy] of [[12, -7], [11, 9], [-15, 13]]) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(x + 8, y - 4); ctx.lineTo(x + 7, y + 6); ctx.lineTo(x - 9, y + 8); ctx.stroke();
  }
}

function floor(ctx: CanvasRenderingContext2D, theme: RoomAppearance, plan: Floorplan = 'rectangle') {
  const planks = theme === 'night' ? ['#867191', '#917a99', '#8a7393', '#7f6a87', '#977d9b'] : theme === 'lab'
    ? ['#b3a496', '#bcae9e', '#b3a89b', '#a99d91', '#c7b4a0']
    : ['#d29b71', '#dfa77a', '#d7a177', '#c9946a', '#e2ae83'];
  const strips = floorplans[plan];
  const outline: Space[] = [[-.35, -.35, -13], [strips[0].width + .35, -.35, -13]];
  strips.forEach((strip, index) => {
    const y = strip.y + strip.depth + .35;
    outline.push([strip.width + .35, y, -13]);
    if (strips[index + 1]) outline.push([strips[index + 1].width + .35, y, -13]);
  });
  outline.push([-.35, roomDepth + .35, -13]);
  face(ctx, outline, '#9478aa66');
  for (const strip of strips) {
    block(ctx, 0, strip.y, strip.width, strip.depth, -11, 11, ['#e4b185', '#9a6558', '#795363']);
    block(ctx, 0, strip.y, strip.width, strip.depth, -4, 4, ['#d89e75', '#c0866b', '#a66d64']);
  }
  for (let rowIndex = 0; rowIndex < Math.ceil(roomDepth / .4); rowIndex++) {
    const y = rowIndex * .4;
    const strip = strips.find(part => y >= part.y && y < part.y + part.depth)!;
    const edge = strip.width;
    const far = Math.min(y + .402, strip.y + strip.depth);
    const row = Math.round(y * 2.5);
    for (let x = -(row % 3) * .72; x < edge; x += 2.15) {
      const left = Math.max(0, x);
      const right = Math.min(x + 2.15, edge);
      face(ctx, [[left, y, 0], [right, y, 0], [right, far, 0], [left, far, 0]], planks[(Math.floor((x + 3) * 13) + row * 11) % planks.length]);
      face(ctx, [[left, y, 0], [right, y, 0], [right, y + .025, 0], [left, y + .025, 0]], '#a76e554d');
    }
  }
  if (plan === 'loft') {
    face(ctx, [[2.6, 0, .1], [9.5, 0, .1], [9.5, 2.7, .1], [2.6, 2.7, .1]], '#98709c4f');
    face(ctx, [[2.6, 2.58, .1], [9.5, 2.58, .1], [9.5, 2.7, .1], [2.6, 2.7, .1]], '#f7ccab');
  }
  face(ctx, [[0, 0, 0], [roomWidth, 0, 0], [roomWidth, .47, 0], [.5, .47, 0], [.5, roomDepth, 0], [0, roomDepth, 0]], '#77526728');
  const rugs: Record<RoomAppearance, string> = {
    commons: '#9f626e', lab: '#58827f', studio: '#8b629a', greenhouse: '#567959', night: '#52476d',
  };
  const rug = rugs[theme];
  block(ctx, 2.65, 3.31, 5.65, 3.6, -.25, .5, [rug, '#754f61', '#754f61']);
  block(ctx, 2.86, 3.52, 5.23, 3.18, 0, .3, ['#e0a392', rug, rug]);
  block(ctx, 2.98, 3.65, 4.99, 2.92, 0, .5, [rug, rug, rug]);
  for (let i = 0; i < 5; i++) {
    const x = 3.52 + i * .89;
    face(ctx, [[x, 4.52, 1], [x + .4, 5.09, 1], [x, 5.66, 1], [x - .4, 5.09, 1]], '#e8ad94');
    face(ctx, [[x, 4.73, 1], [x + .23, 5.09, 1], [x, 5.45, 1], [x - .23, 5.09, 1]], '#f3c8a4');
  }
  for (let i = 0; i < 19; i++) {
    const x = 2.75 + i * .3;
    face(ctx, [[x, 6.91, 0], [x + .045, 6.91, 0], [x + .045, 7.1, 0], [x, 7.1, 0]], '#e5b599');
  }
}

function plant(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, size = 1) {
  block(ctx, x + .07, y + .07, .47 * size, .46 * size, z, 7 * size, plantPot);
  block(ctx, x, y, .61 * size, .61 * size, z + 6 * size, 2 * size, plantPot);
  const [px, py] = project(x + .3 * size, y + .3 * size, z + 8 * size);
  const leaf = (dx: number, dy: number, w: number, h: number, color: string) => rect(ctx, px + dx * size, py + dy * size, Math.max(1, Math.round(w * size)), Math.max(1, Math.round(h * size)), color);
  leaf(-1, -14, 2, 15, '#38584f'); leaf(-8, -15, 6, 4, '#557c54'); leaf(-5, -11, 5, 4, '#4d9069');
  leaf(2, -18, 5, 6, '#71a977'); leaf(1, -13, 8, 4, '#5b9464'); leaf(3, -9, 6, 3, '#477254');
  leaf(-2, -22, 4, 7, '#4f8562'); leaf(0, -24, 3, 6, '#82ac6b'); leaf(-7, -14, 4, 1, '#90ae75');
}

function monitor(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, time: number, accent: string) {
  block(ctx, x + .19, y + .05, .44, .36, z, 2, metal);
  block(ctx, x + .32, y + .14, .18, .14, z + 1, 6, metal);
  block(ctx, x, y, .97, .29, z + 6, 12, metal);
  face(ctx, [[x + .075, y + .3, z + 8], [x + .89, y + .3, z + 8], [x + .89, y + .3, z + 16], [x + .075, y + .3, z + 16]], '#37374b');
  for (let index = 0; index < 3; index++) {
    const left = x + .15 + (index % 2) * .08;
    face(ctx, [[left, y + .32, z + 14 - index * 2], [left + .31 + index * .06, y + .32, z + 14 - index * 2], [left + .31 + index * .06, y + .32, z + 15 - index * 2], [left, y + .32, z + 15 - index * 2]], accent);
  }
  const [cx, cy] = project(x + .69, y + .31, z + 9);
  if (Math.floor(time / 600) % 2 === 0) rect(ctx, cx, cy, 2, 1, '#f1e6ab');
}

type Item = { depth: number; draw: () => void };

function dressRoom(ctx: CanvasRenderingContext2D, layout: RoomLayout, time: number): Item[] {
  return layout.props.map((prop: PlacedProp) => ({ depth: prop.x + prop.y + (prop.width + prop.depth) / 2, draw() {
    const { x, y, width, kind, accent, amount } = prop;
    const left = x + .1;
    const back = y + .12;
    const [px, py] = project(x + .45, y + .45);
    const colored: Surface = [accent, '#867197', '#584966'];
    switch (kind) {
      case 'plant': plant(ctx, left, back, 0, (amount ?? 1) * (.48 + (layout.vitality ?? 1) * .52)); break;
      case 'seat':
        block(ctx, left, back, .67, .67, 0, 6, wood);
        block(ctx, left, back, .76, .76, 6, 4, colored);
        block(ctx, left, back, .76, .16, 9, 9, colored);
        break;
      case 'lamp':
        rect(ctx, px - 4, py - 2, 9, 3, '#805b62'); rect(ctx, px, py - 30, 2, 29, '#dc9a68');
        ctx.save(); ctx.globalAlpha = layout.glow;
        rect(ctx, px - 13, py - 42, 28, 19, '#ffc86e54');
        rect(ctx, px - 10, py - 40, 22, 14, '#ffcd7a75');
        ctx.restore();
        rect(ctx, px - 5, py - 37, 12, 8, accent); rect(ctx, px - 7, py - 33, 16, 5, '#ffdda0');
        break;
      case 'neon':
        rect(ctx, px - 20, py - 35, 40, 15, '#543062');
        rect(ctx, px - 19, py - 34, 38, 13, '#f3aaff77');
        rect(ctx, px - 17, py - 33, 34, 11, '#292036');
        ctx.font = 'bold 6px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffb5ff'; ctx.fillText('100+ DAYS', px, py - 25);
        break;
      case 'rack':
        for (let rack = 0; rack < width; rack++) {
          block(ctx, left + rack, back, .8, .72, 0, 33, metal);
          for (let level = 0; level < 5; level++) {
            const [sx, sy] = project(left + rack + .45, back + .73, 6 + level * 5);
            rect(ctx, sx - 4, sy - 2, 11, 3, '#292d42');
            rect(ctx, sx - 3, sy - 1, 2, 1, (level + Math.floor(time / 600)) % 3 ? accent : '#577276');
          }
        }
        break;
      case 'books':
        block(ctx, left, back, width - .2, .3, 0, 31, dark);
        for (let shelf = 0; shelf < 3; shelf++) {
          block(ctx, left, back, width - .2, .65, shelf * 10, 2, paleWood);
          for (let book = 0; book < 8; book++) {
            block(ctx, left + .1 + book * .29, back + .34, .23, .27, shelf * 10 + 2, 4 + (shelf + book) % 4,
              [book % 2 ? '#e6bb86' : accent, book % 2 ? '#c28672' : '#638c84', '#696178']);
          }
        }
        block(ctx, left, back, width - .2, .65, 30, 2, paleWood);
        plant(ctx, left + 1.5, back, 32, .75);
        break;
      default:
        block(ctx, left, back, .19, .65, 0, 14, wood);
        block(ctx, x + width - .3, back, .19, .65, 0, 14, wood);
        block(ctx, left, back, width - .2, .78, 13, 3, paleWood);
        if (kind === 'monitors') {
          monitor(ctx, left + .22, back + .13, 16, time, accent);
          monitor(ctx, left + 1.36, back + .13, 16, time + 280, accent);
        } else if (kind === 'trophy' || kind === 'gold-trophy') {
          for (let index = 0; index < (amount ?? 1); index++) {
            const [tx, ty] = project(left + .38 + index * ((width - .48) / (amount ?? 1)), back + .46, 16);
            rect(ctx, tx - 4, ty - 3, 8, 3, '#633e57'); rect(ctx, tx - 1, ty - 8, 2, 6, '#e6a857');
            rect(ctx, tx - 4, ty - 13, 8, 6, kind === 'gold-trophy' ? '#ffdf72' : '#bb9d86');
            rect(ctx, tx - 6, ty - 12, 12, 2, kind === 'gold-trophy' ? '#f9bb4e' : '#cead93');
            rect(ctx, tx - 2, ty - 12, 2, 3, '#fff3be');
          }
        } else if (kind === 'workbench') {
          for (let index = 0; index < 3; index++) {
            const [gx, gy] = project(left + .46 + index * .68, back + .43, 18);
            rect(ctx, gx - 4, gy - 4, 9, 8, '#714d5a'); rect(ctx, gx - 2, gy - 6, 5, 12, accent);
            rect(ctx, gx - 6, gy - 2, 13, 4, accent); rect(ctx, gx - 4, gy - 4, 9, 8, accent);
            rect(ctx, gx - 1, gy - 1, 3, 2, '#635075');
          }
        } else {
          const motif = curios[kind];
          const [cx, cy] = project(x + width / 2, back + .43, 16);
          rect(ctx, cx - 14, cy - 27, 29, 26, '#423149');
          rect(ctx, cx - 12, cy - 25, 25, 21, '#5c4a66');
          motif.forEach((line, row) => [...line].forEach((pixel, col) => {
            if (pixel === '1') rect(ctx, cx - 8 + col * 3, cy - 23 + row * 3, 3, 3, accent);
          }));
          rect(ctx, cx - 9, cy - 1, 18, 2, '#704d5a');
        }
    }
  } }));
}
function furniture(ctx: CanvasRenderingContext2D, theme: RoomAppearance, time: number): Item[] {
  return [
    { depth: 2, draw() {
      block(ctx, .08, .34, .19, 3.03, 0, 4, dark);
      block(ctx, 1.17, .42, .18, 2.85, 0, 4, dark);
      block(ctx, .07, .26, 1.3, 3.16, 4, 7, purple);
      block(ctx, .07, .31, .29, 3.02, 10, 16, purple);
      for (let i = 0; i < 3; i++) {
        block(ctx, .35, .62 + i * .81, .96, .76, 10, 4, cushion);
        block(ctx, .34, .62 + i * .81, .24, .75, 13, 10, cushion);
      }
      block(ctx, .1, .26, 1.29, .28, 10, 9, purple);
      block(ctx, .1, 3.09, 1.29, .33, 10, 9, purple);
      block(ctx, .66, 2.15, .45, .42, 14, 6, ['#ecd09d', '#d39d79', '#ad7671']);
      block(ctx, .59, .8, .46, .37, 14, 6, ['#efa5ad', '#c98299', '#a56a87']);
    } },
    { depth: 4.2, draw() {
      block(ctx, 1.42, 2.29, .12, 1.49, 0, 8, wood);
      block(ctx, 2.27, 2.29, .12, 1.49, 0, 8, wood);
      block(ctx, 1.36, 2.2, 1.08, 1.64, 8, 3, paleWood);
      block(ctx, 1.87, 2.4, .33, .43, 11, 1.5, ['#b37f9d', '#805d7b', '#6c4c67']);
      block(ctx, 1.53, 3.2, .26, .24, 11, 4, ['#fff0cc', '#e9c68a', '#c9a185']);
      block(ctx, 1.56, 3.22, .18, .18, 15, .2, ['#81594d', '#81594d', '#81594d']);
    } },
    { depth: 4.05, draw() {
      block(ctx, 3.26, .03, 2.48, .3, 0, 34, ['#9b7460', '#5e4758', '#765358']);
      for (let level = 0; level < 3; level++) {
        const z = 2 + 10 * level;
        const books: Surface[] = [['#e29b92', '#ce797d', '#ac6370'], ['#b3ace2', '#8979ae', '#716398'], ['#aed1aa', '#7ca79b', '#62908b'], ['#edc88d', '#cf9f73', '#a7775d']];
        block(ctx, 3.2, .02, 2.6, .81, z - 1, 1.35, paleWood);
        for (let i = 0; i < 8; i++) block(ctx, 3.38 + i * .275, .41, .215, .37, z + .35, 4 + (i * 3 + level) % 5, books[(i * 3 + level) % 4]);
      }
      block(ctx, 3.2, .02, .14, .81, 0, 34, wood);
      block(ctx, 5.68, .02, .14, .81, 0, 34, wood);
      block(ctx, 3.2, .02, 2.6, .81, 33, 2, paleWood);
      plant(ctx, 4.86, .1, 35, .67);
    } },
    { depth: 4.95, draw: () => plant(ctx, .17, 4.22, 0, 1.18) },
    { depth: 8.75, draw() {
      block(ctx, .16, 7.28, 1.53, .91, 0, 12, wood);
      block(ctx, .09, 7.2, 1.66, 1.06, 12, 2.5, paleWood);
      block(ctx, .22, 8.2, 1.25, .025, 3, 6, ['#c58b64', '#bc805e', '#a06556']);
      block(ctx, .72, 8.24, .28, .05, 6, 1.5, ['#efc58b', '#d9ad86', '#b68b78']);
      plant(ctx, .23, 7.58, 14.5, .68);
      block(ctx, .87, 7.44, .6, .53, 14.5, 1.5, cushion);
      block(ctx, .86, 7.5, .54, .48, 16, 1.6, ['#e3b98e', '#c98771', '#a17268']);
    } },
    { depth: 9.35, draw() {
      const [x, y] = project(.38, 8.97);
      rect(ctx, x - 3, y - 2, 7, 3, '#79586d'); rect(ctx, x, y - 32, 2, 31, '#c28d68');
      rect(ctx, x - 4, y - 39, 9, 3, '#e7b389'); rect(ctx, x - 5, y - 36, 11, 4, '#efc59c');
      rect(ctx, x - 6, y - 32, 13, 4, '#ffdb9b'); rect(ctx, x - 6, y - 29, 13, 1, '#b17a6d');
    } },
    { depth: 9.8, draw() {
      block(ctx, 7.2, .3, .15, .54, 0, 16, wood);
      block(ctx, 9.88, .29, .17, .54, 0, 16, wood);
      block(ctx, 7.13, .14, 3.02, .85, 15, 3, paleWood);
      monitor(ctx, 7.44, .27, 18, time, '#a8c2f0');
      monitor(ctx, 8.53, .25, 18, time + 450, '#a4dfba');
      block(ctx, 7.95, .76, .75, .23, 18, 1.5, ['#edcaae', '#bc9592', '#997b89']);
      block(ctx, 9.74, .59, .23, .22, 18, 4, ['#f2d5a8', '#efae7f', '#c28b73']);
    } },
    { depth: 11.75, draw() {
      block(ctx, 10.19, 1.29, .45, .46, 0, 8, dark);
      block(ctx, 10.08, 1.14, .7, .73, 8, 4, purple);
      block(ctx, 10.08, 1.72, .7, .15, 11, 10, cushion);
    } },
    { depth: 12.3, draw: () => plant(ctx, 11.12, .33, 0, 1.26) },
    { depth: 20.5, draw: () => plant(ctx, 11.15, 9.05, 0, theme === 'lab' ? 1 : 1.18) },
  ];
}

export function drawAvatar(ctx: CanvasRenderingContext2D, x: number, y: number, avatar: Avatar, direction: Direction, stride = 0, zoom = 1) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(zoom * (direction === 'sw' || direction === 'nw' ? -1 : 1), zoom);
  const skin = skinColors[avatar.skin];
  const outfit = outfitColors[avatar.outfit];
  const away = direction === 'ne' || direction === 'nw';
  const girl = avatar.character === 'girl';
  const ponytail = avatar.hair === 'ponytail';
  const hair = avatar.hair === 'cap' ? '#4d5274' : avatar.hair === 'bob' || ponytail ? '#734d4e' : '#4a3441';
  rect(ctx, -8, -2, 16, 3, '#46354f4d'); rect(ctx, -5, -3, 11, 5, '#46354f33');
  rect(ctx, -5, -8 - stride, 4, 7, '#4b3d5a'); rect(ctx, 1, -8 + stride, 4, 7, '#5c4d6b');
  rect(ctx, -6, -2 - stride, 6, 2, '#3a304b'); rect(ctx, 1, -2 + stride, 6, 2, '#3a304b');
  rect(ctx, -6, -17, 12, 11, '#4f3d63'); rect(ctx, -7, -15, 14, 6, outfit);
  rect(ctx, -5, -17, 10, 10, outfit); rect(ctx, -2, -10, 6, 2, '#ffffff41');
  if (girl) {
    rect(ctx, -4, -12, 8, 2, '#4f3d63');
    rect(ctx, -6, -10, 12, 5, outfit); rect(ctx, -7, -6, 14, 2, outfit);
    rect(ctx, -6, -5, 12, 1, '#fff0dd75');
  }
  rect(ctx, -7, -10, 2, 3, skin); rect(ctx, 5, -10, 2, 3, skin);
  rect(ctx, -2, -18, 5, 3, skin); rect(ctx, -5, -26, 11, 9, skin);
  rect(ctx, -6, -25, 2, 7, hair); rect(ctx, -4, -29, 9, 4, hair); rect(ctx, -5, -27, 12, 3, hair);
  rect(ctx, -4, -28, 7, 1, '#f9c3aa38');
  if (avatar.hair === 'cap') {
    rect(ctx, -5, -29, 11, 4, outfit); rect(ctx, 1, -26, 7, 2, outfit);
  }
  if (avatar.hair === 'bob') rect(ctx, -6, -24, 3, 8, hair);
  if (ponytail) {
    rect(ctx, -8, -26, 4, 4, hair); rect(ctx, -10, -24, 5, 6, hair);
    rect(ctx, -11, -20 + Math.sign(stride), 4, 5, hair);
    rect(ctx, -8, -25, 2, 4, outfit);
  }
  if (away) rect(ctx, -5, -25, 11, 7, hair);
  else {
    rect(ctx, 0, -23, 1, 2, '#332537'); rect(ctx, 4, -23, 1, 2, '#332537');
    rect(ctx, 2, -19, 3, 1, '#fff0dd'); rect(ctx, -4, -20, 2, 1, '#b85f63');
  }
  ctx.restore();
}

export function projectIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, index: number) {
  rect(ctx, x - 5, y - 3, 11, 7, '#41354f'); rect(ctx, x - 4, y - 4, 9, 9, '#41354f');
  rect(ctx, x - 4, y - 3, 9, 7, color); rect(ctx, x - 3, y - 4, 7, 2, color);
  rect(ctx, x - 3, y - 2, 7, 1, '#ffffff9c');
  if (index % 3 === 0) {
    rect(ctx, x, y - 2, 2, 3, '#634581'); rect(ctx, x - 1, y, 2, 2, '#634581'); rect(ctx, x, y + 2, 1, 1, '#634581');
  } else if (index % 3 === 1) {
    rect(ctx, x - 2, y - 1, 2, 1, '#346159'); rect(ctx, x, y + 1, 2, 1, '#346159'); rect(ctx, x + 1, y, 2, 1, '#346159');
  } else {
    rect(ctx, x - 2, y, 5, 2, '#785449'); rect(ctx, x - 1, y - 1, 1, 4, '#785449'); rect(ctx, x + 1, y - 1, 1, 4, '#785449');
  }
}

export function projectHotspot(tile: Point): Vertex {
  return project(tile.x + .5, tile.y + .5, 22);
}

export function neighborDoorPosition(index: number) {
  const tile = index < 2 ? 1.35 : 3.25;
  return index % 2 === 0 ? project(0, tile, 17) : project(tile, 0, 17);
}

export function drawNeighborDoors(ctx: CanvasRenderingContext2D, doors: NeighborDoor[]) {
  doors.forEach(({ locked }, index) => {
    const [x, y] = neighborDoorPosition(index);
    rect(ctx, x - 11, y - 17, 22, 34, '#3b294b');
    rect(ctx, x - 8, y - 15, 16, 31, locked ? '#92705f' : index % 2 ? '#9e71cb' : '#73a6a6');
    rect(ctx, x - 6, y - 12, 12, 25, '#322247');
    if (locked) {
      rect(ctx, x - 3, y - 8, 6, 8, '#ffe38e');
      rect(ctx, x - 1, y - 6, 2, 4, '#322247');
      rect(ctx, x - 5, y - 2, 10, 8, '#d59751');
      rect(ctx, x, y + 1, 1, 3, '#322247');
    } else {
      rect(ctx, x - 4, y - 9, 8, 13, index % 2 ? '#bd8eec' : '#a1e1cf');
      rect(ctx, x + 3, y + 8, 3, 2, '#ffe38e');
    }
    rect(ctx, x - 13, y + 16, 26, 3, '#bea4c3');
  });
}

export function drawRoomBase(ctx: CanvasRenderingContext2D, theme: RoomAppearance, layout?: RoomLayout, metrics?: RoomMetrics, notes?: GuestNote[], light: RoomLight = theme === 'night' ? 'night' : 'day') {
  floor(ctx, theme, layout?.plan);
  const beam = roomLights[light].beam;
  face(ctx, [[0, 3.3, 0], [0, 6.4, 0], [3.4, 8.6, 0], [4.9, 6.1, 0]], beam);
  face(ctx, [[3.35, 0, 0], [6.45, 0, 0], [8.4, 3.7, 0], [5.7, 4.15, 0]], beam);
  walls(ctx, theme, light, layout, metrics?.joined);
  notes?.forEach((note, index) => {
    const column = 1 + (index % 6) * .37;
    const [x, y] = index < 6 ? project(0, column, 48) : project(column, 0, 46);
    rect(ctx, x - 2, y - 3, 7, 8, '#514052');
    rect(ctx, x - 3, y - 4, 7, 7, index % 3 === 0 ? '#ffe288' : index % 3 === 1 ? '#f1aaca' : '#bde0bd');
    rect(ctx, x - 2, y - 2, note.text.length > 4 ? 5 : 3, 1, '#896d7b');
    rect(ctx, x - 2, y, 3, 1, '#a77d89');
  });
}

export function drawMotes(ctx: CanvasRenderingContext2D, time: number, light: RoomLight, dusty: boolean) {
  ctx.save();
  ctx.fillStyle = light === 'night' ? '#e0bcff' : '#fff1c4';
  for (let index = 0; index < (dusty ? 16 : 8); index++) {
    const x = 70 + (index * 71 + time / 220) % 342;
    const y = 110 + (index * 37 + Math.sin(time / 1800 + index) * 8) % 142;
    ctx.globalAlpha = .18 + (Math.sin(index * 1.2 + time / 1300) + 1) * .15;
    ctx.fillRect(Math.round(x), Math.round(y), index % 3 === 0 ? 2 : 1, 1);
  }
  ctx.restore();
}

export function drawRoomObjects(ctx: CanvasRenderingContext2D, theme: RoomAppearance, projectCount: number, time: number, selected: number | null, characters: Item[], layout?: RoomLayout, shownProjects?: number[]) {
  const indices = shownProjects ?? projectTiles.slice(0, projectCount).map((_, index) => index);
  const stands = indices.map((index): Item => {
    const tile = projectTiles[index];
    return { depth: tile.x + tile.y + 1.08, draw() {
      const { x, y } = tile;
      const color = projectColors[index];
      const [px, py] = projectHotspot(tile);
      block(ctx, x + .08, y + .08, .83, .83, 0, 3, dark);
      block(ctx, x + .2, y + .2, .59, .59, 3, 7, [color, '#665279', '#514362']);
      block(ctx, x + .12, y + .12, .75, .75, 10, 2, [color, '#9575ad', '#785b93']);
      rect(ctx, px - 8, py + 4, 17, 8, `${color}28`);
      const bob = Math.sin(time / 450 + index) > .1 ? -1 : 0;
      projectIcon(ctx, px, py + bob, color, index);
      if (selected === index || Math.sin(time / 700 + index * 1.8) > .72) {
        rect(ctx, px + 8, py - 8, 1, 5, '#fff8d1'); rect(ctx, px + 6, py - 6, 5, 1, '#fff8d1');
      }
    } };
  });
  for (const item of [...(layout ? dressRoom(ctx, layout, time) : furniture(ctx, theme, time)), ...stands, ...characters].sort((a, b) => a.depth - b.depth)) item.draw();
}
