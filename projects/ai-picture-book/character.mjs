// A 100 × 100 thumbnail makes coordinates percentages of the framing guide.
// Only coarse drawing parameters survive this call. No matching or face database.
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const light = ([r, g, b]) => .3 * r + .6 * g + .1 * b;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function fromCrop(crop) {
  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 100;
  try {
    const ctx = thumbnail.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(crop, 0, 0, 100, 100);
    return illustrate(ctx.getImageData(0, 0, 100, 100));
  } finally {
    thumbnail.width = 0;
  }
}

function illustrate({ width, height, data }) {
  if (width !== 100 || height !== 100 || data.length !== 40000) return null;
  // Average small patches to soften JPEG noise, freckles and highlights.
  function patch(x, y, radius = 1) {
    const rgb = [0, 0, 0];
    x = clamp(Math.round(x), radius, 99 - radius);
    y = clamp(Math.round(y), radius, 99 - radius);
    for (let j = y - radius; j <= y + radius; j++) {
      for (let i = x - radius; i <= x + radius; i++) {
        const k = (j * 100 + i) * 4;
        for (let n = 0; n < 3; n++) rgb[n] += data[k + n];
      }
    }
    return rgb.map(v => v / (2 * radius + 1) ** 2);
  }

  // Seek two local dark spots surrounded by lighter pixels near the eye guide.
  // Prefer level pairs over a strong isolated shadow or a stray lock of hair.
  function eye(x0, y) {
    let best = { score: 0 };
    for (let x = x0 - 7; x <= x0 + 7; x++) {
      const center = light(patch(x, y));
      const surround = mean([patch(x - 5, y), patch(x + 5, y), patch(x, y - 4), patch(x, y + 5)].map(light));
      const score = surround - center - Math.abs(x - x0);
      if (score > best.score) best = { x, score };
    }
    return best;
  }
  let pair, score = 0;
  for (let y = 39; y <= 54; y++) {
    const left = eye(38, y), right = eye(61, y);
    const strength = Math.min(left.score, right.score) + .3 * (left.score + right.score) - Math.abs(y - 46);
    if (strength > score && Math.min(left.score, right.score) > 14) {
      pair = { x: Math.round((left.x + right.x) / 2), y, gap: right.x - left.x };
      score = strength;
    }
  }
  if (!pair || pair.gap < 16 || pair.gap > 33) return null;
  const { x, y, gap } = pair;
  const sides = [-1, 1];
  const cheeks = sides.map(d => patch(x + d * gap * .62, y + gap * .45, 3));
  const skin = cheeks[0].map((v, i) => (v + cheeks[1][i]) / 2);
  if (light(skin) < 24 || distance(...cheeks) > 145) return null;
  // Match shadows at the roots and use a lighter patch for the paint.
  const crown = [-.9, -.45, 0, .45, .9].map(d => patch(x + gap * d, y - gap * 1.48, 3))
    .sort((a, b) => light(a) - light(b));
  const hair = crown[1];
  const matchesHair = (u, v) => {
    const p = patch(u, v, 2);
    return distance(p, hair) < distance(p, skin) && distance(p, hair) < 100
      && Math.abs((p[0] - p[2]) - (hair[0] - hair[2])) < 30;
  };

  // Measure the silhouette relative to eye separation, not to the crop size.
  function breadth(row) {
    return mean(sides.map((d, i) => {
      let r = .6;
      while (r < 1.4 && distance(patch(x + d * gap * r, y + gap * row), cheeks[i]) < 70) r += .04;
      return r;
    }));
  }
  const fringe = [-.6, -.3, 0, .3, .6].map(offset => {
    let h = .31;
    while (h < 1.2 && !matchesHair(x + gap * offset, y - gap * h)) h += .08;
    return h;
  });
  function coverage(row) {
    return sides.flatMap(d => [1.15, 1.4, 1.75].map(r => matchesHair(x + d * gap * r, y + gap * row))).filter(Boolean).length;
  }
  // Look for a lip line below the nose, allowing a bright center (teeth).
  let contrast = 0, lip;
  for (let row = .72; row <= 1.18; row += .05) {
    const line = [-.32, -.17, 0, .17, .32].map(d => light(patch(x + gap * d, y + gap * row)));
    const delta = light(skin) - mean(line);
    if (delta > contrast) {
      lip = row;
      contrast = delta;
    }
  }
  if (contrast < 10) return null;

  // Round to drawing units and warm the palette to match the cut-paper scene.
  function color(values) {
    return '#' + values.map(v => clamp(Math.round(v / 4) * 4, 0, 255).toString(16).padStart(2, '0')).join('');
  }
  const [r, g, b] = crown[3];
  const widthRatio = breadth(.45);
  const sweep = mean(fringe.slice(0, 2)) - mean(fringe.slice(-2));
  const length = coverage(1.95) >= 2 ? 'long' : coverage(1.32) >= 3 ? 'bob' : 'short';
  const full = coverage(-.5) >= 4;
  // Use the vertical span of the dark area for eye shape, and estimate
  // smile width from the outer edges of the lip line.
  const opening = mean(sides.map((d, i) => {
    const u = x + d * gap / 2;
    const threshold = (light(cheeks[i]) + light(patch(u, y))) / 2;
    return [-2, -1, 0, 1, 2].filter(v => light(patch(u, y + v)) < threshold).length;
  }));
  const smile = mean(sides.map((d, i) => {
    let r = .28;
    while (r < .65 && light(patch(x + d * gap * r, y + gap * lip)) < light(cheeks[i]) - 22) r += .04;
    return r;
  }));
  return Object.freeze({
    skin: color([skin[0] * 1.12, skin[1] * 1.13, skin[2] * 1.08]),
    hair: color([r * 1.17 + 8, g * 1.06 + 2, b * .8 + 11]),
    length,
    style: mean(fringe) < .62 ? 'bangs' : Math.abs(sweep) > .32 ? 'swept' : full ? 'curls' : 'tuft',
    part: sweep < 0 ? -1 : 1,
    width: clamp(Math.round(80 + 33 * (widthRatio - 1)), 73, 88),
    jaw: clamp(Math.round(54 + 55 * (breadth(1.03) - .9)), 40, 68),
    spacing: clamp(Math.round(35 / widthRatio), 28, 39),
    eye: Math.round(3 + opening * 2),
    smile: Math.round(6 + smile * 19),
    mouth: Math.round(lip * 39),
  });
}
