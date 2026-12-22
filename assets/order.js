// Platinum — the order: one real part followed through the whole hall.
// It is a drill-string adapter sub. The same outline draws the customer's sheet (01), grows as a model on the scanning
// table (04), is cut in simulation (05), waits inside a steel billet (06, 07), is turned out of it (08), boxed (09), shipped (10).
// One mesh carries both states: every vertex knows where it lies on the billet and on the finished part, and uCut moves
// the border between them, so the cut is one uniform and no geometry is rebuilt.
const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;

export const HALF = 0.42, RAW = 0.172;                          // half the part's length, the billet's radius
const PIN = -0.14, PITCH = 0.028;
/* the outer radius along the axis: threaded pin, shoulder, neck, cone, body */
export function radiusAt(x) {
  if (x < PIN) return lerp(0.088, 0.118, (x + HALF) / (PIN + HALF));
  if (x < 0.03) return 0.138;
  if (x < 0.11) return lerp(0.138, 0.165, (x - 0.03) / 0.08);
  return 0.165;
}

export function createOrderKit(THREE, kit) {
  const { mats, envMats, RoundedBox, mobile } = kit;

  /* ───── the geometry ───── */
  function subGeometry(seg, fine = 1) {
    const P = [], NN = [], P2 = [], N2 = [], K = [], I = [];
    // a section: f(s, a) → [x, r] on the part, raw(s) → [x, r, face] on the billet, k(s) → when the tool reaches it
    const section = (rings, f, raw, k) => {
      const base = K.length, e = 1e-4;
      for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) {
        const s = i / rings, a = j / seg * TAU, c = Math.cos(a), sn = Math.sin(a);
        const [x, r] = f(s, a), [xa, ra] = f(Math.max(0, s - e), a), [xb, rb] = f(Math.min(1, s + e), a);
        const [, rt] = f(s, a + 1e-3), [, rs] = f(s, a - 1e-3);
        let dx = xb - xa, dr = rb - ra; const l = Math.hypot(dx, dr) || 1; dx /= l; dr /= l;
        const nx = -dr, nr = dx, nt = -((rt - rs) / 2e-3) / Math.max(r, 0.02) * nr, m = Math.hypot(nx, nr, nt) || 1;
        P.push(x, r * c, r * sn); NN.push(nx / m, (nr * c - nt * sn) / m, (nr * sn + nt * c) / m);
        const [qx, qr, face] = raw(s);
        P2.push(qx, qr * c, qr * sn); N2.push(face, face ? 0 : c, face ? 0 : sn);
        K.push(k(s));
      }
      for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
        const a = base + i * (seg + 1) + j, b = a + seg + 1;
        I.push(a, a + 1, b, b, a + 1, b + 1);
      }
    };
    const when = x => (x + HALF) / (2 * HALF) * 0.9;
    const outer = (x0, x1, rings, r = radiusAt) => section(rings, (s, a) => { const x = lerp(x0, x1, s); return [x, r(x, a)]; }, s => [lerp(x0, x1, s), RAW, 0], s => when(lerp(x0, x1, s)));
    const step = (x, r0, r1) => section(1, s => [x + s * 1e-3, lerp(r0, r1, s)], () => [x, RAW, 0], () => when(x));
    // the pin's end: bore, face
    section(2, s => [lerp(-0.2, -HALF, s), 0.045], s => [-HALF, lerp(0, RAW * 0.4, s), -1], () => 0);
    section(1, s => [-HALF - s * 1e-5, lerp(0.045, 0.08, s)], s => [-HALF, lerp(RAW * 0.4, RAW, s), -1], () => 0);
    const thread = (x, a) => {
      const ph = x / PITCH - a / TAU, f = ph - Math.floor(ph), tooth = clamp(1.5 - Math.abs(f - 0.5) * 4.2);
      return radiusAt(x) - 0.007 + 0.014 * tooth * smooth((x + HALF - 0.004) / 0.03) * smooth((PIN - 0.012 - x) / 0.02);
    };
    outer(-HALF, PIN, Math.round((mobile ? 90 : 150) * fine), thread);
    step(PIN, 0.112, 0.132);
    outer(PIN, PIN + 0.008, 1, x => 0.132 + (x - PIN) * 0.75);
    outer(PIN + 0.008, 0.03, 2); outer(0.03, 0.11, 3); outer(0.11, 0.2, 2);
    outer(0.2, 0.206, 1, x => 0.165 - (x - 0.2)); outer(0.206, 0.226, 1, () => 0.159); outer(0.226, 0.232, 1, x => 0.159 + (x - 0.226));
    outer(0.232, HALF - 0.01, 4); outer(HALF - 0.01, HALF, 1, x => 0.165 - (x - HALF + 0.01));
    // the box end: face, internal cone, the dark bottom of the bore
    section(1, s => [HALF + s * 1e-5, lerp(0.155, 0.122, s)], s => [HALF, lerp(RAW, RAW * 0.72, s), 1], () => 0.93);
    section(Math.round((mobile ? 40 : 70) * fine), (s, a) => { const x = lerp(HALF, 0.16, s), ph = x / PITCH - a / TAU, f = ph - Math.floor(ph); return [x, lerp(0.122, 0.092, s) + 0.009 * clamp(1.5 - Math.abs(f - 0.5) * 4.2)]; }, s => [HALF, lerp(RAW * 0.72, RAW * 0.2, s), 1], s => lerp(0.93, 0.995, s));
    section(1, s => [0.16, lerp(0.1, 0, s)], s => [HALF, lerp(RAW * 0.2, 0, s), 1], () => 0.995);
    const g = new THREE.BufferGeometry(), at = (n, a, z) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), z));
    at('position', P, 3); at('normal', NN, 3); at('aRaw', P2, 3); at('aRawN', N2, 3); at('aCut', K, 1);
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
    return g;
  }
  const geo = subGeometry(mobile ? 48 : 72), small = subGeometry(28, 0.45);      // the small one: in the gripper, in the box, far away

  /* ───── materials ───── */
  const patch = (mat, metal) => {
    const u = { uCut: { value: 1 }, uGrow: { value: 1 }, uHot: { value: 0 } };
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aRaw, aRawN; attribute float aCut; uniform float uCut; varying float vK, vC, vX; varying vec3 vO;')
        .replace('#include <beginnormal_vertex>', 'float kCut = clamp((uCut * 1.012 - aCut) / 0.012, 0.0, 1.0);\nvec3 objectNormal = normalize(mix(aRawN, normal, kCut) + vec3(1e-5));')
        .replace('#include <begin_vertex>', 'vec3 transformed = mix(aRaw, position, kCut); vK = kCut; vC = aCut; vX = transformed.x; vO = transformed;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uCut, uGrow, uHot; varying float vK, vC, vX; varying vec3 vO;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ((vX + ' + HALF.toFixed(3) + ') / ' + (2 * HALF).toFixed(3) + ' > uGrow * 1.002) discard;')
        .replace('#include <color_fragment>', metal
          ? `#include <color_fragment>
            float ln = vX * 420.0, seen = 1.0 - smoothstep(0.6, 2.4, fwidth(ln));
            float scale = fract(sin(dot(floor(vec2(vX * 46.0, atan(vO.y, vO.z) * 7.0)), vec2(12.9898, 78.233))) * 43758.5);
            diffuseColor.rgb *= mix(0.42 + 0.07 * scale, 1.0 - 0.10 * seen * (0.5 + 0.5 * sin(ln)), vK);`
          : '#include <color_fragment>')
        .replace('#include <roughnessmap_fragment>', metal ? '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.62, roughnessFactor, vK);' : '#include <roughnessmap_fragment>')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.42, 0.12) * uHot * exp(-abs(vC - uCut) * 60.0) * step(0.002, uCut);');
    };
    mat.customProgramCacheKey = () => 'order-' + (metal ? 'metal' : 'model');
    return u;
  };
  const make = (metal, g = geo) => {
    const mat = (metal ? new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.24, metalness: 0.88 }) : new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.34, metalness: 0 }));
    mat.side = THREE.DoubleSide;
    const u = patch(mat, metal);
    envMats.push(mat);
    const holder = new THREE.Group(), mesh = new THREE.Mesh(g, mat);
    holder.add(mesh);
    return { g: holder, mesh, u, detail: near => { mesh.geometry = near ? g : small; } };
  };

  // the ghost: the programme's envelope and the part the billet will become. Ink in the light, eye colour in the dark
  const ghostU = { uInk: { value: new THREE.Color(0x35404b) } };
  const ghost = (raw) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...ghostU, uOwn: { value: 1 }, uRawK: { value: raw ? 1 : 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec3 aRaw, aRawN; uniform float uRawK; varying vec3 vN, vV; varying float vX; void main() { vec3 p = mix(position, aRaw, uRawK); vX = p.x; vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * mix(normal, aRawN, uRawK)); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uInk; uniform float uOwn, uRawK; varying vec3 vN, vV; varying float vX; void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float w = abs(fract(vX / 0.07 + 0.5) - 0.5) * 0.07 / max(fwidth(vX), 1e-5); float line = 1.0 - smoothstep(0.4, 1.3, w); float a = 0.05 + 0.62 * pow(f, 2.4) + (0.34 - 0.16 * uRawK) * line; gl_FragColor = vec4(uInk, a * uOwn); #include <colorspace_fragment>\n }'.replace(' #include', '\n#include'),
    });
    const holder = new THREE.Group(), mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 3; holder.add(mesh);
    return { g: holder, mesh, u: mat.uniforms, detail: near => { mesh.geometry = near ? geo : small; } };
  };

  /* ───── the customer's drawing: the same outline, on paper ───── */
  const sheetTex = (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 724;
    const x = c.getContext('2d'), INK = '#262c32', THIN = '#7b848c', BAR = '#aeb6bc';
    x.fillStyle = '#fbfbfa'; x.fillRect(0, 0, 1024, 724);
    x.strokeStyle = INK; x.lineWidth = 3; x.strokeRect(34, 26, 964, 672);
    const S = 860, OX = 440, OY = 268, px = v => OX + v * S, py = v => OY - v * S;
    const line = (p, col, w, dash) => { x.strokeStyle = col; x.lineWidth = w; x.setLineDash(dash || []); x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); x.setLineDash([]); };
    const top = []; for (let v = -HALF; v <= HALF + 1e-6; v += 0.005) top.push([v, radiusAt(v)]);
    // lower half in section: hatched wall
    x.save(); x.beginPath(); top.forEach(([v, r], i) => (i ? x.lineTo(px(v), py(-r)) : x.moveTo(px(v), py(-r))));
    [[HALF, 0.122], [0.16, 0.092], [0.16, 0.045], [-HALF, 0.045]].forEach(([v, r]) => x.lineTo(px(v), py(-r))); x.closePath(); x.clip();
    for (let k = -400; k < 1400; k += 13) line([[k, 520], [k + 300, 220]], '#9aa3aa', 1.3); x.restore();
    for (const s of [1, -1]) line(top.map(([v, r]) => [px(v), py(s * r)]), INK, 4);
    line([[px(-HALF), py(0.088)], [px(-HALF), py(-0.088)]], INK, 4); line([[px(HALF), py(0.165)], [px(HALF), py(-0.165)]], INK, 4);
    line([[px(PIN), py(0.138)], [px(PIN), py(-0.138)]], INK, 4); line([[px(HALF), py(-0.122)], [px(0.16), py(-0.092)], [px(0.16), py(0)]], INK, 3); line([[px(-HALF), py(-0.045)], [px(0.16), py(-0.045)]], INK, 3);
    line([[px(-HALF), py(0.076)], [px(PIN), py(0.106)]], THIN, 1.6);
    for (let v = -HALF + 0.02; v < PIN - 0.02; v += PITCH) line([[px(v), py(radiusAt(v))], [px(v + 0.012), py(0)]], THIN, 1.4);
    line([[px(-HALF) - 32, OY], [px(HALF) + 32, OY]], THIN, 1.6, [22, 7, 4, 7]);
    const dim = (a, b, y) => { line([[px(a), y - 30], [px(a), y + 8]], THIN, 1.4); line([[px(b), y - 30], [px(b), y + 8]], THIN, 1.4); line([[px(a), y], [px(b), y]], THIN, 1.6); x.fillStyle = THIN; for (const [q, d] of [[a, 1], [b, -1]]) { x.beginPath(); x.moveTo(px(q), y); x.lineTo(px(q) + d * 14, y - 4); x.lineTo(px(q) + d * 14, y + 4); x.fill(); } x.fillStyle = INK; x.fillRect((px(a) + px(b)) / 2 - 26, y - 15, 52, 8); };
    dim(-HALF, PIN, 476); dim(PIN, HALF, 476); dim(-HALF, HALF, 526);
    // the cross-section, the notes, the title block: bars stand for words
    x.strokeStyle = INK; x.lineWidth = 4; for (const r of [70, 19]) { x.beginPath(); x.arc(908, OY, r, 0, TAU); x.stroke(); }
    line([[818, OY], [984, OY]], THIN, 1.5, [16, 6, 4, 6]); line([[908, OY - 90], [908, OY + 90]], THIN, 1.5, [16, 6, 4, 6]);
    [230, 190, 252, 160, 206].forEach((w, i) => { x.fillStyle = BAR; x.fillRect(64, 570 + i * 22, w, 8); });
    x.strokeStyle = INK; x.lineWidth = 2.5; x.strokeRect(560, 560, 438, 138);
    line([[560, 606], [998, 606]], INK, 2); line([[560, 652], [998, 652]], INK, 2); line([[700, 560], [700, 698]], INK, 2); line([[880, 606], [880, 698]], INK, 2);
    x.fillStyle = INK; x.fillRect(720, 574, 220, 17); x.fillRect(720, 623, 120, 10); x.fillStyle = BAR; for (const [a, b, w] of [[576, 578, 90], [576, 624, 70], [576, 670, 96], [720, 670, 130], [896, 624, 72], [896, 670, 50]]) x.fillRect(a, b, w, 9);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const stampTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.translate(128, 128); x.rotate(-0.2); x.strokeStyle = '#e61d32'; x.lineCap = x.lineJoin = 'round';
    x.lineWidth = 13; x.beginPath(); x.arc(0, 0, 108, 0, TAU); x.stroke(); x.lineWidth = 4; x.beginPath(); x.arc(0, 0, 90, 0, TAU); x.stroke();
    x.lineWidth = 17; x.translate(-34, -62); x.beginPath(); x.moveTo(22, 124); x.lineTo(22, 0); x.lineTo(50, 0); x.bezierCurveTo(98, 0, 98, 66, 50, 66); x.lineTo(0, 66); x.moveTo(0, 94); x.lineTo(62, 94); x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  function sheet() {
    const g = new THREE.Group(), pg = new THREE.PlaneGeometry(0.62, 0.438, 16, 1), a = pg.attributes.position;
    for (let i = 0; i < a.count; i++) { const v = a.getX(i) / 0.31; a.setZ(i, 0.018 * v * v); } pg.computeVertexNormals();
    const paper = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: sheetTex, emissive: 0x8d949b, emissiveMap: sheetTex, side: THREE.DoubleSide, transparent: true }));
    const stamp = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), new THREE.MeshBasicMaterial({ map: stampTex, transparent: true, depthWrite: false, fog: true }));
    stamp.position.set(-0.17, -0.12, 0.014); stamp.visible = false; stamp.renderOrder = 1;          // always over the paper, whichever way the sheet is turned
    g.add(paper, stamp);
    return { g, paper, stamp };
  }

  /* ───── the box: open until the part is in, then two flaps fold over it ───── */
  function box() {
    const g = new THREE.Group(), W = 0.42, H = 0.32, T = 0.018;
    const add = (w, h, d, x, y, z, m = mats.shell, p = g) => { const o = new THREE.Mesh(new RoundedBox(w, h, d, 2, 0.007), m); o.position.set(x, y, z); p.add(o); return o; };
    add(W, T, W, 0, -H / 2 + T / 2, 0);
    for (const s of [1, -1]) { add(T, H, W, s * (W - T) / 2, 0, 0); add(W, H, T, 0, 0, s * (W - T) / 2); }
    add(W - 0.04, 0.012, W - 0.04, 0, -0.137, 0, mats.graphite);                       // the bed the part stands in
    const flaps = [1, -1].map(s => { const p = new THREE.Group(); p.position.set(s * W / 2, H / 2, 0); add(W / 2 - 0.002, 0.012, W, -s * W / 4, 0.004, 0, mats.shell, p); g.add(p); return { p, s }; });
    const tag = add(0.14, 0.06, 0.006, 0, 0.02, W / 2 + 0.003, mats.led);
    const close = k => { flaps.forEach(({ p, s }) => { p.rotation.z = -s * 2.05 * (1 - smooth(k)); }); tag.visible = k > 0.98; };
    close(0);
    return { g, close };
  }

  // the same box, closed, as one geometry: the belt, the pallet and the truck are full of them
  function closedBox() {
    const W = 0.42, H = 0.32, pos = [], nor = [], idx = [];
    const add = (w, h, d, x, y, z) => { const g = new RoundedBox(w, h, d, 2, Math.min(0.007, h / 2.2)), b = pos.length / 3, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); } if (g.index) for (const i of g.index.array) idx.push(i + b); else for (let i = 0; i < p.count; i++) idx.push(i + b); g.dispose(); };
    add(W, H, W, 0, 0, 0); for (const s of [1, -1]) add(W / 2 - 0.002, 0.012, W, s * W / 4, H / 2 + 0.004, 0);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
  }
  const boxGeo = closedBox();

  /* ───── the carrier: a hovering plate that takes the order along the line ───── */
  function carrier() {
    const g = new THREE.Group();
    const prof = [[0, -0.035], [0.2, -0.035], [0.31, -0.006], [0.32, 0.008], [0.31, 0.02], [0, 0.02]].map(([a, b]) => new THREE.Vector2(a, b));
    g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 48), mats.face));
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.006, 6, 64), mats.led); r.rotation.x = PI / 2; r.position.y = 0.021; g.add(r);
    for (const s of [1, -1]) { const c = new THREE.Mesh(new RoundedBox(0.03, 0.07, 0.16, 2, 0.01), mats.graphite); c.position.set(s * 0.13, 0.05, 0); g.add(c); }
    return g;
  }

  /* a station's own clock. Far from the visitor it runs its loop; as the order approaches it finishes the cycle and
     waits; while the order is there, the order's progress q turns it (map: q → seconds into the cycle) */
  const jumps = { n: 0 };
  function clock(period, map) {
    let T = Math.random() * period;
    const o = { T: 0, near: false, u: 0, c: 0 };
    let seen = jumps.n, held = false;
    o.tick = (dt, q) => {
      // the visitor jumped along the hall and this is where the order is heading: start clean while the camera is still away
      if (seen !== jumps.n) { seen = jumps.n; held = q > -1.75 && q < 0; if (held) T = Math.floor(T / period + 1e-6) * period; }
      if (q >= 0 || q < -1.75) held = false;
      if (held) o.near = true; else
      if (q < -1 || q > 1.05) { T += dt; o.near = false; }
      else {
        const base = Math.floor(T / period + 1e-6) * period;
        if (q >= 0) { T = base + Math.min(period - 0.01, map(q)); }
        else if (o.near) T = base;
        else if (q > -0.32 && T - base > 0.001) T = base + period;                  // the order is almost here: the place must be clear
        else { if (T - base > 0.001) { T = Math.min(base + period, T + dt * 2); if (T >= base + period - 1e-4) T = base + period; } }
        if (q >= 0 || T - Math.floor(T / period + 1e-6) * period < 0.002) o.near = true;
      }
      o.T = T; o.c = Math.floor(T / period + 1e-6); o.u = Math.max(0, T - o.c * period);
      return o;
    };
    return o;
  }

  return { geo, part: (lite = false) => make(true, lite ? small : geo), model: () => make(false), ghost, sheet, box, boxGeo, carrier, clock, jumps, ghostU, radiusAt, HALF, RAW };
}

