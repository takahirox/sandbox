import { paint, sample } from './art.mjs';
import { setupNarration } from './narration.mjs';
import { setupPortrait } from './portrait.mjs';
import { minPages, maxPages } from './limits.mjs';
import * as shelf from './shelf.mjs';

const find = selector => document.querySelector(selector);
const name = find('#name');
const make = find('#make');
const save = find('#save');
const resume = find('#resume');
const spread = find('#spread');
const covers = find('#covers');
const wide = matchMedia('(min-width: 680px) and (orientation: landscape), (min-width: 1000px)');
const report = message => { find('#error').textContent = message; };
// Only vocabulary indices of successful openings, scoped to this document.
const recent = [];
let character, current, pending, worker, timeout, narration, revision = 0;

function show(view, title = '') {
  narration?.stop();
  revision++;
  clearTimeout(timeout);
  worker?.terminate();
  worker = null;
  report('');
  for (const section of document.querySelectorAll('main section')) section.hidden = section.id !== view;
  find('#library').hidden = view === 'shelf' || view === 'busy';
  clearImages(covers);
  clearImages(spread);
  if (view === 'create' || view === 'busy') pending = null;
  current = null;
  find('#reader h1').textContent = title;
  find('#' + view + ' h1').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function clearImages(parent) {
  for (const image of parent.querySelectorAll('img')) URL.revokeObjectURL(image.src);
  parent.replaceChildren();
}

function picture(blob, alt = '') {
  const img = new Image();
  img.alt = alt;
  img.draggable = false;
  img.src = URL.createObjectURL(blob);
  return img;
}

// Keep the exact reading position even when the layout groups pages in pairs.
const pageWidth = () => wide.matches ? 2 : 1;
const spreadStart = index => index - index % pageWidth();

function markPage() {
  const offset = current.index - spreadStart(current.index);
  for (const [i, page] of [...spread.children].entries()) {
    page.setAttribute('aria-current', i === offset ? 'page' : 'false');
  }
}

function drawPages() {
  if (!current) return;
  clearImages(spread);
  const { pages } = current.book;
  const start = spreadStart(current.index);
  const end = Math.min(start + pageWidth(), pages.length);
  for (const page of pages.slice(start, end)) {
    const article = document.createElement('article');
    const text = document.createElement('p');
    text.textContent = page.text;
    article.append(page.image instanceof HTMLCanvasElement ? page.image : picture(page.image, page.alt), text);
    spread.append(article);
  }
  markPage();
  const range = end > start + 1 ? (start + 1) + '–' + end : end;
  find('#position').value = range + ' / ' + pages.length;
  find('#prev').disabled = start === 0;
  find('#next').disabled = end === pages.length;
}

function updateSave() {
  save.disabled = current.saved || current.saving;
  save.querySelector('span').textContent = current.saved ? 'ほぞんずみ' : 'ほんだなに いれる';
}

function read(state) {
  const { book, saved } = state;
  show('reader', book.title);
  current = state;
  narration?.prepare();
  updateSave();
  const repeat = character && !saved;
  if (!document.body.inert) find('#again').onclick = repeat ? generate : create;
  find('#again').textContent = repeat ? 'もういっさつ つくる' : 'あたらしく つくる';
  drawPages();
}

function goTo(index) {
  const sameSpread = spreadStart(current.index) === spreadStart(index);
  current.index = index;
  if (sameSpread) markPage();
  else drawPages();
  if (spread.getBoundingClientRect().top < 0) spread.scrollIntoView();
}

function turn(direction) {
  if (!current) return;
  const next = spreadStart(current.index) + direction * pageWidth();
  if (next < 0 || next >= current.book.pages.length) return;
  narration.stop();
  goTo(next);
}

function create() {
  show('create');
  make.disabled = !character || !name.value.trim();
}

function encode(scene, number) {
  const canvas = document.createElement('canvas');
  paint(canvas, scene, character, number);
  return new Promise((resolve, reject) => {
    canvas.toBlob(image => {
      canvas.width = 0;
      if (image && image.size <= shelf.pageLimit) resolve(image);
      else reject(Error());
    }, 'image/jpeg', .85);
  });
}

function generate() {
  const hero = name.value.trim();
  if (!character || !hero) return create();
  show('busy');
  const id = revision;
  const progress = find('progress');
  progress.removeAttribute('value');
  function fail() {
    if (id !== revision) return;
    create();
    report('えほんを つくれませんでした。もういちど ためしてね。');
  }
  timeout = setTimeout(fail, 45000);
  try {
    worker = new Worker('./worker.mjs', { type: 'module' });
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = async ({ data }) => {
      if (id !== revision) return;
      worker.terminate();
      worker = null;
      if (!Array.isArray(data?.pages) || data.pages.length < minPages || data.pages.length > maxPages) return fail();
      progress.max = data.pages.length;
      progress.value = 0;
      try {
        const pages = [];
        for (const scene of data.pages) {
          const image = await encode(scene, pages.length);
          if (id !== revision) return;
          pages.push({ text: scene.line.replaceAll('$H', () => hero), image,
            alt: scene.place + 'の ' + hero + (scene.together ? 'と ' + scene.friend : '') });
          progress.value = pages.length;
        }
        recent.unshift(data.titleId);
        recent.length = Math.min(recent.length, 6);
        read({ book: { title: hero + 'と ' + data.title, pages }, index: 0 });
      } catch { fail(); }
    };
    worker.postMessage(recent);
  } catch { fail(); }
}

async function library() {
  if (current && !current.saved) pending = current;
  resume.hidden = !pending;
  show('shelf');
  const id = revision;
  try {
    const items = await shelf.list();
    if (id !== revision) return;
    if (!items.length) covers.textContent = 'まだ えほんが ないよ';
    for (const item of items.reverse()) {
      const card = document.createElement('div');
      const open = document.createElement('button');
      const remove = document.createElement('button');
      open.className = 'cover';
      open.append(picture(item.image), item.title);
      open.onclick = async () => {
        try {
          const book = await shelf.read(item.id);
          if (id !== revision) return;
          if (!book) return library();
          read({ book, saved: true, index: 0 });
        } catch {
          if (id === revision) report('えほんを ひらけませんでした。');
        }
      };
      remove.className = 'remove';
      remove.textContent = 'けす';
      remove.setAttribute('aria-label', item.title + 'を けす');
      remove.onclick = async () => {
        if (!confirm('「' + item.title + '」を けしても いい？')) return;
        try {
          await shelf.remove(item.id);
          if (id === revision) library();
        } catch {
          if (id === revision) report('けせませんでした。');
        }
      };
      card.append(open, remove);
      covers.append(card);
    }
  } catch {
    if (id === revision) report('ほんだなを ひらけませんでした。');
  }
}

function start() {
  narration = setupNarration(() => current, goTo);
  paint(find('#preview'), sample);
  setupPortrait(drawing => {
    character = drawing;
    paint(find('#preview'), sample, character);
    make.disabled = !name.value.trim();
  }, report);
  name.oninput = () => { make.disabled = !character || !name.value.trim(); };
  name.onkeydown = e => { if (!e.isComposing && e.key === 'Enter' && !make.disabled) generate(); };
  find('#home').onclick = find('#new').onclick = find('#cancel').onclick = create;
  find('#library').onclick = library;
  resume.onclick = () => read(pending);
  make.onclick = generate;
  save.onclick = async () => {
    const state = current;
    state.saving = true;
    updateSave();
    report('');
    try {
      state.saved = await shelf.store(state.book);
      if (state.saved && pending === state) {
        pending = null;
        resume.hidden = true;
      }
      if (current === state && !state.saved) report('ほんだなが いっぱいです。');
    } catch {
      if (current === state) report('ほぞん できませんでした。');
    } finally {
      state.saving = false;
      if (current === state) updateSave();
    }
  };
  wide.onchange = drawPages;
  find('#prev').onclick = () => turn(-1);
  find('#next').onclick = () => turn(1);
  document.addEventListener('keydown', e => {
    if (current && !e.altKey && !e.metaKey && !e.ctrlKey) {
      if (e.key === 'ArrowRight') turn(1);
      if (e.key === 'ArrowLeft') turn(-1);
    }
  });
  let swipe;
  spread.onpointerdown = e => {
    spread.setPointerCapture(e.pointerId);
    swipe = e;
  };
  spread.onpointerup = e => {
    if (e.pointerId !== swipe?.pointerId) return;
    const dx = e.clientX - swipe.clientX;
    if (Math.abs(dx) > Math.max(42, Math.abs(e.clientY - swipe.clientY))) turn(dx < 0 ? 1 : -1);
  };
  window.addEventListener('pagehide', () => {
    recent.length = 0;
    character = null;
    name.value = '';
    paint(find('#preview'), sample);
    create();
  });
}

if (globalThis.__sandboxCapture === true) {
  document.body.inert = true;
  const pages = [
    { ...sample, text: 'あさ はやく、そらは もりで うさぎに あいました。' },
    { ...sample, place: 'はなばたけ', pose: 'jump', side: 'right', effect: 'notes',
      text: 'ららら。ふたりの うたに あわせて はなも おどります。' },
  ].map((scene, i) => {
    const canvas = document.createElement('canvas');
    paint(canvas, scene, null, i);
    return { text: scene.text, image: canvas };
  });
  read({ book: { title: 'そらと うさぎ', pages }, index: 0 });
} else start();
