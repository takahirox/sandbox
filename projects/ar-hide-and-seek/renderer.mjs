import { makeModel } from './model.mjs';

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float kind;
uniform mat4 model, eye, projection;
out vec3 p, n, camera;
flat out int material;

void main() {
  p = position;
  n = mat3(model) * normal;
  material = int(kind);
  camera = (eye * model * vec4(position * .001, 1.)).xyz;
  gl_Position = projection * vec4(camera,1.);
}`;

const fragment = `#version 300 es
precision highp float;
precision highp usampler2D;
in vec3 p, n, camera;
flat in int material;
uniform mat4 eye, depthTransform;
uniform vec4 viewport;
uniform usampler2D depths;
uniform sampler2D grain;
uniform float meters, selection;
uniform vec3 sun, tint;
out vec4 color;

float noiseAt(vec2 at) {
  return texture(grain, at/256.).r;
}

void main() {
  // Framebuffer origin is bottom left. XR normalized view starts at top left.
  vec2 uv = (gl_FragCoord.xy-viewport.xy)/viewport.zw;
  vec4 mapped = depthTransform * vec4(uv.x,1.-uv.y,0.,1.);
  vec2 coord = mapped.xy/mapped.w;
  if (any(lessThan(coord,vec2(0))) || any(greaterThanEqual(coord,vec2(1)))) discard;
  ivec2 size = textureSize(depths,0);
  ivec2 pixel = ivec2(coord*vec2(size));
  float realZ = float(texelFetch(depths,pixel,0).r)*meters;
  float virtualZ = -camera.z;
  if (realZ <= 0. || virtualZ > realZ + .008) discard;
  if (selection > 0.) {
    // Keep the nearest geometry as a blocker even if it cannot be picked.
    bool safe = length(camera) <= 1.5;
    for (int i=-1; i<=1; i++) for (int j=-1; j<=1; j++) {
      ivec2 sampleAt = pixel + ivec2(i,j);
      if (any(lessThan(sampleAt,ivec2(0))) || any(greaterThanEqual(sampleAt,size))
          || float(texelFetch(depths,sampleAt,0).r)*meters < virtualZ) safe = false;
    }
    color = vec4(safe ? selection : 0.,0.,0.,1.);
    return;
  }
  if (material == 4) {
    vec2 edge = abs(p.xz)-vec2(71,40);
    float d = length(max(edge,vec2(0)));
    float penumbra = length(max(abs(p.xz-vec2(12,-5))-vec2(65,39),vec2(0)));
    float alpha = .72*exp(-d*.107) + .28*exp(-penumbra*.039);
    color = vec4(0.,0.,0.,alpha);
    return;
  }
  if (material == 5) {
    color = vec4(1.,.94,.68,1.);
    return;
  }

  vec3 V = normalize(-camera * mat3(eye));
  vec3 N = normalize(n);
  vec3 L = normalize(sun);
  vec3 R = reflect(-V,N);
  vec2 surface = vec2(p.x+.91*p.z, p.y+.53*p.z-.31*p.x);
  float fine = noiseAt(surface*4.);
  float wear = .7*noiseAt(surface*.18)+.3*fine;
  float diffuse = max(dot(N,L),0.);
  float sky = .5+.5*N.y;
  vec3 light = vec3(.29,.22,.17)+vec3(.31,.35,.39)*sky+vec3(1.,.92,.8)*diffuse;
  float glint = max(dot(L,R),0.);
  vec3 rgb;
  if (material == 0) {
    float grainY = p.y+.7*p.z+4.*noiseAt(surface*.043)+1.8*sin(p.x*.054);
    vec2 g = vec2((p.x+p.z)*.095,grainY);
    float fiber = noiseAt(g*vec2(1.,3.))*.48 + noiseAt(g*.55)*.4 + fine*.12;
    float rings = .5+.5*sin(grainY*2.+6.*noiseAt(g*.3));
    vec3 walnut = mix(vec3(.052,.013,.005),vec3(.38,.125,.033),fiber*fiber+.13*rings);
    float seam = min(abs(abs(p.x)-54.),abs(abs(p.z)-42.)+max(0.,75.-abs(p.x)));
    float ao = .62+.38*smoothstep(5.,10.,seam);
    rgb = (walnut*light + vec3(.115*pow(glint,22.)+.01*sky))*ao;
  } else if (material == 2) {
    rgb = vec3(.014,.007,.004)*light;
  } else {
    vec3 metal = material == 3 ? vec3(.99,.59,.12) : vec3(.69,.35,.09);
    float window = smoothstep(.78,.9,dot(R,normalize(vec3(-.7,.5,.55))));
    float room = .055+.63*smoothstep(.0,.68,R.y)+.14*abs(R.x)+1.35*window;
    float fresnel = pow(max(0.,1.-abs(dot(V,N))),4.);
    float patina = smoothstep(.12,.81,wear);
    rgb = metal*(.22*light + room + .22*fresnel + 3.*pow(glint,38.))*(.56+.6*patina);
    rgb += .035*pow(1.-patina,3.)*vec3(.25,1.,.7);
  }
  rgb *= tint * (.64+.36*smoothstep(0.,22.,p.y));
  color = vec4(pow(rgb/(.85+rgb*.58),vec3(.4545)),1.);
}`;

function program(gl) {
  const result = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(result,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result,gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(result) + gl.getAttachedShaders(result).map(s => gl.getShaderInfoLog(s)));
  gl.useProgram(result);
  return result;
}

export function renderer(gl) {
  const pipeline = program(gl);
  const uniforms = {};
  const u = name => uniforms[name] ??= gl.getUniformLocation(pipeline,name);

  const buffer = gl.createBuffer();
  const parts = {}, vertices = [];
  for (const [name, mesh] of Object.entries(makeModel())) {
    parts[name] = [vertices.length/7,mesh.length/7];
    for (const v of mesh) vertices.push(v);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  for (let i=0; i<3; i++) {
    gl.vertexAttribPointer(i,i===2 ? 1 : 3,gl.FLOAT,false,28,i*12);
    gl.enableVertexAttribArray(i);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const grain = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,grain);
  let seed = 238;
  const noise = Uint8Array.from({length:256*256}, () => (seed = Math.imul(16807,seed)) >>> 24);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,256,256,0,gl.RED,gl.UNSIGNED_BYTE,noise);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1i(u('grain'),1);

  const depths = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,depths);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D,filter,gl.NEAREST);
  let width, height;

  // Single-pixel ID pass on taps only. Shift the same viewport over this pixel.
  const pick = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,pick);
  const attachments = [gl.RGBA8,gl.DEPTH_COMPONENT16].map((format,i) => {
    const b = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER,b);
    gl.renderbufferStorage(gl.RENDERBUFFER,format,1,1);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,b);
    return b;
  });

  function begin(framebuffer) {
    gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  function draw(part,matrix) {
    gl.uniformMatrix4fv(u('model'),false,matrix.toFloat32Array());
    gl.drawArrays(gl.TRIANGLES,...parts[part]);
  }

  function render(layer, view, depth, items, reticle, tap, light) {
    const vp = layer.getViewport(view);
    gl.uniformMatrix4fv(u('eye'),false,view.transform.inverse.matrix);
    gl.uniformMatrix4fv(u('projection'),false,view.projectionMatrix);
    gl.uniformMatrix4fv(u('depthTransform'),false,depth.normDepthBufferFromNormView.matrix);
    gl.uniform1f(u('meters'),depth.rawValueToMeters);
    gl.uniform3fv(u('sun'),light.sun);
    gl.uniform3fv(u('tint'),light.tint);
    if (width !== depth.width || height !== depth.height) {
      width = depth.width;
      height = depth.height;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R16UI,width,height,0,gl.RED_INTEGER,gl.UNSIGNED_SHORT,null);
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RED_INTEGER,gl.UNSIGNED_SHORT,new Uint16Array(depth.data));

    function pass(picking,x,y) {
      begin(picking ? pick : layer.framebuffer);
      gl.viewport(x,y,vp.width,vp.height);
      gl.uniform4f(u('viewport'),x,y,vp.width,vp.height);
      for (const [index,{matrix,opening}] of items.entries()) {
        gl.uniform1f(u('selection'),picking ? (index+1)/255 : 0);
        draw('body',matrix);
        draw('lid',opening ? matrix.translate(0,.061,-.049).rotate(-105*opening,0,0)
          .translate(0,-.061,.049) : matrix);
        if (opening) draw('coins',matrix);
      }
    }
    let selected = -1;
    if (tap) {
      pass(true,-Math.floor(tap.x*vp.width),-Math.floor((1-tap.y)*vp.height));
      const pixel = new Uint8Array(4);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      selected = pixel[0]-1;
    }
    pass(false,vp.x,vp.y);
    if (reticle) {
      gl.uniform1f(u('selection'),0);
      draw('ring',reticle);
    }
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    for (const {matrix} of items) draw('shadow',matrix);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    return selected;
  }

  function dispose() {
    for (const b of attachments) gl.deleteRenderbuffer(b);
    gl.deleteFramebuffer(pick);
    gl.deleteTexture(depths);
    gl.deleteTexture(grain);
    gl.deleteBuffer(buffer);
    gl.useProgram(null);
    gl.deleteProgram(pipeline);
  }
  return {render,clear:begin,dispose};
}
