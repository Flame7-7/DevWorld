import { mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as hold } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { githubLogin, githubRoomPath } from '../src/shared/world.ts';
import { caption, demoWalk } from './demo-plan.ts';
import { exportDemo, outputSize } from './demo-media.mjs';

const timing = {
  landingHold: 1500, usernameAt: 2500, character: 70, enterAt: 4900,
  roomHold: 1000, walkAt: 7350, tile: 140, trophyHold: 125, projectHold: 1500,
  chatAt: 10900, cityAt: 13050, cityTour: 2500, buildingHold: 1000, minimum: 14, maximum: 18, posterSeconds: 6.5,
  wait: 12000, warmup: 45000,
};
const viewport = { width: 1280, height: 720 };
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = resolve(root, '.demo');
const errorImage = resolve(demoDir, 'error.png');
const overlayStyles = `
  * { scrollbar-width: none !important; }
  *::-webkit-scrollbar { display: none !important; }
  vite-error-overlay, #webpack-dev-server-client-overlay { display: none !important; }
  #devworld-demo-caption {
    position: fixed; z-index: 2147483646; left: 50%; bottom: 22px; transform: translateX(-50%);
    width: max-content; max-width: calc(100% - 32px); padding: 11px 19px; border: 1px solid #a4723a;
    border-radius: 6px; background: #15101a; color: #ffcc80;
    font: 600 17px/1.35 ui-monospace, Consolas, monospace; text-align: center; opacity: 0;
    transition: opacity 160ms ease; pointer-events: none;
  }
  #devworld-demo-caption.visible { opacity: 1; }
  #devworld-demo-cursor {
    position: fixed; left: 0; top: 0; z-index: 2147483647; width: 13px; height: 13px;
    border-radius: 50%; border: 2px solid #fff1d2; background: #ffb94f; opacity: 0;
    box-shadow: 0 0 0 2px #18101c, 0 0 15px #ffbf6170; pointer-events: none;
  }
`;

function installOverlay() {
  const bar = document.createElement('div');
  bar.id = 'devworld-demo-caption';
  bar.setAttribute('aria-hidden', 'true');
  const cursor = document.createElement('div');
  cursor.id = 'devworld-demo-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  document.body.append(bar, cursor);
  const placeOverlay = () => {
    const layer = document.querySelector('dialog[open]') ?? document.body;
    if (bar.parentElement !== layer) layer.append(bar, cursor);
  };
  new MutationObserver(placeOverlay).observe(document.body, { attributes: true, attributeFilter: ['open'], childList: true, subtree: true });

  const point = (x, y) => {
    cursor.style.opacity = '1';
    cursor.style.transform = `translate(${x - 6.5}px,${y - 6.5}px)`;
  };
  let fade;
  window.devworldRecording = {
    point,
    caption(text) {
      clearTimeout(fade);
      const swap = () => {
        bar.textContent = text;
        requestAnimationFrame(() => bar.classList.add('visible'));
      };
      if (bar.textContent) {
        bar.classList.remove('visible');
        fade = setTimeout(swap, 160);
      } else swap();
    },
  };
  window.addEventListener('pointermove', event => point(event.clientX, event.clientY));
  window.addEventListener('pointerdown', () => { cursor.style.background = '#fff1d2'; });
  window.addEventListener('pointerup', () => { cursor.style.background = ''; });
}

