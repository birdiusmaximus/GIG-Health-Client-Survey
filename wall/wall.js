// The live 3D wall behind the survey: ten numerals carved into one tall wall, and the ball that travels between them.
// main.js starts it on wide screens. If it can't run, startWall() rejects or calls onFail, and main.js shows the videos.
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { Ball, RADIUS } from './ball.js?v=2';

const ASSETS = 1;              // bump when anything in ./assets changes
const U = 100;                 // plate pixels per Blender unit
const EYE = 600;               // far enough away that depth never distorts the numerals; parallax comes from `lean`
const id = (n) => String(n).padStart(2, '0');

const asset = (file) => new URL(`./assets/${file}?v=${ASSETS}`, import.meta.url).href;

export async function startWall({ onFail }) {
const sections = [...document.querySelectorAll('.scene')];
let ready = false, stopped = false;
function stop(reason) {
  if (stopped) return; stopped = true; const live = ready; ready = false;
  console.warn('[wall] using the videos instead:', reason);
  canvas.remove(); document.body.classList.remove('can-grab', 'grabbing'); renderer?.dispose();
  if (live) onFail();
}

// ─── Renderer ───
const canvas = document.createElement('canvas'); canvas.id = 'wall'; canvas.setAttribute('aria-hidden', 'true');
let renderer = null;
// Refuses computers that would have to fake a graphics card: the videos run far better there
renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
let shaderError = false; renderer.debug.onShaderError = () => { shaderError = true; };
canvas.addEventListener('webglcontextlost', () => stop('graphics context lost'));
document.querySelector('.scene-overlay').before(canvas);
try {
renderer.autoClear = false;
renderer.setClearColor(0x03112b);

// The original videos carry no colour tag, so browsers show them slightly differently from the
// master files our textures were matched to. This reproduces what people actually see today.
const AS_SHOWN = `
  vec3 asShown(vec3 c){
    c = clamp(mat3(1.0864, .0965, -.0141, -.0723, .8451, -.0277, -.0141, .0584, 1.0418) * c, 0., 1.);
    c = pow(c, vec3(1.961));
    return mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, step(c, vec3(.0031308)));
  }`;
const camera = new THREE.PerspectiveCamera(); camera.matrixAutoUpdate = true;

const tex = new THREE.TextureLoader(), gltf = new GLTFLoader();
const loadTexture = async (url) => {
  const t = await tex.loadAsync(url); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
};
const [numerals, plaster, light] = await Promise.all([fetch(asset('numerals.json')).then((r) => { if (!r.ok) throw new Error('numerals ' + r.status); return r.json(); }), loadTexture(asset('plaster.webp')), loadTexture(asset('light.png'))]);
plaster.wrapT = THREE.RepeatWrapping; plaster.needsUpdate = true;
light.generateMipmaps = false; light.minFilter = THREE.LinearFilter; light.needsUpdate = true;
const TILE = plaster.image.height / plaster.image.width * 19.2;      // height of one plaster repeat

const shared = { ball: { value: new THREE.Vector3() }, plaster: { value: plaster }, light: { value: light }, scrolled: { value: 0 }, span: { value: new THREE.Vector2() } };
const KEY = new THREE.Vector3(-Math.tan(47 * Math.PI / 180) * Math.cos(20 * Math.PI / 180), Math.tan(47 * Math.PI / 180) * Math.sin(20 * Math.PI / 180), 1).normalize();
const [rx0, rx1, ry0, ry1] = numerals.region;

const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
const wallMaterial = (n) => new THREE.ShaderMaterial({
  uniforms: { ...shared, groove: { value: blank }, ends: { value: new THREE.Vector2(n > 1, n < 10) }, key: { value: KEY },
    region: { value: new THREE.Vector4(rx0 / U, -ry1 / U, (rx1 - rx0) / U, (ry1 - ry0) / U) } },
  vertexShader: `varying vec3 p, w; void main(){ p = position; vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }`,
  fragmentShader: AS_SHOWN + `
    varying vec3 p, w; uniform vec3 ball, key; uniform vec4 region; uniform vec2 span, ends; uniform float scrolled; uniform sampler2D plaster, groove, light;
    vec3 lightAt(float y){ return texture2D(light, clamp(vec2(p.x / 19.2, 1. - y / 10.8), .001, .999)).rgb * 255. / 3.5; }
    const float R = ${(RADIUS / U).toFixed(3)};
    void main(){
      // p: place on this question's stretch of wall. w: place on the whole wall. The plaster runs on
      // without a break; the light belongs to the screen, so no page looks brighter or darker than the next.
      float y = -p.y, top = y - span.x, foot = top - span.y;
      if ((ends.x > .5 && top < -.02) || (ends.y > .5 && foot > .02)) discard;
      vec3 here = lightAt(-w.y - scrolled);
      vec3 c = (texture2D(plaster, vec2(clamp(p.x / 19.2, .001, .999), w.y / float(${TILE.toFixed(4)}))).rgb * 255. / 110. * (here + 1.) - 1.) / 255.;
      vec2 g = (p.xy - region.xy) / region.zw;
      if (all(greaterThan(g, vec2(0.))) && all(lessThan(g, vec2(1.)))) { vec4 s = texture2D(groove, g); c = mix(c, s.rgb * (here + 1.) / (lightAt(y) + 1.), s.a); }
      c = pow(max(c, 0.), vec3(2.2));
      // Live light from the ball: cast shadow, contact shadow, and a little red bounce
      vec3 v = ball - w; float d2 = dot(v, v), along = dot(v, key), off = sqrt(max(d2 - along * along, 0.));
      float soft = .05 + max(along, 0.) * .32 / (1. + max(along, 0.) * .4);
      float shade = (1. - smoothstep(R - soft, R + soft, off)) * smoothstep(-.1, .12, along) * min(1., pow(R / (R + soft * .55), 1.5));
      float touch = clamp(R * R / max(d2, 1e-4), 0., 1.);
      vec3 lit = c * (1. - .93 * shade) * (1. - .88 * pow(touch, 1.5));
      lit += vec3(.10, .006, .005) * pow(touch, 2.6) * smoothstep(.3, -.5, dot(normalize(w - ball), -key)) * .16;
      gl_FragColor = vec4(asShown(pow(lit, vec3(1. / 2.2))), 1.);
    }`,
});

// ─── Ball ───
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS / U, 96, 64), new THREE.ShaderMaterial({
  uniforms: { key: { value: KEY }, spin: { value: new THREE.Matrix3() }, sunk: { value: 1 } },
  vertexShader: `varying vec3 n, e; void main(){ n = normalize(normal); vec4 v = modelMatrix * vec4(position, 1.); e = normalize(cameraPosition - v.xyz); gl_Position = projectionMatrix * viewMatrix * v; }`,
  fragmentShader: AS_SHOWN + `
    varying vec3 n, e; uniform vec3 key; uniform mat3 spin; uniform float sunk;
    float hash(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
    void main(){
      vec3 N = normalize(n), E = normalize(e), q = spin * N;           // q turns with the ball, so the marbling shows it rolling
      float marble = noise(q * 3.1) * .6 + noise(q * 7.) * .4;
      float day = dot(N, normalize(key + vec3(0., 0., .35)));
      float wrap = smoothstep(-.3, .98, day);
      vec3 c = mix(vec3(.10, .002, .003), vec3(1.06, .014, .015), wrap) * (.80 + .36 * marble);
      c *= mix(1., mix(.32, 1., smoothstep(-.75, .35, dot(N, normalize(vec3(-.5, .45, .8))))), sunk);
      c *= 1. - .85 * smoothstep(.35, .95, N.x * .45 - N.y * .8) * mix(.4, 1., sunk);      // shaded underside
      vec3 r = reflect(-E, N);
      vec3 S = normalize(vec3(-.80, .47, .62)), X = normalize(cross(vec3(0,1,0), S)), Y = cross(S, X);   // window-shaped softbox
      vec2 b = vec2(dot(r, X), dot(r, Y)) / max(dot(r, S), .001);
      float box = (1. - smoothstep(.30, .50, length(max(abs(b) - .10, 0.)) + .10)) * step(0., dot(r, S));
      c = mix(c, vec3(.76, .62, .64), box * .92);
      float fill = smoothstep(.45, .9, dot(r, normalize(vec3(.75, -.42, .3))));
      c += vec3(.12, .035, .03) * fill * .3;
      float rim = pow(1. - max(dot(N, E), 0.), 4.);
      c += vec3(.05, .09, .2) * rim * smoothstep(-.2, .8, N.y - N.x * .3);
      gl_FragColor = vec4(asShown(pow(clamp(c, 0., 1.), vec3(1. / 2.2))), 1.);
    }`,
}));
ballMesh.renderOrder = 10;
const spin = new THREE.Quaternion(), turn = new THREE.Quaternion(), axis = new THREE.Vector3(), m4 = new THREE.Matrix4();

