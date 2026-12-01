import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from '../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../scripts/capture_screenshots.mjs';

const project = '/sandbox/projects/photo-puzzle/';
const mobile = {
  viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
};
const identity = Array.from({ length: 9 }, (_, index) => index);
const palette = [
  [230, 41, 55], [37, 167, 87], [39, 90, 218],
  [223, 179, 28], [194, 71, 172], [17, 168, 178],
  [232, 117, 24], [69, 41, 122], [222, 223, 220],
];
const cells = page => page.locator('.cell');
const board = page => page.locator('#board');
const picture = page => page.locator('#picture');
const reorder = page => page.getByRole('button', { name: 'Shuffle' });
const camera = page => page.getByRole('button', { name: 'Camera', exact: true });
const choose = page => page.getByRole('button', { name: 'Choose photo', exact: true });
const order = page => cells(page).evaluateAll(buttons =>
  buttons.map(button => Number(button.getAttribute('aria-label').split(' ').at(-1)) - 1));
let browser, preview;

before(async () => {
  preview = await previewServer(resolve(import.meta.dirname, '..'));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await preview?.close();
});

async function open(t, { options, init } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const unexpected = [];
  const assets = ['', 'style.css', 'app.mjs', 'puzzle.mjs', 'photo.mjs', 'sample.webp'];
  t.after(async () => {
    await context.close();
    assert.deepEqual(unexpected, []);
  });
  page.on('pageerror', error => unexpected.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) {
      unexpected.push(message.text());
    }
  });
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && assets.some(asset => url.href === preview.origin + project + asset)) {
      return route.continue();
    }
    unexpected.push(request.method() + ' ' + url.pathname);
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => {
    unexpected.push('WebSocket');
    socket.close();
  });
  await page.addInitScript(() => {
    let seed = 72;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    window.photoURLs = [];
    for (const method of ['createObjectURL', 'revokeObjectURL']) {
      const original = URL[method];
      URL[method] = function (...args) {
        const result = original.apply(this, args);
        window.photoURLs.push([method, result ?? args[0]]);
        return result;
      };
    }
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
      Object.defineProperty(window, key, { get() { throw new Error('Attempted to access ' + key); } });
    }
  });
  if (init) await page.addInitScript(init);
  await page.goto(preview.origin + project);
  await board(page).waitFor();
  return { context, page };
}

async function assertFit(page, ratio) {
  const viewport = page.viewportSize();
  const box = await board(page).boundingBox();
  assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width
    && box.y + box.height <= viewport.height, JSON.stringify({ box, viewport }));
  if (ratio !== undefined) {
    assert.ok(Math.abs(box.width / box.height - ratio) < .002, 'Board preserves image aspect ratio');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  assert.equal(await cells(page).count(), 9);
  for (const button of await page.locator('header button, .cell').all()) {
    const target = await button.boundingBox();
    assert.ok(target.width >= 44 && target.height >= 44, JSON.stringify(target));
  }
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
}

function withSwap(pieces, first, second) {
  return pieces.map((piece, index) => index === first ? pieces[second] : index === second ? pieces[first] : piece);
}

async function fixture(page, width, height, subtype = 'png', rotate = false) {
  const encoded = await page.evaluate(({ width, height, palette, subtype }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    palette.forEach((color, index) => {
      const column = index % 3;
      const row = Math.floor(index / 3);
      const x = Math.round(column * width / 3);
      const y = Math.round(row * height / 3);
      context.fillStyle = 'rgb(' + color.join(',') + ')';
      context.fillRect(x, y, Math.round((column + 1) * width / 3) - x, Math.round((row + 1) * height / 3) - y);
    });
    return canvas.toDataURL('image/' + subtype, .95).split(',')[1];
  }, { width, height, palette, subtype });
  let buffer = Buffer.from(encoded, 'base64');
  if (rotate) {
    // JPEG APP1 with an EXIF orientation of 6 (a 90° clockwise rotation).
    const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
    buffer = Buffer.concat([buffer.subarray(0, 2), exif, buffer.subarray(2)]);
  }
  return { name: 'fixture.' + subtype, mimeType: 'image/' + subtype, buffer };
}

