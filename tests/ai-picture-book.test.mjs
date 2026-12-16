import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from '../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../scripts/capture_screenshots.mjs';
import { prepare, portraitFile, stream } from '../scripts/ai-picture-book/sample.mjs';
import { effects, generateBook, loadModel, modelByteLimit, modelURL, parse, places, props } from '../projects/ai-picture-book/model.mjs';

test('real event model varies openings, actions and endings within the reading bounds', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  // Boundary draws of the shipped model, with no history or target length.
  for (const [draw, count] of [[4, 16], [1, 24]]) {
    const book = model.generate(stream(draw));
    assert.equal(book.pages.length, count);
    assert.match(book.pages.at(-1).line, /。$/u);
  }
  const openings = new Set(), actions = new Set(), endings = new Set(), texts = new Set();
  const lengths = new Set();
  const recent = [];
  let seed = 78;
  for (let i = 0; i < 64; i++) {
    const book = model.generate(() => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2 ** 32, recent);
    assert.ok(book.pages.length >= 16 && book.pages.length <= 24);
    lengths.add(book.pages.length);
    assert.match(book.pages.at(-1).line, /。$/u);
    assert.equal(new Set(book.pages.map(p => p.line)).size, book.pages.length);
    assert.ok(!recent.includes(book.titleId));
    recent.unshift(book.titleId);
    if (recent.length > 6) recent.pop();
    assert.match(book.title, /^[ぁ-んー]+$/u);
    assert.ok(book.pages[0].line.includes('$H'));
    for (const p of book.pages) {
      assert.equal(p.friend, book.friend);
      assert.match(p.line.replaceAll('$H', 'そら'), /^[ぁ-んー、。「」　…]{7,52}$/u);
      assert.ok(places.includes(p.place));
      assert.ok(p.effect === 'item' ? props.includes(p.prop) : effects.includes(p.effect));
    }
    openings.add(book.title);
    actions.add(book.pages.slice(1, -1).map(p => p.effect).join());
    endings.add(book.pages.at(-1).effect);
    texts.add(book.pages.map(p => p.line).join());
  }
  assert.ok(lengths.size >= 4 && [...lengths].some(n => n % 2));
  assert.ok(openings.size >= 20 && actions.size >= 20 && endings.size >= 6 && texts.size >= 55);
});

test('all v4 goals can finish and repeated goals have distinct event paths', async () => {
  const bytes = await readFile(modelURL);
  const model = loadModel(Uint8Array.from(bytes).buffer);
  const { goals } = JSON.parse(bytes.subarray(4));
  const routes = new Map();
  let retries = 0;
  for (let seed = 1; seed <= 1024; seed++) {
    const book = generateBook(model, [], stream(seed));
    assert.ok(book, 'failed seed ' + seed);
    assert.ok(book.pages.every(p => p.friend === book.friend && p.line.length <= 52));
    retries += book.attempts - 1;
    if (!routes.has(book.title)) routes.set(book.title, new Set());
    routes.get(book.title).add(book.pages.slice(2, -2).map(p => p.effect).join());
  }
  assert.equal(routes.size, goals.length);
  assert.ok([...routes.values()].every(paths => paths.size >= 2));
  assert.ok(retries < 10);
});

test('an existing sprout stays a sprout until the light returns', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const pages = seed => generateBook(model, [], stream(seed)).pages;
  // Cover every possible first move out of 種 with 光 reserved for the end.
  for (const seed of [7, 35, 148, 218, 281, 346, 413, 589, 1876]) {
    const story = pages(seed);
    assert.ok(story.slice(0, 2).every(p => p.effect === 'sprout'));
    assert.doesNotMatch(story.slice(2, 4).map(p => p.line).join(''), /たね|にょき|さきました/);
  }
  for (const seed of [346, 413]) {
    assert.match(pages(seed)[2].line, /めの　ために　みずを　くみに/);
  }
  const tulip = pages(281);
  assert.match(tulip[1].line, /さむくて/);
  assert.match(tulip[2].line, /となりの　はな/);
  assert.match(tulip.at(-2).line, /ひかりを　つちに/);
  assert.deepEqual(tulip.filter(p => /さいた|さきました/.test(p.line)), [tulip.at(-1)]);
  assert.match(tulip.at(-1).line, /ちゅうりっぷ/);
  // A seed discovered later in a different story can still bloom.
  assert.ok(pages(1).some(p => p.line.includes('ぱっと　はなが　さきました')));
});

test('watering turns a seed into a sprout for reminders and every onward route', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const [seed, effect, words] of [
    [5, 'sprout', /めの　さきで/], [31, 'sprout', /めの　そばで/],
    [124, 'oak', /ちかくの　りんご/], [129, 'sprout', /めが　ゆびさす/],
    [193, 'item', /となりの　はな/], [871, 'sprout', /めが　つぶやいた/],
    [1274, 'item', /ぱんくず/], [1440, 'item', /めの　そばで　すず/],
  ]) {
    const { pages } = generateBook(model, [], stream(seed));
    const i = pages.findIndex(p => p.line.includes('たねが　めを　だしました'));
    assert.ok(i > 0 && pages[i].effect === 'sprout');
    if (seed === 871) {
      assert.match(pages[i + 1].line, /おもいました/);
      assert.equal(pages[i + 1].effect, 'sprout');
    }
    const next = pages[i + (seed === 871 ? 2 : 1)];
    assert.equal(next.effect, effect);
    assert.match(next.line, words);
    assert.doesNotMatch(pages.slice(i + 1, i + 3).map(p => p.line).join(''), /たね/);
  }
  // The apple ending needs seeds still available to plant.
  const apple = generateBook(model, [], stream(90));
  assert.match(apple.pages.at(-2).line, /りんごの　たね/);
  assert.ok(apple.pages.every(p => p.effect !== 'sprout'));
});

test('the old friend predates the search and the chick needs the kite before it can fly', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const seed of [64, 302]) {
    const { title, pages } = generateBook(model, [], stream(seed));
    assert.equal(title, 'はるのやくそく');
    assert.match(pages[1].line, /きょねんの　ともだち/);
    assert.doesNotMatch(pages.map(p => p.line).join(''), /たねの　うえに　つち|にょき|まっしろな　きが　できました/);
    assert.equal(pages.at(-3).effect, 'oak');
    assert.match(pages.at(-1).line, /きも　おぼえて/);
  }
  for (const seed of [77, 718, 997]) {
    const { title, pages } = generateBook(model, [], stream(seed));
    assert.equal(title, 'やまへのみち');
    assert.match(pages[1].line, /はねが　まだ　ちいさい/);
    assert.ok(pages.slice(0, 2).every(p => p.effect === 'chick'));
    assert.ok(pages.slice(0, -2).every(p => p.effect !== 'bird' && !/とりの　とぶ|ちゃくち|はねを　かすよ/.test(p.line)));
    assert.equal(pages.at(-2).prop, 'たこ');
    assert.equal(pages.at(-1).effect, 'bird');
    assert.match(pages.at(-1).line, /じぶんの　はねで　とべました/);
  }
});

