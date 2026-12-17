// Run from the repository root. Only the synthetic avatar and test name enter this process.
import { writeFile } from 'node:fs/promises';
import { chromium } from '../../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../capture_screenshots.mjs';
import { portraitFile, stream } from './sample.mjs';

const samples = process.argv.includes('--samples');
const narrate = process.argv.includes('--narrate');
const server = await previewServer(process.argv.slice(2).find(arg => !arg.startsWith('--')) || '.');
const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
try {
  console.log(browser.version());
  const page = await browser.newPage({ viewport: { width: 412, height: 820 } });
  page.setDefaultTimeout(48000);
  await page.addInitScript(() => {
    const now = () => performance.now();
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    // Instrument the actual app. No replacement of the model, sampler or renderer.
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', ({ data }) => {
          window.stats.inferenceDone = now() - window.started;
          window.stats.model = data;
        });
      }
    };
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...args) {
      const start = now();
      encode.call(this, blob => {
        const s = window.stats;
        const end = now() - window.started;
        s.encodeMs += now() - start;
        s.render.push(end - (s.last || s.inferenceDone));
        s.last = end;
        s.jpegBytes += blob.size;
        done(blob);
      }, ...args);
    };
    window.measure = async selector => {
      const s = window.stats = { render: [], encodeMs: 0, jpegBytes: 0, frames: 0, gap: 0 };
      await frame();
      s.heapStart = performance.memory.usedJSHeapSize;
      if (selector === '#make') {
        const start = now();
        document.querySelector('#use').click();
        s.portrait = now() - start;
        if (document.querySelector('#make').disabled) throw Error('portrait failed');
        await frame();
        s.portraitFrame = now() - start;
      }
      let last = window.started = now();
      function tick() {
        const t = now();
        s.gap = Math.max(s.gap, t - last);
        last = t;
        s.frames++;
        if (!s.paint) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
      document.querySelector(selector).click();
      while (document.querySelector('#reader').hidden) {
        if (now() - window.started > 46000 || document.querySelector('#error').textContent) throw Error('generation failed');
        await frame();
      }
      await document.querySelector('article img').decode();
      await frame();
      await frame();
      s.paint = now() - window.started;
      s.heapEnd = performance.memory.usedJSHeapSize;
      return s;
    };
  });
  if (process.argv.includes('--heap')) {
    // Worker isolates don't expose performance.memory. Measure retained
    // model allocations separately in a fresh, otherwise idle document.
    const probe = await browser.newPage();
    await probe.goto(server.origin + '/sandbox/projects/ai-picture-book/model.mjs');
    const cdp = await probe.context().newCDPSession(probe);
    async function heap() {
      await cdp.send('HeapProfiler.collectGarbage');
      return cdp.send('Runtime.getHeapUsage');
    }
    await probe.evaluate(async () => { window.module = await import('./model.mjs'); });
    const before = await heap();
    await probe.evaluate(async () => {
      const bytes = await (await fetch(window.module.modelURL)).arrayBuffer();
      window.loaded = window.module.loadModel(bytes);
    });
    console.log('Retained', before, await heap());
    await probe.close();
  }
  let seed;
  // Fix only the random stream, including for timing runs.
  await page.context().route('**/worker.mjs', async route => {
    const response = await route.fetch();
    const body = 'Math.random = (' + stream + ')(' + seed + ');\n' + await response.text();
    await route.fulfill({ response, body });
  });
  const savedIds = [];
  const seeds = samples ? [1, 2, 3] : narrate ? [1] : [1, 2, 3, 4];
  for (const [i, draw] of seeds.entries()) {
    seed = draw;
    if (!i) {
      await page.goto(server.origin + '/sandbox/projects/ai-picture-book/');
      await page.fill('#name', 'そら');
      await page.locator('#file').setInputFiles(await portraitFile(page));
      await page.waitForSelector('#use:enabled');
    }
    const stats = await page.evaluate(sel => window.measure(sel), i ? '#again' : '#make');
    await page.click('#save');
    await page.getByText('ほぞんずみ').waitFor();
    stats.saved = await page.evaluate(async ids => {
      const shelf = await import('./shelf.mjs');
      const cover = (await shelf.list()).find(c => !ids.includes(c.id));
      const book = await shelf.read(cover.id);
      const bytes = text => new TextEncoder().encode(text).length;
      return { id: cover.id, cover: cover.image.size, text: bytes(book.title) + book.pages.reduce((n, p) => n + bytes(p.text + p.alt), 0),
        images: book.pages.reduce((n, p) => n + p.image.size, 0) };
    }, savedIds);
    savedIds.push(stats.saved.id);
    delete stats.saved.id;
    if (stats.saved.images !== stats.jpegBytes) throw Error('saved JPEG sizes changed');
    if (narrate) {
      await page.context().setOffline(true);
      const start = Date.now();
      await page.click('#narrate');
      await page.waitForSelector('#speech-status:not(:empty)', { timeout: 360000 });
      console.log(await page.textContent('#speech-status'), Date.now() - start, await page.textContent('#position'));
    }
    if (process.argv.includes('--layouts')) {
      stats.layouts = {};
      for (const [width, height] of [[412, 820], [390, 800], [1280, 720]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(n => document.querySelectorAll('article').length === n, width > 1000 ? 2 : 1);
        stats.layouts[width] = await page.evaluate(async pages => {
          const lines = [];
          let extraHeight = 0;
          while (true) {
            for (const article of document.querySelectorAll('article')) {
              const image = article.querySelector('img');
              await image.decode();
              const p = article.querySelector('p');
              const range = document.createRange();
              range.selectNodeContents(p);
              const rects = [...range.getClientRects()];
              if (p.textContent !== pages[lines.length].line.replaceAll('$H', 'そら')
                  || p.scrollWidth > p.clientWidth || document.documentElement.scrollWidth > innerWidth
                  || rects.some(r => r.top < image.getBoundingClientRect().bottom - 1
                    || r.bottom > article.getBoundingClientRect().bottom + 1)) throw Error('reader layout');
              lines.push(new Set(rects.map(r => r.top)).size);
            }
            extraHeight = Math.max(extraHeight, document.documentElement.scrollHeight - innerHeight);
            if (document.querySelector('#next').disabled) break;
            document.querySelector('#next').click();
          }
          if (lines.length !== pages.length) throw Error('page count');
          while (!document.querySelector('#prev').disabled) document.querySelector('#prev').click();
          return { lines, extraHeight };
        }, stats.model.pages);
      }
      await page.setViewportSize({ width: 412, height: 820 });
      await page.waitForFunction(() => document.querySelectorAll('article').length === 1);
    }
    console.log(JSON.stringify(stats, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v));
    if (samples) {
      const jpg = await page.evaluate(async pages => {
        const count = pages.length;
        const sheet = document.createElement('canvas');
        sheet.width = 960;
        sheet.height = 336 * Math.ceil(count / 3);
        const c = sheet.getContext('2d');
        c.fillStyle = '#fffcf0';
        c.fillRect(0, 0, sheet.width, sheet.height);
        c.font = '14px sans-serif';
        c.fillStyle = '#302b41';
        c.textAlign = 'center';
        for (let j = 0; j < count; j++) {
          const image = document.querySelector('article img');
          await image.decode();
          const text = document.querySelector('article p').textContent;
          if (text !== pages[j].line.replaceAll('$H', 'そら')) throw Error('reader mismatch');
          const x = j % 3 * 320, y = Math.floor(j / 3) * 336;
          c.drawImage(image, x, y, 320, 240);
          const lines = text.match(/.{1,20}/gu);
          lines.forEach((line, k) => c.fillText(line, x + 160, y + 259 + k * 19, 308));
          document.querySelector('#next').click();
        }
        return sheet.toDataURL('image/jpeg', .88).split(',')[1];
      }, stats.model.pages);
      await writeFile('docs/picture-book-v8-' + seed + '.jpg', Buffer.from(jpg, 'base64'));
    }
  }
} finally {
  await browser.close();
  await server.close();
}
