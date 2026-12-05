import { cleanText } from '../shared/world.ts';
import type { githubActivity } from './activity.ts';

type Reader = ReturnType<typeof githubActivity>['events'];
type Checkpoint = { etag?: string; known: Set<string>; latest: number };

export function watchPushes(read: Reader, deliver: (id: string, repo: string) => void, batchSize: number) {
  const checkpoints = new Map<string, Checkpoint>();
  let cursor = 0;
  let running = false;
  return async (rooms: { id: string; login: string; occupiedSince?: number }[]) => {
    if (running) return;
    running = true;
    try {
      const active = new Set(rooms.map(room => room.id));
      for (const id of checkpoints.keys()) if (!active.has(id)) checkpoints.delete(id);
      const offset = cursor % (rooms.length || 1);
      const batch = [...rooms.slice(offset), ...rooms.slice(0, offset)].slice(0, batchSize);
      cursor = offset + batch.length;
      await Promise.all(batch.map(async ({ id, login, occupiedSince }) => {
        try {
          const previous = checkpoints.get(id);
          const result = await read(login, previous?.etag);
          if (!result.events) return;
          const pushes = result.events.filter(event => event.type === 'PushEvent');
          const latest = Math.max(previous?.latest ?? 0, ...pushes.map(event => Date.parse(event.created_at)).filter(Number.isFinite));
          checkpoints.set(id, { etag: result.etag, latest, known: new Set(pushes.map(event => event.id)) });
          const fresh = pushes.find(event => previous
            ? !previous.known.has(event.id) && Date.parse(event.created_at) >= previous.latest
            : occupiedSince !== undefined && Date.parse(event.created_at) >= occupiedSince);
          if (fresh) deliver(id, cleanText(fresh.repo?.name, 52) || `${login}’s repository`);
        } catch { /* GitHub delays and rate limits should never interrupt play. */ }
      }));
    } finally { running = false; }
  };
}