/* at 06: the moment (in the station's progress) when the robot lets the billet go on the plate */
export const PLACED = 0.613;

/* ───────── the journey ─────────
   U is the order's clock: 0…10, a unit per station; the last 38 % of every unit is the ride to the next one.
   Poses are in each station's own space: position, rotation, scale. Stations 04, 05, 08 and 09 hold the part themselves. */
export function createJourney(THREE, { kit, order, scene, stations, linePoint }) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), H = PI / 2;
  const S = [
    { in: [1.9, 0.5, 0.9], p: [1.0, 1.28, 0.62], r: [-0.12, -0.16, 0.03], s: 1.35 },
    { p: [0.62, 1.86, -0.3], r: [-0.1, 0, 0], s: 1.45 },
    { p: [0.62, 1.66, -0.1], r: [-0.12, -0.05, 0.02], s: 1.25 },
    { p: [0.5, 0.61, 0.05], out: [0.5, 0.99, 0.05], r: [-H, 0, 0], ro: [0, 0, H], s: 1.15, so: 0.9 },
    { p: [0.3, 0.8, 0], r: [0, 0, 0], s: 0.95 },
    { p: [1.55, 0.5104, 1.0], r: [0, 0, -H], s: 0.62, dock: [1.55, 0.23, 1.0], leave: 0.8 },
    { p: [1.3, 0.88, 0.15], r: [0, 0, -H], s: 0.62, dock: [1.3, 0.6, 0.15] },
    { p: [-1.62, 0.82, 0.55], r: [0, 0, -H], s: 0.62, dock: [-1.62, 0.54, 0.55], leave: 0.8 },
    { p: [-1.8, 0.711, 0.75], out: [-0.4, 0.69, -0.25], r: [0, 0, -H], ro: [0, 0, 0], s: 0.36, so: 1, dock: [-1.8, 0.54, 0.75], take: [-0.4, 0.51, 0.45] },
    { p: [0.7, 0.5, 1.2], r: [0, 0, 0], s: 1, sill: [0.7, 0.64, 0.66], into: [0.7, 0.64, -0.02], dock: [0.7, 0.32, 1.2] },
  ];
  // how the order sits on the plate during each ride: turned so, its centre this high over the plate (by its scale)
  const SEAT = [...[0, 1, 2].map(() => ({ r: [-0.1, 0, 0], h: () => 0.36 })), { r: [0, 0, H], h: s => 0.022 + HALF * s }, 
    ...[4, 5, 6, 7].map(() => ({ r: [0, 0, -H], h: s => 0.02 + HALF * s })), { r: [0, 0, 0], h: () => 0.18 }];
  const sheet = order.sheet(), model = order.model(), part = order.part(), ghost = order.ghost(false), box = order.box(), plate = order.carrier();
  box.close(1);
  const root = new THREE.Group(); root.add(sheet.g, model.g, part.g, ghost.g, box.g); scene.add(root, plate);
  const a = V(), b = V(), c = V(), d = V(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), e = new THREE.Euler();
  const world = (k, arr, out) => out.fromArray(arr).applyMatrix4(stations[k].g.matrixWorld);
  const turn = (k, arr, out) => out.setFromEuler(e.fromArray([...arr, 'XYZ'])).premultiply(stations[k].g.quaternion);
  const step = (x0, x1, x) => smooth((x - x0) / (x1 - x0));
  stations.forEach(o => o.g.updateWorldMatrix(true, false));
  const pos = V();

  return {
    pos,
    update(U, t, dark) {
      const k = Math.min(9, Math.floor(U)), q = U - k, now = S[k], nxt = S[Math.min(9, k + 1)];
      const from = now.leave || 0.62, m = k < 9 ? clamp((q - from) / (1 - from)) : 0;
      const live = Math.sin(t * 1.5) * 0.02;
      // where it stands (a station that works on it may let it go elsewhere, turned another way)
      world(k, now.p, a); turn(k, now.r, qa); let s = now.s;
      if (m > 0) { if (now.out) world(k, now.out, a); if (now.ro) turn(k, now.ro, qa); if (now.so) s = now.so; }
      if (k === 0) { const i = step(0, 0.3, q); a.lerpVectors(world(0, now.in, b), world(0, now.p, d), i); a.y += Math.sin(i * PI) * 0.25; s *= 0.25 + 0.75 * i; }
      if (k === 9) {                                                             // the plate lifts the box to the sill; from there it slides into the bay
        a.lerpVectors(world(9, now.p, b), world(9, now.sill, d), step(0.03, 0.19, q)); a.lerp(world(9, now.into, d), step(0.2, 0.36, q));
      }
      if (k < 3) a.y += live * (1 - m);
      root.position.copy(a); root.quaternion.copy(qa);

      // the ride. Nothing flies by itself: the plate comes to the place, the order is put on it, they go down the line together
      // standing as one, and the plate docks where the next station takes the order from it
      const e0 = clamp((m - 0.2) / 0.62), ride = smooth(e0), onto = step(0, 0.2, m), off = step(0.82, 1, m), last = Math.min(9, k + 1);
      const place = (i, arr, out) => { if (arr) world(i, arr, out); else { linePoint(i, out); out.y = 0.23 + Math.sin(t * 2.1) * 0.012; } return out; };
      const take = now.take || now.dock;
      if (m === 0) {
        place(k, now.dock, c); plate.quaternion.copy(stations[k].g.quaternion);
        if (now.take) { const w = step(0.15, 0.42, q); c.lerp(place(k, take, d), w); b.set(0, -0.12, 0.95).applyQuaternion(stations[k].g.quaternion); c.addScaledVector(b, Math.sin(w * PI)); }   // round the arm, to the belt
        if (k === 9) { c.lerp(world(9, [0.7, 0.46, 0.66], d), step(0.03, 0.19, q)); c.lerp(world(9, [1.9, 0.32, 1.7], d), step(0.38, 0.56, q)); }
      } else {
        linePoint(k + ride, c); c.y = 0.23 + Math.sin(t * 2.1) * 0.012;
        const o1 = 1 - step(0, 0.34, e0), o2 = step(0.66, 1, e0);
        if (take) { c.lerp(place(k, take, d), o1); if (o1 < 1) c.y += Math.sin(o1 * PI) * 0.16; }
        if (nxt.dock) { c.lerp(place(last, nxt.dock, d), o2); if (o2 < 1) c.y += Math.sin(o2 * PI) * 0.3; }
        plate.quaternion.copy(stations[k].g.quaternion).slerp(stations[last].g.quaternion, ride);
      }
      plate.position.copy(c);
      if (m > 0) {
        const seat = SEAT[k], s1 = lerp(s, k === 8 ? 1 : nxt.s, ride), hop = nxt.dock ? 0 : 1;
        turn(k, seat.r, qb); qa.slerp(qb, onto); turn(last, seat.r, qb); qa.slerp(qb, ride);
        c.y += seat.h(s1); a.lerp(c, onto); if (!now.dock) a.y += Math.sin(onto * PI) * 0.16;
        if (hop) {                                                                // no dock there: the order is lifted over and set down from above
          world(last, nxt.in || nxt.p, b); a.lerp(b, off); a.y += Math.sin(off * PI) * (k === 3 ? 0.42 : 0.3);
          turn(last, nxt.r, qb); qa.slerp(qb, off);
        }
        s = s1; root.position.copy(a); root.quaternion.copy(qa);
      }
      root.scale.setScalar(s); pos.copy(root.position);

      // what it is by now
      const own3 = k === 3 && m === 0;
      sheet.g.visible = U < 3.56;
      if (sheet.g.visible) {
        const o = own3 ? 1 - step(0.3, 0.55, q) : 1; sheet.paper.material.opacity = o;
        const st = step(2.47, 2.55, U); sheet.stamp.visible = st > 0.01; sheet.stamp.scale.setScalar(2.2 - 1.2 * st); sheet.stamp.material.opacity = st * o;
      }
      model.g.visible = k === 3 && m > 0;
      ghost.g.visible = (k === 4 && m > 0) || (k === 5 && q < 0.68);
      ghost.u.uOwn.value = k === 5 ? 1 - step(0.6, 0.68, q) : 1;                 // the model's ghost waits on the plate until steel stands in its place
      part.g.visible = (k === 5 && q >= PLACED) || k === 6 || (k === 7 && m > 0);
      part.u.uCut.value = k === 7 ? 1 : 0;
      part.mesh.rotation.x = k === 7 ? 0 : 0.0;
      box.g.visible = (k === 8 && m > 0) || (k === 9 && q < 0.6);
      root.visible = sheet.g.visible || model.g.visible || ghost.g.visible || part.g.visible || box.g.visible;
      plate.visible = true;
    },
  };
}
