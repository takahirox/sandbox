// Original cut-paper shapes. Coordinates are in a 960 × 720 spread half.
const ink = '#422f32', cream = '#fff3cf', red = '#e74a31', gold = '#ffbb29';
const green = '#216952', leaf = '#6cad58', navy = '#254758';

export const sample = { place: 'もり', friend: 'うさぎ', prop: 'ほし', pose: 'wave', effect: 'clear', side: 'left' };

let grain;
function paper() {
  if (grain) return grain;
  grain = document.createElement('canvas');
  grain.width = grain.height = 160;
  const ctx = grain.getContext('2d');
  const pixels = ctx.createImageData(160, 160);
  let seed = 78;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    pixels.data.fill(seed & 1 ? 255 : 0, i, i + 3);
    pixels.data[i + 3] = seed >>> 28;
  }
  ctx.putImageData(pixels, 0, 0);
  return grain;
}

const example = {
  skin: '#ffc691', hair: '#59342b', length: 'short', style: 'tuft', part: 1,
  width: 83, jaw: 60, spacing: 35, eye: 11, smile: 16, mouth: 35,
};

export function expression({ pose, effect }) {
  if (effect === 'sleep') return 'sleep';
  if (pose === 'look') return ['clear', 'rain'].includes(effect) ? 'concern' : 'surprise';
  if (pose === 'jump' || pose === 'fly') return 'joy';
  if (effect === 'notes') return 'sing';
  return 'smile';
}

