import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { cityDistricts, cityProject, type CityRoom } from '../shared/city.ts';
import { roomPath } from './useWorld.ts';
import { ThemeToggle } from './preferences.tsx';

type XY = { x: number; y: number };
type View = XY & { zoom: number };

function plot(ctx: CanvasRenderingContext2D, points: XY[], fill: string) {
  ctx.beginPath();
  for (const { x, y } of points) ctx.lineTo(Math.round(x), Math.round(y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

export function City() {
  const [rooms, setRooms] = useState<CityRoom[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<View | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dragging = useRef<{ start: XY; view: View; id: number } | null>(null);
  const districts = useMemo(() => cityDistricts(rooms), [rooms]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/city', { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('City unavailable');
      setRooms(await response.json()); setPhase('ready');
    }).catch(() => { if (!controller.signal.aborted) setPhase('error'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }));
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  const initial = useMemo(() => {
    const corners = districts.flatMap(district => [cityProject(district.x, district.y), cityProject(district.x + district.width, district.y),
      cityProject(district.x, district.y + district.depth), cityProject(district.x + district.width, district.y + district.depth)]);
    const [minX, maxX] = [Math.min(0, ...corners.map(point => point.x)), Math.max(100, ...corners.map(point => point.x))];
    const [minY, maxY] = [-60, Math.max(100, ...corners.map(point => point.y))];
    const zoom = Math.min(1.35, Math.max(.25, Math.min((size.width - 34) / (maxX - minX), (size.height - 30) / (maxY - minY))));
    return { x: size.width / 2 - (minX + maxX) * zoom / 2, y: size.height / 2 - (minY + maxY) * zoom / 2, zoom };
  }, [districts, size]);
  const view = camera ?? initial;

  function magnify(by: number, point = { x: size.width / 2, y: size.height / 2 }) {
    setCamera(previous => {
      const from = previous ?? initial;
      const zoom = Math.min(2.6, Math.max(.25, from.zoom * by));
      const fraction = zoom / from.zoom;
      return { x: point.x - (point.x - from.x) * fraction, y: point.y - (point.y - from.y) * fraction, zoom };
    });
  }

  useEffect(() => {
    const target = viewport.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      magnify(event.deltaY > 0 ? .87 : 1.15, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    }
    target.addEventListener('wheel', wheel, { passive: false });
    return () => target.removeEventListener('wheel', wheel);
  }, [initial, size]);

  const buildings = useMemo(() => districts.flatMap(district => district.buildings.map(building => ({ ...building, accent: district.accent })))
    .sort((a, b) => a.x + a.y - b.x - b.y), [districts]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.setTransform(view.zoom, 0, 0, view.zoom, view.x, view.y);
    for (const district of districts) {
      const east = districts.find(neighbor => neighbor.y === district.y && neighbor.x === district.x + 7);
      if (east) {
        const x = district.x + district.width, y = district.y + district.depth / 2;
        plot(ctx, [cityProject(x - .24, y - .4), cityProject(east.x + .24, y - .4), cityProject(east.x + .24, y + .4), cityProject(x - .24, y + .4)], '#474051');
        plot(ctx, [cityProject(x, y - .04), cityProject(east.x, y - .04), cityProject(east.x, y + .04), cityProject(x, y + .04)], '#b98b64');
      }
    }
    for (const district of districts) {
      const { x, y, width, depth, accent } = district;
      plot(ctx, [cityProject(x, y), cityProject(x + width, y), cityProject(x + width, y + depth), cityProject(x, y + depth)], '#2a2133');
      for (let offset = 1; offset < width; offset++) {
        const from = cityProject(x + offset, y), to = cityProject(x + offset, y + depth);
        ctx.strokeStyle = '#3a3044'; ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
      }
      for (let index = 1; index < width - .6; index++) {
        const tree = cityProject(x + index, y + depth - .42);
        ctx.fillStyle = '#846267'; ctx.fillRect(tree.x - 1, tree.y - 7, 3, 8);
        ctx.fillStyle = '#447b6c'; ctx.fillRect(tree.x - 5, tree.y - 13, 11, 7);
        ctx.fillStyle = '#70a88a'; ctx.fillRect(tree.x - 3, tree.y - 16, 7, 7);
      }
      const label = cityProject(x + .15, y + depth - .28, 4);
      ctx.fillStyle = '#17111f'; ctx.fillRect(label.x - 4, label.y - 11, Math.max(55, district.language.length * 7 + 10), 16);
      ctx.fillStyle = accent; ctx.font = 'bold 11px monospace'; ctx.fillText(district.language, label.x, label.y);
    }
    for (const { x, y, room, accent } of buildings) {
      const height = 20 + Math.min(33, Math.log10(room.stars + 1) * 8);
      const p = (dx: number, dy: number, z = 0) => cityProject(x + dx, y + dy, z);
      plot(ctx, [p(-.12, .72), p(.76, .72), p(.76, .72, height), p(-.12, .72, height)], '#574460');
      plot(ctx, [p(.76, 0), p(.76, .72), p(.76, .72, height), p(.76, 0, height)], '#403449');
      plot(ctx, [p(-.12, 0, height), p(.76, 0, height), p(.76, .72, height), p(-.12, .72, height)], accent);
      plot(ctx, [p(.08, .09, height), p(.45, .09, height), p(.45, .37, height), p(.08, .37, height)], '#ffffff38');
      const chimney = p(.58, .14, height);
      ctx.fillStyle = '#3d3350'; ctx.fillRect(chimney.x - 2, chimney.y - 7, 5, 7);
      for (let level = 9; level < height - 8; level += 8) {
        for (const column of [.04, .31, .58]) {
          const point = p(column, .72, level);
          ctx.fillStyle = room.occupants ? '#fce1a7' : '#876c98'; ctx.fillRect(point.x, point.y, 5, 4);
        }
      }
      const door = p(.35, .72, 7);
      ctx.fillStyle = accent; ctx.fillRect(door.x - 2, door.y, 6, 8);
    }
  }, [buildings, districts, view, size]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const steps: Record<string, XY> = { ArrowLeft: { x: 35, y: 0 }, ArrowRight: { x: -35, y: 0 }, ArrowUp: { x: 0, y: 35 }, ArrowDown: { x: 0, y: -35 } };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault(); setCamera({ ...view, x: view.x + step.x, y: view.y + step.y });
  }

  return <main className="city">
    <header className="entrance-header"><a className="entrance-brand" href="/">DEV<span>WORLD</span></a><div className="entrance-links"><a className="commons-entry" href="/room/commons">The Commons</a><ThemeToggle /></div></header>
    <div className="city-title"><div><h1>DevWorld City</h1><p>Explore the language districts and pick a building to visit.</p></div>
      <div className="city-tools"><button aria-label="Zoom out" onClick={() => magnify(.82)}><Minus size={17} /></button><button aria-label="Zoom in" onClick={() => magnify(1.22)}><Plus size={17} /></button><button aria-label="Reset map view" onClick={() => setCamera(null)}><LocateFixed size={17} /></button></div></div>
    <div className="city-view" ref={viewport} tabIndex={0} aria-label="City map" onKeyDown={move}
      onPointerDown={event => {
        if ((event.target as HTMLElement).closest('a, button')) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = { start: { x: event.clientX, y: event.clientY }, view, id: event.pointerId };
      }} onPointerMove={event => {
        const drag = dragging.current;
        if (drag?.id === event.pointerId) setCamera({ ...drag.view, x: drag.view.x + event.clientX - drag.start.x, y: drag.view.y + event.clientY - drag.start.y });
      }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
      <canvas ref={canvas} width={size.width} height={size.height} aria-hidden="true" />
      {phase !== 'ready' && <p className="city-status" role="status">{phase === 'loading' ? 'Lighting up the city…' : 'The city is offline. Reload to try again.'}</p>}
      {buildings.map(({ x, y, room, accent }) => {
        const point = cityProject(x + .3, y + .37, 23);
        return <a key={room.id} className={`city-building${view.zoom < .57 ? ' city-building-distant' : ''}`} href={roomPath(room.id)} title={`${room.name} · ${room.language}`}
          aria-label={`Visit ${room.name}`} style={{ left: view.x + point.x * view.zoom, top: view.y + point.y * view.zoom,
            width: Math.max(20, Math.min(45, 34 * view.zoom)), height: Math.max(25, Math.min(52, 44 * view.zoom)), '--building-accent': accent } as React.CSSProperties}>
          <span>{room.githubLogin ? `@${room.githubLogin}` : room.name}</span>
        </a>;
      })}
    </div>
    <p className="city-help">Drag or use arrow keys to pan. Scroll or use the zoom buttons to get closer.</p>
  </main>;
}
