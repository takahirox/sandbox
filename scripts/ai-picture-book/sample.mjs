// Reuse the app's drawn stand-in, with a distinctive blue cap. No camera or disk input.
export async function prepare(page, name = 'そら') {
  const png = await page.evaluate(() => {
    const face = document.createElement('canvas');
    face.width = face.height = 192;
    const c = face.getContext('2d');
    c.drawImage(document.querySelector('#preview'), 211, 249, 192, 192, 0, 0, 192, 192);
    c.fillStyle = '#26549c';
    c.fillRect(0, 0, 192, 46);
    c.fillStyle = '#75bbdf';
    c.fillRect(0, 39, 192, 14);
    return face.toDataURL().split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    buffer: Buffer.from(png, 'base64'), name: 'sample.png', mimeType: 'image/png',
  });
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
