// Platina, «Крыло»: one body for the hall and for her own page.
// The outline is taken from the approved drawing (assets/forms/wing.svg) and given depth: three shells lie one over another,
// pearl on top, a dark inlay under it, a steel underwing below, so the grooves on the wings are real. The oval glass is a dome
// that follows the body, held by a black bezel in a chrome rim. The span is 1; the centre of the face is the origin.
const { sin, cos, abs, sign, PI, min, max, sqrt, hypot } = Math;
const TAU = PI * 2, U = 376, CX = 200, CY = 194;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };

// right halves of the drawing's outlines, as cubic curves from the crown to the chin (drawing units, mirrored: x is measured from the axis)
const PEARL = [[0, 81.5, 65, 81.5, 89, 145, 141, 139], [141, 139, 165, 137, 187, 103, 187, 134], [187, 134, 187, 178, 159, 205, 125, 207], [125, 207, 99, 209, 88, 231, 67, 267], [67, 267, 50, 296, 26, 310, 0, 310]];
const UNDER = [[0, 80, 67, 80, 89, 143, 141, 138], [141, 138, 165, 136, 188, 100, 188, 134], [188, 134, 188, 186, 166, 232, 128, 234], [128, 234, 91, 236, 90, 245, 64, 283], [64, 283, 47, 308, 28, 320, 0, 320]];
const flat = path => path.flatMap(([a, b, c, d, e, f, g, h], s) => Array.from({ length: 40 }, (_, i) => { const t = i / 40, u = 1 - t; return [u * u * u * a + 3 * u * u * t * c + 3 * u * t * t * e + t * t * t * g, u * u * u * b + 3 * u * u * t * d + 3 * u * t * t * f + t * t * t * h]; })).concat([[path[path.length - 1][6], path[path.length - 1][7]]]);
const span = (poly, x) => { let lo = 1e9, hi = -1e9; for (let i = 0; i < poly.length - 1; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[i + 1]; if ((x0 - x) * (x1 - x) <= 0 && x0 !== x1) { const y = y0 + (y1 - y0) * (x - x0) / (x1 - x0); lo = min(lo, y); hi = max(hi, y); } } return [lo, hi]; };
const pearl = flat(PEARL), under = flat(UNDER), P = 0.86;
const inlay = pearl.map(([x, y], i) => { const [ux, uy] = under[i]; const k = y > 134 ? 0.56 : 0.3; return [x + (ux - x) * k, y + (uy - y) * k]; });

// how thick the body is and how far the wings sweep back, by the distance from the axis (0…1)
const depth = u => 0.05 + 0.15 * (1 - u * u) ** 1.35, sweep = u => -0.2 * u * u + 0.05 * u ** 6;
function column(poly, x) { const [t, b] = span(poly, clamp(x, 0.4, 186.4)); return { y: (CY - (t + b) / 2) / U, h: (b - t) / 2 / U }; }
/* the front of the pearl shell over a point of the face */
function frontZ(x, y) {
  const u = clamp(abs(x) * 2), c = column(pearl, abs(x) * U), v = clamp(abs(y - c.y) / c.h, 0, 0.999), s = v ** (1 / P);
  return sweep(u) + depth(u) * sqrt(1 - s * s) ** P;
}

const RX = 107 / U, RY = 82.5 / U;                               // the oval of the face
/* the face plate: a calm curve just proud of the body, so the rim never sinks into the narrow chin */
const Z0 = frontZ(0, 0), ZX = Z0 - frontZ(0.285, 0), ZY = Z0 - frontZ(0, 0.215);
const faceZ = (x, y) => Z0 - 0.86 * ZX * (x / 0.285) ** 2 - 0.62 * ZY * (y / 0.215) ** 2;

