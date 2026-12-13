// Run from the repository root. Only the synthetic avatar and test name enter this process.
import { writeFile } from 'node:fs/promises';
import { chromium } from '../../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../capture_screenshots.mjs';
import { portraitFile } from './sample.mjs';

const baseline = process.argv.includes('--baseline');
const server = await previewServer(baseline ? '_site/baseline' : '.');
const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
try {
  console.log(browser.version());
  const seeds = [78, 79, 87, 80];
  for (const [i, seed] of seeds.entries()) {
    const page = await browser.newPage({ viewport: { width: 412, height: 820 } });
    page.setDefaultTimeout(18000);
    // Fix the worker random stream so each pair uses identical text and staging.
    await page.route('**/worker.mjs', async route => {
      const response = await route.fetch();
      const rng = `let seed=${seed}; Math.random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32;\n`;
      await route.fulfill({ response, body: rng + await response.text() });
    });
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
      window.measure = async () => {
        const s = window.stats = { render: [], jpegBytes: 0, frames: 0, gap: 0 };
        await frame();
        const heap = () => performance.memory.usedJSHeapSize;
        s.heapStart = heap();
        const start = now();
        document.querySelector('#use').click();
        s.portrait = now() - start;
        if (document.querySelector('#make').disabled) throw Error('portrait failed');
        await frame();
        s.portraitFrame = now() - start;
        let last = window.started = now();
        function tick() {
          const t = now();
          s.gap = Math.max(s.gap, t - last);
          last = t;
          s.frames++;
          if (!s.paint) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
        document.querySelector('#make').click();
        while (document.querySelector('#reader').hidden) {
          if (now() - window.started > 16000 || document.querySelector('#error').textContent) throw Error('generation failed');
          await frame();
        }
        await document.querySelector('article img').decode();
        await frame();
        await frame();
        s.paint = now() - window.started;
        s.heapEnd = heap();
        return s;
      };
    });
    await page.goto(server.origin + '/sandbox/projects/ai-picture-book/');
    await page.fill('#name', 'そら');
    await page.locator('#file').setInputFiles(await portraitFile(page, i));
    await page.waitForSelector('#use:enabled');
    const stats = await page.evaluate(() => window.measure());
    stats.first = stats.inferenceDone + stats.render[0];
    stats.scenes = stats.model.pages.map(p => p.pose + '/' + p.effect);
    delete stats.model.pages;
    console.log(JSON.stringify(stats, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v));
    if (process.argv.includes('--samples')) {
      const jpg = await page.evaluate(async baseline => {
        const sheet = document.createElement('canvas');
        sheet.width = baseline ? 480 : 1440;
        sheet.height = baseline ? 360 : 720;
        const c = sheet.getContext('2d');
        for (let j = 0; j < (baseline ? 1 : 6); j++) {
          const image = document.querySelector('article img');
          await image.decode();
          c.drawImage(image, j % 3 * 480, Math.floor(j / 3) * 360, 480, 360);
          document.querySelector('#next').click();
        }
        return sheet.toDataURL('image/jpeg', .88).split(',')[1];
      }, baseline);
      await writeFile('docs/portrait-' + (baseline ? 'before' : 'after') + (i + 1) + '.jpg', Buffer.from(jpg, 'base64'));
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
