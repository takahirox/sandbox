// Compare independent draws or replay the UI's rolling six-title history.
// Accept a checkout path so no previous model needs to ship with the site.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stream } from './sample.mjs';

const json = process.argv.includes('--json');
const session = process.argv.slice(2).find(arg => arg === '--session' || arg.startsWith('--session='));
const draws = process.argv.slice(2).find(arg => arg.startsWith('--draws='));
if (draws && session) throw Error('Choose independent draws or session history');
const range = session === '--session' ? '9401-9406' : (session || draws)?.split('=')[1] ?? '1-64';
const [first, last] = range.split('-').map(Number);
if (!/^\d+-\d+$/.test(range) || !Number.isSafeInteger(last) || first > last) {
  throw Error('Expected --session=FIRST-LAST or --draws=FIRST-LAST');
}
const roots = process.argv.slice(2).filter(arg => arg !== '--json' && arg !== session && arg !== draws);
for (const root of roots.length ? roots : ['.']) {
  const { modelURL, loadModel, generateBook, maxAttempts = 5 } = await import(pathToFileURL(resolve(root, 'projects/ai-picture-book/model.mjs')));
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const books = [];
  let attempts = 0;
  const recent = [];
  for (let seed = first; seed <= last; seed++) {
    const random = stream(seed);
    let book;
    const before = attempts;
    if (generateBook) {
      book = generateBook(model, recent, random);
      if (book && session) {
        recent.unshift(book.titleId);
        if (recent.length > 6) recent.pop();
      }
      attempts += book?.attempts ?? maxAttempts;
    } else for (let i = 0; i < 5 && !book; i++) {
      attempts++;
      book = model.generate(random);
    }
    if (book) books.push(book);
    if (json) {
      console.log(JSON.stringify({ seed, attempts: attempts - before, book: book || null }));
      continue;
    }
    console.log(seed, book?.title || '-', book?.pages.map(p =>
      p.line.replaceAll('$H', 'そら') + '[' + p.place + '/' + p.pose + '/' + (p.effect === 'item' ? p.prop : p.effect) + ']').join(' ') || 'failed');
  }
  if (json) continue;
  const pages = books.flatMap(b => b.pages);
  const count = fn => new Set(books.map(fn)).size;
  const beats = b => b.pages.map(p => p.effect);
  const normalize = p => p.line.replaceAll(p.friend, '$F').replace(/^(「そうだ」|「やってみよう」)　/u, '');
  const openings = new Map();
  const paths = new Set();
  const lengths = {};
  for (const b of books) {
    lengths[b.pages.length] = (lengths[b.pages.length] || 0) + 1;
    // For v1 classify the conflict on page two, ignoring objects and characters.
    const premise = b.title || ['ないよ|みあたりません', 'あめ', 'おまつり', 'とびたい|ためいき',
      'ぐっすり|おひるね', 'めが|なんの　め', 'さびしい', 'くれました|おくりもの']
      .find(pattern => new RegExp(pattern).test(b.pages[1].line));
    if (!premise) throw Error('Unclassified opening');
    // In longer books the child investigates before choosing a response.
    const action = b.pages.length > 6 ? b.pages.slice(4, 7).map(normalize).join() :
      b.title ? normalize(b.pages[2]) : b.pages[3].effect;
    paths.add(premise + ':' + action);
    openings.set(premise, (openings.get(premise) || 0) + 1);
  }
  console.log({ root, lengths, attempts, accepted: books.length, numericBytes: model.numericBytes,
    premises: openings.size, mostFrequent: Math.max(0, ...openings.values()),
    finalLines: count(b => normalize(b.pages.at(-1))),
    premiseAndAction: paths.size,
    exact: count(b => b.pages.map(p => p.line).join()),
    settings: new Set(pages.map(p => p.place)).size, friends: count(b => b.friend),
    middleEffects: count(b => beats(b).slice(1, -1).join()), finalEffects: count(b => beats(b).at(-1)),
    finalSettings: count(b => b.pages.at(-1).place),
    sunsets: books.filter(b => b.pages.at(-1).effect === 'sunset').length });
}