function choreography(page, origin, login, room) {
  const started = performance.now();
  const elapsed = () => performance.now() - started;
  const until = time => hold(Math.max(0, time - elapsed()));
  const marker = name => console.log(`${(elapsed() / 1000).toFixed(1)}s  ${name}`);
  const positionLabel = /^Position \d+, \d+$/;
  const canvas = page.locator('canvas.room-canvas');
  const game = page.getByLabel('Game area');
  const roomRoute = githubRoomPath(login);
  let pointer;

  async function scene(label) {
    await page.addStyleTag({ content: overlayStyles });
    await page.addScriptTag({ content: `(${installOverlay.toString()})();` });
    await page.evaluate(({ label, pointer }) => {
      window.devworldRecording.caption(label);
      if (pointer) window.devworldRecording.point(pointer.x, pointer.y);
    }, { label, pointer });
  }

  async function moveMouse(x, y, duration = 220) {
    const from = pointer ?? { x: viewport.width * .44, y: viewport.height * .58 };
    const steps = Math.max(1, Math.round(duration / 18));
    const end = performance.now() + duration;
    for (let index = 1; index <= steps; index++) {
      const progress = index / steps;
      const eased = progress * progress * (3 - 2 * progress);
      await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased);
      await hold(Math.max(0, end - duration * (1 - progress) - performance.now()));
    }
    pointer = { x, y };
  }

  async function click(locator, duration) {
    await locator.waitFor({ state: 'visible' });
    const box = await locator.boundingBox();
    if (!box) throw new Error('The demo click target went out of view.');
    await moveMouse(box.x + box.width / 2, box.y + box.height / 2, duration);
    await page.mouse.click(pointer.x, pointer.y);
  }

  async function waitForRoom() {
    await Promise.all([
      canvas.waitFor({ state: 'visible' }),
      page.getByText('Online', { exact: true }).waitFor({ state: 'visible' }),
      page.waitForLoadState('networkidle', { timeout: timing.wait }),
    ]);
    await page.waitForFunction(() => {
      const frame = document.querySelector('.camera-entry');
      return frame && frame.getAnimations().every(animation => animation.playState !== 'running');
    });
  }

  async function visibleBuilding(map) {
    const selector = '.city-building[href^="/u/"]';
    await map.locator(selector).first().waitFor({ state: 'visible' });
    const path = await map.evaluate((element, { selector, roomRoute }) => {
      const map = element.getBoundingClientRect();
      const visible = [...element.querySelectorAll(selector)].filter(building => {
        const rect = building.getBoundingClientRect();
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        return x > Math.max(map.left, 0) && x < Math.min(map.right, innerWidth) &&
          y > Math.max(map.top, 0) && y < Math.min(map.bottom, innerHeight) &&
          document.elementFromPoint(x, y)?.closest('a') === building;
      });
      return (visible.find(link => link.getAttribute('href') === roomRoute) ?? visible[0])?.getAttribute('href');
    }, { selector, roomRoute });
    return path ? map.locator(`a[href="${path}"]`).first() : undefined;
  }

  return async () => {
    marker('Landing');
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await scene(caption.landing);
    const input = page.getByRole('textbox', { name: 'Enter a GitHub username' });
    await Promise.all([input.waitFor({ state: 'visible' }), page.locator('.lot-art canvas').waitFor({ state: 'visible' })]);
    await hold(timing.landingHold);
    await until(Math.min(timing.usernameAt, timing.enterAt - login.length * timing.character - 250));
    marker('Entering GitHub username');
    await click(input);
    await input.pressSequentially(login, { delay: timing.character });
    await until(timing.enterAt);
    await input.press('Enter');
    await page.waitForURL(url => url.pathname === roomRoute, { waitUntil: 'domcontentloaded' });
    await scene(caption.room);
    await waitForRoom();
    marker('Room ready');
    await hold(timing.roomHold);
    await until(timing.walkAt);

    marker('Walking past the trophy shelf');
    await page.evaluate(label => window.devworldRecording.caption(label), caption.walk);
    const position = page.getByLabel(positionLabel);
    const [x, y] = (await position.getAttribute('aria-label')).match(/\d+/g).map(Number);
    const route = demoWalk(room, { x, y });
    await game.focus();
    for (const [index, step] of route.steps.entries()) {
      const tileStart = performance.now();
      await page.keyboard.press(step.key);
      await page.getByLabel(`Position ${step.position.x}, ${step.position.y}`, { exact: true }).waitFor({ state: 'visible' });
      await hold(Math.max(0, timing.tile - performance.now() + tileStart));
      if (index + 1 === route.trophyStep) await hold(timing.trophyHold);
    }
    await page.keyboard.press('e');
    const project = page.getByRole('dialog', { name: room.projects[route.projectIndex].name, exact: true });
    await project.waitFor({ state: 'visible' });
    await hold(timing.projectHold);
    await page.keyboard.press('Escape');
    await project.waitFor({ state: 'hidden' });
    await until(timing.chatAt);

    marker('Chat and wave');
    const chat = page.getByRole('textbox', { name: 'Chat message' });
    await click(chat, 140);
    await chat.fill('welcome to my room');
    await chat.press('Enter');
    await page.getByRole('log', { name: 'Chat messages' }).getByText('welcome to my room', { exact: true }).waitFor({ state: 'visible' });
    await click(page.getByRole('button', { name: 'Wave', exact: true }), 240);
    await page.getByText('Guest waved.', { exact: true }).waitFor({ state: 'visible' });
    await until(timing.cityAt);

    marker('City tour');
    await page.goto(new URL('/city', origin).href, { waitUntil: 'domcontentloaded' });
    await scene(caption.city);
    const map = page.getByLabel('City map', { exact: true });
    await map.locator('canvas').waitFor({ state: 'visible' });
    await map.locator('.city-building[href^="/u/"]').first().waitFor({ state: 'visible' });
    const mapBox = await map.boundingBox();
    const tourStarted = performance.now();
    const viewX = mapBox.x + mapBox.width * .22;
    const viewY = mapBox.y + mapBox.height * .55;
    await moveMouse(viewX, viewY, 160);
    await page.mouse.wheel(0, -100);
    await page.mouse.down();
    await moveMouse(viewX + 106, viewY - 34, 1500);
    await page.mouse.up();
    await page.mouse.wheel(0, 100);
    await moveMouse(viewX + 162, viewY - 10, 380);
    await page.mouse.wheel(0, 100);
    await hold(Math.max(0, timing.cityTour - performance.now() + tourStarted));
    let building = await visibleBuilding(map);
    if (!building) {
      await page.getByRole('button', { name: 'Reset map view' }).click();
      await page.waitForFunction(() => [...document.querySelectorAll('.city-building[href^="/u/"]')].some(element => {
        const rect = element.getBoundingClientRect();
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('a') === element;
      }));
      building = await visibleBuilding(map);
    }
    if (!building) throw new Error('No generated room remained visible after the city tour.');
    const path = await building.getAttribute('href');
    await click(building, 150);
    await page.waitForURL(url => url.pathname === path, { waitUntil: 'domcontentloaded' });
    await scene(caption.city);
    await canvas.waitFor({ state: 'visible' });
    await hold(timing.buildingHold);
    await until(timing.minimum * 1000);
    marker('Recording complete');
    return elapsed() / 1000;
  };
}

