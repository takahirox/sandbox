import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { dataset, heldOut, seeded, memoryStorage } from './dataset.mjs';
import { canonicalTarget } from '../../projects/kids-ai-quiz/content.mjs';
import { reasoningFamily } from '../../projects/kids-ai-quiz/generate.mjs';

const root = resolve(import.meta.dirname, '../..');
const baseline = '60205e014ea882d858aa7c26ebd082ac7402cb95';
const project = 'projects/kids-ai-quiz';
const visits = 24;
const roundsPerVisit = 12;
const nearWindow = 6;

async function unpackBaseline(directory) {
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const files = git('ls-tree', '--name-only', baseline + ':' + project).toString().trim().split('\n');
  const teacher = 'scripts/kids-ai-quiz/dataset.mjs';
  await Promise.all([project, 'scripts/kids-ai-quiz'].map(path => mkdir(join(directory, path), { recursive: true })));
  await Promise.all([...files.map(file => project + '/' + file), teacher].map(path =>
    writeFile(join(directory, path), git('show', baseline + ':' + path))));
}

function description(item) {
  return {
    key: item.key, question: item.question, picture: item.clue.spoken ?? item.clue.icon,
    choices: item.choices.map(choice => choice.label), answer: item.choices[item.correct].label,
  };
}

function moderate(item) {
  const family = reasoningFamily(canonicalTarget(item.key));
  return ['add', 'take', 'select', 'compare', 'sequence', 'pattern', 'odd', 'two', 'effect'].includes(family)
    || item.key.startsWith('neighbor:') || item.key === 'part:melon' || item.key === 'part:banana';
}

function sampleMetrics(sessions, isHeldOut) {
  const exact = new Set(), instances = new Set(), first = new Set();
  const families = {}, formats = {}, examples = {}, unseen = {};
  const recent = [];
  let recentExact = 0, recentNear = 0, withinVisitNear = 0;
  let model = 0, fallback = 0, task = 0, total = 0;
  let numeric = 0, nearbyNumbers = 0;
  for (const rounds of sessions) {
    first.add(canonicalTarget(rounds[0].key));
    for (const [index, item] of rounds.entries()) {
      const key = canonicalTarget(item.key);
      const family = reasoningFamily(key);
      const example = description(item);
      const format = item.topic;
      // Ignore answer permutations. Keep the displayed wording and pictured
      // stimulus, including picture layout, when comparing exact displays.
      exact.add(JSON.stringify([item.question, item.clue, [...example.choices].sort(), example.answer]));
      recentExact += Number(recent.some(row => row.key === key));
      const similar = row => row.key !== key && row.family === family;
      recentNear += Number(recent.some(similar));
      if (index) withinVisitNear += Number(recent.slice(-index).some(similar));
      recent.push({ key, family });
      if (recent.length > nearWindow) recent.shift();

      model += Number(item.source === 'model');
      fallback += Number(item.source === 'fallback');
      task += Number(moderate(item));
      total++;
      if (item.choices.every(choice => /^[0-9]$/.test(choice.label))) {
        numeric++;
        nearbyNumbers += Number(item.choices.every(choice => Math.abs(Number(example.answer) - Number(choice.label)) <= 3));
      }
      const info = families[family] ??= { rounds: 0, instances: 0 };
      info.rounds++;
      formats[format] = (formats[format] ?? 0) + 1;
      if (!instances.has(key)) {
        info.instances++;
        const audit = examples[format] ??= [];
        if (audit.length < 2) audit.push(example);
      }
      if (item.source === 'model' && isHeldOut(item.key)) unseen[item.topic] ??= example;
      instances.add(key);
    }
  }
  return {
    total, model, fallback, difficulty: { accessible: total - task, moderate: task },
    numeric, nearbyNumbers, distinctFamilies: Object.keys(families).length, distinctInstances: instances.size,
    displayRevisits: total - exact.size, instanceRevisits: total - instances.size,
    distinctOpeners: first.size, recentExact, recentNear, withinVisitNear, families, formats, unseen, examples,
  };
}

