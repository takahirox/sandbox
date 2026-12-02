import { copyPhoto, encodePhoto, loadPhoto, loadSavedPhoto } from './photo.mjs';
import { openProgress } from './progress.mjs';
import { SIDE, isSolved, shuffledOrder, solvedOrder, swap } from './puzzle.mjs';

const byId = id => document.getElementById(id);
const app = document.querySelector('main');
const board = byId('board');
const cells = byId('cells');
const picture = byId('picture');
const pictureContext = picture.getContext('2d');
const selectionOutline = byId('selection-outline');
const confetti = byId('confetti');
const ghost = byId('drag-preview');
const ghostContext = ghost.getContext('2d');
const status = byId('status');
const error = byId('error');
const camera = byId('camera');
const choose = byId('choose');
const shuffle = byId('shuffle');
const useSample = byId('use-sample');
const photoFile = byId('photo-file');
const cameraFile = byId('camera-file');
const dialog = byId('camera-dialog');
const video = byId('camera-preview');
const cameraStatus = byId('camera-status');
const takePhoto = byId('take-photo');
const capture = globalThis.__sandboxCapture === true;
const progress = capture ? undefined : openProgress();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const confettiColors = ['#ffba20', '#f45272', '#725de9', '#25c9a3', '#49a9ff'];
const swapDuration = 210;
const motions = new Map();
const paintedMotions = [];
const highlights = new Map();

let photo;
let order;
let selected = -1;
let gesture;
let loading = false;
let cameraRequest = 0;
let saveRequest = 0;
let celebrationTimer;
let frameRequest;
let hitContext;

const buttons = solvedOrder.map(index => {
  const button = document.createElement('button');
  button.className = 'cell';
  button.type = 'button';
  button.dataset.position = index;
  cells.append(button);
  return button;
});

function drawPiece(context, piece, x, y, width, height) {
  const sourceWidth = photo.canvas.width / SIDE;
  const sourceHeight = photo.canvas.height / SIDE;
  context.drawImage(photo.canvas, piece % SIDE * sourceWidth, Math.floor(piece / SIDE) * sourceHeight,
    sourceWidth, sourceHeight, x, y, width, height);
}

function fitPhoto(width, height) {
  return {
    width: Math.min(width, height * photo.ratio),
    height: Math.min(height, width / photo.ratio),
  };
}

function cellPosition(index) {
  return { x: index % SIDE, y: Math.floor(index / SIDE) };
}

function movingPosition(motion, now) {
  const destination = cellPosition(motion.to);
  const elapsed = Math.max(0, Math.min(1, (now - motion.startedAt) / swapDuration));
  const fraction = 1 - (1 - elapsed) ** 3;
  return {
    x: motion.from.x + (destination.x - motion.from.x) * fraction,
    y: motion.from.y + (destination.y - motion.from.y) * fraction,
  };
}

function renderSelection() {
  const crop = paintedMotions.find(({ piece }) => piece === order[selected]);
  selectionOutline.hidden = !crop;
  if (!crop) return;
  const { left, top, right, bottom } = crop;
  selectionOutline.style.left = `${left / picture.width * 100}%`;
  selectionOutline.style.top = `${top / picture.height * 100}%`;
  selectionOutline.style.width = `${(right - left) / picture.width * 100}%`;
  selectionOutline.style.height = `${(bottom - top) / picture.height * 100}%`;
}

