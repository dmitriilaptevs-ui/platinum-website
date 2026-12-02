/* Platinum — Dark Room. The cable: a living verlet rope on a 2D canvas over the «Контур» demo.

   import { mountRope } from './rope.js';   const rope = mountRope(document.querySelector('.rig'));   rope.destroy();

   - mountRope(rig) -> { destroy() } | null. Null (and the DOM untouched) when .port / .wire / canvas 2D are missing.
   - State is read from rig.dataset.cable ('in' | 'out') with a MutationObserver. This module never writes it:
     dropping the dragged plug back at the port calls the .cable button's click(), so darkroom.js stays the source of truth.
   - Its CSS is injected from here (one <style>, scoped to .rig.has-rope). The old CSS stick stays as the no-JS fallback.
   - rAF runs only while the cable zone is on screen and the tab is visible. prefers-reduced-motion: no loop,
     no sway, no pulses, no sparks — a state change just repaints the settled pose. */

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const LUMEN = [233, 238, 242], STEEL = [138, 148, 157], AMBER = [242, 169, 59], WHITE = [255, 255, 255];
const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')';
const mix = (a, b, t) => [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];

const MAXN = 80;                  // most rope points; the real count follows the cable's length (~9.5 px per segment)
const H = 1 / 240;                // physics step, s
const ITER = 3;                   // constraint sweeps per step (small steps beat many sweeps)
const G = 1700;                   // px/s²: cinematic, not metric
const KP = 300, C_POSE = 9, C_FREE = 2;   // pose spring, damping rates (1/s) when held / when free
const BEND = 0.955, KB = 0.6;      // a stiff cable: bend limit per joint, and how firmly it is enforced
const PLUG_L = 22, PLUG_W = 16, BOOT_L = 9, CABLE_W = 3.4;
const MAXP = 12, MAXS = 56;
const S_AMBER = rgba(AMBER, 1), S_WHITE = rgba(WHITE, 1), S_LUMEN = rgba(LUMEN, 1), S_CLIP = rgba(STEEL, 0.8);

/* inverse masses: the plug is the heavy end */
const MASS = new Float64Array(MAXN).fill(1);
MASS[0] = 0.3; MASS[1] = 0.55; MASS[2] = 0.8; MASS[3] = 0.95;

const CSS = `
.rig.has-rope{position:relative}
.rig.has-rope .wire-line,.rig.has-rope .wire-plug,.rig.has-rope .wire-dot{display:none}
.rig.has-rope .wire{cursor:pointer}
.rig.has-rope .rope-cv{position:absolute;left:0;top:0;z-index:3;display:block;pointer-events:none}
.rig.has-rope .rope-grab{position:absolute;left:-26px;top:-26px;width:52px;height:52px;border-radius:50%;z-index:4;display:none;touch-action:none;cursor:grab;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.rig.has-rope .rope-grab.is-on{display:block}
.rig.has-rope .rope-grab.is-drag{cursor:grabbing}
`;

const MOUNTED = new WeakMap();

function glowSprite(rgb, px) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d'), r = px / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, rgba(rgb, 1)); gr.addColorStop(0.16, rgba(rgb, 0.6));
  gr.addColorStop(0.45, rgba(rgb, 0.16)); gr.addColorStop(1, rgba(rgb, 0));
  g.fillStyle = gr; g.fillRect(0, 0, px, px);
  return c;
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

