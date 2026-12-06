import { expect, test as base } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createWorld } from '../src/server/app.ts';
import { fixtureFetch } from '../tests/fixtures.ts';

const test = base.extend<object, { worldUrl: string }>({
  worldUrl: [async ({}, use) => {
    const { http, io } = await createWorld({ staticDir: 'dist', fetch: fixtureFetch });
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(0, '127.0.0.1', resolve);
    });
    try {
      const address = http.address();
      if (!address || typeof address === 'string') throw new Error('Playwright could not start the world server.');
      await use(`http://127.0.0.1:${address.port}`);
    } finally { await io.close(); }
  }, { scope: 'worker' }],
  baseURL: async ({ worldUrl }, use) => { await use(worldUrl); },
});

test('players see movement, exchange messages and leave each other’s rooms', async ({ browser, page, baseURL }) => {
  const peer = await browser.newPage({ baseURL });
  await page.goto('/room/commons');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await peer.goto('/room/commons');
  await expect(page.getByLabel('2 people')).toBeVisible();
  await expect(peer.getByLabel('2 people')).toBeVisible();
  await page.getByLabel('Game area').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Position 6, 5')).toBeVisible();
  await page.keyboard.press('s');
  await expect(page.getByLabel('Position 6, 6')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect vite in the room' }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'View repository' })).toHaveAttribute('href', 'https://github.com/vitejs/vite');
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Chat message' }).fill('Meet you by the bookshelf');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(peer.getByRole('log')).toContainText('Meet you by the bookshelf');
  await peer.getByRole('button', { name: 'The Lab' }).click();
  await expect(peer.getByRole('heading', { name: 'The Lab', level: 1 })).toBeVisible();
  await expect(page.getByLabel('1 person')).toBeVisible();
  await expect(peer.getByRole('log')).toContainText('It’s quiet in here');
  await peer.close();
});

test('an imported studio can be shared and its avatar survives a reload', async ({ browser, page }) => {
  await page.goto('/room/commons');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await page.getByRole('button', { name: /Edit avatar/ }).click();
  await page.getByLabel('Display name').fill('Ada');
  await page.getByRole('radio', { name: 'Girl', exact: true }).check();
  await expect(page.getByRole('radio', { name: 'Ponytail' })).toBeChecked();
  await page.getByRole('radio', { name: 'Mint' }).check();
  await page.getByRole('radio', { name: 'Cap' }).check();
  await page.getByRole('button', { name: 'Save avatar' }).click();
  await expect(page.getByRole('button', { name: /Ada Edit avatar/ })).toBeVisible();

  await page.getByRole('button', { name: 'Import GitHub' }).click();
  await page.getByLabel('GitHub username').fill('testdev');
  await page.getByRole('button', { name: 'Import public profile' }).click();
  await expect(page.getByRole('heading', { name: 'Ada’s Studio', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: '@testdev' })).toHaveAttribute('href', 'https://github.com/testdev');
  await expect(page.getByRole('button', { name: 'Inspect pixel-playground in the room' })).toBeVisible();

  await page.getByRole('button', { name: 'Share room' }).click();
  const roomLink = await page.getByLabel('Room link').inputValue();
  const guest = await browser.newPage();
  await guest.goto(roomLink);
  await expect(guest.getByRole('heading', { name: 'Ada’s Studio', level: 1 })).toBeVisible();
  await guest.getByRole('button', { name: /pixel-playground TypeScript/ }).click();
  await expect(guest.getByRole('dialog')).toContainText('18 stars');
  await expect(guest.getByRole('link', { name: 'View repository' })).toHaveAttribute('href', 'https://github.com/testdev/pixel-playground');
  await guest.close();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ada’s Studio', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /Ada Edit avatar/ }).click();
  await expect(page.getByRole('radio', { name: 'Girl', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Mint' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Cap' })).toBeChecked();
});

test('mobile navigation and touch movement work without horizontal overflow', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto('/room/commons');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await page.getByRole('button', { name: 'Move right' }).tap();
  await expect(page.getByLabel('Position 6, 5')).toBeVisible();
  await page.getByRole('button', { name: 'Open rooms' }).tap();
  await page.getByRole('button', { name: 'The Lab' }).tap();
  await expect(page.getByRole('heading', { name: 'The Lab', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in on room' }).tap();
  await expect(page.getByRole('button', { name: 'Reset room zoom, currently 125%' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.close();
});

test('desktop sidebar collapse and light mode persist across room visits', async ({ page }) => {
  await page.goto('/room/lab');
  const sidebar = page.getByRole('complementary', { name: 'World navigation' });
  const navigation = sidebar.getByRole('navigation');
  const game = page.getByLabel('Game area');
  await expect(navigation).toBeVisible();
  const originalWidth = (await game.boundingBox())!.width;
  await sidebar.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(navigation).toBeHidden();
  await expect.poll(async () => (await game.boundingBox())!.width).toBeGreaterThan(originalWidth);
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  const showSidebar = sidebar.getByRole('button', { name: 'Show sidebar' });
  await expect(showSidebar).toHaveAttribute('aria-expanded', 'false');
  const rail = (await sidebar.boundingBox())!;
  const toggle = (await showSidebar.boundingBox())!;
  expect(toggle.x + toggle.width).toBeLessThanOrEqual(rail.x + rail.width);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await showSidebar.click();
  await expect(navigation).toBeVisible();
  await page.getByRole('link', { name: 'City map', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'DevWorld City' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('room zoom scales artwork and hotspots together and gameplay works in fullscreen', async ({ page }) => {
  await page.goto('/room/lab');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  const canvas = page.locator('.room-canvas');
  const width = () => canvas.evaluate((element: HTMLCanvasElement) => element.offsetWidth);
  const fitWidth = await width();
  await page.getByRole('button', { name: 'Zoom in on room' }).click();
  await expect(page.getByRole('button', { name: 'Reset room zoom, currently 125%' })).toBeVisible();
  await expect.poll(width).toBeGreaterThan(fitWidth);
  await page.getByRole('button', { name: 'Inspect rust in the room' }).click();
  await expect(page.getByRole('dialog', { name: 'rust' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Reset room zoom, currently 125%' }).click();
  await expect.poll(width).toBe(fitWidth);
  await page.getByRole('button', { name: 'Enter room fullscreen' }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute('aria-label'))).toBe('Room map');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Position 6, 5')).toBeVisible();
  await page.getByRole('button', { name: 'Exit room fullscreen' }).click();
  await expect(page.getByRole('button', { name: 'Enter room fullscreen' })).toBeVisible();
});

test('the room can be dragged at normal scale and wheel zoom keeps the page in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/room/lab');
  const viewport = page.locator('.room-viewport');
  const artwork = page.locator('.room-canvas');
  const bounds = (await viewport.boundingBox())!;
  const x = bounds.x + bounds.width * .3;
  const y = bounds.y + 70;
  const fit = (await artwork.boundingBox())!;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 75, y + 26, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await artwork.boundingBox())!.x).toBeCloseTo(fit.x + 75, 0);
  await expect.poll(async () => (await artwork.boundingBox())!.y).toBeCloseTo(fit.y + 26, 0);
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await artwork.boundingBox())!.width).toBeGreaterThan(fit.width);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await artwork.boundingBox())!.width).toBeCloseTo(fit.width, 0);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await page.getByRole('button', { name: /Reset room zoom,/ }).click();
  await expect.poll(async () => (await artwork.boundingBox())!.x).toBeCloseTo(fit.x, 0);
});

test('room fullscreen falls back to an expanded viewport and exits with Escape', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
  await page.goto('/room/lab');
  await page.getByRole('button', { name: 'Enter room fullscreen' }).click();
  await expect(page.getByRole('region', { name: 'Room map' })).toHaveClass(/game-expanded/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Enter room fullscreen' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Room map' })).not.toHaveClass(/game-expanded/);
});

test('visitors see a curated studio update live, can react, and can find rooms in search', async ({ browser, page }) => {
  await page.goto('/room/commons');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await page.getByRole('button', { name: 'Import GitHub' }).click();
  await page.getByLabel('GitHub username').fill('gallerydev');
  await page.getByRole('button', { name: 'Import public profile' }).click();
  await expect(page.getByRole('button', { name: 'Edit studio' })).toBeVisible();
  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await expect(guest.getByLabel('2 people')).toBeVisible();
    await page.getByRole('button', { name: 'Edit studio' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit studio' });
    await editor.getByLabel('Room name').fill('The Pixel Workshop');
    await editor.getByLabel('Room description').fill('A collection of weekend experiments.');
    await editor.getByRole('radio', { name: 'Night Shift' }).check();
    await editor.getByRole('button', { name: 'Remove gallery-6' }).click();
    await editor.getByLabel('Add a repository').selectOption('https://github.com/gallerydev/gallery-9');
    await editor.getByRole('button', { name: 'Move gallery-9 up' }).click();
    await editor.getByRole('button', { name: 'Save studio' }).click();

    await expect(guest.getByRole('heading', { name: 'The Pixel Workshop', level: 1 })).toBeVisible();
    await expect(guest.getByLabel('Game area')).toHaveClass(/theme-night/);
    await expect(guest.getByRole('button', { name: 'Inspect gallery-9 in the room' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Inspect gallery-6 in the room' })).toHaveCount(0);
    const projects = guest.getByRole('region', { name: 'Room projects' }).getByRole('button');
    await expect(projects.nth(4)).toContainText('gallery-9');

    await page.getByRole('button', { name: 'Wave', exact: true }).click();
    await expect(guest.getByText('Guest waved.', { exact: true })).toBeVisible();
    await guest.getByRole('button', { name: 'Explore rooms' }).click();
    const directory = guest.getByRole('dialog', { name: 'Explore rooms' });
    await directory.getByRole('searchbox', { name: 'Search rooms' }).fill('gallerydev');
    await expect(directory.getByRole('button', { name: /The Pixel Workshop/ })).toHaveAttribute('aria-current', 'page');
    await directory.getByRole('searchbox').fill('The Lab');
    await directory.getByRole('checkbox', { name: 'Show occupied rooms only' }).check();
    await expect(directory.getByText('No rooms match your search.')).toBeVisible();
    await directory.getByRole('checkbox', { name: 'Show occupied rooms only' }).uncheck();
    await directory.getByRole('button', { name: /The Lab/ }).click();
    await expect(guest.getByRole('heading', { name: 'The Lab', level: 1 })).toBeVisible();
    await expect(guest.getByText('Guest waved.', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'The Pixel Workshop', level: 1 })).toBeVisible();
  } finally { await guest.close(); }
});

test('the landing skyline animates and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const backdrop = page.locator('.landing-backdrop');
  const clouds = backdrop.locator('.landing-cloud');
  const lights = backdrop.locator('.landing-skyline-lights');
  await expect(backdrop).toHaveAttribute('aria-hidden', 'true');
  await expect(clouds.first()).toHaveCSS('animation-name', 'landing-cloud-drift');
  await expect(lights).toHaveCSS('animation-name', 'landing-window-glow');
  await expect.poll(() => lights.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some(value => value !== 0);
  })).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(clouds.first()).toHaveCSS('animation-name', 'none');
  await expect(lights).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('textbox', { name: 'Enter a GitHub username' })).toBeVisible();
});