function renderPicture(now = performance.now()) {
  const solved = isSolved(order) && motions.size === 0;
  board.classList.toggle('solved', solved);
  const { width, height } = board.getBoundingClientRect();
  const fit = fitPhoto(width, height);
  // Ignore subpixel layout rounding so regular photos still fill their tiles edge to edge.
  const fillX = width - fit.width < .5 ? 1 : fit.width / width;
  const fillY = height - fit.height < .5 ? 1 : fit.height / height;
  const maxEdge = Math.max(photo.canvas.width, photo.canvas.height);
  // Make room for padding without exceeding the photo's longest edge, rounded to whole tiles.
  const canvasWidth = Math.ceil(Math.min(maxEdge, photo.canvas.width / fillX) / SIDE) * SIDE;
  const canvasHeight = Math.ceil(Math.min(maxEdge, photo.canvas.height / fillY) / SIDE) * SIDE;
  if (picture.width !== canvasWidth) picture.width = canvasWidth;
  if (picture.height !== canvasHeight) picture.height = canvasHeight;

  pictureContext.clearRect(0, 0, picture.width, picture.height);
  paintedMotions.length = 0;
  const imageWidth = picture.width * fillX;
  const imageHeight = picture.height * fillY;
  const insetX = (picture.width - imageWidth) / 2;
  const insetY = (picture.height - imageHeight) / 2;
  if (solved) {
    pictureContext.drawImage(photo.canvas, insetX, insetY, imageWidth, imageHeight);
  } else {
    const tileWidth = imageWidth / SIDE;
    const tileHeight = imageHeight / SIDE;
    const paint = (piece, { x, y }) => {
      const left = (x * picture.width + insetX) / SIDE;
      const top = (y * picture.height + insetY) / SIDE;
      drawPiece(pictureContext, piece, left, top, tileWidth, tileHeight);
      if (motions.has(piece)) {
        paintedMotions.push({ piece, left, top, right: left + tileWidth, bottom: top + tileHeight });
      }
    };
    const dragSource = gesture?.dragging ? gesture.from : -1;
    order.forEach((piece, index) => {
      if (index !== dragSource && !motions.has(piece)) paint(piece, cellPosition(index));
    });
    const selectedPiece = order[selected];
    for (const [piece, motion] of motions) {
      if (piece !== selectedPiece) paint(piece, movingPosition(motion, now));
    }
    // Keep the outlined crop on top so a tap on it still hits that piece where crops overlap.
    const selectedMotion = motions.get(selectedPiece);
    if (selectedMotion) paint(selectedPiece, movingPosition(selectedMotion, now));
  }
  renderSelection();
}

new ResizeObserver(() => {
  if (order && !board.hidden) renderPicture();
}).observe(board);

function render(now) {
  const solved = isSolved(order);
  renderPicture(now);
  buttons.forEach((button, index) => {
    const row = Math.floor(index / SIDE) + 1;
    const column = index % SIDE + 1;
    button.setAttribute('aria-label', `Row ${row}, column ${column}, piece ${order[index] + 1}`);
    button.setAttribute('aria-disabled', solved);
    button.tabIndex = solved ? -1 : 0;
  });
}

function select(index) {
  if (selected !== -1) buttons[selected].setAttribute('aria-pressed', 'false');
  selected = index;
  if (selected !== -1) buttons[selected].setAttribute('aria-pressed', 'true');
  if (selected !== -1 && motions.has(order[selected])) renderPicture();
  else selectionOutline.hidden = true;
}

function announce(message, language = '') {
  if (language) status.lang = language;
  else status.removeAttribute('lang');
  status.textContent = message;
}

function celebrate() {
  announce('おめでとう！', 'ja');
  if (document.hidden) return;
  status.className = 'status';
  board.classList.add('celebrating');

  if (!reducedMotion.matches) {
    const fall = document.createDocumentFragment();
    for (let index = 0; index < 36; index++) {
      const particle = document.createElement('span');
      particle.style.left = `${4 + index * 92 / 36}%`;
      particle.style.setProperty('--drift', `${(index % 2 ? -1 : 1) * (12 + index % 7 * 6)}px`);
      particle.style.setProperty('--spin', `${(index % 2 ? -1 : 1) * (230 + index % 6 * 65)}deg`);
      particle.style.setProperty('--duration', `${1500 + index % 7 * 95}ms`);
      particle.style.setProperty('--delay', `${index % 11 * 56}ms`);
      particle.style.setProperty('--color', confettiColors[index % confettiColors.length]);
      fall.append(particle);
    }
    confetti.append(fall);
  }
  celebrationTimer = setTimeout(endCelebration, 2800);
}

function endCelebration() {
  clearTimeout(celebrationTimer);
  confetti.replaceChildren();
  board.classList.remove('celebrating');
  status.className = 'sr-only';
}

function clearHighlight(index) {
  clearTimeout(highlights.get(index));
  highlights.delete(index);
  buttons[index].classList.remove('just-correct');
}

function highlight(index) {
  buttons[index].classList.add('just-correct');
  highlights.set(index, setTimeout(() => clearHighlight(index), 650));
}

function clearSwapEffects() {
  if (frameRequest !== undefined) cancelAnimationFrame(frameRequest);
  frameRequest = undefined;
  motions.clear();
  for (const index of highlights.keys()) clearHighlight(index);
}

function animateSwap(now) {
  frameRequest = undefined;
  for (const [piece, motion] of motions) {
    if (now - motion.startedAt < swapDuration) continue;
    motions.delete(piece);
    if (piece === motion.to) highlight(piece);
  }
  renderPicture(now);
  if (motions.size) frameRequest = requestAnimationFrame(animateSwap);
  else if (isSolved(order)) celebrate();
}

