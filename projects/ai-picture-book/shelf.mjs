// Atomic count + insert across tabs. Read covers separately from full books.
import { maxPages } from './limits.mjs';

export const bookLimit = 12;
export const pageLimit = 512 * 1024;
const imageBudget = 6 * 1024 * 1024;

function transaction(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('sandbox-picture-books', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('books');
      open.result.createObjectStore('covers');
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(['books', 'covers'], mode);
        tx.onabort = () => reject(tx.error);
        const request = run(tx.objectStore('books'), tx.objectStore('covers'));
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export const list = () => transaction('readonly', (_, covers) => covers.getAll());
export const read = id => transaction('readonly', books => books.get(id));
export const remove = id => transaction('readwrite', (books, covers) => {
  covers.delete(id);
  return books.delete(id);
});

export async function store(book) {
  if (!Array.isArray(book.pages) || !book.pages.length || book.pages.length > maxPages) throw Error();
  let bytes = 0;
  for (const { image } of book.pages) {
    if (!(image instanceof Blob) || image.type !== 'image/jpeg' || image.size > pageLimit) throw Error();
    bytes += image.size;
  }
  if (bytes > imageBudget) throw Error();
  const id = crypto.randomUUID();
  const count = await transaction('readwrite', (books, covers) => {
    const request = books.count();
    request.onsuccess = () => {
      if (request.result >= bookLimit) return;
      try {
        books.add(book, id);
        covers.add({ id, title: book.title, image: book.pages[0].image }, id);
      } catch {
        books.transaction.abort();
      }
    };
    return request;
  });
  return count < bookLimit;
}