async function main() {
  const { values } = parseArgs({ options: { url: { type: 'string' }, user: { type: 'string' } } });
  const login = githubLogin(values.user ?? process.env.DEMO_USER ?? 'torvalds');
  if (!login) throw new Error('Pass a valid GitHub username with --user.');
  const url = new URL(values.url ?? 'http://localhost:3000');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Pass an HTTP(S) origin without credentials.');
  const origin = url.origin;
  await mkdir(resolve(demoDir, 'raw'), { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: process.env.DEVWORLD_BROWSER || undefined });
  let context, page, raw, duration;
  try {
    context = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'no-preference', timezoneId: 'UTC',
      recordVideo: { dir: resolve(demoDir, 'raw'), size: viewport } });
    console.log(`Warming up @${login}’s room before recording.`);
    const response = await context.request.get(`${origin}/api${githubRoomPath(login)}`, { timeout: timing.warmup });
    const room = await response.json();
    if (!response.ok()) throw new Error(room.error ?? `Room request returned HTTP ${response.status()}.`);
    page = await context.newPage();
    page.setDefaultTimeout(timing.wait);
    page.setDefaultNavigationTimeout(timing.wait);
    duration = await choreography(page, origin, login, room)();
    const video = page.video();
    await context.close();
    context = undefined;
    raw = await video.path();
    await rm(errorImage, { force: true });
  } catch (error) {
    if (!page && context) {
      page = await context.newPage().catch(() => undefined);
      await page?.goto(origin, { waitUntil: 'domcontentloaded', timeout: 2500 }).catch(() => {});
    }
    if (page && !page.isClosed()) {
      try {
        await page.screenshot({ path: errorImage, timeout: 5000 });
        console.error(`Demo screenshot saved to ${errorImage}`);
      } catch (captureError) { console.error(`Screenshot failed: ${captureError.message}`); }
    }
    throw error;
  } finally {
    await context?.close();
    await browser.close();
  }

  await outputSize(raw);
  await exportDemo(raw, demoDir, root, duration, timing);
}

main().catch(error => {
  console.error(`DevWorld demo recording failed: ${error.stack ?? error.message}`);
  process.exitCode = 1;
});
