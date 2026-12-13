// Run from the repository root. Only the synthetic avatar and test name enter this process.
import { writeFile } from 'node:fs/promises';
import { chromium } from '../../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../capture_screenshots.mjs';
import { portraitFile, stream } from './sample.mjs';

const samples = process.argv.includes('--samples');
const server = await previewServer(process.argv[2] && !samples ? process.argv[2] : '.');
const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
try {
  console.log(browser.version());
  const page = await browser.newPage({ viewport: { width: 412, height: 820 } });
  page.setDefaultTimeout(18000);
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
      encode.call(this, blob => {
        const s = window.stats;
        const end = now() - window.started;
        s.render.push(end - (s.last || s.inferenceDone));
        s.last = end;
        s.jpegBytes += blob.size;
        done(blob);
      }, ...args);
    };
    window.measure = async selector => {
      const s = window.stats = { render: [], jpegBytes: 0, frames: 0, gap: 0 };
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
        if (now() - window.started > 16000 || document.querySelector('#error').textContent) throw Error('generation failed');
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
  let seed;
  if (samples) {
    // Separate from timing runs. Reopen for each seed to clear title history.
    await page.context().route('**/worker.mjs', async route => {
      const response = await route.fetch();
      const body = 'Math.random = (' + stream + ')(' + seed + ');\n' + await response.text();
      await route.fulfill({ response, body });
    });
  }
  for (let i = 0; i < 4; i++) {
    if (!i || samples) {
      seed = [2, 17, 23, 43][i];
      await page.goto(server.origin + '/sandbox/projects/ai-picture-book/');
      await page.fill('#name', 'そら');
      await page.locator('#file').setInputFiles(await portraitFile(page));
      await page.waitForSelector('#use:enabled');
    }
    const stats = await page.evaluate(sel => window.measure(sel), i && !samples ? '#again' : '#make');
    console.log(JSON.stringify(stats, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v));
    if (samples) {
      const jpg = await page.evaluate(async () => {
        const sheet = document.createElement('canvas');
        sheet.width = 960;
        sheet.height = 480;
        const c = sheet.getContext('2d');
        for (let j = 0; j < 6; j++) {
          const image = document.querySelector('article img');
          await image.decode();
          c.drawImage(image, j % 3 * 320, Math.floor(j / 3) * 240, 320, 240);
          document.querySelector('#next').click();
        }
        return sheet.toDataURL('image/jpeg', .88).split(',')[1];
      });
      await writeFile('docs/picture-book-' + (i + 1) + '.jpg', Buffer.from(jpg, 'base64'));
    }
  }
} finally {
  await browser.close();
  await server.close();
}