async function chooseFile(page, control, file) {
  const chooser = page.waitForEvent('filechooser');
  await control.click();
  await (await chooser).setFiles(file);
  await page.waitForFunction(() => !document.querySelector('#choose').disabled);
}

async function solve(page) {
  const pieces = await order(page);
  for (const index of identity) {
    const from = pieces.indexOf(index);
    if (from === index) continue;
    await cells(page).nth(index).click();
    await cells(page).nth(from).click();
    [pieces[index], pieces[from]] = [pieces[from], pieces[index]];
  }
  assert.deepEqual(await order(page), identity);
  assert.equal(await page.getByText('Solved!', { exact: true }).isVisible(), true);
}

async function assertColors(page, layout, region = { top: 0, height: 1 }) {
  const actual = await picture(page).evaluate((canvas, { top, height }) => {
    const context = canvas.getContext('2d');
    return Array.from({ length: 9 }, (_, index) => {
      const x = Math.floor(canvas.width * (index % 3 + .5) / 3);
      const y = Math.floor(canvas.height * (top + height * (Math.floor(index / 3) + .5) / 3));
      return Array.from(context.getImageData(x, y, 1, 1).data).slice(0, 3);
    });
  }, region);
  const expected = layout.map(index => palette[index]);
  assert.ok(actual.every((color, i) => color.every((value, channel) =>
    Math.abs(value - expected[i][channel]) < 9)), JSON.stringify({ actual, expected }));
}

test('gallery preview is inert, deterministic, and does not touch either camera path', async t => {
  const { page } = await open(t, {
    init: () => {
      window.__sandboxCapture = true;
      Math.random = () => { throw new Error('Preview tried to shuffle'); };
      Object.defineProperty(navigator, 'mediaDevices', { get() { throw new Error('Preview tried to open camera'); } });
    },
  });
  const pieces = await order(page);
  assert.notDeepEqual(pieces, identity);
  assert.equal(await page.locator('main').evaluate(main => main.inert), true);
  await page.evaluate(() => {
    document.getElementById('camera').click();
    document.getElementById('choose').click();
    document.getElementById('shuffle').click();
    document.querySelector('.cell').click();
  });
  assert.deepEqual(await order(page), pieces);
  assert.deepEqual(await page.evaluate(() => window.photoURLs), []);
  await page.reload();
  await board(page).waitFor();
  assert.deepEqual(await order(page), pieces);
});

test('desktop mouse drag, outside drop, keyboard selection, completion and reshuffle', async t => {
  const { page } = await open(t, { options: { viewport: { width: 1280, height: 720 } } });
  await assertFit(page, 900 / 720);
  const original = await order(page);
  assert.notDeepEqual(original, identity);
  const first = await center(cells(page).first());
  const last = await center(cells(page).last());

  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(last.x, last.y, { steps: 5 });
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  assert.equal(await cells(page).last().evaluate(cell => cell.classList.contains('drop-target')), true);
  await page.mouse.up();
  const dragged = withSwap(original, 0, 8);
  assert.deepEqual(await order(page), dragged);
  assert.equal(await page.locator('#drag-preview').isVisible(), false);

  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(2, 2);
  await page.mouse.up();
  assert.deepEqual(await order(page), dragged);
  assert.equal(await cells(page).filter({ visible: true }).count(), 9);

  await cells(page).first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await cells(page).nth(1).evaluate(cell => document.activeElement === cell
    && getComputedStyle(cell).outlineStyle === 'solid'), true);
  await page.keyboard.press('Enter');
  assert.equal(await cells(page).nth(1).getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await cells(page).nth(1).getAttribute('aria-pressed'), 'false');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  assert.deepEqual(await order(page), withSwap(dragged, 1, 4));

  await solve(page);
  assert.equal(await page.locator('.cell[tabindex="0"]').count(), 0);
  assert.deepEqual(await board(page).evaluate(node => [
    getComputedStyle(node).animationName, getComputedStyle(node.querySelector('button')).boxShadow,
  ]), ['none', 'none']);
  await reorder(page).click();
  const shuffled = await order(page);
  assert.deepEqual([...shuffled].sort(), identity);
  assert.notDeepEqual(shuffled, identity);
  assert.equal(await page.getByText('Solved!', { exact: true }).count(), 0);
});