test('the sky changes on the lights-out and morning pages and persists afterward', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const seed of [8, 9, 47]) {
    const { pages } = generateBook(model, [], stream(seed));
    const i = pages.findIndex(p => p.line.includes('まちが　ねしずまると'));
    assert.ok(i > 0 && !pages[i - 1].night);
    assert.ok(pages[i].night && pages[i + 1].night);
    assert.equal(pages[i + 1].effect, 'sleep');
  }
  for (const seed of [9, 130]) {
    const { pages } = generateBook(model, [], stream(seed));
    const i = pages.findIndex(p => p.line.includes('ある　あさ　りんご'));
    assert.ok(i > 0 && pages[i - 1].night);
    assert.ok(pages.slice(i).every(p => !p.night));
  }
});

test('the village can tell time without a clock, even on a route that used to chime', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const seed of [10, 58, 367, 381]) {
    const { title, pages } = generateBook(model, [], stream(seed));
    assert.equal(title, 'とけいのないむら');
    assert.ok(pages.every(p => p.effect !== 'clock' && p.effect !== 'town' && p.place !== 'えき'));
    assert.ok(pages.slice(1).every(p => !/とけい|どけい|いちじを/.test(p.line)));
    assert.equal(pages.at(-2).effect, 'shadow');
    assert.ok(pages.slice(-2).every(p => p.place === 'まち' && !p.night && !p.raining));
  }
  const tower = generateBook(model, [], stream(36));
  assert.equal(tower.title, 'あおいとけいだい');
  assert.equal(tower.pages[0].effect, 'clock');
  assert.ok(tower.pages.slice(-2).every(p => p.night && !p.raining));
});

test('resolution requirements override the previous motif and weather on both pages', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const [seed, title, place, night, rain] of [
    [214, 'ゆきのくにのいろ', 'ゆきやま', false, false],
    [17, 'あひるのとけい', 'おか', false, false],
    [13, 'よるにもさくはな', 'はなばたけ', true, false],
    [11, 'かえるのおむかえ', 'おか', false, true],
  ]) {
    const book = generateBook(model, [], stream(seed));
    assert.equal(book.title, title);
    if (seed === 214) {
      assert.equal(book.pages.at(-3).raining, true);
      assert.ok(book.pages.slice(-2).every(p => p.prop === 'はな'));
    }
    for (const page of book.pages.slice(-2)) {
      assert.deepEqual([page.place, page.night, page.raining], [place, night, rain], title);
    }
  }
});

test('the shipped Japanese vocabulary uses natural wording and marks continuations', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  for (const [seed, wording] of [
    [143, 'げたを　かわかしました。'], [43, 'おおきな　おかあさんが'],
    [10, 'はらうと…'], [55, 'まつと…'],
  ]) {
    const { pages } = generateBook(model, [], stream(seed));
    assert.ok(pages.some(p => p.line.includes(wording)), wording);
  }
});

test('sampling retries an invalid proposal, then fails closed after five attempts', () => {
  let calls = 0;
  const model = { generate: () => ++calls === 2 ? { title: 'ほし' } : null };
  assert.deepEqual(generateBook(model, []), { attempts: 2, title: 'ほし' });
  assert.equal(generateBook(model, []), null);
  assert.equal(calls, 7);
});

test('reject malformed, unsafe, unsupported, repeated and incomplete output', () => {
  assert.throws(() => loadModel(new ArrayBuffer(24)));
  assert.throws(() => loadModel(new ArrayBuffer(modelByteLimit + 1)));
  const fields = [{ words: ['!おさんぽ', '@もり', '+くま'] },
    ...Array.from({ length: 24 }, (_, i) => ({
      words: ['$Hと' + 'あ'.repeat(i + 4), '。', 'run:はな', i === 2 ? '@おか' : '=', 'left'],
    }))];
  assert.equal(parse(fields).pages.at(-1).place, 'おか');
  assert.equal(parse(fields.slice(0, 17)).pages.length, 16);
  assert.equal(parse(fields.slice(0, 16)), null);
  assert.equal(parse([...fields, { words: ['まだつづきます', '。', 'run:はな', '=', 'left'] }]), null);
  assert.equal(parse(fields.slice(1)), null);
  for (const [row, col, bad] of [[0, 0, '!<b>'], [0, 1, '@?'], [0, 2, '+?'], [1, 0, 'なまえがないよ'],
    [2, 0, '<script>'], [2, 0, '$Xがいるよ'], [2, 0, '「とじてない'], [2, 0, 'あ'.repeat(53)],
    [2, 0, fields[1].words[0]], [2, 2, 'run:unknown'], [2, 3, '@?'], [24, 1, '…']]) {
    const copy = structuredClone(fields);
    copy[row].words[col] = bad;
    assert.equal(parse(copy), null, bad);
  }
});

let browser, preview;
const root = '/sandbox/projects/ai-picture-book/';
before(async () => {
  preview = await previewServer('.');
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await preview?.close();
});

async function open(t, init, model) {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 412, height: 820 } });
  page.setDefaultTimeout(5000);
  const errors = [], paths = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', () => errors.push('WebSocket'));
  await page.context().route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const file = url.pathname.slice(root.length);
    if (url.origin !== preview.origin || !url.pathname.startsWith(root) || url.search
        || !['', 'app.mjs', 'shelf.mjs', 'portrait.mjs', 'character.mjs', 'art.mjs', 'style.css',
          'limits.mjs', 'model.mjs', 'worker.mjs', 'story-v4.bin', 'narration.mjs'].includes(file) || req.method() !== 'GET') {
      errors.push('unexpected network request');
      return route.abort();
    }
    paths.push(file);
    if (model && file === 'story-v4.bin') return model(route);
    if (file === 'worker.mjs') {
      // Fix only the worker's random stream, still running the real trained weights.
      const response = await route.fetch();
      return route.fulfill({ response, body:
        'let seed=78; Math.random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32;\n' + await response.text() });
    }
    return route.continue();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  if (init) await page.addInitScript(init);
  await page.goto(preview.origin + root);
  return { page, paths };
}

