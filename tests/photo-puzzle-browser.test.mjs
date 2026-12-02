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
const sample = page => page.getByRole('button', { name: 'Use sample', exact: true });
const banner = page => page.locator('#status.status');
const confetti = page => page.locator('#confetti span');
const highlighted = page => page.locator('.cell.just-correct').evaluateAll(buttons =>
  buttons.map(button => Number(button.dataset.position)));
const pixels = page => picture(page).evaluate(canvas => canvas.toDataURL());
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

async function open(t, { options, init, unavailable = [] } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', ...options });
  const unexpected = [];
  const assets = ['', 'style.css', 'app.mjs', 'puzzle.mjs', 'photo.mjs', 'progress.mjs', 'sample.webp'];
  t.after(async () => {
    await context.close();
    assert.deepEqual(unexpected, []);
  });
  context.on('page', page => {
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => unexpected.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) {
        unexpected.push(message.text());
      }
    });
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
  await context.addInitScript(unavailable => {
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
    window.storageAccess = [];
    for (const key of unavailable) {
      Object.defineProperty(window, key, {
        get() {
          window.storageAccess.push(key);
          throw new Error('Attempted to access ' + key);
        },
      });
    }
    window.puzzleSave = async update => {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('sandbox-photo-puzzle', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      try {
        return await new Promise((resolve, reject) => {
          const transaction = database.transaction('progress', update ? 'readwrite' : 'readonly');
          const store = transaction.objectStore('progress');
          const request = store.get('active');
          request.onsuccess = () => { if (update) store.put(update(request.result), 'active'); };
          transaction.oncomplete = () => resolve(request.result);
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        database.close();
      }
    };
  }, unavailable);
  const page = await context.newPage();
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
  for (const button of await page.locator('header button:visible, .cell').all()) {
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

async function fixture(page, width, height, { subtype = 'png', rotate = false, transparent = [] } = {}) {
  const encoded = await page.evaluate(({ width, height, palette, subtype, transparent }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    palette.forEach((color, index) => {
      if (transparent.includes(index)) return;
      const column = index % 3;
      const row = Math.floor(index / 3);
      const x = Math.round(column * width / 3);
      const y = Math.round(row * height / 3);
      context.fillStyle = 'rgb(' + color.join(',') + ')';
      context.fillRect(x, y, Math.round((column + 1) * width / 3) - x, Math.round((row + 1) * height / 3) - y);
    });
    return canvas.toDataURL('image/' + subtype, .95).split(',')[1];
  }, { width, height, palette, subtype, transparent });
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
  await page.waitForFunction(() => !document.querySelector('#choose').disabled, null, { polling: 25 });
}

async function solve(page, activate = cell => cell.click()) {
  const pieces = await order(page);
  for (const index of identity) {
    const from = pieces.indexOf(index);
    if (from === index) continue;
    await activate(cells(page).nth(index));
    await activate(cells(page).nth(from));
    [pieces[index], pieces[from]] = [pieces[from], pieces[index]];
  }
  assert.deepEqual(await order(page), identity);
  await assertBanner(page);
}

async function assertBanner(page, previousBoard) {
  assert.equal(await banner(page).textContent(), 'おめでとう！');
  assert.equal(await banner(page).getAttribute('lang'), 'ja');
  assert.equal(await banner(page).getAttribute('role'), 'status');
  const box = await banner(page).boundingBox();
  const puzzle = await board(page).boundingBox();
  const controls = await page.locator('header .controls').boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
  assert.ok(box.y + box.height <= puzzle.y, 'The message is above the photo');
  assert.ok(controls.y + controls.height <= box.y || controls.x + controls.width <= box.x,
    'The message is clear of the controls');
  if (previousBoard) assert.deepEqual(puzzle, previousBoard);
}

function trackSwaps() {
  // Step the app's animation clock explicitly and record what each canvas frame actually draws.
  let now = performance.now();
  let id = 0;
  const frames = new Map();
  performance.now = () => now;
  window.requestAnimationFrame = callback => {
    frames.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = id => frames.delete(id);
  window.stepSwaps = elapsed => {
    now += elapsed;
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(now);
    return frames.size;
  };
  const context = CanvasRenderingContext2D.prototype;
  const { clearRect, drawImage } = context;
  context.clearRect = function (...args) {
    if (this.canvas.id === 'picture') window.drawnPieces = [];
    clearRect.apply(this, args);
  };
  context.drawImage = function (source, ...args) {
    if (args.length === 8 && this.canvas.id === 'drag-preview') {
      const [sx, sy, sw, sh] = args;
      window.draggedPiece = Math.round(sx / sw) + 3 * Math.round(sy / sh);
    } else if (args.length === 8 && this.canvas.id === 'picture') {
      const [sx, sy, sw, sh, dx, dy, dw, dh] = args;
      const w = this.canvas.width / 3;
      const h = this.canvas.height / 3;
      window.drawnPieces.push({
        piece: Math.round(sx / sw) + 3 * Math.round(sy / sh),
        x: (dx - (w - dw) / 2) / w,
        y: (dy - (h - dh) / 2) / h,
      });
    }
    drawImage.call(this, source, ...args);
  };
}

const stepSwaps = (page, ms) => page.evaluate(ms => window.stepSwaps(ms), ms);

async function clickSwap(page, first, second) {
  await cells(page).nth(first).click();
  await cells(page).nth(second).click();
}

async function piecePositions(page, pieces) {
  const drawn = await page.evaluate(() => window.drawnPieces);
  assert.equal(drawn.length, 9);
  assert.deepEqual(drawn.map(({ piece }) => piece).sort(), identity, 'Every image crop is drawn exactly once');
  return pieces.map(piece => {
    const { x, y } = drawn.find(item => item.piece === piece);
    return [x, y];
  });
}

async function waitForSave(page, pieces, ratio = null) {
  await page.waitForFunction(async ({ pieces, ratio }) => {
    const saved = await window.puzzleSave();
    return saved?.ratio === ratio && saved.order.every((piece, index) => piece === pieces[index]);
  }, { pieces, ratio }, { polling: 25 });
}

async function holdNextEncode(page) {
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...options) {
      HTMLCanvasElement.prototype.toBlob = encode;
      encode.call(this, blob => { window.releaseEncode = () => callback(blob); }, ...options);
    };
  });
}

async function reloadPuzzle(page) {
  await page.reload();
  await board(page).waitFor();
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
    unavailable: ['localStorage', 'sessionStorage', 'indexedDB', 'caches'],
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
  assert.deepEqual(await page.evaluate(() => window.storageAccess), []);
  assert.equal(await confetti(page).count(), 0);
  assert.deepEqual(await highlighted(page), []);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), pieces);
  assert.deepEqual(await page.evaluate(() => window.storageAccess), []);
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

  const previousBoard = await board(page).boundingBox();
  await solve(page);
  await assertBanner(page, previousBoard);
  assert.equal(await page.locator('.cell[tabindex="0"]').count(), 0);
  assert.deepEqual(await board(page).evaluate(node => [
    getComputedStyle(node.querySelector('#picture')).animationName,
    getComputedStyle(node.querySelector('#picture')).boxShadow,
    getComputedStyle(node.querySelector('button')).boxShadow,
  ]).then(([animation, glow, seams]) => [animation, glow !== 'none', seams]), ['none', true, 'none']);
  assert.equal(await banner(page).getAttribute('role'), 'status');
  assert.equal(await confetti(page).count(), 0);
  await reorder(page).click();
  const shuffled = await order(page);
  assert.deepEqual([...shuffled].sort(), identity);
  assert.notDeepEqual(shuffled, identity);
  assert.equal(await banner(page).count(), 0);
});

