import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitByKey, textAllowed } from '../src/server/limits.ts';
import { createWorld } from '../src/server/app.ts';
import { githubActivity } from '../src/server/activity.ts';
import { fixtureFetch } from './fixtures.ts';

test('rate limits are per key, have bounded storage, and allow requests after their window', () => {
  const consume = limitByKey(1, 1000, 2);
  assert.equal(consume('one', 0), true);
  assert.equal(consume('one', 999), false);
  assert.equal(consume('two', 999), true);
  assert.equal(consume('three', 999), false);
  assert.equal(consume('three', 1000), true);
  assert.equal(consume('one', 2000), true);
});

test('text checks reject spam and links on sticky notes and permit normal developer talk', () => {
  assert.equal(textAllowed('Nice C++ bench!'), true);
  assert.equal(textAllowed('kill \u200byourself'), false);
  assert.equal(textAllowed('k\u200bys'), false);
  assert.equal(textAllowed('aaaaaaaaaaaaaaaaa'), false);
  assert.equal(textAllowed('Visit https://example.org', false), false);
  assert.equal(textAllowed('Visit https://example.org'), true);
});

test('token-assisted contribution counts exclude private and internal repositories', async () => {
  const today = new Date().toISOString();
  const make = (visibility: string, totalCount: number) => ({ repository: { visibility }, contributions: { totalCount, nodes: [{ occurredAt: today }] } });
  const github = githubActivity('fixture-token', async () => Response.json({ data: { user: { contributionsCollection: {
    commitContributionsByRepository: [make('PUBLIC', 18), make('PRIVATE', 700), make('INTERNAL', 51)],
  } } } }));
  const activity = await github.summary('testdev');
  assert.equal(activity.streak, 1);
  assert.equal(activity.commits, 18);
  assert.equal(activity.lastActiveAt, Date.parse(today));
});

test('a full import window blocks cold builds while saved rooms remain visitable', { timeout: 8000 }, async t => {
  const { http, io } = await createWorld({ fetch: fixtureFetch });
  t.after(() => io.close());
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/u/`;
  assert.equal((await fetch(`${base}testdev`)).status, 200);
  for (let index = 0; index < 8; index++) assert.equal((await fetch(`${base}missing-${index}`)).status, 404);
  const limited = await fetch(`${base}gallerydev`);
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.has('retry-after'));
  assert.equal((await fetch(`${base}testdev`)).status, 200);
});
