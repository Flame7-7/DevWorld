import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caption, demoWalk, gifProfiles } from '../scripts/demo-plan.ts';
import { buildLayout, type RoomMetrics } from '../src/shared/layout.ts';
import { isWalkable, projectTiles, spawn } from '../src/shared/world.ts';

test('the demo walks through real open tiles past the trophy and ends in keyboard range of a project', () => {
  const metrics: RoomMetrics = { languages: ['C'], stars: 1200, followers: 42, joined: 2014, streak: 15, commits: 56, source: 'calendar' };
  const projects = Array.from({ length: 6 }, (_, index) => ({
    name: `repo-${index}`, description: '', language: 'C', stars: 10, url: `https://github.com/demo/repo-${index}`,
  }));
  const layout = buildLayout('torvalds', metrics, projects.length);
  const room = { layout, projects };
  const plan = demoWalk(room, spawn);
  assert.deepEqual(demoWalk(room, spawn), plan);
  let previous = spawn;
  for (const { position } of plan.steps) {
    assert.ok(isWalkable(position, room));
    assert.equal(Math.abs(position.x - previous.x) + Math.abs(position.y - previous.y), 1);
    previous = position;
  }
  const trophy = layout.props.find(prop => prop.kind === 'gold-trophy')!;
  const near = plan.steps[plan.trophyStep - 1]?.position ?? spawn;
  assert.equal(Math.max(trophy.x - near.x, near.x - trophy.x - trophy.width + 1, 0) +
    Math.max(trophy.y - near.y, near.y - trophy.y - trophy.depth + 1, 0), 1);
  const project = projectTiles[plan.projectIndex];
  assert.equal(Math.abs(previous.x - project.x) + Math.abs(previous.y - project.y), 1);
  assert.throws(() => demoWalk({ ...room, projects: [] }, spawn), /displayed repository/);
});

test('recording captions cover the four beats and GIF retries reduce the encoding load', () => {
  assert.deepEqual(Object.keys(caption), ['landing', 'room', 'walk', 'city']);
  assert.deepEqual(gifProfiles[0], { width: 720, fps: 15 });
  for (let index = 1; index < gifProfiles.length; index++) {
    const current = gifProfiles[index];
    const prior = gifProfiles[index - 1];
    assert.ok(current.width <= prior.width && current.fps <= prior.fps);
    assert.ok(current.width < prior.width || current.fps < prior.fps);
  }
});