test('mobile touch drag, cancel, outside drop, tapping, and scrolling outside the board', async t => {
  const { page, context } = await open(t, { options: mobile });
  await assertFit(page, 900 / 720);
  const cdp = await context.newCDPSession(page);
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  const original = await order(page);
  const first = await center(cells(page).first());
  const last = await center(cells(page).last());
  await touch('touchStart', first);
  await touch('touchMove', last);
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  await touch('touchCancel');
  assert.equal(await page.locator('#drag-preview').isVisible(), false);
  assert.deepEqual(await order(page), original);

  await touch('touchStart', first);
  await touch('touchMove', { x: 2, y: 2 });
  await touch('touchEnd');
  assert.deepEqual(await order(page), original);

  await touch('touchStart', first);
  await touch('touchMove', last);
  await touch('touchEnd');
  const dragged = withSwap(original, 0, 8);
  assert.deepEqual(await order(page), dragged);
  assert.equal(await page.evaluate(() => scrollY), 0);

  await cells(page).nth(2).tap();
  assert.equal(await cells(page).nth(2).getAttribute('aria-pressed'), 'true');
  await cells(page).nth(6).tap();
  assert.deepEqual(await order(page), withSwap(dragged, 2, 6));

  await page.setViewportSize({ width: 320, height: 480 });
  await assertFit(page, 900 / 720);
  await page.setViewportSize({ width: 740, height: 360 });
  await assertFit(page, 900 / 720);
  await page.locator('main').evaluate(main => { main.style.marginBottom = '700px'; });
  await touch('touchStart', { x: 2, y: 300 });
  await touch('touchMove', { x: 2, y: 130 });
  await touch('touchEnd');
  await page.waitForFunction(() => scrollY > 0);
});

test('mobile native capture and file selection reconstruct EXIF portrait and landscape fixtures', async t => {
  const { page } = await open(t, {
    options: mobile,
    init: () => {
      navigator.mediaDevices.getUserMedia = () => { throw new Error('Native capture used the webcam API'); };
    },
  });
  const landscape = await fixture(page, 405, 273);
  const portrait = await fixture(page, 405, 273, 'jpeg', true);
  const chooser = page.waitForEvent('filechooser');
  await camera(page).tap();
  const native = await chooser;
  assert.equal(await native.element().getAttribute('capture'), 'environment');
  await native.setFiles(portrait);
  await page.waitForFunction(() => document.querySelector('#picture').width === 273);
  await assertFit(page, 273 / 405);
  const rotated = [6, 3, 0, 7, 4, 1, 8, 5, 2];
  await assertColors(page, (await order(page)).map(piece => rotated[piece]));
  await solve(page);
  await assertColors(page, rotated);

  const filePicker = page.waitForEvent('filechooser');
  await choose(page).tap();
  const file = await filePicker;
  assert.equal(await file.element().getAttribute('capture'), null);
  await file.setFiles([]);
  assert.deepEqual(await order(page), identity);
  await chooseFile(page, choose(page), landscape);
  await assertFit(page, 405 / 273);
  const pieces = await order(page);
  assert.notDeepEqual(pieces, identity);
  await assertColors(page, pieces);
  await solve(page);
  assert.equal(await picture(page).evaluate(canvas => canvas.toDataURL()), 'data:image/png;base64,' + landscape.buffer.toString('base64'));

  const urls = await page.evaluate(() => window.photoURLs);
  assert.deepEqual(urls.map(([method]) => method), ['createObjectURL', 'revokeObjectURL', 'createObjectURL', 'revokeObjectURL']);
  assert.equal(urls[0][1], urls[1][1]);
  assert.equal(urls[2][1], urls[3][1]);
  await page.reload();
  await board(page).waitFor();
  await assertFit(page, 900 / 720);
});

