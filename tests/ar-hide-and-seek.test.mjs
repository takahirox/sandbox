import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from '../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../scripts/capture_screenshots.mjs';

let browser, site;
before(async () => {
  site = await previewServer(resolve(import.meta.dirname, '..'));
  browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
});
after(async () => {
  await browser?.close();
  await site?.close();
});

// Substitute only the XR interfaces. Use the actual shaders, depth texture,
// viewport, DOM events and readback for both the visible and picking passes.
function installXR(mode) {
  const state = window.xr = {mode, requests:0, checks:0, time:0, deleted:0, canceled:0, x:0};
  const mat = (matrix = new DOMMatrix()) => matrix.toFloat32Array();
  const pose = matrix => ({transform:{matrix:mat(matrix),inverse:{matrix:mat(matrix.inverse())}}});
  const session = state.session = Object.assign(new EventTarget(),{
    depthUsage:'cpu-optimized', depthDataFormat:'luminance-alpha',
    domOverlayState:{type:'screen'}, visibilityState:'visible',
    requestAnimationFrame(callback) { state.next = callback; },
    updateRenderState() {},
    requestReferenceSpace(type) {
      if (type === 'local') return state.space = new EventTarget();
      return {};
    },
    requestHitTestSource() { return {cancel() { state.canceled++; }}; },
    async end() { this.dispatchEvent(new Event('end')); },
  });
  window.__sandboxCapture = mode === 'capture';
  Object.defineProperty(navigator,'xr',{value:{
    async isSessionSupported() { state.checks++; return mode !== 'unsupported'; },
    async requestSession(type,options) {
      state.requests++;
      state.type = type;
      state.required = options.requiredFeatures;
      if (mode === 'denied') throw new DOMException('Denied','NotAllowedError');
      if (mode === 'gpu') session.depthUsage = 'gpu-optimized';
      return session;
    },
  }});
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
  window.XRWebGLLayer = class {
    constructor(s,gl) {
      state.gl = gl;
      gl.canvas.width = 380;
      gl.canvas.height = 670;
      this.framebuffer = null;
    }
    getViewport() { return {x:10,y:15,width:360,height:640}; }
  };
  const anchors = new Set();
  const data = new Uint16Array(160*90);
  const depth = {
    width:160, height:90, rawValueToMeters:.001, data:data.buffer,
    normDepthBufferFromNormView:{matrix:mat(new DOMMatrix().translate(1,0).rotate(90))},
    getDepthInMeters(x,y) { return data[Math.floor(x*90)*160+Math.floor((1-y)*160)]*.001; },
  };
  const frame = {
    getViewerPose() {
      if (state.blind) return null;
      const camera = pose(new DOMMatrix().translate(state.x,0,0).rotate(-15,0,0).translate(0,0,state.back || 0));
      const projectionMatrix = [2,0,0,0,0,1.125,0,0,0,0,-1.01,-1,0,0,-.08,0];
      return {...camera,emulatedPosition:state.emulated,views:[{...camera,projectionMatrix}]};
    },
    get trackedAnchors() { return state.missing ? new Set() : anchors; },
    getPose(space) { return state.badAnchor ? null : pose(space); },
    getDepthInformation() { return state.noDepth ? null : depth; },
    getHitTestResults() {
      const matrix = new DOMMatrix().translate(state.x,-.259,-.966).rotate(state.wall ? 90 : 0,0,0);
      return [{
        getPose() { return pose(matrix); },
        async createAnchor() {
          if (state.fail) throw Error('No anchor');
          if (state.delay) await new Promise(resolve => state.finish = resolve);
          const anchor = { anchorSpace:matrix, delete() {
            anchors.delete(anchor);
            state.deleted++;
          }};
          anchors.add(anchor);
          return anchor;
        },
      }];
    },
  };
  state.advance = async ({frames = 1, gap = 0, ...changes} = {}) => {
    Object.assign(state,changes);
    state.time += gap;
    data.fill(state.depth ?? 1000);
    // Obstacle covers only the left half of the center chest. Only rows
    // 80..95 in view space (columns in the rotated depth buffer) are near.
    if (state.leg !== undefined)
      for (let y=35; y<=44; y++) data.fill(state.leg,y*160+80,y*160+96);
    for (let i=0; i<frames; i++) {
      state.next(state.time+=33,frame);
      await Promise.resolve();
    }
    const pixel = new Uint8Array(4);
    const alpha = x => {
      state.gl.readPixels(x+10,15+640-(state.back ? 310 : 300),1,1,state.gl.RGBA,state.gl.UNSIGNED_BYTE,pixel);
      return pixel[3];
    };
    return {error:state.gl.getError(),left:alpha(state.back ? 179 : 165),right:alpha(state.back ? 181 : 195)};
  };
}

async function open(t,mode = 'play') {
  const page = await browser.newPage({viewport:{width:360,height:640},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors,[]);
  });
  await page.addInitScript(installXR,mode);
  await page.goto(site.origin+'/sandbox/projects/ar-hide-and-seek/');
  assert.equal(await page.evaluate(() => xr.requests),0);
  if (mode === 'play') {
    await page.click('#start');
    await page.waitForFunction(() => !!xr.next);
    await advance(page,{frames:5});
  }
  return page;
}

async function advance(page,changes) {
  const result = await page.evaluate(changes => xr.advance(changes),changes);
  assert.equal(result.error,0);
  return [result.left,result.right];
}
const count = page => page.textContent('#count');
const act = page => page.click('#action');
const tap = (page,x = 195) => page.touchscreen.tap(x,300);
async function place(page,x) {
  await advance(page,{x,frames:6});
  await act(page);
  await advance(page,{frames:6});
}

