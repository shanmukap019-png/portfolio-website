// Liquid chrome hero (C2).
// The hero sky is a slow liquid-metal surface in the site's lilac and peach. Moving the cursor
// (or a finger) sends ripples across it; a click or tap sends a bigger one. The name stays real DOM
// text on top. Rendered below screen resolution because the surface is soft anyway.
// Reduced motion: one still frame. No WebGL: the CSS gradient underneath stays.

const root = document.documentElement;
const hero = document.querySelector('.hero');
const canvas = hero && hero.querySelector('.gl');
const h1 = hero && hero.querySelector('h1');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}';
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uT;
uniform vec2 uAsp;
uniform vec4 uRip[10];
uniform vec2 uVeil;

const vec3 LILAC = vec3(0.765, 0.725, 1.0);
const vec3 MIST  = vec3(0.902, 0.863, 1.0);
const vec3 PEACH = vec3(1.0, 0.835, 0.776);
const vec3 GLOW  = vec3(0.706, 0.659, 1.0);
const vec3 VIO   = vec3(0.557, 0.486, 0.941);

vec2 hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}
float gnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash(i), f);
  float b = dot(hash(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++){ v += a * gnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
  return v;
}
float ripples(vec2 p){
  float s = 0.0;
  for (int i = 0; i < 10; i++){
    vec4 r = uRip[i];
    if (r.w > 0.0){
      float x = length(p - r.xy * uAsp) - r.z * 0.3;
      s += sin(x * 46.0) * exp(-x * x * 140.0) * exp(-r.z * 0.9) * r.w * smoothstep(0.0, 0.12, r.z);
    }
  }
  return s;
}
float height(vec2 p, vec2 w){ return fbm(p * 0.9 + w) + ripples(p) * 0.026; }

vec3 sky(vec2 uv){
  vec3 c = mix(LILAC, MIST, clamp(uv.y / 0.52, 0.0, 1.0));
  c = mix(c, PEACH, clamp((uv.y - 0.52) / 0.48, 0.0, 1.0));
  float e = length((uv - vec2(0.7, 0.1)) / vec2(1.2, 0.8));
  return mix(c, GLOW, 1.0 - clamp(e / 0.6, 0.0, 1.0));
}

void main(){
  vec2 uv = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes;
  vec2 p = uv * uAsp;
  float t = uT * 0.045;
  vec2 w = vec2(fbm(p * 0.5 + vec2(0.0, t)), fbm(p * 0.5 + vec2(5.2, 1.3) - t)) * 1.35 + vec2(t * 0.6, -t * 0.4);
  float e = 1.5 / uRes.y;
  float h0 = height(p, w);
  vec2 g = vec2(height(p + vec2(e, 0.0), w) - h0, height(p + vec2(0.0, e), w) - h0) / e;
  vec3 n = normalize(vec3(-g * 0.68, 1.0));

  // chrome: colour comes from which way the surface faces, with a thin violet contour
  float k = n.y * 1.1 + n.x * 0.5;
  vec3 col = sky(uv);
  col = mix(col, vec3(1.0), smoothstep(0.1, 0.42, k) * 0.88);
  col = mix(col, PEACH, (1.0 - smoothstep(-0.62, -0.34, k)) * 0.8);
  col = mix(col, VIO, exp(-pow((k + 0.24) / 0.065, 2.0)) * 0.75);
  vec3 L = normalize(vec3(-0.35, -0.75, 0.6));
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 60.0);
  col = mix(col, vec3(1.0), spec * 0.85);

  // a light veil behind the name keeps it easy to read
  float band = exp(-pow((uv.y - uVeil.x) / max(uVeil.y, 0.01), 2.0));
  col = mix(col, vec3(0.965, 0.955, 1.0), band * 0.3);
  gl_FragColor = vec4(col, 1.0);
}`;

function boot(){
  if (!canvas) return;
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return; // the CSS gradient stays

  let prog, U = {};
  let W = 0, H = 0, scale = Math.min(1, Math.max(0.75, (window.devicePixelRatio || 1) * 0.5));
  const rip = new Float32Array(40), ripX = [], ripY = [], ripAt = [], ripS = [];
  let ripN = 0, lastRX = -1e9, lastRY = -1e9;
  let t0 = performance.now(), raf = 0, inView = true, alive = true, ema = 16, frames = 0;
  let veil = [0.45, 0.12];

  function compile(type, src){
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function setup(){
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uT', 'uAsp', 'uRip', 'uVeil'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
  }
  function layout(){
    const hr = hero.getBoundingClientRect();
    W = hr.width; H = hr.height;
    canvas.width = Math.max(1, Math.round(W * scale)); canvas.height = Math.max(1, Math.round(H * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (h1){
      const r = h1.getBoundingClientRect();
      veil = [((r.top + r.bottom) / 2 - hr.top) / H, (r.height / 2) / H * 1.3];
    }
  }
  function addRipple(x, y, strength){
    const i = ripN++ % 10;
    ripX[i] = x / W; ripY[i] = y / H; ripAt[i] = performance.now(); ripS[i] = strength;
  }
  function draw(now){
    for (let i = 0; i < 10; i++){
      const age = ripAt[i] === undefined ? 99 : (now - ripAt[i]) / 1000;
      rip[i * 4] = ripX[i] || 0; rip[i * 4 + 1] = ripY[i] || 0; rip[i * 4 + 2] = age; rip[i * 4 + 3] = age < 5 ? ripS[i] : 0;
    }
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uT, (now - t0) / 1000 + 40);
    gl.uniform2f(U.uAsp, W / H, 1);
    gl.uniform4fv(U.uRip, rip);
    gl.uniform2f(U.uVeil, veil[0], veil[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  try { setup(); } catch (e) { return; }
  layout();

  if (reduce){
    // one still frame, no loop and no listeners
    draw(t0);
    canvas.classList.add('on');
    new ResizeObserver(() => { layout(); draw(t0); }).observe(hero);
    return;
  }

  let last = performance.now();
  function frame(now){
    raf = 0;
    if (!alive || !inView || document.hidden) return;
    const dt = now - last; last = now;
    // drop resolution once if this device can't keep up
    ema += (Math.min(dt, 100) - ema) * 0.05;
    if (++frames > 180 && ema > 30 && scale > 0.46){ scale *= 0.8; frames = 0; ema = 16; layout(); }
    draw(now);
    raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && alive && inView && !document.hidden){ last = performance.now(); raf = requestAnimationFrame(frame); } };

  const local = e => { const r = hero.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; return x >= 0 && y >= 0 && x <= W && y <= H ? [x, y] : null; };
  addEventListener('pointermove', e => {
    if (!inView) return;
    const p = local(e); if (!p) return;
    if (Math.hypot(p[0] - lastRX, p[1] - lastRY) > Math.max(70, W * 0.06)){ addRipple(p[0], p[1], 0.6); lastRX = p[0]; lastRY = p[1]; }
  }, { passive: true });
  addEventListener('pointerdown', e => { const p = local(e); if (p){ addRipple(p[0], p[1], 1.3); lastRX = p[0]; lastRY = p[1]; } }, { passive: true });

  // the one entrance: the surface fades in and a single ripple rolls out from behind the name
  canvas.classList.add('on');
  root.classList.add('gl-on');
  setTimeout(() => { if (h1){ const hr = hero.getBoundingClientRect(), r = h1.getBoundingClientRect(); addRipple((r.left + r.right) / 2 - hr.left, (r.top + r.bottom) / 2 - hr.top, 1.4); } }, 350);
  kick();

  let pending = 0;
  new ResizeObserver(() => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { if (alive){ layout(); if (!raf) draw(performance.now()); } }); }).observe(hero);
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; kick(); }).observe(hero);
  document.addEventListener('visibilitychange', kick);

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault(); alive = false; cancelAnimationFrame(raf); raf = 0; canvas.classList.remove('on');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try { setup(); layout(); alive = true; canvas.classList.add('on'); kick(); } catch (e) {}
  });
}
boot();