export function platinaGeometry(THREE, fine = false) {
  const COL = fine ? 72 : 24, SEG = fine ? 96 : 32;
  function pack(parts) {
    const pos = [], col = [], idx = [], nor = [];
    for (const q of parts) { const b = pos.length / 3; pos.push(...q.p); col.push(...q.c); nor.push(...q.n); for (const i of q.i) idx.push(i + b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    return g;
  }
  const withNormals = (p, i) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); g.computeVertexNormals(); const n = [...g.attributes.normal.array]; g.dispose(); return n; };

  // a shell: elliptic sections along the span, over the outline
  function shell(poly, dk, back, paint, seat) {
    const p = [], i = [], N = COL * 2 + 1;
    for (let a = 0; a < N; a++) {
      const w = (a - COL) / COL, u = sin(abs(w) * PI / 2), x = u * 186.4, c = column(poly, x);
      for (let j = 0; j < SEG; j++) { const t = j / SEG * TAU, sn = sin(t), cs = cos(t); p.push(sign(w) * x / U, c.y + c.h * sign(sn) * abs(sn) ** P, sweep(u) + back + depth(u) * dk * sign(cs) * abs(cs) ** P * (cs < 0 ? 0.8 : 1)); }
    }
    for (let a = 0; a < N - 1; a++) for (let j = 0; j < SEG; j++) { const k = (j + 1) % SEG, q = a * SEG; i.push(q + j, q + SEG + j, q + k, q + k, q + SEG + j, q + SEG + k); }
    for (const [row, s] of [[0, 1], [N - 1, -1]]) { const m = p.length / 3, q = row * SEG; let x = 0, y = 0, z = 0; for (let j = 0; j < SEG; j++) { x += p[(q + j) * 3]; y += p[(q + j) * 3 + 1]; z += p[(q + j) * 3 + 2]; } p.push(x / SEG - s * 0.004, y / SEG, z / SEG); for (let j = 0; j < SEG; j++) { const k = (j + 1) % SEG; if (s > 0) i.push(m, q + j, q + k); else i.push(m, q + k, q + j); } }
    // the seat of the glass: under the oval every shell stays below the face plate, and leaves it smoothly outside the rim.
    // No shell can cross the rim, so its edge is the rim's own clean curve
    for (let v = 0; v < p.length; v += 3) if (p[v + 2] > sweep(abs(p[v]) * 2)) {
      const r = hypot(p[v] / RX, p[v + 1] / RY), cap = faceZ(p[v], p[v + 1]) - seat + 0.5 * max(0, r - 1.05) ** 1.5, z = p[v + 2], K = 0.014, d = clamp(0.5 + (z - cap) / (2 * K));
      p[v + 2] = z + (cap - z) * d - K * d * (1 - d);
    }
    const n = withNormals(p, i), c = [];
    for (let v = 0; v < p.length; v += 3) c.push(...paint(p[v], p[v + 1], p[v + 2], n[v + 1]));
    return { p, n, c, i };
  }

  /* the oval of the face */
  const oval = (r, a) => [RX * r * sign(cos(a)) * abs(cos(a)) ** 0.95, RY * r * sign(sin(a)) * abs(sin(a)) ** 0.95];
  // a rim: a bead swept round the oval; r is where it runs, w and t its half-width across and its height
  function rim(r, w, t, lift, rgb) {
    const p = [], i = [], A = fine ? 144 : 56, B = fine ? 14 : 8;
    for (let a = 0; a <= A; a++) for (let b = 0; b < B; b++) { const f = b / B * TAU, [x, y] = oval(r + w * cos(f) / RY, a / A * TAU); p.push(x, y, faceZ(x, y) + lift + t * sin(f) * (sin(f) < 0 ? 4.5 : 1)); }
    for (let a = 0; a < A; a++) for (let b = 0; b < B; b++) { const c = (b + 1) % B, q = a * B; i.push(q + b, q + B + b, q + c, q + c, q + B + b, q + B + c); }
    const n = withNormals(p, i);
    return { p, n, c: Array.from({ length: p.length / 3 }, () => rgb).flat(), i };
  }

  // the painting of the drawing, kept in the vertices: cooler and darker underneath, a soft shade round the face
  const body = pack([shell(pearl, 1, 0, (x, y, z, ny) => {
    const low = smooth((0.03 - y) / 0.26), wing = smooth((abs(x) - 0.2) / 0.24), r = hypot(x / RX, y / RY), rimK = z > 0 ? smooth((1.32 - r) / 0.3) : 0;
    const k = 1 - 0.3 * low * (1 - 0.35 * wing) - 0.13 * rimK - 0.1 * smooth(-ny) - (z < 0 ? 0.12 : 0);
    return [k * (1 - 0.07 * low), k * (1 - 0.03 * low), k];
  }, 0.008)]);
  const trim = pack([
    shell(inlay, 0.94, -0.012, () => [0.012, 0.02, 0.036], 0.022),
    shell(under, 0.84, -0.026, (x, y) => { const k = 0.52 + 0.28 * smooth((y + 0.28) / 0.3); return [k * 0.9, k * 0.96, k * 1.06]; }, 0.034),
    rim(1.015, 0.0105, 0.016, 0.004, [0.5, 0.57, 0.67]),
    rim(0.945, 0.0125, 0.013, 0.007, [0.012, 0.016, 0.026]),
  ]);

  // the glass: a dome over the oval, its uv is the oval's box
  const p = [], uv = [], i = [], A = fine ? 128 : 48, R = fine ? 28 : 10, GR = 0.93;
  for (let q = 0; q <= R; q++) for (let a = 0; a <= A; a++) { const r = q / R * GR, [x, y] = oval(r, a / A * TAU); p.push(x, y, faceZ(x, y) + 0.004 + 0.026 * (1 - (r / GR) ** 2.4)); uv.push(0.5 + x / (2 * RX * GR), 0.5 + y / (2 * RY * GR)); }
  for (let q = 0; q < R; q++) for (let a = 0; a < A; a++) { const o = q * (A + 1) + a, b = o + A + 1; i.push(o, b, o + 1, o + 1, b, b + 1); }
  const glass = new THREE.BufferGeometry(); glass.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); glass.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); glass.setIndex(i); glass.computeVertexNormals();
  return { body, trim, glass, wingTip: new THREE.Vector3(0.485, (CY - 122) / U, sweep(0.97)) };
}

