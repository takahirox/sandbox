import { copyPhoto, encodePhoto, loadPhoto, loadSavedPhoto } from './photo.mjs';
import { openProgress } from './progress.mjs';
import { SIDE, isSolved, shuffledOrder, solvedOrder, swap } from './puzzle.mjs';

const byId = id => document.getElementById(id);
const app = document.querySelector('main');
const board = byId('board');
const cells = byId('cells');
const picture = byId('picture');
const pictureContext = picture.getContext('2d');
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
const confettiColors = ['#ffba20', '#f45272', '#725de9', '#25c9a3', '#49a9ff'];

let photo;
let order;
let selected = -1;
let gesture;
let loading = false;
let cameraRequest = 0;
let saveRequest = 0;
let celebrationTimer;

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

function renderPicture(solved) {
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
  const imageWidth = picture.width * fillX;
  const imageHeight = picture.height * fillY;
  const insetX = (picture.width - imageWidth) / 2;
  const insetY = (picture.height - imageHeight) / 2;
  if (solved) {
    pictureContext.drawImage(photo.canvas, insetX, insetY, imageWidth, imageHeight);
  } else {
    order.forEach((piece, index) => drawPiece(pictureContext, piece,
      (index % SIDE * picture.width + insetX) / SIDE,
      (Math.floor(index / SIDE) * picture.height + insetY) / SIDE,
      imageWidth / SIDE, imageHeight / SIDE));
  }
}

new ResizeObserver(() => {
  if (order && !board.hidden) renderPicture(isSolved(order));
}).observe(board);

function render() {
  const solved = isSolved(order);
  board.classList.toggle('solved', solved);
  renderPicture(solved);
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
}

function announce(message) {
  status.textContent = message;
}

function clearCelebration() {
  clearTimeout(celebrationTimer);
  board.classList.remove('celebrating');
  status.className = 'sr-only';
  confetti.replaceChildren();
}

function celebrate() {
  announce('Congratulations!');
  if (document.hidden) return;
  status.className = 'status';
  board.classList.add('celebrating');

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const { width, height } = board.getBoundingClientRect();
    const burst = document.createDocumentFragment();
    for (let index = 0; index < 36; index++) {
      const particle = document.createElement('span');
      const angle = index * Math.PI / 18;
      const distance = .28 + (index % 7) * .044;
      particle.style.setProperty('--x', `${Math.cos(angle) * width * distance}px`);
      particle.style.setProperty('--y', `${Math.sin(angle) * height * distance}px`);
      particle.style.setProperty('--spin', `${(index % 2 ? -1 : 1) * (180 + index * 19)}deg`);
      particle.style.setProperty('--duration', `${1150 + (index % 5) * 100}ms`);
      particle.style.setProperty('--color', confettiColors[index % confettiColors.length]);
      burst.append(particle);
    }
    confetti.append(burst);
  }
  celebrationTimer = setTimeout(clearCelebration, 2800);
}

function beginRound(nextOrder) {
  clearGesture();
  clearCelebration();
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

async function saveProgress(initialize = false) {
  if (!progress) return;
  const request = ++saveRequest;
  const isCurrent = () => request === saveRequest;
  const image = await photo.savedImage;
  if (image === undefined || !isCurrent()) return;
  await progress.write({ order: [...order], ratio: image ? photo.ratio : null, image }, isCurrent, initialize);
}

function startPhoto(nextPhoto, message) {
  if (progress && nextPhoto.savedImage !== null) nextPhoto.savedImage = encodePhoto(nextPhoto.canvas);
  installPhoto(nextPhoto, shuffledOrder());
  saveProgress();
  announce(message);
}

function exchange(first, second) {
  if (isSolved(order)) return;
  select(-1);
  swap(order, first, second);
  render();
  saveProgress();
  if (isSolved(order)) {
    celebrate();
    if (board.contains(document.activeElement)) shuffle.focus({ preventScroll: true });
  } else {
    announce('Pieces swapped.');
  }
}

function activate(index) {
  if (!order || isSolved(order)) return;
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

function clearGesture() {
  if (!gesture) return;
  const { id, from, target } = gesture;
  gesture = undefined;
  buttons[from].classList.remove('drag-source');
  if (target !== -1) buttons[target].classList.remove('drop-target');
  ghost.hidden = true;
  ghost.width = ghost.height = 1;
  if (buttons[from].hasPointerCapture(id)) buttons[from].releasePointerCapture(id);
}

function updateGesture(event) {
  if (gesture?.id !== event.pointerId) return;
  const { from, x, y, width, height } = gesture;
  if (!gesture.dragging) {
    if (Math.hypot(event.clientX - x, event.clientY - y) < 7) return;
    gesture.dragging = true;
    select(-1);
    buttons[from].classList.add('drag-source');
    const scale = Math.min(devicePixelRatio, 2, 512 / Math.max(width, height));
    ghost.width = Math.max(1, Math.round(width * scale));
    ghost.height = Math.max(1, Math.round(height * scale));
    ghost.style.width = `${width}px`;
    ghost.style.height = `${height}px`;
    drawPiece(ghostContext, order[from], 0, 0, ghost.width, ghost.height);
    ghost.hidden = false;
  }

  const left = event.clientX - width / 2;
  const top = event.clientY - height / 2 - (event.pointerType === 'touch' ? 20 : 0);
  ghost.style.transform = `translate(${left}px, ${top}px)`;
  const hit = cellAt(event.clientX, event.clientY);
  const target = hit === from ? -1 : hit;
  if (target === gesture.target) return;
  if (gesture.target !== -1) buttons[gesture.target].classList.remove('drop-target');
  if (target !== -1) buttons[target].classList.add('drop-target');
  gesture.target = target;
}

async function replacePhoto(load, message) {
  if (loading) return;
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
    clearGesture();
    clearCelebration();
    closeCamera();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    clearGesture();
    clearCelebration();
  });

  cells.addEventListener('pointerdown', event => {
    const button = event.target.closest('.cell');
    if (!button || gesture || !event.isPrimary || event.button !== 0 || isSolved(order)) return;
    const bounds = button.getBoundingClientRect();
    const { width, height } = fitPhoto(bounds.width, bounds.height);
    gesture = {
      id: event.pointerId, from: Number(button.dataset.position), x: event.clientX, y: event.clientY,
      width, height, target: -1, dragging: false,
    };
    button.setPointerCapture(event.pointerId);
  });
  cells.addEventListener('pointermove', updateGesture);
  cells.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    updateGesture(event);
    const { from, target, dragging } = gesture;
    const hit = cellAt(event.clientX, event.clientY);
    clearGesture();
    if (dragging && target !== -1) exchange(from, target);
    if (!dragging && from === hit) activate(from);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    cells.addEventListener(name, event => {
      if (gesture?.id === event.pointerId) clearGesture();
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
      clearGesture();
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
