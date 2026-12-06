import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, ChevronRight, Compass, DoorOpen, Download, FlaskConical, Github, House, Link2, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, Search, Send, SlidersHorizontal, Star, StickyNote, Trophy, UsersRound, Video, Volume2, VolumeX, X } from 'lucide-react';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/press-start-2p/latin-400.css';
import { characters, hairstyles, outfitColors, outfits, projectTiles, skinColors, skins, type Avatar, type Emote, type Project, type Room, type RoomSummary, type Snapshot } from '../shared/world.ts';
import { AvatarImage, Game, ProjectIcon, type Burst } from './Game.tsx';
import { projectColors } from './art.ts';
import { Modal } from './Modal.tsx';
import { Landing, PublicRoom } from './Landing.tsx';
import { City } from './City.tsx';
import { Guestbook } from './Guestbook.tsx';
import { ReplayRoom } from './Replay.tsx';
import { exportPNG, recordRoom } from './exports.ts';
import { useRoomSound } from './sound.ts';
import { track } from './analytics.ts';
import { RoomDirectory, StudioEditor } from './StudioPanels.tsx';
import { roomPath, useWorld } from './useWorld.ts';
import { readPreference, restoreTheme, savePreference, ThemeToggle } from './preferences.tsx';
import './style.css';

const pretty = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const number = new Intl.NumberFormat();
type Panel = 'avatar' | 'import' | 'share' | 'project' | 'studio' | 'directory' | 'guestbook' | 'trophy';

function AvatarEditor({ avatar, save, connected, close }: { avatar: Avatar; save: ReturnType<typeof useWorld>['save']; connected: boolean; close: () => void }) {
  const [draft, setDraft] = useState(avatar);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    const reply = await save(draft);
    setBusy(false);
    if (reply.ok) close();
    else setError(reply.error);
  }
  return <Modal title="Edit avatar" close={close}>
    <form className="dialog-form" onSubmit={submit}>
      <div className="avatar-preview"><AvatarImage avatar={draft} large /><span>{draft.name || 'Guest'}</span></div>
      <label className="field-label">Display name<input maxLength={24} required value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <fieldset><legend>Character</legend><div className="avatar-options">{characters.map(character => <label key={character} className={(draft.character ?? 'classic') === character ? 'chosen' : ''}>
        <input type="radio" name="character" checked={(draft.character ?? 'classic') === character}
          onChange={() => setDraft({ ...draft, character, hair: character === 'girl' && draft.hair === 'crop' ? 'ponytail' : draft.hair })} />
        {pretty(character)}
      </label>)}</div></fieldset>
      <fieldset><legend>Outfit</legend><div className="swatches">{outfits.map(outfit => <label key={outfit} title={pretty(outfit)} className="swatch" style={{ backgroundColor: outfitColors[outfit] }}>
        <input type="radio" name="outfit" aria-label={pretty(outfit)} checked={draft.outfit === outfit} onChange={() => setDraft({ ...draft, outfit })} />{draft.outfit === outfit && <Check size={16} />}
      </label>)}</div></fieldset>
      <fieldset><legend>Skin tone</legend><div className="swatches">{skins.map(skin => <label key={skin} title={pretty(skin)} className="swatch" style={{ backgroundColor: skinColors[skin] }}>
        <input type="radio" name="skin" aria-label={pretty(skin)} checked={draft.skin === skin} onChange={() => setDraft({ ...draft, skin })} />{draft.skin === skin && <Check size={16} />}
      </label>)}</div></fieldset>
      <fieldset><legend>Hair</legend><div className="avatar-options">{hairstyles.map(hair => <label key={hair} className={draft.hair === hair ? 'chosen' : ''}>
        <input type="radio" name="hair" checked={draft.hair === hair} onChange={() => setDraft({ ...draft, hair })} />{pretty(hair)}
      </label>)}</div></fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="primary" disabled={!connected || busy}>{busy ? 'Saving…' : 'Save avatar'}</button>
    </form>
  </Modal>;
}

