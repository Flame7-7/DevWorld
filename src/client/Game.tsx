import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Footprints, Hand, Heart, Maximize, Minimize, Minus, MousePointer2, PartyPopper, Plus } from 'lucide-react';
import { emoteLabels, emotes, githubRoomPath, projectTiles, roomAppearance, type Avatar, type Emote, type Player, type Point, type Reply, type Room, type StudioStyle } from '../shared/world.ts';
import { artHeight, artWidth, drawAvatar, drawMotes, drawNeighborDoors, drawRoomBase, drawRoomObjects, neighborDoorPosition, project, projectHotspot, projectIcon, projectColors } from './art.ts';
import type { NeighborDoor } from '../shared/city.ts';
import type { Bubble, Delivery } from './useWorld.ts';
import { canSeeBubble, ghostPose, ghostRoutes } from '../shared/ghosts.ts';
import { localLight, movementBlend, roomLights } from '../shared/daylight.ts';
import { floorplanNames } from '../shared/floorplans.ts';
import { useRoomViewport } from './useRoomViewport.ts';

const directions: Record<string, Point> = {
  w: { x: 0, y: -1 }, arrowup: { x: 0, y: -1 },
  a: { x: -1, y: 0 }, arrowleft: { x: -1, y: 0 },
  s: { x: 0, y: 1 }, arrowdown: { x: 0, y: 1 },
  d: { x: 1, y: 0 }, arrowright: { x: 1, y: 0 },
};
const reactionIcons = { wave: Hand, heart: Heart, celebrate: PartyPopper, follow: Footprints };
const ghostOutfits = ['blue', 'mint', 'lilac'] as const;
const noDoors: NeighborDoor[] = [];
export type Burst = { tile: Point; startedAt: number };

function fireworks(ctx: CanvasRenderingContext2D, x: number, y: number, age: number) {
  if (age < 0 || age > 1550) return;
  const colors = ['#ffce79', '#f3a2d9', '#a9e4cd', '#cdbaff'];
  ctx.save();
  ctx.globalAlpha = 1 - age / 1550;
  for (let index = 0; index < 28; index++) {
    const angle = index * 2.4;
    const drift = 8 + (index % 7) * 5;
    const phase = age / 520;
    const dx = Math.cos(angle) * phase * drift;
    const dy = Math.sin(angle) * phase * drift - 10 + phase * phase * 4;
    ctx.fillStyle = colors[index % colors.length];
    ctx.fillRect(Math.round(x + dx), Math.round(y + dy), 2 + (index % 2), 2);
  }
  ctx.restore();
}

export function AvatarImage({ avatar, large = false }: { avatar: Avatar; large?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 26, 36);
    drawAvatar(ctx, 13, 34, avatar, 'se');
  }, [avatar]);
  return <canvas ref={canvas} className={large ? 'avatar-image avatar-image-large' : 'avatar-image'} width={26} height={36} aria-hidden="true" />;
}

export function ProjectIcon({ index }: { index: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 15, 15);
    projectIcon(ctx, 7, 7, projectColors[index], index);
  }, [index]);
  return <canvas ref={canvas} width={15} height={15} aria-hidden="true" />;
}

export function StudioPreview({ style }: { style: StudioStyle }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const appearance = roomAppearance({ theme: 'studio', style });
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, artWidth, artHeight);
    drawRoomBase(ctx, appearance);
    drawRoomObjects(ctx, appearance, 2, 0, null, []);
  }, [appearance]);
  return <canvas className={`studio-preview theme-${appearance}`} width={artWidth} height={artHeight} ref={canvas} aria-hidden="true" />;
}

type GameProps = {
  room: Room;
  players: Player[];
  selfId: string;
  bubbles: Record<string, Bubble>;
  reactionNotice: { text: string } | null;
  enabled: boolean;
  onMove: (delta: Point) => void;
  onOpen: (index: number) => void;
  onEmote: (emote: Emote) => void;
  canvas: RefObject<HTMLCanvasElement | null>;
  burst: Burst | null;
  delivery: Delivery | null;
  onTrophy: () => void;
  onUnlock: (login: string) => Promise<Reply<NeighborDoor>>;
};

