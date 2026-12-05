import { useEffect, useState, type FormEvent } from 'react';
import { Flag, StickyNote, Trash2 } from 'lucide-react';
import type { GuestNote, Reply, Room, WallAccess } from '../shared/world.ts';
import { Modal } from './Modal.tsx';

export function Guestbook({ room, close, access, add, remove, report, restore, deleteRoom }: { room: Room; close: () => void;
  access: (action: 'status' | 'start' | 'verify') => Promise<Reply<WallAccess>>;
  add: (text: string) => Promise<Reply>; remove: (id: string) => Promise<Reply>; report: (id: string) => Promise<Reply>;
  restore: (id: string) => Promise<Reply>; deleteRoom: (id: string) => Promise<Reply> }) {
  const [text, setText] = useState('');
  const [owner, setOwner] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [handle, setHandle] = useState('');
  const [pending, setPending] = useState<GuestNote[]>([]);
  const [notice, setNotice] = useState('');
  const ownerHandle = room.profile?.login.toLowerCase() ?? '';
  useEffect(() => {
    let active = true;
    void access('status').then(reply => {
      if (!active || !reply.ok) return;
      setOwner(reply.value.owner);
      setPending(reply.value.pending ?? []);
    });
    return () => { active = false; };
  }, [room.id, room.notes, owner]);

  async function claim(action: 'start' | 'verify') {
    setBusy(true); setError('');
    const reply = await access(action);
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    setOwner(reply.value.owner);
    setPending(reply.value.pending ?? []);
    setCode(reply.value.code ?? '');
  }
  async function post(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    const reply = await add(text);
    setBusy(false);
    if (reply.ok) setText(''); else setError(reply.error);
  }
  async function moderate(action: 'remove' | 'report' | 'restore', id: string) {
    setBusy(true); setError(''); setNotice('');
    const handler = { remove, report, restore }[action];
    const reply = await handler(id);
    setBusy(false);
    if (!reply.ok) { setError(reply.error); return; }
    if (action === 'report') setNotice('Note hidden for owner review.');
    else setPending(notes => notes.filter(note => note.id !== id));
  }
  async function destroy(event: FormEvent) {
    event.preventDefault();
    if (busy || handle.trim().toLowerCase() !== ownerHandle) return;
    setBusy(true); setError('');
    const reply = await deleteRoom(room.id);
    setBusy(false);
    if (reply.ok) close(); else setError(reply.error);
  }

  return <Modal title="Guestbook wall" wide close={close}>
    <div className="dialog-form guestbook">
      {!!room.notes?.length && <ul className="wall-notes">{room.notes.map(note => <li key={note.id}>
        <p>{note.text}</p><div><small>{note.name}</small>
          {owner ? <button type="button" className="icon-button" aria-label={`Remove note by ${note.name}`} title="Remove note" disabled={busy}
            onClick={() => void moderate('remove', note.id)}><Trash2 size={15} /></button> :
            note.reportable !== false && <button type="button" className="icon-button" aria-label={`Report note by ${note.name}`} title="Report note" disabled={busy}
              onClick={() => void moderate('report', note.id)}><Flag size={15} /></button>}
        </div>
      </li>)}</ul>}
      {owner && !!pending.length && <section className="wall-review" aria-label="Reported notes">
        <h3>Reported notes</h3>
        <ul className="wall-notes">{pending.map(note => <li key={note.id}>
          <p>{note.text}</p><small>{note.name}</small>
          <div className="wall-review-actions">
            <button type="button" disabled={busy} onClick={() => void moderate('restore', note.id)}>Restore</button>
            <button type="button" disabled={busy} onClick={() => void moderate('remove', note.id)}>Delete note</button>
          </div>
        </li>)}</ul>
      </section>}
      <form className="wall-form" onSubmit={post}>
        <label className="field-label">Your sticky note <input aria-label="Your sticky note" value={text} onChange={event => setText(event.target.value)} maxLength={80} required placeholder="Leave a note on the wall…" /></label>
        <button className="primary" disabled={busy || !text.trim()}><StickyNote size={15} /> Post note</button>
      </form>
      {error && <p role="alert" className="field-error">{error}</p>}
      {notice && <p role="status" className="modal-copy">{notice}</p>}
      {!owner && !code && <button type="button" className="secondary owner-claim" disabled={busy} onClick={() => void claim('start')}>I own this GitHub profile</button>}
      {!owner && code && <div className="wall-claim">
        <p>Add this one-time code to your public GitHub bio, then verify it here. You can remove it from your bio afterward.</p>
        <label className="field-label">Verification code<input readOnly value={code} onFocus={event => event.target.select()} /></label>
        <button type="button" className="secondary" disabled={busy} onClick={() => void claim('verify')}>Verify bio</button>
      </div>}
      {owner && !confirm && <button type="button" className="secondary owner-delete" onClick={() => setConfirm(true)}>Delete my room</button>}
      {owner && confirm && <form className="wall-claim" onSubmit={destroy}>
        <p>This permanently removes the generated room and its guestbook. The public link will show an empty lot.</p>
        <label className="field-label">Type @{ownerHandle} without the @<input value={handle} onChange={event => setHandle(event.target.value)} autoComplete="off" /></label>
        <div className="share-exports">
          <button type="button" className="secondary" onClick={() => { setConfirm(false); setHandle(''); }}>Keep room</button>
          <button type="submit" className="secondary owner-delete" disabled={busy || handle.trim().toLowerCase() !== ownerHandle}>Permanently delete room</button>
        </div>
      </form>}
    </div>
  </Modal>;
}