async function fits(page, width, height, count) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(n => document.querySelectorAll('article').length === n, count);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  const pic = await page.locator('article img').first().boundingBox();
  const text = await page.locator('article p').first().boundingBox();
  assert.ok(pic.width > 220 && pic.height > 140 && text.y >= pic.y + pic.height - 1);
  for (const button of await page.locator('#narration button:visible').all()) {
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
  }
}

function speechFixture() {
  const local = { lang: 'ja-JP', localService: true };
  const voices = [{ lang: 'ja-JP', localService: false, default: true },
    { lang: 'ja' }, { lang: 'en-US', localService: true }, local];
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  const speech = window.speech = {
    voices, log: [], violations: [], current: null,
    getVoices() { return this.voices; },
    speak(u) {
      if (this.current) this.violations.push('overlap');
      if (u.voice !== local || u.lang !== 'ja-JP' || !(u.rate > .5 && u.rate < 1)) this.violations.push('voice');
      if (this.broken) throw Error();
      this.log.push(u.text);
      // Keep copies to simulate events already queued before cancellation.
      this.current = { end: u.onend, error: u.onerror };
    },
    cancel() {
      if (this.current) {
        this.late = this.current;
        this.current = null;
        this.late.error();
      }
    },
    finish() {
      const done = this.current;
      this.current = null;
      done.end();
      done.end();
      done.error();
    },
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech });
}

async function speechState(page) {
  const { log, playing, violations } = await page.evaluate(() =>
    ({ log: speech.log, playing: !!speech.current, violations: speech.violations }));
  assert.deepEqual(violations, []);
  return [log, playing];
}

test('only a gesture narrates a new book, pause retains progress and turns or exit cancel stale speech', async t => {
  const { page } = await open(t, speechFixture);
  await prepare(page);
  await page.click('#make');
  await page.click('#next');
  const count = await page.getAttribute('progress', 'max');
  const second = await page.textContent('article p');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.clock.install();
  await page.getByRole('button', { name: 'よみきかせ' }).click();
  await page.click('#narrate');
  assert.deepEqual(await speechState(page), [[second], false]);
  await page.getByRole('button', { name: 'つづきから' }).click();
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[second, second], true]);
  await page.evaluate(() => {
    speech.finish();
    document.querySelector('#narrate').click();
  });
  await page.clock.fastForward(31000);
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  await page.click('#narrate');
  const third = await page.textContent('article p');
  assert.equal(await page.textContent('#position'), '3 / ' + count);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await speechState(page), [[second, second, third], false]);
  await page.click('#narrate');
  await page.click('#stop');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'narrate');
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[second, second, third, second], false]);
  await page.click('#narrate');
  await page.click('#library');
  assert.equal((await speechState(page))[1], false);
  await page.click('#resume');
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  assert.equal(await page.textContent('#narrate'), 'よみきかせ');
  await page.click('#narrate');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.ok(await page.isHidden('#reader'));
  assert.deepEqual(await speechState(page), [[second, second, third, second, second, second], false]);
});

test('saved books narrate both sides in order through rotation and an odd last page, then replay', async t => {
  const { page, paths } = await open(t, speechFixture);
  const lines = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(r => document.querySelector('#preview').toBlob(r, 'image/jpeg'));
    const texts = Array.from({ length: 21 }, (_, i) => 'ほし'.repeat(i + 1));
    await shelf.store({ title: 'かず', pages: texts.map(text => ({ text, image })) });
    await shelf.store({ title: 'よる', pages: [{ text: 'おやすみ', image }] });
    return texts;
  });
  await page.click('#library');
  await page.getByRole('button', { name: 'かず', exact: true }).click();
  await fits(page, 820, 412, 2);
  await page.click('#next');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.clock.install();
  await page.click('#narrate');
  for (let index = 2; index < lines.length; index++) {
    assert.deepEqual(await speechState(page), [lines.slice(2, index + 1), true]);
    assert.equal(await page.textContent('article[aria-current=page] p'), lines[index]);
    if (index === 2) await fits(page, 820, 412, 2);
    if (index === 3) {
      assert.equal(await page.textContent('#position'), '3–4 / 21');
      await fits(page, 320, 640, 1);
      assert.equal(await page.textContent('#position'), '4 / 21');
      await fits(page, 1280, 720, 2);
    }
    await page.evaluate(() => speech.finish());
    await page.clock.fastForward(1000);
  }
  assert.equal(await page.textContent('#position'), '21 / 21');
  assert.ok(await page.isDisabled('#next'));
  assert.equal(await page.locator('article').count(), 1);
  await page.clock.fastForward(60000);
  assert.deepEqual(await speechState(page), [lines.slice(2), false]);
  await page.getByRole('button', { name: 'もういちど', exact: true }).click();
  assert.equal(await page.textContent('#position'), '1–2 / 21');
  await page.evaluate(() => {
    speech.finish();
    document.querySelector('#next').click();
  });
  await page.clock.fastForward(2000);
  assert.deepEqual(await speechState(page), [[...lines.slice(2), lines[0]], false]);
  await page.click('#narrate');
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  assert.equal(await page.textContent('#narrate'), 'つづきから');
  assert.equal((await speechState(page))[1], false);
  await page.click('#narrate');
  await page.click('#library');
  await page.getByRole('button', { name: 'よる', exact: true }).click();
  await page.waitForSelector('#reader');
  assert.equal(await page.textContent('#position'), '1 / 1');
  assert.equal((await speechState(page))[1], false);
  await page.click('#narrate');
  await page.evaluate(() => { speech.late.end(); speech.late.error(); });
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[...lines.slice(2), lines[0], lines[2], lines[2], 'おやすみ'], true]);
  await page.evaluate(() => speech.finish());
  assert.equal(await page.textContent('#speech-status'), 'おしまい');
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('no API, remote or missing voices, thrown, failed and stalled speech leave manual reading usable', async t => {
  const { page } = await open(t, speechFixture);
  await prepare(page);
  await page.click('#make');
  await page.waitForSelector('article img');
  const count = await page.getAttribute('progress', 'max');
  await page.clock.install();
  const first = await page.textContent('article p');
  await page.evaluate(() => { delete window.speechSynthesis; });
  await page.click('#narrate');
  assert.ok(await page.textContent('#speech-status'));
  await page.evaluate(() => {
    window.speechSynthesis = speech;
    speech.local = speech.voices.pop();
  });
  await page.click('#narrate');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.evaluate(() => { speech.voices.push(speech.local); speech.broken = true; });
  await page.click('#narrate');
  await page.evaluate(() => { speech.broken = false; });
  await page.click('#narrate');
  await page.evaluate(() => speech.current.error());
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#narrate');
  await page.clock.fastForward(31000);
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#narrate');
  await page.evaluate(() => { speech.voices.pop(); speech.finish(); });
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[first, first, first], false]);
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#next');
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  assert.equal(await page.textContent('#speech-status'), '');
});

