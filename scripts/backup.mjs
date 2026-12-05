import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const [destination, source = process.env.DEVWORLD_DATA || '.data/world.sqlite'] = process.argv.slice(2);
if (!destination) throw new Error('Usage: npm run backup -- <destination.sqlite> [source.sqlite]');
const input = resolve(source.replace(/\.json$/, '.sqlite'));
const output = resolve(destination);
const staging = `${output}.${randomUUID()}.tmp`;
await mkdir(dirname(output), { recursive: true });
const db = new DatabaseSync(input, { readOnly: true });
try {
  await backup(db, staging);
  await copyFile(staging, output, constants.COPYFILE_EXCL);
  console.log(`Backup saved to ${output}`);
} finally {
  db.close();
  await rm(staging, { force: true });
}
