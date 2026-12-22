// Platinum — two hero figures, built from primitives (no model files).
//   buildHuman(THREE, kit) → { group, update(t, dt, focus, dark) }   station 07: the one human decision, a mannequin made of red light
//   buildTruck(THREE, kit) → { group, update(t, dt, speed) }         station 10: an autonomous semi, driving toward −x
// kit = { RoundedBox, mats, glowTex, fadeTex }. No lights in here; every ShaderMaterial honours the scene fog.
// Units are metres-ish: the human stands 1.75 tall on y = 0 and faces +z; his left hand (+x) writes at the console.

const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sm = (x) => x * x * (3 - 2 * x);
const sstep = (a, b, x) => sm(clamp((x - a) / (b - a)));
const mix = (a, b, k) => a + (b - a) * k;

/* ═════════════════════════════ geometry helpers (build-time only) ═════════════════════════════ */

// A part is an indexed triangle soup { p: [x,y,z…], i: [a,b,c…], n?: normals }.
// loft: stacks of superellipse rings → tube. A ring with a = b = 0 is a pole (one shared vertex), so domes close cleanly.
function loft(rings, seg, o = {}) {
  const ex = 2 / (o.n || 2), ax = o.axis || 'y';
  const p = [], ix = [], first = [], pole = [];
  for (let r = 0; r < rings.length; r++) {
    const R = rings[r];
    first.push(p.length / 3);
    pole.push(!R.a && !R.b);
    if (pole[r]) { p.push(R.x, R.y, R.z); continue; }
    const e = R.n ? 2 / R.n : ex;
    for (let j = 0; j < seg; j++) {
      const f = (j / seg) * TAU, c = Math.cos(f), s = Math.sin(f);
      const u = Math.sign(c) * Math.pow(Math.abs(c), e) * R.a, w = Math.sign(s) * Math.pow(Math.abs(s), e) * R.b;
      if (ax === 'y') p.push(R.x + u, R.y, R.z + w); else if (ax === 'z') p.push(R.x + u, R.y + w, R.z); else p.push(R.x, R.y + u, R.z + w);
    }
  }
  const v = (r, j) => (pole[r] ? first[r] : first[r] + (j % seg));
  for (let r = 0; r < rings.length - 1; r++) for (let j = 0; j < seg; j++) {
    const a = v(r, j), b = v(r, j + 1), c = v(r + 1, j), d = v(r + 1, j + 1);
    if (a !== b) ix.push(a, c, b);
    if (c !== d) ix.push(b, c, d);
  }
  return { p, i: ix };
}
const ring = (y, a, b, x = 0, z = 0, n = 0) => ({ x, y, z, a, b, n });
function ball(cx, cy, cz, rx, ry, rz, seg = 16, stacks = 10) {
  const rs = [];
  for (let k = 0; k <= stacks; k++) {
    const th = (k / stacks) * PI, s = k === 0 || k === stacks ? 0 : Math.sin(th);
    rs.push({ x: cx, y: cy - ry * Math.cos(th), z: cz, a: rx * s, b: rz * s });
  }
  return loft(rs, seg);
}

// Make triangles face outward (tested against the part's centroid) and compute smooth, area-weighted vertex normals.
function finish(q) {
  const P = q.p, I = q.i, nv = P.length / 3;
  let cx = 0, cy = 0, cz = 0;
  for (let k = 0; k < P.length; k += 3) { cx += P[k]; cy += P[k + 1]; cz += P[k + 2]; }
  cx /= nv; cy /= nv; cz /= nv;
  if (q.ref) { cx = q.ref[0]; cy = q.ref[1]; cz = q.ref[2]; }
  const face = (t, out) => {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
    out[3] = (P[a] + P[b] + P[c]) / 3 - cx; out[4] = (P[a + 1] + P[b + 1] + P[c + 1]) / 3 - cy; out[5] = (P[a + 2] + P[b + 2] + P[c + 2]) / 3 - cz;
  };
  const f = [0, 0, 0, 0, 0, 0];
  let s = 0;
  for (let t = 0; t < I.length; t += 3) { face(t, f); s += f[0] * f[3] + f[1] * f[4] + f[2] * f[5]; }
  if (s < 0) for (let t = 0; t < I.length; t += 3) { const k = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = k; }
  const N = new Array(P.length).fill(0);
  for (let t = 0; t < I.length; t += 3) for (let c = 0; c < 3; c++) { face(t, f); const o = I[t + c] * 3; N[o] += f[0]; N[o + 1] += f[1]; N[o + 2] += f[2]; }
  for (let k = 0; k < N.length; k += 3) { const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1; N[k] /= l; N[k + 1] /= l; N[k + 2] /= l; }
  q.n = N;
  return q;
}

// A RoundedBoxGeometry (or any indexed geometry) → part, moved by (pos, euler).
function boxPart(THREE, RoundedBox, w, h, d, r, x, y, z, rx = 0, ry = 0, rz = 0, seg = 3) {
  const g = new RoundedBox(w, h, d, seg, r);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  const nv = g.attributes.position.count;
  return { p: Array.from(g.attributes.position.array), n: Array.from(g.attributes.normal.array), i: g.index ? Array.from(g.index.array) : Array.from({ length: nv }, (_, k) => k) };
}

// Merge parts into one BufferGeometry. bone ≥ 0 adds the aBone attribute; groups [{start,count,material}] are optional.
function pack(THREE, parts, bones = false) {
  let nv = 0, ni = 0;
  for (const q of parts) { nv += q.p.length / 3; ni += q.i.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), B = bones ? new Float32Array(nv) : null;
  const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const q of parts) {
    if (!q.n) finish(q);
    for (let k = 0; k < q.p.length; k++) { P[vo * 3 + k] = q.p[k]; N[vo * 3 + k] = q.n[k]; }
    if (B) for (let k = 0; k < q.p.length / 3; k++) B[vo + k] = q.bone || 0;
    for (let k = 0; k < q.i.length; k++) I[io + k] = q.i[k] + vo;
    vo += q.p.length / 3; io += q.i.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  if (B) g.setAttribute('aBone', new THREE.BufferAttribute(B, 1));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeBoundingSphere();
  return g;
}

// ShaderMaterial that honours the scene fog (UniformsLib.fog merged, fog chunks included in every shader).
function shaderFactory(THREE) {
  return (vertexShader, fragmentShader, uniforms, extra) => new THREE.ShaderMaterial(Object.assign({
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uniforms), vertexShader, fragmentShader, fog: true,
  }, extra));
}
const FOG_V = '#include <fog_pars_vertex>', FOG_VX = '#include <fog_vertex>';
const FOG_F = '#include <fog_pars_fragment>', FOG_FX = '#include <fog_fragment>\n  #include <colorspace_fragment>';

/* ═════════════════════════════ THE HUMAN ═════════════════════════════ */

// the console: the tablet slab is tilted toward the camera (it sits between him and the lens), its top edge rises toward him
const TH = 0.384, NRM = [0, Math.cos(TH), Math.sin(TH)], UPS = [0, Math.sin(TH), -Math.cos(TH)];
const TAB = [0.42, 0.89, 0.33];                                  // slab centre
const SCR = [TAB[0] + NRM[0] * 0.0365, TAB[1] + NRM[1] * 0.0365, TAB[2] + NRM[2] * 0.0365];   // screen centre
const SHEET = [0.31, 0.215];
const SIG = { x0: 0.17, x1: 0.83 };
// the signature: one confident stroke, tall first letter, a run of loops that dies away, a flick at the end (uv of the sheet)
const sigY = (x) => {
  const s = clamp((x - SIG.x0) / (SIG.x1 - SIG.x0));
  return 0.33 + 0.15 * Math.sin(s * 17 + 0.4) * (1 - 0.5 * s) * (0.5 + 0.5 * Math.sin(s * 3.1 + 0.6))
    + 0.13 * Math.exp(-Math.pow((s - 0.1) / 0.07, 2)) + 0.09 * Math.exp(-Math.pow((s - 0.965) / 0.04, 2));
};

// the loop (seconds): sign, lift, the pulse, the sheet leaves, he waits
const T_LOOP = 5, T_W0 = 0.5, T_W1 = 2.95, T_PULSE = 3.0, T_PULSE_LEN = 1.5;

const BONES = 9; // 0 legs · 1 pelvis+torso · 2 neck+head · 3,4,5 right arm · 6,7,8 left arm
const HUMAN_H = 1.75;

