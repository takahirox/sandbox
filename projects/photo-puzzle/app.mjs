import { copyPhoto, loadPhoto } from './photo.mjs';
import { SIDE, isSolved, shuffledOrder, solvedOrder, swap } from './puzzle.mjs';

const byId = id => document.getElementById(id);
const app = document.querySelector('main');
const board = byId('board');
const cells = byId('cells');
const picture = byId('picture');
const pictureContext = picture.getContext('2d');
const ghost = byId('drag-preview');
const ghostContext = ghost.getContext('2d');
const status = byId('status');
const error = byId('error');
const camera = byId('camera');
const choose = byId('choose');
const shuffle = byId('shuffle');
const photoFile = byId('photo-file');
const cameraFile = byId('camera-file');
const dialog = byId('camera-dialog');
const video = byId('camera-preview');
const cameraStatus = byId('camera-status');
const takePhoto = byId('take-photo');
const capture = globalThis.__sandboxCapture === true;

let photo;
let order;
let selected = -1;
let gesture;
let loading = false;
let cameraRequest = 0;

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

function announce(message, visible = false) {
  status.className = visible ? 'status' : 'sr-only';
  status.textContent = message;
}

function beginRound(nextOrder) {
  clearGesture();
  select(-1);
  order = nextOrder;
  buttons.forEach(button => button.setAttribute('aria-pressed', 'false'));
  render();
}

function installPhoto(nextPhoto) {
  if (photo) photo.canvas.width = 0;
  photo = nextPhoto;
  board.style.setProperty('--ratio', photo.ratio);
  board.hidden = false;
  beginRound(capture ? [4, 0, 6, 1, 8, 2, 7, 3, 5] : shuffledOrder());
  shuffle.disabled = false;
}

function exchange(first, second) {
  select(-1);
  swap(order, first, second);
  render();
  const solved = isSolved(order);
  announce(solved ? 'Solved!' : 'Pieces swapped.', solved);
  if (solved && board.contains(document.activeElement)) shuffle.focus({ preventScroll: true });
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

async function replacePhoto(input) {
  const file = input.files[0];
  input.value = '';
  if (!file || loading) return;
  error.textContent = '';
  loading = camera.disabled = choose.disabled = true;
  try {
    installPhoto(await loadPhoto(file));
    announce('New photo ready.');
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    loading = camera.disabled = choose.disabled = false;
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
    input.addEventListener('change', () => replacePhoto(input));
  }
  shuffle.addEventListener('click', () => {
    beginRound(shuffledOrder());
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
      installPhoto(copyPhoto(video, video.videoWidth, video.videoHeight));
      announce('New photo ready.');
    } catch {
      error.textContent = 'Could not take a photo. Try again or choose a photo.';
    } finally {
      closeCamera();
    }
  });
  // Never keep the webcam running while the page is away, including in the back/forward cache.
  window.addEventListener('pagehide', () => {
    clearGesture();
    closeCamera();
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

if (capture) app.inert = true;
else setupControls();

try {
  const sample = new Image();
  sample.src = './sample.webp';
  await sample.decode();
  installPhoto(copyPhoto(sample, sample.naturalWidth, sample.naturalHeight));
} catch {
  error.textContent = 'The sample could not be opened. Choose a photo to play.';
} finally {
  camera.disabled = choose.disabled = false;
}