async function compareContent(directory) {
  const results = [];
  const teacherRows = [...dataset()];
  for (const source of [directory, root]) {
    const load = file => import(pathToFileURL(join(source, project, file)).href);
    const [{ loadModel, modelURL }, { modelSession }, { createSession }, { generateRound }, { verifyRound }]
      = await Promise.all(['model', 'session', 'quiz', 'generate', 'verify'].map(name => load(name + '.mjs')));
    const isHeldOut = source === root ? heldOut
      : (await import(pathToFileURL(join(source, 'scripts/kids-ai-quiz/dataset.mjs')).href)).heldOut;
    const weights = await readFile(modelURL);
    const model = loadModel(weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength));
    async function evaluate(mode) {
      const sharedStorage = memoryStorage();
      const sessions = [];
      let attempted = 0, rejected = 0;
      const originWorker = globalThis.Worker;
      globalThis.Worker = mode === 'fallback' ? undefined : class {
        terminate() {}
        postMessage({ seed, recent }) {
          const result = generateRound(model, recent, seeded(seed));
          attempted += result.attempts;
          rejected += result.invalid;
          this.onmessage({ data: { ready: true } });
          this.onmessage({ data: result });
        }
      };
      try {
        for (let visit = 0; visit < visits; visit++) {
          const storage = mode === 'fresh' ? memoryStorage() : sharedStorage;
          const random = seeded(68 + visit);
          const session = modelSession({ random, storage });
          const rounds = [];
          let fallback;
          try {
            for (let round = 0; round < roundsPerVisit; round++) {
              let item = await session.generate();
              if (!item) {
                const previous = rounds.at(-1);
                fallback ??= createSession({ random, storage });
                item = { ...fallback.next(previous?.source === 'model' ? previous.key : undefined), source: 'fallback' };
              }
              session.remember(item);
              rounds.push(item);
            }
          } finally {
            session.stop();
          }
          sessions.push(rounds);
        }
      } finally {
        globalThis.Worker = originWorker;
      }
      return { ...sampleMetrics(sessions, isHeldOut), attempted, rejected };
    }

    const rawRandom = seeded(63), raw = {};
    for (let i = 0; i < 1000; i++) {
      const fields = model.generate(rawRandom);
      const stats = raw[fields[0] || 'malformed'] ??= { total: 0, invalid: 0 };
      stats.total++;
      stats.invalid += Number(!verifyRound(fields, () => 0.5));
    }
    results.push({
      reloads: await evaluate('reloads'), fresh: await evaluate('fresh'),
      fallback: await evaluate('fallback'), raw, numericBytes: model.numericBytes, modelBytes: weights.length,
    });
  }
  return {
    baseline, visits, roundsPerVisit, nearWindow,
    teacher: { rows: teacherRows.length, unique: new Set(teacherRows.map(row => JSON.stringify(row))).size },
    before: results[0], after: results[1],
  };
}

const common = ['index.html', 'style.css', 'game.mjs', 'quiz.mjs', 'content.mjs',
  'session.mjs', 'model-worker.mjs', 'model.mjs', 'generate.mjs', 'verify.mjs'];
async function transfer(directory, files) {
  const buffers = await Promise.all(files.map(file => readFile(join(directory, project, file))));
  return {
    raw: buffers.reduce((sum, data) => sum + data.length, 0),
    gzip: buffers.reduce((sum, data) => sum + gzipSync(data).length, 0),
  };
}

function summary(values) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = p => Number(sorted[Math.ceil(p * sorted.length) - 1].toFixed(3));
  return { median: percentile(0.5), p95: percentile(0.95) };
}

