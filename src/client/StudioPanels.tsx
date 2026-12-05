import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, DoorOpen, FlaskConical, Github, House, Search, UsersRound, X } from 'lucide-react';
import { projectTiles, studioStyles, type Project, type Reply, type Room, type RoomSummary, type StudioDraft, type StudioStyle } from '../shared/world.ts';
import { ProjectIcon, StudioPreview } from './Game.tsx';
import { Modal } from './Modal.tsx';

const styleNames: Record<StudioStyle, string> = { loft: 'Lavender Loft', greenhouse: 'Greenhouse', night: 'Night Shift' };

export function StudioEditor({ home, library, connected, save, close, openImport }: {
  home: Room; library: Project[]; connected: boolean; save: (draft: StudioDraft) => Promise<Reply<Room>>; close: () => void; openImport: () => void;
}) {
  const [draft, setDraft] = useState<StudioDraft>({ name: home.name, description: home.description, style: home.style ?? 'loft', featured: home.projects.map(project => project.url) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const available = library.filter(project => !draft.featured.includes(project.url));
  const featured = draft.featured.map(url => library.find(project => project.url === url) ?? home.projects.find(project => project.url === url));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const reply = await save(draft);
    setBusy(false);
    if (reply.ok) close();
    else setError(reply.error);
  }

  function move(index: number, change: number) {
    const order = [...draft.featured];
    [order[index], order[index + change]] = [order[index + change], order[index]];
    setDraft({ ...draft, featured: order });
  }

  return <Modal title="Edit studio" close={close} wide>
    <form className="dialog-form studio-form" onSubmit={submit}>
      <label className="field-label">Room name<input required maxLength={40} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label className="field-label">Room description<input maxLength={140} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      <fieldset>
        <legend>Room theme</legend>
        <div className="studio-themes">{studioStyles.map(style => <label className="theme-choice" key={style}>
          <input type="radio" name="studio-theme" value={style} checked={draft.style === style} onChange={() => setDraft({ ...draft, style })} />
          <StudioPreview style={style} /><span>{styleNames[style]}{draft.style === style && <Check aria-hidden="true" size={13} />}</span>
        </label>)}</div>
      </fieldset>
      <fieldset>
        <legend>Display stands <span className="stand-count">{featured.length} / {projectTiles.length}</span></legend>
        {featured.length > 0 && <ol className="featured-list">{featured.map((project, index) => {
          const name = project?.name ?? 'Unavailable repository';
          return <li key={draft.featured[index]}>
            <ProjectIcon index={index} /><span title={name}>{name}</span>
            <button type="button" className="icon-button" aria-label={`Move ${name} up`} title="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
            <button type="button" className="icon-button" aria-label={`Move ${name} down`} title="Move down" disabled={index === featured.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
            <button type="button" className="icon-button" aria-label={`Remove ${name}`} title="Remove from room" onClick={() => setDraft({ ...draft, featured: draft.featured.filter((_, position) => position !== index) })}><X size={15} /></button>
          </li>;
        })}</ol>}
        {available.length > 0 && featured.length < projectTiles.length && <select className="project-picker" aria-label="Add a repository" value="" onChange={event => {
          if (event.target.value) setDraft({ ...draft, featured: [...draft.featured, event.target.value] });
        }}><option value="" disabled>Add a repository…</option>{available.map(project => <option key={project.url} value={project.url}>{project.name}</option>)}</select>}
        {!library.length && <div className="studio-library-empty"><p className="modal-copy">Import a GitHub profile to fill your display stands.</p><button type="button" className="secondary" onClick={openImport}><Github size={16} /> Import GitHub</button></div>}
      </fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || !connected}>{busy ? 'Saving…' : 'Save studio'}</button>
    </form>
  </Modal>;
}

export function RoomDirectory({ rooms, currentId, connected, visit, close }: {
  rooms: RoomSummary[]; currentId: string; connected: boolean; visit: (id: string) => Promise<boolean>; close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [occupied, setOccupied] = useState(false);
  const [visiting, setVisiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const term = query.trim().toLowerCase();
  const results = rooms.filter(room => (!occupied || room.occupants > 0) && `${room.name} ${room.description} ${room.githubLogin ?? ''}`.toLowerCase().includes(term))
    .sort((a, b) => b.occupants - a.occupants || a.name.localeCompare(b.name));

  async function enter(id: string) {
    setVisiting(true);
    setFailed(false);
    if (await visit(id)) close();
    else { setVisiting(false); setFailed(true); }
  }

  return <Modal title="Explore rooms" close={close} wide>
    <div className="dialog-form directory">
      <label className="directory-search"><Search aria-hidden="true" size={18} /><input type="search" aria-label="Search rooms" placeholder="Search by room name or GitHub username" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="directory-filter"><input type="checkbox" checked={occupied} onChange={event => setOccupied(event.target.checked)} /> Show occupied rooms only</label>
      <div className="directory-rooms">
        {results.map(room => {
          const Icon = room.theme === 'commons' ? DoorOpen : room.theme === 'lab' ? FlaskConical : House;
          const here = currentId === room.id;
          return <button key={room.id} type="button" className="directory-room" aria-current={here ? 'page' : undefined}
            disabled={!connected || visiting || here} onClick={() => void enter(room.id)}>
            <span className="directory-room-icon"><Icon size={19} /></span>
            <span className="directory-room-copy"><strong>{room.name}</strong><small>{room.githubLogin ? `@${room.githubLogin}` : room.description}</small></span>
            <span className="directory-occupants" aria-label={`${room.occupants} ${room.occupants === 1 ? 'person' : 'people'}`}><UsersRound size={15} />{room.occupants}</span>
            {here ? <span className="directory-here">Here</span> : <ArrowRight aria-hidden="true" size={17} />}
          </button>;
        })}
        {!results.length && <p className="directory-empty" role="status">No rooms match your search.</p>}
      </div>
      {failed && <p className="field-error" role="alert">Couldn’t enter that room. Try again.</p>}
    </div>
  </Modal>;
}