test('the entrance builds a GitHub room and an unknown handle opens an empty lot', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Enter a GitHub username' }).fill('@TESTDEV');
  await page.getByRole('button', { name: 'Enter room' }).click();
  await expect(page).toHaveURL(/\/u\/testdev$/);
  await expect(page.getByRole('heading', { name: 'testdev’s Room', level: 1 })).toBeVisible();
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Inspect pixel-playground in the room' })).toBeVisible();
  await expect(page.getByText('Joined 2019')).toBeVisible();
  await page.goto('/u/nobody-home');
  await expect(page.getByRole('heading', { name: 'Empty lot' })).toBeVisible();
  await expect(page.getByText('No public GitHub profile found for that username.')).toBeVisible();
});

test('generated rooms expose social metadata, stickies, and watermarked exports', async ({ page }) => {
  const response = await page.request.get('/u/testdev');
  expect(await response.text()).toMatch(/property="og:image"[^>]*\/og\/testdev\.png/);
  await page.goto('/u/testdev');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await page.getByRole('button', { name: 'Guestbook' }).click();
  await page.getByLabel('Your sticky note').fill('Love the TypeScript setup!');
  await page.getByRole('button', { name: 'Post note' }).click();
  await expect(page.getByText('Love the TypeScript setup!')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Share room' }).click();
  await expect(page.getByLabel('README badge')).toHaveValue(/\/badge\/testdev\.svg/);
  const png = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download room as PNG' }).click();
  expect((await png).suggestedFilename()).toBe('devworld-github-testdev.png');
  const video = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Record 10s WebM' }).click();
  await expect(page.getByText(/Recording room/)).toBeVisible();
  expect((await video).suggestedFilename()).toBe('devworld-github-testdev.webm');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Recently built' })).toBeVisible();
});

test('solo rooms show scripted ghosts, /dance is an emote, and sound starts muted', async ({ page }) => {
  await page.goto('/u/gallerydev');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await expect(page.getByText(/^[1-3] ghosts?$/)).toBeVisible();
  const sound = page.getByRole('button', { name: 'Room sound' });
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  const chat = page.getByRole('textbox', { name: 'Chat message' });
  await chat.fill('/dance');
  await chat.press('Enter');
  await expect(page.getByText('Guest danced.')).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText('/dance');
});

test('local light and the generated trophy shelf are visible in a new room', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, timezoneId: 'UTC' });
  try {
    await page.clock.setFixedTime(new Date('2026-06-01T01:00:00Z'));
    await page.goto('/u/testdev');
    await expect(page.getByLabel('Local room lighting: Moonlight')).toBeVisible();
    await page.getByRole('button', { name: 'Inspect trophy shelf' }).click();
    const trophy = page.getByRole('dialog', { name: 'Trophy shelf' });
    await expect(trophy.getByText('20 GitHub stars')).toBeVisible();
  } finally { await page.close(); }
});

