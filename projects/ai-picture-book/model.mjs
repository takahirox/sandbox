import { minPages, maxPages } from './limits.mjs';

export const modelURL = new URL('./story-v8.bin', import.meta.url);
export const modelByteLimit = 9 * 1024 * 1024;

const context = 448;
const noCompanion = 3; // <untitled> also marks an absent role during training.

// QT01, row-wise int8 weights expanded once per worker. The dimensions
// are fixed so a malformed header can't induce unbounded allocations.
export function loadModel(buffer) {
  const data = new DataView(buffer);
  const width = data.getUint16(8, true), depth = data.getUint8(10), heads = data.getUint8(11);
  if (buffer.byteLength > modelByteLimit || data.getUint32(0) !== 0x51543031 ||
      width !== 256 || depth !== 6 || heads !== 4) throw Error('Unrecognized story model');
  const size = data.getUint32(4, true);
  const vocab = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 12, size)));
  if (!Array.isArray(vocab) || vocab.length !== 5120 ||
      vocab.slice(0, 4).join() !== '<pad>,<book>,<end>,<untitled>' ||
      vocab.slice(4).some(w => !Array.isArray(w) || w.length !== 3
        || typeof w[0] !== 'string' || typeof w[1] !== 'string' || typeof w[2] !== 'boolean'
        || !/^(?:[ぁ-んァ-ヶ一-龥々ー「」、。！？]+|\$[HF])$/u.test(w[0])
        || !/^(?:[ぁ-んー「」、。！？]+|\$[HF])$/u.test(w[1]))) throw Error('Invalid vocabulary');

  let offset = 12 + size, numericBytes = 0;
  function array(n) {
    numericBytes += n * 4;
    return new Float32Array(n);
  }
  function floats(n) {
    const a = array(n);
    for (let i = 0; i < n; i++, offset += 4) a[i] = data.getFloat32(offset, true);
    return a;
  }
  function matrix(rows, columns) {
    const weights = array(rows * columns);
    const scales = floats(rows);
    numericBytes -= scales.byteLength;
    for (let r = 0, i = 0; r < rows; r++) {
      for (let j = 0; j < columns; j++) weights[i++] = data.getInt8(offset++) * scales[r];
    }
    return weights;
  }

  const count = data.getUint32(offset, true);
  if (!count || count > 100000) throw Error('Invalid fingerprint count');
  offset += 4;
  const copies = new Set();
  for (let i = 0; i < count; i++, offset += 4) copies.add(data.getUint32(offset, true));

  const embedding = matrix(vocab.length, width);
  const layers = Array.from({ length: depth }, () => ({
    norm: floats(width), qkv: matrix(3 * width, width), out: matrix(width, width),
    pre: floats(width), up: matrix(3 * width, width), down: matrix(width, 3 * width),
    keys: array(context * width), values: array(context * width),
  }));
  const final = floats(width), head = matrix(vocab.length, width), bias = floats(vocab.length);
  if (offset !== data.byteLength) throw Error('Unexpected story model length');

  const x = array(width), normalized = array(width), wide = array(3 * width);
  const attended = array(width), scores = array(context), logits = array(vocab.length);
  const dim = width / heads;
  function norm(scale) {
    let sum = 0;
    for (let i = 0; i < width; i++) sum += x[i] * x[i];
    const inv = 1 / Math.sqrt(sum / width + 1e-5);
    for (let i = 0; i < width; i++) normalized[i] = x[i] * inv * scale[i];
  }

  // Each head reads only its prefix, including the new key and value.
  // Restarting at position zero makes the previous book inaccessible.
  function attention(layer, pos) {
    const { keys, values } = layer;
    const start = pos * width;
    for (let j = 0; j < width; j += 2) {
      const angle = pos * 10000 ** (-(j % dim) / dim);
      const c = Math.cos(angle), s = Math.sin(angle);
      const q = wide[j], k = wide[width + j];
      wide[j] = q * c - wide[j + 1] * s;
      wide[j + 1] = q * s + wide[j + 1] * c;
      keys[start + j] = k * c - wide[width + j + 1] * s;
      keys[start + j + 1] = k * s + wide[width + j + 1] * c;
    }
    values.set(wide.subarray(2 * width), start);
    attended.fill(0);
    for (let h = 0; h < width; h += dim) {
      let max = -Infinity;
      for (let t = 0; t <= pos; t++) {
        let dot = 0;
        for (let j = h; j < h + dim; j++) dot += wide[j] * keys[t * width + j];
        scores[t] = dot / Math.sqrt(dim);
        max = Math.max(max, scores[t]);
      }
      let sum = 0;
      for (let t = 0; t <= pos; t++) {
        const p = Math.exp(scores[t] - max);
        sum += p;
        for (let j = h; j < h + dim; j++) attended[j] += p * values[t * width + j];
      }
      for (let j = h; j < h + dim; j++) attended[j] /= sum;
    }
  }

  function step(token, pos) {
    x.set(embedding.subarray(token * width, (token + 1) * width));
    for (const layer of layers) {
      norm(layer.norm);
      project(wide, layer.qkv, normalized);
      attention(layer, pos);
      project(x, layer.out, attended, x);
      norm(layer.pre);
      project(wide, layer.up, normalized);
      for (let i = 0; i < wide.length; i++) wide[i] /= 1 + Math.exp(-wide[i]);
      project(x, layer.down, wide, x);
    }
    norm(final);
    project(logits, head, normalized, bias);
    return logits;
  }
  return { numericBytes, generate: sampler(vocab, step, copies) };
}