test('mobile touch drag, cancel, outside drop, tapping, and scrolling outside the board', async t => {
  const { page, context } = await open(t, {
    options: { ...mobile, reducedMotion: 'no-preference' }, init: trackSwaps,
  });
  await assertFit(page, 900 / 720);
  const cdp = await context.newCDPSession(page);
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  const original = await order(page);
  const first = await center(cells(page).first());
  const last = await center(cells(page).last());
  const target = { x: last.x + 15, y: last.y };
  await touch('touchStart', first);
  await touch('touchMove', last);
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  await touch('touchCancel');
  assert.equal(await page.locator('#drag-preview').isVisible(), false);
  assert.deepEqual(await order(page), original);
  assert.equal(await stepSwaps(page, 500), 0);

  await touch('touchStart', first);
  await touch('touchMove', { x: 2, y: 2 });
  await touch('touchEnd');
  assert.deepEqual(await order(page), original);
  assert.equal(await stepSwaps(page, 500), 0);

  await touch('touchStart', first);
  await touch('touchMove', target);
  const preview = await page.locator('#drag-preview').boundingBox();
  const bounds = await board(page).boundingBox();
  assert.equal(await page.evaluate(piece => window.drawnPieces.some(draw => draw.piece === piece), original[0]), false);
  await touch('touchEnd');
  const dragged = withSwap(original, 0, 8);
  assert.deepEqual(await order(page), dragged);
  assert.equal(await page.locator('#drag-preview').isVisible(), false);
  assert.equal(await page.evaluate(() => scrollY), 0);
  const [dragOrigin, displacedOrigin] = await piecePositions(page, [original[0], original[8]]);
  assert.ok(Math.abs(dragOrigin[0] - (preview.x - bounds.x) * 3 / bounds.width) < .01);
  assert.ok(Math.abs(dragOrigin[1] - (preview.y - bounds.y) * 3 / bounds.height) < .01);
  assert.deepEqual(displacedOrigin, [2, 2]);
  assert.equal(await stepSwaps(page, 64), 1);
  const [settling, displaced] = await piecePositions(page, [original[0], original[8]]);
  assert.ok(settling[0] < dragOrigin[0] && settling[0] > 2);
  assert.ok(settling[1] > dragOrigin[1] && settling[1] < 2);
  assert.ok(displaced.every(coordinate => coordinate > 0 && coordinate < 2));
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await piecePositions(page, [original[0], original[8]]), [[2, 2], [0, 0]]);

  await cells(page).nth(2).tap();
  assert.equal(await cells(page).nth(2).getAttribute('aria-pressed'), 'true');
  await cells(page).nth(6).tap();
  assert.deepEqual(await order(page), withSwap(dragged, 2, 6));
  assert.deepEqual(await piecePositions(page, [dragged[2], dragged[6]]), [[2, 0], [0, 2]]);
  assert.equal(await stepSwaps(page, 64), 1);
  for (const position of await piecePositions(page, [dragged[2], dragged[6]])) {
    assert.ok(position.every(coordinate => coordinate > 0 && coordinate < 2));
  }
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await piecePositions(page, [dragged[2], dragged[6]]), [[0, 2], [2, 0]]);

  await page.setViewportSize({ width: 320, height: 480 });
  await assertFit(page, 900 / 720);
  await page.setViewportSize({ width: 740, height: 360 });
  await assertFit(page, 900 / 720);
  await page.locator('main').evaluate(main => { main.style.marginBottom = '700px'; });
  await touch('touchStart', { x: 2, y: 300 });
  await touch('touchMove', { x: 2, y: 130 });
  await touch('touchEnd');
  await page.waitForFunction(() => scrollY > 0, null, { polling: 25 });
});