export function Game({ room, players, selfId, bubbles, reactionNotice, enabled, onMove, onOpen, onEmote, canvas, burst, delivery, onTrophy, onUnlock }: GameProps) {
  const view = useRoomViewport();
  const [selected, setSelected] = useState<number | null>(null);
  const [reaction, setReaction] = useState('');
  const [arrival, setArrival] = useState('');
  const [daylight, setDaylight] = useState(() => localLight(new Date()));
  const [neighbors, setNeighbors] = useState<{ roomId: string; doors: NeighborDoor[] }>();
  const doors = neighbors?.roomId === room.id ? neighbors.doors : noDoors;
  const [unlock, setUnlock] = useState<{ roomId: string; message: string; pending?: boolean; path?: string }>();
  const doorNotice = unlock?.roomId === room.id ? unlock : undefined;
  const shareInput = useRef<HTMLInputElement>(null);
  const light = room.style === 'night' ? 'night' : daylight;
  const paths = useMemo(() => ghostRoutes(room), [room.id, room.layout, room.projects.length]);
  const latest = useRef({ players, selfId, onMove, onOpen, onTrophy, selected, bubbles, burst, delivery });
  latest.current = { players, selfId, onMove, onOpen, onTrophy, selected, bubbles, burst, delivery };
  const lastMove = useRef(0);
  const queuedStep = useRef<number | undefined>(undefined);
  const self = players.find(player => player.id === selfId);
  const appearance = roomAppearance(room);
  const trophy = room.layout?.props.find(prop => prop.kind === 'trophy' || prop.kind === 'gold-trophy');
  const trophyPosition = trophy && project(trophy.x + trophy.width / 2, trophy.y + .48, 22);

  useEffect(() => {
    if (!room.builtAt) return;
    const abort = new AbortController();
    void fetch(`/api/u/${encodeURIComponent(room.id.slice(7))}/doors`, { signal: abort.signal })
      .then(response => response.ok ? response.json() : [])
      .then(doors => { if (!abort.signal.aborted) setNeighbors({ roomId: room.id, doors }); }).catch(() => {});
    return () => abort.abort();
  }, [room.id, room.builtAt]);

  async function openDoor(door: NeighborDoor) {
    const roomId = room.id;
    setUnlock({ roomId, pending: true, message: `Building @${door.login}’s room…` });
    const reply = await onUnlock(door.login);
    if (reply.ok) {
      setNeighbors(current => current?.roomId === roomId ? {
        ...current, doors: current.doors.map(item => item.id === door.id ? reply.value : item),
      } : current);
    }
    setUnlock(current => current?.roomId === roomId ? {
      roomId, message: reply.ok ? `@${door.login}’s door is unlocked.` : reply.error,
      path: reply.ok ? githubRoomPath(door.login) : undefined,
    } : current);
  }

  async function copyDoor() {
    const input = shareInput.current;
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      setUnlock(current => current?.roomId === room.id ? { ...current, message: 'Room link copied.' } : current);
    } catch {
      input.focus();
      input.select();
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setDaylight(localLight(new Date())), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setReaction(reactionNotice?.text ?? '');
    if (!reactionNotice) return;
    const timer = window.setTimeout(() => setReaction(''), 2800);
    return () => window.clearTimeout(timer);
  }, [reactionNotice]);
  useEffect(() => {
    setArrival(delivery ? `Package delivery · ${delivery.repo}` : '');
    if (!delivery) return;
    const timer = window.setTimeout(() => setArrival(''), 6500);
    return () => window.clearTimeout(timer);
  }, [delivery]);

  function step(delta: Point) {
    if (!enabled) return;
    const remaining = 95 - (performance.now() - lastMove.current);
    const send = () => {
      queuedStep.current = undefined;
      lastMove.current = performance.now();
      latest.current.onMove(delta);
    };
    window.clearTimeout(queuedStep.current);
    if (remaining <= 0) send();
    else queuedStep.current = window.setTimeout(send, Math.ceil(remaining) + 1);
  }

  useEffect(() => () => {
    window.clearTimeout(queuedStep.current);
    queuedStep.current = undefined;
  }, [room.id, enabled]);

  useEffect(() => {
    setSelected(null);
    const surface = canvas.current;
    const ctx = surface?.getContext('2d');
    if (!surface || !ctx) return;
    const base = document.createElement('canvas');
    base.width = artWidth;
    base.height = artHeight;
    drawRoomBase(base.getContext('2d')!, appearance, room.layout, room.metrics, room.notes, light);
    drawNeighborDoors(base.getContext('2d')!, doors);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const positions = new Map<string, Point>();
    let previous = 0;
    let frame = 0;
    let animation = 0;

    function render(now: number) {
      animation = requestAnimationFrame(render);
      const elapsed = now - previous;
      if (elapsed < 15) return;
      const blend = movementBlend(elapsed);
      previous = now;
      frame = reduced ? 0 : now;
      const view = latest.current;
      const viewer = view.players.find(player => player.id === view.selfId);
      const characters = view.players.map(player => {
        const from = positions.get(player.id) ?? player;
        const moved = Math.abs(player.x - from.x) + Math.abs(player.y - from.y) > .04;
        const point = reduced || !moved ? player : { x: from.x + (player.x - from.x) * blend, y: from.y + (player.y - from.y) * blend };
        positions.set(player.id, point);
        const [x, y] = project(point.x + .5, point.y + .5);
        const stride = moved && !reduced ? Math.round(Math.sin(now / 38) * 2) : 0;
        const dancing = !reduced && view.bubbles[player.id]?.emote === 'dance' && view.bubbles[player.id].expiresAt > now;
        return { depth: point.x + point.y + 1.03, x, y, player, draw: () => drawAvatar(ctx!, x, y - (dancing ? Math.abs(Math.sin(now / 115)) * 5 : 0), player.avatar, player.direction, dancing ? Math.round(Math.sin(now / 90) * 3) : stride) };
      });
      if (positions.size > characters.length) for (const id of positions.keys()) {
        if (!view.players.some(player => player.id === id)) positions.delete(id);
      }
      ctx!.clearRect(0, 0, artWidth, artHeight);
      ctx!.drawImage(base, 0, 0);
      drawMotes(ctx!, frame, light, room.layout?.dusty ?? false);
      const ghosts = view.players.length === 1 ? paths.map((path, index) => {
        const ghost = ghostPose(path, index * 1.7 + frame / 570);
        const [x, y] = project(ghost.x + .5, ghost.y + .5);
        return { x, y, depth: ghost.x + ghost.y + 1, draw() {
          ctx!.save(); ctx!.globalAlpha = .53;
          drawAvatar(ctx!, x, y, { name: 'Ghost', outfit: ghostOutfits[index], skin: 'light', hair: 'crop' }, ghost.direction, reduced ? 0 : Math.round(Math.sin(now / 59)));
          ctx!.restore();
        } };
      }) : [];
      drawRoomObjects(ctx!, appearance, room.projects.length, frame, view.selected, [...characters, ...ghosts], room.layout);
      ctx!.textAlign = 'center'; ctx!.font = '6px monospace';
      for (const ghost of ghosts) {
        ctx!.fillStyle = '#3e334fac'; ctx!.fillRect(ghost.x - 14, ghost.y - 42, 28, 9);
        ctx!.fillStyle = '#e9daff'; ctx!.fillText('GHOST', ghost.x, ghost.y - 36);
      }
      if (!reduced && view.burst) {
        const [x, y] = projectHotspot(view.burst.tile);
        fireworks(ctx!, x, y, now - view.burst.startedAt);
      }
      if (view.delivery) {
        const age = now - view.delivery.startedAt;
        const [x, y] = project(8.5, 5.8);
        if (age < 6400) {
          ctx!.fillStyle = '#6c4058'; ctx!.fillRect(x - 9, y - 13, 18, 12);
          ctx!.fillStyle = '#e9a36d'; ctx!.fillRect(x - 8, y - 15, 16, 11);
          ctx!.fillStyle = '#ffe09a'; ctx!.fillRect(x - 2, y - 15, 4, 10);
        }
        if (!reduced) fireworks(ctx!, x, y - 17, age);
      }
      for (const { x, y, player } of characters) {
        const local = player.id === view.selfId;
        const name = local ? 'YOU' : Array.from(player.avatar.name).slice(0, 12).join('');
        ctx!.font = local ? 'bold 7px monospace' : '7px monospace';
        const width = Math.ceil(ctx!.measureText(name).width) + 8;
        ctx!.fillStyle = local ? '#59377e' : '#493956';
        ctx!.fillRect(x - Math.floor(width / 2), y - 43, width, 10);
        ctx!.fillStyle = '#fff3ee';
        ctx!.textAlign = 'center';
        ctx!.fillText(name, x, y - 36);
        const bubble = view.bubbles[player.id];
        if (bubble && bubble.expiresAt > now && (bubble.kind !== 'chat' || viewer && canSeeBubble(viewer, player))) {
          const characters = Array.from(bubble.text);
          const text = characters.length > 31 ? `${characters.slice(0, 30).join('')}…` : bubble.text;
          ctx!.font = bubble.kind === 'emote' ? 'bold 10px system-ui' : '8px system-ui';
          const size = Math.min(152, Math.ceil(ctx!.measureText(text).width) + 10);
          const center = Math.max(size / 2 + 3, Math.min(artWidth - size / 2 - 3, x));
          const top = Math.max(2, y - 64);
          ctx!.fillStyle = '#3c2b50';
          ctx!.fillRect(Math.round(center - size / 2) - 1, top - 1, size + 2, 16);
          ctx!.fillRect(x - 2, top + 13, 4, 4);
          ctx!.fillStyle = bubble.kind === 'emote' ? '#f8d8a9' : '#fff7ee';
          ctx!.fillRect(Math.round(center - size / 2), top, size, 14);
          ctx!.fillStyle = '#342342';
          ctx!.fillText(text, center, top + 10, size - 8);
        }
      }
    }
    animation = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animation);
  }, [room.id, appearance, room.projects.length, room.layout, room.metrics, room.notes, canvas, paths, light, doors]);

  useEffect(() => {
    if (!enabled) return;
    const held = new Set<string>();
    let timer: number | null = null;
    let repeatsAfter = 0;
    const clear = () => {
      held.clear();
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    };
    function keydown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement)?.closest('input, textarea, select, button, a, [contenteditable]')) return;
      const key = event.key.toLowerCase();
      if (key === 'e' && !event.repeat) {
        const me = latest.current.players.find(player => player.id === latest.current.selfId);
        if (!me) return;
        const nearest = projectTiles.slice(0, room.projects.length).findIndex(tile => Math.abs(me.x - tile.x) + Math.abs(me.y - tile.y) <= 1);
        if (nearest >= 0) latest.current.onOpen(nearest);
        else if (trophy) {
          const dx = Math.max(trophy.x - me.x, me.x - trophy.x - trophy.width + 1, 0);
          const dy = Math.max(trophy.y - me.y, me.y - trophy.y - trophy.depth + 1, 0);
          if (dx + dy <= 1) latest.current.onTrophy();
        }
      }
      if (!directions[key]) return;
      event.preventDefault();
      if (event.repeat) return;
      held.add(key);
      step(directions[key]);
      repeatsAfter = performance.now() + 150;
      timer ??= window.setInterval(() => {
        const last = [...held].at(-1);
        if (last && performance.now() >= repeatsAfter) step(directions[last]);
      }, 105);
    }
    function keyup(event: KeyboardEvent) {
      held.delete(event.key.toLowerCase());
      if (!held.size) clear();
    }
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', clear);
    document.addEventListener('focusin', clear);
    return () => {
      clear();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', clear);
      document.removeEventListener('focusin', clear);
    };
  }, [enabled, room.id, room.projects.length, trophy]);

  const touchDirections = [
    { key: 'w', label: 'Move up', icon: ChevronUp }, { key: 'a', label: 'Move left', icon: ChevronLeft },
    { key: 's', label: 'Move down', icon: ChevronDown }, { key: 'd', label: 'Move right', icon: ChevronRight },
  ];

  const fullscreenLabel = view.fullscreen ? 'Exit room fullscreen' : 'Enter room fullscreen';
  const zoomPercent = Math.round(view.zoom * 100);
  return <section ref={view.roomView} className={`game${view.fullscreen === 'expanded' ? ' game-expanded' : ''}`} aria-label="Room map" aria-describedby="game-controls">
    <div ref={view.stage} className={`game-stage theme-${appearance} light-${light}${room.builtAt ? ' github-stage' : ''}`} tabIndex={0} aria-label="Game area">
      <div className="stage-label"><span className="stage-tiles" aria-hidden="true" /> {room.builtAt ? 'GITHUB ROOM' : room.theme === 'studio' ? 'PERSONAL STUDIO' : 'PUBLIC ROOM'}</div>
      <div className="reaction-tools" role="group" aria-label="Room reactions">{emotes.filter(emote => emote !== 'dance').map(emote => {
        const Icon = reactionIcons[emote];
        const { action } = emoteLabels[emote];
        return <button key={emote} type="button" aria-label={action} title={action} disabled={!enabled} onClick={event => {
          event.currentTarget.closest<HTMLElement>('.game-stage')?.focus({ preventScroll: true });
          onEmote(emote);
        }}><Icon size={16} /></button>;
      })}</div>
      <div aria-live="polite" aria-atomic="true" className={reaction ? 'reaction-toast' : 'reaction-toast reaction-toast-empty'}>{reaction}</div>
      {arrival && <div className="delivery-callout" role="status">{arrival}</div>}
      <div className="room-viewport" ref={view.viewport} data-zoomed={view.zoom > 1}
        onPointerDown={view.startPan} onPointerMove={view.movePan} onLostPointerCapture={view.stopPan}>
        <div className="room-camera" style={{ '--room-zoom': view.zoom, transform: `translate(${view.offset.x}px, ${view.offset.y}px)` } as CSSProperties}>
          <div className="canvas-frame camera-entry" key={room.id}>
            <canvas className="room-canvas" width={artWidth} height={artHeight} ref={canvas} aria-hidden="true" />
            {trophyPosition && <button type="button" className="hotspot" aria-label="Inspect trophy shelf" title="Trophy shelf"
              style={{ left: `${trophyPosition[0] / artWidth * 100}%`, top: `${trophyPosition[1] / artHeight * 100}%` }} onClick={onTrophy} />}
            {doors.map((door, index) => {
              const [x, y] = neighborDoorPosition(index);
              const style = { left: `${x / artWidth * 100}%`, top: `${y / artHeight * 100}%` };
              if (door.locked) return <button type="button" className="hotspot neighbor-door" key={door.id} style={style}
                aria-label={`Unlock @${door.login}’s room`} title={`Locked · @${door.login}`} disabled={!enabled || doorNotice?.pending}
                onClick={() => void openDoor(door)} />;
              return <a className="hotspot neighbor-door" key={door.id} href={githubRoomPath(door.login)}
                aria-label={`Visit @${door.login} (${door.relationship})`} title={`${door.relationship} · @${door.login}`}
                style={style} />;
            })}
            {room.projects.map((item, index) => {
              const [x, y] = projectHotspot(projectTiles[index]);
              return <button type="button" className="hotspot" key={item.url} style={{ left: `${x / artWidth * 100}%`, top: `${y / artHeight * 100}%` }}
                aria-label={`Inspect ${item.name} in the room`} title={item.name} onClick={() => onOpen(index)}
                onMouseEnter={() => setSelected(index)} onMouseLeave={() => setSelected(null)} onFocus={() => setSelected(index)} onBlur={() => setSelected(null)} />;
            })}
          </div>
        </div>
      </div>
      <div className="coordinates" aria-label={self ? `Position ${self.x}, ${self.y}` : 'Position unavailable'}>{self ? `${String(self.x).padStart(2, '0')}, ${String(self.y).padStart(2, '0')}` : '–, –'}</div>
      <span className="light-clock" aria-label={`Local room lighting: ${roomLights[light].label}`}>{roomLights[light].label}</span>
      {players.length === 1 && paths.length > 0 && <span className="ghost-count" title="Scripted visitors">{paths.length} {paths.length === 1 ? 'ghost' : 'ghosts'}</span>}
    </div>
    {doorNotice && <div className="door-notice">
      <span role="status">{doorNotice.message}</span>
      {doorNotice.path && <div className="door-share">
        <input ref={shareInput} value={new URL(doorNotice.path, location.origin).href} readOnly aria-label="Unlocked room link" onFocus={event => event.currentTarget.select()} />
        <button type="button" className="secondary" onClick={() => void copyDoor()}>Copy room link</button>
      </div>}
    </div>}
    <div id="game-controls" className="game-controls">
      <div className="keyboard-controls"><span className="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span className="control-copy">or arrow keys to move</span></div>
      <div className="touch-controls" aria-label="Movement controls">{touchDirections.map(({ key, label, icon: Icon }) => <button type="button" key={key} aria-label={label} onClick={() => step(directions[key])}><Icon size={17} /></button>)}</div>
      <span className="control-copy inspect-control"><MousePointer2 size={14} /> Click a project to inspect <span className="near-control">or press <kbd>E</kbd> nearby</span></span>
      <div className="room-view-tools" role="group" aria-label="Room view">
        <button type="button" aria-label="Zoom out of room" title="Zoom out" disabled={!view.canZoomOut} onClick={event => view.changeZoom(-1, event.detail > 0)}><Minus size={15} /></button>
        <button type="button" className="room-zoom" aria-label={`Reset room zoom, currently ${zoomPercent}%`} title="Reset room zoom and position"
          onClick={event => view.changeZoom(0, event.detail > 0)}>{zoomPercent}%</button>
        <button type="button" aria-label="Zoom in on room" title="Zoom in" disabled={!view.canZoomIn} onClick={event => view.changeZoom(1, event.detail > 0)}><Plus size={15} /></button>
        <button type="button" aria-label={fullscreenLabel} title={fullscreenLabel} onClick={() => void view.toggleFullscreen()}>{view.fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}</button>
      </div>
    </div>
    {room.metrics && <div className="room-inscription">
      {room.layout?.plan && <span>{floorplanNames[room.layout.plan]}</span>}
      {room.metrics.languages[0] && <span>{room.metrics.languages[0]}</span>}
      {room.metrics.joined && <span>Joined {room.metrics.joined}</span>}
      <span>{room.metrics.streak === null ? 'Activity unavailable' : `${room.metrics.streak}d ${room.metrics.source === 'calendar' ? 'public commit' : 'public push'} streak`}</span>
      {room.metrics.commits !== null && <span>{room.metrics.commits.toLocaleString()} {room.metrics.source === 'calendar' ? 'public commits in the past year' : 'commits in recent pushes'}</span>}
    </div>}
  </section>;
}
