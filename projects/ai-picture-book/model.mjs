// PB04: count-based Japanese event language model with constrained sampling.
import { minPages, maxPages } from './limits.mjs';

export const modelURL = new URL('./story-v4.bin', import.meta.url);
export const modelByteLimit = 192 * 1024;

const cues = {
  花: 'はな', 実: 'りんご', 音: 'notes', 雨: 'rain', 風: 'wind', 空: 'cloud',
  光: 'shine', 星: 'stars', 月: 'moon', 鳥: 'bird', 木: 'oak', 海: 'wave', 船: 'ふね',
  町: 'clear', 手: 'てがみ', 雪: 'snow', 水: 'stream', 種: 'seed', 道: 'path', 夢: 'sleep',
};
const locations = { 町: 'まち', 雪: 'ゆきやま', 海: 'うみべ', 船: 'うみべ', 空: 'くものうえ',
  木: 'もり', 花: 'はなばたけ', 道: 'おか', 水: 'おか', 種: 'おか' };
const poses = { 贈る: 'give', 見る: 'look', 行く: 'run', 変化: 'jump', 作る: 'give',
  言う: 'wave', 聞く: 'look', 待つ: 'wave' };

function draw(random, choices, score) {
  const weights = choices.map(score);
  let target = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    target -= weights[i];
    if (target < 0) return choices[i];
  }
  return choices.at(-1);
}

