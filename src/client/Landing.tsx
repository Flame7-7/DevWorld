import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Compass, DoorOpen, Github } from 'lucide-react';
import { defaultAvatar, githubLogin, githubRoomPath, type Avatar, type Direction, type Room } from '../shared/world.ts';
import { artHeight, artWidth, drawAvatar, drawRoomBase, drawRoomObjects, project } from './art.ts';
import { track } from './analytics.ts';
import { LandingBackdrop } from './LandingBackdrop.tsx';
import { ThemeToggle } from './preferences.tsx';

const route = [[3, 4], [7, 4], [7, 6], [3, 6]];
const costumes: Avatar['outfit'][] = ['mint', 'peach', 'lilac'];

function Lot({ empty = false, building = false }: { empty?: boolean; building?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const base = document.createElement('canvas');
    base.width = artWidth;
    base.height = artHeight;
    drawRoomBase(base.getContext('2d')!, empty ? 'lab' : 'night');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let previous = 0;
    function render(time: number) {
      if (!still && (!empty || building)) frame = requestAnimationFrame(render);
      if (time && time - previous < 38) return;
      previous = time;
      ctx!.clearRect(0, 0, artWidth, artHeight);
      ctx!.drawImage(base, 0, 0);
      if (empty && !building) return;
      if (building) {
        const beam = Math.floor(time / 370) % 5;
        const [x, y] = project(6, 5.8);
        ctx!.fillStyle = '#664255'; ctx!.fillRect(x - 46, y - 24, 92, 12);
        ctx!.fillStyle = '#ffc06c';
        for (let step = 0; step < 5; step++) ctx!.fillRect(x - 42 + step * 18, y - 21, 12, step === beam ? 7 : 3);
        drawAvatar(ctx!, x, y + 2, { ...defaultAvatar, name: 'Builder', outfit: 'gold', hair: 'cap' }, 'nw', still ? 0 : Math.round(Math.sin(time / 95)));
        return;
      }
      const walkers = costumes.map((outfit, index) => {
        const phase = time / 2700 + index * 1.35;
        const current = Math.floor(phase) % route.length;
        const [ax, ay] = route[current];
        const [bx, by] = route[(current + 1) % route.length];
        const progress = phase % 1;
        const x = ax + (bx - ax) * progress;
        const y = ay + (by - ay) * progress;
        const direction: Direction = bx > ax ? 'se' : bx < ax ? 'nw' : by > ay ? 'sw' : 'ne';
        return { depth: x + y + 1, draw() {
          const [px, py] = project(x + .5, y + .5);
          ctx!.save();
          ctx!.globalAlpha = .78;
          drawAvatar(ctx!, px, py, { ...defaultAvatar, outfit, hair: index === 1 ? 'cap' : 'crop' }, direction, time ? Math.round(Math.sin(time / 60) * 2) : 0);
          ctx!.restore();
          ctx!.fillStyle = '#241933'; ctx!.fillRect(px - 14, py - 42, 28, 9);
          ctx!.fillStyle = '#ead7ff'; ctx!.textAlign = 'center'; ctx!.font = '6px monospace'; ctx!.fillText('GHOST', px, py - 36);
        } };
      });
      drawRoomObjects(ctx!, 'night', 5, time, null, walkers);
    }
    render(0);
    return () => cancelAnimationFrame(frame);
  }, [empty, building]);
  return <div className="lot-art"><canvas ref={canvas} width={artWidth} height={artHeight} aria-hidden="true" /></div>;
}

function Entrance({ username = '', error = '', loading = false, children }: { username?: string; error?: string; loading?: boolean; children?: ReactNode }) {
  const [query, setQuery] = useState(username);
  const [invalid, setInvalid] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault();
    const login = githubLogin(query);
    if (login) location.assign(githubRoomPath(login));
    else setInvalid(true);
  }
  return <div className="entrance">
    {!error && !loading && <LandingBackdrop />}
    <header className="entrance-header"><a className="entrance-brand" href="/">DEV<span>WORLD</span></a><div className="entrance-links"><a className="commons-entry" href="/city"><Compass size={17} /> City map</a><a className="commons-entry" href="/room/commons"><DoorOpen size={17} /> The Commons</a><ThemeToggle /></div></header>
    <main className="entrance-body">
      <div className="entrance-copy">
        <h1>{error ? 'Empty lot' : loading ? 'Building your room…' : <>Your GitHub.<br /><em>Your room.</em></>}</h1>
        <p role={loading ? 'status' : undefined}>{error || (loading ? `Picking out furniture for @${username}.` : 'Walk into a pixel room built from your GitHub profile.')}</p>
        {!loading && <form className="entrance-form" onSubmit={submit}>
          <div className="entrance-input"><Github aria-hidden="true" size={20} /><input aria-label="Enter a GitHub username" maxLength={40} placeholder="Enter a GitHub username" autoCapitalize="none" autoComplete="off" spellCheck={false} value={query} onChange={event => { setQuery(event.target.value); setInvalid(false); }} required /><button aria-label="Enter room"><ArrowRight size={20} /></button></div>
          {invalid && <p className="field-error" role="alert">Enter a valid GitHub username.</p>}
        </form>}
        {!error && !loading && <a className="room-example" href="/u/octocat">Try @octocat <ArrowRight size={14} /></a>}
      </div>
      <Lot empty={!!error || loading} building={loading} />
    </main>
    {children}
  </div>;
}

type Visit = { login: string; name: string; language: string | null };
type Discovery = { featured: Visit | null; recent: Visit[] };

export function Landing() {
  const [discovery, setDiscovery] = useState<Discovery>();
  useEffect(() => {
    const abort = new AbortController();
    void fetch('/api/discover', { signal: abort.signal }).then(response => response.ok ? response.json() : null)
      .then(data => { if (data) setDiscovery(data); }).catch(() => {});
    return () => abort.abort();
  }, []);
  const roomLink = (room: Visit) => <a key={room.login} className="discovery-door" href={githubRoomPath(room.login)}>
    <DoorOpen size={17} /><span><strong>@{room.login}</strong>{room.language && <small>{room.language}</small>}</span><ArrowRight size={16} />
  </a>;
  return <Entrance>{discovery?.featured && <div className="discovery-feed">
    <section><h2>Room of the day</h2>{roomLink(discovery.featured)}</section>
    <section><h2>Recently built</h2><div className="discovery-doors">{discovery.recent.map(roomLink)}</div></section>
  </div>}</Entrance>;
}

export function PublicRoom({ username, children }: { username: string; children: (room: Room) => ReactNode }) {
  const [room, setRoom] = useState<Room>();
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const replay = new URLSearchParams(location.search).get('replay') === '1';
        const response = await fetch(`/api/u/${encodeURIComponent(username)}${replay ? '?replay=1' : ''}`, { signal: abort.signal });
        const data = await response.json();
        if (!response.ok) { setError(data.error || 'This room could not be built. Try again.'); return; }
        history.replaceState(null, '', githubRoomPath(data.id.slice('github-'.length)) + location.search + location.hash);
        if (response.headers.get('X-DevWorld-Room-Created') === '1') track('room_created', 'github');
        setRoom(data);
      } catch {
        if (!abort.signal.aborted) setError('The workshop is offline. Try again in a moment.');
      }
    })();
    return () => abort.abort();
  }, [username]);
  return room ? children(room) : <Entrance username={username} error={error} loading={!error} />;
}