test('keyboard swaps animate across the board and rapid swaps retarget the same image crops', async t => {
  const { page } = await open(t, { options: { reducedMotion: 'no-preference' }, init: trackSwaps });
  const original = await order(page);
  const replacement = await fixture(page, 273, 405);
  const moving = [original[0], original[8], original[4]];
  await cells(page).first().focus();
  await page.keyboard.press('Enter');
  await cells(page).last().focus();
  await page.keyboard.press('Space');
  const firstSwap = withSwap(original, 0, 8);
  assert.deepEqual(await order(page), firstSwap);
  assert.deepEqual(await piecePositions(page, moving), [[0, 0], [2, 2], [1, 1]]);
  assert.equal(await stepSwaps(page, 50), 1);
  const midway = await piecePositions(page, moving);
  assert.ok(midway[0].every(coordinate => coordinate > 0 && coordinate < 2));
  assert.ok(midway[1].every(coordinate => coordinate > 0 && coordinate < 2));

  await cells(page).nth(8).press('Enter');
  await cells(page).nth(4).press('Space');
  const rapid = withSwap(firstSwap, 8, 4);
  assert.deepEqual(await order(page), rapid);
  assert.deepEqual(await piecePositions(page, moving), midway);
  await page.setViewportSize({ width: 740, height: 360 });
  await assertFit(page, 900 / 720);
  assert.deepEqual(await order(page), rapid);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await piecePositions(page, moving), [[1, 1], [0, 0], [2, 2]]);
  await waitForSave(page, rapid);

  await clickSwap(page, 2, 6);
  await reorder(page).click();
  const shuffled = await order(page);
  assert.notDeepEqual(shuffled, withSwap(rapid, 2, 6));
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), []);

  await clickSwap(page, 0, 8);
  const picker = page.waitForEvent('filechooser');
  await choose(page).click();
  await (await picker).setFiles(replacement);
  await page.waitForFunction(() => !document.querySelector('#choose').disabled, null, { polling: 25 });
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), []);
  await assertColors(page, await order(page));

  const beforeHide = await order(page);
  await clickSwap(page, 1, 7);
  const afterHide = withSwap(beforeHide, 1, 7);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), []);
  assert.deepEqual(await order(page), afterHide);
  await assertColors(page, afterHide);
  await waitForSave(page, afterHide, 273 / 405);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), afterHide);
  assert.deepEqual(await highlighted(page), []);
});

test('a rapid drag grabs the crop visible under the pointer during an exchange', async t => {
  const { page } = await open(t, { options: { reducedMotion: 'no-preference' }, init: trackSwaps });
  const start = await order(page);
  const first = await center(cells(page).first());
  const target = await center(cells(page).nth(4));

  await clickSwap(page, 0, 8);
  await stepSwaps(page, 12);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y);
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  assert.equal(await page.evaluate(() => window.draggedPiece), start[0]);
  assert.deepEqual(await page.evaluate(() => window.drawnPieces.map(({ piece }) => piece).sort()),
    identity.filter(piece => piece !== start[0]));
  await page.mouse.up();

  const exchanged = withSwap(withSwap(start, 0, 8), 8, 4);
  assert.deepEqual(await order(page), exchanged);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await piecePositions(page, [start[0], start[4], start[8]]), [[1, 1], [2, 2], [0, 0]]);
  await waitForSave(page, exchanged);
});