test('the city map visits stored rooms and their follower doors lead to an existing neighbor', async ({ page }) => {
  expect((await page.request.get('/api/u/testdev')).ok()).toBeTruthy();
  expect((await page.request.get('/api/u/gallerydev')).ok()).toBeTruthy();
  await page.goto('/city');
  await expect(page.getByRole('heading', { name: 'DevWorld City' })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Reset map view' }).click();
  await page.getByRole('link', { name: 'Visit testdev’s Room' }).click();
  await expect(page).toHaveURL(/\/u\/testdev$/);
  const door = page.getByRole('link', { name: 'Visit @gallerydev (Mutual)' });
  await expect(door).toBeVisible();
  await door.click();
  await expect(page.getByRole('heading', { name: 'gallerydev’s Room', level: 1 })).toBeVisible();
});

test('optional analytics records creation, sharing and export without sending a room handle', async ({ page }) => {
  expect((await page.request.get('/api/analytics')).status()).toBe(204);
  await page.route('**/api/analytics', route => route.fulfill({ json: {
    provider: 'umami', script: 'https://stats.example.test/script.js', websiteId: 'abcdabcd-abcd-abcd-abcd-abcdefabcdef',
  } }));
  await page.route('https://stats.example.test/script.js', route => route.fulfill({ contentType: 'text/javascript', body: `
    window.devworldEvents = [];
    window.umami = { track: callback => window.devworldEvents.push(callback({ url: location.pathname })) };
  ` }));
  await page.goto('/u/analyticsdev');
  await expect(page.getByRole('status').getByText('Online')).toBeVisible();
  await page.getByRole('button', { name: 'Share room' }).click();
  await expect(page.getByRole('link', { name: 'View roast card' })).toHaveAttribute('href', /\/og\/analyticsdev\/roast\.png$/);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download room as PNG' }).click();
  await download;
  await expect.poll(() => page.evaluate(() => (window as Window & { devworldEvents?: { name: string; url: string }[] }).devworldEvents?.map(event => [event.name, event.url])))
    .toEqual([['room_created', '/u/:user'], ['share_clicked', '/u/:user'], ['export_clicked', '/u/:user']]);
});

test('unlocking a neighbor swaps the door in place and reveals a shareable room link', async ({ page }) => {
  await page.goto('/u/testdev');
  const unlock = page.getByRole('button', { name: 'Unlock @door-dev’s room' });
  await expect(unlock).toBeEnabled();
  await unlock.click();
  await expect(page.getByText('@door-dev’s door is unlocked.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Unlocked room link' })).toHaveValue(/\/u\/door-dev$/);
  await expect(page.getByRole('button', { name: 'Copy room link' })).toBeVisible();
  await expect(unlock).toHaveCount(0);
  await page.getByRole('link', { name: 'Visit @door-dev (Mutual)' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'door-dev’s Room' })).toBeVisible();
});

