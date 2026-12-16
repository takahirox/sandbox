import { generateBook, loadModel, modelURL, modelByteLimit } from './model.mjs';

const expected = '237a6f66a6d5fb9afa7abf6a5240904f5094c6523fe0c069cd6eac7c9ace5153';

self.onmessage = async ({ data: recent }) => {
  try {
    const start = performance.now();
    const response = await fetch(modelURL, { credentials: 'omit', redirect: 'error' });
    if (!response.ok || Number(response.headers.get('Content-Length')) > modelByteLimit) throw Error();
    const bytes = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== expected) throw Error();
    const model = loadModel(bytes);
    const ready = performance.now();
    const book = generateBook(model, recent);
    if (book) {
      postMessage({ ...book, numericBytes: model.numericBytes,
        initMs: ready - start, inferenceMs: performance.now() - ready });
      return;
    }
  } catch {
    // No fallback books or diagnostic uploads.
  }
  postMessage(null);
};