test('mobile panorama keeps nine touch targets and reconstructs the full photo at its original aspect ratio', async t => {
  const { page, context } = await open(t, { options: { ...mobile, viewport: { width: 390, height: 740 } } });
  await chooseFile(page, choose(page), await fixture(page, 6000, 1000, 'jpeg'));
  assert.equal(await page.getByRole('alert').textContent(), '');
  await assertFit(page);
  const original = await order(page);
  assert.notDeepEqual(original, identity);
  await assertColors(page, original);

  const cdp = await context.newCDPSession(page);
  const first = await cells(page).first().boundingBox();
  const last = await cells(page).last().boundingBox();
  const start = { x: Math.round(first.x + first.width / 2), y: Math.ceil(first.y + 4) };
  const end = { x: Math.round(last.x + last.width / 2), y: Math.floor(last.y + last.height - 4) };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
  const ghost = await page.locator('#drag-preview').boundingBox();
  assert.ok(ghost && Math.abs(ghost.width - 6 * ghost.height) < 1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.deepEqual(await order(page), withSwap(original, 0, 8));

  await page.touchscreen.tap(start.x, start.y);
  await page.touchscreen.tap(end.x, end.y);
  assert.deepEqual(await order(page), original);

  await solve(page);
  const { top, bottom, width, height, boardHeight } = await picture(page).evaluate(canvas => {
    const { width, height } = canvas.getBoundingClientRect();
    const context = canvas.getContext('2d');
    const column = context.getImageData(Math.floor(canvas.width / 2), 0, 1, canvas.height).data;
    const rows = Array.from({ length: canvas.height }, (_, row) => row).filter(row => column[row * 4 + 3] > 0);
    return {
      top: rows[0] * height / canvas.height,
      bottom: (rows.at(-1) + 1) * height / canvas.height,
      width, height, boardHeight: canvas.parentElement.getBoundingClientRect().height,
    };
  });
  assert.ok(Math.abs(width - 6 * (bottom - top)) < 3, 'The completed photo retains its 6:1 aspect ratio');
  assert.ok(Math.abs((height - bottom) - top) < 1, 'The completed photo is vertically centered');
  assert.ok(bottom - top < boardHeight, 'The solved photo fits inside the touch grid');
  await assertColors(page, identity, { top: top / height, height: (bottom - top) / height });

  await page.setViewportSize({ width: 1024, height: 740 });
  await assertFit(page, 6);
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#picture');
    return canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3] === 255;
  });
  await assertColors(page, identity);
});