async function snapshot(page) {
  await page.waitForSelector('article img');
  return page.evaluate(async () => {
    const image = document.querySelector('article img');
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 720;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const bytes = canvas.getContext('2d').getImageData(0, 0, 960, 720).data;
    return [document.querySelector('article p').textContent,
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]];
  });
}

test('local portrait, literal name, turns, rotation, atomic save, reload without inference and deletion', async t => {
  const { page, paths } = await open(t);
  assert.ok(await page.isDisabled('#make'));
  const name = '<b>そら</b>';
  const before = await page.locator('#preview').evaluate(canvas => canvas.toDataURL());
  await prepare(page, name);
  assert.ok(await page.locator('#preview').evaluate((canvas, prev) => canvas.toDataURL() !== prev, before));
  await page.click('#make');
  await page.waitForSelector('article img');
  assert.ok(await page.isHidden('#name'));
  assert.equal(await page.locator('article b').count(), 0);
  const first = await snapshot(page);
  assert.ok(first[0].includes(name));
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  await fits(page, 390, 800, 1);
  const count = Number(await page.getAttribute('progress', 'max'));
  assert.ok(count >= 16 && count <= 24);
  assert.equal(await page.getAttribute('progress', 'value'), String(count));
  const session = await page.context().newCDPSession(page);
  const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [{ x: 320, y: 285 }]);
  await touch('touchMove', [{ x: 60, y: 290 }]);
  await touch('touchEnd', []);
  await session.detach();
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  await page.keyboard.press('ArrowRight');
  await fits(page, 820, 412, 2);
  assert.equal(await page.textContent('#position'), '3–4 / ' + count);
  for (let i = 4; i < count; i += 2) await page.keyboard.press('ArrowRight');
  assert.ok(await page.isDisabled('#next'));
  assert.equal(await page.textContent('#position'), (count % 2 ? count : (count - 1) + '–' + count) + ' / ' + count);
  await fits(page, 1280, 720, count % 2 || 2);
  await page.click('#prev');
  await page.click('#save');
  await page.getByText('ほぞんずみ').waitFor();
  assert.equal(paths.filter(path => path === 'story-v4.bin').length, 1);
  const savedKeys = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const [cover] = await shelf.list();
    const book = await shelf.read(cover.id);
    return [Object.keys(cover).sort(), Object.keys(book).sort(),
      ...book.pages.map(p => [...Object.keys(p).sort(), p.image.type])];
  });
  assert.deepEqual(savedKeys, [['id', 'image', 'title'], ['pages', 'title'],
    ...Array(count).fill(['alt', 'image', 'text', 'image/jpeg'])]);
  paths.length = 0;
  await page.reload();
  await page.click('#library');
  await page.click('.cover');
  assert.deepEqual(await snapshot(page), first);
  assert.ok(await page.isDisabled('#save'));
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v4.bin'));
  await page.click('#library');
  page.once('dialog', d => d.dismiss());
  await page.click('.remove');
  page.once('dialog', d => d.accept());
  await page.click('.remove');
  await page.getByText('まだ えほんが ないよ').waitFor();
});

test('camera follows a gesture and stops on capture, cancel, late permission and page exit', async t => {
  const { page } = await open(t, () => {
    window.tracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = window.cameraFrame;
      const stream = canvas.captureStream();
      window.tracks.push(...stream.getTracks());
      canvas.getContext('2d').fillRect(0, 0, 5, 5);
      if (window.delay) await new Promise(resolve => { window.release = resolve; });
      return stream;
    };
  });
  const file = await portraitFile(page);
  await page.evaluate(async bytes => {
    const frame = window.cameraFrame = document.createElement('canvas');
    frame.width = frame.height = 384;
    const bitmap = await createImageBitmap(new Blob([bytes]));
    frame.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
  }, new Uint8Array(file.buffer));
  const states = () => page.evaluate(() => tracks.map(t => t.readyState));
  assert.deepEqual(await states(), []);
  await page.click('#take');
  await page.click('#snap');
  await page.click('#use');
  assert.deepEqual(await states(), ['ended']);
  await page.fill('#name', 'そら');
  assert.ok(await page.isEnabled('#make'));
  await page.click('#take');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.delay = true; });
  await page.click('#take');
  await page.click('#dismiss');
  await page.evaluate(() => { window.release(); window.delay = false; });
  assert.deepEqual(await states(), ['ended', 'ended', 'ended']);
  await page.click('#take');
  await page.waitForSelector('#snap:enabled');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.equal((await states()).at(-1), 'ended');
  assert.ok(await page.isDisabled('#make'));
});

test('corrupt weights fail closed, retry generates, quota and blocked shelf preserve reading', async t => {
  let bad = true;
  const { page } = await open(t, null, route => bad ? route.fulfill({ body: 'bad model' }) : route.continue());
  await prepare(page);
  await page.click('#make');
  await page.waitForSelector('#error:not(:empty)');
  assert.equal(await page.locator('article').count(), 0);
  bad = false;
  await page.click('#make');
  await page.waitForSelector('#save');
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = function () { if (this.name === 'covers') this.transaction.abort(); };
  });
  await page.click('#save');
  await page.getByText('ほぞん できませんでした。').waitFor();
  assert.ok(await page.isEnabled('#save'));
  await page.click('#again');
  await page.waitForSelector('#reader');
  await page.evaluate(() => {
    indexedDB.open = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  await page.click('#library');
  await page.getByText('ほんだなを ひらけませんでした。').waitFor();
});

test('cancel and timeout both terminate a stalled worker', async t => {
  const { page } = await open(t, () => {
    window.stops = 0;
    window.Worker = class {
      postMessage() {}
      terminate() { window.stops++; }
    };
    const timer = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 15000) window.expire = fn;
      return timer(fn, ms, ...args);
    };
  });
  await prepare(page);
  await page.click('#make');
  await page.click('#cancel');
  await page.click('#make');
  await page.evaluate(() => window.expire());
  assert.equal(await page.evaluate(() => window.stops), 2);
  assert.ok(await page.isEnabled('#make'));
  assert.ok(await page.textContent('#error'));
});