const ball = new Ball(numerals);
ball.autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;

// ─── The wall: one tall surface with a question carved every screen-height ───
const world = new THREE.Scene(); world.add(ballMesh);
const flat = new THREE.PlaneGeometry(60, 60); flat.translate(9.6, -5.4, 0);
const walls = Array.from({ length: 10 }, (_, i) => {
  const m = new THREE.Mesh(flat, wallMaterial(i + 1)); m.frustumCulled = false; world.add(m); return m;
});
const carving = new Map();
const load = (n) => Promise.all([gltf.loadAsync(asset(`wall_${id(n)}.glb`)), loadTexture(asset(`groove_${id(n)}.webp`))]);
const carve = (n) => {
  if (!walls[n - 1]) return null;
  if (!carving.has(n)) carving.set(n, load(n).catch(() => new Promise((go) => setTimeout(go, 800)).then(() => load(n))).then(([g, t]) => {
    if (stopped) return;
    g.scene.traverse((o) => { if (o.isMesh) walls[n - 1].geometry = o.geometry; });
    walls[n - 1].material.uniforms.groove.value = t; renderer.initTexture(t);
  }).catch(() => { carving.delete(n); if (n === current) stop(`numeral ${n} didn't load`); }));      // others are retried on the next visit
  return carving.get(n);
};