test('a rapid tap selects the visible crop and ignores a corner once it is empty', async t => {
  const { page } = await open(t, { options: { ...mobile, reducedMotion: 'no-preference' }, init: trackSwaps });
  const start = await order(page);
  const first = cells(page).first();
  const last = cells(page).last();

  await first.tap();
  await last.tap();
  const exchanged = withSwap(start, 0, 8);
  assert.deepEqual(await order(page), exchanged);

  await stepSwaps(page, 12);
  await first.tap();
  assert.equal(await last.getAttribute('aria-pressed'), 'true');
  assert.equal(await first.getAttribute('aria-pressed'), 'false');

  await stepSwaps(page, 38);
  await first.tap();
  assert.equal(await last.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await order(page), exchanged);

  await cells(page).nth(2).tap();
  const retargeted = withSwap(exchanged, 8, 2);
  assert.deepEqual(await order(page), retargeted);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await piecePositions(page, [start[0], start[2], start[8]]), [[2, 0], [2, 2], [0, 0]]);
  await waitForSave(page, retargeted);
});

test('rapid touch input hits visible crops through a transparent moving tile', async t => {
  const { page, context } = await open(t, {
    options: { ...mobile, reducedMotion: 'no-preference' }, init: trackSwaps,
  });
  const start = [8, 1, 0, 3, 4, 5, 6, 7, 2];
  await chooseFile(page, choose(page), await fixture(page, 270, 270, { transparent: [8] }));
  await waitForSave(page, await order(page), 1);
  await page.evaluate(order => window.puzzleSave(saved => ({ ...saved, order })), start);
  await reloadPuzzle(page);

  const first = cells(page).first();
  const last = cells(page).last();
  await first.tap();
  assert.equal(await first.getAttribute('aria-pressed'), 'true', 'A clear tile remains selectable in its cell');
  await last.tap();
  const exchanged = withSwap(start, 0, 8);
  assert.deepEqual(await order(page), exchanged);

  await stepSwaps(page, 12);
  await first.tap();
  assert.equal(await last.getAttribute('aria-pressed'), 'true', 'A clear moving tile can be selected over an empty cell');
  await first.tap();
  assert.equal(await last.getAttribute('aria-pressed'), 'false');

  const middle = cells(page).nth(4);
  await stepSwaps(page, 13);
  const { x, y, width, height } = await middle.boundingBox();
  const stationary = { x: Math.round(x + width / 4), y: Math.round(y + height / 4) };
  await page.touchscreen.tap(stationary.x, stationary.y);
  assert.equal(await middle.getAttribute('aria-pressed'), 'true', 'A stationary tile can be selected through the clear crop');
  await page.touchscreen.tap(stationary.x, stationary.y);
  assert.equal(await middle.getAttribute('aria-pressed'), 'false');

  await stepSwaps(page, 18);
  const point = await center(middle);
  const color = await picture(page).evaluate((canvas, { x, y }) => {
    const bounds = canvas.getBoundingClientRect();
    const pixelX = Math.floor((x - bounds.left) * canvas.width / bounds.width);
    const pixelY = Math.floor((y - bounds.top) * canvas.height / bounds.height);
    return Array.from(canvas.getContext('2d').getImageData(pixelX, pixelY, 1, 1).data);
  }, point);
  assert.deepEqual(color, [...palette[2], 255], 'The lower blue crop is visible at the crossing');
  await page.touchscreen.tap(point.x, point.y);
  assert.equal(await first.getAttribute('aria-pressed'), 'true', 'The tap selects the blue crop');
  await page.touchscreen.tap(point.x, point.y);
  assert.equal(await first.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await order(page), exchanged);

  const cdp = await context.newCDPSession(page);
  const target = await center(cells(page).nth(2));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [target] });
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  assert.equal(await page.evaluate(() => window.draggedPiece), 2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await stepSwaps(page, 210);
  const retargeted = withSwap(exchanged, 0, 2);
  assert.deepEqual(await order(page), retargeted);
  await waitForSave(page, retargeted, 1);
});

