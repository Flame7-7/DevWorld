import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const pushCommit = (root, branch) => git('-C', root, 'push', 'origin', `HEAD:refs/heads/${branch}`);

export async function updateProfileRoom(env = process.env, publish = pushCommit) {
  const [owner, repo, extra] = (env.GITHUB_REPOSITORY ?? '').toLowerCase().split('/');
  if (!owner || owner !== repo || extra !== undefined) throw new Error('Run this action in the profile repository (USERNAME/USERNAME).');
  const login = (env.DEVWORLD_USER || owner).trim().replace(/^@/, '').toLowerCase();
  if (!/^(?!.*--)[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/.test(login)) throw new Error('Enter a valid GitHub username.');

  const origin = new URL(env.DEVWORLD_ORIGIN);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (!(origin.protocol === 'https:' || local && origin.protocol === 'http:') || origin.username || origin.password) {
    throw new Error('Set origin to the public HTTPS origin of DevWorld.');
  }
  const response = await fetch(new URL(`/api/rooms/${login}`, origin.origin), { redirect: 'error', signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`DevWorld returned HTTP ${response.status}. The existing room SVG is unchanged.`);
  if (!response.body || !/^image\/svg\+xml(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('DevWorld did not return an SVG.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes >= 150_000) throw new Error('The DevWorld room SVG must be under 150 KB.');
    chunks.push(chunk);
  }
  const svg = Buffer.concat(chunks);
  const markup = svg.toString('utf8').trim();
  if (!/^<svg(?:\s|>)/i.test(markup) || !/<\/svg>$/i.test(markup) ||
      /<!\s*(?:DOCTYPE|ENTITY)|<\s*(?:script|foreignObject)\b|\son[a-z]+\s*=/i.test(markup)) {
    throw new Error('DevWorld returned unsupported SVG markup.');
  }

  const root = git('rev-parse', '--show-toplevel');
  const branch = git('symbolic-ref', '--short', 'HEAD');
  const name = 'devworld-room.svg';
  const file = resolve(root, name);
  const existing = await readFile(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing?.equals(svg)) return 'DevWorld room SVG is current.';

  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, svg, { flag: 'wx' });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
  git('-C', root, 'add', '--', name);
  git('-C', root, '-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit', '--only', '-m', 'Refresh DevWorld room', '--', name);
  await publish(root, branch);
  return 'Published the animated DevWorld room.';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(await updateProfileRoom());
}