function ImportDialog({ current, importGitHub, visit, connected, close }: {
  current: string; importGitHub: ReturnType<typeof useWorld>['importGitHub']; visit: (id: string) => Promise<boolean>; connected: boolean; close: () => void;
}) {
  const [login, setLogin] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    const reply = await importGitHub(login);
    if (reply.ok) {
      await visit(reply.value.id);
      close();
    } else setError(reply.error);
    setBusy(false);
  }
  return <Modal title="Import from GitHub" close={close}>
    <form className="dialog-form" onSubmit={submit}>
      <p className="modal-copy">Add a public GitHub profile and its repositories to your studio. You can choose which six projects visitors see in the room.</p>
      <label className="field-label">GitHub username<input placeholder="octocat" value={login} maxLength={40} required autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={event => setLogin(event.target.value)} /></label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="primary" disabled={!connected || busy}><Github size={17} />{busy ? 'Importing…' : 'Import public profile'}</button>
    </form>
  </Modal>;
}

function ProjectDialog({ item, index, live, close }: { item: Project; index: number; live: boolean; close: () => void }) {
  return <Modal title={item.name} close={close}>
    <div className="project-detail">
      <div className="project-gem large-gem" style={{ '--project-color': projectColors[index] } as React.CSSProperties}><ProjectIcon index={index} /></div>
      {item.stars >= 1000 && <div className="project-confetti" aria-hidden="true">{Array.from({ length: 17 }, (_, index) => <i key={index} style={{ '--dx': `${Math.cos(index * 2.4) * (38 + index * 4)}px`, '--dy': `${Math.sin(index * 2.4) * (20 + index * 2)}px`, '--particle': projectColors[index % 6] } as React.CSSProperties} />)}</div>}
      <div className="project-metadata">{item.language && <span><i style={{ background: projectColors[index] }} />{item.language}</span>}{live && <span><Star size={15} /> {number.format(item.stars)} stars</span>}</div>
      <p className="modal-copy">{item.description || 'This repository has no description.'}</p>
      <a className="primary" href={item.url} target="_blank" rel="noreferrer"><Github size={17} /> View repository <ArrowUpRight size={15} /></a>
    </div>
  </Modal>;
}

function ShareDialog({ id, close, onPNG, onRecord, recording }: { id: string; close: () => void;
  onPNG: (url: string) => Promise<void>; onRecord: (url: string) => void; recording: boolean }) {
  const url = new URL(roomPath(id), location.origin).href;
  const input = useRef<HTMLInputElement>(null);
  const embedInput = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState('');
  const embed = id.startsWith('github-') ? `[![Visit my DevWorld room](${location.origin}/badge/${id.slice(7)}.svg)](${url})` : '';
  const roast = id.startsWith('github-') ? `${location.origin}/og/${id.slice(7)}/roast.png` : '';
  async function copy(value: string, target: HTMLInputElement | HTMLTextAreaElement | null, label: string) {
    try { await navigator.clipboard.writeText(value); setResult(`${label} copied.`); }
    catch { target?.focus(); target?.select(); setResult(`${label} selected. Use your device’s copy shortcut.`); }
  }
  async function shareRoast() {
    track('share_clicked', 'roast');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'DevWorld roast card', url: roast });
        return;
      }
      await navigator.clipboard.writeText(roast);
      setResult('Roast card link copied.');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setResult('Open the roast card to copy its link.');
    }
  }
  return <Modal title="Share room" close={close}>
    <div className="dialog-form">
      <p className="modal-copy">Anyone who can reach this server can visit with this link.</p>
      <label className="field-label">Room link<input ref={input} readOnly value={url} onFocus={event => event.target.select()} /></label>
      <button className="primary" onClick={() => void copy(url, input.current, 'Link')}><Link2 size={18} /> Copy link</button>
      <div className="share-exports">
        <button className="secondary" onClick={() => void onPNG(url).catch(error => setResult(error.message))}><Download size={16} /> Download room as PNG</button>
        <button className="secondary" disabled={recording} onClick={() => onRecord(url)}><Video size={16} /> Record 10s WebM</button>
      </div>
      {roast && <div className="share-roast"><a href={roast} target="_blank" rel="noreferrer">View roast card <ArrowUpRight size={14} /></a><button className="secondary" onClick={() => void shareRoast()}>Share roast card</button></div>}
      {embed && <div className="readme-embed"><label className="field-label">README badge<textarea readOnly ref={embedInput} value={embed} rows={2} /></label><button className="secondary" onClick={() => void copy(embed, embedInput.current, 'Markdown')}>Copy README badge</button></div>}
      {result && <p role="status" className="modal-copy">{result}</p>}
    </div>
  </Modal>;
}