// ─── Where we are on the wall ───
let current = 1, bound = null, boundTill = 0;   // bound: the question a click is taking us to
let cam = 0, heading = 0;   // cam: scroll position, counted in questions
const pageAt = () => {
  const y = scrollY; let i = 0; while (i < 8 && sections[i + 1].offsetTop <= y) i++;
  const next = sections[i + 1].offsetTop;                    // a question taller than the window keeps its number until its end
  return i + Math.min(1, Math.max(0, 1 - (next - y) / innerHeight));
};
const below = (n) => (n - 1 - cam) * view.span;       // how far question n's place is from the screen, in plate pixels
function show(n) {
  if (n === current) return;
  const from = [ball.p[0], ball.p[1] + below(current)];
  drop(); const down = n > current; current = n; carve(n); carve(n + (down ? 1 : -1));
  ball.hopTo(id(n), from, down, below(n));
}
function travel(dt) {
  const page = pageAt(), was = cam; cam += (page - cam) * (1 - Math.exp(-dt * 14)); if (Math.abs(page - cam) < 1e-4) cam = page;
  heading = page - was;
  if (bound && performance.now() < boundTill) { if (Math.abs(page - (bound - 1)) < .02) bound = null; return; }
  bound = null;
  if (Math.abs(heading) < 1e-4) { if (Math.abs(page - (current - 1)) > .55) show(Math.round(page) + 1); return; }
  const away = page - (current - 1);       // leave once the scroll has clearly set off
  if (Math.abs(away) > .22 && away * heading > 0) show(Math.round(Math.min(9, Math.max(0, page + Math.sign(away) * .2))) + 1);
}
for (const type of ['wheel', 'touchmove', 'keydown']) addEventListener(type, () => { bound = null; }, { passive: true });

// ─── Framing: identical to how the site crops its video ───
const probe = document.querySelector('.scene-video');
const view = { x0: 0, y0: 0, s: 1 }; const lean = { x: 0, y: 0, tx: 0, ty: 0 };
let sharpness = 1;            // lowered on slower graphics cards
function frame() {
  if (stopped || innerWidth <= 880) return;
  const w = innerWidth, h = innerHeight, r = probe.getBoundingClientRect(), cs = getComputedStyle(probe).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * sharpness); renderer.setSize(w, h, false);
  view.s = Math.max(r.width / 1920, r.height / 1080);
  view.span = ball.span = h / view.s;
  view.x0 = -(r.left + (r.width - 1920 * view.s) * cs[0]) / view.s; view.y0 = -(r.top + (r.height - 1080 * view.s) * cs[1]) / view.s;
  shared.span.value.set(view.y0 / U, view.span / U); walls.forEach((m, i) => { m.position.y = -i * view.span / U; });
}
function aim() {
  // Shift the lens as the eye moves: the wall's surface stays put and only the depth of the grooves shifts
  const L = view.x0 / U, R = (view.x0 + innerWidth / view.s) / U, T = -(view.y0 + cam * view.span) / U, B = T - view.span / U;
  camera.position.set((L + R) / 2 + lean.x * EYE, (T + B) / 2 + lean.y * EYE, EYE);
  const n = EYE - 8, k = n / EYE, c = camera.position;
  camera.projectionMatrix.makePerspective((L - c.x) * k, (R - c.x) * k, (T - c.y) * k, (B - c.y) * k, n, EYE + 8);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); camera.updateMatrixWorld();
}
addEventListener('resize', frame);