async function compareBrowser(directory) {
  const { chromium } = await import('../../workers/persistent-counter/node_modules/playwright/index.mjs');
  const { previewServer } = await import('../capture_screenshots.mjs');
  const servers = [];
  const contextsPerVersion = 24;
  const browser = await chromium.launch();
  try {
    for (const source of [directory, root]) servers.push(await previewServer(source));
    const measurements = servers.map(() => ({
      startup: [], firstAdvance: [], warmAdvance: [], firstWorker: [], warmWorker: [],
      workerDecode: [], mainHeap: [], rounds: 0, fallbacks: 0,
    }));
    for (let visit = 0; visit < contextsPerVersion; visit++) {
      for (const index of visit % 2 ? [1, 0] : [0, 1]) {
        const context = await browser.newContext({
          viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true, locale: 'ja-JP',
        });
        try {
          const page = await context.newPage();
          const cdp = await context.newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
          await page.addInitScript(initialSeed => {
            let seed = initialSeed, clicked;
            Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
            const times = window.quizTimes = [], workers = window.quizWorkers = [];
            const RealWorker = Worker;
            window.Worker = class extends RealWorker {
              postMessage(...args) {
                const started = performance.now();
                const done = ({ data }) => {
                  if (data.ready) return;
                  workers.push([performance.now() - started, data.ms]);
                  this.removeEventListener('message', done);
                };
                this.addEventListener('message', done);
                super.postMessage(...args);
              }
            };
            document.addEventListener('click', event => {
              if (event.target.id === 'next') clicked = performance.now();
            }, true);
            new MutationObserver(() => {
              if (document.querySelectorAll('#answers button:enabled').length !== 3) return;
              if (!times.length || clicked !== undefined) {
                times.push({
                  time: performance.now() - (clicked ?? 0),
                  fallback: document.querySelector('main').dataset.source === 'fallback',
                });
                clicked = undefined;
              }
            }).observe(document, { childList: true, subtree: true });
          }, 68 + visit);
          await page.goto(servers[index].origin + '/sandbox/' + project + '/');
          await page.waitForFunction(() => window.quizTimes.length === 1);
          for (let advance = 0; advance < 7; advance++) {
            await page.locator('#next').tap();
            await page.waitForFunction(count => window.quizTimes.length === count, advance + 2);
          }
          const { times, workers } = await page.evaluate(() => ({ times: window.quizTimes, workers: window.quizWorkers }));
          const data = measurements[index];
          const [startup, firstAdvance, ...warm] = times.map(row => row.time);
          data.startup.push(startup);
          data.firstAdvance.push(firstAdvance);
          data.warmAdvance.push(...warm);
          data.rounds += times.length;
          data.fallbacks += times.filter(row => row.fallback).length;
          if (workers.length) data.firstWorker.push(workers[0][0]);
          data.warmWorker.push(...workers.slice(1).map(row => row[0]));
          data.workerDecode.push(...workers.map(row => row[1]).filter(value => value !== undefined));
          await cdp.send('HeapProfiler.collectGarbage');
          data.mainHeap.push((await cdp.send('Runtime.getHeapUsage')).usedSize);
        } finally {
          await context.close();
        }
      }
    }
    const timing = data => Object.fromEntries(Object.entries(data).map(([name, values]) =>
      [name, Array.isArray(values) ? summary(values) : values]));
    return {
      browser: browser.version(), host: cpus()[0].model, node: process.version, contextsPerVersion,
      before: {
        startupTransfer: await transfer(directory, [...common, 'quiz-gru-v1.bin']),
        ...timing(measurements[0]),
      },
      after: {
        startupTransfer: await transfer(root, [...common, 'challenges.mjs', 'quiz-gru-v2.bin']),
        ...timing(measurements[1]),
      },
    };
  } finally {
    await browser.close();
    await Promise.all(servers.map(server => server.close()));
  }
}

const directory = await mkdtemp(join(tmpdir(), 'kids-quiz-baseline-'));
try {
  await unpackBaseline(directory);
  const content = await compareContent(directory);
  const browser = process.argv.includes('--browser') ? await compareBrowser(directory) : undefined;
  console.log(JSON.stringify({ content, browser }, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
