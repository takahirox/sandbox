// Model in millimetres, +Z faces the hider. Batch the little pieces by
// articulation so the number of rivets never determines draw-call count.
export function makeModel() {
  const body = [], lid = [], coins = [], shadow = [], ring = [];
  const walnut = 0, brass = 1, recess = 2, gold = 3;
  let target = body;
  const { sin, cos, PI } = Math;

  function point(matrix, xyz, w) {
    const p = matrix.transformPoint(new DOMPoint(...xyz, w));
    return [p.x, p.y, p.z];
  }

  // Sweep a profile along X. Use flat normals for the edges
  // and triangle fans for the end caps.
  function extrusion(m, width, profile, material) {
    const half = width / 2;
    for (let i = 0; i < profile.length; i++) {
      const [y, z] = profile[i], [v, w] = profile[(i + 1) % profile.length];
      const length = Math.hypot(w-z, v-y);
      const n = point(m, [0, (w-z)/length, (y-v)/length], 0);
      const a = point(m, [-half,y,z], 1), b = point(m, [half,y,z], 1);
      const c = point(m, [half,v,w], 1), d = point(m, [-half,v,w], 1);
      for (const p of [a,b,c,c,d,a]) target.push(...p,...n,material);
      for (const sign of [-1,1]) {
        const normal = point(m, [sign,0,0], 0);
        for (const p of [point(m,[sign*half,0,0],1), sign < 0 ? a : b, sign < 0 ? d : c])
          target.push(...p,...normal,material);
      }
    }
  }

  function box(m, x,y,z, width,height,depth, material = brass, bevel = 0.45) {
    const h = height/2, d = depth/2, r = Math.min(bevel, h*.8, d*.8);
    extrusion(m.translate(x,y,z),width, [
      [h-r,d],[-h+r,d],[-h,d-r],[-h,-d+r],[-h+r,-d],[h-r,-d],[h,-d+r],[h,d-r],
    ], material);
  }

  function disk(m, radius, height, material = brass, segments = 12) {
    extrusion(m, height, Array.from({length: segments}, (_, i) =>
      [radius*cos(i*2*PI/segments), radius*sin(i*2*PI/segments)]), material);
  }

  const origin = new DOMMatrix();
  // Recessed lining, planked sides and rolled brass rims.
  box(origin,0,47,0, 149,4,89, recess);
  box(origin,0,6,0, 148,5,88, walnut);
  for (const side of [0,90,180,270]) {
    const m = origin.rotate(0,side,0);
    const front = side % 180 === 0;
    const span = front ? 158 : 96, face = front ? 48 : 79;
    for (let i=0; i<3; i++)
      box(m,0,13+i*18,face-4,front ? span : span-16,17.85,8,walnut,.75);
    for (const y of [6,57]) box(m,0,y,face,front ? span+2 : span-2,6,2);
    for (const sign of [-1,1]) {
      const x = sign*(front ? 54 : 42);
      box(m,x,32,face,11,58,3);
      for (const y of [10,31,54])
        disk(m.translate(x,y,face+2.25).rotate(0,-90,0),1.9,2,gold);
      box(m,sign*(span/2-5),5,face+.7,10,10,3.4);
      if (!front) {
        disk(m.translate(16*sign,36,face+1).rotate(0,-90,0),5,3);
        box(m,16*sign,30,face+5,3,14,4);
      }
    }
    if (!front) box(m,0,23,face+5,34,4,4);
    if (side === 180)
      for (const x of [-54,54]) disk(m.translate(x,61,face+1),3,16);
  }

  // Arched lid. Slats follow a circular section with its centre at y=49.
  target = lid;
  for (let i=-6; i<=6; i++) {
    const angle = i * 12;
    const m = origin.translate(0,49,0).rotate(angle,0,0);
    box(m,0,46,0,158,7,10.3,walnut,.7);
    for (const x of [-54,54,-77,77]) {
      box(m,x,50,0,Math.abs(x)===54 ? 11 : 5,2.4,10.65,brass,.22);
      if (i%2 === 0 && Math.abs(x)===54)
        disk(m.translate(x,51.7,0).rotate(0,0,90),1.9,1.9,gold);
    }
  }
  for (const sign of [-1,1]) {
    const cap = origin.translate(76*sign,65,0);
    extrusion(cap,6,Array.from({length: 25},(_,i) => {
      const a=(i-12)*.111;
      return [49*cos(a)-16,49*sin(a)];
    }),walnut);
    box(origin,0,64,sign*48,160,6,2);
    box(origin,sign*79,64,0,2,6,95);
  }
  // Hinged hasp with a raised keyhole surround.
  box(origin,0,62,50,16,24,3);
  disk(origin.translate(0,51,52).rotate(0,-90,0),11,4,brass,24);
  disk(origin.translate(0,51,54.3).rotate(0,-90,0),8.6,1,gold,24);
  disk(origin.translate(0,53,55).rotate(0,-90,0),2.65,1,recess);
  box(origin,0,49,55,3.4,6,1,recess);
  disk(origin.translate(0,70,52),2.1,20);

  target = coins;
  for (let i=0; i<42; i++) {
    const a = i*2.4, r = Math.sqrt(i/42);
    const m = origin.translate(61*r*cos(a), 67-17*r, 31*r*sin(a))
      .rotate(21*sin(i), i*39, 90+14*cos(i));
    disk(m,10,2.5,gold,20);
    disk(m.translate(1.3,0,0),7.9,.5,brass,20);
    disk(m.translate(1.6,0,0),5,.45,gold,6);
  }

  target = shadow;
  for (const [x,z] of [[-1,-1],[1,-1],[1,1],[-1,-1],[-1,1],[1,1]])
    target.push(x*144,1,z*112,0,1,0,4);
  target = ring;
  for (let i=0; i<64; i++) {
    const m = origin.rotate(0,i*360/64,0);
    box(m,0,2,31,3.2,1.5,2.6,5);
  }
  return {body,lid,coins,shadow,ring};
}