test('cancelling during encoding discards the late JPEG and a failed encoder allows retry', async t => {
  const { page } = await open(t);
  await prepare(page);
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    window.calls = 0;
    HTMLCanvasElement.prototype.toBlob = function (done, ...args) {
      if (++window.calls === 2) encode.call(this, image => { window.release = () => done(image); }, ...args);
      else if (window.calls > 2) done(null);
      else encode.call(this, done, ...args);
    };
  });
  await page.click('#make');
  await page.waitForFunction(() => window.release);
  assert.equal(await page.getAttribute('progress', 'value'), '1');
  await page.click('#cancel');
  await page.evaluate(() => window.release());
  assert.equal(await page.evaluate(() => window.calls), 2);
  assert.ok(await page.isHidden('#reader'));
  assert.equal(await page.textContent('#error'), '');
  await page.click('#make');
  await page.waitForSelector('#error:not(:empty)');
  assert.ok(await page.isEnabled('#make'));
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
});

test('shelf rejects excess pages, image bytes and per-book totals without leaving a cover', async t => {
  const { page } = await open(t);
  const rejected = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const results = [];
    for (const [count, size] of [[25, 1], [6, shelf.pageLimit + 1], [24, shelf.pageLimit]]) {
      const image = new Blob([new Uint8Array(size)], { type: 'image/jpeg' });
      const pages = Array(count).fill({ text: 'はな', image });
      results.push(await shelf.store({ title: 'そら', pages }).then(() => false, () => true));
    }
    return [...results, (await shelf.list()).length];
  });
  assert.deepEqual(rejected, [true, true, true, 0]);
});

test('gallery is inert, deterministic and never consults a camera, model or player storage', async t => {
  const { page, paths } = await open(t, () => {
    window.__sandboxCapture = true;
    window.access = [];
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB', 'Worker', 'speechSynthesis', 'SpeechSynthesisUtterance']) {
      Object.defineProperty(window, key, { get() { window.access.push(key); } });
    }
    navigator.mediaDevices.getUserMedia = () => window.access.push('camera');
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  const images = () => page.evaluate(() => Array.from(document.querySelectorAll('article canvas'), c => c.toDataURL()));
  const original = await images();
  assert.equal(original.length, 2);
  assert.ok(await page.evaluate(() => document.body.inert));
  assert.ok(await page.isHidden('#narrate'));
  assert.deepEqual(await page.evaluate(() => window.access), []);
  await page.reload();
  assert.ok((await images()).every((img, i) => img === original[i]));
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('concurrent saves respect the shelf limit and a deleted slot can be reused', async t => {
  const { page } = await open(t);
  const result = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg', .3));
    const book = { title: 'そら', pages: Array(6).fill({ text: 'そら', image }) };
    const writes = await Promise.all(Array.from({ length: shelf.bookLimit + 1 }, () => shelf.store(book)));
    const items = await shelf.list();
    await shelf.remove(items[0].id);
    return [writes.filter(Boolean).length, items.length, await shelf.store(book), (await shelf.list()).length];
  });
  assert.deepEqual(result, [12, 12, true, 12]);
});

async function narrateAll(page, lines) {
  await page.clock.install();
  await page.click('#narrate');
  for (const text of lines) {
    assert.equal(await page.textContent('article[aria-current=page] p'), text);
    await page.evaluate(() => speech.finish());
    await page.clock.fastForward(1000);
  }
  await page.clock.fastForward(30000);
  assert.deepEqual(await speechState(page), [lines, false]);
  assert.equal(await page.textContent('#speech-status'), 'おしまい');
  assert.ok(await page.isDisabled('#next'));
}

test('a full shelf lets the reader free space and explicitly save the same illustrated book', async t => {
  const { page, paths } = await open(t, speechFixture);
  const limit = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg', .3));
    const pages = Array(6).fill({ text: 'もり', image });
    await Promise.all(Array.from({ length: shelf.bookLimit }, (_, i) => shelf.store({ title: 'もり' + i, pages })));
    return shelf.bookLimit;
  });
  async function readAll() {
    const pages = [await snapshot(page)];
    while (await page.isEnabled('#next')) {
      assert.ok(pages.length < 24);
      await page.click('#next');
      pages.push(await snapshot(page));
    }
    return pages;
  }
  await prepare(page);
  await page.click('#make');
  const original = await readAll();
  const title = await page.textContent('#reader h1');
  paths.length = 0;
  await page.click('#save');
  await page.getByText('ほんだなが いっぱいです。').waitFor();
  await page.click('#library');
  page.once('dialog', d => d.accept());
  await page.locator('.remove').first().click();
  await page.waitForFunction(n => document.querySelectorAll('.cover').length === n, limit - 1);
  await page.getByRole('button', { name: 'えほんに もどる' }).click();
  assert.equal(await page.textContent('#position'), original.length + ' / ' + original.length);
  assert.deepEqual(await snapshot(page), original.at(-1));
  const remaining = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    return (await shelf.list()).map(item => item.title);
  });
  assert.equal(remaining.length, limit - 1);
  assert.ok(!remaining.includes(title));
  await page.click('#save');
  await page.getByText('ほぞんずみ').waitFor();
  await page.click('#library');
  assert.ok(await page.isHidden('#resume'));
  await page.reload();
  await page.click('#library');
  await page.getByRole('button', { name: title, exact: true }).click();
  assert.deepEqual(await readAll(), original);
  await page.click('#library');
  await page.getByRole('button', { name: title, exact: true }).click();
  await narrateAll(page, original.map(([line]) => line));
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v4.bin'));
});

test('denied camera, bad file and canceled decode allow local recovery', async t => {
  const { page } = await open(t, () => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await page.click('#take');
  await page.waitForSelector('#error:not(:empty)');
  await page.locator('#file').setInputFiles({ buffer: Buffer.from('bad'), name: 'bad.jpg', mimeType: 'image/jpeg' });
  await page.waitForSelector('#error:not(:empty)');
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = () => new Promise(resolve => {
      window.createImageBitmap = decode;
      window.resume = () => resolve({ close() { window.released = true; } });
    });
  });
  await page.locator('#file').setInputFiles({ buffer: Buffer.from('late'), name: 'late.png', mimeType: 'image/png' });
  await page.click('#dismiss');
  await page.evaluate(() => window.resume());
  assert.ok(await page.evaluate(() => window.released));
  await prepare(page);
  assert.ok(await page.isEnabled('#make'));
});