test('the selection outline follows a moving crop and tapping it again clears selection', async t => {
  const { page } = await open(t, { options: { ...mobile, reducedMotion: 'no-preference' }, init: trackSwaps });
  const start = await order(page);
  const first = cells(page).first();
  const last = cells(page).last();
  const outline = page.locator('#selection-outline');

  await first.tap();
  await last.tap();
  const exchanged = withSwap(start, 0, 8);
  await stepSwaps(page, 12);
  await last.tap();
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  assert.equal(await first.evaluate(cell => getComputedStyle(cell).outlineStyle), 'none');

  async function assertOutlineFollowsCrop() {
    const [[x, y]] = await piecePositions(page, [start[8]]);
    const photo = await picture(page).boundingBox();
    const box = await outline.boundingBox();
    assert.ok(box, 'The moving selection has a visible outline');
    assert.ok(Math.abs(box.x - (photo.x + x * photo.width / 3)) < 1);
    assert.ok(Math.abs(box.y - (photo.y + y * photo.height / 3)) < 1);
    assert.ok(Math.abs(box.width - photo.width / 3) < 1);
    assert.ok(Math.abs(box.height - photo.height / 3) < 1);
  }

  await assertOutlineFollowsCrop();
  // The opposite crops overlap midway. The outlined tile should still be the one a tap hits.
  await stepSwaps(page, 31);
  await assertOutlineFollowsCrop();
  const point = await center(outline);
  await page.touchscreen.tap(point.x, point.y);
  assert.equal(await first.getAttribute('aria-pressed'), 'false');
  assert.equal(await outline.isVisible(), false);
  assert.deepEqual(await order(page), exchanged);

  await page.touchscreen.tap(point.x, point.y);
  assert.equal(await first.getAttribute('aria-pressed'), 'true');
  assert.equal(await stepSwaps(page, 500), 0);
  assert.equal(await outline.isVisible(), false);
  assert.equal(await first.evaluate(cell => getComputedStyle(cell).outlineStyle), 'solid');
  await first.tap();
  assert.equal(await first.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(await order(page), exchanged);
  await waitForSave(page, exchanged);
});

test('canceling a rapid drag preserves the grabbed crop’s pending correctness feedback', async t => {
  const { page } = await open(t, { options: { reducedMotion: 'no-preference' }, init: trackSwaps });
  const start = [1, 2, 0, 4, 3, 5, 6, 7, 8];
  await waitForSave(page, await order(page));
  await page.evaluate(order => window.puzzleSave(saved => ({ ...saved, order })), start);
  await reloadPuzzle(page);
  const first = await center(cells(page).first());

  await clickSwap(page, 0, 2);
  assert.equal(await stepSwaps(page, 100), 1);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(2, 2);
  assert.equal(await page.locator('#drag-preview').isVisible(), true);
  assert.equal(await page.evaluate(() => window.draggedPiece), 0);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), []);
  await page.mouse.up();

  const exchanged = withSwap(start, 0, 2);
  assert.deepEqual(await order(page), exchanged);
  assert.equal(await page.locator('#drag-preview').isVisible(), false);
  assert.deepEqual(await piecePositions(page, [0, 1]), [[0, 0], [2, 0]]);
  assert.deepEqual(await highlighted(page), [0]);
  await page.locator('.cell.just-correct').waitFor({ state: 'detached' });
  await waitForSave(page, exchanged);
});

test('correctness feedback follows arrival, clears when moved, and is static with reduced motion', async t => {
  const { page } = await open(t, { options: { reducedMotion: 'no-preference' }, init: trackSwaps });
  const start = [1, 2, 0, 4, 3, 5, 6, 7, 8];
  assert.deepEqual(await highlighted(page), []);
  await waitForSave(page, await order(page));
  await page.evaluate(order => window.puzzleSave(saved => ({ ...saved, order })), start);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), start);
  assert.deepEqual(await highlighted(page), []);

  await clickSwap(page, 0, 2);
  assert.deepEqual(await order(page), withSwap(start, 0, 2));
  assert.equal(await stepSwaps(page, 80), 1);
  assert.deepEqual(await highlighted(page), []);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), [0]);
  assert.equal(await cells(page).first().evaluate(cell => getComputedStyle(cell, '::after').animationName), 'correct-piece');

  await clickSwap(page, 0, 7);
  assert.deepEqual(await highlighted(page), []);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), []);
  await clickSwap(page, 0, 7);
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), [0, 7]);
  await page.locator('.cell.just-correct').first().waitFor({ state: 'detached' });
  assert.deepEqual(await highlighted(page), []);

  await clickSwap(page, 3, 4);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('.cell[data-position="3"].just-correct'), null, { polling: 25 });
  assert.equal(await stepSwaps(page, 500), 0);
  assert.deepEqual(await highlighted(page), [3, 4]);
  await page.locator('.cell.just-correct').first().waitFor({ state: 'detached' });

  await clickSwap(page, 1, 2);
  assert.deepEqual(await order(page), identity);
  assert.equal(await stepSwaps(page, 0), 0);
  assert.deepEqual(await highlighted(page), [1, 2]);
  assert.deepEqual(await cells(page).nth(1).evaluate(cell => {
    const style = getComputedStyle(cell, '::after');
    return [style.animationName, style.opacity, style.borderTopWidth];
  }), ['none', '1', '3px']);
  await assertBanner(page);
  assert.equal(await confetti(page).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.drawnPieces), [], 'Solved photo is drawn as one image');
  await page.locator('.cell.just-correct').first().waitFor({ state: 'detached' });
});

