import { generateBook, loadModel, modelURL, modelByteLimit } from './model.mjs';

const expected = '217870c02e10a12747ce5916d0b1eeae82f1677135a1eb6af8e004bd47566019';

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
    // On slower devices return the best complete candidate so far
    // before spending another full pass on ranking.
    const book = generateBook(model, recent, Math.random, () => performance.now() - ready >= 10000);
    if (book) {
      const { title, titleId, friend, attempts, pages } = book;
      postMessage({ title, titleId, friend, attempts, pages, numericBytes: model.numericBytes,
        initMs: ready - start, inferenceMs: performance.now() - ready });
      return;
    }
  } catch {
    // No fallback books or diagnostic uploads.
  }
  postMessage(null);
};
