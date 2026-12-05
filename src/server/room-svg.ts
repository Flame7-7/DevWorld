import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { artHeight, artWidth, drawAvatar, drawRoomBase, drawRoomObjects, project } from '../client/art.ts';
import { ghostRoutes } from '../shared/ghosts.ts';
import { defaultAvatar, githubLogin, roomAppearance, spawn, type Room } from '../shared/world.ts';

export const roomSvgLimit = 150_000;
const png = (canvas: Canvas) => `data:image/png;base64,${canvas.toBuffer('image/png').toString('base64')}`;
const context = (canvas: Canvas) => canvas.getContext('2d') as unknown as CanvasRenderingContext2D;

export function animatedRoomSvg(room: Room) {
  const layout = room.layout;
  const theme = roomAppearance(room);
  const login = githubLogin(room.profile?.login) ?? githubLogin(room.id.slice('github-'.length)) ?? 'guest';
  const scene = createCanvas(artWidth, artHeight);
  const ctx = context(scene);
  drawRoomBase(ctx, theme, layout, room.metrics);
  drawRoomObjects(ctx, theme, room.projects.length, 0, null, [], layout && {
    ...layout, props: layout.props.filter(prop => prop.kind !== 'plant'),
  });

  const plants = layout?.props.filter(prop => prop.kind === 'plant').map((prop, index) => {
    const [x, y] = project(prop.x + .5, prop.y + .5);
    const layer = createCanvas(40, 48);
    const plant = context(layer);
    plant.translate(20 - x, 39 - y);
    drawRoomObjects(plant, theme, 0, 0, null, [], { ...layout, props: [prop], dusty: false });
    return `<image class="plant" x="${x - 20}" y="${y - 39}" width="40" height="48" style="transform-origin:${x}px ${y}px;animation-delay:-${index * .7}s" href="${png(layer)}"/>`;
  }).join('') ?? '';

  const glows = layout?.props.filter(prop => prop.kind === 'lamp').map(prop => {
    const [x, y] = project(prop.x + .45, prop.y + .45, 33);
    return `<ellipse class="lamp" cx="${x}" cy="${y}" rx="27" ry="19" fill="url(#light)" opacity="0.56"/>`;
  }).join('') ?? '';
  const path = ghostRoutes(room).find(route => route.length > 1) ?? [spawn];
  const steps = [...path, path[0]].map(({ x, y }) => project(x + .5, y + .5));
  const [startX, startY] = steps[0];
  const route = steps.map(([x, y], index) =>
    `${(index / path.length * 100).toFixed(3)}%{transform:translate(${x - startX}px,${y - startY}px)}`).join('');
  const ghost = createCanvas(24, 33);
  drawAvatar(context(ghost), 12, 30, { ...defaultAvatar, outfit: 'mint' }, 'se');
  const sprite = `<g class="ghost" transform="translate(${startX - 12} ${startY - 30})"><g class="walk"><image class="step" width="24" height="33" href="${png(ghost)}"/></g></g>`;

  for (const scale of [1, .75, .5, .25]) {
    const layer = scale === 1 ? scene : createCanvas(artWidth * scale, Math.floor(artHeight * scale));
    if (layer !== scene) {
      const scaled = layer.getContext('2d');
      scaled.imageSmoothingEnabled = false;
      scaled.drawImage(scene, 0, 0, layer.width, layer.height);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400" role="img" aria-labelledby="room-title">
<title id="room-title">@${login}’s DevWorld room</title>
<defs><radialGradient id="light"><stop stop-color="#ffcf82" stop-opacity=".67"/><stop offset="1" stop-color="#ffb267" stop-opacity="0"/></radialGradient></defs>
<style>
image{image-rendering:pixelated}.plant{animation:sway 4s ease-in-out infinite alternate}.lamp{animation:glow 3.4s ease-in-out infinite alternate}
.ghost{opacity:.68}.walk{animation:walk ${Math.max(path.length * .75, 1)}s linear infinite}.step{animation:step .38s steps(2,end) infinite alternate}
@keyframes sway{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}@keyframes glow{from{opacity:.25}to{opacity:.86}}
@keyframes walk{${route}}@keyframes step{from{transform:translateY(0)}to{transform:translateY(-2px)}}
@media(prefers-reduced-motion:reduce){.plant,.lamp,.walk,.step{animation:none}}
</style>
<rect width="600" height="400" rx="12" fill="#171120"/><rect x="12" y="12" width="576" height="376" rx="8" fill="#21172e"/>
<g transform="translate(60 44)"><image width="480" height="310" href="${png(layer)}"/>${glows}${plants}${sprite}</g>
<text x="26" y="40" fill="#ffbf61" font-family="monospace" font-weight="bold" font-size="16">DEVWORLD</text>
<text x="26" y="370" fill="#fff0d4" font-family="monospace" font-size="18">@${login}</text>
<text x="574" y="370" text-anchor="end" fill="#d4bdeb" font-family="monospace" font-size="13">Visit my room ↗</text></svg>`;
    if (Buffer.byteLength(svg) < roomSvgLimit) return svg;
  }
  throw new Error('The animated room exceeded the image size limit.');
}