function stopEffects() {
  clearGesture();
  const completing = motions.size > 0 && isSolved(order);
  clearSwapEffects();
  endCelebration();
  if (order) renderPicture();
  if (completing) announce('おめでとう！', 'ja');
}

function beginRound(nextOrder) {
  clearGesture();
  clearSwapEffects();
  endCelebration();
  select(-1);
  order = nextOrder;
  buttons.forEach(button => button.setAttribute('aria-pressed', 'false'));
  render();
}

function installPhoto(nextPhoto, nextOrder) {
  if (photo) photo.canvas.width = 0;
  photo = nextPhoto;
  board.style.setProperty('--ratio', photo.ratio);
  board.hidden = false;
  beginRound(nextOrder);
  shuffle.disabled = false;
  if (nextPhoto.savedImage === null && document.activeElement === useSample) shuffle.focus();
  useSample.hidden = photo.savedImage === null;
}

function saveProgress(initialize = false) {
  if (!progress) return;
  const request = ++saveRequest;
  const isCurrent = () => request === saveRequest;
  progress.write({ order: [...order], ratio: photo.ratio, image: photo.savedImage }, isCurrent, initialize);
}

function startPhoto(nextPhoto, message) {
  if (progress && nextPhoto.savedImage !== null) nextPhoto.savedImage = encodePhoto(nextPhoto.canvas);
  installPhoto(nextPhoto, shuffledOrder());
  saveProgress();
  announce(message);
}

function exchange(first, second, dragPosition) {
  if (isSolved(order)) return;
  select(-1);
  const now = performance.now();
  const animate = !reducedMotion.matches && !document.hidden;
  if (!animate && motions.size) {
    cancelAnimationFrame(frameRequest);
    animateSwap(Infinity);
  }
  // Use the current visual position for tiles that were already moving during a rapid swap.
  for (const [from, to] of [[second, first], [first, second]]) {
    clearHighlight(from);
    if (animate) {
      const piece = order[from];
      const motion = motions.get(piece);
      const origin = from === first && dragPosition ? dragPosition
        : motion ? movingPosition(motion, now) : cellPosition(from);
      motions.set(piece, { from: origin, to, startedAt: now });
    }
  }
  swap(order, first, second);
  render(now);
  saveProgress();
  if (animate) {
    frameRequest ??= requestAnimationFrame(animateSwap);
  } else if (!document.hidden) {
    for (const index of [first, second]) {
      if (order[index] === index) highlight(index);
    }
  }
  if (isSolved(order)) {
    if (!animate) celebrate();
    if (board.contains(document.activeElement)) shuffle.focus({ preventScroll: true });
  } else {
    announce('Pieces swapped.');
  }
}

function activate(index) {
  if (!order || isSolved(order)) return;
  cancelGesture();
  if (selected === index) {
    select(-1);
    announce('Selection cleared.');
  } else if (selected === -1) {
    select(index);
    announce('Piece selected.');
  } else {
    exchange(selected, index);
  }
}

function cellAt(x, y) {
  return Number(document.elementFromPoint(x, y)?.closest('.cell')?.dataset.position ?? -1);
}

function hasPaintedPixel(crop, x, y) {
  if (!hitContext) {
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    hitContext = pixel.getContext('2d', { willReadFrequently: true });
  }
  const { piece, left, top, right, bottom } = crop;
  // Render just the pixel under the pointer at the same scale and offset as the last frame.
  hitContext.clearRect(0, 0, 1, 1);
  drawPiece(hitContext, piece, left - Math.floor(x), top - Math.floor(y), right - left, bottom - top);
  return hitContext.getImageData(0, 0, 1, 1).data[3] > 0;
}

function pieceIndexAt(clientX, clientY, index) {
  if (paintedMotions.length === 0) return index;
  const bounds = picture.getBoundingClientRect();
  const x = (clientX - bounds.left) * picture.width / bounds.width;
  const y = (clientY - bounds.top) * picture.height / bounds.height;
  let clearCrop;
  // Moving crops are painted above stationary ones. Search from the top of the last frame.
  for (let layer = paintedMotions.length - 1; layer >= 0; layer--) {
    const crop = paintedMotions[layer];
    if (x < crop.left || x >= crop.right || y < crop.top || y >= crop.bottom) continue;
    if (hasPaintedPixel(crop, x, y)) return order.indexOf(crop.piece);
    clearCrop ??= crop;
  }
  // Preserve hits on stationary cells and on transparent moving crops over an empty cell.
  if (!motions.has(order[index])) return index;
  return clearCrop ? order.indexOf(clearCrop.piece) : -1;
}