test('reporting a guestbook note hides it from both visitors and subsequent room visits', async ({ browser, page, baseURL }) => {
  const reporter = await browser.newPage({ baseURL });
  try {
    await page.goto('/u/door-dev');
    await page.getByRole('button', { name: 'Guestbook' }).click();
    await page.getByRole('textbox', { name: 'Your sticky note' }).fill('This is a report test.');
    await page.getByRole('button', { name: 'Post note' }).click();
    await expect(page.getByText('This is a report test.')).toBeVisible();
    await reporter.goto('/u/door-dev');
    await reporter.getByRole('button', { name: 'Guestbook' }).click();
    await reporter.getByRole('button', { name: 'Report note by Guest' }).click();
    await expect(reporter.getByText('Note hidden for owner review.')).toBeVisible();
    await expect(reporter.getByText('This is a report test.')).toHaveCount(0);
    await expect(page.getByText('This is a report test.')).toHaveCount(0);
    expect((await (await page.request.get('/api/u/door-dev')).json()).notes).toEqual([]);
  } finally { await reporter.close(); }
});

test('a profile SVG animates the lamp, plants and walking ghost without external assets', async ({ page }) => {
  const response = await page.goto('/badge/testdev/room.svg');
  expect(response?.status()).toBe(200);
  await expect(page.locator('svg')).toHaveAttribute('width', '600');
  const skin = page.locator('.walk');
  await expect(skin).toHaveCSS('animation-name', 'walk');
  await expect(page.locator('.lamp').first()).toHaveCSS('animation-name', 'glow');
  await expect(page.locator('.plant').first()).toHaveCSS('animation-name', 'sway');
  const initial = await skin.evaluate(node => getComputedStyle(node).transform);
  await expect.poll(() => skin.evaluate(node => getComputedStyle(node).transform)).not.toBe(initial);
  expect(await page.locator('image').evaluateAll(elements => elements.every(element =>
    element.getAttribute('href')?.startsWith('data:image/png;base64,')))).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(skin).toHaveCSS('animation-name', 'none');
});

