import { generateBook, loadModel, modelURL, modelByteLimit } from './model.mjs';

const expected = 'a6e8d948815dc70f9ef71831d34353f398f71cf70033232e48772f4525ec6142';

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