export function buildHuman(THREE, kit) {
  const { RoundedBox, mats, glowTex, fadeTex } = kit;
  const V3 = THREE.Vector3, M4 = THREE.Matrix4, QT = THREE.Quaternion, EU = THREE.Euler, Col = THREE.Color;
  const shader = shaderFactory(THREE);
  const group = new THREE.Group(); group.name = 'figure-human';
  const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const RED = new Col(0xe61d32), HOT = new Col(0xff3b47), DEEP = new Col(0x8c0d1d);

  /* ───── the mannequin: one merged mesh, nine rigid bones ───── */
  const S0 = [0.194, 1.398, 0.0], E0 = [0.206, 1.1, -0.004], W0 = [0.21, 0.86, 0.02];     // left-arm rest joints (right = mirrored x)
  const parts = [];
  const add = (q, bone) => { q.bone = bone; parts.push(q); };
  const lerp3 = (a, b, k, s) => [s * (a[0] + (b[0] - a[0]) * k), a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const onLine = (a, b, k, ra, rb, s) => { const c = lerp3(a, b, k, s); return ring(c[1], ra, rb, c[0], c[2]); };

  // the clothes are told apart by a tone carried in the fraction of the bone index: 0 jacket and skin · .1 trousers, gloves · .2 helmet, reflective bands · .3 boots, glasses, belt
  const DARK = 0.1, LITE = 0.2, INKY = 0.3;

  // hips under the jacket, the jacket itself: a straight work cut with an open hem, square shoulders, a standing collar
  add(loft([ring(0.76, 0, 0, 0, -0.004), ring(0.78, 0.11, 0.08, 0, -0.004, 2.3), ring(0.86, 0.165, 0.104, 0, -0.004, 2.5), ring(0.95, 0.16, 0.1, 0, -0.002, 2.5), ring(0.96, 0, 0)], 28), 1 + DARK);
  const COAT = [[0.835, 0.178, 0.116, 0], [0.9, 0.18, 0.117, 0], [1.0, 0.172, 0.113, 0.002], [1.1, 0.168, 0.112, 0.006], [1.2, 0.176, 0.117, 0.01], [1.3, 0.188, 0.119, 0.011], [1.37, 0.197, 0.112, 0.007], [1.415, 0.196, 0.098, 0.002], [1.442, 0.165, 0.082, 0], [1.456, 0.11, 0.07, 0]];
  const coatAt = y => { let k = 0; while (k < COAT.length - 2 && COAT[k + 1][0] < y) k++; const A = COAT[k], B = COAT[k + 1], f = clamp((y - A[0]) / (B[0] - A[0])); return [mix(A[1], B[1], f), mix(A[2], B[2], f), mix(A[3], B[3], f)]; };
  add(loft([ring(0.87, 0.15, 0.09), ring(0.833, 0.165, 0.104), ...COAT.map(([y, a, b, z]) => ring(y, a, b, 0, z, 2.7)), ring(1.464, 0.066, 0.06), ring(1.464, 0, 0)], 36), 1);
  add(loft([ring(1.425, 0.074, 0.07, 0, 0), ring(1.485, 0.066, 0.064, 0, 0.004), ring(1.49, 0.06, 0.058, 0, 0.004), ring(1.45, 0.055, 0.053, 0, 0.004)], 24), 1);
  for (const [y0, y1, tone] of [[1.0, 1.035, LITE], [1.17, 1.205, LITE], [0.842, 0.862, DARK]]) {
    const a = coatAt(y0), b = coatAt(y1), g = 0.0035;
    add(loft([ring(y0, a[0] - 0.004, a[1] - 0.004, 0, a[2], 2.7), ring(y0, a[0] + g, a[1] + g, 0, a[2], 2.7), ring(y1, b[0] + g, b[1] + g, 0, b[2], 2.7), ring(y1, b[0] - 0.004, b[1] - 0.004, 0, b[2], 2.7)], 36), 1 + tone);
  }
  for (const s of [-1, 1]) {                                                       // the braces of the vest, chest to shoulder, and a pocket flap
    add(boxPart(THREE, RoundedBox, 0.032, 0.21, 0.006, 0.002, s * 0.088, 1.3, 0.1215, -0.06, 0, 0, 2), 1 + LITE);
    add(boxPart(THREE, RoundedBox, 0.075, 0.012, 0.01, 0.004, s * 0.09, 1.135, 0.118, 0, s * 0.2, 0, 2), 1 + DARK);
  }
  add(boxPart(THREE, RoundedBox, 0.007, 0.56, 0.008, 0.003, 0, 1.12, 0.1215, -0.012, 0, 0, 2), 1 + DARK);   // the zip

  // neck + head (bone 2): a jaw, a nose, ears; safety glasses; a hard hat with a peak and a ridge
  add(loft([ring(1.42, 0.05, 0.052, 0, 0.002), ring(1.47, 0.046, 0.049, 0, 0.006), ring(1.52, 0.045, 0.048, 0, 0.011), ring(1.56, 0.044, 0.047, 0, 0.014)], 20), 2);
  {
    const hc = 1.622, hr = 0.115, rs = [], N = 16;
    for (let k = 0; k <= N; k++) {
      const t = -Math.cos((k / N) * PI), f = k === 0 || k === N ? 0 : Math.sqrt(1 - t * t) ** 0.9;
      const jaw = 1 - 0.17 * clamp((-t - 0.15) / 0.85);
      rs.push({ x: 0, y: hc + t * hr, z: 0.014 - 0.014 * (t + 1) / 2, a: 0.077 * f * jaw, b: 0.095 * f * (1 - 0.06 * clamp((-t - 0.3) / 0.7)), n: 2.15 });
    }
    add(loft(rs, 30), 2);
    add(ball(0, 1.604, 0.106, 0.0105, 0.021, 0.013, 10, 8), 2);
    for (const s of [-1, 1]) add(ball(s * 0.077, 1.612, 0.004, 0.009, 0.024, 0.015, 10, 8), 2);
    add(loft([ring(1.61, 0.072, 0.09, 0, 0.013, 2.3), ring(1.612, 0.0795, 0.1015, 0, 0.012, 2.3), ring(1.645, 0.0805, 0.1025, 0, 0.011, 2.3), ring(1.648, 0.072, 0.09, 0, 0.01, 2.3)], 30), 2 + INKY);
    const dome = [[1.654, 0.099, 0.119], [1.675, 0.099, 0.118], [1.7, 0.095, 0.113], [1.725, 0.085, 0.1], [1.745, 0.068, 0.08], [1.758, 0.045, 0.053], [1.764, 0.018, 0.021], [1.765, 0, 0]];
    add(loft([ring(1.654, 0.085, 0.1, 0, 0.004), ...dome.map(([y, a, b]) => ring(y, a, b, 0, 0.004))], 34), 2 + LITE);
    add(loft([ring(1.652, 0.088, 0.105, 0, 0.004), ring(1.648, 0.112, 0.14, 0, 0.016), ring(1.653, 0.114, 0.143, 0, 0.017), ring(1.661, 0.1, 0.12, 0, 0.005)], 34), 2 + LITE);
    add(loft([[-0.1, 0.0], [-0.085, 0.012], [-0.05, 0.016], [0, 0.0175], [0.05, 0.016], [0.09, 0.012], [0.108, 0.0]].map(([z, a]) => ({ x: 0, y: 1.655 + 0.108 * Math.sqrt(Math.max(0, 1 - (z / 0.122) ** 2)), z: z + 0.004, a, b: a * 0.8 })), 12, { axis: 'z' }), 2 + LITE);
  }

  // sleeves with a band and a cuff, gloves, trousers that fall straight, boots with a sole
  for (const s of [-1, 1]) {
    const bU = s > 0 ? 6 : 3, bF = bU + 1, bH = bU + 2;
    add(ball(s * S0[0], S0[1], S0[2], 0.062, 0.06, 0.063, 20, 14), bU);
    add(loft([[0, .06, .062], [0.25, .06, .062], [0.55, .056, .058], [0.8, .053, .054], [1, .05, .051]].map(([k, a, b]) => onLine(S0, E0, k, a, b, s)), 22), bU);
    add(loft([[0.5, .055, .057], [0.5, .0615, .0635], [0.62, .06, .062], [0.62, .053, .055]].map(([k, a, b]) => onLine(S0, E0, k, a, b, s)), 22), bU + LITE);
    add(ball(s * E0[0], E0[1], E0[2], 0.051, 0.051, 0.052, 18, 12), bF);
    add(loft([[0, .05, .051], [0.25, .051, .052], [0.6, .046, .047], [0.84, .042, .043]].map(([k, a, b]) => onLine(E0, W0, k, a, b, s)), 22), bF);
    add(loft([[0.8, .038, .039], [0.8, .046, .047], [0.93, .045, .046], [0.93, .03, .031]].map(([k, a, b]) => onLine(E0, W0, k, a, b, s)), 22), bF + DARK);
    add(loft([[0.9, .028, .029], [1, .027, .026]].map(([k, a, b]) => onLine(E0, W0, k, a, b, s)), 16), bF + DARK);
    add(ball(s * W0[0], W0[1], W0[2], 0.029, 0.029, 0.025, 14, 8), bH + DARK);
    const hand = [[0.0, .028, .023], [0.2, .037, .022], [0.42, .043, .019], [0.65, .041, .018], [0.85, .032, .015], [1.0, .019, .01]].map(([k, a, b]) => ring(W0[1] - k * 0.165, a, b, s * W0[0], W0[2] + 0.002 + (k > 0.6 ? 0.004 : 0), 2.4));
    hand.push(ring(W0[1] - 0.178, 0, 0, s * W0[0], W0[2] + 0.006));
    add(loft(hand, 16), bH + DARK);
    add(ball(s * (W0[0] - 0.036), W0[1] - 0.05, W0[2] + 0.014, 0.014, 0.03, 0.015, 10, 8), bH + DARK);
    if (s > 0) add(loft([ring(W0[1] - 0.09, 0.0058, 0.0058, W0[0], W0[2] + 0.005), ring(W0[1] - 0.19, 0.0058, 0.0058, W0[0], W0[2] + 0.005), ring(W0[1] - 0.201, 0.0032, 0.0032, W0[0], W0[2] + 0.005), ring(W0[1] - 0.205, 0, 0, W0[0], W0[2] + 0.005)], 8), bH + LITE);   // the stylus, on the hand's axis so the IK lands its tip

    add(loft([[0.94, .08, .092, .088, 0], [0.86, .084, .094, .092, 0], [0.7, .077, .084, .096, 0.002], [0.5, .068, .074, .1, 0.006], [0.3, .064, .07, .102, 0.002], [0.15, .064, .071, .103, 0.002], [0.115, .066, .074, .103, 0.004], [0.112, .05, .056, .103, 0.004]].map(([y, a, b, x, z]) => ring(y, a, b, s * x, z, 2.3)), 24), 0 + DARK);
    add(loft([ring(0.2, .047, .052, s * 0.103, 0), ring(0.1, .05, .058, s * 0.103, 0), ring(0.06, .046, .055, s * 0.103, 0)], 18), 0 + INKY);
    const foot = [[-0.088, 0, 0, 0.05], [-0.08, 0.034, 0.036, 0.055], [-0.04, 0.047, 0.05, 0.068], [0.02, 0.05, 0.046, 0.066], [0.09, 0.054, 0.036, 0.055], [0.15, 0.053, 0.031, 0.05], [0.2, 0.043, 0.026, 0.045], [0.228, 0, 0, 0.038]];
    add(loft(foot.map(([z, a, b, cy]) => ({ x: s * (0.103 + 0.05 * (z + 0.08)), y: cy, z, a, b, n: 2.6 })), 22, { axis: 'z' }), 0 + INKY);
    add(boxPart(THREE, RoundedBox, 0.108, 0.024, 0.325, 0.011, s * 0.111, 0.013, 0.07, 0, s * 0.05, 0, 3), 0 + INKY);
  }
  const bodyGeo = pack(THREE, parts, true);

  /* ───── the body shader: red light — a fresnel rim, an inner gradient brightest at the head ───── */
  const uBones = { value: Array.from({ length: BONES }, () => new M4()) };
  const U = { glow: { value: 0 }, flare: { value: 0 }, surge: { value: -1 } };
  const bodyVS = /* glsl */`
    attribute float aBone;
    uniform mat4 uBones[${BONES}];
    varying vec3 vN; varying vec3 vNl; varying vec3 vW; varying float vH; varying float vT;
    ${FOG_V}
    void main() {
      vT = aBone - floor(aBone + 0.5);
      mat4 B = uBones[int(aBone + 0.5)];
      vec4 p = B * vec4(position, 1.0);
      vNl = mat3(B) * normal;                       // normal in the figure's own frame (for the lamp)
      vN = mat3(modelMatrix) * vNl;                 // normal in world space (for the rim)
      vec4 wp = modelMatrix * p;
      vW = wp.xyz; vH = p.y;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`;
  const bodyMat = shader(bodyVS, /* glsl */`
    uniform vec3 uCol; uniform vec3 uDeep; uniform vec3 uHot;
    uniform float uGlow; uniform float uFlare; uniform float uSurge;
    varying vec3 vN; varying vec3 vNl; varying vec3 vW; varying float vH; varying float vT;
    ${FOG_F}
    void main() {
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vW);
      float nv = clamp(dot(N, V), 0.0, 1.0);
      float h = clamp(vH / ${HUMAN_H.toFixed(2)}, 0.0, 1.0);
      float top = smoothstep(0.05, 1.0, h);                                     // inner gradient: brightest at the head
      float rim = pow(1.0 - nv, 1.7);
      float ndl = clamp(dot(normalize(vNl), normalize(vec3(0.0, 0.88, 0.48))), 0.0, 1.0);   // a lamp above, a little in front of him
      float k = 0.4 + 0.6 * uGlow;
      float form = mix(0.8, 0.42 + 0.58 * ndl, smoothstep(0.4, 0.7, h));
      vec3 col = mix(uDeep, uCol, top) * form * (0.6 + 0.4 * top) * k * 1.15;
      float lite = step(0.15, vT) * step(vT, 0.25);
      float tone = vT < 0.05 ? 1.0 : vT < 0.15 ? 0.56 : vT < 0.25 ? 1.12 : 0.24;    // jacket · trousers · helmet and bands · boots, glasses
      float shape = 0.62 + 0.55 * clamp(dot(normalize(vNl), normalize(vec3(-0.45, 0.62, 0.64))), 0.0, 1.0);   // a second, softer light, so that folds and edges read
      col = col * tone * mix(1.0, shape, 0.85) + uHot * lite * (0.2 + 0.24 * shape);
      col += uHot * rim * (0.3 + 0.9 * uGlow) * (0.6 + 0.4 * top) * (tone < 0.3 ? 0.45 : 0.8);
      float wv = exp(-pow((h - uSurge) * 6.5, 2.0)) * step(0.0, uSurge);
      col += uHot * wv * 0.5 + uCol * uFlare * 0.3;
      col = min(col, vec3(1.0));
      gl_FragColor = vec4(col, 1.0);
      ${FOG_FX}
    }`, { uBones, uCol: { value: RED }, uDeep: { value: DEEP }, uHot: { value: HOT }, uGlow: U.glow, uFlare: U.flare, uSurge: U.surge });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.frustumCulled = false; body.name = 'engineer';
  // the shadow bends with the body
  body.castShadow = true;
  body.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  body.customDepthMaterial.onBeforeCompile = sh => {
    sh.uniforms.uBones = uBones;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBone; uniform mat4 uBones[' + BONES + '];').replace('#include <begin_vertex>', 'vec3 transformed = (uBones[int(aBone + 0.5)] * vec4(position, 1.0)).xyz;');
  };
  group.add(body);
  const A = { halo: { value: 0 }, beam: { value: 0 }, floor: { value: 0 }, ring: { value: 1 }, pulse: { value: -1 }, time: { value: 0 }, motes: { value: 0 } };

  /* ───── light: halo behind him, a top-light beam, dust, the ring and the pulse on the floor ───── */
  const billboard = /* glsl */`
    uniform vec3 uCenter; uniform vec2 uSize; uniform float uBack;
    varying vec2 vUv;
    ${FOG_V}
    void main() {
      vUv = uv;
      vec3 c = (modelMatrix * vec4(uCenter, 1.0)).xyz;
      c += normalize(c - cameraPosition) * uBack;                 // behind him along the line of sight, whichever way the camera comes from
      vec4 mvPosition = viewMatrix * vec4(c, 1.0);
      mvPosition.xy += position.xy * uSize;
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`;
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shader(billboard, /* glsl */`
    uniform vec3 uCol; uniform float uA;
    varying vec2 vUv;
    ${FOG_F}
    void main() {
      vec2 q = vUv * 2.0 - 1.0;
      float r = length(q);
      float wide = pow(max(1.0 - r, 0.0), 2.1) * (0.55 + 0.45 * smoothstep(-1.0, 0.7, q.y));
      float near = pow(max(1.0 - length(vec2(q.x * 2.9, q.y * 1.55)), 0.0), 2.4);       // a tight lobe hugging his silhouette
      gl_FragColor = vec4(min(uCol, vec3(1.0)), (wide * 0.55 + near * 1.15) * uA);
      ${FOG_FX}
    }`, { uCenter: { value: new V3(0, 1.0, 0) }, uBack: { value: 0.5 }, uSize: { value: new THREE.Vector2(3.1, 3.7) }, uCol: { value: RED }, uA: A.halo }, ADD));
  halo.frustumCulled = false; halo.name = 'halo';
  group.add(halo);

  // the beam: a camera-facing gradient quad hinged on the vertical axis (a cylinder billboard), narrow at the lamp, wide at the floor
  const BEAM_TOP = 3.75;
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shader(/* glsl */`
    uniform vec3 uCenter; uniform float uTop; uniform vec2 uHalf; uniform float uBack;
    varying vec2 vUv;
    ${FOG_V}
    void main() {
      vUv = uv;
      vec3 c = (modelMatrix * vec4(uCenter, 1.0)).xyz;
      vec3 toCam = cameraPosition - c; toCam.y = 0.0;
      toCam += vec3(1e-5, 0.0, 0.0);
      c -= normalize(toCam) * uBack;                              // the plane sits behind his body, along the line of sight
      vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
      vec3 w = c + right * (uv.x - 0.5) * 2.0 * uHalf.x + vec3(0.0, uv.y * uTop, 0.0);
      vec4 mvPosition = viewMatrix * vec4(w, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`, /* glsl */`
    uniform sampler2D uFade; uniform vec3 uCol; uniform float uA; uniform vec2 uHalf;
    varying vec2 vUv;
    ${FOG_F}
    void main() {
      float x = (vUv.x * 2.0 - 1.0) * uHalf.x / mix(uHalf.x, uHalf.y, vUv.y);          // the cone is cut in the fragment: a rectangle interpolates cleanly
      float edge = pow(max(1.0 - x * x, 0.0), 1.7);
      float vy = texture2D(uFade, vec2(0.5, vUv.y)).a;
      float a = (0.16 + 0.84 * pow(vy, 1.1)) * edge * smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.93, vUv.y);
      gl_FragColor = vec4(min(uCol, vec3(1.0)), a * uA);
      ${FOG_FX}
    }`, { uCenter: { value: new V3(0, 0, 0) }, uBack: { value: 0.24 }, uTop: { value: BEAM_TOP }, uHalf: { value: new THREE.Vector2(1.0, 0.2) }, uFade: { value: fadeTex }, uCol: { value: RED }, uA: A.beam }, ADD));
  beam.frustumCulled = false; beam.name = 'beam';
  group.add(beam);

  // dust: tiny camera-facing quads, one InstancedMesh; the drift is computed in the vertex shader (nothing to upload per frame)
  const NM = 30;
  const mg = new THREE.PlaneGeometry(1, 1);
  const seeds = new Float32Array(NM * 4);
  const motes = new THREE.InstancedMesh(mg, shader(/* glsl */`
    attribute vec4 aSeed;
    uniform float uTime; uniform float uTop;
    varying vec2 vUv; varying float vA;
    ${FOG_V}
    void main() {
      vUv = uv;
      vec3 p = instanceMatrix[3].xyz;
      float H = uTop - 0.45;
      p.y = 0.2 + mod(p.y - 0.2 - uTime * aSeed.y, H);
      p.x += 0.07 * sin(uTime * 0.55 * aSeed.w + aSeed.x * 17.0);
      p.z += 0.07 * cos(uTime * 0.43 * aSeed.w + aSeed.x * 11.0);
      float t = (p.y - 0.2) / H;
      float hw = mix(0.95, 0.2, t);
      float inBeam = 1.0 - smoothstep(0.55, 1.0, abs(p.x) / hw);
      vA = inBeam * smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.82, t) * (0.55 + 0.45 * sin(uTime * (0.8 + aSeed.w) + aSeed.x * 40.0));
      vec4 mvPosition = viewMatrix * (modelMatrix * vec4(p, 1.0));
      mvPosition.xy += position.xy * aSeed.z;
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`, /* glsl */`
    uniform sampler2D uMap; uniform vec3 uCol; uniform float uA;
    varying vec2 vUv; varying float vA;
    ${FOG_F}
    void main() {
      float a = texture2D(uMap, vUv).a * vA * uA;
      gl_FragColor = vec4(min(uCol, vec3(1.0)), a);
      ${FOG_FX}
    }`, { uTime: A.time, uTop: { value: BEAM_TOP }, uMap: { value: glowTex }, uCol: { value: new Col(0xff5a66) }, uA: A.motes }, ADD), NM);
  {
    const m = new M4();
    for (let k = 0; k < NM; k++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.55;
      m.makeTranslation(Math.cos(a) * r, 0.25 + Math.random() * (BEAM_TOP - 0.7), 0.12 + Math.sin(a) * r * 0.55);
      motes.setMatrixAt(k, m);
      seeds[k * 4] = Math.random(); seeds[k * 4 + 1] = 0.045 + Math.random() * 0.075; seeds[k * 4 + 2] = 0.02 + Math.random() * 0.032; seeds[k * 4 + 3] = 0.5 + Math.random();
    }
    mg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  }
  motes.frustumCulled = false; motes.name = 'dust';
  group.add(motes);

  // the floor: a thin ring, a soft pool, and the pulse that leaves when the signature is done — one analytic quad
  const RING_R = 1.2;
  const floorQ = new THREE.PlaneGeometry(10, 10); floorQ.rotateX(-PI / 2);
  const floorM = new THREE.Mesh(floorQ, shader(/* glsl */`
    varying vec2 vP;
    ${FOG_V}
    void main() {
      vP = position.xz;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`, /* glsl */`
    uniform vec3 uCol; uniform vec3 uHot; uniform float uA; uniform float uRing; uniform float uPulse;
    varying vec2 vP;
    ${FOG_F}
    void main() {
      float r = length(vP);
      float px = fwidth(r) * 1.2 + 1e-4;
      float d = abs(r - ${RING_R.toFixed(2)});
      float core = 1.0 - smoothstep(0.006, 0.006 + px, d);
      float ring = core * 0.8 + exp(-d * d / 0.0016) * 0.26;
      float pool = exp(-r * r / 0.62) * 0.34 + smoothstep(${RING_R.toFixed(2)}, 0.0, r) * 0.07;
      float pulse = 0.0;
      if (uPulse >= 0.0) {
        float pr = ${RING_R.toFixed(2)} + uPulse * 3.3;
        float pd = abs(r - pr);
        float pw = mix(0.085, 0.03, uPulse);
        pulse = (exp(-pd * pd / (pw * pw)) * 0.95 + (1.0 - smoothstep(0.0, pr, r)) * 0.0) * pow(1.0 - uPulse, 1.3);
        pulse += smoothstep(pr, pr - 0.6, r) * smoothstep(0.0, 0.5, uPulse) * (1.0 - uPulse) * 0.1;
      }
      float a = (ring * uRing + pool) * uA + pulse * uA;
      vec3 c = mix(uCol, uHot, clamp(ring * 0.6 + pulse, 0.0, 1.0));
      gl_FragColor = vec4(min(c, vec3(1.0)), clamp(a, 0.0, 1.0));
      ${FOG_FX}
    }`, { uCol: { value: RED }, uHot: { value: HOT }, uA: A.floor, uRing: A.ring, uPulse: A.pulse }, Object.assign({ extensions: { derivatives: true } }, ADD)));
  floorM.position.y = 0.012; floorM.frustumCulled = false; floorM.name = 'floor-ring';
  group.add(floorM);

  /* ───── the console: a white pedestal, a graphite plinth, a tilted slab, a glass tablet that glows red ───── */
  {
    const col = loft([ring(0.026, 0.055, 0.05, 0.505, 0.435, 2.6), ring(0.09, 0.046, 0.042, 0.505, 0.435, 2.5), ring(0.45, 0.04, 0.036, 0.505, 0.435, 2.4), ring(0.78, 0.046, 0.04, 0.505, 0.435, 2.4), ring(0.84, 0.05, 0.044, 0.505, 0.435, 2.4), ring(0.86, 0, 0, 0.505, 0.435)], 28);
    const shell = [col, boxPart(THREE, RoundedBox, 0.44, 0.045, 0.32, 0.02, TAB[0], TAB[1], TAB[2], TH, 0, 0, 4)];
    const g1 = new THREE.Mesh(pack(THREE, shell), mats.shell); g1.name = 'console'; group.add(g1);
    const plinth = loft([ring(0.0, 0, 0, 0.505, 0.435), ring(0.0, 0.15, 0.15, 0.505, 0.435), ring(0.004, 0.17, 0.17, 0.505, 0.435), ring(0.022, 0.17, 0.17, 0.505, 0.435), ring(0.03, 0.15, 0.15, 0.505, 0.435), ring(0.03, 0, 0, 0.505, 0.435)], 40);
    const dark = [plinth, boxPart(THREE, RoundedBox, 0.365, 0.012, 0.262, 0.012, TAB[0] + NRM[0] * 0.0285, TAB[1] + NRM[1] * 0.0285, TAB[2] + NRM[2] * 0.0285, TH, 0, 0, 3)];
    const g2 = new THREE.Mesh(pack(THREE, dark), mats.graphite); g2.name = 'console-frame'; group.add(g2);
  }
  // the signature, baked once as a coverage mask (alpha); the shader reveals it left to right behind the pen
  const sigTex = (() => {
    const W = 256, H = 176, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#fff'; g.lineWidth = 9;
    g.beginPath();
    for (let k = 0; k <= 200; k++) { const x = SIG.x0 + (SIG.x1 - SIG.x0) * k / 200; const X = x * W, Y = (1 - sigY(x)) * H; if (k) g.lineTo(X, Y); else g.moveTo(X, Y); }
    g.stroke();
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  })();
  const sheetVS = /* glsl */`
    varying vec2 vUv;
    ${FOG_V}
    void main() {
      vUv = uv;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`;
  const sheetFS = /* glsl */`
    uniform sampler2D uSig; uniform vec3 uCol; uniform vec3 uHot;
    uniform vec2 uQuad; uniform vec2 uSheet;
    uniform float uReveal; uniform vec2 uPen; uniform float uPenA; uniform float uLevel; uniform float uEdge; uniform float uA;
    varying vec2 vUv;
    ${FOG_F}
    void main() {
      vec2 w = (vUv - 0.5) * uQuad;                 // metres from the sheet centre
      vec2 q = abs(w) - uSheet * 0.5 + 0.012;
      float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.012;
      float px = fwidth(sd) + 1e-5;
      float inside = 1.0 - smoothstep(-px, px, sd);
      vec2 s = w / uSheet + 0.5;                    // uv on the sheet itself
      // dim form: a header, three lines of text
      float txt = 0.0;
      txt += step(abs(s.y - 0.86), 0.022) * step(0.12, s.x) * step(s.x, 0.46);
      txt += step(abs(s.y - 0.73), 0.012) * step(0.12, s.x) * step(s.x, 0.86);
      txt += step(abs(s.y - 0.65), 0.012) * step(0.12, s.x) * step(s.x, 0.78);
      txt += step(abs(s.y - 0.57), 0.012) * step(0.12, s.x) * step(s.x, 0.84);
      txt += step(abs(s.y - 0.16), 0.006) * step(0.14, s.x) * step(s.x, 0.86);
      vec3 col = uCol * (0.1 + 0.06 * s.y) * uLevel + uCol * txt * 0.2 * uLevel;
      float sg = texture2D(uSig, s).a * smoothstep(uReveal + 0.012, uReveal - 0.02, s.x);
      col += uHot * sg * 1.1;
      vec2 dp = (s - uPen) * uSheet;
      col += uHot * uPenA * exp(-dot(dp, dp) / 0.00018);
      col += uHot * uEdge * smoothstep(-0.02, 0.0, sd) * (1.0 - smoothstep(0.0, px * 1.2, sd));
      float spill = exp(-max(sd, 0.0) / 0.035) * 0.34 * uLevel;
      col = mix(uCol * spill, col, inside);
      float a = max(inside, spill * 0.9) * uA;
      gl_FragColor = vec4(min(col, vec3(1.0)), a);
      ${FOG_FX}
    }`;
  const sheetU = (quad, o) => Object.assign({ uSig: { value: sigTex }, uCol: { value: RED }, uHot: { value: HOT }, uQuad: { value: new THREE.Vector2(quad[0], quad[1]) }, uSheet: { value: new THREE.Vector2(SHEET[0], SHEET[1]) },
    uReveal: { value: 0 }, uPen: { value: new THREE.Vector2(0.5, 0.5) }, uPenA: { value: 0 }, uLevel: { value: 1 }, uEdge: { value: 0 }, uA: { value: 1 } }, o);
  const screenMat = shader(sheetVS, sheetFS, sheetU([0.42, 0.31]), { transparent: true, depthWrite: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.31), screenMat);
  screen.position.set(SCR[0], SCR[1], SCR[2]); screen.rotation.x = TH - PI / 2; screen.name = 'tablet';
  group.add(screen);
  const docMat = shader(sheetVS, sheetFS, sheetU([0.31 + 0.1, 0.215 + 0.1], { uReveal: { value: 2 }, uEdge: { value: 1 }, uLevel: { value: 1.7 } }), Object.assign({ side: THREE.DoubleSide }, ADD));
  const doc = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 0.315), docMat);
  doc.visible = false; doc.frustumCulled = false; doc.name = 'approval';
  group.add(doc);
  const uScreen = screenMat.uniforms, uDoc = docMat.uniforms;

  /* ───── animation ───── */
  const ONE = new V3(1, 1, 1);
  const tv = new V3(), tv2 = new V3(), pos = new V3(), sc = new V3(), Sh = new V3(), Sr = new V3(), El = new V3(), Wr = new V3(), pole = new V3(0.55, -0.7, -0.45).normalize();
  const d1 = new V3(), d2 = new V3(), d3 = new V3(), tip = new V3();
  const qT = new QT(), qH = new QT(), qa = new QT(), qI = new QT(), eul = new EU(), Mt = new M4(), Mr = new M4(), Ms = new M4(), Th = new M4();
  const PIV_T = new V3(0, 0.88, 0), PIV_B = new V3(0, 1.25, 0), PIV_H = new V3(0, 1.45, 0.004);
  const restS = [new V3(-S0[0], S0[1], S0[2]), new V3(S0[0], S0[1], S0[2])];
  const restE = [new V3(-E0[0], E0[1], E0[2]), new V3(E0[0], E0[1], E0[2])];
  const restW = [new V3(-W0[0], W0[1], W0[2]), new V3(W0[0], W0[1], W0[2])];
  const restU = [restE[0].clone().sub(restS[0]), restE[1].clone().sub(restS[1])];
  const restF = [restW[0].clone().sub(restE[0]), restW[1].clone().sub(restE[1])];
  const L1 = restU[1].length(), L2 = restF[1].length();
  for (let s = 0; s < 2; s++) { restU[s].normalize(); restF[s].normalize(); }
  const DOWN = new V3(0, -1, 0);
  const PEN = new V3(0.06, -0.97, 0.22).normalize();            // stylus direction, wrist → tip
  const HLEN = 0.205;                                           // wrist → stylus tip

  // pen-tip keyframes in tablet space [t, u, v, h]: u along the screen, v up the screen (toward him), h above the glass
  const pu0 = (SIG.x0 - 0.5) * SHEET[0], pv0 = (sigY(SIG.x0) - 0.5) * SHEET[1], pu1 = (SIG.x1 - 0.5) * SHEET[0], pv1 = (sigY(SIG.x1) - 0.5) * SHEET[1];
  const KEYS = [
    0.00, pu0 - 0.006, pv0 + 0.012, 0.115,
    T_W0, pu0, pv0, -0.002,
    T_W1, pu1, pv1, -0.002,
    3.14, pu1 + 0.008, pv1 + 0.004, 0.07,
    3.80, pu1 + 0.03, 0.0, 0.17,
    4.50, 0.01, -0.02, 0.215,
    5.00, pu0 - 0.006, pv0 + 0.012, 0.115,
  ];
  const P = { pu: 0, pv: 0, ph: 0, sx: 0 };
  function pen(u) {
    if (u >= T_W0 && u <= T_W1) {
      const p = (u - T_W0) / (T_W1 - T_W0), s = clamp(p + 0.012 * Math.sin(p * 38));
      P.sx = SIG.x0 + (SIG.x1 - SIG.x0) * s; P.pu = (P.sx - 0.5) * SHEET[0]; P.pv = (sigY(P.sx) - 0.5) * SHEET[1]; P.ph = -0.002 + 0.0015 * Math.sin(p * 60);
      return;
    }
    let k = 0;
    while (k < KEYS.length / 4 - 2 && KEYS[(k + 1) * 4] <= u) k++;
    const a = k * 4, b = a + 4, e = sm(clamp((u - KEYS[a]) / (KEYS[b] - KEYS[a])));
    P.pu = mix(KEYS[a + 1], KEYS[b + 1], e); P.pv = mix(KEYS[a + 2], KEYS[b + 2], e); P.ph = mix(KEYS[a + 3], KEYS[b + 3], e);
    P.sx = u < T_W0 ? SIG.x0 : SIG.x1;
  }

  // bone = T(at) · R(restDir → dir) · T(−rest): a rigid piece pivoting about its joint
  function setBone(idx, rest, restDir, at, dir) {
    qa.setFromUnitVectors(restDir, dir);
    tv.copy(rest).applyQuaternion(qa);
    uBones.value[idx].makeRotationFromQuaternion(qa).setPosition(at.x - tv.x, at.y - tv.y, at.z - tv.z);
  }

  function update(t, dt, focus = 1, dark = 1) {
    const f = clamp(focus), dk = sstep(0.05, 0.6, clamp(dark));
    const u = ((t % T_LOOP) + T_LOOP) % T_LOOP;
    const ready = u < 4.2 ? 1 - sstep(3.0, 3.6, u) : sstep(4.2, 5.0, u);            // leaning in to sign
    const watch = sstep(3.25, 3.7, u) * (1 - sstep(4.35, 4.95, u));                  // looking after the approval as it leaves
    const br = 0.5 + 0.5 * Math.sin(t * 1.55);

    // light: everything additive is carried by alpha and switched off when it cannot be seen
    const pq = u >= T_PULSE && u <= T_PULSE + T_PULSE_LEN ? (u - T_PULSE) / T_PULSE_LEN : -1;
    const flare = pq >= 0 ? Math.exp(-pq * 4.5) : 0;
    U.glow.value = f; U.flare.value = flare * f;
    U.surge.value = pq >= 0 && pq < 0.62 ? -0.05 + (pq / 0.62) * 1.2 : -1;
    A.time.value = t;
    A.halo.value = 0.62 * Math.pow(f, 1.25) * dk * (1 + 0.22 * flare) * (0.94 + 0.06 * Math.sin(t * 1.7));
    A.beam.value = 0.65 * Math.pow(f, 1.4) * dk * (1 + 0.25 * flare);
    A.motes.value = A.beam.value * 1.6;
    A.floor.value = (0.55 + 0.45 * f) * dk;
    A.ring.value = 0.8 + 0.2 * Math.sin(t * 1.7);
    A.pulse.value = pq;
    halo.visible = A.halo.value > 0.004; beam.visible = A.beam.value > 0.004; motes.visible = A.motes.value > 0.004; floorM.visible = A.floor.value > 0.004;

    pen(u);
    if (group.userData.rest === true) {                 // debug: freeze the bind pose
      for (let k = 0; k < BONES; k++) uBones.value[k].identity();
    } else {
      // torso: rotate about the waist, breathe about the chest
      const lean = 0.02 + 0.1 * ready;
      qT.setFromEuler(eul.set(lean + 0.004 * br, 0.03 * ready + 0.01 * Math.sin(t * 0.4), 0.006 * Math.sin(t * 0.55), 'YXZ'));
      tv.copy(PIV_T).applyQuaternion(qT); pos.copy(PIV_T).sub(tv);
      Mr.compose(pos, qT, ONE);
      sc.set(1 + 0.012 * br, 1 + 0.005 * br, 1 + 0.016 * br);
      tv.copy(PIV_B).multiply(sc); pos.copy(PIV_B).sub(tv);
      Ms.compose(pos, qI, sc);
      Mt.multiplyMatrices(Mr, Ms);
      uBones.value[1].copy(Mt);

      // head: looks down at the tablet while signing, then follows the approval to the right
      qH.setFromEuler(eul.set(0.3 * ready * (1 - 0.85 * watch) - 0.02 + 0.015 * Math.sin(t * 0.8), 0.1 * ready + 0.42 * watch, 0.02 * watch, 'YXZ'));
      tv.copy(PIV_H).applyQuaternion(qH); pos.copy(PIV_H).sub(tv);
      Th.compose(pos, qH, ONE);
      uBones.value[2].multiplyMatrices(Mt, Th);

      // the signing arm: two-bone IK, shoulder → wrist, so the stylus lands on the pen path
      Sh.copy(restS[1]).applyMatrix4(Mt);
      tip.set(SCR[0] + P.pu + UPS[0] * P.pv + NRM[0] * P.ph, SCR[1] + UPS[1] * P.pv + NRM[1] * P.ph, SCR[2] + UPS[2] * P.pv + NRM[2] * P.ph);
      Wr.copy(tip).addScaledVector(PEN, -HLEN);
      tv.subVectors(Wr, Sh);
      let dist = tv.length(); tv.multiplyScalar(1 / (dist || 1));
      dist = clamp(dist, Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-3);
      const cA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1), sA = Math.sqrt(1 - cA * cA);
      tv2.copy(pole).addScaledVector(tv, -pole.dot(tv));
      if (tv2.lengthSq() < 1e-6) tv2.set(0, -1, 0);
      tv2.normalize();
      El.copy(Sh).addScaledVector(tv, L1 * cA).addScaledVector(tv2, L1 * sA);
      Wr.copy(Sh).addScaledVector(tv, dist);
      d1.subVectors(El, Sh).normalize(); d2.subVectors(Wr, El).normalize();
      setBone(6, restS[1], restU[1], Sh, d1);
      setBone(7, restE[1], restF[1], El, d2);
      setBone(8, restW[1], DOWN, Wr, PEN);

      // the other arm hangs, bends a little, breathes
      Sr.copy(restS[0]).applyMatrix4(Mt);
      eul.set(0.04 * Math.sin(t * 1.1) - 0.04 * ready, 0, -0.07 - 0.012 * br, 'XYZ'); qa.setFromEuler(eul);
      d1.copy(restU[0]).applyQuaternion(qa).applyQuaternion(qT).normalize();
      El.copy(Sr).addScaledVector(d1, L1);
      eul.set(-0.3 - 0.03 * Math.sin(t * 1.3 + 1) - 0.1 * ready, 0, -0.07 - 0.012 * br, 'XYZ'); qa.setFromEuler(eul);
      d2.copy(restF[0]).applyQuaternion(qa).applyQuaternion(qT).normalize();
      Wr.copy(El).addScaledVector(d2, L2);
      setBone(3, restS[0], restU[0], Sr, d1);
      setBone(4, restE[0], restF[0], El, d2);
      d3.set(d2.x, d2.y + 0.05, d2.z + 0.2).normalize();
      setBone(5, restW[0], DOWN, Wr, d3);
    }

    // the tablet: the page is signed behind the pen, flashes, clears once the sheet has lifted off
    const sigOn = u >= T_W0 && u < 3.3;
    uScreen.uReveal.value = sigOn ? P.sx + 0.012 : -1;
    uScreen.uPen.value.set(0.5 + P.pu / SHEET[0], 0.5 + P.pv / SHEET[1]);
    uScreen.uPenA.value = (1 - sstep(0.004, 0.05, P.ph)) * (u < 3.3 ? 0.95 : 0.4);
    uScreen.uLevel.value = (0.78 + 0.22 * f) * (1 + 0.6 * Math.exp(-Math.max(0, u - T_W1) * 6) * sstep(T_W1 - 0.05, T_W1 + 0.1, u));

    // the sheet lifts off, turns to the lens and leaves to the right
    const lift = sstep(3.22, 3.78, u), fly = u > 3.78 ? clamp((u - 3.78) / 0.95) : 0;
    doc.visible = u > 3.2 && u < 4.76;
    if (doc.visible) {
      const ff = fly * fly * (1.6 - 0.6 * fly), arc = Math.sin(fly * PI) * 0.16;
      doc.position.set(mix(SCR[0], 0.45, lift) + ff * 3.6, mix(SCR[1], 1.2, lift) + ff * 0.5 + arc, mix(SCR[2], 0.52, lift) - ff * 0.2);
      doc.rotation.set(mix(TH - PI / 2, -0.08, lift) - 0.12 * ff, -0.5 * ff, -0.35 * ff, 'XYZ');
      const s = mix(1.0, 1.1, lift) * (1 - 0.6 * ff);
      doc.scale.set(s, s, 1);
      uDoc.uA.value = (1 - sstep(0.55, 1, fly)) * sstep(3.2, 3.32, u);
    }
  }

  return { group, update };
}