test('invalid and oversized files preserve the board, and large valid images use a bounded canvas', async t => {
  const { page } = await open(t);
  const original = await order(page);
  const unchanged = await picture(page).evaluate(node => node.toDataURL());
  const small = await fixture(page, 90, 120);
  const oversized = Buffer.from(small.buffer);
  oversized.writeUInt32BE(8000, 16);
  oversized.writeUInt32BE(8000, 20);
  for (const [buffer, message] of [
    [Buffer.from('not an image'), /Choose a JPEG/],
    [oversized, /too large/],
    [small.buffer.subarray(0, 33), /could not be opened/],
  ]) {
    await chooseFile(page, choose(page), { name: 'fixture.png', mimeType: 'image/png', buffer });
    assert.match(await page.getByRole('alert').textContent(), message);
    assert.deepEqual(await order(page), original);
    assert.equal(await picture(page).evaluate(node => node.toDataURL()), unchanged);
  }
  await page.evaluate(() => {
    const input = document.querySelector('#photo-file');
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(24 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  });
  assert.match(await page.getByRole('alert').textContent(), /over 24 MB/);
  assert.deepEqual(await page.evaluate(() => window.photoURLs.map(([method]) => method)), ['createObjectURL', 'revokeObjectURL']);

  await chooseFile(page, choose(page), await fixture(page, 3001, 1901, 'webp'));
  assert.equal(await page.getByRole('alert').textContent(), '');
  await assertFit(page, 3001 / 1901);
  assert.deepEqual(await picture(page).evaluate(canvas => [canvas.width, canvas.height]), [1536, 975]);
  await assertColors(page, await order(page));
});

test('desktop camera takes a frame and closes active or late tracks on capture, cancel, and pagehide', async t => {
  const { page } = await open(t, {
    init: () => {
      window.streams = [];
      window.requests = [];
      navigator.mediaDevices.getUserMedia = async constraints => {
        window.requests.push(constraints);
        const source = document.createElement('canvas');
        source.width = 320;
        source.height = 240;
        const stream = source.captureStream();
        const context = source.getContext('2d');
        context.fillStyle = '#992266';
        context.fillRect(0, 0, source.width, source.height);
        window.streams.push(stream);
        if (window.holdCamera) await new Promise(resolve => { window.releaseCamera = resolve; });
        return stream;
      };
    },
  });
  assert.deepEqual(await page.evaluate(() => window.requests), []);
  const take = page.getByRole('button', { name: 'Take photo' });
  const dialog = page.getByRole('dialog');
  const original = await order(page);
  await camera(page).click();
  await take.waitFor();
  await page.waitForFunction(() => !document.querySelector('#take-photo').disabled);
  assert.equal(await dialog.isVisible(), true);
  assert.equal(await page.evaluate(() => window.requests[0].audio), false);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), false);
  assert.deepEqual(await order(page), original);
  assert.equal(await page.evaluate(() => window.streams[0].getVideoTracks()[0].readyState), 'ended');

  await camera(page).click();
  await take.click();
  assert.equal(await dialog.isVisible(), false);
  assert.notDeepEqual(await order(page), original);
  assert.equal(await page.evaluate(() => window.streams[1].getVideoTracks()[0].readyState), 'ended');
  await assertFit(page, 320 / 240);
  assert.deepEqual(await picture(page).evaluate(canvas => [canvas.width, canvas.height]), [321, 240]);
  const pixel = await picture(page).evaluate(canvas =>
    Array.from(canvas.getContext('2d').getImageData(20, 20, 1, 1).data));
  // Video paths can round color channels differently across platforms.
  assert.ok(pixel.every((value, channel) => Math.abs(value - [153, 34, 102, 255][channel]) < 5));
  const captured = await picture(page).evaluate(canvas => canvas.toDataURL());

  await camera(page).click();
  await page.waitForFunction(() => !document.querySelector('#take-photo').disabled);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await page.evaluate(() => window.streams[2].getVideoTracks()[0].readyState), 'ended');

  await page.evaluate(() => { window.holdCamera = true; });
  await camera(page).click();
  await page.waitForFunction(() => window.releaseCamera);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => window.releaseCamera());
  await page.waitForFunction(() => window.streams[3].getVideoTracks()[0].readyState === 'ended');
  assert.equal(await picture(page).evaluate(canvas => canvas.toDataURL()), captured);
});

test('camera denial and unavailable camera produce actionable feedback and keep the puzzle playable', async t => {
  const { page } = await open(t, {
    init: () => {
      window.cameraCalls = 0;
      navigator.mediaDevices.getUserMedia = () => {
        window.cameraCalls++;
        return Promise.reject(new DOMException('Denied by browser', 'NotAllowedError'));
      };
    },
  });
  assert.equal(await page.evaluate(() => window.cameraCalls), 0);
  const original = await order(page);
  await camera(page).click();
  assert.equal(await page.getByRole('dialog').isVisible(), false);
  assert.match(await page.getByRole('alert').textContent(), /access was blocked.*choose a photo/);
  assert.deepEqual(await order(page), original);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = undefined; });
  await camera(page).click();
  assert.match(await page.getByRole('alert').textContent(), /unavailable.*Choose a photo/);
  await cells(page).first().click();
  await cells(page).last().click();
  assert.deepEqual(await order(page), withSwap(original, 0, 8));
});