export function loadModel(buffer) {
  if (buffer.byteLength < 5 || buffer.byteLength > modelByteLimit || new DataView(buffer).getUint32(0) !== 0x50423034) {
    throw Error('Unrecognized story model');
  }
  const { counts, goals, edges } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 4)));
  if (!Array.isArray(goals) || !Array.isArray(edges) || goals.length > 128 || edges.length > 512) throw Error('Invalid lexicon');
  const eventKeys = new Set(edges.map(([a, b, act]) => a + b + act));
  for (const [, , place, , ending = place, sky, excluded = []] of goals) {
    if (!places.includes(ending) || ![undefined, null, 'day', 'night', 'rain'].includes(sky)
        || !Array.isArray(excluded) || excluded.some(k => !effects.includes(k) && !eventKeys.has(k))) {
      throw Error('Invalid scene requirements');
    }
  }
  const totals = {};
  let numericBytes = 0;
  for (const [key, row] of Object.entries(counts)) {
    const values = Object.values(row);
    if (!values.every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Invalid counts');
    numericBytes += (1 + values.length) * 8;
    totals[key] = values.reduce((a, b) => a + b, 0);
  }
  const next = Object.fromEntries(Object.keys(cues).map(k => [k, []]));
  const sproutMoves = [];
  for (const edge of edges) {
    const [a, b, action, pages, sproutPages] = edge;
    if (!counts[a]?.[b] || !next[b] || !poses[action] || !Array.isArray(pages) || pages.length < 1 || pages.length > 3) throw Error('Unknown move');
    if (a === '種') {
      if (!Array.isArray(sproutPages) || sproutPages.length !== pages.length) throw Error('Invalid sprout move');
      sproutMoves.push([a, b, action, sproutPages]);
    }
    next[a].push(edge);
  }
  function p(key, word, prior, strength) {
    return ((counts[key]?.[word] || 0) + strength * prior) / ((totals[key] || 0) + strength);
  }

  function generate(random = Math.random, recent = []) {
    const started = performance.now();
    const ids = goals.map((_, i) => i).filter(i => !recent.includes(i));
    if (!ids.length) return null;
    const titleId = draw(random, ids, i => {
      const [a, b] = goals[i][0];
      return ((1 + (counts.start[a] || 0)) * (1 + (counts.end[b] || 0))) ** .22;
    });
    const [[start, end], title, place, [first, second, reminder, answer, last],
      ending = place, sky, excluded = []] = goals[titleId];
    const friend = draw(random, friends, () => 1);
    const length = Number(draw(random, Object.keys(counts.length), k => counts.length[k]));
    if (!Number.isInteger(length) || length < 6 || length > 10) return null;

    // Sample without replacement on dead ends. Reserve the solution motif
    // for the last move, never loop back or truncate to make a book fit.
    const path = [];
    // 種 covers both stages. Read the arrival cue from the current path
    // so backtracking and inserting a reminder preserve the same stage.
    function isSprout(a, i) {
      if (a !== '種') return false;
      const arrival = i ? path[i - 1][3].at(-1) : second;
      return arrival.split(':').at(-2) === 'sprout';
    }
    const visited = new Set([start]);
    let budget = 256;
    const finishers = Object.keys(next).filter(k => next[k].some(e => e[1] === end));
    function extend(prev, a, lastAction, pages) {
      const i = path.length;
      if (i === length) return a === end && pages >= minPages - 1 && pages <= maxPages;
      if (i < length - 1 && finishers.every(k => visited.has(k))) return false;
      const phase = Math.floor(3 * i / length);
      const moves = isSprout(a, i) ? sproutMoves : next[a];
      const options = moves.filter(([, b]) => !visited.has(b) && (b === end) === (i === length - 1)
        && (i !== length - 2 || next[b].some(e => e[1] === end)));
      function score([, b, act, lines]) {
        const uni = p('*', b, 1 / 20, 1);
        const bi = p(a, b, uni, 8);
        const context = p(prev + a, b, p(phase + a, b, bi, 16), 12);
        const action = p('v' + a + b, act, p('a' + lastAction, act, 1 / 8, 8), 12);
        const dialogue = p('q' + a, Number(lines[0].includes('「')), .5, 4);
        // Temper frequency to keep rare concrete events competitive with town and sound.
        return ((.75 * bi + .25 * context) * action * dialogue) ** .55;
      }
      while (options.length && --budget >= 0) {
        const edge = draw(random, options, score);
        options.splice(options.indexOf(edge), 1);
        const [, b, act, lines] = edge;
        // Reject the whole event, including its text, before following it.
        if (excluded.includes(a + b + act)) continue;
        if (excluded.length && lines.some(line => excluded.includes(line.split(':').at(-2)))) continue;
        visited.add(b);
        path.push(edge);
        if (extend(a, b, act, pages + edge[3].length)) return true;
        path.pop();
        visited.delete(b);
      }
      return false;
    }
    if (!extend('^', start, '^', 4)) return null;

    const choose = row => draw(random, Object.keys(row), k => row[k]);
    const fields = [{ words: ['!' + title, '@' + place, '+' + friend], ms: performance.now() - started }];
    function add(raw, motif, pose, location, prefix = '') {
      const parts = raw.split(':');
      const body = parts.pop();
      const light = ['day', 'night'].includes(parts[0]) ? parts.shift() : undefined;
      const tag = parts.pop() || motif;
      const cue = cues[tag] || tag;
      const text = (prefix + body).replaceAll('H', '$H').replaceAll('F', '$F');
      const pause = text.endsWith('…');
      const side = ['left', 'right', 'close'][Math.floor(random() * 3)];
      fields.push({ light, words: [...(pause ? text.slice(0, -1) : text).split(' '), pause ? '…' : '。', pose + ':' + cue,
        location ? '@' + location : '=', side] });
    }
    add(first, start, 'wave', place);
    add(second, start, 'look');
    const pages = 4 + path.reduce((n, e) => n + e[3].length, 0);
    const recall = pages < maxPages && (pages < minPages || random() < .85) ? Math.floor(length * (.34 + .28 * random())) : -1;
    for (const [i, [a, b, act, lines]] of path.entries()) {
      if (i === recall) {
        const verb = choose(counts.report);
        const speaker = random() < .5 ? 'H' : 'F';
        const particle = choose(counts.particle) || (verb === 'いいました' ? '' : 'と');
        add('「' + reminder + '」' + particle + ' ' + speaker + 'が ' + verb, isSprout(a, i) ? 'sprout' : a, 'look');
      }
      const links = counts['l' + Math.floor(3 * i / length)];
      const word = choose(links);
      const from = lines[0];
      const prefix = word && !from.includes('「') && !from.includes('、') ? word + '、 ' : '';
      for (const [j, line] of lines.entries()) {
        const arriving = j === lines.length - 1;
        const pose = arriving ? (b === '空' ? 'fly' : act === '行く' ? 'wave' : 'look') : poses[act];
        add(line, arriving ? b : a, pose, arriving ? locations[b] : undefined, j ? '' : prefix);
      }
    }
    add(answer, end, 'give', ending);
    add(last, end, 'wave', ending);
    const book = parse(fields, titleId);
    if (!book) return null;
    // Carry the same subject through discovery, payoff and coda.
    const chick = book.pages[0].effect === 'chick';
    const glasses = book.pages[0].effect === 'glasses';
    const blueFlower = book.pages.at(-2).prop === 'あおいはな';
    let night = false, raining = false;
    for (const [i, page] of book.pages.entries()) {
      const previous = book.pages[i - 1];
      if (glasses) page.glasses = true;
      if (page.effect === 'bird' && previous?.effect === 'whiteBird') page.effect = previous.effect;
      if (page.effect === 'oak' && ['silverOak', 'snowOak'].includes(previous?.effect)) page.effect = previous.effect;
      // Keep the number on later seed pages without repeating the cut apple or leaf.
      if (['hangingSeed', 'leafSeed', 'singleSeed'].includes(page.effect)) page.seedCount = 1;
      if (page.effect === 'seedStar') page.seedCount = 5;
      if (page.effect === 'seed' && previous?.seedCount) page.seedCount = previous.seedCount;
      if (chick && page.effect === 'bird' && i < book.pages.length - 2) page.effect = 'chick';
      if (blueFlower && (page.prop === 'はな' || (i === book.pages.length - 1 && page.effect === 'stream'))) {
        page.prop = 'あおいはな';
      }
      // Explicit transitions persist across close-ups and dialogue.
      const light = fields[i + 1].light;
      if (light) night = light === 'night';
      else if (['stars', 'moon'].includes(page.effect)) night = true;
      if (page.effect === 'rain') raining = true;
      if (['shine', 'moon', 'stars', 'snow', 'cloud'].includes(page.effect) || /さいごの　ひとつぶ/.test(page.line)) raining = false;
      // A return home can change both the time and weather on the final spread.
      if (sky && i >= book.pages.length - 2) {
        night = sky === 'night';
        raining = sky === 'rain';
      }
      if (page.effect === 'sleep') page.pose = 'look';
      page.night = night;
      page.raining = raining;
    }
    return book;
  }
  return { generate, numericBytes };
}