test('room replay keeps its deep link, scrubs by year and exports a WebM from the beginning', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/u/testdev');
  await page.getByRole('link', { name: 'Room replay' }).click();
  await expect(page).toHaveURL(/\/u\/testdev\?replay=1$/);
  const timeline = page.getByRole('slider', { name: 'Replay year' });
  await expect(timeline).toHaveValue('2019');
  const canvas = page.locator('canvas.replay-canvas');
  const frame = () => canvas.evaluate((image: HTMLCanvasElement) => image.toDataURL());
  const firstFrame = await frame();
  await timeline.press('End');
  const latest = await timeline.getAttribute('max');
  await expect(timeline).toHaveValue(latest!);
  await expect.poll(frame).not.toBe(firstFrame);
  await timeline.press('Home');
  await expect(timeline).toHaveValue('2019');
  await page.getByRole('button', { name: 'Play replay' }).click();
  await expect(page.getByRole('button', { name: 'Pause replay' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause replay' }).click();
  await timeline.press('End');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 10s WebM' }).click();
  await expect(page.getByRole('status')).toContainText('Recording replay');
  const download = await saved;
  expect(download.suggestedFilename()).toBe('devworld-github-testdev-replay.webm');
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  expect(bytes.length).toBeGreaterThan(10_000);
  await page.getByRole('link', { name: 'Back to room' }).click();
  await expect(page.getByRole('heading', { name: 'testdev’s Room', level: 1 })).toBeVisible();
});
