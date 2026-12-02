const MAX_FILE_BYTES = 24 * 1024 * 1024;
const MAX_HEADER_BYTES = 1024 * 1024;
const MAX_SOURCE_EDGE = 12_000;
const MAX_SOURCE_PIXELS = 50_000_000;
const MAX_BOARD_EDGE = 1536;
// Allow for lossless RGBA plus PNG container and compression overhead.
const MAX_SAVED_BYTES = 10 * 1024 * 1024;

function matches(header, offset, bytes) {
  return bytes.every((byte, index) => header[offset + index] === byte);
}

function jpegSize(header, view) {
  // Frame headers precede the compressed scan. Skip metadata without reading it.
  let offset = 2;
  while (header[offset] === 0xff) {
    while (header[offset] === 0xff) offset++;
    const marker = header[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > header.length) return;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > header.length) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
      return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    offset += length;
  }
}

function webpSize(header, view) {
  const type = String.fromCharCode(...header.subarray(12, 16));
  if (type === 'VP8X' && !(header[20] & 2)) {
    const uint24 = offset => view.getUint16(offset, true) + (header[offset + 2] << 16);
    return [1 + uint24(24), 1 + uint24(27)];
  }
  if (type === 'VP8 ' && matches(header, 23, [0x9d, 0x01, 0x2a])) {
    return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
  }
  if (type === 'VP8L' && header[20] === 0x2f) {
    const size = view.getUint32(21, true);
    return [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
  }
}

function inspectPhoto(header) {
  const view = new DataView(header.buffer);
  if (matches(header, 0, [0xff, 0xd8])) return [jpegSize(header, view), 'image/jpeg'];
  if (header.length >= 24 && matches(header, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    && matches(header, 12, [0x49, 0x48, 0x44, 0x52])) {
    return [[view.getUint32(16), view.getUint32(20)], 'image/png'];
  }
  if (header.length >= 30 && matches(header, 0, [0x52, 0x49, 0x46, 0x46])
    && matches(header, 8, [0x57, 0x45, 0x42, 0x50])) {
    return [webpSize(header, view), 'image/webp'];
  }
  return [];
}

export function copyPhoto(source, width, height) {
  const scale = Math.min(1, MAX_BOARD_EDGE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, ratio: width / height };
}

async function decodePhoto(blob) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    // Browsers already apply EXIF orientation to both drawImage and the natural dimensions.
    return copyPhoto(image, image.naturalWidth, image.naturalHeight);
  } catch {
    throw new Error('This photo could not be opened. Choose another image.');
  } finally {
    image.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

export async function loadPhoto(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('This photo is over 24 MB. Choose a smaller copy.');
  const header = new Uint8Array(await file.slice(0, MAX_HEADER_BYTES).arrayBuffer());
  const [size, type] = inspectPhoto(header);
  if (!size?.every(edge => edge > 0)) throw new Error('Choose a JPEG, PNG, or still WebP photo.');
  const [width, height] = size;
  if (Math.max(width, height) > MAX_SOURCE_EDGE || width * height > MAX_SOURCE_PIXELS) {
    throw new Error('This photo is too large. Choose a smaller copy.');
  }
  return decodePhoto(file.slice(0, file.size, type));
}

export async function loadSavedPhoto(blob, ratio) {
  if (!(blob instanceof Blob) || blob.type !== 'image/png' || blob.size > MAX_SAVED_BYTES) return;
  if (!Number.isFinite(ratio) || ratio < 1 / MAX_SOURCE_EDGE || ratio > MAX_SOURCE_EDGE) return;
  const header = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  const [size, type] = inspectPhoto(header);
  if (type !== 'image/png') return;
  const [width, height] = size;
  const edge = Math.max(width, height);
  const expectedWidth = Math.max(1, edge * Math.min(1, ratio));
  const expectedHeight = Math.max(1, edge * Math.min(1, 1 / ratio));
  if (edge > MAX_BOARD_EDGE || Math.abs(width - expectedWidth) > .500001
    || Math.abs(height - expectedHeight) > .500001) return;
  const photo = await decodePhoto(blob);
  if (photo.canvas.width !== width || photo.canvas.height !== height) return;
  // Keep the original aspect ratio even where the normalized canvas rounded an edge.
  return { ...photo, ratio, savedImage: blob };
}

export async function encodePhoto(canvas) {
  try {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (blob && blob.size <= MAX_SAVED_BYTES) return blob;
  } catch {
    // Play remains available if the browser cannot serialize the canvas.
  }
}