test('gallery never probes XR, unsupported and denied sessions explain the limitation',async t => {
  const capture = await open(t,'capture');
  assert.equal(await capture.evaluate(() => xr.checks),0);
  assert.ok(await capture.isDisabled('#start'));
  assert.equal(await capture.textContent('figcaption'),'Scene preview');
  const unsupported = await open(t,'unsupported');
  assert.match(await unsupported.textContent('#status'),/unavailable/);
  for (const mode of ['gpu','denied']) {
    const page = await open(t,mode);
    await page.click('#start');
    assert.ok(await page.isHidden('#overlay'));
    assert.ok(await page.isEnabled('#start'));
    assert.match(await page.textContent('#status'),mode === 'gpu' ? /depth/ : /access/);
  }
});

test('one session from placement through private handoff, recovery, depth-tested discovery and replay',async t => {
  const page = await open(t);
  assert.deepEqual(await page.evaluate(() => [xr.type,xr.required]),
    ['immersive-ar',['hit-test','anchors','depth-sensing','dom-overlay']]);
  await advance(page,{wall:true});
  assert.ok(await page.isDisabled('#action'));
  await advance(page,{wall:false,depth:550});
  assert.ok(await page.isDisabled('#action'));
  await advance(page,{depth:1000,fail:true});
  await act(page);
  await advance(page,{frames:2});
  assert.match(await page.textContent('#message'),/Couldn’t anchor/);
  await advance(page,{fail:false});
  await place(page,0);
  assert.ok(await page.isDisabled('#action')); // overlap
  await page.click('#undo');
  assert.equal(await page.evaluate(() => xr.deleted),1);
  for (const x of [-.26,.26,0]) await place(page,x);
  assert.equal(await count(page),'Hide · 3 / 3');
  await act(page);
  assert.deepEqual(await advance(page,{frames:5}),[0,0]);
  assert.equal(await page.textContent('#action'),'Start seeking');
  await advance(page,{missing:true});
  assert.ok(await page.isDisabled('#action'));
  await advance(page,{missing:false,frames:4});
  assert.ok(await page.isDisabled('#action'));
  await advance(page);
  await act(page);
  assert.deepEqual(await advance(page,{frames:5}),[255,255]);
  for (const flag of ['blind','emulated','noDepth','badAnchor']) {
    await tap(page);
    assert.deepEqual(await advance(page,{[flag]:true}),[0,0]);
    assert.equal(await count(page),'Found · 0 / 3');
    await advance(page,{[flag]:false,frames:5});
  }
  await advance(page,{noDepth:true});
  assert.deepEqual(await advance(page,{noDepth:false}),[255,255]);
  await page.evaluate(() => {
    xr.session.visibilityState = 'visible-blurred';
    xr.session.dispatchEvent(new Event('visibilitychange'));
  });
  assert.deepEqual(await advance(page),[0,0]);
  await page.evaluate(() => {
    xr.session.visibilityState = 'visible';
    xr.session.dispatchEvent(new Event('visibilitychange'));
  });
  await advance(page,{frames:5});
  await page.evaluate(() => xr.space.dispatchEvent(new Event('reset')));
  await tap(page);
  assert.deepEqual(await advance(page,{frames:4}),[0,0]);
  await advance(page);
  assert.equal(await count(page),'Found · 0 / 3');
  assert.deepEqual(await advance(page,{depth:450}),[0,0]);
  await tap(page);
  await advance(page);
  assert.equal(await count(page),'Found · 0 / 3');
  await advance(page,{depth:1000});
  for (const leg of [0,400]) {
    assert.deepEqual(await advance(page,{leg}),[0,255]);
    await tap(page,165);
    await advance(page);
    assert.equal(await count(page),'Found · 0 / 3');
  }
  await tap(page,40);
  await advance(page);
  assert.equal(await count(page),'Found · 0 / 3');
  assert.deepEqual(await advance(page,{leg:2000,back:.68,depth:2200}),[0,0]); // fast jump
  assert.deepEqual(await advance(page,{frames:5}),[255,255]);
  await page.touchscreen.tap(180,310);
  await advance(page);
  assert.equal(await count(page),'Found · 0 / 3');
  for (const [i,x] of [0,-.26,.26].entries()) {
    await advance(page,{x,back:0,depth:1000,leg:400,frames:6});
    await tap(page);
    await advance(page);
    assert.equal(await count(page),'Found · '+(i+1)+' / 3');
    await tap(page);
    await advance(page,{frames:10});
    assert.equal(await count(page),'Found · '+(i+1)+' / 3');
    await advance(page,{gap:1300,frames:6});
  }
  assert.equal(await page.textContent('#action'),'New round');
  await act(page);
  assert.equal(await count(page),'Hide · 0 / 3');
  assert.deepEqual(await page.evaluate(() => [xr.requests,xr.deleted]),[1,4]);
  await page.click('#exit');
  assert.equal(await page.evaluate(() => xr.canceled),1);
});

test('unrecoverable anchors, native session end and delayed placement release resources',async t => {
  for (const cause of ['loss','end','late']) {
    const page = await open(t);
    if (cause === 'late') {
      await advance(page,{delay:true});
      await act(page);
      await advance(page);
      await page.evaluate(() => { dispatchEvent(new Event('pagehide')); xr.finish(); });
    } else {
      await place(page,0);
      if (cause === 'end') await page.evaluate(() => xr.session.end());
      else {
        await advance(page,{missing:true});
        await advance(page,{gap:21000});
      }
    }
    assert.ok(await page.isHidden('#overlay'));
    assert.match(await page.textContent('#status'),/no longer be trusted/);
    assert.deepEqual(await page.evaluate(() => [xr.deleted,xr.canceled]),[1,1]);
  }
});