/* ═════════════════════════════ THE TRUCK ═════════════════════════════ */
// An autonomous cab-over e-tractor with a box trailer, driving toward −x. Origin on the ground, centred on the combination.
// A 16.5 m rig at miniature scale (1 unit ≈ 3.06 m): 5.4 long, 1.31 tall, 0.84 wide.
//   cab        x −2.70 … −1.95      steer axle  −2.40   (under the front of the cab)
//   open gap   x −1.95 … −1.75      drive axle  −1.40   (one axle, under the fifth wheel just behind the cab)
//   trailer    x −1.75 …  2.70      tandem       1.08 / 1.51   (centred a third of the trailer's length from its tail)
// 4 axles, a single wide tyre per side, 8 wheels in one InstancedMesh (two material groups).

const WR = 0.165, WW = 0.08, WZ = 0.345;                          // wheel radius, tyre width, half-track
const AXLE_X = [-2.4, -1.4, 1.08, 1.51];
const WHEELS = [];
for (const x of AXLE_X) for (const s of [-1, 1]) WHEELS.push([x, s * WZ]);
const DECK = 0.39, TOP = 1.31, HW = 0.42;                          // trailer deck height, box top, half width
const CAB_X0 = -2.7, CAB_X1 = -1.95, CAB_Y0 = 0.38, CAB_Y1 = 1.31;
const TR_X0 = -1.75, TR_X1 = 2.7;
const CABP = { nose: 0.56, rake: 1.7, crest: -2.03, nF: 5, nR: 6.5 };