function project(out, weights, input, residual) {
  for (let r = 0, i = 0; r < out.length; r++) {
    let sum = residual ? residual[r] : 0;
    // All projections have a multiple of four columns. Independent
    // accumulators shorten the dependency chain on mobile CPUs.
    let b = 0, c = 0, d = 0;
    for (let j = 0; j < input.length; j += 4) {
      sum += weights[i++] * input[j];
      b += weights[i++] * input[j + 1];
      c += weights[i++] * input[j + 2];
      d += weights[i++] * input[j + 3];
    }
    out[r] = sum + b + c + d;
  }
}

export const maxAttempts = 8;
const earlyExit = 2.45;

export function generateBook(model, recent, random = Math.random, outOfTime = () => false) {
  let best;
  for (let attempts = 1; attempts <= maxAttempts; attempts++) {
    const book = model.generate(random, recent);
    if (book && (!best || book.score > best.score)) best = book;
    if (best && (best.score >= earlyExit || attempts === maxAttempts || outOfTime())) {
      return { ...best, attempts };
    }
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
  雪だるま: 'snowman', 貝殻: 'かい', 流れ星: 'stars', 鏡: 'かがみ', りんご: 'りんご', 電車: 'train', 太鼓: 'たいこ',
  花: 'はな', 音: 'notes', 歌: 'notes', 雨: 'rain', 風: 'wind', 空: 'cloud', 雲: 'cloud',
  光: 'shine', 太陽: 'shine', 星: 'stars', 月: 'moon', 鳥: 'bird', 小鳥: 'bird',
  木: 'oak', 枝: 'oak', 葉: 'oak', 林: 'oak', 森: 'oak', 海: 'wave', 波: 'wave', 船: 'ふね',
  時計: 'clock', 町: 'clear', 手紙: 'てがみ', 雪: 'snow', 水: 'stream', 川: 'stream',
  種: 'singleSeed', 芽: 'sprout', 影: 'shadow', 本: 'ほん', 風船: 'ふうせん', パン: 'ぱん',
  鈴: 'すず', 虹: 'rainbow', 貝: 'かい', 砂: 'wave', 庭: 'clear', 糸: 'bird',
  道: 'path', 夢: 'sleep', 帽子: 'ぼうし', 魚: 'fish', 山: 'path', 池: 'stream',
};
const locations = { 町: 'まち', 村: 'まち', 雪: 'ゆきやま', 海: 'うみべ', 船: 'うみべ',
  波: 'うみべ', 砂: 'うみべ', 木: 'もり', 森: 'もり', 林: 'もり', 花: 'はなばたけ', 道: 'おか', 山: 'おか', 川: 'おか' };

function actionCue(text) {
  if (/足あと|あしあと/.test(text)) return 'tracks';
  if (/ちりん|ちくたく|ぐうっ/.test(text)) return 'notes';
  if (/台所|だいどころ|おやつ/.test(text)) return 'meal';
  if (/心配|しんぱい|困っ/.test(text)) return 'clear';
  if (/おやすみ|眠|寝/.test(text)) return 'sleep';
  if (/歌|うたっ|笛|鳴い|聞こえ/.test(text)) return 'notes';
  if (/歩|走/.test(text)) return 'path';
  if (/輝|照らし/.test(text)) return 'shine';
  if (/暮れ/.test(text)) return 'sunset';
  if (/咲い/.test(text)) return 'はな';
  if (/屋根|家/.test(text)) return 'clear';
}

function illustrate(pages, title, friend, random) {
  let place = locations[title] || 'おか';
  let night = ['月', '星'].includes(title), raining = false, together = false;
  return pages.map(({ line, words }) => {
    const text = words.join('');
    if (words.includes('$F')) together = true;
    if (/一人で|ひとりで/.test(text) && !words.includes('$F')) together = false;
    // A prop in a longer sentence needn't change the entire setting.
    if (/海辺|砂浜|浜辺|海岸/.test(text)) place = 'うみべ';
    else if (/海の中|海の底/.test(text)) place = 'うみのそこ';
    else if (/図書館/.test(text)) place = 'としょかん';
    else if (/公園|庭/.test(text)) place = 'おか';
    else place = locations[words.find(w => locations[w] && !/^(?:木|花|道)$/.test(w))] || place;
    const cue = /白い(小鳥|鳥)/.test(text) ? 'whiteBird'
      : /青い花/.test(text) ? 'あおいはな'
      : /雨が(?:止|や)|晴れ/.test(text) ? (text.includes('虹') ? 'rainbow' : 'clear')
      : /雪だるま/.test(text) ? 'snowman'
      : /貝殻/.test(text) ? 'かい'
      : cues[words.find(w => cues[w])] || actionCue(text) || cues[title];
    if (/夜|晩/.test(text) || ['moon', 'stars'].includes(cue)) night = true;
    if (/朝|太陽/.test(text)) night = false;
    if (cue === 'rain' && text.includes('雨')) raining = true;
    if (/雨が止|雨がや|雨あがり|晴れ/.test(text) || ['moon', 'stars', 'shine', 'snow'].includes(cue)) raining = false;
    const prop = props.includes(cue) ? cue : null;
    const pose = /飛/.test(text) ? 'fly' : /歩|走|行|帰/.test(text) ? 'run'
      : /持|あげ|くれ|手を|てをつな/.test(text) ? 'give' : /笑|遊|喜|跳|ゆら/.test(text) ? 'jump'
      : /「|言い|うたい|歌|やってき|びっくり|ちくたく/.test(text) || cue === 'notes' ? 'wave' : 'look';
    return { line, friend, together, place, pose, night, raining, prop, effect: prop ? 'item' : cue,
      side: ['left', 'close', 'right'][Math.floor(random() * 3)] };
  });
}

// Paginate only after the model predicts the end of the book. Minimize
// awkward turns over the whole sequence, keeping attached particles,
// inflections and punctuation with their heads.
export function paginate(tokens, friend) {
  const groups = [];
  for (const [word, kana, join] of tokens) {
    const prev = groups.at(-1);
    const line = kana === '$F' ? friend : kana;
    // IPADIC sometimes attaches the first kana of a noun to な.
    // Move the boundary without changing any predicted characters.
    if (prev?.line.endsWith('なか') && kana === 'けら') {
      prev.line = prev.line.slice(0, -1);
      groups.push({ line: 'か' + line, words: [word] });
    } else if (prev && (join || prev.line.endsWith('「'))) {
      prev.line += line;
      prev.words.push(word);
    } else groups.push({ line, words: [word] });
  }
  const n = groups.length;
  const best = Array.from({ length: maxPages + 1 }, () => Array(n + 1));
  best[0][0] = { cost: 0 };
  for (let i = 0; i < n; i++) {
    let text = '';
    for (let j = i + 1; j <= n; j++) {
      text += (text ? '　' : '') + groups[j - 1].line;
      if (text.length > 62) break;
      // Preserve the generated punctuation. Only turn outside dialogue
      // and at an actual boundary, even if that costs us the proposal.
      if (!/[。、」！？]$/u.test(text) || text.lastIndexOf('「') > text.lastIndexOf('」')) continue;
      if (text.length < 8 || text.replaceAll('$H', 'x'.repeat(12)).length > 82) continue;
      const cost = ((text.length - 38) / 16) ** 2 + (text.endsWith('、') ? 4 : 0);
      for (let p = 1; p <= maxPages; p++) {
        const prev = best[p - 1][i];
        if (prev && (!best[p][j] || prev.cost + cost < best[p][j].cost)) {
          best[p][j] = { cost: prev.cost + cost, line: text, start: i };
        }
      }
    }
  }
  let count;
  for (let p = minPages; p <= maxPages; p++) {
    if (best[p][n] && (!count || best[p][n].cost < best[count][n].cost)) count = p;
  }
  if (!count) return null;
  const pages = [];
  for (let j = n; count; count--) {
    const { line, start } = best[count][j];
    pages.push({ line, words: groups.slice(start, j).flatMap(g => g.words) });
    j = start;
  }
  return pages.reverse();
}

// Sample relative to the best logit, so low probability continuations
// cannot swamp the main alternatives in a large vocabulary.
function sample(logits, ids, random, temperature) {
  let max = -Infinity;
  for (const id of ids) max = Math.max(max, logits[id]);
  let sum = 0;
  for (const id of ids) {
    const delta = (logits[id] - max) / temperature;
    sum += logits[id] = delta < -4 ? 0 : Math.exp(delta);
  }
  let draw = random() * sum;
  for (const id of ids) {
    draw -= logits[id];
    if (draw < 0) return [id, Math.log(sum / logits[id])];
  }
  throw Error('Invalid distribution');
}

// Compare only complete normalized readings, before substituting a name
// or animal. These one-way checks can reject a book, never supply prose.
function fingerprint(tokens) {
  let hash = 2166136261;
  for (const [, kana] of tokens) {
    for (const c of kana) {
      if (!'　…。、「」！？'.includes(c)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
    }
  }
  return hash >>> 0;
}

// Resolve readings that depend on nearby words or inflections. Keep the
// original surface forms for illustration and the model IDs for copy checks.
export function readings(tokens) {
  const pairs = { 一人: 'ひとり', 二人: 'ふたり', 一匹: 'いっぴき', 一歩: 'いっぽ',
    一本: 'いっぽん', 一つ: 'ひとつ', 二つ: 'ふたつ', 大喜び: 'おおよろこび' };
  const single = { 木の下: 'きのした', 木の実: 'きのみ', 土: 'つち' };
  const result = [];
  for (let i = 0; i < tokens.length; i++) {
    const [word, kana, join] = tokens[i];
    const next = tokens[i + 1];
    const pair = word + next?.[0];
    const weather = word === '降り' && tokens.slice(Math.max(0, i - 3), i)
      .some(([noun]) => noun === '雨' || noun === '雪');
    if (pairs[pair]) {
      result.push([pair, pairs[pair], false]);
      i++;
    } else {
      // 叩きたい takes a verb stem. 潜り distinguishes diving into
      // something (海に) from passing through it (門を).
      const reading = weather ? 'ふり'
        : word === '叩き' && /^(?:たい|まし|ます|ながら|始め)$/.test(next?.[0]) ? 'たたき'
        : word === '潜り' && /^[にへ]$/.test(tokens[i - 1]?.[0]) ? 'もぐり'
        : word === '後' && tokens[i - 1]?.[0] === 'を' ? 'あと'
        : word === '水' && next?.[0] === 'を' ? 'みず'
        : single[word] || kana;
      const independent = (word === '水' || word === '後') && reading !== kana;
      result.push([word, reading, !independent && (join || result.at(-1)?.[0] === 'お')]);
    }
  }
  return result;
}

const asks = /^(?:聞き|聞い|聞く|尋ね|尋ねる|たずね)$/;
const answers = /^(?:答え|答える|こたえ|返し)$/;
const says = /^(?:言い|言っ|言う|叫び|叫ん)$/;
const characters = new Set(('$F 友達 友だち ともだち 親友 仲間 お母さん お父さん おばあさん おじいさん ' +
  '子 男の子 女の子 妖精 精霊 魔女 魔法使い ロボット 動物 生き物 鳥 小鳥 魚 犬 猫 うさぎ 虫 蝶 蝶々 カメ カエル').split(' '));

// A complete tag can introduce the quote (魚は答えました。「…」).
// Otherwise the speaker alone may precede it (魚は「…」と答えた).
function beforeQuote(words, end, lastTag) {
  let verb;
  if (words[end - 1] === '。') {
    end--;
    if (words[end - 1] === 'た') end--;
    if (words[end - 1] === 'まし' || words[end - 1] === 'ます') end--;
    verb = words[--end];
    // Don't reuse the preceding quote's trailing tag for this turn.
    if (end === lastTag || !(asks.test(verb) || answers.test(verb) || says.test(verb))) return {};
  }
  if (words[end - 1] === '、') end--;
  return /^[はがも]$/.test(words[end - 1]) ? { speaker: words[end - 2], verb } : {};
}

// Inspect predicted words before pagination or name substitution. Keep speech
// separate from narration: a character's wish isn't an accomplished action.
export function hasNarrativeConflict(words) {
  const text = words.join('');
  // A name can't fill two roles in a chase. Reject incomplete predicates
  // and cliffhangers before any bonus for the resolution of an earlier goal.
  if (/(?:小さな|近くにいた|そばにいる)\$H|\$[HF]と(\$[HF])[はが][^。「」]{0,8}\1の後を追/.test(text)
      || /ものできました|一羽の(?:小さな)?(?:虫|犬|魚)|でしょうか。$/.test(text)
      || /頂上に着[^。]*。(?:(?!下山|降り|翌日|次の山).)*登り続け/.test(text)
      || /([^。、！？「」]{3,})や\1|(?:青い|緑色の|赤い|白い|黒い)(肌|髪|目)[^。]*色の\2/u.test(text)
      || /(雨|雪)が降って[^。]*。[^。]*\1が降るかもしれ/u.test(text)) return true;
  const started = new Set(), made = new Set();
  let hasPartner = false;
  let quote, quoteStart, asker, lastTag, subject, previousSubject;
  for (let i = 0; i < words.length; i++) {
    const word = words[i], next = words[i + 1];
    // These stems take ます or たい, but need a sound change before た/て.
    // Match whole tokens so that e.g. 生きた and 行きたい remain possible.
    if (/^(?:た|て|たり|たら|ない)$/.test(next)
        && /^(?:いき|行き|帰り|走り|作り|なり|歩き|聞き|書き|遊び|飛び|読み|泳ぎ|持ち|思い|笑い|歌い|驚き|喜び|呼び)$/.test(word)) return true;
    // An adjective takes くて or くなっていて, not the progressive くていて.
    if (word.endsWith('く') && next === 'て' && words[i + 2] === 'い'
        && /^(?:て|た|まし|ます)$/.test(words[i + 3])) return true;

    if (word === '「') {
      subject = previousSubject = undefined;
      quoteStart = i;
      quote = beforeQuote(words, i, lastTag);
    }
    if (word === '」' && quote) {
      let { speaker, verb } = quote;
      quote = undefined;
      if (!verb) {
        let j = i + 1;
        if (words[j] === 'と') j++;
        if (words[j] === '、') j++;
        if (/^[はがも]$/.test(words[j + 1])) {
          speaker = words[j];
          j += 2;
          if (words[j] === '、') j++;
        }
        verb = words[j];
        lastTag = j;
      }
      if (speaker && speaker === asker && (answers.test(verb) || (says.test(verb)
          && /^(?:もちろん|はい|そうだよ|そうです)/.test(words.slice(quoteStart + 1, i).join(''))))) return true;
      // Even a tree or a disembodied voice can be the other speaker.
      if (speaker ? speaker !== '$H' : answers.test(verb)) hasPartner = true;
      asker = asks.test(verb) ? speaker : undefined;
    }
    if (quote) continue;

    // Check the cast at the first joint action. A wish in quotes or a
    // character introduced later cannot account for 二人 in narration.
    const pair = word === 'ふたり' || word === '二人' || (word === '人' && words[i - 1] === '二');
    if (!hasPartner && pair && /^[はがもで]$/.test(next)) return true;
    // The model splits 宇宙人 as well as the counters 一人 and 二人.
    if (characters.has(word) || (word === '人' && !/^[一二]$/.test(words[i - 1]))
        || /^出会[っいう]$/.test(word)) hasPartner = true;

    if (word === '。') {
      previousSubject = subject;
      subject = undefined;
    }
    // In ましたが the が joins clauses and does not name a new subject.
    if (word === 'は' || (word === 'が' && words[i - 1] !== 'た')) subject = words[i - 1];
    if (word === 'を' && subject && subject === words[i - 1] && /^助け/.test(next)) return true;
    // そこで、近くにいる… can introduce an interlocutor in the next
    // sentence. A new explicit subject takes precedence over the last one.
    if (word === '$H' && (subject ?? previousSubject) === word) {
      const interaction = words.slice(i + 1, i + 5).join('');
      const location = words.slice(Math.max(0, i - 5), i).join('');
      if (subject && /通りかかった$/.test(location) && /^[がは](?:声をかけ|話しかけ)/.test(interaction)) return true;
      if (/^(?:に(?:声をかけ|話しかけ|近づ|出会|会い)|と(?:出会|一緒)|を(?:呼び|誘))/.test(interaction)) {
        if (subject || /(?:近く|そば)に(?:いる|いた)$/.test(location)) return true;
      }
    }

    // Match the same object and action across inflections. Only a small
    // set of unambiguous predicates count. A goal or an unsuccessful
    // attempt doesn't complete the task. Allow explicit restarts.
    if (/^(?:翌日|再び|また|新しい|別|壊れ|溶け)$/.test(word)) {
      started.clear();
      made.clear();
    }
    if (!/^[をがはに]$/.test(word)) continue;
    const object = words[i - 1];
    const predicate = words.slice(i + 1, i + 8).join('').replace(/^つく/, '作');
    const result = /^[がは]$/.test(word)
      && /^(?:(?:でき|完成し)(?:ました|た)|出来上が(?:りました|った))[。！]/.test(predicate);
    if (!result && !/^[をに]$/.test(word)) continue;
    const action = result ? '作' : predicate.match(/^(?:作|描|植え|建て|登|歌|書|読|乗|集め|探|持って帰)/)?.[0];
    if (!action) continue;
    const key = object + ':' + action;
    const ending = predicate.slice(action.length);
    const beginning = /^[いきしみり]?始め/.test(ending);
    const decision = /^[うくすむる]ことに(?:し|決め)/.test(ending);
    if (started.has(key) && (beginning || decision)) return true;
    if (beginning || /^[っいん]?[てで]い(?:まし|た)/.test(ending)) started.add(key);
    if (result || /^(?:[いきしみり]?ました|[っい]?た|んだ)[。！]/.test(ending)) {
      if (action === '作') {
        if (made.has(object)) return true;
        made.add(object);
      }
      started.add(key);
    }
  }
  return false;
}

// Short clauses can describe the same event with different endings. Keep
// this a ranking signal: repeated actions can be deliberate in a read-aloud.
export function hasRepeatedAction(words) {
  const recent = new Map();
  let quoted = false, position = 0, subject, purpose;
  for (let i = 0; i + 2 < words.length; i++) {
    const word = words[i];
    if (word === '「') quoted = true;
    if (word === '」') quoted = false;
    if (quoted) continue;
    position++; // Keep nearby actions in range across a line of dialogue.
    if (word === '。' || word === '」') subject = purpose = undefined;
    if (/^(?:翌日|再び|また|もう一度|何度も|新しい|別|落とし|戻っ|戻り|現れ)$/.test(word)) recent.clear();

    // Allow doubled emphasis, but discount a third consecutive copy
    // even across pauses (高く高く、高く上がった).
    if (word.length > 1) {
      const second = words[i + 1] === '、' ? i + 2 : i + 1;
      const third = words[second + 1] === '、' ? second + 2 : second + 1;
      if (word === words[second] && word === words[third]) return true;
    }

    // A second description of carrying something home can omit the object.
    if (/^(?:持っ|持ち帰[りっ])$/.test(word)) {
      const clause = words.slice(i, i + 12).join('');
      if (/^(?:持って帰|持ち帰)(?:り、|って、?)(?:(?:家|うち)[へに])?(?:持って帰|持ち帰)/.test(clause)) return true;
    }

    const noun = words[i - 1];
    // 友達を作る and 友達になる can narrate the same outcome.
    const friendship = noun === '友達' && word === 'に' && /^な[りっる]$/.test(words[i + 1]);
    const object = word === 'を' || friendship;
    let start = i + 1;
    if (!object) {
      if (!/^[はがも]$/.test(word)) continue;
      subject = noun;
      if (/^[にへ]$/.test(words[start + 1])) start += 2; // 静かに消えた, 空へ飛んだ
      // Restrict subject matches to changes of state or position. Repeated
      // speech tags, reactions and names are common even in good stories.
      if (!/^(?:消え|揺れ|近づ[いき]|離れ|飛[びん]|飛び立[ちっ]|止ま[りっ])$/.test(words[start])) continue;
    }
    const verb = words[start], ending = words[start + 1];
    // 作ることができた reports success, unlike a decision (ことにした)
    // or a failed attempt (ことができなかった).
    const succeeded = ending === 'こと' && words[start + 2] === 'が'
      && words[start + 3] === 'でき' && narratedPast(words, start + 3);
    let stem = verb;
    if (friendship) stem = '作';
    else if (/^(?:作[りっるれ]|拾[いっう]|近づ[いき]|飛[びん]|飛び立[ちっ]|止ま[りっ])$/.test(verb)
        || (succeeded && verb.endsWith('る'))) stem = verb.slice(0, -1);
    // Flying to two different places can represent progress.
    const destination = start > i + 1 && stem !== '消え' ? words[i + 1] : '';
    const key = noun + (object ? 'を' : 'が') + destination + stem;
    if (ending === 'ため') purpose = key;
    if (ending === 'こと' && words[start + 2] === 'に' && key === purpose) return true;
    // Count narrated actions, excluding wishes, plans and negative forms.
    if (!succeeded && !/^(?:まし|た|て|で|だ|ながら|、)$/.test(ending)) continue;
    const previous = recent.get(key);
    if (previous && position - previous.position <= 24
        && (!subject || !previous.subject || previous.subject === subject)) return true;
    recent.set(key, { position, subject });
  }
  return false;
}

// Pair an intention or problem with a later development. Only narration
// can supply the outcome. A second wish or an offer in dialogue cannot.
const developments = [
  [/^(?:探し(?:たい|に|始め|まし)|探す(?:ことに|決心)|探そう|なくし|落とし|見つからな|見つかりません)/, /^見つ(?:け|かり|かっ)$/],
  [/^(?:作りたい|作ろう|作る(?:ことに|ため))/, /^(?:作[りっ]|でき|完成|出来上が[りっ])$/],
  [/^(?:飛びたい|飛ぼう|飛ぶことに)/, /^飛(?:び|ん|べ|び立[ちっ]|び回[りっ])$/],
  [/^(?:帰りた[いく]|戻りた[いく]|迷子にな|道に迷)/, /^(?:帰|戻)[りっれ]$/],
  [/^(?:助けて[！。」]|助けよう|助ける(?:ことに|ため))/, /^(?:助け|助かっ|救[いっ]|元気)$/],
  [/^(?:知りた[いく]|教えて(?:あげる|ほしい|[！。」])|知っているよ)/, /^(?:知[りっ]|教え|教わ[っり]|分か[りっ]|わか[りっ])$/],
  [/^(?:歌いたい|歌おう|歌うことに)/, /^歌[いっえ]$/],
];

function narratedPast(words, i) {
  // Match whole auxiliaries so たい and たく never count as た.
  if (words[i] === '完成' && words[i + 1] === 'し') i++;
  if (words[i] === '元気') {
    if (words[i + 1] !== 'に' || !/^な[っり]$/.test(words[i + 2])) return false;
    i += 2;
  }
  if (/^[てで]$/.test(words[i + 1]) && /^(?:くれ|しまい|しまっ|い)$/.test(words[i + 2])) i += 2;
  return /^(?:た|だ|まし)$/.test(words[i + 1]);
}

export function developmentScore(words) {
  const done = new Set(), begun = new Set();
  const pending = new Map(), sources = new Map();
  const opened = new Set(), visited = new Set();
  const reading = new Set(), gone = new Map(), found = new Map(), returned = new Set();
  let resolved = false, quoted = false, friends = false;
  let speaker, recipient, place, destination;
  for (let i = 0; i < words.length; i++) {
    const word = words[i], particle = words[i - 1], noun = words[i - 2];
    const object = particle === 'を' ? noun : undefined;
    const subject = /^[はが]$/.test(particle) ? noun : undefined;
    if (word === '「') quoted = true;
    if (word === '」') quoted = false;
    if (!quoted && (word === '。' || word === '」')) place = speaker = recipient = undefined;
    const phrase = words.slice(i, i + 7).join('');
    const past = !quoted && narratedPast(words, i);
    // An explicit reveal can settle a search even without 見つける.
    // Require a named object in the request and a container with contents.
    const search = developments[0][0];
    if (!quoted && /^(?:中に|中から)/.test(phrase)
        && /^宝(?:物)?$/.test(pending.get(search))
        && /(?:入って|詰まって|出てき|ありました)/.test(words.slice(i, i + 24).join('').split(/[。「]/)[0])) {
      pending.delete(search);
      resolved = true;
    }
    for (const [goal, outcome] of developments) {
      if (goal.test(phrase)) {
        pending.set(goal, object);
      } else if (past && pending.has(goal) && outcome.test(word)) {
        const target = pending.get(goal);
        const result = object ?? subject;
        if (target && result && target !== result && !/^(?:私|僕|それ|これ)$/.test(target)
            && !/^(?:それ|これ)$/.test(result)) continue;
        pending.delete(goal);
        resolved = true;
      }
    }

    // Track an intended destination through to arrival. An intermediate
    // stop is possible, but travelling in the opposite time direction is suspect.
    if (word === 'に' || word === 'へ') {
      const to = particle === '世界' && noun === 'の' ? words[i - 3] : particle;
      if (visited.has(to) && /^[にへ]行(?:きた[いく]|こう)/.test(phrase)) return -2;
      if (!quoted && /^[にへ](?:着[いき]|行[きっ]|たどり着)/.test(phrase)
          && narratedPast(words, i + 1)) visited.add(to);
      if (to !== '一緒' && /^[にへ]行(?:きたい|けるかも|こう|くことに)/.test(phrase)) destination = to;
      if (destination && !quoted && /^[にへ](?:着[いき]|行[きっ]|たどり着|飛び立)/.test(phrase)
          && narratedPast(words, i + 1)) {
        if (destination === to) {
          resolved = true;
          destination = undefined;
        } else if (/^(?:過去未来|未来過去)$/.test(destination + to)) return -2;
      }
    }
    // A warning can appear in dialogue after the event has already happened.
    if (subject && gone.get(subject) === word && /^(?:ちゃう|そう|てしまう)/.test(phrase.slice(word.length))) return -2;
    if (friends && /^友達にな(?:ろう|りたい)/.test(phrase)) return -2;
    if (quoted) {
      if (speaker && object && /^知っている/.test(phrase)) sources.set(object, speaker);
      continue;
    }

    // Remember both parties to an exchange, including plural tags such
    // as 星たちが子に「…」. Asking the source to explain is fine.
    const actor = particle === 'たち' ? noun : particle;
    if (/^[はが]$/.test(word)) speaker = actor;
    if (word === 'に') recipient = actor;
    if (recipient && object && sources.get(object) === recipient && /^教え(?:たい|よう|まし|た。)/.test(phrase)) return -2;

    if (/^(?:また|再び|翌日|別|新しい|もう一度)$/.test(word)) {
      done.clear();
      begun.clear();
      friends = false;
      opened.clear();
      visited.clear();
      reading.clear();
      found.clear();
      returned.clear();
      gone.clear();
    }
    // Compare verb stems across inflections. An action can be complete
    // even in a noun modifier (描いた絵) or begun without a direct object.
    const stem = word.match(/^([一-龥]+)[ぁ-ん]$/u)?.[1];
    if (stem) {
      const key = stem + ':' + (object ?? '');
      const next = words[i + 1];
      if (next === '始め' && narratedPast(words, i + 1)) begun.add(key);
      if (past) done.add(key);
      const ending = phrase.slice(word.length);
      if (done.has(key) && ending.startsWith('のを楽しみ')) return -2;
      if (ending.startsWith('ことに') && (begun.has(key)
          || (object && words[i - 3] === 'た' && words[i - 4]?.slice(0, -1) === stem))) return -2;
    }

    if (word === 'で') place = particle === '中' && noun === 'の' ? words[i - 3] : particle;
    if (object && /^開[きけい]$/.test(word) && (past || /^[てと、]$/.test(words[i + 1]))) {
      if (reading.has(object) || opened.has(object)) return -2;
      opened.add(object);
    }
    if (!past) continue;
    if (noun === '友達' && particle === 'に' && /^な[りっ]$/.test(word)) {
      if (friends) return -2;
      friends = true;
    }
    if (subject) {
      if (/^(?:溶け|消え|壊れ|倒れ)$/.test(word)) gone.set(subject, word);
      if (/^(?:現れ|戻っ|直っ|戻り|起き上がっ)$/.test(word)) gone.delete(subject);
    }
    if (object) {
      if (/^読[んみ]$/.test(word)) reading.add(object);
      if (word === '閉じ') {
        reading.delete(object);
        opened.delete(object);
      }
      if (place && word === '見つけ') found.set(object, place);
    }
    // XをYに戻す presupposes displacement. Carrying a different item
    // elsewhere does not move X, and a second return needs a new move.
    const item = /^[にへ]$/.test(particle) && words[i - 3] === 'を' ? words[i - 4] : object;
    if (item && /^(?:運[びん]|拾[いっ]|持ち帰[りっ]|連れ)$/.test(word)) {
      found.delete(item);
      returned.delete(item);
    }
    if (item && word === '戻し') {
      if (returned.has(item) || found.get(item) === noun) return -2;
      returned.add(item);
    }
  }
  if (pending.size || destination) return -.9;
  return resolved ? .65 : 0;
}

function sampler(vocab, step, copies) {
  const topics = new Set(('星 花 雪 風 海 帽子 月 雨 雲 鳥 手紙 船 種 影 本 風船 時計 歌 パン 鈴 ' +
    '木 森 空 魚 光 山 川 雪だるま 太陽 波 貝 小鳥 虹 池 鏡 りんご 電車 太鼓').split(' '));
  const motifs = new Set([...topics, ...('宇宙 妖精 石 村 絵 動物 願い 水 魔法 ロボット 生き物 貝殻 宝物 ' +
    '宝 精霊 音楽 道 地図 虫 家 町 秘密 流れ星 箱 庭 飛行機 城 島 色 蝶 音 砂 葉 木の実 枝 夜空 巣 ' +
    'お母さん お父さん おばあさん おじいさん 家族 犬 花びら 橋 窓 時計台').split(' ')]);
  const details = vocab.flatMap(([word, , join], i) => motifs.has(word) && !join ? [i] : []);
  const companion = vocab.findIndex(w => w[0] === '$F');
  const titles = vocab.flatMap(([word, , join], i) => topics.has(word) && !join ? [i] : []);
  const hero = vocab.findIndex(w => w[0] === '$H');
  const time = vocab.findIndex(w => w[0] === '時間');
  const stop = vocab.findIndex(w => w[0] === '。');
  if (titles.length !== topics.size || time < 4 || companion < 4 || hero < 4 || stop < 4) throw Error('Incomplete vocabulary');
  const allowed = vocab.flatMap(([word], i) => i >= 4 && !/怖|悪魔|戦|争|殴|殺|死|血|裸/.test(word) ? [i] : []);
  // Frequent generic words can dominate sampling at read-aloud temperature.
  // A logit discount leaves them available when the context supports them.
  const common = vocab.flatMap(([word], i) =>
    /^(?:みんな|遊ん|遊ぶ|遊び|楽しい|一緒|思い出|冒険|願い|魔法|大切|幸せ|特別|心|学び|夢|感じ|気づき|勇気)$/.test(word) ? [i] : []);
  allowed.push(2); // End of the whole narrative, distinct from a sentence stop.

  function rank(ids, words, surface, { titleId, motif, role, meanCost }) {
    const opening = ids.slice(0, Math.ceil(ids.length * .4));
    const ending = ids.slice(Math.floor(ids.length * .7));
    const callback = opening.some(id => details.includes(id) && ending.includes(id));
    const cast = role === companion ? ids.slice(0, Math.ceil(ids.length * .65)).includes(companion)
      : !ids.includes(companion);
    const repeatedAction = hasRepeatedAction(words);
    const repeated = repeatedAction || /(.{12,}).+\1|([^。、「」]{3,})[^。、「」]{0,4}、\2/u.test(surface);
    const summary = /楽しい(?:時間|思い出|冒険|日々)|心に残|胸に刻|楽しく過ご|大切に(?:し|する)|ことを学|ことを誓|心が満た|幸せな気持ち/.test(surface);
    // A mention in passing or a contrast word alone says little about
    // continuity. Prefer a sustained topic and fluent, economical prose.
    const focused = opening.includes(titleId) && ending.includes(titleId);
    const lateArrival = /\$Fと[^。]*。.*(?:\$Fが(?:現れ|やってき|来ま)|\$Fを呼)/.test(surface);
    // Consecutive single kana can be the fallback spelling of a word
    // outside the vocabulary. Penalize the risk without banning such words.
    const fragmented = words.some((word, i) => !vocab[ids[i]][2] && /^[ぁ-ん]$/.test(word)
      && !/^[いしお]$/.test(word) && /^[ぁ-ん]$/.test(words[i + 1]));
    // Penalize circular descriptions (a tree on top of a tree)
    // and new turns with no room left for a response.
    const circular = words.some((word, i) => motifs.has(word)
      && /^(?:の[中上下]|に)/.test(words.slice(i + 1, i + 3).join(''))
      && words.slice(i + 2, i + 8).join('').split(/[。「」]/)[0].includes(word));
    const lateTurn = /(?:しかし|でも|突然|ある日)[^。]*。(?:[^。]*。)?$/.test(surface)
      || /(?:こと(?:にし|に決め|を決め)|始め|気づい|思いつい)(?:まし)?た。$/.test(surface);
    // Longer stories can circle around one detail in different words.
    // Discount repeated explanations and abstract lessons. Prefer actions
    // that change something in the second half, outside quoted intentions.
    const narration = surface.replace(/「[^」]*」/gu, '');
    const result = /(?:届[いき]|取り戻し|助け|咲[いき]|渡し|返し|直[しっ]|受け取[りっ]|分け|贈[りっ]|見つ(?:け|かっ|かり)|持ち帰[りっ]|戻[りっ]|完成し|開け|開[いき]|作[っり]|降り)(?:てくれ|まし)?た(?!い|く)/.test(
      narration.slice(Math.floor(narration.length / 2)));
    // A repeated action can itself trigger both outcome bonuses. Keep
    // unresolved goals as penalties even when withholding those bonuses.
    const development = developmentScore(words);
    const progress = repeatedAction ? Math.min(0, development) : development + .8 * Number(result);
    const abstract = (surface.match(/自分の力|夢|信じ|心の中|努力|勇気|大切|気づ|思い出|守り神|感じ|本当の|精霊/g) || []).length;
    const counts = new Map();
    for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
    const recycled = details.some(id => counts.get(id) > 10);
    // Give average surprise more weight than a single incidental callback.
    // Center it at 0.65 nats per token to keep the existing score scale.
    return progress - .4 * abstract - Number(recycled)
      + .5 * Number(callback) + .35 * Number(ids.includes(motif)) + .45 * Number(cast)
      + .3 * Number(focused) + .45 * Number(surface.includes('「'))
      + 4 * (.65 - meanCost) - Math.max(0, 250 - ids.length, ids.length - 310) / 55
      - 1.2 * Number(repeated) - .65 * Number(summary) - Number(lateArrival) - Number(fragmented)
      - Number(circular) - .6 * Number(lateTurn);
  }

  return function generate(random = Math.random, recent = []) {
    const [titleId] = sample(step(1, 0), titles.filter(i => !recent.includes(i)), random, 4.5);
    const [titleWord, title] = vocab[titleId];
    const [motif] = sample(step(titleId, 1), details.filter(i => i !== titleId), random, 1.1);
    // The corpus also contains solo adventures. Let the learned plan
    // choose the cast instead of forcing a companion into every story.
    const [role] = sample(step(motif, 2), [companion, noCompanion], random, 1);
    step(role, 3);
    const ids = [hero];
    let quoted = false, surprise = 0, total = 0;
    const sentences = new Set();
    let sentence = '';
    for (let pos = 4; pos < context; pos++) {
      const logits = step(ids.at(-1), pos);
      for (const i of common) logits[i] -= ids.includes(i) ? 1.5 : .85;
      if (vocab[ids.at(-1)][0] === '楽しい') logits[time] -= 2;
      // Reduce the chance of verbatim loops without banning repeated names,
      // dialogue tags or sentence endings.
      if (ids.length >= 6) {
        for (let i = 5; i < ids.length; i++) {
          if (ids[i - 1] === ids.at(-1) && ids[i - 2] === ids.at(-2) && ids[i - 3] === ids.at(-3)
              && ids[i - 4] === ids.at(-4) && ids[i - 5] === ids.at(-5)) logits[ids[i]] -= 1.5;
        }
      }
      // Let the network close the book after a resolution instead of
      // starting a second adventure or appending a generic summary.
      if (ids.at(-1) !== stop || quoted || pos < 225 || sentences.size < 14) logits[2] = -Infinity;
      else logits[2] += Math.min(3, .65 + Math.max(0, pos - 270) / 24);
      const [token, cost] = sample(logits, allowed, random, .58);
      // Discard a run of unlikely continuations before it derails the
      // narrative. An isolated unusual word is fine.
      total += cost;
      surprise = Math.max(0, surprise + cost - 1.65);
      if (surprise > 14) return null;
      if (token === 2) {
        if (quoted || ids.at(-1) !== stop || !ids.includes(titleId)) return null;
        const tokens = ids.map(i => vocab[i]);
        if (copies.has(fingerprint(tokens))) return null;
        const friend = friends[Math.floor(random() * friends.length)];
        const words = tokens.map(t => t[0]);
        const surface = words.join('');
        // Discard common role collisions and immediate loops such as XのX.
        if (hasNarrativeConflict(words)
            || /^\$Hが(?:住ん|いた。)|花子|太郎|新しい\$F|たくさんの\$F|\$Fがたくさん|\$Fができ/u.test(surface)
            || /(?:一人|近く|友達)の\$H|\$F[はがも]集ま|[をがはに]。$/.test(surface)
            || /(\$[HF])[やとの]\1|\$[HF]はただの|\$Fに(?:なり|なっ)|\$Fを(?:作|つく)|(.{4,})\2/u.test(surface)
            || ids.some((id, i) => !vocab[id][2] && /[一-龥]/u.test(vocab[id][0]) && ids[i+2] === id && vocab[ids[i+1]][0] === 'の')) {
          return null;
        }
        const pages = paginate(readings(tokens), friend);
        if (!pages || new Set(pages.map(p => p.line)).size !== pages.length) return null;
        const score = rank(ids, words, surface, { titleId, motif, role, meanCost: total / ids.length });
        const reading = tokens.map(t => t[1]).join('');
        return { title, titleId, friend, score, surface, motif, reading,
          pages: illustrate(pages, titleWord, friend, random) };
      }
      const word = vocab[token][0];
      if (word === '、' && !sentence) return null;
      if (word === '「' || word === '」') {
        if (quoted === (word === '「')) return null;
        quoted = !quoted;
      }
      if (token === stop) {
        if (sentence.length === 0 || sentences.has(sentence)) return null;
        sentences.add(sentence);
        sentence = '';
      } else if (word !== '、') sentence += vocab[token][1];
      ids.push(token);
    }
    return null;
  };
}
