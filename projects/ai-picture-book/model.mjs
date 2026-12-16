// Adapted from the Sandbox kids-ai-quiz QGR1 CPU runtime (MIT).
// A single autoregressive GRU layer, exported from torch.nn.GRU in r/z/n
// order. Expand int8 rows once for fast scalar CPU inference in a worker.
import { minPages, maxPages } from './limits.mjs';

export const modelURL = new URL('./story-v5.bin', import.meta.url);
export const modelByteLimit = 2 * 1024 * 1024;

export function loadModel(buffer) {
  const data = new DataView(buffer);
  if (buffer.byteLength > modelByteLimit || data.getUint32(0) !== 0x51475231) throw new Error('Unrecognized story model');
  const metaSize = data.getUint32(4, true);
  const width = data.getUint16(8, true);
  const hidden = data.getUint16(10, true);
  const vocab = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 12, metaSize)));
  if (!Array.isArray(vocab) || vocab.length > 4096 || width !== 128 || hidden !== 256
      || vocab.slice(0, 4).join() !== '<unk>,<start>,<finish>,<free>'
      || vocab.slice(4).some(word => !Array.isArray(word) || word.length !== 3 || typeof word[0] !== 'string' || typeof word[1] !== 'string'
        || !/^(?:[ぁ-ん一-龥ー、。]+|\$[HF])$/u.test(word[0]) || typeof word[2] !== 'boolean'
        || !/^(?:[ぁ-んー、。]+|\$[HF])$/u.test(word[1]))) {
    throw new Error('Invalid story model dimensions');
  }

  let offset = 12 + metaSize;
  let numericBytes = 0;
  function floats(size) {
    const values = new Float32Array(size);
    for (let i = 0; i < size; i++, offset += 4) values[i] = data.getFloat32(offset, true);
    numericBytes += values.byteLength;
    return values;
  }

  function matrix(rows, columns) {
    const scales = floats(rows);
    numericBytes -= scales.byteLength; // Only the expanded weights are retained.
    const weights = new Float32Array(rows * columns);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++, offset++) {
        weights[row * columns + col] = scales[row] * data.getInt8(offset);
      }
    }
    numericBytes += weights.byteLength;
    return weights;
  }

  const gates = 3 * hidden;
  const embedding = matrix(vocab.length, width);
  const inputWeights = matrix(gates, width);
  const recurrentWeights = matrix(gates, hidden);
  const inputBias = floats(gates);
  const recurrentBias = floats(gates);
  const outputWeights = matrix(vocab.length, hidden);
  const outputBias = floats(vocab.length);
  if (offset !== data.byteLength) throw new Error('Unexpected story model length');

  const state = new Float32Array(hidden);
  const input = new Float32Array(gates);
  const recurrent = new Float32Array(gates);
  const logits = new Float32Array(vocab.length);
  numericBytes += state.byteLength + input.byteLength + recurrent.byteLength + logits.byteLength;

  function project(out, weights, bias, vector, start, columns) {
    for (let row = 0; row < out.length; row++) {
      let sum = bias[row];
      const offset = row * columns;
      for (let i = 0; i < columns; i++) sum += weights[offset + i] * vector[start + i];
      out[row] = sum;
    }
  }

  function step(token) {
    project(input, inputWeights, inputBias, embedding, token * width, width);
    project(recurrent, recurrentWeights, recurrentBias, state, 0, hidden);
    for (let i = 0; i < hidden; i++) {
      const r = 1 / (1 + Math.exp(-input[i] - recurrent[i]));
      const z = 1 / (1 + Math.exp(-input[hidden + i] - recurrent[hidden + i]));
      const candidate = Math.tanh(input[2 * hidden + i] + r * recurrent[2 * hidden + i]);
      state[i] = (1 - z) * candidate + z * state[i];
    }
    project(logits, outputWeights, outputBias, state, 0, hidden);
  }

  return { numericBytes, generate: sampler(vocab, state, step, logits) };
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