// rows of points (a row of [x,y,z] points, or one bare [x,y,z] pole) → a closed tube, indexed
function gridPart(rows) {
  const p = [], ix = [], first = [], pole = [];
  let seg = 0;
  for (const r of rows) {
    first.push(p.length / 3); pole.push(typeof r[0] === 'number');
    if (pole[pole.length - 1]) p.push(r[0], r[1], r[2]); else { seg = r.length; for (const v of r) p.push(v[0], v[1], v[2]); }
  }
  const v = (r, j) => (pole[r] ? first[r] : first[r] + (j % seg));
  for (let r = 0; r < rows.length - 1; r++) for (let j = 0; j < seg; j++) {
    const a = v(r, j), b = v(r, j + 1), c = v(r + 1, j), d = v(r + 1, j + 1);
    if (a !== b) ix.push(a, c, b);
    if (c !== d) ix.push(b, c, d);
  }
  return { p, i: ix };
}
// a plain box with hard edges, for small details (12 triangles); optional yaw about y and roll about z
function flatBox(w, h, d, x, y, z, ry = 0, rz = 0) {
  const hx = w / 2, hy = h / 2, hz = d / 2, p = [], n = [], i = [];
  const faces = [[[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]], [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
    [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]], [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]], [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]];
  const cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const rot = (v) => { const X = v[0] * cz - v[1] * sz, Y = v[0] * sz + v[1] * cz, Z = v[2]; return [X * cy + Z * sy, Y, -X * sy + Z * cy]; };
  for (const [nn, cs] of faces) {
    const b = p.length / 3, rn = rot(nn);
    for (const c of cs) { const r = rot([c[0] * hx, c[1] * hy, c[2] * hz]); p.push(r[0] + x, r[1] + y, r[2] + z); n.push(rn[0], rn[1], rn[2]); }
    i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { p, n, i };
}