function clearGesture() {
  if (!gesture) return;
  const previous = gesture;
  const { id, button, from, target, dragging } = previous;
  gesture = undefined;
  if (dragging) buttons[from].classList.remove('drag-source');
  if (target !== -1) buttons[target].classList.remove('drop-target');
  ghost.hidden = true;
  ghost.width = ghost.height = 1;
  if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
  return previous;
}

function cancelGesture() {
  const drag = clearGesture();
  if (!drag?.dragging) return;
  renderPicture();
  if (drag.correctOnCancel) highlight(drag.from);
}

function updateGesture(event) {
  if (gesture?.id !== event.pointerId) return;
  const { from, x, y, width, height } = gesture;
  if (!gesture.dragging) {
    if (Math.hypot(event.clientX - x, event.clientY - y) < 7) return;
    if (from === -1) {
      clearGesture();
      return;
    }
    gesture.dragging = true;
    select(-1);
    const piece = order[from];
    gesture.correctOnCancel = motions.get(piece)?.to === piece;
    motions.delete(piece);
    clearHighlight(from);
    buttons[from].classList.add('drag-source');
    const scale = Math.min(devicePixelRatio, 2, 512 / Math.max(width, height));
    ghost.width = Math.max(1, Math.round(width * scale));
    ghost.height = Math.max(1, Math.round(height * scale));
    ghost.style.width = `${width}px`;
    ghost.style.height = `${height}px`;
    drawPiece(ghostContext, piece, 0, 0, ghost.width, ghost.height);
    ghost.hidden = false;
    renderPicture();
  }

  const left = event.clientX - width / 2;
  const top = event.clientY - height / 2 - (event.pointerType === 'touch' ? 20 : 0);
  gesture.left = left;
  gesture.top = top;
  ghost.style.transform = `translate(${left}px, ${top}px)`;
  const hit = cellAt(event.clientX, event.clientY);
  const target = hit === from ? -1 : hit;
  if (target === gesture.target) return;
  if (gesture.target !== -1) buttons[gesture.target].classList.remove('drop-target');
  if (target !== -1) buttons[target].classList.add('drop-target');
  gesture.target = target;
}

function droppedPosition() {
  const bounds = board.getBoundingClientRect();
  const width = bounds.width / SIDE;
  const height = bounds.height / SIDE;
  return {
    x: (gesture.left - bounds.left - (width - gesture.width) / 2) / width,
    y: (gesture.top - bounds.top - (height - gesture.height) / 2) / height,
  };
}

async function replacePhoto(load, message) {
  if (loading) return;
  stopEffects();
  error.textContent = '';
  loading = camera.disabled = choose.disabled = useSample.disabled = true;
  try {
    startPhoto(await load(), message);
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    loading = camera.disabled = choose.disabled = useSample.disabled = false;
  }
}

async function loadSample() {
  const sample = new Image();
  try {
    sample.src = './sample.webp';
    await sample.decode();
    return { ...copyPhoto(sample, sample.naturalWidth, sample.naturalHeight), savedImage: null };
  } catch {
    throw new Error('The sample could not be opened. Choose a photo to play.');
  }
}

function stopStream(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

function closeCamera() {
  cameraRequest++;
  stopStream(video.srcObject);
  video.srcObject = null;
  takePhoto.disabled = true;
  if (dialog.open) dialog.close();
}

async function openCamera() {
  error.textContent = '';
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (mobile) {
    cameraFile.click();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    error.textContent = 'Camera unavailable. Choose a photo instead.';
    return;
  }

  const request = ++cameraRequest;
  cameraStatus.textContent = 'Starting camera…';
  dialog.showModal();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
    });
    if (request !== cameraRequest) {
      stopStream(stream);
      return;
    }
    video.srcObject = stream;
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (request !== cameraRequest) return;
        closeCamera();
        error.textContent = 'The camera stopped. Try again or choose a photo.';
      }, { once: true });
    }
    await video.play();
    if (request !== cameraRequest) return;
    cameraStatus.textContent = '';
    takePhoto.disabled = false;
  } catch (failure) {
    if (request !== cameraRequest) return;
    closeCamera();
    error.textContent = failure.name === 'NotAllowedError'
      ? 'Camera access was blocked. Allow access in your browser or choose a photo.'
      : 'Could not open the camera. Try again or choose a photo.';
  }
}