const cues = {
  花: 'はな', 音: 'notes', 歌: 'notes', 雨: 'rain', 風: 'wind', 空: 'cloud', 雲: 'cloud',
  光: 'shine', 太陽: 'shine', 星: 'stars', 月: 'moon', 鳥: 'bird', 小鳥: 'bird',
  木: 'oak', 枝: 'oak', 葉: 'oak', 林: 'oak', 森: 'oak', 海: 'wave', 波: 'wave', 船: 'ふね',
  時計: 'clock', 町: 'clear', 手紙: 'てがみ', 雪: 'snow', 水: 'stream', 川: 'stream',
  道: 'path', 夢: 'sleep', 帽子: 'ぼうし', 魚: 'fish', 山: 'path', 池: 'stream',
};
const locations = { 町: 'まち', 村: 'まち', 雪: 'ゆきやま', 海: 'うみべ', 船: 'うみべ',
  木: 'もり', 森: 'もり', 林: 'もり', 花: 'はなばたけ', 道: 'おか', 山: 'おか', 川: 'おか' };

function actionCue(text) {
  if (/眠/.test(text)) return 'sleep';
  if (/歌|うたっ|笛|鳴い|聞こえ/.test(text)) return 'notes';
  if (/歩|走/.test(text)) return 'path';
  if (/輝|照らし/.test(text)) return 'shine';
  if (/暮れ/.test(text)) return 'sunset';
  if (/咲い/.test(text)) return 'はな';
  if (/屋根|家/.test(text)) return 'clear';
}

function illustrate(pages, title, friend, random) {
  let place = locations[title] || 'おか', night = false, raining = false;
  let previous;
  return pages.map(({ line, words }) => {
    const text = words.join('');
    place = locations[words.find(w => locations[w])] || place;
    const cue = /白い(小鳥|鳥)/.test(text) ? 'whiteBird'
      : /青い花/.test(text) ? 'あおいはな'
      : cues[words.find(w => cues[w])] || previous || actionCue(text) || cues[title];
    previous = line.endsWith('…') ? cue : null;
    if (/夜|晩/.test(text) || ['moon', 'stars'].includes(cue)) night = true;
    if (/朝|太陽/.test(text)) night = false;
    if (cue === 'rain') raining = true;
    if (['moon', 'stars', 'shine', 'snow'].includes(cue)) raining = false;
    const prop = props.includes(cue) ? cue : null;
    const pose = /飛/.test(text) ? 'fly' : /歩|走|行|帰/.test(text) ? 'run'
      : /持|あげ|くれ/.test(text) ? 'give' : /笑|遊|喜/.test(text) ? 'jump'
      : /いっ|やってき|びっくり/.test(text) ? 'wave' : 'look';
    return { line, friend, place, pose, night, raining, prop, effect: prop ? 'item' : cue,
      side: ['left', 'close', 'right'][Math.floor(random() * 3)] };
  });
}

// Select among the neural logits with a relative probability cutoff.
function sample(logits, ids, random, temperature) {
  let max = -Infinity;
  for (const i of ids) max = Math.max(max, logits[i]);
  let total = 0;
  for (const i of ids) {
    const delta = logits[i] - max;
    total += logits[i] = delta < -3.5 ? 0 : Math.exp(delta / temperature);
  }
  let draw = random() * total;
  for (const i of ids) {
    draw -= logits[i];
    if (draw < 0) return [i, Math.log(logits[i] / total)];
  }
  throw Error('Invalid distribution');
}

// Keep particles and inflections with their heads. Split long sentences near a pause.
function paginate(tokens, friend) {
  const pages = [];
  const groups = [];
  for (const [word, kana, join] of tokens) {
    if (groups.length && (join || word === '、')) {
      groups.at(-1).line += kana;
      groups.at(-1).words.push(word);
    } else groups.push({ line: kana, words: [word] });
  }
  function page(chunk, end) {
    const line = (chunk.map(g => g.line).join('　').replace(/、$/, '') + end).replaceAll('$F', friend);
    pages.push({ line, words: chunk.flatMap(g => g.words) });
  }
  const length = groups.reduce((n, g) => n + g.line.length + 1, 0);
  if (length >= 16) {
    let left = 0, best = Infinity, split;
    for (let i = 0; i < groups.length - 1; i++) {
      left += groups[i].line.length + 1;
      const cost = Math.abs(length / 2 - left) - (groups[i].line.endsWith('、') ? 5 : 0);
      if (left >= 8 && length - left >= 8 && cost < best) {
        split = i + 1;
        best = cost;
      }
    }
    if (split) page(groups.splice(0, split), '…');
  }
  page(groups, '。');
  return pages;
}