function Social({ snapshot, selfId, connected, send }: { snapshot: Snapshot; selfId: string; connected: boolean; send: ReturnType<typeof useWorld>['chat'] }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const messages = useRef<HTMLDivElement>(null);
  const { players, room } = snapshot;
  const sorted = [...players].sort((a, b) => Number(b.id === selfId) - Number(a.id === selfId));
  useEffect(() => { if (messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [snapshot.messages]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    const sent = text;
    setBusy(true); setError('');
    const reply = await send(sent);
    setBusy(false);
    if (reply.ok) setText(current => current === sent ? '' : current);
    else setError(reply.error);
  }
  return <aside className="social" aria-label="Room activity">
    <section className="people-section">
      <div className="social-heading"><span className="social-symbol"><UsersRound size={17} /></span><h2>In this room</h2><span className="people-count" aria-label={`${players.length} ${players.length === 1 ? 'person' : 'people'}`}>{players.length}</span></div>
      <div className="people-list">
        {sorted.map(player => <div className="person" key={player.id}><div className="person-art"><AvatarImage avatar={player.avatar} /></div><span>{player.avatar.name}</span>{player.id === selfId && <small>You</small>}<i aria-hidden="true" className="presence-dot" /></div>)}
        {sorted.length === 0 && <p className="presence-empty">{connected ? 'No one is here yet.' : 'Waiting for connection…'}</p>}
      </div>
    </section>
    <section className="chat-section">
      <div className="social-heading chat-heading"><span className="social-symbol"><MessageSquare size={17} /></span><h2>Room chat</h2></div>
      <div className="chat-log" ref={messages} role="log" aria-label="Chat messages" aria-live="polite">
        {snapshot.messages.length === 0 ? <div className="chat-empty"><span className="chat-pixel" aria-hidden="true"><i /><i /><i /></span><strong>It’s quiet in here</strong><p>Say hello to {room.theme === 'studio' ? 'the studio' : 'the room'}.</p></div> : snapshot.messages.map(message =>
          <article className="chat-message" key={message.id}><div className="chat-byline"><i style={{ backgroundColor: outfitColors[message.outfit] }} /><strong>{message.playerId === selfId ? 'You' : message.name}</strong><time dateTime={new Date(message.at).toISOString()}>{new Date(message.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div><p>{message.text}</p></article>)}
      </div>
      <form className="chat-form" onSubmit={submit}>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="chat-input"><input aria-label="Chat message" placeholder="Chat or type /dance…" maxLength={240} value={text} onChange={event => setText(event.target.value)} /><button aria-label="Send message" disabled={!connected || busy || !text.trim()}><Send size={17} /></button></div>
      </form>
    </section>
  </aside>;
}

function App({ initialRoom }: { initialRoom?: Room }) {
  const world = useWorld(initialRoom);
  const { snapshot, home, status, rooms, id, avatar, notice, setNotice } = world;
  const { room } = snapshot;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(() => readPreference('devworld.sidebar') === 'hidden');
  const [visiting, setVisiting] = useState(false);
  const [recording, setRecording] = useState(0);
  const [burst, setBurst] = useState<(Burst & { roomId: string }) | null>(null);
  const sound = useRoomSound();
  const previousPosition = useRef({ roomId: '', x: -1, y: -1 });
  const me = snapshot.players.find(player => player.id === id);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLElement>(null);
  const openRooms = useRef<HTMLButtonElement>(null);
  const closeRooms = useRef<HTMLButtonElement>(null);
  const connected = status === 'connected';
  const live = room.profile !== null;
  const isHome = room.id === home?.id;
  const otherRooms = rooms.filter(item => item.id !== home?.id && item.theme === 'studio');
  const projectIndex = room.projects.findIndex(item => item.url === project);
  const close = () => setPanel(null);
  const sidebarLabel = sidebarHidden ? 'Show sidebar' : 'Hide sidebar';

  function toggleSidebar() {
    setSidebarHidden(!sidebarHidden);
    savePreference('devworld.sidebar', sidebarHidden ? 'open' : 'hidden');
  }

  useEffect(() => {
    if (!me) return;
    const previous = previousPosition.current;
    if (previous.roomId === room.id && (previous.x !== me.x || previous.y !== me.y)) sound.step();
    previousPosition.current = { roomId: room.id, x: me.x, y: me.y };
  }, [room.id, me?.x, me?.y]);

  useEffect(() => {
    if (panel === 'project' && projectIndex < 0) setPanel(null);
  }, [panel, projectIndex]);

  useEffect(() => {
    if (panel === 'guestbook' && !room.builtAt) setPanel(null);
  }, [panel, room.builtAt]);

  useEffect(() => {
    if (!menu) return;
    closeRooms.current?.focus();
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setMenu(false); openRooms.current?.focus(); }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [menu]);

  async function visit(target: string) {
    if (visiting || !connected) return false;
    setMenu(false);
    setVisiting(true);
    const reply = await world.join(target);
    setVisiting(false);
    if (!reply.ok) setNotice(reply.error);
    else stage.current?.focus({ preventScroll: true });
    return reply.ok;
  }
  function openProject(index: number) {
    const item = room.projects[index];
    if (!item) return;
    if (item.stars >= 1000) setBurst({ tile: projectTiles[index], startedAt: performance.now(), roomId: room.id });
    setProject(item.url); setPanel('project');
  }
  async function snapshotPNG(url: string) {
    if (!canvas.current) throw new Error('The room is still loading.');
    track('export_clicked', 'png');
    await exportPNG(canvas.current, url, room.id);
  }
  async function capture(url: string) {
    if (!canvas.current || recording) return;
    track('export_clicked', 'webm');
    close();
    requestAnimationFrame(() => stage.current?.focus({ preventScroll: true }));
    try { await recordRoom(canvas.current, url, room.id, setRecording); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'The recording failed.'); }
  }
  async function react(emote: Emote) {
    const reply = await world.react(emote);
    if (!reply.ok) setNotice(reply.error);
  }
  function roomButton(item: RoomSummary) {
    const Icon = item.theme === 'commons' ? DoorOpen : item.theme === 'lab' ? FlaskConical : House;
    return <button className={`nav-room ${room.id === item.id ? 'active' : ''}`} key={item.id} aria-current={room.id === item.id ? 'page' : undefined}
      onClick={() => void visit(item.id)} disabled={!connected || visiting}><Icon size={17} /><span>{item.name}</span>{item.occupants > 0 && <small>{item.occupants}</small>}</button>;
  }

  return <div className={`app-shell${sidebarHidden ? ' sidebar-hidden' : ''}`}>
    <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`} aria-label="World navigation" id="world-navigation">
      <div className="brand">
        <a href="/" className="brand-home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span><span>DEV<span>WORLD</span></span></a>
        <button type="button" className="desktop-menu icon-button" aria-label={sidebarLabel} title={sidebarLabel}
          aria-expanded={!sidebarHidden} aria-controls="world-navigation-links" onClick={toggleSidebar}>{sidebarHidden ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
        <button className="mobile-close icon-button" ref={closeRooms} aria-label="Close rooms" onClick={() => { setMenu(false); openRooms.current?.focus(); }}><X size={19} /></button>
      </div>
      <nav className="nav-scroll" id="world-navigation-links">
        <div className="nav-section"><h2>Neighborhood</h2>{rooms.filter(item => item.theme !== 'studio').map(roomButton)}
          <a className="nav-room city-nav" href="/city"><Compass size={17} /><span>City map</span></a>
          <button className="nav-room explore-nav" onClick={() => { setPanel('directory'); setMenu(false); }}><Search size={17} /><span>Explore rooms</span></button>
        </div>
        <div className="nav-section"><h2>Your space</h2>
          <button className={`nav-room ${isHome ? 'active' : ''}`} aria-current={isHome ? 'page' : undefined} onClick={() => home && void visit(home.id)} disabled={!connected || visiting || !home}><House size={17} /><span>My Studio</span></button>
          <button className="nav-room import-nav" onClick={() => { setPanel('import'); setMenu(false); }}><Github size={17} /><span>{home?.profile ? 'Refresh GitHub' : 'Import GitHub'}</span><ArrowUpRight size={14} /></button>
        </div>
        {!!otherRooms.length && <div className="nav-section"><h2>Developer studios</h2>{otherRooms.map(roomButton)}</div>}
      </nav>
      <div className="sidebar-foot"><button className="edit-avatar" onClick={() => { setPanel('avatar'); setMenu(false); }}><span className="profile-art"><AvatarImage avatar={avatar} /></span><span className="avatar-copy"><strong>{avatar.name}</strong><small>Edit avatar</small></span><ChevronRight size={17} /></button></div>
    </aside>
    {menu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <header className="topbar">
      <div className="crumbs">
        <button className="mobile-menu icon-button" ref={openRooms} onClick={() => setMenu(true)} aria-label="Open rooms" aria-expanded={menu} aria-controls="world-navigation"><Menu size={22} /></button>
        <Compass size={17} /><span>Neighborhood</span><ChevronRight size={13} /><strong>{room.name}</strong>
      </div>
      <div className="topbar-actions">
        <ThemeToggle />
        <button className="icon-button sound-toggle" type="button" aria-label="Room sound" title={sound.enabled ? 'Mute room sound' : 'Enable room sound'} aria-pressed={sound.enabled} onClick={() => void sound.toggle().catch(error => setNotice(error.message))}>
          {sound.enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        <span className={`connection connection-${status}`} role="status"><i />{status === 'connected' ? 'Online' : pretty(status)}</span>
      </div>
    </header>
    <main className="main" ref={stage} tabIndex={-1}>
      <div className="room-heading">
        <div className="room-title"><h1>{room.name}</h1>{room.description && <p>{room.description}</p>}</div>
        <div className="room-actions">
          {isHome && <button className="share-button studio-button" onClick={() => setPanel('studio')}><SlidersHorizontal size={17} /> <span>Edit studio</span></button>}
          {room.builtAt && <button className="share-button" onClick={() => setPanel('guestbook')}><StickyNote size={17} /> <span>Guestbook</span></button>}
          {room.builtAt && <a className="share-button" href={`${roomPath(room.id)}?replay=1`}><Video size={17} /> <span>Room replay</span></a>}
          <button className="share-button" onClick={() => { track('share_clicked', 'room'); setPanel('share'); }}><Link2 size={17} /> <span>Share room</span></button>
        </div>
      </div>
      {notice && <div className="notice" role="status">{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={16} /></button></div>}
      {recording > 0 && <div className="notice recording-notice" role="status"><Video size={15} /> Recording room · {recording}s</div>}
      <Game room={room} players={snapshot.players} selfId={id} bubbles={world.bubbles} reactionNotice={world.reactionNotice}
        enabled={connected && !panel && !menu} onMove={world.move} onOpen={openProject} onEmote={emote => void react(emote)} canvas={canvas}
        burst={burst?.roomId === room.id ? burst : null} delivery={world.delivery} onTrophy={() => setPanel('trophy')} onUnlock={world.unlockDoor} />
      <section className="projects-section" aria-labelledby="project-title">
        <div className="project-heading"><div><ArrowDownRight size={19} /><h2 id="project-title">Room projects</h2><span className="project-count">{room.projects.length}</span></div>{room.profile && <a className="github-profile" target="_blank" rel="noreferrer" href={room.profile.url}><Github size={15} /> @{room.profile.login} <ArrowUpRight size={14} /></a>}</div>
        {room.profile && <p className="room-bio"><strong>{room.profile.name}</strong>{room.profile.bio && <> · {room.profile.bio}</>}</p>}
        {room.projects.length ? <div className="project-list">{room.projects.map((item, index) => <button key={item.url} onClick={() => openProject(index)} className="project-card">
          <span className="project-gem" style={{ '--project-color': projectColors[index] } as React.CSSProperties}><ProjectIcon index={index} /></span>
          <span className="project-card-copy"><strong>{item.name}</strong><small>{item.language || 'GitHub repository'}</small></span><ArrowUpRight size={17} />
        </button>)}</div> : <div className="empty-projects"><p>This studio has no projects on display yet.</p>{isHome && (world.library.length
          ? <button className="secondary" onClick={() => setPanel('studio')}><SlidersHorizontal size={16} /> Choose projects <ArrowRight size={15} /></button>
          : <button className="secondary" onClick={() => setPanel('import')}><Github size={16} /> Import GitHub <ArrowRight size={15} /></button>)}</div>}
      </section>
    </main>
    <Social key={room.id} snapshot={snapshot} selfId={id} connected={connected} send={world.chat} />
    {panel === 'avatar' && <AvatarEditor avatar={avatar} save={world.save} connected={connected} close={close} />}
    {panel === 'import' && <ImportDialog current={home?.profile?.login ?? ''} importGitHub={world.importGitHub} visit={visit} connected={connected} close={close} />}
    {panel === 'share' && <ShareDialog id={room.id} close={close} onPNG={snapshotPNG} onRecord={url => void capture(url)} recording={recording > 0} />}
    {panel === 'guestbook' && room.builtAt && <Guestbook key={room.id} room={room} close={close} access={world.wallAccess}
      add={text => world.wallNote('wall:add', text)} remove={id => world.wallNote('wall:remove', id)}
      report={id => world.wallNote('wall:report', id)} restore={id => world.wallNote('wall:restore', id)} deleteRoom={world.deleteRoom} />}
    {panel === 'trophy' && room.metrics && <Modal title="Trophy shelf" close={close}>
      <div className="project-detail"><div className="trophy-detail"><Trophy size={25} /> <strong>{number.format(room.metrics.stars)} GitHub stars</strong></div>
        <p className="modal-copy">The shelf grows as public repositories in this room’s GitHub sample earn stars.</p></div>
    </Modal>}
    {panel === 'project' && projectIndex >= 0 && <ProjectDialog item={room.projects[projectIndex]} index={projectIndex} live={live} close={close} />}
    {panel === 'studio' && home && <StudioEditor home={home} library={world.library} connected={connected} save={world.saveStudio} close={close} openImport={() => setPanel('import')} />}
    {panel === 'directory' && <RoomDirectory rooms={rooms} currentId={room.id} connected={connected} visit={visit} close={close} />}
  </div>;
}

const userPath = /^\/u\/([^/]+)\/?$/i.exec(location.pathname);
restoreTheme();
const replay = new URLSearchParams(location.search).get('replay') === '1';
let username = userPath?.[1] ?? '';
try { username = decodeURIComponent(username); } catch { /* Malformed handles reach the empty lot. */ }
createRoot(document.getElementById('root')!).render(userPath
  ? <PublicRoom username={username}>{room => replay ? <ReplayRoom room={room} /> : <App initialRoom={room} />}</PublicRoom>
  : location.pathname === '/' ? <Landing /> : /^\/city\/?$/.test(location.pathname) ? <City /> : <App />);
