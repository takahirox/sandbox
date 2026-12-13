// Adapted from the Sandbox kids-ai-quiz QGR1 CPU runtime (MIT).
// A single autoregressive GRU layer, exported from torch.nn.GRU in r/z/n
// order. Expand int8 rows once for fast scalar CPU inference in a worker.
import { minPages, maxPages } from './limits.mjs';

export const modelURL = new URL('./story-v3.bin', import.meta.url);
export const modelByteLimit = 512 * 1024;

export function loadModel(buffer) {
  const data = new DataView(buffer);
  if (buffer.byteLength > modelByteLimit || data.getUint32(0) !== 0x51475231) throw new Error('Unrecognized story model');
  const metaSize = data.getUint32(4, true);
  const width = data.getUint16(8, true);
  const hidden = data.getUint16(10, true);
  const vocab = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 12, metaSize)));
  if (!Array.isArray(vocab) || vocab[0] !== '<pad>' || vocab[1] !== '<start>' || vocab[2] !== '<end>'
    || vocab[3] !== '\n' || vocab.some(word => typeof word !== 'string')
    || vocab.length > 1536 || width < 1 || width > 64 || hidden < 1 || hidden > 192) {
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

  function sample(random, allowed) {
    let max = -Infinity;
    for (const i of allowed) max = Math.max(max, logits[i]);
    let total = 0;
    for (const i of allowed) {
      // Temperature 0.85, dropping tokens below 3% of the most probable token.
      const weight = Math.exp((logits[i] - max) / 0.85);
      total += logits[i] = weight >= 0.03 ? weight : 0;
    }
    let target = random() * total;
    for (const i of allowed) {
      target -= logits[i];
      if (target < 0) return i;
    }
    return 2;
  }

  const allTokens = Array.from({ length: vocab.length - 2 }, (_, i) => i + 2);
  return {
    numericBytes,
    generate(random = Math.random, recent = []) {
      state.fill(0);
      let token = 1, titleId;
      const fields = [];
      for (let field = 0; field <= maxPages; field++) {
        const start = performance.now();
        const words = [];
        do {
          step(token);
          // Only the initial title draw sees the last few vocabulary IDs.
          const opening = token === 1;
          token = sample(random, opening ? allTokens.filter(i => !recent.includes(i)) : allTokens);
          if (opening) titleId = token;
          if (token < 4) break;
          words.push(vocab[token]);
        } while (words.length < 8);
        if (token !== 2 && token !== 3) return null;
        if (field) {
          // The last phrase carries its punctuation and illustration cues.
          const tail = words.pop()?.split(':');
          if (tail?.length !== 4) return null;
          const [text, pose, cue, place] = tail;
          const side = ['left', 'right', 'close'][Math.floor(random() * 3)];
          words.push(text.slice(0, -1), text.at(-1), pose + ':' + cue, place, side);
        }
        fields.push({ words, ms: performance.now() - start });
        if (token === 2) return parse(fields, titleId);
      }
      return null; // Never truncate a continuation into an ending.
    },
  };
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
export const props = 'おうかん かい かがみ すず たいこ たこ てがみ はな ぱん ふうせん ふで ふね ほし ほん ぼうし りんご'.split(' ');
export const effects = 'bubbles buns clear door fish halves meal notes rain rainbow seed shadow sleep snowman stars sunset tracks train tree'.split(' ');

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
