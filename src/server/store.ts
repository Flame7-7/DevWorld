import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { defaultAvatar, type Avatar, type Project, type Room } from '../shared/world.ts';

type Profile = { avatar: Avatar; home: Room; library?: Project[]; customName?: boolean; curated?: boolean };
type LegacyWorld = {
  version: 2;
  profiles: Record<string, Profile>;
  publicRooms: Record<string, Room>;
  wallOwners?: Record<string, string>;
  deletedRooms?: Record<string, true>;
};

const decode = <T>(row: { data?: unknown } | undefined): T | undefined =>
  typeof row?.data === 'string' ? JSON.parse(row.data) as T : undefined;

export async function openStore(path = ':memory:') {
  const legacyPath = extname(path) === '.json' ? path : join(dirname(path), 'world.json');
  const location = extname(path) === '.json' ? path.slice(0, -5) + '.sqlite' : path;
  if (location !== ':memory:') await mkdir(dirname(location), { recursive: true });
  const db = new DatabaseSync(location);
  function transaction<T>(change: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = change();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS profiles (guest_key TEXT PRIMARY KEY, room_id TEXT UNIQUE NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS public_rooms (id TEXT PRIMARY KEY, data TEXT NOT NULL, owner_key TEXT);
      CREATE TABLE IF NOT EXISTS deleted_rooms (id TEXT PRIMARY KEY);
    `);
    const readProfile = db.prepare('SELECT data FROM profiles WHERE guest_key = ?');
    const readHome = db.prepare('SELECT data FROM profiles WHERE room_id = ?');
    const readPublic = db.prepare('SELECT data, owner_key FROM public_rooms WHERE id = ?');
    const readHomes = db.prepare('SELECT data FROM profiles');
    const readPublicRooms = db.prepare('SELECT data FROM public_rooms');
    const readDeleted = db.prepare('SELECT 1 FROM deleted_rooms WHERE id = ?');
    const putProfile = db.prepare(`INSERT INTO profiles VALUES (?, ?, ?)
      ON CONFLICT(guest_key) DO UPDATE SET room_id = excluded.room_id, data = excluded.data`);
    const putPublic = db.prepare(`INSERT INTO public_rooms VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET data = excluded.data, owner_key = COALESCE(excluded.owner_key, public_rooms.owner_key)`);
    const markDeleted = db.prepare('INSERT OR IGNORE INTO deleted_rooms VALUES (?)');
    const removePublic = db.prepare('DELETE FROM public_rooms WHERE id = ?');
    const schemaVersion = () => Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (schemaVersion() > 1) throw new Error('This DevWorld database requires a newer server.');
    if (schemaVersion() === 0) {
      let legacy: LegacyWorld | Record<string, Profile> | undefined;
      if (location !== ':memory:') {
        try { legacy = JSON.parse(await readFile(legacyPath, 'utf8')); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      }
      transaction(() => {
        if (schemaVersion() !== 0) return;
        if (legacy) {
          const world = legacy.version === 2 ? legacy as LegacyWorld : undefined;
          for (const [key, profile] of Object.entries(world?.profiles ?? legacy)) {
            putProfile.run(key, profile.home.id, JSON.stringify(profile));
          }
          for (const [id, room] of Object.entries(world?.publicRooms ?? {})) {
            if (!world?.deletedRooms?.[id]) putPublic.run(id, JSON.stringify(room), world?.wallOwners?.[id] ?? null);
          }
          for (const id of Object.keys(world?.deletedRooms ?? {})) markDeleted.run(id);
        }
        db.exec('PRAGMA user_version = 1');
      });
    }

    const room = (id: string) => decode<Room>(readPublic.get(id)) ?? decode<Profile>(readHome.get(id))?.home;
    const isDeleted = (id: string) => !!readDeleted.get(id);
    const wallOwner = (id: string) => (readPublic.get(id)?.owner_key as string | null | undefined) ?? undefined;
    const get = (key: string): Profile => decode<Profile>(readProfile.get(key)) ?? {
      avatar: defaultAvatar,
      home: {
        id: `studio-${createHash('sha256').update(`studio:${key}`).digest('hex').slice(0, 20)}`,
        name: 'Guest’s Studio', description: 'A personal studio for projects and visitors.',
        theme: 'studio', projects: [], profile: null,
      },
    };

    return {
      get, room, isDeleted, wallOwner, close: () => db.close(),
      rooms: () => [
        ...readHomes.all().map(row => decode<Profile>(row)!.home),
        ...readPublicRooms.all().map(row => decode<Room>(row)!),
      ],
      async update(key: string, change: (profile: Profile) => Profile) {
        return transaction(() => {
          const profile = change(get(key));
          putProfile.run(key, profile.home.id, JSON.stringify(profile));
          return profile;
        });
      },
      async savePublic(room: Room) {
        return transaction(() => {
          if (isDeleted(room.id)) throw new Error('Room removed');
          putPublic.run(room.id, JSON.stringify(room), null);
          return room;
        });
      },
      async updatePublic(id: string, change: (room: Room) => Room, owner?: string) {
        return transaction(() => {
          const current = decode<Room>(readPublic.get(id));
          if (!current || isDeleted(id)) throw new Error('Room removed');
          const updated = change(current);
          putPublic.run(id, JSON.stringify(updated), owner ?? null);
          return updated;
        });
      },
      async deletePublic(id: string, owner: string) {
        transaction(() => {
          if (wallOwner(id) !== owner) throw new Error('Room owner mismatch');
          removePublic.run(id);
          markDeleted.run(id);
        });
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