export function mountRope(rig) {
  /* ── everything we need first; the DOM is not touched until all of it is in hand ── */
  if (!rig || rig.nodeType !== 1) return null;
  if (MOUNTED.has(rig)) return MOUNTED.get(rig);
  const portEl = rig.querySelector('.port'), wireEl = rig.querySelector('.wire');
  if (!portEl || !wireEl) return null;
  const rackEl = rig.querySelector('.rack'), fenceEl = rig.querySelector('.rig-fence'), outsideEl = rig.querySelector('.outside');
  const btn = (rig.parentElement && rig.parentElement.querySelector('.cable')) || document.querySelector('.cable');
  const canvas = document.createElement('canvas');
  let ctx = null;
  try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
  if (!ctx) return null;

  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = mqReduce.matches, inView = true, tabOn = !document.hidden, destroyed = false;
  let wantOut = rig.dataset.cable === 'out';
  let phase = wantOut ? 'out' : 'in';        // in | out | dock (flying back) | drag (held by the pointer)
  let L = null, dpr = 1, raf = 0, last = 0, acc = 0, T = 0;
  let P = wantOut ? 0 : 1;                   // how firmly the authored pose holds the rope (1 = plugged)
  let glow = wantOut ? 0 : 1, amber = wantOut ? 1 : 0;

  /* rope state */
  let N = 26;                                  // rope points in use
  const mk = () => new Float64Array(MAXN);
  const X = mk(), Y = mk(), OX = mk(), OY = mk(), BX = mk(), BY = mk(), NX = mk(), NY = mk(), TX = mk(), TY = mk(), W = mk(), CUM = mk();
  const PIN = new Uint8Array(MAXN);
  let SEG = 10, windX = 0, bx0 = 0, bx1 = 1, by0 = 0, by1 = 1;
  const drv = { x: 0, y: 0, vx: 0, vy: 0 }, tgt = { x: 0, y: 0 };

  /* effects */
  const pS = new Float32Array(MAXP), pD = new Int8Array(MAXP), pA = new Float32Array(MAXP);
  let np = 0, nextOut = 0.3, nextIn = 0.7, ledKick = 0, hubKick = 0;
  const MAXB = 8, bK = new Uint8Array(MAXB), bD = new Int8Array(MAXB), bS = new Float32Array(MAXB);   // packets on the bus to the services
  let nb = 0;
  const pgX = new Float32Array(6), pgY = new Float32Array(6), pgT = new Float32Array(6);          // a ring where a packet lands
  let ng = 0;
  const sp = new Float32Array(MAXS * 6), spK = new Uint8Array(MAXS);   // x y vx vy life max / kind
  let ns = 0;
  const fl = { t: 9, dur: 0.3, kind: 0, x: 0, y: 0 };                   // one flash at the port
  let dirty = null;                                                     // last painted bbox
  const spr = { white: null, amber: null };
  let gradBody = null;
  let dragging = false, pid = -1, grabX = 0, grabY = 0;

  /* ───────── layout: measured on events, never in the frame loop ───────── */
  function measure() {
    const R = rig.getBoundingClientRect();
    if (R.width < 30 || R.height < 30) return null;
    const rel = el => { const b = el.getBoundingClientRect(); return { l: b.left - R.left, t: b.top - R.top, r: b.right - R.left, b: b.bottom - R.top }; };
    const port = rel(portEl), wire = rel(wireEl);
    if (port.r - port.l < 4 || port.b - port.t < 4) return null;
    const outside = outsideEl ? rel(outsideEl) : null;
    const fence = rel(fenceEl || rackEl || portEl);
    const vw = document.documentElement.clientWidth;
    const stacked = outside ? outside.t > port.b : (wire.b - wire.t) > (wire.r - wire.l);
    const cy = (port.t + port.b) / 2;
    const p0 = { x: port.l + 3 + PLUG_L, y: cy };            // plug rear: where the cable leaves the boot
    const pts = [];                                          // the authored pose, as a flat polyline
    let F, clipY = 0, clipK = 0;
    const arc = (cx, cy2, r, a0, a1, n) => { for (let k = 1; k <= n; k++) { const a = lerp(a0, a1, k / n); pts.push(cx + r * Math.cos(a), cy2 + r * Math.sin(a)); } };
    const line = (x0, y0, x1, y1, n, bump) => { for (let k = 1; k <= n; k++) { const u = k / n; pts.push(lerp(x0, x1, u), lerp(y0, y1, u) + (bump ? bump * 0.5 * (1 - Math.cos(TAU * u)) : 0)); } };
    pts.push(p0.x, p0.y);
    if (!stacked) {
      F = { x: Math.max(p0.x + 60, outside ? outside.l : wire.r), y: cy };
      const d = F.x - p0.x;
      line(p0.x, cy, F.x, cy, 160, clamp(0.11 * d, 12, 34));
    } else {
      // stacked: out of the port, across the perimeter, down the gutter to a clip at the fence's foot,
      // then slack along the fence to a hub where the outside block begins
      const gut = Math.max(0, vw - R.left - fence.r);
      const xr = fence.r + Math.min(12, gut / 2);
      const ax = Math.max(p0.x + 10, xr - 15), r1 = clamp(xr - ax, 7, 15);
      F = { x: (wire.l + wire.r) / 2, y: (outside ? outside.t : wire.b) + 12 };
      clipY = fence.b + 8;
      const r2 = 14, yH = Math.min(fence.b + 32, F.y - r2 - 14);
      line(p0.x, cy, ax, cy, 4);
      arc(ax, cy + r1, r1, -Math.PI / 2, 0, 8);
      const k0 = pts.length / 2, yA = cy + r1, yB = Math.max(yA + 10, yH - r2);
      line(xr, yA, xr, yB, 40);
      clipK = k0 + clamp(Math.round((clipY - yA) / (yB - yA) * 40) - 1, 0, 39);
      arc(xr - r2, yH - r2, r2, 0, Math.PI / 2, 8);
      line(xr - r2, yH, F.x + r2, yH, 80, clamp(0.03 * (xr - F.x), 4, 14));
      arc(F.x + r2, yH + r2, r2, -Math.PI / 2, -Math.PI, 8);
      line(F.x, yH + r2, F.x, F.y, 12);
    }
    const dots = [];
    if (!stacked && outsideEl) for (const d of outsideEl.querySelectorAll('.dot')) { const b = rel(d); dots.push({ x: (b.l + b.r) / 2, y: (b.t + b.b) / 2, l: b.l }); }
    return { R, port, outside, fence, vw, stacked, cy, p0, F, pts, clipK, dots };
  }

  /* resample the authored polyline into equally spaced points: the rope's pose and its rest length.
     Everything is computed into the measurement; rebuild() commits it only if the layout really changed. */
  function buildPose(m, prevN) {
    const pts = m.pts, M = pts.length / 2, cum = new Float64Array(M);
    for (let k = 1; k < M; k++) cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
    const len = cum[M - 1];
    let n = clamp(Math.round(len / 9.5) + 1, 20, MAXN);
    if (prevN && Math.abs(len / (prevN - 1) - 9.5) < 2.5) n = prevN;      // a small re-wrap must not change the point count
    const arcSeg = len / (n - 1);
    const bx = new Float64Array(n), by = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n);
    let k = 1;
    for (let i = 0; i < n; i++) {
      const s = Math.min(i * arcSeg, len);
      while (k < M - 1 && cum[k] < s) k++;
      const u = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1);
      bx[i] = lerp(pts[2 * k - 2], pts[2 * k], u); by[i] = lerp(pts[2 * k - 1], pts[2 * k + 1], u);
    }
    let chord = 0;
    for (let i = 1; i < n; i++) chord += Math.hypot(bx[i] - bx[i - 1], by[i] - by[i - 1]);
    const seg = chord / (n - 1);
    for (let i = 0; i < n; i++) {                              // normals, for the idle sway
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const tx = bx[b] - bx[a], ty = by[b] - by[a], tl = Math.hypot(tx, ty) || 1;
      nx[i] = -ty / tl; ny[i] = tx / tl;
    }
    // pinFrom: the first point that never moves by physics. Desktop: the hub's boot. Stacked: the clip (a hinge).
    let pinFrom = n - 2;
    if (m.stacked) {
      pinFrom = clamp(Math.round(cum[m.clipK] / arcSeg), 6, n - 3);
      m.clip = { x: bx[pinFrom], y: by[pinFrom] };
    }
    const A = { x: bx[pinFrom], y: by[pinFrom] }, freeLen = pinFrom * seg;
    Object.assign(m, { n, bx, by, nx, ny, seg, len, pinFrom, A, freeLen });
    // the box we may paint in: the whole pose, plus the reach of the free end around its anchor
    let x0 = A.x - freeLen - 26, x1 = A.x + freeLen + 26, y0 = A.y - 140, y1 = A.y + freeLen + 46;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, bx[i] - 30); x1 = Math.max(x1, bx[i] + 30); y0 = Math.min(y0, by[i] - 40); y1 = Math.max(y1, by[i] + 40); }
    y0 = Math.min(y0, m.p0.y - 140); y1 = Math.max(y1, m.F.y + 40);
    x0 = Math.max(x0, 2 - m.R.left); x1 = Math.min(x1, m.vw - m.R.left - 2);
    y1 = Math.min(y1, y0 + 900);
    m.box = { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) };
    const r = v => Math.round(v * 4);
    m.key = [m.stacked ? 1 : 0, n, r(m.p0.x), r(m.p0.y), r(m.F.x), r(m.F.y), r(len), m.box.x, m.box.y, m.box.w, m.box.h, m.dots.map(d => r(d.x) + ':' + r(d.y)).join(';'), window.devicePixelRatio || 1].join();
  }

  function rebuild() {
    if (destroyed) return;
    const m = measure();
    if (!m) { L = null; return; }
    buildPose(m, L ? L.n : 0);
    if (L && L.key === m.key) return;                           // nothing moved: leave the animation alone
    // while animating, a small shift (a text re-wrap, a font arriving) keeps the rope's state and lets it follow the new anchors;
    // a big one, or no running loop to carry the rope there, starts over from the settled pose
    const keep = live() && L.stacked === m.stacked && L.n === m.n && Math.hypot(m.p0.x - L.p0.x, m.p0.y - L.p0.y) < 40 && Math.hypot(m.F.x - L.F.x, m.F.y - L.F.y) < 40;
    L = m; N = m.n;
    BX.set(m.bx); BY.set(m.by); NX.set(m.nx); NY.set(m.ny); SEG = m.seg;
    dpr = Math.min(3, window.devicePixelRatio || 1, Math.sqrt(8e6 / (m.box.w * m.box.h)));
    canvas.width = Math.max(1, Math.round(m.box.w * dpr)); canvas.height = Math.max(1, Math.round(m.box.h * dpr));
    canvas.style.left = m.box.x + 'px'; canvas.style.top = m.box.y + 'px';
    canvas.style.width = m.box.w + 'px'; canvas.style.height = m.box.h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, -m.box.x * dpr, -m.box.y * dpr);
    bx0 = m.box.x + 6; bx1 = m.box.x + m.box.w - 6; by0 = m.box.y + 6; by1 = m.box.y + m.box.h - 6;
    gradBody = ctx.createLinearGradient(0, -PLUG_W / 2, 0, PLUG_W / 2);
    gradBody.addColorStop(0, '#f6f9fb'); gradBody.addColorStop(0.45, '#d9dfe4'); gradBody.addColorStop(1, '#8c969f');
    dirty = null;
    if (io) io.observe(canvas);
    if (keep) setPins(); else resetRope();
    paint();
  }

  /* ───────── rope ───────── */
  function setPins() {
    PIN.fill(0);
    for (let i = L.pinFrom; i < N; i++) PIN[i] = 1;
    if (phase === 'in') { PIN[0] = 1; PIN[1] = 1; } else if (phase === 'dock' || phase === 'drag') PIN[0] = 1;
    for (let i = 0; i < N; i++) W[i] = PIN[i] ? 0 : MASS[i];
  }

  function resetRope() {
    for (let i = 0; i < N; i++) { X[i] = OX[i] = BX[i]; Y[i] = OY[i] = BY[i]; TX[i] = BX[i]; TY[i] = BY[i]; }
    np = 0; ns = 0; nb = 0; ng = 0; fl.t = 9; ledKick = hubKick = 0; dragging = false;
    phase = wantOut ? 'out' : 'in';
    P = wantOut ? 0 : 1; glow = wantOut ? 0 : 1; amber = wantOut ? 1 : 0;
    setPins();
    if (wantOut) settle();
    placeHandle();
  }

  /* run the physics offline until the dangling rope is still (reduced motion, off-screen changes, mounting in «out») */
  function settle() {
    windX = 0;
    for (let n = 0; n < 1400; n++) step(H, 5);
    for (let i = 0; i < N; i++) { OX[i] = X[i]; OY[i] = Y[i]; }
  }

  function step(h, cFree) {
    const damp = Math.exp(-(lerp(cFree === undefined ? C_FREE : cFree, C_POSE, P)) * h);
    const gy = G * (1 - P), kp = KP * P, hh = h * h, wx = windX * (1 - P);
    const pf = L.pinFrom, kcomp = 1 - 0.85 * P;
    for (let i = 0; i < N; i++) {
      if (PIN[i]) continue;
      const vx = (X[i] - OX[i]) * damp, vy = (Y[i] - OY[i]) * damp;
      OX[i] = X[i]; OY[i] = Y[i];
      let ax = wx, ay = gy;
      if (kp > 0) { ax += kp * (TX[i] - X[i]); ay += kp * (TY[i] - Y[i]); }
      X[i] += vx + ax * hh; Y[i] += vy + ay * hh;
    }
    for (let i = 0; i < N; i++) {                                 // pins hold, the kinematic end follows its driver
      if (!PIN[i]) continue;
      if (i === 0 && (phase === 'dock' || phase === 'drag')) { OX[0] = X[0]; OY[0] = Y[0]; X[0] = drv.x; Y[0] = drv.y; }
      else if (i <= 1 || i <= pf) { X[i] = OX[i] = BX[i]; Y[i] = OY[i] = BY[i]; }
      else { X[i] = OX[i] = TX[i]; Y[i] = OY[i] = TY[i]; }     // the held-down part of the cable breathes a little
    }
    const bmin = 2 * SEG * BEND, bend = L.stacked ? pf - 1 : N - 2;
    for (let it = 0; it < ITER; it++) {
      const fwd = (it & 1) === 0;
      for (let k = 0; k < N - 1; k++) {
        const i = fwd ? k : N - 2 - k, j = i + 1;
        const wi = W[i], wj = W[j], ws = wi + wj;
        if (ws === 0) continue;
        const dx = X[j] - X[i], dy = Y[j] - Y[i], d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        const f = (d - SEG) / d / ws * (d < SEG ? kcomp : 1);
        X[i] += dx * f * wi; Y[i] += dy * f * wi; X[j] -= dx * f * wj; Y[j] -= dy * f * wj;
      }
      for (let i = 1; i <= bend; i++) {                           // one-sided: only stops it folding sharper than the limit
        const a = i - 1, b = i + 1, ws = W[a] + W[b];
        if (ws === 0) continue;
        const dx = X[b] - X[a], dy = Y[b] - Y[a], d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
        if (d >= bmin) continue;
        const f = (d - bmin) / d / ws * KB;
        X[a] += dx * f * W[a]; Y[a] += dy * f * W[a]; X[b] -= dx * f * W[b]; Y[b] -= dy * f * W[b];
      }
    }
    for (let i = 0; i < N; i++) {                                 // soft walls: the cable never leaves its canvas
      if (PIN[i]) continue;
      if (X[i] < bx0) X[i] = bx0; else if (X[i] > bx1) X[i] = bx1;
      if (Y[i] < by0) Y[i] = by0; else if (Y[i] > by1) Y[i] = by1;
    }
  }

  /* ───────── effects ───────── */
  function addSpark(x, y, vx, vy, life, kind) {
    if (ns >= MAXS) return;
    const o = ns * 6; sp[o] = x; sp[o + 1] = y; sp[o + 2] = vx; sp[o + 3] = vy; sp[o + 4] = life; sp[o + 5] = life; spK[ns] = kind; ns++;
  }
  function burst() {
    const x = L.port.l + 9, y = L.cy;
    for (let i = 0; i < 30; i++) {
      const a = (Math.random() - 0.5) * 2.7 - (Math.random() < 0.25 ? 0.5 : 0), v = 120 + Math.random() * 330;
      addSpark(x, y + (Math.random() - 0.5) * 8, Math.cos(a) * v, Math.sin(a) * v, 0.24 + Math.random() * 0.4, Math.random() < 0.5 ? 1 : 0);
    }
    for (let i = 0; i < 6; i++) addSpark(x, y, 30 + Math.random() * 90, -40 - Math.random() * 90, 0.7 + Math.random() * 0.5, 1);
  }
  function flash(kind) { fl.t = 0; fl.kind = kind; fl.dur = kind ? 0.34 : 0.26; fl.x = L.port.l + 10; fl.y = L.cy; }

  /* the bus: the hub feeds a rail with a stub to each outside service (desktop only) */
  const busLen = k => { const d = L.dots[k]; return Math.abs(d.y - L.F.y) + Math.max(4, d.l - 5 - L.F.x); };
  function busAt(k, s, out) {
    const d = L.dots[k], dy = d.y - L.F.y, a = Math.abs(dy);
    if (s <= a) { out.x = L.F.x; out.y = L.F.y + Math.sign(dy) * s; } else { out.x = L.F.x + (s - a); out.y = d.y; }
  }
  function spawnBus(dir) {
    if (nb >= MAXB) return;
    const k = (Math.random() * L.dots.length) | 0;
    bK[nb] = k; bD[nb] = dir; bS[nb] = dir > 0 ? 0 : busLen(k); nb++;
  }
  function ping(k) { if (ng < 6) { pgX[ng] = L.dots[k].x; pgY[ng] = L.dots[k].y; pgT[ng] = 0; ng++; } }

  function addPulse(dir) {
    if (np >= MAXP) return;
    pS[np] = dir > 0 ? -6 : L.len + 6; pD[np] = dir; pA[np] = 0.75 + Math.random() * 0.25; np++;
  }

  /* ───────── state ───────── */
  const live = () => !destroyed && inView && tabOn && !reduced && !!L;

  function onState() {
    const out = rig.dataset.cable === 'out';
    if (out === wantOut) return;
    wantOut = out;
    if (!L) return;
    if (out) unplug(live()); else replug(live());
    wake();
  }

  function unplug(animate) {
    if (dragging) endDrag(false);
    const from = phase;
    phase = 'out';
    if (!animate) { resetRope(); paint(); return; }
    setPins();
    P = 0;
    if (from === 'in') {
      for (let i = 0; i < 6; i++) { const f = 1 - i / 6; OX[i] = X[i] - 90 * H * f; OY[i] = Y[i] + 55 * H * f; }
      burst(); flash(0);
    }
    np = 0; nb = 0; ng = 0;
  }

  function replug(animate) {
    if (dragging) endDrag(false);
    if (!animate) { resetRope(); paint(); return; }
    phase = 'dock';
    drv.x = X[0]; drv.y = Y[0]; drv.vx = (X[0] - OX[0]) / H; drv.vy = (Y[0] - OY[0]) / H;
    setPins();
  }

  function land() {
    phase = 'in';
    setPins();
    X[0] = OX[0] = BX[0]; Y[0] = OY[0] = BY[0];
    P = 1;
    for (let i = 3; i < N - 3; i++) OY[i] = Y[i] - 70 * H * Math.sin(Math.PI * i / (N - 1));   // a little thump through the cable
    flash(1); ledKick = 1;
    nextOut = 0.12; nextIn = 0.5;
  }

  /* ───────── per-frame update ───────── */
  function ptAt(s, out) {                                           // point + tangent at arc length s from the plug
    let i = 0;
    while (i < N - 2 && CUM[i + 1] < s) i++;
    const seg = (CUM[i + 1] - CUM[i]) || 1, u = clamp((s - CUM[i]) / seg, -0.3, 1.3);
    out.x = lerp(X[i], X[i + 1], u); out.y = lerp(Y[i], Y[i + 1], u);
  }
  const _p = { x: 0, y: 0 };

  function simulate(dt) {
    T += dt;
    /* pose targets: authored shape + a faint breathing along the normal */
    const sway = (phase === 'in' && !reduced) ? 1 : 0;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), w = Math.sin(Math.PI * u) * sway;
      const d = w * 1.4 * (Math.sin(T * 1.05 + u * 4.2) + 0.55 * Math.sin(T * 1.9 + 1.3 - u * 2.6));
      TX[i] = BX[i] + NX[i] * d; TY[i] = BY[i] + NY[i] * d;
    }
    windX = reduced ? 0 : 16 * (0.7 * Math.sin(T * 1.3 + 0.7) + 0.4 * Math.sin(T * 2.9 + 2.1));
    /* how firmly the pose holds */
    if (phase === 'in') P += (1 - P) * (1 - Math.exp(-dt / 0.1));
    else if (phase === 'dock') P = Math.max(P, smooth(150, 14, Math.hypot(X[0] - BX[0], Y[0] - BY[0])));
    else P = Math.max(0, P - dt / 0.05);
    if (phase === 'drag') clampTarget();
    acc += dt;
    let n = 0;
    while (acc >= H && n < 10) {
      if (phase === 'dock') {
        const k = 300, c = 25, ex = BX[0] - drv.x, ey = BY[0] - drv.y;
        drv.vx += (k * ex - c * drv.vx) * H; drv.vy += (k * ey - c * drv.vy) * H;
        drv.x += drv.vx * H; drv.y += drv.vy * H;
        if (ex * ex + ey * ey < 36) { land(); acc = 0; break; }      // first contact: it clicks in
      } else if (phase === 'drag') {
        const f = 1 - Math.exp(-H * 40);
        drv.x += (tgt.x - drv.x) * f; drv.y += (tgt.y - drv.y) * f;
      }
      step(H);
      acc -= H; n++;
    }
    if (n === 10) acc = 0;

    /* glow, amber, kicks */
    const gT = phase === 'in' ? 1 : 0, aT = phase === 'in' ? 0 : 1;
    glow += (gT - glow) * (1 - Math.exp(-dt / (gT > glow ? 0.2 : 0.22)));
    amber += (aT - amber) * (1 - Math.exp(-dt / 0.2));
    ledKick = Math.max(0, ledKick - dt * 3); hubKick = Math.max(0, hubKick - dt * 3.2);

    /* arc lengths for pulses */
    CUM[0] = 0;
    for (let i = 1; i < N; i++) CUM[i] = CUM[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    const len = CUM[N - 1], pv = clamp(len / 1.1, 190, 420);

    /* pulses: packets going out and coming in */
    if (phase === 'in' && glow > 0.6) {
      nextOut -= dt; nextIn -= dt;
      if (nextOut <= 0) { addPulse(1); nextOut = Math.random() < 0.3 ? 0.1 : 0.55 + Math.random() * 0.65; }
      if (nextIn <= 0) { if (L.dots.length) spawnBus(-1); else addPulse(-1); nextIn = Math.random() < 0.22 ? 0.11 : 0.75 + Math.random() * 0.8; }
    }
    for (let i = np - 1; i >= 0; i--) {
      pS[i] += pD[i] * pv * dt;
      const gone = pD[i] > 0 ? pS[i] > len + 6 : pS[i] < -6;
      if (gone || glow < 0.05) {
        if (!gone) { /* unplugged mid-flight */ } else if (pD[i] > 0) { hubKick = 1; if (L.dots.length) spawnBus(1); } else ledKick = Math.max(ledKick, 0.8);
        np--; pS[i] = pS[np]; pD[i] = pD[np]; pA[i] = pA[np];
      }
    }
    for (let i = nb - 1; i >= 0; i--) {
      bS[i] += bD[i] * 300 * dt;
      const L2 = busLen(bK[i]);
      const done = bD[i] > 0 ? bS[i] >= L2 : bS[i] <= 0;
      if (done || glow < 0.05) {
        if (done) { if (bD[i] > 0) ping(bK[i]); else { addPulse(-1); hubKick = Math.max(hubKick, 0.6); } }
        nb--; bK[i] = bK[nb]; bD[i] = bD[nb]; bS[i] = bS[nb];
      }
    }
    for (let i = ng - 1; i >= 0; i--) { pgT[i] += dt; if (pgT[i] > 0.55) { ng--; pgX[i] = pgX[ng]; pgY[i] = pgY[ng]; pgT[i] = pgT[ng]; } }

    /* sparks and flash */
    if (fl.t < fl.dur) fl.t += dt;
    for (let i = ns - 1; i >= 0; i--) {
      const o = i * 6;
      sp[o + 4] -= dt;
      if (sp[o + 4] <= 0) { ns--; if (i !== ns) { const q = ns * 6; for (let j = 0; j < 6; j++) sp[o + j] = sp[q + j]; spK[i] = spK[ns]; } continue; }
      sp[o + 3] = (sp[o + 3] + 1100 * dt) * (1 - 1.1 * dt); sp[o + 2] *= 1 - 1.6 * dt;
      sp[o] += sp[o + 2] * dt; sp[o + 1] += sp[o + 3] * dt;
    }
  }

  /* ───────── painting ───────── */
  let ex0 = 0, ey0 = 0, ex1 = 0, ey1 = 0;
  const grow = (x, y, r) => { if (x - r < ex0) ex0 = x - r; if (x + r > ex1) ex1 = x + r; if (y - r < ey0) ey0 = y - r; if (y + r > ey1) ey1 = y + r; };
  function glowAt(img, x, y, size, a) {
    if (a <= 0.004) return;
    ctx.globalAlpha = a > 1 ? 1 : a;
    ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    grow(x, y, size / 2);
  }
  /* colour strings change only as glow / amber change: build them then, not every frame */
  const ST = { gk: -1, ak: -1, lk: -1 };
  function styles() {
    const gk = Math.round(glow * 60), ak = Math.round(amber * 60);
    if (gk !== ST.gk || ak !== ST.ak) {
      ST.gk = gk; ST.ak = ak;
      const g = gk / 60, am = ak / 60;
      ST.halo1 = rgba(LUMEN, 0.045 * g); ST.halo2 = rgba(LUMEN, 0.085 * g);
      ST.body = rgba(mix(STEEL, LUMEN, g), 0.86 + 0.14 * g); ST.hi = rgba(WHITE, 0.1 + 0.4 * g);
      ST.hubRing = rgba(mix(STEEL, LUMEN, g * 0.85), 0.95); ST.hubCore = rgba(mix(STEEL, WHITE, g), 0.45 + 0.55 * g);
      ST.bus = rgba(mix(STEEL, LUMEN, g), 0.2 + 0.3 * g);
      ST.tip = rgba(mix([58, 66, 73], AMBER, am * 0.85), 1); ST.pins = rgba(mix(LUMEN, [255, 214, 140], am), 0.55 + 0.3 * am);
    }
  }
  function trace(oy) {                                   // smooth through the midpoints
    ctx.beginPath(); ctx.moveTo(X[0], Y[0] + oy);
    for (let i = 1; i < N - 1; i++) ctx.quadraticCurveTo(X[i], Y[i] + oy, (X[i] + X[i + 1]) * 0.5, (Y[i] + Y[i + 1]) * 0.5 + oy);
    ctx.lineTo(X[N - 1], Y[N - 1] + oy);
  }

  function paint() {
    if (!L) return;
    const bw = L.box.w, bh = L.box.h, bx = L.box.x, by = L.box.y;
    if (dirty) ctx.clearRect(dirty[0] - 2, dirty[1] - 2, dirty[2] - dirty[0] + 4, dirty[3] - dirty[1] + 4);
    else ctx.clearRect(bx, by, bw, bh);
    ex0 = ey0 = 1e9; ex1 = ey1 = -1e9;
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const g = glow;
    styles();

    /* the cable: halo, dark edge, body, sheen */
    trace(0);
    if (g > 0.02) {
      ctx.lineWidth = 12; ctx.strokeStyle = ST.halo1; ctx.stroke();
      ctx.lineWidth = 7; ctx.strokeStyle = ST.halo2; ctx.stroke();
    }
    ctx.lineWidth = CABLE_W + 2; ctx.strokeStyle = 'rgba(0,0,0,.88)'; ctx.stroke();
    ctx.lineWidth = CABLE_W; ctx.strokeStyle = ST.body; ctx.stroke();
    if (g < 0.9) { trace(-0.95); ctx.lineWidth = 1; ctx.strokeStyle = ST.hi; ctx.stroke(); }
    for (let i = 0; i < N; i++) grow(X[i], Y[i], 10);      // every point: the extremes are what the next clear must reach

    /* the clip that holds the cable in the gutter (stacked layout) */
    if (L.clip) {
      const c = L.clip;
      ctx.fillStyle = '#1b1f23'; ctx.strokeStyle = S_CLIP; ctx.lineWidth = 1;
      roundRect(ctx, c.x - 5, c.y - 3.5, 10, 7, 2); ctx.fill(); ctx.stroke();
      grow(c.x, c.y, 8);
    }

    /* the far end: a bus to the services, and the hub the cable plugs into */
    drawBus();
    drawHub();

    /* pulses */
    if ((np || nb) && g > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      const Lc = CUM[N - 1];
      ctx.lineWidth = 2.2; ctx.strokeStyle = '#fff';
      for (let i = 0; i < np; i++) {                      // a comet: bright head, two-step tail, soft glow
        const d = pD[i], s = pS[i], a = pA[i] * g;
        ptAt(clamp(s, 0, Lc), _p); const hx = _p.x, hy = _p.y;
        ptAt(clamp(s - d * 7, 0, Lc), _p); const mx = _p.x, my = _p.y;
        ptAt(clamp(s - d * 16, 0, Lc), _p);
        ctx.globalAlpha = a * 0.8; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(mx, my); ctx.lineTo(_p.x, _p.y); ctx.stroke();
        glowAt(spr.white, hx, hy, 18, a); glowAt(spr.white, mx, my, 11, a * 0.5);
      }
      for (let i = 0; i < nb; i++) {                      // packets running the bus
        const a = g * 0.9, d = bD[i];
        busAt(bK[i], bS[i], _p); glowAt(spr.white, _p.x, _p.y, 12, a);
        busAt(bK[i], Math.max(0, bS[i] - d * 5), _p); glowAt(spr.white, _p.x, _p.y, 7, a * 0.5);
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    if (ng) {                                             // a ring where a packet lands on a service
      ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 1; ctx.strokeStyle = S_LUMEN;
      for (let i = 0; i < ng; i++) {
        const q = pgT[i] / 0.55; ctx.globalAlpha = 0.55 * (1 - q) * (1 - q);
        ctx.beginPath(); ctx.arc(pgX[i], pgY[i], 4 + 9 * q, 0, TAU); ctx.stroke(); grow(pgX[i], pgY[i], 15);
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }

    drawPlug();

    /* flash and sparks */
    ctx.globalCompositeOperation = 'lighter';
    if (fl.t < fl.dur) {
      const q = 1 - fl.t / fl.dur, q2 = q * q;
      if (fl.kind === 0) { glowAt(spr.amber, fl.x, fl.y, 64, 0.9 * q2); glowAt(spr.white, fl.x, fl.y, 34, q2); }
      else {
        glowAt(spr.white, fl.x, fl.y, 54, q2);
        ctx.globalAlpha = 0.7 * q2; ctx.strokeStyle = S_WHITE; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(fl.x, fl.y, 8 + 22 * (1 - q), 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
        grow(fl.x, fl.y, 34);
      }
    }
    if (ns) {
      ctx.lineWidth = 1.5;
      for (let i = 0; i < ns; i++) {
        const o = i * 6, q = sp[o + 4] / sp[o + 5];
        ctx.globalAlpha = Math.min(1, q * 1.6);
        ctx.strokeStyle = spK[i] ? S_AMBER : S_WHITE;
        const sv = Math.hypot(sp[o + 2], sp[o + 3]) || 1, k = Math.min(0.028, 14 / sv);      // a streak is never longer than 14px
        ctx.beginPath(); ctx.moveTo(sp[o], sp[o + 1]); ctx.lineTo(sp[o] - sp[o + 2] * k, sp[o + 1] - sp[o + 3] * k); ctx.stroke();
        grow(sp[o], sp[o + 1], 20);
      }
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    dirty = [Math.max(bx, ex0), Math.max(by, ey0), Math.min(bx + bw, ex1), Math.min(by + bh, ey1)];
  }

  function drawBus() {
    const ds = L.dots;
    if (ds.length < 2) return;
    const g = glow, px = v => (Math.round(v * dpr - 0.5) + 0.5) / dpr;
    let top = 1e9, bot = -1e9;
    for (const d of ds) { top = Math.min(top, d.y); bot = Math.max(bot, d.y); }
    ctx.lineCap = 'butt'; ctx.lineWidth = 1; ctx.strokeStyle = ST.bus;
    const x = px(L.F.x);
    ctx.beginPath(); ctx.moveTo(x, px(top)); ctx.lineTo(x, px(bot));
    for (const d of ds) { ctx.moveTo(x, px(d.y)); ctx.lineTo(d.l - 5, px(d.y)); }
    ctx.stroke(); ctx.lineCap = 'round';
    grow(x, top, 24); grow(x, bot, 24);
  }

  function drawHub() {
    const x = L.F.x, y = L.F.y, g = glow;
    ctx.fillStyle = '#000'; ctx.lineWidth = 1.4;
    ctx.strokeStyle = ST.hubRing;
    ctx.beginPath(); ctx.arc(x, y, 5.4, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ST.hubCore;
    ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
    grow(x, y, 20);
    if (hubKick > 0.02) { ctx.globalCompositeOperation = 'lighter'; glowAt(spr.white, x, y, 30, hubKick * 0.8); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
  }

  function drawPlug() {
    const x = X[0], y = Y[0];
    let ang = phase === 'in' ? Math.PI : Math.atan2(y - Y[1], x - X[1]);
    let near = 0;
    if (phase === 'dock' || phase === 'drag') {
      const dd = Math.hypot(x - BX[0], y - BY[0]);
      near = smooth(110, 16, dd);
      let da = Math.PI - ang; da = Math.atan2(Math.sin(da), Math.cos(da));   // shortest way round to «pointing into the port»
      ang += da * near;
    }
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const live = glow, am = amber;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.75)';
    // strain-relief boot
    ctx.beginPath(); ctx.moveTo(1, -5.6); ctx.lineTo(-BOOT_L, -2.6); ctx.lineTo(-BOOT_L, 2.6); ctx.lineTo(1, 5.6); ctx.closePath();
    ctx.fillStyle = '#2d3338'; ctx.fill(); ctx.stroke();
    // body
    roundRect(ctx, 0, -PLUG_W / 2, 17, PLUG_W, 3);
    ctx.fillStyle = gradBody; ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(2.5, -6.9); ctx.lineTo(15, -6.9); ctx.stroke();
    // contact block at the front: steel, going amber when the line is dead
    roundRect(ctx, 16.5, -5.8, 5.5, 11.6, 1.6);
    ctx.fillStyle = ST.tip; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = ST.pins; ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let k = -3; k <= 3; k += 2) { ctx.moveTo(18, k * 1.45); ctx.lineTo(21, k * 1.45); }
    ctx.stroke();
    // LED: a dark light-pipe window with the lamp inside
    const led = clamp(live * (0.75 + 0.25 * Math.sin(T * 7.3) * (reduced ? 0 : 1)) + ledKick * 0.5);
    roundRect(ctx, 5, -6.2, 7, 3.4, 1.2); ctx.fillStyle = '#1d2227'; ctx.fill();
    const lk = Math.round(led * 24);
    if (lk !== ST.lk) { ST.lk = lk; ST.led = rgba(mix([70, 76, 82], WHITE, lk / 24), 1); }
    ctx.fillStyle = ST.led;
    ctx.beginPath(); ctx.arc(8.5, -4.5, 1.2, 0, TAU); ctx.fill();
    ctx.restore();
    grow(x, y, PLUG_L + 22);
    ctx.globalCompositeOperation = 'lighter';
    if (led > 0.05) glowAt(spr.white, x + ca * 8.5 + sa * 4.5, y + sa * 8.5 - ca * 4.5, 17, 0.85 * led);
    if (am > 0.03) {
      const breathe = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(T * 3.1);
      glowAt(spr.amber, x + ca * 21.5, y + sa * 21.5, 26, am * breathe * 0.95);
    }
    if (phase === 'drag' && near > 0.2) { ctx.globalAlpha = 0.5 * near; ctx.strokeStyle = S_LUMEN; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(BX[0] - PLUG_L + 8, BY[0], 22, 0, TAU); ctx.stroke(); grow(BX[0], BY[0], 40); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  /* ───────── the loop ───────── */
  function ropeFrame(ts) {
    raf = 0;
    if (!live()) return;
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 1 / 60;
    last = ts;
    simulate(dt);
    paint();
    placeHandle();
    raf = requestAnimationFrame(ropeFrame);
  }
  function wake() { if (!raf && live()) { last = 0; raf = requestAnimationFrame(ropeFrame); } }
  function stopLoop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

  /* ───────── drag the dangling plug; drop it at the port to reconnect ───────── */
  const handle = document.createElement('div');
  handle.className = 'rope-grab'; handle.setAttribute('aria-hidden', 'true');
  let hx = -1e4, hy = -1e4, hOn = false;
  function placeHandle() {
    const on = !!L && !!btn && !reduced && (phase === 'out' || phase === 'drag');
    if (on !== hOn) { hOn = on; handle.classList.toggle('is-on', on); }
    if (!on) return;
    const a = Math.atan2(Y[0] - Y[1], X[0] - X[1]), cx = X[0] + Math.cos(a) * PLUG_L * 0.5, cy = Y[0] + Math.sin(a) * PLUG_L * 0.5;
    if (Math.abs(cx - hx) > 0.4 || Math.abs(cy - hy) > 0.4) { hx = cx; hy = cy; handle.style.transform = 'translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px)'; }
  }
  const toRig = e => { const r = rig.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function clampTarget() {                                           // the cable only reaches so far from its anchor
    const A = L.A, reach = L.freeLen * 0.985;
    let dx = tgt.x - A.x, dy = tgt.y - A.y; const d = Math.hypot(dx, dy);
    if (d > reach) { tgt.x = A.x + dx * reach / d; tgt.y = A.y + dy * reach / d; }
    tgt.x = clamp(tgt.x, bx0 + 4, bx1 - 4); tgt.y = clamp(tgt.y, by0 + 4, by1 - 4);
  }
  function endDrag(allowSnap) {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('is-drag');
    try { handle.releasePointerCapture(pid); } catch { /* already released */ }
    phase = 'out'; setPins();
    if (allowSnap && btn && Math.hypot(X[0] - BX[0], Y[0] - BY[0]) < 56 && rig.dataset.cable === 'out') btn.click();
  }
  handle.addEventListener('pointerdown', e => {
    if (phase !== 'out' || reduced || !live() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    try { handle.setPointerCapture(e.pointerId); } catch { /* not capturable: drag still works while over the handle */ }
    pid = e.pointerId;
    const p = toRig(e);
    grabX = p.x - X[0]; grabY = p.y - Y[0];
    drv.x = X[0]; drv.y = Y[0]; tgt.x = X[0]; tgt.y = Y[0];
    dragging = true; phase = 'drag'; handle.classList.add('is-drag'); setPins();
    wake();
  });
  handle.addEventListener('pointermove', e => {
    if (!dragging || e.pointerId !== pid) return;
    const p = toRig(e);
    tgt.x = p.x - grabX; tgt.y = p.y - grabY;
  });
  const up = e => { if (dragging && e.pointerId === pid) endDrag(e.type === 'pointerup'); };
  handle.addEventListener('pointerup', up);
  handle.addEventListener('pointercancel', up);
  handle.addEventListener('lostpointercapture', up);

  /* ───────── observers ───────── */
  let io = null, ro = null, timer = 0;
  const queueRebuild = () => { clearTimeout(timer); timer = setTimeout(() => { timer = 0; rebuild(); wake(); }, 40); };
  const mo = new MutationObserver(onState);
  const onVis = () => { tabOn = !document.hidden; if (tabOn) wake(); else stopLoop(); };
  const onReduce = () => { reduced = mqReduce.matches; stopLoop(); if (L) { resetRope(); paint(); wake(); } };
  const onLang = () => queueRebuild();

  /* ───────── go: first (and only) DOM writes ───────── */
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  canvas.className = 'rope-cv'; canvas.setAttribute('aria-hidden', 'true');
  rig.classList.add('has-rope');
  rig.appendChild(canvas); rig.appendChild(handle);
  spr.white = glowSprite([240, 245, 250], 64); spr.amber = glowSprite(AMBER, 64);

  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver(es => { for (const e of es) inView = e.isIntersecting; if (inView) wake(); else stopLoop(); }, { rootMargin: '80px 0px' });
  }
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(queueRebuild);
    ro.observe(rig); if (rackEl) ro.observe(rackEl); if (outsideEl) ro.observe(outsideEl);
  }
  mo.observe(rig, { attributes: true, attributeFilter: ['data-cable'] });
  document.addEventListener('visibilitychange', onVis);
  addEventListener('platinum:lang', onLang);
  addEventListener('resize', queueRebuild);
  addEventListener('load', queueRebuild);
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', onReduce);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!destroyed) queueRebuild(); });

  rebuild();
  wake();

  const api = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop(); clearTimeout(timer);
      mo.disconnect(); if (io) io.disconnect(); if (ro) ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('platinum:lang', onLang); removeEventListener('resize', queueRebuild); removeEventListener('load', queueRebuild);
      if (mqReduce.removeEventListener) mqReduce.removeEventListener('change', onReduce);
      canvas.remove(); handle.remove(); style.remove();
      rig.classList.remove('has-rope');
      MOUNTED.delete(rig);
    },
  };
  MOUNTED.set(rig, api);
  return api;
}