test('the night tower hides its hands until two stars light the tips and move', async t => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const { pages } = generateBook(model, [], stream(36));
  const scenes = [pages[1], ...pages.slice(-2)];
  assert.deepEqual(scenes.map(p => p.effect), ['darkClock', 'starClock', 'starClockLater']);
  assert.ok(scenes.every(p => p.place === 'まち' && p.night && !p.raining));
  const { page } = await open(t);
  const views = await page.evaluate(async scenes => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function matches(x, y, rgb) {
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      return rgb.every((v, i) => Math.abs(pixel[i] - v) < 17);
    }
    const cream = [255, 243, 207], gold = [255, 187, 41];
    return scenes.map((scene, i) => {
      paint(canvas, scene, null, [1, 16, 17][i]);
      // Probe the rim, the dial center and both hands at 10:10 and 10:15.
      return [matches(481, 232, cream), matches(481, 296, [57, 59, 109]),
        matches(455, 278, gold) && matches(472, 290, cream),
        matches(518, 274, gold) && matches(500, 285, cream),
        matches(524, 296, gold) && matches(502, 296, cream)];
    });
  }, scenes);
  assert.deepEqual(views, [
    [true, true, false, false, false],
    [true, false, true, true, false],
    [true, false, true, false, true],
  ]);
});

test('the ordinary tower reads one and the blue tower hides its hands until the stars arrive', async t => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const clocks = [11, 24, 46].map(seed => {
    const clock = generateBook(model, [], stream(seed)).pages.find(p => p.line.includes('いちじを'));
    assert.equal(clock.effect, 'clock');
    return clock;
  });
  const { title, pages } = generateBook(model, [], stream(1153));
  assert.equal(title, 'あおいとけいだい');
  assert.equal(pages[1].effect, 'darkClock');
  assert.deepEqual(pages.slice(-2).map(p => p.effect), ['starClock', 'starClockLater']);
  const { page } = await open(t);
  const result = await page.evaluate(async ({ clocks, pages }) => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // The dial center is (481, 221). Check the hands along the 12 and 1
    // o'clock radii, their relative lengths, and the formerly wrong quadrant.
    function ink(x, y) {
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      return Math.max(r, g, b) < 110;
    }
    function readsOne(scene, i = 0) {
      paint(canvas, scene, null, i);
      return ink(481, 199) && ink(488, 208) && !ink(492, 201) && !ink(496, 225);
    }
    return {
      ordinary: clocks.every(scene => readsOne(scene)),
      // The opening dial is a positive control. Page 3 used to repeat it.
      blueTower: pages.flatMap((scene, i) => readsOne(scene, i) ? [i + 1] : []),
    };
  }, { clocks, pages });
  assert.deepEqual(result, { ordinary: true, blueTower: [1] });
  assert.ok(pages.slice(2, -2).every(p => p.effect !== 'clock' && !p.line.includes('いちじを')));
});

test('the blue flower stays visible in and above the water', async t => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const flowers = [24, 945, 3399].map(seed => {
    const { title, pages } = generateBook(model, [], stream(seed));
    assert.equal(title, 'あおいかおり');
    assert.ok(pages.every(p => !/ももいろ|すきとおった　はな/.test(p.line)));
    assert.ok(pages.slice(-3).every(p => p.prop === 'あおいはな'));
    assert.equal(pages.at(-1).effect, 'stream');
    return pages.slice(-3);
  });
  const { page } = await open(t);
  const blue = await page.evaluate(async flowers => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function bluePixels(y, height) {
      const pixels = ctx.getImageData(416, y, 128, height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = pixels.subarray(i, i + 3);
        if (b > 185 && b > g + 65 && b > r + 100) count++;
      }
      return count;
    }
    return flowers.every(pages => pages.every((scene, i) => {
      paint(canvas, scene);
      return i < 2 ? bluePixels(185, 340) > 3000
        : bluePixels(490, 132) > 3000 && bluePixels(645, 75) > 1200;
    }));
  }, flowers);
  assert.ok(blue);
});

test('the shipped stories keep counts, colors and subjects across consecutive pages', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const pages = seed => generateBook(model, [], stream(seed)).pages;
  const singles = Array.from({ length: 64 }, (_, i) => pages(i + 1)).flat()
    .filter(p => p.line.includes('たねが　ひとつ'));
  assert.equal(singles.length, 9);
  for (const p of singles) {
    assert.equal(p.seedCount, 1);
    assert.equal(p.effect, p.line.includes('このは') ? 'leafSeed' : 'hangingSeed');
  }
  assert.equal(pages(1)[15].seedCount, 1);
  const apple = pages(68);
  assert.match(apple[6].line, /おほしさま.*たねが　いつつ/);
  assert.deepEqual(apple.slice(6, 9).map(p => p.seedCount), [5, 5, 1]);
  const tree = pages(9);
  assert.match(tree[15].line, /えだの　あいだに　ふたつの　あかい　み/);
  assert.equal(tree[14].prop, 'りんご');
  assert.ok(tree.slice(15).every(p => p.effect === 'fruitPair'));
  for (const [seed, index, words, effect] of [
    [7, 15, /しろい　とり/, 'whiteBird'], [44, 13, /ぎんいろの　き/, 'silverOak'],
  ]) {
    const pair = pages(seed).slice(index, index + 2);
    assert.match(pair[0].line, words);
    assert.deepEqual(pair.map(p => p.effect), [effect, effect]);
  }
  assert.equal(pages(475).find(p => p.line.includes('まっしろな　き')).effect, 'snowOak');
  assert.deepEqual(pages(14).slice(11, 13).map(p => p.effect), ['treeShadow', 'oak']);
  const glasses = pages(19);
  assert.match(glasses[0].line, /かけた　めがね/);
  assert.equal(glasses[0].prop, null);
  assert.ok(glasses.every(p => p.glasses));
  assert.equal(pages(1)[3].prop, 'かがみ');
});