// Reject fragments, doubled particles, repeated phrases and common broken
// constructions. This is a limited fluency check, not a Japanese parser.
function readable(text) {
  return /(?:ました|ます|です|でした)$/.test(text)
    && !/(.{2,})\1|[はが].+[はが]/.test(text)
    && !/([のがにをは])、?\1|(を|へ|の中|の上).+\2/.test(text)
    && !/をきま|を来ま|のときを|姿が見て|それになっ|にきき|に聞き|いつもの上|ときの喜|では|にも|なの|にして|のを|[てで][いき]って|[声家木音山川空道]が、?いま/.test(text)
    && !/、[をはがのにか]|ではし|の上を見|声が.*見|[白青赤]い.*[白青赤]い/.test(text)
    && !/ので|であり|といっ|の.+の.+の|思いま|思って|になり|とて|[のに]は|[をがは]して/.test(text)
    && !/^(?:これ|それ)[がはを]|^(?:その|この|あの)、|\$[HF][のが]\$/.test(text);
}

// Rank only newly sampled sentences. Prefer concrete actions, a recurring
// subject and a gentle ending. Penalize repetition outside polite endings.
function rank(candidate, book, first, last) {
  const { text, tokens, ids, logp, chunks } = candidate;
  const { history, familiar, titleId } = book;
  let score = 1.8 * logp / ids.length - .3 * Math.abs(8 - ids.length);
  // Favor short clauses with a single predicate and few modifiers.
  const heads = tokens.filter(([word, , join]) => !join && word !== '、');
  score -= .7 * Math.max(0, heads.length - 3);
  if (/^(その|この|あの)(日|夜|とき|朝|晩)/.test(text)) score += .35;
  if (/を.*(見|聞|ながめ|うたっ|探し|拾っ)|[でへ].*(遊|行|歩|帰)/.test(text)) score += .6;
  for (const s of history) {
    if (text.slice(-7) === s.slice(-7)) score -= 1;
    for (let i = 0; i + 5 < text.length - 2; i++) {
      if (s.includes(text.slice(i, i + 5))) score -= .3;
    }
  }
  tokens.forEach(([word, , join], i) => {
    if (!join && word.length >= 2 && !familiar.has(ids[i])) {
      score -= .35 * history.filter(s => s.includes(word)).length;
    }
  });
  if (chunks.length > 1) score += .3;
  if (!first && text.startsWith(history.at(-1).slice(0, 2))) score -= .6;
  if (ids.some(i => familiar.has(i))) score += .85;
  if (ids.includes(titleId)) score += first ? 3 : last ? 1.5 : .5;
  if (first && /そこ|これ|それ|そのとき/.test(text)) score -= 2;
  if (/\$[HF]/.test(text)) score += .4;
  if (/見|聞|歩|走|飛|遊|笑|喜|眠|帰|咲|歌|輝|光|行|降|吹|乗|うたっ|照らし|踊|ながめ|びっくり/.test(text)) score += .65;
  if (/遊|笑|喜|美し|きれい|輝|光|咲|にこにこ|帰|眠/.test(text)) score += last ? 3 : .5;
  if (/なっ|ありま|いまの|なりま|あって|そのとき|そして、また|からです/.test(text)) score -= .6;
  // Discourage case mismatches and inanimate observers.
  if (/上が|の中が|を、?(輝|咲|吹|喜|飛)|が、?見て|姿|の中を飛/.test(text)) score -= 1.5;
  if (/[花海山川歌雲空月星木石草音声陽波夜][はが].*(見て|見ま|聞|歩|遊|ながめ)/.test(text)) score -= 1.5;
  return score;
}

