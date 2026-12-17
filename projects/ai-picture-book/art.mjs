// Original cut-paper shapes. Coordinates are in a 960 × 720 spread half.
const ink = '#422f32', cream = '#fff3cf', red = '#e74a31', gold = '#ffbb29';
const green = '#216952', leaf = '#6cad58', navy = '#254758';
const petalBlue = '#3064e6';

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
  const line = scene.line || '';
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
  function star(x, y, size, tint = gold, angle = .2) {
    at(x, y, size, angle, () => path('M0 -50 L15 -17 52 -11 26 15 32 49 0 31 -34 49 -27 12 -53 -13 -16 -18Z', tint));
  }
  function flower(x, y, size, tint, angle = rand()) {
    at(x, y, size, angle, () => {
      for (let i = 0; i < 6; i++) {
        c.rotate(tau / 6);
        oval(0, 16, 10, 15, tint);
      }
      oval(0, 0, 10, 10, gold);
    });
  }
  function item(x, y, size, kind = prop) {
    at(x, y, size, rand() * .6 - .3, () => {
      switch (kind) {
        case 'おうかん':
          path('M-48 -35 L-22 -11 0 -46 22 -11 48 -35 36 32 H-36Z', gold);
          oval(0, 1, 10, 13, red);
          path('M-35 21 H35', cream, 6);
          break;
        case 'かい':
          path('M0 42 Q-83 -10 -43 -19 Q-36 -47 -16 -35 Q0 -60 16 -35 Q36 -47 43 -19 Q83 -10 0 42', '#f78a87');
          for (const d of [-2,-1,0,1,2]) path('M0 36 L' + d * 21 + ' ' + (-32 + d * d * 4), cream, 4);
          break;
        case 'かがみ':
          path('M0 0 V61', red, 16);
          oval(0, -15, 40, 48, gold);
          oval(0, -15, 33, 41, '#88e4ed');
          path('M-14 -9 L6 -36 M-10 9 L16 -24', cream, 5);
          break;
        case 'すず':
          oval(0, -41, 10, 11, red);
          oval(0, 31, 12, 12, ink);
          path('M-45 28 Q-33 21 -31 -10 C-29 -50 29 -50 31 -10 Q33 21 45 28Z', gold);
          path('M-37 18 H37', red, 6);
          break;
        case 'たいこ':
          oval(0, 24, 47, 13, gold);
          path('M-47 -24 H47 V24 Q0 44 -47 24Z', red);
          path('M-43 -16 L-26 25 0 -12 26 25 43 -16', cream, 4);
          oval(0, -24, 47, 14, cream);
          path('M-48 -58 L-9 -22 M46 -67 L12 -29', ink, 6);
          break;
        case 'たこ':
          path('M0 40 Q36 51 0 80 T-4 112', ink, 3);
          path('M0 -54 L48 -14 0 49 -48 -14Z', red);
          path('M0 -54 V-14 H48 L0 49 V-14 H-48Z', gold);
          path('M-14 67 L15 81 V67 L-14 81Z', '#13829c');
          if (line.includes('ことりを')) at(0, -30, .38, 0, () => bird(true));
          break;
        case 'てがみ':
          path('M-51 -34 H51 V34 H-51Z', cream);
          path('M-51 -34 L0 7 51 -34 M-51 34 L-10 0 M51 34 L10 0', '#c38658', 4);
          oval(0, 6, 10, 10, red);
          break;
        case 'ぱん':
          oval(0, 3, 49, 35, '#ad5d2a');
          oval(0, -2, 48, 32, '#f7a449');
          for (const i of [-1,0,1]) oval(i * 21, -14, 5, 15, cream, -.54);
          break;
        case 'ふで':
          path('M-36 54 L12 -16', red, 14);
          path('M5 -5 L17 -24', gold, 18);
          path('M11 -18 Q5 -48 44 -55 Q45 -16 22 -13Z', navy);
          break;
        case 'ふね':
          path('M-62 2 H61 L34 32 H-36Z', red);
          path('M-49 -4 L-10 -48 V-4Z M0 -4 V-62 L47 -4Z', cream);
          path('M-42 16 H38', gold, 5);
          break;
        case 'ほん':
          path('M-54 -30 H54 V40 Q16 29 0 43 Q-16 29 -54 40Z', red);
          for (const d of [-1, 1]) {
            c.save();
            c.scale(d, 1);
            path('M2 -30 Q17 -43 47 -37 V31 Q23 23 2 34Z', cream);
            path('M11 -17 L37 -21 M11 -4 L37 -8 M11 8 L37 5', '#bb8451', 4);
            c.restore();
          }
          break;
        case 'ほし': star(0, 0, 1); break;
        case 'はな': flower(0, 0, 1.6, '#fa6881'); break;
        case 'あおいはな': flower(0, 0, 1.6, petalBlue); break;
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
        case 'りんご':
          path('M0 -24 Q0 -47 10 -52', ink, 8);
          oval(21, -40, 18, 9, green, -.4);
          for (const i of [-1, 1]) oval(i * 15, 0, 31, 38, red, i * .28);
          oval(-24, -18, 6, 9, cream, .5);
          break;
      }
    });
  }
  function tree(x, y, size, tint, kind) {
    at(x, y, size, 0, () => {
      if (kind === 'treeShadow') {
        path('M-13 0 L-6 -185 H6 L13 0Z M0 -86 L-79 -155 L0 -110 L79 -155Z', tint);
        c.translate(0, -96);
        c.scale(1, .73);
      }
      oval(0, -205, 109, 150, tint);
      oval(-71, -173, 62, 89, tint);
      oval(70, -168, 71, 85, tint);
      if (kind === 'treeShadow') return;
      const silver = kind === 'silverOak';
      const bark = silver ? '#637589' : '#79533e';
      if (kind === 'fruitPair') {
        path('M0 0 V-136 M-81 -269 Q-69 -178 0 -136 Q69 -178 81 -269', bark, 13);
      } else {
        path('M-9 0 L-4 -245 8 0Z', bark);
        path('M0 -94 L-68 -161 M0 -140 L58 -202', bark, 7);
      }
      for (let i = 0; i < 24; i++) {
        oval(rand() * 160 - 80, -285 + rand() * 165, 5, 12, silver ? '#ffffffbb' : '#ecf89255', rand() * 2 - 1);
      }
      if (silver) for (const [u, v] of [[-54,-243],[24,-296],[80,-156]]) star(u, v, .31, 'white');
      if (kind === 'fruitPair') for (const x of [-32, 32]) item(x, -236, .56, 'りんご');
      if (kind === 'tree') for (const [u, v] of [[-68,-197],[12,-290],[69,-165],[-18,-145]]) item(u, v, .5);
    });
  }

  function fish(x, y, size, color) {
    at(x, y, size, -.1, () => {
      path('M-22 0 L-56 -24 V24Z', color);
      oval(0, 0, 35, 21, color);
      oval(-8, 0, 5, 20, cream);
      oval(17, -4, 4, 5, ink);
    });
  }

  function carp(x, y, size, angle, kite) {
    at(x, y, size, angle, () => {
      const body = kite ? '#1761ad' : '#dc4221';
      const fin = kite ? '#21acbd' : '#ff9439';
      path('M-37 0 L-88 -37 Q-76 0 -88 37Z M-33 -20 Q-20 -54 18 -27Z', fin);
      oval(0, 0, 59, 33, body);
      for (const dx of [-34, -14, 6]) {
        path(`M${dx} -19 q15 9 0 18 q15 9 0 18`, cream, 4);
      }
      oval(-4, 21, 19, 8, fin, -.43);
      oval(35, -7, 12, 12, cream);
      oval(38, -7, 7, 7, ink);
      path('M43 10 Q48 16 55 11', cream, 3);
    });
  }

  function town(castle) {
    for (let i = 0; i < 7; i++) {
      at(84 + i * 132, castle ? 124 + Math.abs(i - 3) * 48 : 227 + rand() * 98, 1, 0, () => {
        path('M-62 0 H62 V340 H-62Z', castle ? '#ffebd8' : [cream, '#ffa27c', '#80ced4'][i % 3]);
        path('M-74 5 L0 -78 74 5Z', castle ? '#7a699f' : [red, navy, green][i % 3]);
        if (castle) {
          path('M0 -76 V-119', navy, 5);
          path('M0 -120 L47 -104 0 -91Z', red);
        }
        for (const x of [-28, 28]) for (const y of [45, 120, 195]) {
          oval(x, y, 15, 25, navy);
          oval(x, y + 8, 8, 17, gold);
        }
      });
    }
  }

  const moon = place === 'つき', deep = place === 'うみのそこ';
  const library = place === 'としょかん', bakery = place === 'ぱんや', station = place === 'えき';
  const indoors = library || bakery;
  const sea = place === 'うみべ', snow = place === 'ゆきやま', sky = place === 'くものうえ';
  const rain = scene.raining || effect === 'rain', dusk = effect === 'sunset';
  const night = scene.night || moon || effect === 'moon' || (!deep && !indoors && (effect === 'stars' || (sky && effect === 'sleep')));
  const bg = c.createLinearGradient(0, 0, 0, 550);
  bg.addColorStop(0, night ? '#171742' : deep ? '#54d2cc' : dusk ? '#ed867b' : rain ? '#748ea6' : '#6bcfd7');
  bg.addColorStop(1, night ? '#565991' : deep ? '#09527c' : dusk ? '#ffe199' : '#fff4c2');
  c.fillStyle = bg;
  c.fillRect(0, 0, 960, 720);
  if (!rain && !night && !deep) {
    const x = side === 'right' ? 293 : 667;
    at(x, dusk ? 306 : 126, dusk ? 1.6 : 1, 0, () => {
      for (let i = 0; i < 14; i++) {
        oval(0, -94, 4, 14, cream);
        c.rotate(tau / 14);
      }
      oval(0, 0, 66, 66, dusk ? '#fff5bb' : '#ffce46');
    });
  }
  if (!moon && !deep) for (let i = 0; i < 4; i++) cloud(i * 287 + rand() * 90, 80 + rand() * 165, .55 + rand() * .72, rain ? '#cfdee6' : undefined);
  if (effect === 'rainbow' || (prop === 'ふで' && /きいろを|あおを/.test(line))) {
    const gap = /とぎれ|すけて|なくなった|たりない|きいろを|あおを/.test(line);
    ['#f5624b', '#ffbf40', '#fff7ae', '#69bb70', '#569dd8'].forEach((color, i) => {
      c.strokeStyle = color;
      c.lineWidth = 24;
      c.beginPath();
      const radius = 356 - i * 23;
      c.arc(489, 416, radius, Math.PI, gap ? Math.PI * 1.43 : tau);
      if (gap) {
        c.stroke();
        c.beginPath();
        c.arc(489, 416, radius, Math.PI * 1.57, tau);
      }
      c.stroke();
    });
  }
  if (indoors) {
    c.fillStyle = bakery ? '#f9d5a1' : '#773e37';
    c.fillRect(0, 0, 960, 720);
    for (let row = 0; row < 4; row++) {
      const y = 110 + row * 112;
      if (library) {
        for (let x = 0; x < 960; x += 34) {
          const h = 56 + rand() * 44;
          c.fillStyle = [red, '#5cc6ac', '#57a1be', gold, '#ac75aa'][Math.floor(rand() * 5)];
          c.fillRect(x, y - h, 31, h);
          c.fillStyle = cream;
          c.fillRect(x + 4, y - h + 12, 23, 6);
        }
      } else {
        for (let i = 0; i < 8; i++) item(60 + i * 120, y - 33, .9, 'ぱん');
      }
      c.fillStyle = '#b56842';
      c.fillRect(0, y, 960, 12);
    }
    if (bakery) for (let i = 0; i < 16; i++) oval(30 + 60 * i, 0, 31, 43, i % 2 ? red : cream);
  } else if (moon) {
    for (let i = 0; i < 72; i++) star(rand() * 960, rand() * 425, .08 + rand() * .23, cream);
    at(side === 'right' ? 230 : 730, 126, 1, 0, () => {
      oval(0, 0, 85, 85, '#65cddf');
      path('M-83 -9 Q-70 -66 -20 -78 L4 -35 -25 -20 -32 18Z M22 64 L4 17 48 -24 81 -8 Q74 43 22 64Z', leaf);
    });
  } else if (deep) {
    for (let i = 0; i < 17; i++) fish(rand() * 960, 37 + rand() * 352, .42 + rand() * .48, i % 2 ? '#fa8e62' : gold);
    for (const x of [39, 110, 846, 910]) at(x, 560, 1, 0, () => {
      path('M0 0 Q-35 -120 12 -292 M0 -85 Q64 -100 43 -183 M0 -143 Q-46 -147 -45 -210', '#ff8675', 22);
    });
  } else if (station) {
    path('M0 0 H960 V80 H0Z M60 64 H92 V530 H60Z M868 64 H900 V530 H868Z', navy);
    path('M0 77 H960', red, 14);
    oval(480, 93, 64, 64, navy);
    oval(480, 93, 53, 53, cream);
    path('M480 52 V93 L508 106', navy, 8);
    path('M0 422 H960 M0 454 H960', ink, 12);
  } else if (place === 'まち' || place === 'おしろ') {
    town(place === 'おしろ');
  } else if (snow) {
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
  const ground = moon ? '#bbb7d8' : indoors || station ? '#edb97c' : sea || deep ? '#ffdf99' : snow || sky ? '#fffef3' : '#c8da67';
  oval(447, 761, 903, 281, ground, -.07);
  oval(180, 772, 681, 255, ground, .12);
  if (rain || snow) {
    for (let i = 0; i < 116; i++) oval(rand() * 960, rand() * 567, 3, rain ? 14 : 4, '#fff9e7', .32);
  }
  if (moon) {
    for (let i = 0; i < 24; i++) oval(rand() * 960, 533 + rand() * 190, 15 + rand() * 60, 11, '#79799977');
  } else if (indoors || station) {
    for (let i = 0; i < 5; i++) path('M0 ' + (532 + i * 51) + ' h960', '#c28b5a', 4);
  } else for (let i = 0; i < 105; i++) {
    const x = rand() * 960, y = 520 + rand() * 200;
    oval(x, y, 3, 8, sea || snow || sky ? '#ae896943' : '#89b858', rand() * 2 - 1);
    if (!deep && !snow && (place === 'はなばたけ' || i % 8 === 0)) flower(x, y, .18 + rand() * .4, i % 2 ? cream : '#fa8d63');
  }

  // Stage positions follow the generated framing.
  const flip = side === 'right', close = side === 'close';
  const heroX = flip ? 666 : close ? 243 : 307;
  const palX = flip ? 249 : close ? 736 : 684;
  const airborne = pose === 'fly' || pose === 'jump';
  const feet = pose === 'fly' ? (close ? 520 : 452) : airborne ? 535 : 610;
  for (const x of scene.together === false ? [heroX] : [heroX, palX]) oval(x, 611, airborne ? 73 : 111, 17, '#573c472a');
  // The event can outlast a change of scenery, e.g. moonlight over a town.
  if (scene.night && effect !== 'stars') {
    for (let i = 0; i < 20; i++) star(rand() * 960, rand() * 190, .12, cream);
  }
  if (effect === 'moon') {
    oval(492, 112, 80, 80, '#fff2b2');
    oval(468, 92, 18, 11, '#efd49e');
    oval(520, 145, 15, 18, '#efd49e');
  }
  function bird(perched) {
    const white = effect === 'whiteBird';
    const feathers = white ? 'white' : '#2e8aba', wing = white ? '#d2dfee' : navy;
    path('M-45 0 L-109 -26 L-91 14 L-30 24Z', wing);
    if (white) {
      // Outline white feathers against clouds.
      oval(-13, 0, 67, 46, '#7792a5');
      oval(27, 5, 35, 34, '#7792a5');
      oval(43, -29, 37, 37, '#7792a5');
    }
    oval(-13, 0, 63, 42, feathers);
    oval(27, 5, 31, 30, white ? '#f4f8ff' : '#ffd568');
    oval(43, -29, 33, 33, feathers);
    path('M70 -39 L101 -25 L69 -18Z', gold);
    oval(52, -39, 5, 7, ink);
    if (perched) oval(-32, 3, 31, 17, wing, -.22);
    else oval(-34, -31, 28, 57, wing, -.72);
    for (const x of [-11, 7]) path('M' + x + ' 37 v12 h8', ink, 4);
  }
  if (effect === 'bird' || effect === 'whiteBird') at(470, 166, .94, -.13, () => bird(false));
  if (effect === 'chick') {
    oval(480, 594, 76, 27, '#a88a73');
    at(480, 541, .62, 0, () => bird(true));
  }
  if (effect === 'cloud') cloud(466, 152, 1.36);
  if (['oak', 'silverOak', 'snowOak', 'fruitPair', 'tree'].includes(effect)) {
    const tint = effect === 'silverOak' ? '#b9c9da' : effect === 'snowOak' ? '#fffdfa' : '#3c9352';
    tree(489, 541, 1.46, tint, effect);
  }
  if (effect === 'path') path('M478 475 Q650 520 372 720 H648 Q687 523 500 475Z', '#e4b673');
  if (effect === 'stream') {
    path('M0 629 Q260 591 480 637 T960 618 V720 H0Z', '#4eb5ce');
    for (let i = 0; i < 12; i++) oval(rand() * 960, 666 + rand() * 48, 29, 3, '#c0f3fa');
    if (prop === 'あおいはな') {
      path('M462 624 Q450 590 480 555', green, 8);
      oval(441, 594, 26, 10, leaf, .55);
      const angle = rand();
      flower(480, 555, 1.9, petalBlue, angle);
      at(480, 683, 1, 0, () => {
        c.scale(1, -.48);
        c.globalAlpha = .7;
        flower(0, 0, 1.9, petalBlue, angle);
      });
    }
  }
  if (effect === 'wind') {
    for (let i = 0; i < 3; i++) at(90 + i * 167, 91 + i * 74, 1, -.08, () => {
      path('M0 0 Q160 48 327 0 C409 -24 298 -98 298 -31', cream, 8);
      oval(190, -16, 26, 9, leaf, -.47);
      oval(68, 42, 20, 7, green, .39);
    });
  }
  if (effect === 'shine') {
    path('M457 0 L179 554 H788 L510 0Z', '#fff7af99');
    for (let i = 0; i < 14; i++) star(342 + rand() * 276, 52 + rand() * 302, .2 + rand() * .3, cream);
  }
  if (effect === 'wave') {
    for (let x = 0; x < 1020; x += 120) {
      oval(x, 392, 84, 48, cream);
      oval(x, 408, 85, 54, '#379fca');
    }
  }
  // Houses are part of the town background. Only explicit clock events get a tower.
  const nightClock = ['darkClock', 'starClock', 'starClockLater'].includes(effect);
  if (effect === 'clock' || nightClock) {
    at(481, nightClock ? 190 : 171, nightClock ? 1.8 : .85, 0, () => {
      const base = nightClock ? 190 : 278;
      path(`M-47 ${base} V0 H47 V${base}Z`, '#329cab');
      path('M-66 0 L0 -98 L66 0Z', navy);
      oval(0, 59, 37, 37, cream);
      if (!nightClock) {
        // One o'clock. The short hand is 30 degrees clockwise from vertical.
        path('M0 31 V59 L10 41.68', ink, 5);
        return;
      }
      // The blue hands disappear against the night sky until the stars arrive.
      path('M-19 190 V149 A19 19 0 0 1 19 149 V190Z', navy);
      oval(10, 165, 3, 3, gold);
      oval(0, 59, 34, 34, '#393b6d');
      for (let i = 0; i < 12; i++) {
        at(0, 59, 1, i * tau / 12, () => oval(0, -31, 1, 1, cream));
      }
      if (effect === 'darkClock') return;
      // Five minutes pass between the two views of the lit tower.
      const minutes = effect === 'starClock' ? 10 : 15;
      function hand(length, angle) {
        at(0, 59, 1, angle, () => {
          path(`M0 0 V${-length}`, cream, 2.5);
          oval(0, -length, 10, 10, '#ffbb2944');
          star(0, -length, .15, gold, -angle);
        });
      }
      hand(18, (10 + minutes / 60) * tau / 12);
      hand(24, minutes * tau / 60);
      oval(0, 59, 2.5, 2.5, gold);
    });
  }
  if (effect === 'snow') for (let i = 0; i < 38; i++) oval(rand() * 960, rand() * 600, 9, 9, cream);

  if (sky && line.includes('まど')) {
    oval(478, 136, 97, 97, cream);
    oval(478, 136, 85, 85, '#329cab');
    path('M414 133 q20 -16 40 0 t40 0 t40 0 M442 160 q20 -16 40 0 t40 0', cream, 5);
    star(481, 103, .47);
  }
  // A few secondary subjects can appear alongside the main sampled cue.
  if (deep && line.includes('くじら')) at(side === 'right' ? 345 : 625, 125, .82, -.08, () => {
    path('M-122 4 Q-175 9 -208 -47 Q-177 -52 -158 -28 Q-162 -67 -121 -69 Q-146 -23 -81 -23Z', navy);
    oval(0, 0, 141, 77, navy);
    oval(32, 33, 94, 37, '#bce5e4');
    oval(78, -9, 7, 9, cream);
    oval(77, -8, 4, 6, ink);
    oval(-38, 36, 53, 16, '#356285', -.6);
    path('M-7 -71 Q-12 -126 -55 -110 M0 -71 Q4 -128 44 -109', cream, 9);
  });
  const squirrels = effect === 'sleep' && line.includes('こりす');
  if (squirrels) at(475, 579, 1, 0, () => {
    oval(55, -60, 39, 63, '#ad572d', .54);
    oval(0, -24, 54, 40, '#df843e');
    oval(-38, -67, 12, 21, '#ad572d', .2);
    oval(-68, -67, 12, 21, '#ad572d', -.2);
    oval(-52, -36, 41, 36, '#df843e');
    smile(-52, -33, .52, true);
  });
  if (line.includes('みずたまり') || line.includes('おつきさま')) {
    oval(478, 642, 167, 41, '#55afc6');
    oval(488, 641, 54, 33, '#ffec83');
    path('M369 639 h73 M503 656 h62', cream, 5);
  }
  if (line.includes('おきゃくが')) for (let i = 0; i < 9; i++) {
    at(45 + i * 109, 699 + (i % 2) * 21, .62, 0, () => {
      const fur = [cream, '#a36549', '#ee9647'][i % 3];
      for (const d of [-1, 1]) oval(49 * d, -34, 23, i % 3 ? 25 : 57, fur, d * .41);
      oval(0, 0, 68, 62, fur);
    });
  }
  if (effect === 'ants' || effect === 'antBridge') {
    const crossing = effect === 'antBridge';
    path('M470 481 Q435 590 363 720 H617 Q507 566 506 481Z', '#4eb5ce');
    path('M466 550 h30 M441 605 h54 M478 707 h67', '#c0f3fa', 6);
    if (crossing) {
      path('M309 679 H659 M577 679 l52 21', '#97532c', 24);
      path('M311 672 H651', '#dd934b', 6);
      oval(654, 696, 24, 11, green, -.3);
    }
    const start = crossing ? (pose === 'give' ? 338 : 515) : 188;
    for (let i = 0; i < 3; i++) at(start + i * 78, 650, 1.45, 0, () => {
      for (const x of [-9, 0, 9]) path(`M${x} 0 l-5 11`, ink, 3);
      oval(-10, 0, 10, 7, ink);
      oval(0, 0, 6, 5, ink);
      oval(11, -5, 9, 9, ink);
      path('M9 -9 l-4 -11 M12 -9 l9 -11', ink, 2);
      oval(14, -6, 2, 2, cream);
    });
  }
  if (effect === 'tracks') {
    for (let i = 0; i < 9; i++) at(486 + Math.sin(i) * 30, 683 - i * 26, 1 - i * .06, .25 * Math.cos(i), () => {
      oval(0, 0, 12, 10, '#986040');
      for (const x of [-11, 0, 11]) oval(x, -12, 4, 5, '#986040');
    });
  }
  if (effect === 'treeShadow') {
    // Project the same crown and trunk seen on the following page onto the ground.
    at(480, 477, 1, 0, () => {
      c.scale(1, -.6);
      tree(0, 0, 1, '#443951', effect);
    });
  }
  if (effect === 'shadow') {
    at(480, 600, .9, .04, () => {
      oval(0, -253, 89, 94, '#443951');
      path('M-41 -188 L-73 -53 H73 L41 -188Z', '#443951');
      path('M-115 -209 L0 -129 111 -194 M-50 0 L0 -101 51 0', '#443951', 29);
    });
  }
  if (effect === 'door') {
    path('M346 551 V240 C346 40 614 40 614 240 V551Z', '#ab6043');
    path('M367 551 V240 C367 70 593 70 593 240 V551Z', '#5d5285');
    for (let i = 0; i < 12; i++) star(390 + rand() * 176, 212 + rand() * 300, .25, cream);
    path('M366 551 V225 L502 167 V583Z', '#239898');
    oval(475, 388, 13, 13, gold);
  }
  if (effect === 'train') at(485, 317, .92, pose === 'fly' ? -.22 : 0, () => {
    for (let i = 0; i < 3; i++) cloud(207 + i * 79, -123 - i * 28, .35 + i * .11);
    path('M-330 -94 H-125 V104 H-330Z M-99 -94 H81 V104 H-99Z M78 -18 H292 V104 H78Z', red);
    path('M-340 -87 H-116 M-108 -87 H93 M208 -20 V-97 M181 -97 H235', navy, 25);
    for (const x of [-274, -179, -16]) {
      const dreaming = line.includes('ほし');
      oval(x, -16, 35, 39, dreaming ? navy : cream);
      if (dreaming) star(x, -16, .42);
      else if (line.includes('ゆめ')) path(`M${x - 18} -19 q18 19 36 0`, navy, 5);
    }
    for (const x of [-288, -168, -17, 109, 237]) {
      oval(x, 106, 47, 47, navy);
      oval(x, 106, 21, 21, gold);
    }
    path('M-13 106 H243', cream, 14);
  });
  if (effect === 'snowman') at(481, 536, 1, 0, () => {
    oval(0, -86, 98, 98, 'white');
    oval(0, -224, 80, 80, 'white');
    path('M-63 -269 L-48 -340 H41 L61 -269Z M-64 -161 H64 V-137 H-64Z', red);
    for (const x of [-28, 28]) oval(x, -234, 6, line.includes('めを　とじ') ? 2 : 8, ink);
    path('M-6 -226 L40 -209 -7 -204Z', '#fa8029');
    for (const y of [-96, -45]) oval(0, y, 10, 10, navy);
  });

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
      if (scene.glasses || effect === 'glasses') {
        path(`M${-spacing + 23} 0 Q0 -8 ${spacing - 23} 0`, navy, 5);
        for (const d of [-1, 1]) at(d * spacing, 0, 1, 0, () => {
          path(`M${d * 23} -4 L${d * (w - spacing)} -10`, navy, 5);
          oval(0, 0, 24, 22, '#98eaff38');
          c.strokeStyle = navy;
          c.lineWidth = 5;
          c.stroke();
          path('M-16 -6 L-10 -13', 'white', 3);
        });
      }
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
  const angle = (pose === 'fly' ? .23 : pose === 'run' ? .22 : pose === 'look' ? -.12 : 0) * (flip ? -1 : 1);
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

  if (scene.together !== false) at(palX, feet, close ? 1.07 : .94, effect === 'sleep' && !squirrels ? .38 : airborne ? -.18 : .06, () => {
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
    smile(0, -204, 1.32, effect === 'sleep' && !squirrels);
    oval(0, -195, 10, 7, ink);
  });
  if (effect === 'meal') {
    oval(480, 553, 114, 42, '#239898');
    oval(480, 546, 106, 37, cream);
    for (const d of [-1, 1]) {
      item(480 + d * 46, 536, .62, 'ぱん');
      item(480 + d * 15, 552, .41, 'りんご');
    }
  }
  function seedGrain(x, y, angle) {
    oval(x, y, 16, 25, '#96582c', angle);
    oval(x - 4, y - 4, 5, 12, '#f6c586', angle);
  }
  if (effect === 'seedStar') {
    // The previous page cut the apple across its middle.
    at(480, 508, 1, 0, () => {
      oval(0, 0, 109, 105, red);
      oval(0, 0, 100, 96, cream);
      star(0, 0, 1.55, '#edbd77', 0);
      for (let i = 0; i < 5; i++) {
        seedGrain(0, -46, 0);
        c.rotate(tau / 5);
      }
    });
  } else if (effect === 'hangingSeed') {
    path('M480 541 V414', ink, 4);
    for (let i = -5; i <= 5; i++) at(480, 439, 1, i * .29, () => {
      path('M0 0 V-62', 'white', 4);
      oval(0, -62, 5, 14, cream);
    });
    seedGrain(480, 546, 0);
  } else if (effect === 'leafSeed') {
    path('M390 506 Q474 451 570 530 Q490 645 390 506', green);
    path('M390 506 Q463 571 570 530 Q491 647 390 506', leaf);
    seedGrain(480, 529, .6);
  } else if (effect === 'singleSeed' || scene.seedCount === 1) {
    seedGrain(480, 546, .6);
  } else if (scene.seedCount === 5) {
    for (const x of [396, 438, 480, 522, 564]) seedGrain(x, 546, .6);
  } else if (effect === 'seed') {
    for (const x of [445, 486, 527]) {
      oval(x, 546, 19, 28, '#96582c', .6);
      oval(x - 4, 542, 6, 14, '#f6c586', .6);
    }
  } else if (effect === 'sprout') {
    oval(486, 572, 65, 16, '#ab6338');
    path('M487 568 Q456 518 487 491', green, 10);
    oval(505, 478, 17, 33, leaf, .85);
    oval(458, 505, 15, 29, green, -.98);
  }
  // Leave the expression visible even on close-up flights.
  const headX = heroX + 265 * scale * Math.sin(angle);
  const headY = feet - 265 * scale * Math.cos(angle);
  const clear = (x, y, radius) => Math.hypot(x - headX, y - headY) > 91 * scale + radius;
  if (snow && prop === 'はな') {
    // The children lay the petals out on the snow.
    for (let i = 0; i < 9; i++) {
      const x = 296 + 46 * i, y = 666 - 22 * Math.sin(i * .8);
      oval(x, y + 5, 24, 12, '#e0d9de');
      oval(x, y, 23, 12, ['#fa7393', gold, '#ab80ce'][i % 3], Math.cos(i) * .55);
    }
  } else if (effect === 'item') {
    const y = pose === 'give' ? 450 : airborne ? 355 : 261;
    item(480, clear(480, y, 80) ? y : 450, 1.24);
  }
  if (!airborne && effect === 'stars' && /いと|せいざ|つないで/.test(line)) {
    path('M338 95 L422 51 L486 134 L570 71 L633 123', cream, 5);
    for (const [x, y] of [[338, 95], [422, 51], [486, 134], [570, 71], [633, 123]]) {
      if (clear(x, y, 27)) star(x, y, .52);
    }
  }
  if (effect === 'bubbles' && line.includes('てがみ')) {
    oval(480, 292, 94, 94, '#fff9ff77');
    c.strokeStyle = cream;
    c.lineWidth = 5;
    c.stroke();
    item(480, 292, 1.15, 'てがみ');
  }
  if (effect === 'buns') for (let i = 0; i < 7; i++) {
    const x = 91 + i * 128, y = 70 + rand() * 67;
    if (clear(x, y, 42)) item(x, y, .85, 'ぱん');
  }
  if (['pondCarp', 'carpKite', 'carpLeap'].includes(effect)) {
    oval(480, 645, 195, 58, '#4eb5ce');
    for (const x of [355, 578]) oval(x, 663, 38, 4, '#c0f3fa');
    if (effect !== 'pondCarp') {
      const raised = pose === 'wave';
      const handX = heroX + (flip ? -1 : 1) * (raised ? 147 : 109) * scale;
      const handY = feet - (raised ? 222 : 153) * scale;
      path(`M493 117 Q490 274 ${handX} ${handY}`, ink, 4);
      path('M396 130 Q355 134 335 108 T270 94', gold, 9);
      path('M397 136 Q357 155 323 130 T283 121', red, 7);
      carp(493, 117, 1.43, -.2, true);
    }
    const leap = effect === 'carpLeap';
    const splash = leap || (effect === 'pondCarp' && pose === 'wave');
    if (splash) {
      path('M433 635 Q424 591 400 592 M524 635 Q531 584 555 582', '#baf8ff', 9);
      for (let i = 0; i < (leap ? 9 : 2); i++) oval(451 + 23 * (i % 3), 615 - i * 32, 6, 12, '#4eb5ce');
    }
    carp(485, leap ? 241 : splash ? 532 : 638, 1.13, splash ? -.77 : -.1, false);
  } else if (sea && (effect === 'fish' || /すなを|ほりすすみ|まがりかど/.test(line))) {
    const channel = /みぞ|みちが|まがりかど|ぬけました|あとから|かえれました/.test(line);
    if (channel) path('M483 640 Q548 557 473 465', '#35b3ba', line.includes('せまい') ? 35 : 82);
    oval(480, 637, 139, 46, '#35b3ba');
    for (const d of [-1, 1]) oval(480 + d * 80, 578, 34, 26, '#766775', d * .4);
    const escaped = /ぬけました|あとから|かえれました/.test(line);
    fish(479, escaped ? 413 : 632, .83, red);
    if (line.includes('あとから')) for (const x of [414, 462, 521]) fish(x, 639, .45, gold);
  } else if (effect === 'fish') for (let i = 0; i < 4; i++) {
    const x = 110 + i * 222, y = 90 + rand() * 68;
    if (clear(x, y, 74)) fish(x, y, 1.3, red);
  }
  if (effect === 'halves') for (const d of [-1, 1]) at(480 + d * 36, 453, .95, d * .26, () => {
    oval(0, 0, 30, 42, red);
    oval(-5 * d, 0, 25, 37, cream);
    oval(-10 * d, -3, 4, 9, ink);
  });
  if (effect === 'notes' && line.includes('かいの')) item(480, 451, 1.1, 'かい');
  if (effect === 'notes' || effect === 'sleep') {
    for (let i = 0; i < 4; i++) at(effect === 'sleep' ? (squirrels ? 463 : palX) + i * 36 - 60 : 127 + i * 225, (squirrels ? 452 : 168) - i * 31, .78, .23, () => {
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
  if (!indoors && !station && !moon && !snow && !deep) for (const x of [24, 916]) {
    for (let i = 0; i < 17; i++) {
      oval(x + rand() * 139 - 60, 719, 21, 42 + rand() * 101, i % 2 ? green : '#42936a', rand() * 2 - 1);
    }
    flower(x + 13, 662, .96, cream);
    flower(x + 71, 692, .69, '#ff7c66');
  }
  c.fillStyle = c.createPattern(paper(), 'repeat');
  c.fillRect(0, 0, 960, 720);
}
