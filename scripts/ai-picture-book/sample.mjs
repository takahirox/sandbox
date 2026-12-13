// Four fictional, photo-like portraits in reading order. Only test tools load this file.
import { readFile } from 'node:fs/promises';

export async function portraitFile(page, index = 0) {
  const sheet = await readFile(new URL('./portraits.jpg', import.meta.url));
  const png = await page.evaluate(async ({ bytes, index }) => {
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const face = document.createElement('canvas');
    const size = face.width = face.height = bitmap.width / 2;
    face.getContext('2d').drawImage(bitmap, -(index % 2) * size, -Math.floor(index / 2) * size);
    bitmap.close();
    return face.toDataURL().split(',')[1];
  }, { bytes: new Uint8Array(sheet), index });
  return { buffer: Buffer.from(png, 'base64'), name: 'sample.png', mimeType: 'image/png' };
}

export async function prepare(page, name = 'そら', index = 0) {
  await page.locator('#file').setInputFiles(await portraitFile(page, index));
  await page.click('#use');
  await page.fill('#name', name);
}

export function stream(seed) {
  // Mulberry32. Mix consecutive seeds before the first (opening) draw.
  return () => {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}