export function generateBook(model, recent, random = Math.random) {
  for (let attempts = 1; attempts <= 5; attempts++) {
    const book = model.generate(random, recent);
    if (book) return { ...book, attempts };
  }
  return null;
}

export const places = 'もり うみべ おか はなばたけ ゆきやま くものうえ うみのそこ えき おしろ つき まち としょかん ぱんや'.split(' ');
const friends = ['うさぎ', 'くま', 'ねこ', 'きつね', 'ぱんだ', 'たぬき'];
export const props = 'あおいはな おうかん かい かがみ すず たいこ たこ てがみ はな ぱん ふうせん ふで ふね ほし ほん ぼうし りんご'.split(' ');
export const effects = ('bird whiteBird chick cloud moon oak silverOak snowOak path shine snow stream clock wave wind ' +
  'bubbles buns clear door fish fruitPair glasses halves meal notes rain rainbow seed singleSeed hangingSeed leafSeed ' +
  'seedStar sprout ants antBridge pondCarp carpKite carpLeap darkClock starClock starClockLater ' +
  'shadow treeShadow sleep snowman stars sunset tracks train tree').split(' ');

// References are literal. The worker never sees the name or image.
export function parse(fields, titleId) {
  const count = fields.length - 1;
  if (count < minPages || count > maxPages) return null;
  const header = fields[0].words;
  const [title, start, friend] = header.map(word => word.slice(1));
  if (header.length !== 3 || header.map(word => word[0]).join('') !== '!@+'
      || !/^[ぁ-んー]{2,16}$/u.test(title) || !places.includes(start) || !friends.includes(friend)) return null;
  const pages = [];
  let place = start;
  for (const { words, ms } of fields.slice(1)) {
    const stop = words.at(-4);
    if (words.length < 5 || !(stop === '。' || (stop === '…' && pages.length + 1 < count))) return null;
    const [direction, location, side] = words.slice(-3);
    const [pose, cue, extra] = direction.split(':');
    const prop = props.includes(cue) ? cue : null;
    const effect = prop ? 'item' : cue;
    if (location.startsWith('@')) place = location.slice(1);
    else if (location !== '=') return null;
    const line = words.slice(0, -4).join('　').replaceAll('$F', friend) + stop;
    if (!places.includes(place) || extra !== undefined || (!prop && !effects.includes(effect))
        || !['wave', 'give', 'run', 'jump', 'fly', 'look'].includes(pose)
        || !['left', 'right', 'close'].includes(side)
        || !/^(?:[ぁ-んー、。「」　]|\$H)+[。…]$/u.test(line)
        || line.length < 7 || line.length > 52 || line.split('。').length > 4
        || /[「」]/u.test(line.replace(/「[^「」]+」/gu, ''))) return null;
    pages.push({ place, friend, prop: effect === 'tree' ? 'りんご' : prop, pose, effect, side, line, ms });
  }
  if (!pages[0].line.includes('$H') || new Set(pages.map(p => p.line)).size !== count) return null;
  return { title, titleId, friend, pages, headerMs: fields[0].ms };
}