test('mobile native capture and file selection reconstruct EXIF portrait and landscape fixtures', async t => {
  const { page } = await open(t, {
    options: mobile,
    init: () => {
      navigator.mediaDevices.getUserMedia = () => { throw new Error('Native capture used the webcam API'); };
    },
  });
  const landscape = await fixture(page, 405, 273);
  const portrait = await fixture(page, 405, 273, { subtype: 'jpeg', rotate: true });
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
  await waitForSave(page, identity, 405 / 273);
  await reloadPuzzle(page);
  await assertFit(page, 405 / 273);
  assert.deepEqual(await order(page), identity);
  assert.equal(await pixels(page), 'data:image/png;base64,' + landscape.buffer.toString('base64'));
  assert.equal(await banner(page).count(), 0);
});

test('portrait and landscape completion show falling confetti once per round and leave controls usable', async t => {
  const { page } = await open(t, {
    options: { ...mobile, reducedMotion: 'no-preference' },
    init: () => {
      window.confettiFalls = 0;
      document.addEventListener('animationstart', event => {
        if (event.animationName === 'confetti-fall' && event.target === event.target.parentElement.firstElementChild) {
          window.confettiFalls++;
        }
      });
    },
  });
  const solveRound = () => solve(page, cell => cell.press('Enter'));
  const assertFall = async count => {
    await page.waitForFunction(count => window.confettiFalls === count, count);
    assert.equal(await confetti(page).count(), 36);
    const { style, early, late, playTop, boardTop } = await confetti(page).first().evaluate(particle => {
      const style = getComputedStyle(particle);
      const [animation] = particle.getAnimations();
      const duration = animation.effect.getTiming().duration;
      const positionAt = fraction => {
        animation.currentTime = duration * fraction;
        const bounds = particle.getBoundingClientRect();
        const matrix = new DOMMatrixReadOnly(style.transform);
        return { y: bounds.y + bounds.height / 2, drift: matrix.m41, tilt: matrix.m12 };
      };
      return {
        style: [style.animationName, style.pointerEvents], early: positionAt(.1), late: positionAt(.65),
        playTop: particle.parentElement.getBoundingClientRect().top,
        boardTop: document.querySelector('#board').getBoundingClientRect().top,
      };
    });
    assert.deepEqual(style, ['confetti-fall', 'none']);
    assert.ok(early.y > playTop && early.y < boardTop, 'Confetti starts above the photo');
    assert.ok(late.y > boardTop && late.y > early.y + 50, 'Confetti falls across the photo');
    assert.notEqual(early.drift, late.drift);
    assert.notEqual(early.tilt, late.tilt);
    assert.equal(await confetti(page).evaluateAll(particles =>
      new Set(particles.map(particle => getComputedStyle(particle).backgroundColor)).size), 5);
    assert.ok(await confetti(page).evaluateAll(particles =>
      new Set(particles.map(particle => getComputedStyle(particle).animationDelay)).size > 1));
    assert.equal(await banner(page).evaluate(status => getComputedStyle(status).pointerEvents), 'none');
    assert.ok(await board(page).evaluate(node => node.classList.contains('solved')));
    assert.equal(await cells(page).first().evaluate(cell => getComputedStyle(cell).boxShadow), 'none');
  };

  const portrait = await board(page).boundingBox();
  await solveRound();
  await assertBanner(page, portrait);
  await assertFall(1);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await banner(page).waitFor({ state: 'detached' });
  assert.equal(await confetti(page).count(), 0);
  assert.equal(await page.evaluate(() => window.confettiFalls), 1);
  assert.deepEqual(await order(page), identity);

  await waitForSave(page, identity);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), identity);
  assert.equal(await banner(page).count(), 0);
  assert.equal(await confetti(page).count(), 0);
  assert.deepEqual(await highlighted(page), []);
  assert.equal(await page.evaluate(() => window.confettiFalls), 0);

  await page.setViewportSize({ width: 740, height: 360 });
  await assertFit(page, 900 / 720);
  await reorder(page).tap();
  const landscape = await board(page).boundingBox();
  await solveRound();
  await assertBanner(page, landscape);
  await assertFall(1);
  await reorder(page).tap();
  assert.equal(await confetti(page).count(), 0);
  assert.equal(await banner(page).count(), 0);

  await solveRound();
  await assertFall(2);
  const photo = await fixture(page, 273, 405);
  await chooseFile(page, choose(page), photo);
  assert.equal(await confetti(page).count(), 0);
  assert.equal(await banner(page).count(), 0);

  await solveRound();
  await assertFall(3);
  assert.equal(await pixels(page), 'data:image/png;base64,' + photo.buffer.toString('base64'));
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await confetti(page).count(), 0);
  assert.equal(await banner(page).count(), 0);
  assert.deepEqual(await highlighted(page), []);
  assert.deepEqual(await order(page), identity);
  assert.equal(await page.evaluate(() => window.confettiFalls), 3);

  await reorder(page).tap();
  await solveRound();
  await assertFall(4);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  assert.equal(await confetti(page).count(), 0);
  assert.equal(await banner(page).count(), 0);
});