test('counted objects, colors, tree silhouette and worn glasses reach the canvas', async t => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const scenes = [[1, 15], [10, 14], [68, 7], [9, 16], [7, 16], [44, 14], [14, 12], [19, 1]]
    .concat([[5, 11], [5, 12], [31, 17], [31, 18], [871, 7], [69, 8]])
    .map(([seed, n]) => [generateBook(model, [], stream(seed)).pages[n - 1], n - 1]);
  const { page } = await open(t);
  const result = await page.evaluate(async scenes => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const draw = i => paint(canvas, scenes[i][0], null, scenes[i][1]);
    // Allow for the paper grain. Probe the foreground independently of the cue names.
    function pixels(x, y, width, height, rgb) {
      const data = ctx.getImageData(x, y, width, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (rgb.every((v, j) => Math.abs(data[i + j] - v) < 17)) count++;
      }
      return count;
    }
    const grain = [150, 88, 44], red = [231, 74, 49], navy = [37, 71, 88];
    const singles = [0, 1].every(i => {
      draw(i);
      const area = pixels(400, 495, 160, 90, grain);
      return area > 800 && area < 1300;
    });
    draw(2);
    const star = [[480, 462], [524, 494], [507, 545], [453, 545], [436, 494]]
      .every(([x, y]) => pixels(x - 12, y - 12, 24, 24, grain) > 300)
      && pixels(470, 498, 20, 20, grain) === 0;
    draw(3);
    const fruit = [442, 536].every(x => pixels(x - 25, 170, 50, 50, red) > 1800)
      && [381, 597].every(x => pixels(x - 15, 170, 30, 50, [121, 83, 62]) > 550);
    draw(4);
    const bird = pixels(465, 123, 65, 65, [255, 255, 255]) > 2000;
    draw(5);
    const silver = pixels(400, 105, 180, 130, [185, 201, 218]) > 16000;
    draw(6);
    const shade = [68, 57, 81];
    const tree = pixels(470, 480, 20, 40, shade) > 650 && pixels(375, 570, 210, 55, shade) > 9500;
    draw(7);
    const glasses = [275, 345].every(x => pixels(x - 15, 324, 30, 10, navy) > 100);
    const sprouts = [8, 9, 10, 11, 12].every(i => {
      draw(i);
      return pixels(485, 460, 40, 40, [108, 173, 88]) > 900 && pixels(420, 520, 130, 35, grain) === 0;
    });
    draw(13);
    const seeds = pixels(420, 520, 130, 50, grain) > 3000;
    return { singles, star, fruit, bird, silver, tree, glasses, sprouts, seeds };
  }, scenes);
  assert.deepEqual(result, { singles: true, star: true, fruit: true, bird: true, silver: true, tree: true, glasses: true,
    sprouts: true, seeds: true });
});

test('three ants cross the branch and only the last leap puts two carp in the sky', async t => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  function spreads(seed) {
    const { pages } = generateBook(model, [], stream(seed));
    return [0, 1, pages.length - 2, pages.length - 1].map(i => [pages[i], i]);
  }
  const ants = spreads(70), carp = spreads(69);
  assert.match(ants[0][0].line, /さんびきの　あり/);
  assert.match(carp[2][0].line, /こいの　かたちの　たこ/);
  assert.match(carp[3][0].line, /そらに　にひき/);
  const { page } = await open(t);
  const result = await page.evaluate(async ({ ants, carp }) => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const ink = [66, 47, 50];
    function pixels(x, y, width, height, color) {
      const data = ctx.getImageData(x, y, width, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (color.every((v, j) => Math.abs(data[i + j] - v) <= 14)) count++;
      }
      return count;
    }
    const crossing = ants.map(([scene, i]) => {
      paint(canvas, scene, null, i);
      // Count separate silhouettes along the entire bank, including the bridge.
      const bodies = [];
      for (let x = 0; x < canvas.width; x += 4) {
        if (pixels(x, 630, 4, 36, ink) < 20) continue;
        if (!bodies.length || x - bodies.at(-1) > 8) bodies.push(x);
        else bodies[bodies.length - 1] = x;
      }
      return [bodies.length, bodies[0] > 500, pixels(400, 678, 160, 8, [151, 83, 44]) > 1000];
    });
    const flight = carp.map(([scene, i]) => {
      paint(canvas, scene, null, i);
      // The kite has a blue body, forked tail and eye. Locate the real
      // carp by its orange fin at the pond or in the sky above it.
      const kite = pixels(408, 66, 180, 110, [23, 97, 173]) > 7000
        && pixels(350, 82, 65, 110, [33, 172, 189]) > 2000
        && pixels(531, 89, 22, 22, ink) > 200;
      const fin = [255, 148, 57];
      const pond = pixels(380, 440, 210, 270, fin);
      const sky = pixels(380, 170, 210, 180, fin);
      // Bound the total area to one set of fins and reject the old school of red fish.
      const single = pond + sky > 2000 && pond + sky < 2500;
      const extraFish = pixels(0, 0, 960, 180, [231, 74, 49]) > 1000;
      return [kite, single && !extraFish, sky > 1500];
    });
    return { crossing, flight };
  }, { ants, carp });
  assert.deepEqual(result.crossing, [[3, false, false], [3, false, false], [3, false, true], [3, true, true]]);
  assert.deepEqual(result.flight, [[false, true, false], [false, true, false], [true, true, false], [true, true, true]]);
});

test('all scene cues render distinctly on a fixed stage and fit the saved JPEG limit', async t => {
  const { page } = await open(t);
  const result = await page.evaluate(async ({ places, props, effects }) => {
    const { paint, sample } = await import('./art.mjs');
    const { pageLimit } = await import('./shelf.mjs');
    const canvas = document.createElement('canvas');
    const hashes = new Set();
    const scenes = [
      ...places.map(place => ({ place })),
      ...props.map(prop => ({ prop, effect: 'item' })),
      ...effects.filter(effect => effect !== 'clear').map(effect => ({ effect, prop: 'りんご' })),
    ];
    for (const scene of scenes) {
      paint(canvas, { ...sample, ...scene });
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
      if (!blob || blob.size > pageLimit) return scene;
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      hashes.add(String(new Uint8Array(hash)));
    }
    return hashes.size === scenes.length;
  }, { places, props, effects });
  assert.equal(result, true);
});