// ── the cab: horizontal slices, stacked. Plan view is a rounded rectangle (rounder at the nose), the front rakes back as one convex sweep to a crest.
function cabAt(y) {
  const t = clamp((y - CABP.nose) / (CAB_Y1 - CABP.nose));
  const xf = CAB_X0 + (CABP.crest - CAB_X0) * Math.pow(t, CABP.rake);
  const rt = 0.07, d = Math.max(0, y - (CAB_Y1 - rt));
  const xr = CAB_X1 - (rt - Math.sqrt(Math.max(0, rt * rt - d * d)));
  const hw = HW - 0.006 - 0.022 * sm(clamp((y - 0.95) / 0.36));
  return { xf, xr, hw };
}
function cabRing(y, inset = 0, off = 0) {
  const c = cabAt(y);
  return { x: (c.xf + c.xr) / 2, y, a: Math.max(0.002, (c.xr - c.xf) / 2 - inset + off), b: c.hw - inset + off };
}
function cabPoint(R, phi) {             // phi = π is the nose
  const c = Math.cos(phi), s = Math.sin(phi), e = 2 / (c < 0 ? CABP.nF : CABP.nR);
  return [R.x + Math.sign(c) * Math.pow(Math.abs(c), e) * R.a, R.y, Math.sign(s) * Math.pow(Math.abs(s), e) * R.b];
}
const cabRow = (y, inset, off, seg) => { const R = cabRing(y, inset, off), r = []; for (let j = 0; j < seg; j++) r.push(cabPoint(R, (j / seg) * TAU)); return r; };
function cabShell(seg) {
  const rows = [], Rb = 0.04, c0 = cabAt(CAB_Y0);
  rows.push([(c0.xf + c0.xr) / 2, CAB_Y0, 0]);
  for (const psi of [0, 0.4, 0.8, 1.2, PI / 2]) rows.push(cabRow(CAB_Y0 + Rb * (1 - Math.cos(psi)), Rb * (1 - Math.sin(psi)), 0, seg));
  for (let y = CAB_Y0 + Rb + 0.03; y < 1.2; y += 0.035) rows.push(cabRow(y, 0, 0, seg));
  for (let y = 1.2; y < CAB_Y1 - 0.004; y += 0.012) rows.push(cabRow(y, 0, 0, seg));
  rows.push(cabRow(CAB_Y1, 0, 0, seg));
  const top = cabAt(CAB_Y1); rows.push([(top.xf + top.xr) / 2, CAB_Y1 + 0.001, 0]);
  return gridPart(rows);
}