test('mobile reload restores exact photo pixels, orientation and order, and Use sample removes the photo', async t => {
  const { page, context } = await open(t, { options: mobile });
  const portrait = await fixture(page, 3000, 1800, { subtype: 'jpeg', rotate: true });
  await chooseFile(page, choose(page), portrait);
  await assertFit(page, 1800 / 3000);
  const initial = await order(page);
  await cells(page).nth(0).tap();
  await cells(page).nth(8).tap();
  const moved = withSwap(initial, 0, 8);
  assert.deepEqual(await order(page), moved);
  await assertColors(page, moved.map(piece => [6, 3, 0, 7, 4, 1, 8, 5, 2][piece]));
  const original = await pixels(page);
  await waitForSave(page, moved, .6);
  const stored = await page.evaluate(async () => {
    const saved = await window.puzzleSave();
    const bytes = new Uint8Array(await saved.image.arrayBuffer());
    const header = new DataView(bytes.buffer);
    const chunks = [];
    for (let offset = 8; offset + 12 <= bytes.length; offset += header.getUint32(offset) + 12) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)));
    }
    return {
      keys: Object.keys(saved).sort(), version: saved.version, type: saved.image.type, size: saved.image.size,
      dimensions: [header.getUint32(16), header.getUint32(20)], exif: chunks.includes('eXIf'),
    };
  });
  assert.deepEqual(stored.keys, ['image', 'order', 'ratio', 'saveId', 'tab', 'version']);
  assert.equal(stored.version, 1);
  assert.equal(stored.type, 'image/png');
  assert.equal(stored.exif, false);
  assert.deepEqual(stored.dimensions, [922, 1536]);
  assert.ok(stored.size <= 10 * 1024 * 1024);

  const otherTab = await context.newPage();
  await otherTab.goto(preview.origin + project);
  await board(otherTab).waitFor();
  await assertFit(otherTab, 900 / 720);
  await otherTab.close();

  await cells(page).nth(2).tap();
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  assert.deepEqual(await order(page), moved);
  assert.equal(await pixels(page), original);
  await reloadPuzzle(page);
  await assertFit(page, .6);
  assert.deepEqual(await order(page), moved);
  assert.equal(await pixels(page), original);
  assert.equal(await page.locator('.cell[aria-pressed="true"]').count(), 0);

  await reorder(page).tap();
  const reshuffled = await order(page);
  assert.notDeepEqual(reshuffled, moved);
  await waitForSave(page, reshuffled, .6);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), reshuffled);

  // Force gallery mode in this very tab while a custom puzzle is still saved.
  await page.addInitScript(() => { window.__sandboxCapture = sessionStorage.getItem('test-gallery') === 'yes'; });
  await page.evaluate(() => sessionStorage.setItem('test-gallery', 'yes'));
  await reloadPuzzle(page);
  await assertFit(page, 900 / 720);
  assert.equal(await page.locator('main').evaluate(main => main.inert), true);
  assert.notEqual(await pixels(page), original);
  await page.evaluate(() => sessionStorage.removeItem('test-gallery'));
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), reshuffled);
  await assertFit(page, .6);

  await sample(page).tap();
  await page.waitForFunction(() => document.querySelector('#use-sample').hidden);
  assert.equal(await sample(page).count(), 0);
  await assertFit(page, 900 / 720);
  const sampleOrder = await order(page);
  await cells(page).nth(1).tap();
  await cells(page).nth(7).tap();
  const sampleMoved = withSwap(sampleOrder, 1, 7);
  await waitForSave(page, sampleMoved);
  assert.equal(await page.evaluate(async () => (await window.puzzleSave()).image), null);
  const samplePixels = await pixels(page);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), sampleMoved);
  assert.equal(await pixels(page), samplePixels);
});

