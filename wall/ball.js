// The ball: a rigid sphere rolling in a round-bottomed groove.
// Everything here is in plate pixels (1920x1080, y down) and seconds.

export const RADIUS = 28;
const STEP = 1 / 240;
const GRAVITY = 2900;
const MAX_SPEED = 2300;         // too heavy to be flung
const RISE = .44, HANG = .02;  // the leap between questions, in seconds

export class Ball {
  constructor(numerals) {
    this.data = numerals.scenes;
    this.slack = numerals.halfWidth - RADIUS;   // how far the centre can drift up the groove wall
    this.p = [0, 0]; this.v = [0, 0]; this.lift = 0;
    this.mode = 'loop'; this.t = 0; this.rate = 1; this.offset = [0, 0];
    this.acc = 0; this.still = 0; this.target = null; this.autoplay = true;
    this.span = 1000; this.gap = 0; this.drift = 0;
  }

  place(id) {
    this.scene = this.data[id]; this.t = 0; this.rate = 0; this.offset = [0, 0];
    this.p = this.loopAt(0); this.v = [0, 0]; this.lift = 0; this.mode = 'loop';
  }

  // Leave for another question. `from` is where the ball is on screen, `gap` how far away that question still is.
  hopTo(id, from, down, gap) {
    this.scene = this.data[id];
    if (!this.autoplay) { this.place(id); return; }                        // reduced motion: simply be there
    const mid = this.mode === 'hop', at = this.entry(down);
    this.hop = { from, at, to: this.loopAt(at), phase: 'rise', t: 0, x: from[0], lift: this.lift, vy: mid ? 0 : -this.drift, age: 0, long: Math.abs(gap) > this.span * 1.3 };
    this.p = [from[0], from[1] - gap]; this.gap = gap; this.target = null; this.mode = 'hop';
  }

  grab(at) { this.mode = 'drag'; this.target = at; this.lift = 0; }
  release() { if (this.mode === 'drag') { this.mode = 'free'; this.still = 0; this.target = null; } }

  loopAt(t) {
    const L = this.scene.loop, n = L.length, f = ((t * 24) % n + n) % n, i = Math.floor(f), a = L[i], b = L[(i + 1) % n], u = f - i;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  }