// an open grid of points (rows × columns, no wrap); ref is a point inside the body so the normals face outward
function strip(rows, ref = [-2.25, 0.8, 0]) {
  const p = [], ix = [], w = rows[0].length;
  for (const r of rows) for (const v of r) p.push(v[0], v[1], v[2]);
  for (let k = 0; k < rows.length - 1; k++) for (let i = 0; i < w - 1; i++) { const a = k * w + i; ix.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  return { p, i: ix, ref };
}
// a band riding `off` outside the cab shell around the nose; levels are [y, inset] pairs; psi(y) = how far round the flanks it reaches (rad from the nose)
const cabBand = (levels, psi, samples, off) => strip(levels.map(([y, inset]) => {
  const R = cabRing(y, inset, off), ps = psi(y), r = [];
  for (let i = 0; i <= samples; i++) r.push(cabPoint(R, PI - ps + 2 * ps * i / samples));
  return r;
}));
const lv = (y0, y1, n) => Array.from({ length: n + 1 }, (_, k) => [y0 + (y1 - y0) * k / n, 0]);

// a thin panel with a rounded edge. outline = [[x, y], …] in the xy plane, half thickness r, centred on z = zc
function slab(THREE, outline, r, zc) {
  const pts = outline.slice();
  let area = 0; for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) pts.reverse();
  const n = pts.length, phis = [-PI / 2, 0, PI / 2], F = phis.length - 1;
  const nr = pts.map((_, k) => { const a = pts[(k + n - 1) % n], b = pts[(k + 1) % n], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; return [ty / l, -tx / l]; });
  const p = [], ix = [];
  for (const ph of phis) for (let k = 0; k < n; k++) p.push(pts[k][0] - nr[k][0] * r * (1 - Math.cos(ph)), pts[k][1] - nr[k][1] * r * (1 - Math.cos(ph)), zc + r * Math.sin(ph));
  const id = (row, k) => row * n + (k % n);
  for (let row = 0; row < F; row++) for (let k = 0; k < n; k++) { const a = id(row, k), b = id(row, k + 1), c = id(row + 1, k), d = id(row + 1, k + 1); ix.push(a, b, c, b, d, c); }
  const Q = pts.map((v, k) => new THREE.Vector2(v[0] - nr[k][0] * r, v[1] - nr[k][1] * r));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(Q.slice(), [])) {
    const ar = (Q[b].x - Q[a].x) * (Q[c].y - Q[a].y) - (Q[c].x - Q[a].x) * (Q[b].y - Q[a].y);
    if (ar > 0) ix.push(id(F, a), id(F, b), id(F, c), id(0, a), id(0, c), id(0, b)); else ix.push(id(F, a), id(F, c), id(F, b), id(0, a), id(0, b), id(0, c));
  }
  return { p, i: ix };
}
// outline of a side panel: rounded corners, wheel arches cut into the bottom edge (arches = [[cx, cy, R]] left to right)
function panelOutline(x0, x1, yb, yt, rc, arches) {
  const pts = [], arc = (cx, cy, r, a0, a1, n) => { for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  const foot = arches.length ? arches[0][0] - Math.sqrt(arches[0][2] * arches[0][2] - (yb - arches[0][1]) ** 2) : 1e9;
  if (x0 + rc < foot - 0.004) arc(x0 + rc, yb + rc, rc, PI, 1.5 * PI, 4); else pts.push([x0, yb]);
  for (const [cx, cy, R] of arches) { const dy = yb - cy, dx = Math.sqrt(R * R - dy * dy); arc(cx, cy, R, Math.atan2(dy, -dx), Math.atan2(dy, dx), 14); }
  arc(x1 - rc, yb + rc, rc, 1.5 * PI, 2 * PI, 4); arc(x1 - rc, yt - rc, rc, 0, 0.5 * PI, 4); arc(x0 + rc, yt - rc, rc, 0.5 * PI, PI, 4);
  return pts;
}
// unlit parts carry their own colour (linear): one mesh, one draw call, any number of lights
function packLights(THREE, parts) {
  let nv = 0, ni = 0; for (const q of parts) { nv += q.p.length / 3; ni += q.i.length; }
  const P = new Float32Array(nv * 3), C = new Float32Array(nv * 3), I = new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const q of parts) {
    if (!q.n) finish(q);
    for (let k = 0; k < q.p.length; k++) P[vo * 3 + k] = q.p[k];
    for (let k = 0; k < q.p.length / 3; k++) { C[(vo + k) * 3] = q.col[0]; C[(vo + k) * 3 + 1] = q.col[1]; C[(vo + k) * 3 + 2] = q.col[2]; }
    for (let k = 0; k < q.i.length; k++) I[io + k] = q.i[k] + vo;
    vo += q.p.length / 3; io += q.i.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(I, 1));
  return g;
}