export function platinaMaterials(THREE, size = 512) {
  const canvas = draw => { const c = document.createElement('canvas'); c.width = size; c.height = Math.round(size * 0.771); draw(c.getContext('2d'), c.width, c.height); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  // the eyes: drawn once; a blink squeezes the picture about the eye line
  const eyes = canvas((g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const ew = w * 0.135, eh = h * 0.315;
    for (const s of [-1, 1]) { g.fillStyle = '#e6f4ff'; g.shadowColor = '#6fb4ff'; g.beginPath(); g.roundRect(w * (0.5 + s * 0.19) - ew / 2, (h - eh) / 2, ew, eh, ew / 2); g.shadowBlur = ew * 1.3; g.fill(); g.shadowBlur = ew * 0.4; g.fill(); }
  });
  // the glass itself: near black, with the drawing's sky in its upper part
  const sky = canvas((g, w, h) => {
    g.fillStyle = '#04070d'; g.fillRect(0, 0, w, h);
    const l = g.createLinearGradient(0, 0, w * 0.06, h * 0.42); l.addColorStop(0, '#8fa3bf'); l.addColorStop(0.3, '#47586f'); l.addColorStop(0.75, '#1a2536'); l.addColorStop(1, '#0d1420');
    g.fillStyle = l; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, h * 0.31); g.bezierCurveTo(w * 0.66, h * 0.16, w * 0.3, h * 0.3, 0, h * 0.4); g.fill();
  });
  const flap = (mat, key, blink) => {
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ' + (blink ? 'aBlink' : 'aFlap') + ';');
      sh.vertexShader = blink ? sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_EMISSIVEMAP\n vEmissiveMapUv.y = (vEmissiveMapUv.y - 0.5) / max(aBlink, 0.02) + 0.5;\n#endif')
        // the wings give: nothing moves at the face, most at the tips
        : sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float kw = smoothstep(0.2, 0.5, abs(position.x)); transformed.y += aFlap * kw * kw * 0.16; transformed.z -= abs(aFlap) * kw * 0.05;');
    };
    mat.customProgramCacheKey = () => 'platina-' + key;
    return mat;
  };
  return {
    body: flap(new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.22, metalness: 0.16, vertexColors: true }), 'flap'),
    trim: flap(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.82, vertexColors: true }), 'flap'),
    glass: flap(new THREE.MeshStandardMaterial({ map: sky, roughness: 0.07, metalness: 0.2, emissive: 0xffffff, emissiveMap: eyes }), 'glass', true),
  };
}