function setupControls() {
  camera.addEventListener('click', openCamera);
  choose.addEventListener('click', () => {
    error.textContent = '';
    photoFile.click();
  });
  for (const input of [photoFile, cameraFile]) {
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file) replacePhoto(() => loadPhoto(file), 'New photo ready.');
    });
  }
  useSample.addEventListener('click', () => replacePhoto(loadSample, 'Sample photo ready.'));
  shuffle.addEventListener('click', () => {
    beginRound(shuffledOrder());
    saveProgress();
    announce('Pieces shuffled.');
  });
  byId('cancel-camera').addEventListener('click', closeCamera);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeCamera();
  });
  takePhoto.addEventListener('click', () => {
    try {
      if (!video.videoWidth || !video.videoHeight) throw new Error();
      startPhoto(copyPhoto(video, video.videoWidth, video.videoHeight), 'New photo ready.');
    } catch {
      error.textContent = 'Could not take a photo. Try again or choose a photo.';
    } finally {
      closeCamera();
    }
  });
  // Never keep the webcam running while the page is away, including in the back/forward cache.
  window.addEventListener('pagehide', () => {
    stopEffects();
    closeCamera();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopEffects();
  });
  window.addEventListener('resize', cancelGesture);
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    confetti.replaceChildren();
    if (motions.size) {
      cancelAnimationFrame(frameRequest);
      animateSwap(Infinity);
    }
  });

  cells.addEventListener('pointerdown', event => {
    const button = event.target.closest('.cell');
    if (!button || gesture || !event.isPrimary || event.button !== 0 || isSolved(order)) return;
    const bounds = button.getBoundingClientRect();
    const { width, height } = fitPhoto(bounds.width, bounds.height);
    const index = Number(button.dataset.position);
    gesture = {
      id: event.pointerId, button, index, from: pieceIndexAt(event.clientX, event.clientY, index),
      x: event.clientX, y: event.clientY,
      width, height, target: -1, dragging: false,
    };
    button.setPointerCapture(event.pointerId);
  });
  cells.addEventListener('pointermove', updateGesture);
  cells.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    updateGesture(event);
    if (!gesture) return;
    const { from, target, dragging, index } = gesture;
    const hit = cellAt(event.clientX, event.clientY);
    if (dragging && target !== -1) {
      const position = droppedPosition();
      clearGesture();
      exchange(from, target, position);
      return;
    }
    cancelGesture();
    if (!dragging && from !== -1 && index === hit) activate(from);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    cells.addEventListener(name, event => {
      if (gesture?.id === event.pointerId) cancelGesture();
    });
  }
  // Pointer gestures are handled above. Native button activation covers keyboards and assistive technology.
  cells.addEventListener('click', event => {
    const button = event.target.closest('.cell');
    if (button && event.detail === 0) activate(Number(button.dataset.position));
  });
  cells.addEventListener('keydown', event => {
    const index = Number(event.target.dataset.position);
    if (isSolved(order)) return;
    if (event.key === 'Escape') {
      cancelGesture();
      select(-1);
      announce('Selection cleared.');
      return;
    }
    const moves = {
      ArrowLeft: index % SIDE > 0 ? index - 1 : index,
      ArrowRight: index % SIDE < SIDE - 1 ? index + 1 : index,
      ArrowUp: index >= SIDE ? index - SIDE : index,
      ArrowDown: index < buttons.length - SIDE ? index + SIDE : index,
    };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    buttons[moves[event.key]].focus();
  });
}

async function initializePuzzle() {
  try {
    const saved = await progress?.read();
    if (saved) {
      let restored;
      try {
        restored = saved.image === null && saved.ratio === null
          ? await loadSample()
          : await loadSavedPhoto(saved.image, saved.ratio);
      } catch {
        // A corrupt or unreadable saved image falls back to the sample.
      }
      // A photo chosen or captured while storage was loading takes precedence.
      if (photo) return;
      if (restored) {
        installPhoto(restored, saved.order);
        if (isSolved(order)) announce('Puzzle solved.');
        return;
      }
    }
    const sample = await loadSample();
    if (photo) return;
    installPhoto(sample, capture ? [4, 0, 6, 1, 8, 2, 7, 3, 5] : shuffledOrder());
    saveProgress(true);
  } catch (failure) {
    if (!photo) error.textContent = failure.message;
  }
}

if (capture) app.inert = true;
else setupControls();
camera.disabled = choose.disabled = false;
initializePuzzle();