// ── the trailer: one seamless shell, lofted along x; a generously rounded leading edge, a slight boat-tail.
// Rounder above (n 8), squarer below (n 18): the skirts cover the lower edge and close against it.
function trailerShell(seg) {
  const rows = [], rL = 0.13, rT = 0.07, c = (DECK + TOP) / 2;
  const sec = (x, inset) => {
    const t = sm(clamp((x - 2.15) / 0.55));
    const top = TOP - 0.035 * t - inset, bot = DECK + 0.012 * t + inset, hw = HW - 0.035 * t - inset;
    const yc = (top + bot) / 2, a = (top - bot) / 2, row = [];
    for (let j = 0; j < seg; j++) {
      const ph = (j / seg) * TAU, cs = Math.cos(ph), sn = Math.sin(ph), e = 2 / (sn >= 0 ? 8 : 18);
      row.push([x, yc + Math.sign(sn) * Math.pow(Math.abs(sn), e) * a, Math.sign(cs) * Math.pow(Math.abs(cs), e) * hw]);
    }
    return row;
  };
  rows.push([TR_X0, c, 0]);
  for (const psi of [0, 0.26, 0.52, 0.78, 1.05, 1.31, PI / 2]) rows.push(sec(TR_X0 + rL * (1 - Math.cos(psi)), rL * (1 - Math.sin(psi))));
  for (let x = TR_X0 + rL + 0.12; x < TR_X1 - rT - 0.05; x += 0.2) rows.push(sec(x, 0));
  for (const psi of [PI / 2, 1.31, 1.05, 0.78, 0.52, 0.26, 0]) rows.push(sec(TR_X1 - rT * (1 - Math.cos(psi)), rT * (1 - Math.sin(psi))));
  rows.push([TR_X1, c, 0]);
  return gridPart(rows);
}

let truckCache = null;
function truckAssets(THREE) {
  if (truckCache && truckCache.THREE === THREE) return truckCache;
  const shell = [], glass = [], graphite = [], lights = [];
  const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const WHITE = [1, 1, 1], RED = lin(0xe61d32);
  const lit = (q, col) => { q.col = col; lights.push(q); };

  shell.push(cabShell(48));
  shell.push(trailerShell(36));
  // tractor side fairings close the chassis between the axles; the wheels sit in round arches over a dark underbody
  const ARCH = [[AXLE_X[0], WR, 0.2], [AXLE_X[1], WR, 0.2]];
  for (const s of [-1, 1]) {
    shell.push(slab(THREE, panelOutline(-2.61, -1.12, 0.18, 0.41, 0.025, ARCH), 0.012, s * 0.402));
    shell.push(slab(THREE, panelOutline(-1.1, 2.32, 0.17, 0.43, 0.05, []), 0.0125, s * 0.4005));      // full trailer skirt over the upper part of the tandem
  }
  graphite.push(flatBox(1.3, 0.2, 0.6, -1.8, 0.29, 0));                                                 // underbody behind the arches
  // the visor: one black glass field that wraps the flanks and drops over the nose as a windscreen; a flush sensor strip above it
  glass.push(cabBand(lv(0.62, 1.13, 12), (y) => 1.25 + 0.4 * sstep(0.64, 0.8, y), 44, 0.008));
  glass.push(cabBand(lv(1.16, 1.19, 2), () => 1.45, 30, 0.008));
  graphite.push(cabBand(lv(0.19, 0.46, 6), (y) => 1.2 + 0.7 * sstep(0.36, 0.43, y), 40, 0.006));          // a dark chin under the nose: an air dam that follows the cab's plan shape
  lit(cabBand([[0.58, 0], [0.594, 0]], () => 1.3, 32, 0.011), WHITE);                                      // the slim full-width light blade, under the windscreen
  // lights: a thin white foot line on each skirt, a slim red bar across the tail
  for (const s of [-1, 1]) lit(flatBox(3.0, 0.011, 0.004, 0.62, 0.36, s * 0.414), WHITE);
  lit(flatBox(0.012, 0.022, 0.62, TR_X1 + 0.002, 0.5, 0), RED);
  // the tail: a slim underride guard; two very faint joints, raised ribs of the shell's own material
  graphite.push(flatBox(0.05, 0.03, 0.62, 2.6, 0.335, 0));
  for (const s of [-1, 1]) graphite.push(flatBox(0.025, 0.07, 0.025, 2.6, 0.37, s * 0.26));
  for (const s of [-1, 1]) for (const x of [-0.27, 1.22]) shell.push(flatBox(0.005, 0.55, 0.008, x, 0.86, s * 0.4205));

  // wheels: one geometry, two material groups. Graphite tyre with a flush disc cover; a thin platinum ring and a valve cap on it.
  const h = WW / 2, prof = [[h, 0.128], [h + 0.001, 0.146], [h - 0.004, 0.16], [0.016, WR]];
  const tyre = loft([{ x: 0, y: 0, z: -h, a: 0, b: 0 }, ...prof.map(([z, r]) => ({ x: 0, y: 0, z: -z, a: r, b: r })), ...prof.slice().reverse().map(([z, r]) => ({ x: 0, y: 0, z, a: r, b: r })), { x: 0, y: 0, z: h, a: 0, b: 0 }], 36, { axis: 'z' });
  const trim = [];
  for (const sd of [-1, 1]) {
    const z = sd * h, vx = Math.cos(0.8) * 0.088, vy = Math.sin(0.8) * 0.088;
    trim.push(loft([{ x: 0, y: 0, z, a: 0.1285, b: 0.1285 }, { x: 0, y: 0, z: z + sd * 0.0035, a: 0.1285, b: 0.1285 }, { x: 0, y: 0, z: z + sd * 0.0035, a: 0.1215, b: 0.1215 }, { x: 0, y: 0, z, a: 0.1215, b: 0.1215 }], 40, { axis: 'z' }));
    trim.push(loft([{ x: vx, y: vy, z, a: 0, b: 0 }, { x: vx, y: vy, z, a: 0.0075, b: 0.0075 }, { x: vx, y: vy, z: z + sd * 0.0045, a: 0.0075, b: 0.0075 }, { x: vx, y: vy, z: z + sd * 0.0045, a: 0, b: 0 }], 8, { axis: 'z' }));
  }
  const wheelGeo = pack(THREE, [tyre, ...trim]);
  wheelGeo.clearGroups();
  wheelGeo.addGroup(0, tyre.i.length, 0);
  wheelGeo.addGroup(tyre.i.length, wheelGeo.index.count - tyre.i.length, 1);

  truckCache = { THREE, shell: pack(THREE, shell), glass: pack(THREE, glass), graphite: pack(THREE, graphite), lights: packLights(THREE, lights), wheel: wheelGeo,
    lightMat: new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }) };
  return truckCache;
}

