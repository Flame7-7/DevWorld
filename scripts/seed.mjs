import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';

const args = process.argv.slice(2);
const noWait = args.includes('--no-wait');
const [url, list = new URL('../data/seed-users.txt', import.meta.url)] = args.filter(arg => arg !== '--no-wait');
const origin = new URL(url ?? process.env.PUBLIC_ORIGIN ?? 'http://localhost:3001');
if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password) {
  throw new Error('Supply an HTTP or HTTPS DevWorld origin without credentials.');
}
const names = [...new Set((await readFile(list, 'utf8')).split(/\r?\n/).map(line => line.split('#')[0].trim().toLowerCase()).filter(Boolean))];
if (names.some(login => !/^(?!.*--)[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/.test(login))) throw new Error('The seed list contains an invalid GitHub login.');

const progressPath = resolve(process.env.DEVWORLD_SEED_STATE || '.data/seed-progress.json');
let progress = {};
try { progress = JSON.parse(await readFile(progressPath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const checkpoint = progress[origin.origin] ??= { completed: {}, retryAt: 0 };

async function save() {
  await mkdir(dirname(progressPath), { recursive: true });
  const temp = `${progressPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(progress, null, 2) + '\n', { mode: 0o600 });
    await rename(temp, progressPath);
  } finally { await rm(temp, { force: true }); }
}

function retryAt(response) {
  const value = response.headers.get('retry-after');
  const now = Date.now();
  if (value && /^\d+$/.test(value)) return now + Math.max(1, Number(value)) * 1000;
  return Math.max(now + 1000, value && Date.parse(value) || now + 60_000);
}

async function seed() {
  for (const login of names) {
    if (Object.hasOwn(checkpoint.completed, login)) continue;
    while (true) {
      const wait = checkpoint.retryAt - Date.now();
      if (wait > 0) {
        console.log(`Paused until ${new Date(checkpoint.retryAt).toISOString()}. Progress saved in ${progressPath}.`);
        if (noWait) return;
        await setTimeout(Math.min(wait, 2_147_483_647));
        continue;
      }
      const response = await fetch(new URL(`/api/u/${login}`, origin), { signal: AbortSignal.timeout(45_000), redirect: 'error' });
      if (response.status === 429) {
        checkpoint.retryAt = retryAt(response);
        await response.body?.cancel();
        await save();
        continue;
      }
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.id === `github-${login}`) {
        checkpoint.completed[login] = 'built';
        console.log(`@${login} → ${new URL(`/u/${login}`, origin).href}`);
      } else if (response.status === 404 || response.status === 410) {
        if (typeof result.error !== 'string') throw new Error(`@${login}: ${origin.origin} did not return a DevWorld room response.`);
        checkpoint.completed[login] = 'unavailable';
        console.log(`@${login} skipped (${response.status}).`);
      } else {
        throw new Error(`@${login}: ${result.error ?? `Unexpected response (HTTP ${response.status})`}`);
      }
      checkpoint.retryAt = 0;
      await save();
      break;
    }
  }
  const built = names.filter(login => checkpoint.completed[login] === 'built').length;
  console.log(`Seed complete. ${built} built, ${names.length - built} unavailable.`);
}

try { await seed(); }
catch (error) {
  console.error(`${error.message}\nRun the same command to resume from ${progressPath}.`);
  process.exitCode = 1;
}