  // Where to come in: the top of the number when heading down the page, the bottom when heading up.
  // Of the moments the loop spends there, take the one about to set off for the other end.
  entry(down) {
    const L = this.scene.loop, n = L.length, ys = L.map((q) => q[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    const near = (i, y) => Math.abs(ys[i % n] - y) < 3, [here, there] = down ? [lo, hi] : [hi, lo];
    let best = 0, wait = Infinity;
    for (let i = 0; i < n; i++) if (near(i, here)) { let k = 1; while (!near(i + k, there)) k++; if (k < wait) { wait = k; best = i; } }
    return best / 24;
  }

  // Nearest point on the groove's centreline
  nearest(p) {
    let best = Infinity, c = p;
    for (const s of this.scene.strokes) for (let i = 1; i < s.length; i++) {
      const [ax, ay] = s[i - 1], dx = s[i][0] - ax, dy = s[i][1] - ay;
      const u = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
      const x = ax + dx * u, y = ay + dy * u, d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < best) { best = d; c = [x, y]; }
    }
    return c;
  }

  integrate(dt) {
    const { p, v } = this;
    let ax = 0, ay = 0, damp = 1.5;
    if (this.mode === 'free') ay = GRAVITY * 5 / 7;              // 5/7: a solid ball spends the rest on spinning up
    else {
      const k = this.mode === 'drag' ? 200 : 22, dx = this.target[0] - p[0], dy = this.target[1] - p[1];
      const m = Math.min(1, 160 / (Math.hypot(dx, dy) || 1));
      ax = k * dx * m; ay = k * dy * m; damp = 2 * Math.sqrt(k);      // follows with some effort, never overshoots
    }
    const c0 = this.nearest(p), side = 900;                      // the round floor pulls the ball back to centre
    ax += (c0[0] - p[0]) * side; ay += (c0[1] - p[1]) * side;
    const e = Math.exp(-damp * dt);
    v[0] = (v[0] + ax * dt) * e; v[1] = (v[1] + ay * dt) * e;
    const ox = p[0] - c0[0], oy = p[1] - c0[1], o = Math.hypot(ox, oy);
    if (o > .3) {                                                // its weight beds it into the groove: no rattling side to side
      const cut = (v[0] * ox + v[1] * oy) / o * (1 - Math.exp(-45 * dt)); v[0] -= ox / o * cut; v[1] -= oy / o * cut;
    }
    const sp = Math.hypot(v[0], v[1]); if (sp > MAX_SPEED) { v[0] *= MAX_SPEED / sp; v[1] *= MAX_SPEED / sp; }
    p[0] += v[0] * dt; p[1] += v[1] * dt;
    const c = this.nearest(p), nx = p[0] - c[0], ny = p[1] - c[1], d = Math.hypot(nx, ny);
    if (d > this.slack) {                                        // hit the wall or the end of the groove
      const ux = nx / d, uy = ny / d, out = v[0] * ux + v[1] * uy;
      p[0] = c[0] + ux * this.slack; p[1] = c[1] + uy * this.slack;
      if (out > 0) { const b = out > 400 ? 1.05 : 1; v[0] -= ux * out * b; v[1] -= uy * out * b; }
    }
  }

  update(dt, gap = 0) {
    const before = [...this.p], slid = gap - this.gap;                     // how far the wall moved on screen
    this.drift = dt > 0 ? -slid / dt : 0; this.gap = gap;
    if (this.mode === 'hop') {
      // Leap, hang, drop. Worked out on screen, so the ball never leaves the picture however far it has to travel.
      const h = this.hop, TOP = 180; h.t += dt; h.age += dt;
      h.x += (h.to[0] - h.x) * (1 - Math.exp(-dt * 2.6));                    // drifts across while it's airborne
      const carry = h.vy * .13 * (1 - Math.exp(-h.age / .13));               // keeps the momentum it left with
      const held = h.long ? this.span * .5 : Math.min(this.span - 60, h.from[1] + carry);
      h.apex ??= 0; if (h.phase === 'rise') h.apex = Math.max(150, Math.min(held, h.to[1]) - 190);
      const sway = 2.5 * Math.sin(Math.max(0, h.age - RISE) * 5);               // barely floating
      let y, x = h.x;
      if (h.phase === 'rise') {
        const u = Math.min(1, h.t / RISE), e = 1 - (1 - u ** 1.3) ** 2, y0 = h.from[1] + carry;
        y = y0 + (h.apex - y0) * e; this.lift = h.lift + (TOP - h.lift) * e;
        if (u === 1) { h.phase = 'hang'; h.t = 0; }
      } else if (h.phase === 'hang') {
        y = h.apex + sway; this.lift = TOP;
        if (h.t > HANG && (Math.abs(gap) < this.span * .4 || Math.abs(slid) < .2)) {      // wait for its numeral to arrive
          h.phase = 'drop'; h.t = 0; h.y = y; h.x0 = x; h.fall = Math.min(.48, Math.max(.32, Math.sqrt(Math.abs(h.to[1] - y) / 2900)));
        }
      } else if (h.phase === 'drop') {
        const u = Math.min(1, h.t / h.fall), side = u * u * (3 - 2 * u);
        x = h.x0 + (h.to[0] - h.x0) * side; y = h.y + (h.to[1] + gap - h.y) * u * u; this.lift = TOP * (1 - u * u);
        if (u === 1) { h.phase = 'thud'; h.t = 0; }
      } else {
        x = h.to[0]; y = h.to[1] + gap; this.lift = 0;                      // lands dead, then slowly gets rolling
        if (h.t > .1) { this.mode = 'loop'; this.t = h.at; this.rate = 0; this.offset = [0, 0]; this.v = [0, 0]; }
      }
      this.p = [x, y - gap];
      return [(this.p[0] - before[0]) * .35, (this.p[1] - before[1] + slid) * .35];   // barely turns in the air
    } else if (this.mode === 'loop') {
      this.rate = this.autoplay ? Math.min(1, this.rate + dt / 1.1) : 0;      // takes a moment to get moving
      this.t += dt * this.rate * this.rate * (3 - 2 * this.rate);
      const k = Math.exp(-dt * 5); this.offset[0] *= k; this.offset[1] *= k;
      const q = this.loopAt(this.t); this.p = [q[0] + this.offset[0], q[1] + this.offset[1]];
      if (dt > 0) this.v = [(this.p[0] - before[0]) / dt, (this.p[1] - before[1]) / dt];
    } else {
      this.acc = Math.min(this.acc + dt, .05);
      while (this.acc >= STEP) { this.integrate(STEP); this.acc -= STEP; }
      const speed = Math.hypot(this.v[0], this.v[1]);
      if (this.mode === 'free') {
        this.still = speed < 18 ? this.still + dt : 0;
        if (this.still > 2.2 && this.autoplay) this.findLoop();
      } else if (this.mode === 'return') {
        this.wait += dt;
        if (Math.hypot(this.p[0] - this.target[0], this.p[1] - this.target[1]) < 7 || this.wait > 3) this.joinLoop();
      }
    }
    return [this.p[0] - before[0], this.p[1] - before[1]];
  }

  findLoop() {                                                   // rejoin the loop wherever it passes closest
    let best = Infinity, at = 0;
    this.scene.loop.forEach(([x, y], i) => { const d = Math.hypot(x - this.p[0], y - this.p[1]); if (d < best - .5) { best = d; at = i; } });
    this.t = at / 24; this.target = this.loopAt(this.t); this.wait = 0; this.mode = 'return';
  }
  joinLoop() {
    const q = this.loopAt(this.t); this.offset = [this.p[0] - q[0], this.p[1] - q[1]]; this.rate = 0; this.target = null; this.mode = 'loop';
  }
}