test('legacy shelf records open, narrate unchanged and delete without the generator', async t => {
  const { page, paths } = await open(t, speechFixture);
  await page.evaluate(async () => {
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg'));
    const title = 'そらと うさぎ';
    const pages = ['そらは　うさぎに　あいました。', 'おはよう。', 'どうぞ。', 'ありがとう。', 'またね。', 'おやすみ。']
      .map(text => ({ image, text, alt: 'もりの そらと うさぎ' }));
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('sandbox-picture-books', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('books').add({ title, pages }, 'old');
        req.result.createObjectStore('covers').add({ title, image, id: 'old' }, 'old');
      };
      req.onerror = reject;
      req.onsuccess = () => { req.result.close(); resolve(); };
    });
  });
  await page.click('#library');
  await page.click('.cover');
  assert.equal(await page.textContent('article p'), 'そらは　うさぎに　あいました。');
  assert.equal(await page.getAttribute('article img', 'alt'), 'もりの そらと うさぎ');
  await narrateAll(page, ['そらは　うさぎに　あいました。', 'おはよう。', 'どうぞ。', 'ありがとう。', 'またね。', 'おやすみ。']);
  await page.click('#library');
  page.once('dialog', dialog => dialog.accept());
  await page.click('.remove');
  await page.getByText('まだ えほんが ないよ').waitFor();
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('changing the portrait changes the illustration but preserves the seeded story', async t => {
  const { page } = await open(t);
  async function firstPage(index) {
    await prepare(page, 'そら', index);
    await page.click('#make');
    const [text, pixels] = await snapshot(page);
    return { title: await page.textContent('#reader h1'), text, pixels };
  }
  const bob = await firstPage(0);
  await page.reload(); // Clear recent titles so the worker repeats the same draw.
  const curls = await firstPage(2);
  assert.equal(bob.title, curls.title);
  assert.equal(bob.text, curls.text);
  assert.notDeepEqual(bob.pixels, curls.pixels);
});

test('repeat books vary even with the same seed and send only recent token IDs', async t => {
  const { page } = await open(t, () => {
    window.starts = [];
    window.Worker = class extends Worker {
      postMessage(...args) {
        window.starts.push(structuredClone(args));
        super.postMessage(...args);
      }
    };
  });
  await prepare(page);
  const titles = new Set();
  for (let i = 0; i < 3; i++) {
    await page.click(i ? '#again' : '#make');
    await page.waitForSelector('article img');
    titles.add(await page.textContent('#reader h1'));
  }
  assert.equal(titles.size, 3);
  const messages = await page.evaluate(() => window.starts);
  assert.ok(messages.every(args => args.length === 1 && Array.isArray(args[0])));
  const starts = messages.map(([ids]) => ids);
  assert.deepEqual(starts.map(ids => ids.length), [0, 1, 2]);
  assert.ok(starts.flat().every(Number.isInteger));
  assert.deepEqual(await page.evaluate(async () => [localStorage.length, sessionStorage.length, ...await indexedDB.databases()]), [0, 0]);
});

test('four crops produce distinct, stable drawing parameters and scene-driven expressions', async t => {
  const { page } = await open(t);
  const portraits = [];
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(await portraitFile(page, i));
    await page.waitForSelector('#use:enabled');
    const result = await page.evaluate(async () => {
      const { fromCrop } = await import('./character.mjs');
      const { paint, sample, expression } = await import('./art.mjs');
      const crop = document.querySelector('.frame canvas');
      const character = fromCrop(crop);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage = () => { throw Error('bitmap pasted on page'); };
      const scenes = [sample, { ...sample, pose: 'look', effect: 'rain' },
        { ...sample, pose: 'look', effect: 'item' }, { ...sample, effect: 'sleep' },
        { ...sample, pose: 'jump' }, { ...sample, effect: 'notes' }];
      const moods = scenes.map(expression);
      async function face(scene) {
        paint(canvas, scene, character);
        const bytes = ctx.getImageData(237, 312, 140, 106).data;
        return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join();
      }
      const first = await face(sample);
      // Singing changes the mouth without changing the body or framing.
      const singing = await face(scenes.at(-1));
      scenes.forEach((scene, n) => paint(canvas, scene, character, n));
      return { character, repeat: fromCrop(crop), frozen: Object.isFrozen(character),
        first, singing, last: await face(sample), moods };
    });
    assert.ok(result.character && result.frozen);
    assert.deepEqual(result.character, result.repeat);
    assert.deepEqual(result.moods, ['smile', 'concern', 'surprise', 'sleep', 'joy', 'sing']);
    assert.equal(result.first, result.last);
    assert.notEqual(result.first, result.singing);
    portraits.push(result);
    await page.click('#use');
    assert.ok(await page.isHidden('#portrait'));
    assert.ok(await page.locator('.frame canvas').evaluate(c =>
      c.getContext('2d').getImageData(0, 0, 384, 384).data.every(v => v === 0)));
  }
  assert.equal(new Set(portraits.map(p => p.first)).size, 4);
  assert.deepEqual(portraits.map(p => p.character.style), ['bangs', 'tuft', 'curls', 'swept']);
  assert.ok(portraits[0].character.jaw > portraits[1].character.jaw);
  assert.ok(portraits[2].character.spacing > portraits[0].character.spacing);
  assert.equal(portraits[3].character.length, 'long');
});

test('poor framing and unavailable pixel access give a recoverable retry', async t => {
  const { page } = await open(t);
  await page.fill('#name', 'そら');
  await page.locator('#file').setInputFiles(await portraitFile(page));
  await page.waitForSelector('#use:enabled');
  await page.locator('.frame canvas').evaluate(c => c.getContext('2d').fillRect(0, 0, 384, 384));
  await page.click('#use');
  assert.ok(await page.isVisible('#retry:not(:empty)'));
  assert.ok(await page.isDisabled('#make'));
  await page.locator('input[type=range]').press('ArrowRight');
  await page.evaluate(() => {
    const original = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function () {
      CanvasRenderingContext2D.prototype.getImageData = original;
      throw new DOMException('unavailable');
    };
  });
  await page.click('#use');
  assert.ok(await page.isVisible('#error:not(:empty)'));
  assert.ok(await page.isDisabled('#make'));
  await prepare(page);
  assert.ok(await page.isEnabled('#make'));
});

test('a pre-illustration shelf book opens byte-for-byte without portrait or story processing', async t => {
  const { page, paths } = await open(t);
  const oldImage = await readFile(new URL('../docs/portrait-before1.jpg', import.meta.url));
  await page.evaluate(async bytes => {
    const shelf = await import('./shelf.mjs');
    const image = new Blob([bytes], { type: 'image/jpeg' });
    await shelf.store({ title: 'そら', pages: Array(6).fill({ text: 'もり', alt: 'そら', image }) });
  }, new Uint8Array(oldImage));
  await page.reload();
  await page.evaluate(() => {
    CanvasRenderingContext2D.prototype.getImageData = () => { throw Error('unexpected readback'); };
    const create = URL.createObjectURL;
    window.images = new Map();
    URL.createObjectURL = blob => {
      const url = create(blob);
      window.images.set(url, blob);
      return url;
    };
  });
  await page.click('#library');
  await page.click('.cover');
  const bytes = await page.locator('article img').evaluate(async image =>
    new Uint8Array(await window.images.get(image.src).arrayBuffer()));
  assert.ok(oldImage.equals(bytes));
  assert.equal(await page.textContent('article p'), 'もり');
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v4.bin'));
});