export function paint(canvas, scene, character, page = 0) {
  const { place, friend, prop, pose, effect, side } = scene;
  const c = canvas.getContext('2d');
  canvas.width = 960;
  canvas.height = 720;
  let seed = 88 + page * 317 + place.charCodeAt(0);
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2 ** 32;
  const tau = Math.PI * 2;
  function at(x, y, size, angle, draw) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    c.rotate(angle);
    draw();
    c.restore();
  }
  function oval(x, y, w, h, fill, angle = 0) {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, tau);
    c.fill();
  }
  function path(d, color, stroke = 0) {
    if (stroke) {
      c.lineCap = 'round';
      c.strokeStyle = color;
      c.lineWidth = stroke;
      c.stroke(new Path2D(d));
    } else {
      c.fillStyle = color;
      c.fill(new Path2D(d));
    }
  }
  function cloud(x, y, size, tint = '#fff9ea') {
    at(x, y, size, 0, () => {
      oval(0, 0, 115, 25, tint);
      oval(-47, -16, 38, 29, tint);
      oval(8, -24, 43, 46, tint);
      oval(57, -12, 42, 28, tint);
    });
  }
  function star(x, y, size, tint = gold) {
    at(x, y, size, .2, () => path('M0 -50 L15 -17 52 -11 26 15 32 49 0 31 -34 49 -27 12 -53 -13 -16 -18Z', tint));
  }
  function flower(x, y, size, tint) {
    at(x, y, size, rand(), () => {
      for (let i = 0; i < 6; i++) {
        c.rotate(tau / 6);
        oval(0, 16, 10, 15, tint);
      }
      oval(0, 0, 10, 10, gold);
    });
  }
  function item(x, y, size) {
    at(x, y, size, rand() * .6 - .3, () => {
      switch (prop) {
        case 'ほし': star(0, 0, 1); break;
        case 'はな': flower(0, 0, 1.6, '#fa6881'); break;
        case 'ぼうし':
          oval(0, -6, 39, 34, gold);
          path('M-36 3 H36', red, 13);
          oval(0, 13, 59, 11, gold);
          break;
        case 'ふうせん':
          path('M0 30 Q-21 60 2 91', ink, 2);
          oval(0, -9, 39, 46, red);
          oval(-20, -27, 7, 13, cream, .5);
          break;
        default:
          path('M0 -24 Q0 -47 10 -52', ink, 8);
          if (prop === 'りんご') {
            oval(21, -40, 18, 9, green, -.4);
            for (const i of [-1, 1]) oval(i * 15, 0, 31, 38, red, i * .28);
            oval(-24, -18, 6, 9, cream, .5);
          } else {
            oval(0, 6, 32, 42, '#c37434');
            oval(0, -19, 39, 18, '#733d2c');
          }
      }
    });
  }
  function tree(x, y, size, tint, fruit = false) {
    at(x, y, size, 0, () => {
      oval(0, -205, 109, 150, tint);
      oval(-71, -173, 62, 89, tint);
      oval(70, -168, 71, 85, tint);
      path('M-9 0 L-4 -245 8 0Z', '#79533e');
      path('M0 -94 L-68 -161 M0 -140 L58 -202', '#79533e', 7);
      for (let i = 0; i < 24; i++) {
        oval(rand() * 160 - 80, -285 + rand() * 165, 5, 12, '#ecf89255', rand() * 2 - 1);
      }
      if (fruit) for (const [u, v] of [[-68,-197],[12,-290],[69,-165],[-18,-145]]) item(u, v, .5);
    });
  }

  const sea = place === 'うみべ', snow = place === 'ゆきやま', sky = place === 'くものうえ';
  const rain = effect === 'rain', dusk = effect === 'sunset';
  const bg = c.createLinearGradient(0, 0, 0, 550);
  bg.addColorStop(0, dusk ? '#ed867b' : rain ? '#748ea6' : '#6bcfd7');
  bg.addColorStop(1, dusk ? '#ffe199' : '#fff4c2');
  c.fillStyle = bg;
  c.fillRect(0, 0, 960, 720);
  if (!rain) {
    const x = side === 'right' ? 293 : 667;
    at(x, dusk ? 306 : 126, dusk ? 1.6 : 1, 0, () => {
      for (let i = 0; i < 14; i++) {
        oval(0, -94, 4, 14, cream);
        c.rotate(tau / 14);
      }
      oval(0, 0, 66, 66, dusk ? '#fff5bb' : '#ffce46');
    });
  }
  for (let i = 0; i < 4; i++) cloud(i * 287 + rand() * 90, 80 + rand() * 165, .55 + rand() * .72, rain ? '#cfdee6' : undefined);
  if (effect === 'rainbow') {
    ['#f5624b', '#ffbf40', '#fff7ae', '#69bb70', '#569dd8'].forEach((color, i) => {
      c.beginPath();
      c.arc(489, 416, 356 - i * 23, Math.PI, tau);
      c.lineWidth = 24;
      c.strokeStyle = color;
      c.stroke();
    });
  }
  if (snow) {
    for (let i = 0; i < 4; i++) at(i * 313, 180 + 80 * rand(), 1, 0, () => {
      path('M-255 330 L0 0 266 330', '#85b0c2');
      path('M-108 140 L0 0 113 140 44 109 21 159 -37 99Z', '#fffdf5');
    });
  } else if (sea) {
    c.fillStyle = '#35b3ba';
    c.fillRect(0, 328, 960, 392);
    for (let i = 0; i < 60; i++) oval(rand() * 960, 333 + rand() * 238, rand() * 44, 3, '#cafafa');
    at(side === 'left' ? 155 : 801, 376, 1, 0, () => {
      path('M-72 -14 H68 L42 12 H-45Z', red);
      path('M-50 -23 L0 -96 V-23Z M10 -23 V-119 L56 -23Z', cream);
    });
  } else if (sky) {
    for (let i = 0; i < 7; i++) cloud(i * 154, 436 + rand() * 88, 1.8);
  } else {
    oval(210, 518, 530, 206, '#77b997', -.09);
    oval(830, 497, 470, 200, '#9dca73', .12);
    for (let i = 0; i < 9; i++) tree(i * 130, 478, .3 + rand() * .3, '#469c74');
    if (place === 'もり') {
      tree(92, 511, 1.57, green);
      tree(907, 525, 1.4, '#267862');
    }
  }
  const ground = sea ? '#ffdf99' : snow || sky ? '#fffef3' : '#c8da67';
  oval(447, 761, 903, 281, ground, -.07);
  oval(180, 772, 681, 255, ground, .12);
  if (rain || snow) {
    for (let i = 0; i < 116; i++) oval(rand() * 960, rand() * 567, 3, rain ? 14 : 4, '#fff9e7', .32);
  }
  for (let i = 0; i < 105; i++) {
    const x = rand() * 960, y = 520 + rand() * 200;
    oval(x, y, 3, 8, sea || snow || sky ? '#ae896943' : '#89b858', rand() * 2 - 1);
    if (place === 'はなばたけ' || i % 8 === 0) flower(x, y, .18 + rand() * .4, i % 2 ? cream : '#fa8d63');
  }

  // Stage positions follow the generated framing.
  const flip = side === 'right', close = side === 'close';
  const heroX = flip ? 666 : close ? 243 : 307;
  const palX = flip ? 249 : close ? 736 : 684;
  const airborne = pose === 'fly' || pose === 'jump';
  const feet = pose === 'fly' ? 452 : airborne ? 535 : 610;
  for (const x of [heroX, palX]) oval(x, 611, airborne ? 73 : 111, 17, '#573c472a');
  if (effect === 'tree') tree(489, 541, 1.46, '#3c9352', true);

  function smile(x, y, size, sleepy = false) {
    at(x, y, size, 0, () => {
      for (const d of [-1, 1]) {
        oval(d * 47, 13, 13, 7, '#f59070');
        if (sleepy) oval(d * 30, -5, 11, 3, ink);
        else {
          oval(d * 30, -5, 6, 9, ink);
          oval(d * 30 - 1, -8, 2, 2, 'white');
        }
      }
      path('M-10 12 Q0 26 10 12', ink, 4);
    });
  }
  function portrait(features, mood) {
    const { skin, hair, length, style, part, width: w, jaw, spacing, mouth } = features;
    const shadow = '#74263238', shine = '#ffdda54d';
    const laughing = mood === 'joy', sleepy = mood === 'sleep';
    const worried = mood === 'concern', surprised = mood === 'surprise';

    // Hair behind the cheeks and ears. Keep the part on the same side of the
    // head even when the stage changes sides.
    oval(0, -16, 99, 91, hair);
    if (length !== 'short') {
      for (const d of [-1, 1]) {
        at(d * 70, 0, 1, d * -.09, () => {
          oval(0, 18, 34, length === 'long' ? 92 : 59, hair);
          if (length === 'long') path('M-17 38 Q-19 84 16 104 Q-5 107 -24 91Z', shine);
        });
      }
    }
    for (const d of [-1, 1]) {
      oval(d * w, 19, 16, 19, skin);
      oval(d * (w + 3), 20, 8, 10, shadow);
    }
    path(`M0 -78 C${w} -78 ${w} -25 ${w} 17
      C${w} 61 ${jaw} 86 0 86 C${-jaw} 86 ${-w} 61 ${-w} 17
      C${-w} -25 ${-w} -78 0 -78`, skin);

    c.save();
    c.scale(part, 1);
    if (style === 'bangs') {
      path('M-87 11 Q-99 -92 0 -98 Q97 -93 87 10 L69 -27 Q45 -22 20 -25 L13 -45 L12 -24 Q-16 -21 -41 -25 L-43 -39 L-48 -24 L-71 -29Z', hair);
      for (const x of [-56, -41, -26, 30, 43]) oval(x, -55 + x * x / 200, 4, 6, shine, x * .008);
    } else if (style === 'curls') {
      for (let i = 0; i <= 10; i++) {
        const angle = i * Math.PI / 10;
        const x = Math.cos(angle) * 83, y = -10 - Math.sin(angle) * 68;
        oval(x, y, 25 + i % 3, 27 + i % 4, hair);
        if (i % 2) path(`M${x - 12} ${y - 7} q6 -12 17 -6`, shine, 5);
      }
      path('M-17 -56 Q-25 -34 -7 -36 Q5 -38 -2 -48', hair, 9);
    } else if (style === 'swept') {
      path('M-87 20 Q-102 -99 -5 -97 Q92 -100 99 38 Q71 20 46 -29 L54 -14 Q27 -49 -22 -69 Q-76 -54 -87 20Z', hair);
      path('M-14 -79 Q18 -75 58 -28 Q18 -60 -14 -79', shine);
      path('M-40 -69 Q-62 -60 -67 -45', shine, 5);
    } else {
      path('M-84 1 Q-85 -45 -104 -63 Q-84 -60 -70 -68 Q-56 -98 -81 -104 Q-43 -110 -25 -95 Q-8 -120 25 -110 L15 -97 Q64 -96 88 -55 L83 0 Q64 -42 43 -59 Q17 -42 -19 -44 L-9 -59 Q-42 -41 -70 -41Z', hair);
      path('M-43 -76 Q-31 -83 -23 -79 M-11 -81 Q2 -91 16 -89', shine, 6);
    }
    c.restore();

    const gaze = (flip ? -1 : 1) * (pose === 'look' ? 6 : 3);
    at(gaze, 4, 1, 0, () => {
      for (const d of [-1, 1]) {
        at(d * spacing, 0, 1, 0, () => {
          oval(d * 13, 21, 15, 9, '#fb655e91', d * -.12);
          if (sleepy || laughing) {
            path(laughing ? 'M-11 4 Q0 -13 11 4' : 'M-11 1 Q0 13 11 1', ink, 5);
          } else {
            const h = features.eye + (surprised ? 3 : 0);
            oval(0, 0, surprised ? 10 : 8, h, '#39262a');
            oval(-2, -4, 3, 3.4, '#fff9de');
            oval(3, 4, 1.5, 1.5, '#f5b86f');
            at(0, surprised ? -24 : -19, 1, worried ? d * .48 : 0, () => {
              path('M-9 0 Q0 -5 9 0', ink, 4);
            });
          }
        });
      }
      oval(0, 16, 5, 3.5, shadow);
      at(0, mouth, 1, 0, () => {
        c.scale(features.smile / 17, 1);
        if (surprised) oval(0, 4, 9, 11, ink);
        else if (worried) path('M-11 5 Q0 -4 11 5', ink, 4);
        else if (laughing || mood === 'sing') {
          if (laughing) path('M-22 -4 Q0 1 22 -4 C19 28 -19 28 -22 -4Z', ink);
          else oval(0, 5, 13, 16, ink);
          oval(0, 13, laughing ? 11 : 8, 6, '#f47770');
        } else path(sleepy ? 'M-8 1 Q0 6 8 1' : 'M-16 0 Q0 18 16 0', ink, 4.5);
      });
    });
  }

  const scale = close ? 1.23 : 1;
  const angle = (pose === 'fly' ? .42 : pose === 'run' ? .22 : pose === 'look' ? -.12 : 0) * (flip ? -1 : 1);
  at(heroX, feet, scale, angle, () => {
    for (const d of [-1, 1]) {
      const x = d * (airborne || pose === 'run' ? 73 : 34);
      path('M' + d * 28 + ' -77 L' + x + ' -19', navy, 29);
      oval(x, -15, 24, 16, ink);
      const raised = airborne || (pose === 'wave' && d === (flip ? -1 : 1));
      const handY = pose === 'give' ? -153 : raised ? -222 : -94;
      const handX = d * (raised ? 147 : 109);
      path(`M${d * 39} -150 Q${d * 113} -144 ${handX} ${handY}`, gold, 34);
      oval(handX, handY, 20, 22, red);
      if (raised) oval(handX - d * 15, handY - 7, 8, 12, red, -d * .5);
    }
    path('M-49 -191 L-90 -55 Q0 -26 90 -55 L49 -191Z', gold);
    for (const y of [-126, -91]) oval(0, y, 7, 7, '#9f531f');
    path('M-12 -177 Q-80 -182 -125 -126 L-95 -130 -91 -112 Q-28 -124 -12 -177', red);
    oval(0, -171, 73, 21, red);
    oval(0, -271, 121, 115, gold);
    oval(0, -265, 105, 103, cream);
    oval(-14, -401, 11, 26, green, -.72);
    oval(15, -397, 10, 24, leaf, .93);
    const tilt = effect === 'sleep' ? .28 : pose === 'look' ? .19 : pose === 'give' ? .09 : 0;
    at(0, -265, 1, flip ? -tilt : tilt, () => portrait(character ?? example, expression(scene)));
  });

  at(palX, feet, close ? 1.07 : .94, effect === 'sleep' ? .38 : airborne ? -.18 : .06, () => {
    const tint = { うさぎ: cream, くま: '#ab6338', ねこ: '#f7a445', きつね: '#ea7033', ぱんだ: '#fff9e6', たぬき: '#c89769' }[friend];
    const mask = ['ぱんだ', 'たぬき'].includes(friend);
    for (const d of [-1, 1]) {
      oval(d * 44, -16, 30, 21, mask ? ink : tint);
      oval(d * 72, -103, 19, 45, mask ? ink : tint, d * (airborne ? .94 : -.65));
      at(d * 70, -270, 1, d * .2, () => {
        if (friend === 'うさぎ') {
          oval(0, -27, 30, 87, tint);
          oval(0, -30, 14, 65, '#f9b198');
        } else if (['ねこ','きつね'].includes(friend)) {
          path('M-45 31 L0 -60 39 36Z', tint);
          path('M-15 7 L0 -28 17 9Z', '#994236');
        } else {
          oval(0, 0, 37, 37, mask ? ink : tint);
          oval(0, 0, 20, 20, '#fca37b');
        }
      });
    }
    oval(0, -85, 77, 83, tint);
    oval(0, -72, 49, 55, cream);
    path('M-69 -142 L71 -142 17 -80Z', '#239898');
    oval(0, -211, 116, 94, tint);
    oval(0, -185, 74, 56, '#fff8db');
    if (mask) for (const d of [-1, 1]) oval(d * 40, -211, 28, 30, '#785449');
    smile(0, -204, 1.32, effect === 'sleep');
    oval(0, -195, 10, 7, ink);
  });
  if (effect === 'seed') {
    oval(486, 572, 53, 14, '#ab6338');
    path('M487 568 V502', green, 9);
    for (const d of [-1, 1]) oval(487 + d * 25, 503, 17, 34, green, d);
  }
  if (effect === 'item') item(480, pose === 'give' ? 450 : 261, 1.08);
  // Leave the expression visible even on close-up flights.
  const headX = heroX + 265 * scale * Math.sin(angle);
  const headY = feet - 265 * scale * Math.cos(angle);
  const clear = (x, y, radius) => Math.hypot(x - headX, y - headY) > 91 * scale + radius;
  if (effect === 'many') for (let i = 0; i < 9; i++) {
    const x = 71 + i * 103, y = 49 + rand() * 90;
    if (clear(x, y, 60)) item(x, y, .54 + rand() * .53);
  }
  if (effect === 'notes' || effect === 'sleep') {
    for (let i = 0; i < 4; i++) at(effect === 'sleep' ? palX + i * 36 - 60 : 127 + i * 225, 168 - i * 31, .78, .23, () => {
      if (effect === 'sleep') path('M-18 -20 H18 L-18 20 H18', navy, 9);
      else {
        const color = [red, green, navy, red][i];
        path('M0 0 V-65 L33 -46', color, 10);
        oval(-13, 0, 19, 15, color);
      }
    });
  }
  if (effect === 'bubbles') {
    for (let i = 0; i < 14; i++) {
      const x = rand() * 960, y = 41 + rand() * 385, size = .25 + rand();
      if (clear(x, y, 44 * size)) at(x, y, size, 0, () => {
        oval(0, 0, 42, 42, '#fff9ff47');
        c.strokeStyle = '#fffded';
        c.lineWidth = 4;
        c.stroke();
        oval(-16, -22, 7, 10, 'white', .7);
      });
    }
  }
  if (effect === 'stars' || dusk) for (let i = 0; i < 15; i++) {
    const x = rand() * 960, y = rand() * 228, size = .17 + rand() * .29;
    if (clear(x, y, 50 * size)) star(x, y, size, cream);
  }
  for (const x of [24, 916]) {
    for (let i = 0; i < 17; i++) {
      oval(x + rand() * 139 - 60, 719, 21, 42 + rand() * 101, i % 2 ? green : '#42936a', rand() * 2 - 1);
    }
    flower(x + 13, 662, .96, cream);
    flower(x + 71, 692, .69, '#ff7c66');
  }
  c.fillStyle = c.createPattern(paper(), 'repeat');
  c.fillRect(0, 0, 960, 720);
}