test('a delayed photo save or restore cannot replace the newest photo and tile order', async t => {
  const { page } = await open(t);
  await holdNextEncode(page);
  await chooseFile(page, choose(page), await fixture(page, 405, 273));
  await page.waitForFunction(() => window.releaseEncode);
  await chooseFile(page, choose(page), await fixture(page, 273, 405));
  await reorder(page).click();
  const newer = await order(page);
  await waitForSave(page, newer, 273 / 405);
  await page.evaluate(() => window.releaseEncode());
  await waitForSave(page, newer, 273 / 405);

  await page.addInitScript(() => {
    const decode = Image.prototype.decode;
    Image.prototype.decode = async function () {
      if (this.src.startsWith('blob:')) {
        Image.prototype.decode = decode;
        await new Promise(resolve => { window.releaseRestore = resolve; });
      }
      return decode.call(this);
    };
  });
  await page.reload();
  await page.waitForFunction(() => window.releaseRestore);
  await chooseFile(page, choose(page), await fixture(page, 315, 270));
  await reorder(page).click();
  const newest = await order(page);
  await waitForSave(page, newest, 315 / 270);
  const newestPixels = await pixels(page);
  await page.evaluate(() => window.releaseRestore());
  await page.waitForFunction(() => window.photoURLs.filter(([method]) => method === 'revokeObjectURL').length === 2);
  assert.deepEqual(await order(page), newest);
  assert.equal(await pixels(page), newestPixels);
  // Let the next reload complete normally and verify the persisted winner as well.
  await page.reload();
  await page.waitForFunction(() => window.releaseRestore);
  await page.evaluate(() => window.releaseRestore());
  await board(page).waitFor();
  assert.deepEqual(await order(page), newest);
  assert.equal(await pixels(page), newestPixels);
});

test('an older photo encode in another tab cannot overwrite the newer round', async t => {
  const { context, page: older } = await open(t);
  await waitForSave(older, await order(older));
  await holdNextEncode(older);
  await chooseFile(older, choose(older), await fixture(older, 405, 273));
  await older.waitForFunction(() => window.releaseEncode);

  const newer = await context.newPage();
  await newer.goto(preview.origin + project);
  await board(newer).waitFor();
  await chooseFile(newer, choose(newer), await fixture(newer, 273, 405));
  const initial = await order(newer);
  await reorder(newer).click();
  const shuffled = await order(newer);
  assert.notDeepEqual(shuffled, initial);
  const expectedPhoto = await pixels(newer);
  await waitForSave(newer, shuffled, 273 / 405);

  await older.evaluate(async () => {
    window.releaseEncode();
    // Let the encode's promise callbacks queue any write before reading the shared store.
    await new Promise(resolve => setTimeout(resolve, 0));
    await window.puzzleSave();
  });
  await reloadPuzzle(newer);
  await assertFit(newer, 273 / 405);
  assert.deepEqual(await order(newer), shuffled);
  assert.equal(await pixels(newer), expectedPhoto);
});

test('corrupt saved progress and images fall back to a fresh playable sample', async t => {
  const { page } = await open(t);
  const initial = await order(page);
  await waitForSave(page, initial);
  await page.evaluate(() => window.puzzleSave(saved => ({ ...saved, order: Array(9).fill(0) })));
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), initial);
  await waitForSave(page, initial);

  await chooseFile(page, choose(page), await fixture(page, 273, 405));
  await waitForSave(page, await order(page), 273 / 405);
  await page.evaluate(async () => {
    const { image } = await window.puzzleSave();
    await window.puzzleSave(saved => ({ ...saved, image: image.slice(0, 24, 'image/png') }));
  });
  await reloadPuzzle(page);
  await assertFit(page, 900 / 720);
  assert.equal(await sample(page).count(), 0);
  await reorder(page).click();
  const fresh = await order(page);
  assert.notDeepEqual(fresh, identity);
  await waitForSave(page, fresh);
});

test('unavailable browser storage still allows choosing a photo and solving', async t => {
  const { page } = await open(t, { unavailable: ['indexedDB'] });
  assert.deepEqual(await page.evaluate(() => window.storageAccess), ['indexedDB']);
  await chooseFile(page, choose(page), await fixture(page, 273, 405));
  await solve(page);
  await assertColors(page, identity);
  await reloadPuzzle(page);
  await assertFit(page, 900 / 720);
  assert.equal(await banner(page).count(), 0);
});

test('mobile panorama keeps nine touch targets and reconstructs the full photo at its original aspect ratio', async t => {
  const { page, context } = await open(t, { options: { ...mobile, viewport: { width: 390, height: 740 } } });
  await chooseFile(page, choose(page), await fixture(page, 6000, 1000, { subtype: 'jpeg' }));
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

  await chooseFile(page, choose(page), await fixture(page, 3001, 1901, { subtype: 'webp' }));
  assert.equal(await page.getByRole('alert').textContent(), '');
  await assertFit(page, 3001 / 1901);
  assert.deepEqual(await picture(page).evaluate(canvas => [canvas.width, canvas.height]), [1536, 975]);
  const pieces = await order(page);
  await assertColors(page, pieces);
  await waitForSave(page, pieces, 3001 / 1901);
  await reloadPuzzle(page);
  await assertFit(page, 3001 / 1901);
  assert.deepEqual(await order(page), pieces);
  await assertColors(page, pieces);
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
  const capturedOrder = await order(page);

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
  await waitForSave(page, capturedOrder, 320 / 240);
  await reloadPuzzle(page);
  assert.deepEqual(await order(page), capturedOrder);
  assert.equal(await pixels(page), captured);
  assert.deepEqual(await page.evaluate(() => window.requests), []);
  assert.equal(await dialog.isVisible(), false);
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