function sampler(vocab, state, step, logits) {
  const id = word => vocab.findIndex(w => w[0] === word);
  const hero = id('$H'), animal = id('$F'), stop = id('。'), comma = id('、');
  const subject = id('は'), polite = id('まし');
  const topics = vocab.flatMap(([word, , join], i) => cues[word] && !join ? [i] : []);
  const titles = topics.filter(i => !/枝|葉|町|時計|音|道|光|水/.test(vocab[i][0]));
  if (titles.length < 7 || Math.min(hero, animal, stop, comma, subject, polite) < 4) {
    throw Error('Incomplete story vocabulary');
  }
  // Suppress ambiguous readings and constructions that tend to leave
  // dangling clauses when constrained to a short page.
  const skip = new Set(('目 顔 よう ませ いい さん こと もの どこ ところ みんな ながら ちょうど 元気 同じ ' +
    'ころ ほう 方 あちら こちら いろいろ たくさん だけ たり まだ ある そのうち あけ 開け すっかり こんど').split(' '));
  const allowed = vocab.flatMap(([word, kana], i) => i >= 4 && !skip.has(word)
    && !['にち', 'じょう', 'ちゅう', 'しゅ', 'おん'].includes(kana) ? [i] : []);
  const focusIds = [3, hero, animal, ...topics]; // <free> or a subject

  function propose(book, random, first, last) {
    const { titleId, familiar, friend, pages } = book;
    if (last) step(2); // <finish> precedes the final sentence in training.
    const focus = first || random() < (last ? .5 : .23) ? titleId
      : random() < .15 ? animal : sample(logits, focusIds, random, 1.3)[0];
    step(focus);
    const ids = [];
    let logp = 0;
    for (let j = 0; j < 13; j++) {
      if (!j) logits[comma] = logits[stop] = -Infinity;
      if (first && j === 1) logits[subject] += 2;
      for (const i of ids) if (!vocab[i][2] && i !== comma) logits[i] -= 5;
      logits[comma] -= ids.includes(comma) ? 3 : 1;
      if (j && !ids.includes(focus) && focus > 3) logits[focus] += .8;
      for (const i of topics) if (!familiar.has(i) && i !== focus) logits[i] -= 1.5;
      if (j > 3) logits[comma] -= 2;
      if (!ids.includes(titleId)) logits[titleId] += .2;
      if (j > 3) logits[polite] += 1.2;
      logits[stop] += Math.max(0, j - 4) * .52;
      const [t, logProbability] = first && !j ? [hero, 0] : sample(logits, allowed, random, .82);
      logp += logProbability;
      ids.push(t);
      step(t);
      if (t === stop) break;
    }
    if (ids.pop() !== stop || ids.length < 5) return null;
    const tokens = ids.map(i => vocab[i]);
    const text = tokens.map(w => w[0]).join('');
    if ((last && !/ました$/.test(text)) || tokens[0][2] || !readable(text) || (first && !/^\$H[はが]/.test(text))) return null;
    // Different punctuation or a different page break is still the same line.
    const plain = text.replaceAll('、', '');
    if (book.history.some(s => {
      const previous = s.replaceAll('、', '');
      return plain === previous || (plain.length >= 8 && previous.endsWith(plain.slice(-8)));
    })) return null;
    const chunks = paginate(tokens, friend);
    if (chunks.some(({ line }) => line.length < 7 || line.length > 52 || pages.some(p => p.line === line))) return null;
    return { ids, logp, text, tokens, chunks };
  }

  return function generate(random = Math.random, recent = []) {
    state.fill(0);
    step(1); // <start>
    const [titleId] = sample(logits, titles.filter(i => !recent.includes(i)), random, 1.6);
    const friend = friends[Math.floor(random() * friends.length)];
    const familiar = new Set([titleId, hero, animal]);
    const book = { titleId, friend, familiar, pages: [], history: [] };
    // The penultimate sentence may cross this threshold by one page.
    // Leave room for up to two more pages from the final sentence.
    const target = minPages - 1 + Math.floor(random() * (maxPages - minPages - 1));
    while (true) {
      const first = !book.pages.length, last = book.pages.length >= target;
      const before = state.slice(), scores = logits.slice();
      let best;
      // Branch from the accepted prefix. Only advance the persistent
      // recurrent state with tokens that will actually be read.
      const proposals = first || last ? 26 : 18;
      for (let trial = 0; trial < 48 && (!best || trial < proposals); trial++) {
        state.set(before);
        logits.set(scores);
        const candidate = propose(book, random, first, last);
        if (!candidate) continue;
        const score = rank(candidate, book, first, last);
        if (!best || score > best.score) best = { ...candidate, score, state: state.slice(), logits: logits.slice() };
      }
      if (!best) return null;
      for (const i of best.ids) if (topics.includes(i)) familiar.add(i);
      book.history.push(best.text);
      book.pages.push(...best.chunks);
      if (last) break;
      state.set(best.state);
      logits.set(best.logits);
    }
    const [titleWord, title] = vocab[titleId];
    if (!book.history.some(s => s.includes(titleWord))) return null;
    return { title, titleId, friend, pages: illustrate(book.pages, titleWord, friend, random) };
  };
}
