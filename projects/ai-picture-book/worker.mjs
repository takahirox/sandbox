import { loadModel, modelURL, modelByteLimit } from './model.mjs';

const expected = 'afcb1cbea419bf4add97d7e5414eb60cd7437f2aa256e4b2bc2304f8817df3c6';

self.onmessage = async () => {
  try {
    const start = performance.now();
    const response = await fetch(modelURL, { credentials: 'omit', redirect: 'error' });
    if (!response.ok || Number(response.headers.get('Content-Length')) > modelByteLimit) throw Error();
    const bytes = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== expected) throw Error();
    const model = loadModel(bytes);
    const ready = performance.now();
    for (let attempts = 1; attempts <= 5; attempts++) {
      const book = model.generate();
      if (book) {
        postMessage({ ...book, attempts, numericBytes: model.numericBytes,
          initMs: ready - start, inferenceMs: performance.now() - ready });
        return;
      }
    }
  } catch {
    // No fallback books or diagnostic uploads.
  }
  postMessage(null);
};