/* ───────── her own page: the same body, close up. She breathes, blinks and looks at the visitor's pointer ───────── */
export async function mountPlatina(host) {
  if (matchMedia('(max-width: 760px), (max-height: 520px)').matches) return;       // phones keep the drawing
  const [THREE, { RoomEnvironment }] = await Promise.all([import('three'), import('./vendor/jsm/environments/RoomEnvironment.js')]);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, cv = document.createElement('canvas');
  cv.className = 'agent-3d'; cv.setAttribute('aria-hidden', 'true');
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, 1, 0.1, 20); cam.position.set(0, 0.03, 3.9); cam.lookAt(0, 0, 0);
  const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(r), 0.03).texture; pm.dispose();
  const geo = platinaGeometry(THREE, true), mat = platinaMaterials(THREE, 1024), her = new THREE.Group();
  const count = geo.body.attributes.position.count, one = (g, name, v) => { const a = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
  const f1 = one(geo.body, 'aFlap', 0), f2 = one(geo.trim, 'aFlap', 0), bl = one(geo.glass, 'aBlink', 1);
  mat.body.envMapIntensity = 0.56; mat.trim.envMapIntensity = 0.95; mat.glass.envMapIntensity = 0.55;
  her.add(new THREE.Mesh(geo.body, mat.body), new THREE.Mesh(geo.trim, mat.trim), new THREE.Mesh(geo.glass, mat.glass)); scene.add(her);
  const key = new THREE.DirectionalLight(0xffffff, 0.72), rimL = new THREE.DirectionalLight(0x9cc4ff, 2.6), rimR = new THREE.DirectionalLight(0xdfeaff, 1.3);
  key.position.set(-1.4, 2.6, 3); rimL.position.set(2.8, 0.6, -2.2); rimR.position.set(-3, 1.2, -2); scene.add(key, rimL, rimR);
  let on = true, px = 0, py = 0, x = 0, y = 0, next = 1.6, b = -1, t0 = 0, moved = -9;
  const size = () => { const w = cv.clientWidth, h = cv.clientHeight; if (!w) return; r.setPixelRatio(min(devicePixelRatio || 1, 2)); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const q = cv.getBoundingClientRect(); px = clamp((e.clientX - q.left - q.width / 2) / innerWidth * 1.7, -1, 1); py = clamp((e.clientY - q.top - q.height / 2) / innerHeight * 1.5, -1, 1); moved = performance.now() / 1000; }, { passive: true });
  function draw(now) {
    const t = now / 1000, dt = min(0.05, t - t0 || 0.016); t0 = t;
    if (t - moved > 4) { px = sin(t * 0.43) * 0.5; py = sin(t * 0.31) * 0.18; }               // nobody there: she looks about
    const k = 1 - Math.exp(-dt * 4.5), vx = (px - x) * k; x += vx; y += (py - y) * k;
    her.rotation.set(0.04 + y * 0.34, still ? -0.32 : x * 0.72, -vx * 1.6 + sin(t * 0.7) * 0.012, 'YXZ');
    her.position.y = still ? 0 : sin(t * 1.5) * 0.022;
    const fl = still ? 0 : sin(t * 1.5 - 0.7) * 0.11 + abs(vx) * 3; f1.array.fill(fl); f2.array.fill(fl); f1.needsUpdate = f2.needsUpdate = true;
    if ((next -= dt) < 0 && b < 0) { b = 0; next = 2.2 + Math.random() * 3.4; }
    let e = 1; if (b >= 0) { b += dt; const q = b / 0.18; if (q >= 1) b = -1; else e = 1 - 0.93 * sin(PI * q) ** 2; }
    bl.array.fill(still ? 1 : e); bl.needsUpdate = true;
    r.render(scene, cam);
    if (on && !still && !document.hidden) requestAnimationFrame(draw); else on = false;
  }
  host.append(cv); size(); draw(performance.now()); host.classList.add('has-3d');
  new ResizeObserver(() => { size(); if (still) draw(performance.now()); }).observe(cv);
  const wake = seen => { if (seen && !on && !still) { on = true; t0 = performance.now() / 1000; requestAnimationFrame(draw); } else if (!seen) on = false; };
  let seen = true; new IntersectionObserver(q => wake(seen = q[q.length - 1].isIntersecting)).observe(cv);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(seen); });
}
