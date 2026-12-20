export const recovery = 'Look slowly around an area you scanned before.';
export const lost = 'Tracking was lost. The hiding spots can no longer be trusted. Start a new round.';

function matrixOK(m) {
  return m?.length === 16 && m.every(Number.isFinite);
}

function validPose(pose) {
  const m = pose?.transform?.matrix;
  return !pose?.emulatedPosition && matrixOK(m) && m[15] === 1 &&
    [0,4,8].every(i => Math.abs(Math.hypot(m[i],m[i+1],m[i+2])-1) < .01);
}

function distance(a,b) {
  return Math.hypot(a[12]-b[12], a[13]-b[13], a[14]-b[14]);
}

function rapidMotion(a,b,seconds) {
  let trace = 0;
  for (const i of [0,1,2,4,5,6,8,9,10]) trace += a[i]*b[i];
  const angle = Math.acos(Math.min(1,Math.max(-1,(trace-1)/2)));
  return distance(a,b) > .03+seconds*2 || angle > .045+seconds*3.5;
}

function usableDepth(depth) {
  if (!depth || !matrixOK(depth.normDepthBufferFromNormView?.matrix) ||
      !Number.isFinite(depth.rawValueToMeters) || depth.rawValueToMeters <= 0 ||
      !depth.width || !depth.height || depth.data.byteLength !== depth.width*depth.height*2)
    return false;
  // Reject a blank/obstructed view even when the runtime still reports a pose.
  let good = 0;
  for (const x of [.25,.5,.75]) for (const y of [.25,.5,.75]) {
    const z = depth.getDepthInMeters(x,y);
    if (z > .15 && z < 15) good++;
  }
  return good >= 3;
}

export class Tracking {
  previous = null;
  streak = 0;
  ready = false;
  missingSince = null;

  interrupt() {
    this.previous = null;
    this.streak = 0;
    this.ready = false;
  }

  sample(frame,space,items,time) {
    const viewer = frame.getViewerPose(space);
    const view = viewer?.views[0];
    const camera = viewer?.transform?.matrix;
    let valid = validPose(viewer) && viewer.views.length === 1 && validPose(view) &&
      matrixOK(view.transform.inverse.matrix) && matrixOK(view.projectionMatrix);
    const poses = [];
    for (const {anchor} of items) {
      let pose;
      try {
        if (frame.trackedAnchors?.has(anchor)) pose = frame.getPose(anchor.anchorSpace,space);
      } catch (error) {
        if (error.name !== 'InvalidStateError') throw error;
      }
      if (!validPose(pose)) valid = false;
      else poses.push(pose.transform.matrix);
    }
    if (!valid) {
      this.interrupt();
      this.missingSince ??= time;
      return {message: recovery, lost: items.length > 0 && time-this.missingSince >= 20000};
    }
    this.missingSince = null;
    const last = this.previous;
    this.previous = {camera,poses,time};
    const moving = last && (time-last.time > 500 || rapidMotion(last.camera,camera,(time-last.time)/1000)
      || poses.some((m,i) => last.poses[i] && distance(m,last.poses[i]) > .06));
    // The camera can run faster than the depth sensor. Count stable poses
    // independently, but never render or interact on a depth-less frame.
    this.streak = moving ? 0 : this.streak+1;
    const depth = frame.getDepthInformation(view);
    if (!usableDepth(depth)) {
      this.ready = false;
      return {message: 'Depth unavailable. Move slowly in good light.'};
    }
    this.ready = this.streak >= 5;
    return this.ready ? {view,depth,poses} : {message: recovery};
  }
}

// Center ray, horizontal surfaces only. Check the hit against this frame's
// registered depth too, since a plane can extend behind other furniture.
export function placement(frame, source, space, {view,depth,poses}) {
  const hit = frame.getHitTestResults(source)[0];
  const pose = hit?.getPose(space);
  if (!validPose(pose) || pose.transform.matrix[5] < .96) return;
  const m = pose.transform.matrix;
  const camera = view.transform.matrix;
  const range = distance(m,camera);
  if (range < .35 || range > 2 || poses.some(p => distance(m,p) < .21)) return;
  // A phone's projection may be asymmetric. Sample where the hit actually
  // projects, including the optical center offset.
  const eye = new DOMMatrix(view.transform.inverse.matrix);
  const point = eye.transformPoint(new DOMPoint(m[12],m[13],m[14]));
  const clip = new DOMMatrix(view.projectionMatrix).transformPoint(point);
  const u = .5 + .5*clip.x/clip.w, v = .5 - .5*clip.y/clip.w;
  if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return;
  const z = -point.z;
  const real = depth.getDepthInMeters(u,v);
  if (!(z > 0 && real >= z-.008 && real < z+.08)) return;
  const dx = camera[12]-m[12], dz = camera[14]-m[14];
  const yaw = Math.atan2(m[0]*dx+m[2]*dz,m[8]*dx+m[10]*dz)*180/Math.PI;
  return {hit,yaw,matrix: new DOMMatrix(m)};
}
