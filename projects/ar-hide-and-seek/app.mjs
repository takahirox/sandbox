import { renderer } from './renderer.mjs';
import { Tracking, placement, recovery, lost } from './tracking.mjs';

const byId = id => document.getElementById(id);
const start = byId('start'), overlay = byId('overlay'), action = byId('action');
const undo = byId('undo'), status = byId('status');
const requirements = status.textContent;
const ended = 'AR ended. Hiding spots can no longer be trusted. Start a new round.';
const total = 3;
let active, starting;

function label(element,text) {
  if (element.textContent !== text) element.textContent = text;
}

function prompt(text, retry = true) {
  status.textContent = text;
  start.disabled = !retry;
  start.hidden = !retry;
  start.textContent = 'Start AR';
}

function release(anchor) {
  // Some runtimes invalidate anchor handles as soon as the session ends.
  try { anchor.delete(); } catch {}
}

class Round {
  tracking = new Tracking();
  items = [];
  phase = 'hide';
  found = 0;
  listeners = new AbortController();
  light = {sun:[-.7,.85,.6],tint:[1,.96,.9]};

  constructor(session) {
    this.session = session;
    const {signal} = this.listeners;
    session.addEventListener('end', () => this.stop(ended,false),{signal});
    session.addEventListener('visibilitychange',this.pause,{signal});
    overlay.addEventListener('beforexrselect', e => e.preventDefault(),{signal});
    overlay.addEventListener('click', e => {
      if (e.target !== overlay || this.phase !== 'seek' || !this.tracking.ready || this.opening) return;
      const rect = overlay.getBoundingClientRect();
      this.tap = {x:(e.clientX-rect.left)/rect.width, y:(e.clientY-rect.top)/rect.height};
    },{signal});
    byId('exit').addEventListener('click', () => this.stop(requirements),{signal});
    undo.addEventListener('click', () => {
      if (this.phase !== 'hide' || this.pending || !this.items.length) return;
      release(this.items.pop().anchor);
      this.pause();
    },{signal});
    action.addEventListener('click', () => {
      if (this.phase === 'done') {
        this.phase = 'hide';
        this.found = 0;
        this.pause();
      } else if (this.tracking.ready && !this.pending) {
        if (this.phase === 'pass') {
          this.phase = 'seek';
          this.pause();
        } else if (this.phase === 'hide' && this.items.length === total) {
          this.phase = 'pass';
          this.pause();
        } else if (this.phase === 'hide') {
          this.place = true;
        }
      }
    },{signal});
  }

  async init() {
    const s = this.session;
    if (!s.domOverlayState || s.depthUsage !== 'cpu-optimized' ||
        !['luminance-alpha','unsigned-short'].includes(s.depthDataFormat))
      return this.stop(requirements);
    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextlost', () => this.stop(ended), {signal:this.listeners.signal});
    const gl = canvas.getContext('webgl2',{alpha:true,xrCompatible:true});
    if (!gl) return this.stop('AR requires WebGL 2. Try another device.');
    await gl.makeXRCompatible();
    if (this.stopped) return;
    this.layer = new XRWebGLLayer(s,gl,{alpha:true,depth:true,antialias:true});
    s.updateRenderState({baseLayer:this.layer,depthNear:.04,depthFar:15});
    this.graphics = renderer(gl);
    this.space = await s.requestReferenceSpace('local');
    if (this.stopped) return;
    this.space.addEventListener('reset',this.pause,{signal:this.listeners.signal});
    const viewer = await s.requestReferenceSpace('viewer');
    if (this.stopped) return;
    const source = await s.requestHitTestSource({space:viewer});
    if (this.stopped) return source.cancel();
    this.source = source;
    if (s.enabledFeatures?.includes('light-estimation'))
      s.requestLightProbe().then(probe => { if (!this.stopped) this.probe = probe; }).catch(() => {});
    this.pause();
    overlay.hidden = false;
    s.requestAnimationFrame(this.frame);
  }

  stop(message,endSession = true) {
    if (this.stopped) return;
    this.stopped = true;
    this.listeners.abort();
    overlay.hidden = true;
    for (const item of this.items) release(item.anchor);
    this.items = [];
    try { this.source?.cancel(); } catch {}
    this.graphics?.dispose();
    if (endSession) this.session.end().catch(() => {});
    active = null;
    prompt(message);
  }

  pause = () => {
    this.tracking.interrupt();
    this.tracking.missingSince = null;
    this.tap = this.place = null;
    this.update(recovery);
  };