// ─── Pointer ───
const toPlate = (e) => [view.x0 + e.clientX / view.s, view.y0 + e.clientY / view.s - below(current)];
const reach = (e) => { const [x, y] = toPlate(e); return Math.hypot(x - ball.p[0], y - ball.p[1]); };
const overBall = (e) => ready && innerWidth > 880 && (e.target === document.body || e.target === document.documentElement || e.target.closest?.('.scene')) && !e.target.closest?.('a,button,input,label,textarea') && reach(e) < RADIUS * (e.pointerType === 'touch' ? 2 : 1.35);
let hold = null;
addEventListener('pointermove', (e) => {
  lean.tx = (e.clientX / innerWidth - .5) * .3; lean.ty = -(e.clientY / innerHeight - .5) * .2;
  if (hold) { const [x, y] = toPlate(e); ball.target = [x + hold[0], y + hold[1]]; }
  else document.body.classList.toggle('can-grab', overBall(e));
});
addEventListener('pointerdown', (e) => {
  if (e.button || !overBall(e) || ball.mode === 'hop') return;
  const [x, y] = toPlate(e); hold = [ball.p[0] - x, ball.p[1] - y];
  ball.grab([...ball.p]); document.body.classList.add('grabbing');
});
const drop = () => { if (!hold) return; hold = null; ball.release(); document.body.classList.remove('grabbing', 'can-grab'); };
addEventListener('pointerup', drop); addEventListener('pointercancel', drop); addEventListener('blur', drop);
addEventListener('mousedown', (e) => { if (hold) e.preventDefault(); });
addEventListener('touchstart', (e) => { const t = e.touches[0]; if (hold || overBall({ clientX: t.clientX, clientY: t.clientY, target: e.target, pointerType: 'touch' })) e.preventDefault(); }, { passive: false });

// ─── Loop ───
let last = performance.now(), slow = 0, counted = 0;
function tick(now) {
  if (stopped) return;
  requestAnimationFrame(tick); const ms = now - last; last = now; step(Math.min(.05, ms / 1000)); pace(ms);
}
// Keep it smooth: below about 25 frames a second, draw fewer pixels; if that isn't enough, hand over to the videos
function pace(ms) {
  if (ms > 250 || innerWidth <= 880) { slow = counted = 0; return; }         // the tab was in the background
  slow += ms; if (++counted < 50) return;
  const average = slow / counted; slow = counted = 0;
  if (average < 40) return;
  if (sharpness > .5) { sharpness -= .25; frame(); } else stop('too slow on this computer');
}
function step(dt) {
  if (!ready || innerWidth <= 880) return;              // phones keep the plain gradient
  const k = 1 - Math.exp(-dt * 4); lean.x += (lean.tx - lean.x) * k; lean.y += (lean.ty - lean.y) * k;
  travel(dt);
  const [dx, dy] = ball.update(dt, below(current));
  const c = ball.nearest(ball.p), off = Math.min(ball.slack, Math.hypot(ball.p[0] - c[0], ball.p[1] - c[1]));
  const rest = ball.mode === 'hop' ? -ball.slack : -Math.sqrt(ball.slack ** 2 - off ** 2);
  ballMesh.position.set(ball.p[0] / U, -(ball.p[1] + (current - 1) * view.span) / U, (rest + ball.lift) / U);
  ballMesh.scale.setScalar(1 + ball.lift / 1100);           // comes towards you as it hops
  shared.ball.value.copy(ballMesh.position);
  const len = Math.hypot(dx, dy);
  if (len > 1e-4) { axis.set(dy / len, dx / len, 0); turn.setFromAxisAngle(axis, len / RADIUS); spin.premultiply(turn).normalize(); }
  ballMesh.material.uniforms.spin.value.setFromMatrix4(m4.makeRotationFromQuaternion(turn.copy(spin).invert()));
  ballMesh.material.uniforms.sunk.value = 1 - Math.min(1, ball.lift / 40);
  shared.scrolled.value = cam * view.span / U;
  aim(); draw();
}
function draw() {
  renderer.clear();
  walls.forEach((m, i) => { m.visible = Math.abs(i - cam) < 1.02; }); ballMesh.visible = false; renderer.render(world, camera);
  walls.forEach((m) => { m.visible = false; }); ballMesh.visible = true; renderer.clearDepth(); renderer.render(world, camera);
}
frame(); cam = Math.round(pageAt()); current = cam + 1;
await carve(current); if (stopped) throw new Error('stopped');
ball.place(id(current)); ready = true; step(0); if (shaderError) throw new Error('shader');
canvas.classList.add('ready'); requestAnimationFrame((now) => { last = now; tick(now); });
(async () => { for (const n of sections.map((_, i) => i + 1).sort((a, b) => Math.abs(a - current) - Math.abs(b - current))) { if (stopped) return; await carve(n); } })();   // the rest, nearest first
return canvas.wall = {
  // Tell the wall about a jump of several questions, so the ball goes straight there and not to each one on the way
  headFor(n) { if (ready && innerWidth > 880 && Math.abs(n - current) > 1) { bound = n; boundTill = performance.now() + 2000; show(n); } },
  ball, stop, get current() { return current; }, get cam() { return cam; }, get sharpness() { return sharpness; },
};
} catch (err) { ready = false; stop(err.message); throw err; }
}
