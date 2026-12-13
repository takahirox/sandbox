// Adapted from the Sandbox kids-ai-quiz QGR1 CPU runtime (MIT).
// A single autoregressive GRU layer, exported from torch.nn.GRU in r/z/n
// order. Expand int8 rows once for fast scalar CPU inference in a worker.
export const modelURL = new URL('./story-v1.bin', import.meta.url);
export const modelByteLimit = 256 * 1024;

export function loadModel(buffer) {
  const data = new DataView(buffer);
  if (buffer.byteLength > modelByteLimit || data.getUint32(0) !== 0x51475231) throw new Error('Unrecognized story model');
  const metaSize = data.getUint32(4, true);
  const width = data.getUint16(8, true);
  const hidden = data.getUint16(10, true);
  const vocab = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, 12, metaSize)));
  if (!Array.isArray(vocab) || vocab[0] !== '<pad>' || vocab[1] !== '<start>' || vocab[2] !== '<end>'
    || vocab[3] !== '\n' || vocab.some(word => typeof word !== 'string')
    || vocab.length > 768 || width < 1 || width > 64 || hidden < 1 || hidden > 128) {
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
    generate(random = Math.random) {
      state.fill(0);
      let token = 1;
      const fields = [];
      for (let field = 0; field < 7; field++) {
        const start = performance.now();
        const words = [];
        do {
          step(token);
          token = sample(random, allTokens);
          if (token < 4) break;
          words.push(vocab[token]);
        } while (words.length < 32);
        if (token !== (field === 6 ? 2 : 3)) return null;
        fields.push({ words, ms: performance.now() - start });
      }
      return parse(fields);
    },
  };
}

const places = ['もり', 'うみべ', 'おか', 'はなばたけ', 'ゆきやま', 'くものうえ'];
const friends = ['うさぎ', 'くま', 'ねこ', 'きつね', 'ぱんだ', 'たぬき'];
const props = ['ほし', 'りんご', 'どんぐり', 'ぼうし', 'ふうせん', 'はな'];
const effects = ['clear', 'rain', 'rainbow', 'notes', 'stars', 'sleep', 'item', 'many', 'bubbles', 'seed', 'tree', 'sunset'];

// Keep the name and all image data out of the worker. Bind recurrent references
// only after sampling. No plot selection or story text lives in the decoder.
export function parse(fields) {
  const header = fields[0].words;
  const [here, there, friend, prop] = header.map(word => word.slice(1));
  if (header.length !== 4 || header.map(word => word[0]).join('') !== '@>+*'
      || !places.includes(here) || !places.includes(there) || here === there
      || !friends.includes(friend) || !props.includes(prop)) return null;
  const pages = [];
  for (const { words, ms } of fields.slice(1)) {
    const [number, location, pose, effect, side, ...sentence] = words;
    const line = sentence.join('');
    if (number !== String(pages.length + 1) || !['here', 'there'].includes(location)
        || !['wave', 'give', 'run', 'jump', 'fly', 'look'].includes(pose)
        || !effects.includes(effect) || !['left', 'right', 'close'].includes(side)
        || !/^(?:[ぁ-んー、。「」_]|\$[HABFP])+。$/u.test(line)
        || line.length < 7 || line.length > 58 || line.split('。').length > 4
        || line.replace(/「[^「」]+」/gu, '').match(/[「」]/u)) return null;
    pages.push({ place: location === 'here' ? here : there, friend, prop, pose, effect, side,
      line: line.replaceAll('_', '　').replaceAll('$A', here).replaceAll('$B', there)
        .replaceAll('$F', friend).replaceAll('$P', prop), ms });
  }
  if (pages.length !== 6 || !pages[0].line.includes('$H')
      || new Set(pages.map(p => p.line)).size < 6 || pages[5].effect !== 'sunset') return null;
  return { friend, pages, headerMs: fields[0].ms };
}