  update(warning,canPlace = false) {
    const hiding = this.phase === 'hide', passing = this.phase === 'pass';
    const done = this.phase === 'done', full = this.items.length === total;
    if (overlay.dataset.phase !== this.phase) overlay.dataset.phase = this.phase;
    label(byId('count'),hiding ? 'Hide · '+this.items.length+' / '+total :
      passing ? 'Ready to seek' : 'Found · '+this.found+' / '+total);
    undo.hidden = !hiding || !this.items.length;
    undo.disabled = !!this.pending;
    action.hidden = this.phase === 'seek';
    action.disabled = !done && (!!warning || !!this.pending || (hiding && !full && !canPlace));
    label(action,done ? 'New round' : passing ? 'Start seeking' : full ? 'Pass phone' : 'Place chest');
    let hint;
    if (done) hint = 'All three treasures found!';
    else if (warning) hint = warning;
    else if (passing) hint = 'Hand the phone to the seeker';
    else if (!hiding) hint = this.opening ? 'Treasure found!' : 'Tap a visible chest within 1.5 m';
    else if (this.pending) hint = 'Securing chest…';
    else if (full) hint = 'Turn away from the treasures';
    else if (this.failed) hint = 'Couldn’t anchor here. Try another spot.';
    else hint = canPlace ? 'Place on the ring' : 'Aim at a clear, level surface nearby';
    label(byId('message'),hint);
  }

  async anchor({hit,yaw}) {
    this.pending = true;
    try {
      const anchor = await hit.createAnchor();
      if (this.stopped) return release(anchor);
      this.items.push({anchor,yaw});
      this.failed = false;
      this.pause();
    } catch {
      this.failed = true;
    } finally {
      this.pending = false;
    }
  }

  illuminate(frame) {
    const estimate = this.probe && frame.getLightEstimate(this.probe);
    if (!estimate) return;
    const {x,y,z} = estimate.primaryLightDirection;
    const intensity = estimate.primaryLightIntensity;
    const peak = Math.max(intensity.x,intensity.y,intensity.z);
    if (Math.hypot(x,y,z) > .1 && peak > 0) {
      this.light.sun = [x,y,z];
      this.light.tint = [intensity.x,intensity.y,intensity.z].map(c => .45+.65*c/peak);
    }
  }

  frame = (time,frame) => {
    if (this.stopped) return;
    try {
      this.tick(time,frame);
    } catch (error) {
      if (error.name !== 'InvalidStateError') {
        this.stop('AR rendering unavailable. ' + requirements);
        return;
      }
      this.graphics.clear(this.layer.framebuffer);
      this.pause();
    }
    if (!this.stopped) this.session.requestAnimationFrame(this.frame);
  };

  tick(time,frame) {
    const {tracking,graphics,layer,items} = this;
    const tap = this.tap, place = this.place;
    this.tap = this.place = null;
    if (this.session.visibilityState !== 'visible' || this.phase === 'done') {
      graphics.clear(layer.framebuffer);
      return this.pause();
    }
    const sample = tracking.sample(frame,this.space,items,time);
    if (sample.lost) return this.stop(lost);
    if (sample.message || this.phase === 'pass') {
      graphics.clear(layer.framebuffer);
      return this.update(sample.message);
    }

    const candidate = this.phase === 'hide' && items.length < total && !this.pending &&
      placement(frame,this.source,this.space,sample);
    if (candidate && place) this.anchor(candidate);
    this.illuminate(frame);
    const progress = this.opening ? Math.min(1,(time-this.opening.time)/650) : 0;
    const models = items.map((item,index) => ({
      matrix:new DOMMatrix(sample.poses[index]).rotate(0,item.yaw,0),
      opening:this.opening?.item === item ? 1-(1-progress)**3 : 0,
    }));
    const selected = graphics.render(layer,sample.view,sample.depth,models,candidate?.matrix,tap,this.light);
    if (this.opening && time-this.opening.time > 1650) {
      const index = items.indexOf(this.opening.item);
      release(items.splice(index,1)[0].anchor);
      this.opening = null;
      if (this.found === total) this.phase = 'done';
      tracking.interrupt();
    } else if (tap && items[selected] && !this.opening && this.phase === 'seek') {
      this.opening = {item:items[selected],time};
      this.found++;
    }
    this.update(null,!!candidate);
  }
}

async function launch() {
  if (active || start.disabled || globalThis.__sandboxCapture) return;
  const request = starting = {};
  start.disabled = true;
  label(start,'Starting AR…');
  try {
    const session = await navigator.xr.requestSession('immersive-ar',{
      requiredFeatures:['hit-test','anchors','depth-sensing','dom-overlay'],
      optionalFeatures:['light-estimation'],
      domOverlay:{root:overlay},
      depthSensing:{usagePreference:['cpu-optimized'],dataFormatPreference:['luminance-alpha']},
    });
    if (starting !== request) {
      await session.end();
      return;
    }
    starting = null;
    const round = active = new Round(session);
    try { await round.init(); }
    catch { round.stop('Couldn’t initialize AR. '+requirements); }
  } catch (error) {
    if (starting !== request) return;
    starting = null;
    prompt(error.name === 'NotSupportedError' ? 'Required AR features unavailable. '+requirements : 'AR did not start. Allow camera and AR access to play.');
  }
}

if (!globalThis.__sandboxCapture) {
  start.addEventListener('click',launch);
  window.addEventListener('pagehide',() => {
    active?.stop(ended);
    if (starting) {
      starting = null;
      prompt(requirements);
    }
  });
  const unavailable = 'AR unavailable here. '+requirements;
  if (!navigator.xr) prompt(unavailable,false);
  else navigator.xr.isSessionSupported('immersive-ar')
    .then(ok => prompt(ok ? requirements : unavailable,ok))
    .catch(() => prompt(unavailable,false));
}
