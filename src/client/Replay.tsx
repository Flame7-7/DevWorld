import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, Video } from 'lucide-react';
import { replayDuration, replayPosition, replayStages } from '../shared/replay.ts';
import { githubRoomPath, roomAppearance, type Room } from '../shared/world.ts';
import { artHeight, artWidth, drawRoomBase, drawRoomObjects } from './art.ts';
import { recordRoom } from './exports.ts';
import { track } from './analytics.ts';
import { ThemeToggle } from './preferences.tsx';

const newCanvas = () => Object.assign(document.createElement('canvas'), { width: artWidth, height: artHeight });

export function ReplayRoom({ room }: { room: Room }) {
  const stages = useMemo(() => replayStages(room), [room]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const clock = useRef(0);
  const [playing, setPlaying] = useState(() => stages.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const first = stages[0].year;
  const last = stages.at(-1)!.year;
  const roomPath = githubRoomPath(room.id.slice('github-'.length));
  const position = replayPosition(elapsed, stages.length);
  const year = stages[Math.floor(position)].year;

  const paint = useMemo(() => {
    const layers = new Map<number, HTMLCanvasElement>();
    const stageImage = (index: number) => {
      const existing = layers.get(index);
      if (existing) return existing;
      const image = newCanvas();
      const ctx = image.getContext('2d')!;
      const { layout, projectIndices } = stages[index];
      const theme = roomAppearance(room);
      const backdrop = ctx.createRadialGradient(236, 145, 20, 236, 145, 255);
      backdrop.addColorStop(0, '#4a3857');
      backdrop.addColorStop(1, '#1a1426');
      ctx.fillStyle = backdrop;
      ctx.fillRect(0, 0, artWidth, artHeight);
      drawRoomBase(ctx, theme, layout, room.metrics);
      drawRoomObjects(ctx, theme, room.projects.length, 0, null, [], layout, projectIndices);
      layers.set(index, image);
      return image;
    };
    return (target: HTMLCanvasElement, time: number) => {
      const ctx = target.getContext('2d')!;
      const position = replayPosition(time, stages.length);
      const index = Math.floor(position);
      const blend = Math.max(0, (position - index - .65) / .35);
      ctx.drawImage(stageImage(index), 0, 0);
      if (blend > 0 && index + 1 < stages.length) {
        ctx.globalAlpha = blend;
        ctx.drawImage(stageImage(index + 1), 0, 0);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#241a30'; ctx.fillRect(14, 14, 70, 26);
      ctx.fillStyle = '#ffbf61'; ctx.font = 'bold 15px monospace';
      ctx.fillText(String(stages[index].year), 29, 32);
    };
  }, [room, stages]);

  useEffect(() => {
    if (canvas.current) paint(canvas.current, elapsed);
  }, [elapsed, paint]);

  useEffect(() => {
    if (!playing) return;
    const started = performance.now() - clock.current;
    let frame: number;
    function tick(now: number) {
      clock.current = Math.min(replayDuration, now - started);
      setElapsed(clock.current);
      if (clock.current >= replayDuration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function seek(year: number) {
    setPlaying(false);
    clock.current = year === last ? replayDuration : (year - first + .001) * replayDuration / stages.length;
    setElapsed(clock.current);
  }
  function toggle() {
    if (!playing && clock.current >= replayDuration) {
      clock.current = 0;
      setElapsed(0);
    }
    setPlaying(!playing);
  }
  async function exportReplay() {
    if (countdown) return;
    setError('');
    track('export_clicked', 'replay');
    const source = newCanvas();
    const url = new URL(`${roomPath}?replay=1`, location.origin).href;
    try { await recordRoom(source, url, `${room.id}-replay`, setCountdown, time => paint(source, time)); }
    catch (error) { setError(error instanceof Error ? error.message : 'The replay could not be saved.'); }
  }

  return <main className="replay-shell">
    <header className="replay-header">
      <a className="entrance-brand" href="/">DEV<span>WORLD</span></a>
      <div className="entrance-links"><a className="commons-entry" href={roomPath}><ArrowLeft size={17} /> Back to room</a><ThemeToggle /></div>
    </header>
    <section className="replay-room" aria-labelledby="replay-title">
      <div className="replay-heading"><h1 id="replay-title">Room through the years</h1><p>@{room.profile?.login ?? room.id.slice('github-'.length)}</p></div>
      <canvas ref={canvas} className="replay-canvas" width={artWidth} height={artHeight} aria-label={`Room in ${year}`} role="img" />
      <div className="replay-controls">
        <button type="button" className="secondary" onClick={toggle} disabled={first === last}
          aria-label={playing ? 'Pause replay' : 'Play replay'}>{playing ? <Pause size={17} /> : <Play size={17} />}{playing ? 'Pause' : 'Play'}</button>
        <label className="replay-range"><span>{first}</span>
          <input type="range" min={first} max={last} value={year} aria-label="Replay year" aria-valuetext={String(year)} onChange={event => seek(Number(event.target.value))} disabled={first === last} />
          <span>{last}</span>
        </label>
        <button type="button" className="secondary" onClick={() => void exportReplay()} disabled={countdown > 0}><Video size={17} /> Export 10s WebM</button>
      </div>
      {countdown > 0 && <p className="replay-status" role="status">Recording replay · {countdown}s</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <p className="replay-caption">{first === last ? 'This room has one dated chapter.' : 'Repos enter by creation year. Stars and activity milestones appear as DevWorld observes them.'}</p>
    </section>
  </main>;
}