export function buildTruck(THREE, kit) {
  const { mats, RoundedBox: RB } = kit;
  const A = truckAssets(THREE);
  // the near side has a loading door: the shell is cut there, a lit cargo bay stands behind it, the panel slides along the side
  const DOOR = { x: 1.3, y: 0.83, w: 1.06, h: 0.72 };
  const cut = mats.shell.clone();
  cut.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTr;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTr = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTr;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n{ vec2 q = abs(vTr.xy - vec2(' + DOOR.x.toFixed(3) + ', ' + DOOR.y.toFixed(3) + ')) - vec2(' + (DOOR.w / 2 - 0.05).toFixed(3) + ', ' + (DOOR.h / 2 - 0.05).toFixed(3) + '); if (vTr.z > 0.25 && length(max(q, 0.0)) < 0.05) discard; }');
  };
  cut.customProgramCacheKey = () => 'truck-door';
  kit.envMats?.push(cut);
  const shader = shaderFactory(THREE);
  const group = new THREE.Group(); group.name = 'figure-truck';
  const body = new THREE.Group(); body.name = 'truck-body'; group.add(body);
  const mk = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; body.add(m); return m; };
  mk(A.shell, cut, 'shell'); mk(A.glass, mats.face, 'glass'); mk(A.graphite, mats.graphite, 'graphite'); mk(A.lights, A.lightMat, 'lights');

  const bay = new THREE.Group(); body.add(bay);
  const slabOf = (w, h, d, mat, x, y, z, r = 0.01) => { const m = new THREE.Mesh(new RB(w, h, d, 2, r), mat); m.position.set(x, y, z); bay.add(m); return m; };
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x7b848c, emissive: 0x3a4148 });
  const BX = 1.3, BW = 2.0;
  slabOf(BW, 0.02, 0.76, mats.graphite, BX, 0.455, 0); slabOf(BW, 0.02, 0.76, wallMat, BX, 1.235, 0); slabOf(BW, 0.8, 0.02, wallMat, BX, 0.85, -0.375);
  slabOf(0.02, 0.8, 0.76, wallMat, BX - BW / 2, 0.85, 0); slabOf(0.02, 0.8, 0.76, wallMat, BX + BW / 2, 0.85, 0);
  slabOf(1.5, 0.012, 0.03, mats.led, BX, 1.218, 0.1, 0.004);                                               // the bay's own light
  for (const [x, y, z] of [[0.62, 0.625, -0.13], [0.62, 0.945, -0.13], [1.98, 0.625, -0.13]]) { const m = new THREE.Mesh(kit.boxGeo, mats.shell); m.position.set(x, y, z); bay.add(m); slabOf(0.14, 0.06, 0.006, mats.led, x, y + 0.02, z + 0.213, 0.002); }
  // the frame round the opening, and the sill the box slides over
  for (const s of [-1, 1]) { slabOf(DOOR.w + 0.05, 0.022, 0.02, mats.face, DOOR.x, DOOR.y + s * (DOOR.h / 2 + 0.004), HW - 0.004, 0.006); slabOf(0.022, DOOR.h, 0.02, mats.face, DOOR.x + s * (DOOR.w / 2 + 0.004), DOOR.y, HW - 0.004, 0.006); }
  slabOf(DOOR.w, 0.014, 0.1, mats.platinum, DOOR.x, 0.475, HW - 0.03, 0.004);
  slabOf(DOOR.w * 2 + 0.1, 0.012, 0.012, mats.graphite, DOOR.x - DOOR.w / 2, DOOR.y + DOOR.h / 2 + 0.035, HW + 0.006, 0.004);   // the rail
  const panel = slabOf(DOOR.w - 0.012, DOOR.h - 0.012, 0.022, mats.shell, DOOR.x, DOOR.y, HW - 0.008, 0.01);
  const grip = new THREE.Mesh(new RB(0.02, 0.2, 0.014, 2, 0.006), mats.graphite); grip.position.set(DOOR.w / 2 - 0.08, -0.06, 0.016); panel.add(grip);
  // 0 shut … 1 open: the panel comes out of its frame, then runs along the rail
  function door(k) { const o = clamp(k / 0.18), s = sstep(0.14, 1, k); panel.position.z = HW - 0.008 + 0.034 * o; panel.position.x = DOOR.x - s * (DOOR.w + 0.02); bay.children.forEach(m => { if (m !== panel) m.visible = k > 0.001 || m.material === mats.graphite || m.material === mats.face; }); }
  door(0);

  // the livery: the company's mark and name, on both sides, ahead of the door so that it stays in sight while the door is open
  const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 232;
  const logoTex = new THREE.CanvasTexture(lc); logoTex.colorSpace = THREE.SRGBColorSpace; logoTex.anisotropy = 8;
  const logoMat = new THREE.MeshLambertMaterial({ map: logoTex, transparent: true, depthWrite: false, emissive: 0xffffff, emissiveMap: logoTex, emissiveIntensity: 0.16 });
  for (const s of [1, -1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.24 * lc.height / lc.width), logoMat); m.position.set(-0.98, 0.87, s * (HW + 0.004)); if (s < 0) m.rotation.y = PI; m.renderOrder = 2; body.add(m); }
  const mark = new Image();
  const paint = () => { const c = lc.getContext('2d'); c.clearRect(0, 0, 1024, 232); if (mark.naturalWidth) c.drawImage(mark, 6, 26, 209, 180); c.fillStyle = '#0c0e10'; c.font = '650 148px "Golos Text", sans-serif'; c.letterSpacing = '-3px'; c.textBaseline = 'middle'; c.fillText('Платинум', 246, 122, 772); logoTex.needsUpdate = true; };
  mark.onload = paint; mark.src = new URL('./platinum-logo.svg', import.meta.url).href;
  document.fonts?.load('650 148px "Golos Text"', 'Платинум').then(paint, paint);

  const NW = WHEELS.length;
  const wheels = new THREE.InstancedMesh(A.wheel, [mats.graphite, mats.platinum], NW);
  wheels.frustumCulled = false; wheels.name = 'wheels';
  group.add(wheels);

  // contact shadow: the hall has no shadow map, so the truck brings a soft one
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 1.9), shader(/* glsl */`
    varying vec2 vP;
    ${FOG_V}
    void main() {
      vP = position.xy;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      ${FOG_VX}
    }`, /* glsl */`
    varying vec2 vP;
    ${FOG_F}
    void main() {
      vec2 q = abs(vP) - vec2(2.62, 0.36) + 0.2;
      float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.2;
      float a = 0.5 * (1.0 - smoothstep(-0.12, 0.3, sd)) + 0.18 * (1.0 - smoothstep(0.0, 0.7, sd));
      gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      ${FOG_FX}
    }`, {}, { transparent: true, depthWrite: false }));
  shadow.rotation.x = -PI / 2; shadow.position.y = 0.012; shadow.name = 'fx-shadow'; shadow.frustumCulled = false;
  group.add(shadow);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Z = new THREE.Vector3(0, 0, 1);
  const phase = new Float32Array(NW);
  for (let k = 0; k < NW; k++) phase[k] = (k * 2.399) % TAU;      // golden-angle offsets: no two wheels in step
  let spin = 0;
  function place() {
    for (let k = 0; k < NW; k++) {
      pos.set(WHEELS[k][0], WR, WHEELS[k][1]);
      q.setFromAxisAngle(Z, spin + phase[k]);
      wheels.setMatrixAt(k, m4.compose(pos, q, one));
    }
    wheels.instanceMatrix.needsUpdate = true;
  }
  place();

  // speed is world units per second; the wheels roll without slipping, the body settles into a faint road tremor
  function update(t, dt, speed = 0) {
    const sp = speed > 0 ? speed : 0;
    spin += Math.min(sp / WR, 40) * dt;
    place();
    const k = clamp(sp / 2.5);
    body.position.y = Math.sin(t * 23) * 0.0011 * k;
    body.rotation.z = Math.sin(t * 5.7) * 0.0016 * k;
  }
  return { group, update, door };
}
