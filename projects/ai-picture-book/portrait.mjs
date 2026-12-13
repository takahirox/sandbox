import { fromCrop } from './character.mjs';

export function setupPortrait(accept, report) {
  const find = selector => document.querySelector(selector);
  const dialog = find('#portrait');
  const video = find('video');
  const crop = find('.frame canvas');
  const zoom = find('input[type=range]');
  const file = find('#file');
  const snap = find('#snap');
  let source, x, y, drag, ticket = 0;

  function stop(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }
  function close() {
    ticket++;
    stop(video.srcObject);
    video.srcObject = null;
    source?.close();
    source = drag = null;
    crop.getContext('2d').clearRect(0, 0, 384, 384);
    file.value = '';
    find('#retry').textContent = '';
    dialog.close();
  }
  function fail() {
    close();
    report('しゃしんを ひらけません。べつの しゃしんを えらんでね。');
  }
  function mode(live) {
    video.hidden = snap.hidden = !live;
    crop.hidden = zoom.hidden = find('#use').hidden = live;
    if (!dialog.open) dialog.showModal();
  }
  find('#dismiss').onclick = close;
  dialog.oncancel = close;
  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dialog.open && !video.hidden) close();
  });
  find('#take').onclick = async () => {
    report('');
    const id = ++ticket;
    snap.disabled = true;
    mode(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (ticket !== id) return stop(stream);
      video.srcObject = stream;
      await video.play();
      if (ticket === id) snap.disabled = false;
    } catch {
      if (ticket === id) fail();
    }
  };

  function draw() {
    const size = Math.min(source.width, source.height) / zoom.valueAsNumber;
    x = Math.min(source.width - size / 2, Math.max(size / 2, x));
    y = Math.min(source.height - size / 2, Math.max(size / 2, y));
    const ctx = crop.getContext('2d');
    ctx.clearRect(0, 0, 384, 384);
    ctx.drawImage(source, x - size / 2, y - size / 2, size, size, 0, 0, 384, 384);
  }
  async function edit(image) {
    const id = ++ticket;
    report('');
    // Keep cancel available while decoding. A late file must never open over a reader.
    mode(false);
    crop.inert = zoom.disabled = find('#use').disabled = true;
    try {
      const bitmap = await createImageBitmap(image);
      if (ticket !== id) return bitmap.close();
      if (bitmap.width * bitmap.height > 50000000) {
        bitmap.close();
        return fail();
      }
      source = bitmap;
      zoom.value = 1;
      x = source.width / 2;
      y = source.height / 2;
      crop.inert = zoom.disabled = find('#use').disabled = false;
      draw();
      crop.focus();
    } catch {
      if (ticket === id) fail();
    }
  }
  snap.onclick = () => {
    try {
      const frame = document.createElement('canvas');
      frame.width = video.videoWidth;
      frame.height = video.videoHeight;
      const ctx = frame.getContext('2d');
      ctx.translate(frame.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0);
      stop(video.srcObject);
      video.srcObject = null;
      edit(frame);
    } catch { fail(); }
  };
  find('#choose').onclick = () => file.click();
  file.onchange = () => {
    const image = file.files[0];
    file.value = '';
    if (!image) return;
    if (!['image/jpeg','image/png','image/webp'].includes(image.type) || image.size > 20 * 1024 ** 2) return fail();
    edit(image);
  };
  zoom.oninput = draw;
  function shift(dx, dy) {
    const scale = Math.min(source.width, source.height) / zoom.valueAsNumber / crop.clientWidth;
    x -= dx * scale;
    y -= dy * scale;
    draw();
  }
  crop.onpointerdown = e => {
    crop.setPointerCapture(e.pointerId);
    drag = e;
  };
  crop.onpointermove = e => {
    if (drag?.pointerId !== e.pointerId) return;
    shift(e.clientX - drag.clientX, e.clientY - drag.clientY);
    drag = e;
  };
  crop.onlostpointercapture = () => { drag = null; };
  crop.onkeydown = e => {
    const dir = { ArrowRight: [10,0], ArrowLeft: [-10,0], ArrowUp: [0,-10], ArrowDown: [0,10] }[e.key];
    if (dir) {
      e.preventDefault();
      shift(...dir);
    }
  };
  find('#use').onclick = () => {
    let character;
    try {
      character = fromCrop(crop);
    } catch {
      close();
      report('にがおえを つくれません。べつの ブラウザで ためしてね。');
      return;
    }
    if (!character) {
      find('#retry').textContent = 'かおを まえに むけて、めを せんに あわせて もういちど。';
      return;
    }
    close();
    accept(character);
  };
}
