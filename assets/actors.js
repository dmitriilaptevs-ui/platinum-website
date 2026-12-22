// Platinum — who does each job. Every actor is built from primitives; no model files.
// One material language: white shells, graphite joints, black glass faces; light only where it means something.
// createKit(THREE, opts) → { mats, envMats, setGlow(k), build(i, group) → update(t, dt, ctx) }
//   ctx = { dark, L, focus (0…1: the camera is here), human (0…1: attention on the human), camera }
// No lights live in here: the hall keeps one constant rig, so no material ever recompiles.

export function createKit(THREE, { mobile = false, RoundedBox, figures = null, stands = null, agents, orders } = {}) {
  const PI = Math.PI;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const smooth = x => x * x * (3 - 2 * x);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const damp = (a, b, k) => a + (b - a) * k;

  /* ───── textures, drawn once ───── */
  const canvasTex = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const radial = (stops) => (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); stops.forEach(([o, s]) => g.addColorStop(o, s)); c.fillStyle = g; c.fillRect(0, 0, w, h); };
  const glowTex = canvasTex(64, 64, radial([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,255,255,.55)'], [0.55, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]));
  const shadowTex = canvasTex(128, 128, radial([[0, 'rgba(0,0,0,.62)'], [0.5, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,0)']]));
  const fadeTex = canvasTex(4, 128, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });

  /* tender documents, drawn once: a specification (title, text, a priced table, a signature, a blue stamp) and a drawing
     (frame, a flange in two views, centre lines, a dimension, the title block). Bars stand for words: no language on paper. */
  const TAU = PI * 2;
  const docTex = (kind) => {
    const t = canvasTex(192, 272, (c, w, h) => {
      const bar = (x, y, bw, bh, col) => { c.fillStyle = col; c.fillRect(x, y, bw, bh); };
      const line = (pts, col, lw, dash) => { c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash || []); c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); c.setLineDash([]); };
      c.fillStyle = '#fbfbfa'; c.fillRect(0, 0, w, h);
      if (kind === 0) {
        bar(16, 18, 18, 18, '#262b31'); bar(40, 19, 92, 8, '#262b31'); bar(40, 31, 58, 4, '#9aa2a9'); bar(148, 19, 28, 4, '#9aa2a9');
        let y = 52; for (const ww of [160, 146, 156, 118, 152, 92]) { bar(16, y, ww, 4, '#b0b7bd'); y += 11; }
        const ty = 124, rh = 14, R = 5;
        bar(16, ty, 160, rh, '#dde1e5');
        for (let r = 0; r <= R; r++) line([[16, ty + r * rh], [176, ty + r * rh]], '#c3c9ce', 1.4);
        for (const x of [16, 78, 128, 176]) line([[x, ty], [x, ty + R * rh]], '#c3c9ce', 1.4);
        for (let r = 1; r < R; r++) { bar(22, ty + r * rh + 5, 44 - r * 3, 3.5, '#9aa2a9'); bar(84, ty + r * rh + 5, 30, 3.5, '#9aa2a9'); bar(140, ty + r * rh + 5, 28, 3.5, '#4f5860'); }
        bar(128, ty + R * rh + 4, 48, 6, '#262b31');
        y = 212; for (const ww of [150, 108]) { bar(16, y, ww, 4, '#b0b7bd'); y += 11; }
        c.strokeStyle = '#2f3b48'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(20, 254); c.bezierCurveTo(32, 236, 40, 266, 52, 248); c.bezierCurveTo(60, 238, 68, 258, 86, 244); c.stroke();
        c.strokeStyle = 'rgba(46,82,150,.72)'; c.lineWidth = 2.6; c.beginPath(); c.arc(150, 246, 18, 0, TAU); c.stroke();
        c.lineWidth = 1.2; c.beginPath(); c.arc(150, 246, 12, 0, TAU); c.stroke();
      } else {
        c.strokeStyle = '#3a4047'; c.lineWidth = 2; c.strokeRect(10, 10, w - 20, h - 20);
        c.lineWidth = 2.4; c.beginPath(); c.arc(68, 92, 42, 0, TAU); c.stroke(); c.beginPath(); c.arc(68, 92, 16, 0, TAU); c.stroke();
        for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; c.beginPath(); c.arc(68 + Math.cos(a) * 30, 92 + Math.sin(a) * 30, 5, 0, TAU); c.stroke(); }
        c.strokeRect(130, 50, 24, 84); line([[130, 78], [154, 78]], '#3a4047', 1.4); line([[130, 106], [154, 106]], '#3a4047', 1.4);
        line([[18, 92], [176, 92]], '#6f7880', 1, [7, 3, 2, 3]); line([[68, 40], [68, 144]], '#6f7880', 1, [7, 3, 2, 3]);
        line([[26, 156], [110, 156]], '#7b848c', 1.2); line([[26, 151], [26, 161]], '#7b848c', 1.2); line([[110, 151], [110, 161]], '#7b848c', 1.2); bar(56, 160, 24, 3.5, '#7b848c');
        line([[166, 50], [166, 134]], '#7b848c', 1.2); bar(170, 86, 3.5, 16, '#7b848c');
        let y = 184; for (const ww of [62, 50, 66, 40]) { bar(18, y, ww, 3.5, '#b0b7bd'); y += 10; }
        c.strokeStyle = '#3a4047'; c.lineWidth = 1.5; c.strokeRect(86, 206, 96, 56);
        line([[86, 224], [182, 224]], '#3a4047', 1.2); line([[86, 242], [182, 242]], '#3a4047', 1.2); line([[130, 206], [130, 262]], '#3a4047', 1.2);
        bar(92, 212, 30, 4, '#5b646c'); bar(136, 211, 40, 7, '#262b31'); bar(92, 230, 26, 3.5, '#9aa2a9'); bar(136, 230, 30, 3.5, '#9aa2a9'); bar(92, 248, 32, 3.5, '#9aa2a9'); bar(136, 248, 22, 3.5, '#9aa2a9');
      }
    });
    t.anisotropy = 4;
    return t;
  };
  const docTexA = docTex(0), docTexB = docTex(1);
  // the coin: a beaded rim and an embossed rouble on the face, a reeded edge
  const rubPath = (c) => { c.beginPath(); c.moveTo(46, 112); c.lineTo(46, 16); c.lineTo(74, 16); c.bezierCurveTo(104, 16, 104, 70, 74, 70); c.lineTo(28, 70); c.moveTo(28, 92); c.lineTo(82, 92); };
  const coinFaceTex = canvasTex(256, 256, (c, w) => {
    const r = w / 2; c.translate(r, r);
    const g = c.createRadialGradient(-34, -44, 8, 0, 0, r); g.addColorStop(0, '#ffffff'); g.addColorStop(0.62, '#dde2e6'); g.addColorStop(1, '#a7afb6');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.strokeStyle = '#8b949c'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, r - 15, 0, TAU); c.stroke();
    c.fillStyle = '#98a1a9'; for (let k = 0; k < 60; k++) { const a = k / 60 * TAU; c.beginPath(); c.arc(Math.cos(a) * (r - 27), Math.sin(a) * (r - 27), 2.4, 0, TAU); c.fill(); }
    const rub = (dx, dy, col) => { c.save(); c.translate(dx - 62 * 1.15, dy - 64 * 1.15); c.scale(1.15, 1.15); c.strokeStyle = col; c.lineWidth = 15; c.lineCap = 'round'; c.lineJoin = 'round'; rubPath(c); c.stroke(); c.restore(); };
    rub(3, 4, '#7a838b'); rub(-2, -2, '#ffffff'); rub(0, 0, '#c2c8cd');
  });
  const coinBumpTex = canvasTex(256, 256, (c, w) => {
    const r = w / 2; c.fillStyle = '#808080'; c.fillRect(0, 0, w, w); c.translate(r, r);
    c.strokeStyle = '#ffffff'; c.lineWidth = 14; c.beginPath(); c.arc(0, 0, r - 7, 0, TAU); c.stroke();
    c.fillStyle = '#d8d8d8'; for (let k = 0; k < 60; k++) { const a = k / 60 * TAU; c.beginPath(); c.arc(Math.cos(a) * (r - 27), Math.sin(a) * (r - 27), 2.6, 0, TAU); c.fill(); }
    c.translate(-62 * 1.15, -64 * 1.15); c.scale(1.15, 1.15); c.strokeStyle = '#ffffff'; c.lineWidth = 15; c.lineCap = 'round'; c.lineJoin = 'round'; rubPath(c); c.stroke();
  });
  const coinEdgeTex = canvasTex(64, 8, (c, w, h) => { for (let x = 0; x < w; x += 4) { c.fillStyle = '#f1f3f5'; c.fillRect(x, 0, 2, h); c.fillStyle = '#8e979f'; c.fillRect(x + 2, 0, 2, h); } });
  coinEdgeTex.wrapS = THREE.RepeatWrapping; coinEdgeTex.repeat.set(7, 1);

  /* ───── materials: cheap where pixels are many, physically based only on the shells ───── */
  const basic = (hex) => new THREE.MeshBasicMaterial({ color: hex, fog: true });
  const mats = {
    shell: new THREE.MeshStandardMaterial({ color: 0xeceef0, roughness: 0.3, metalness: 0 }),
    satin: new THREE.MeshLambertMaterial({ color: 0xd9dde1 }),
    graphite: new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.38, metalness: 0.5 }),
    face: new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.14, metalness: 0.6 }),
    platinum: new THREE.MeshStandardMaterial({ color: 0xe6e9ec, roughness: 0.26, metalness: 0.9 }),
    raw: new THREE.MeshStandardMaterial({ color: new THREE.Color(0xe9ecef).multiplyScalar(0.45), roughness: 0.62, metalness: 0.88 }),   // steel as it comes: a billet before the cut
    card: new THREE.MeshLambertMaterial({ color: 0xf6f7f8, emissive: 0x5a6168 }),
    road: new THREE.MeshLambertMaterial({ color: 0x2b2f33 }),
    blob: new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, depthWrite: false, opacity: 0.5, fog: true }),
    eye: basic(0xdff1ff),
    led: basic(0xf4f7fa),
    ledDim: basic(0x5d6368),
    red: basic(0xe61d32),
    hot: basic(0xffdcae),
    amber: basic(0xf2a93b),
    line: new THREE.LineBasicMaterial({ color: 0xf4f7fa, fog: true }),
    redLine: new THREE.LineBasicMaterial({ color: 0xff2a40, fog: true }),
  };
  // documents glow faintly with their own print, so they still read once the hall is dark
  mats.docA = new THREE.MeshLambertMaterial({ map: docTexA, emissive: 0x5d646b, emissiveMap: docTexA, side: THREE.DoubleSide });
  mats.docB = new THREE.MeshLambertMaterial({ map: docTexB, emissive: 0x5d646b, emissiveMap: docTexB, side: THREE.DoubleSide });
  mats.coinFace = new THREE.MeshStandardMaterial({ map: coinFaceTex, bumpMap: coinBumpTex, bumpScale: 1.4, roughness: 0.24, metalness: 0.7 });
  mats.coinEdge = new THREE.MeshStandardMaterial({ map: coinEdgeTex, roughness: 0.26, metalness: 0.75 });
  mats.ruble = new THREE.MeshStandardMaterial({ color: 0xe61d32, roughness: 0.3, metalness: 0.2, emissive: 0x4a0410 });
  const envMats = [mats.shell, mats.graphite, mats.face, mats.platinum, mats.raw, mats.coinFace, mats.coinEdge, mats.ruble];

  /* glows: additive sprites sharing four materials; the hall sets their strength from the darkness */
  const spriteMat = (hex) => new THREE.SpriteMaterial({ map: glowTex, color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  // the part every station works on, and the clock that ties a station's work to the order's progress
  const order = orders.createOrderKit(THREE, { mats, envMats, RoundedBox, mobile });
  const progress = (ctx, k) => (ctx && ctx.U !== undefined ? ctx.U - k : -9);
  const glow = { white: spriteMat(0xbfdcff), warm: spriteMat(0xffc78a), amber: spriteMat(0xf2a93b), red: spriteMat(0xff2a40) };
  const glowBase = { white: 0.8, warm: 0.85, amber: 0.75, red: 0.9 };
  let glowK = 1;
  function setGlow(k) { glowK = k; for (const n in glow) glow[n].opacity = glowBase[n] * k; }
  setGlow(0.3);

  /* ───── primitives ───── */
  const mesh = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  const rbox = (w, h, d, r, mat, x, y, z, parent) => mesh(new RoundedBox(w, h, d, 3, r), mat, x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 28) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const ring = (r, tube, mat, x, y, z, parent) => { const m = mesh(new THREE.TorusGeometry(r, tube, 6, 72), mat, x, y, z, parent); m.rotation.x = PI / 2; return m; };
  const halo = (parent, mat, size, x, y, z) => { const s = new THREE.Sprite(mat); s.scale.setScalar(size); s.position.set(x, y, z); parent.add(s); return s; };
  const blobGeo = new THREE.PlaneGeometry(1, 1);
  const ground = (g, sx = 4.2, sz = 3) => { const m = mesh(blobGeo, mats.blob, 0, 0.006, 0, g); m.rotation.x = -PI / 2; m.scale.set(sx * 0.72, sz * 0.72, 1); return m; };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), qFace = new THREE.Quaternion(), qG = new THREE.Quaternion();
  // camera rotation in a station's space: billboards face the visitor
  const faceCamera = (g, camera) => { g.getWorldQuaternion(qG); return qFace.copy(qG).invert().multiply(camera.quaternion); };

  // Все станции используют одну модель. При недоступности WebGL зал переходит на план с тем же силуэтом.
  const { agent, tick: agentTick, finTip, frame } = agents.createAgents(THREE, {
    mats, envMats, glowTex, GLANCE: new THREE.Vector3(0, 3.1, 9.5), rnd, glow: () => glowK,
  });

  /* ───── a manipulator in the same language: white links, graphite joints ───── */
  function arm(parent, x, z, s = 1) {
    const root = new THREE.Group(); root.position.set(x, 0, z); root.scale.setScalar(s); parent.add(root);
    const prof = [[0, 0], [0.36, 0], [0.38, 0.035], [0.35, 0.11], [0.26, 0.19], [0, 0.2]].map(([a, b]) => new THREE.Vector2(a, b));
    mesh(new THREE.LatheGeometry(prof, 36), mats.shell, 0, 0, 0, root);
    ring(0.3, 0.008, mats.led, 0, 0.13, 0, root);
    const yaw = new THREE.Group(); yaw.position.y = 0.2; root.add(yaw);
    mesh(new THREE.CapsuleGeometry(0.16, 0.14, 6, 24), mats.shell, 0, 0.16, 0, yaw);
    const sh = new THREE.Group(); sh.position.y = 0.38; yaw.add(sh);
    cyl(0.145, 0.145, 0.38, mats.graphite, 0, 0, 0, sh).rotation.z = PI / 2;
    mesh(new THREE.CapsuleGeometry(0.105, 0.82, 6, 24), mats.shell, 0, 0.5, 0, sh);
    const el = new THREE.Group(); el.position.y = 1.0; sh.add(el);
    cyl(0.115, 0.115, 0.3, mats.graphite, 0, 0, 0, el).rotation.z = PI / 2;
    mesh(new THREE.CapsuleGeometry(0.08, 0.68, 6, 20), mats.shell, 0, 0.41, 0, el);
    const wr = new THREE.Group(); wr.position.y = 0.82; el.add(wr);
    mesh(new THREE.SphereGeometry(0.085, 20, 14), mats.graphite, 0, 0, 0, wr);
    const tool = new THREE.Group(); tool.position.y = 0.09; wr.add(tool);
    cyl(0.06, 0.06, 0.09, mats.graphite, 0, 0.045, 0, tool, 20);
    ring(0.062, 0.007, mats.led, 0, 0.07, 0, tool);
    const fL = mesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 10), mats.shell, -0.05, 0.16, 0, tool);
    const fR = mesh(new THREE.CapsuleGeometry(0.022, 0.12, 4, 10), mats.shell, 0.05, 0.16, 0, tool);
    const held = new THREE.Group(); held.position.y = 0.22; tool.add(held);
    return { root, yaw, sh, el, wr, fL, fR, held };
  }
  function setPose(a, p) {
    a.yaw.rotation.y = p[0]; a.sh.rotation.x = p[1]; a.el.rotation.x = p[2]; a.wr.rotation.x = p[3];
    const open = p[4] ?? 0;
    a.fL.position.x = -0.045 - open * 0.03; a.fR.position.x = 0.045 + open * 0.03;
  }
  function keyed(frames, period, t) {
    const u = ((t % period) + period) % period;
    let k = 0;
    while (k < frames.length - 1 && frames[k + 1][0] <= u) k++;
    const a = frames[k], b = frames[(k + 1) % frames.length];
    const tb = k + 1 < frames.length ? b[0] : period;
    const e = smooth(clamp((u - a[0]) / Math.max(1e-6, tb - a[0])));
    return { pose: a.slice(1).map((v, j) => v + (b[j + 1] - v) * e), u };
  }

  /* ───── inverse kinematics: the gripper goes exactly where the parts are ─────
     Targets are the gripper's hold point in the station's space. phi is the tool's angle from vertical in the arm's plane:
     π points straight down, π/2 points level and outward. The elbow stays up. */
  const SH_Y = 0.58, L1 = 1.0, L2 = 0.82, TOOL = 0.31;
  function solveArm(a, P, phi, open, out) {
    const k = a.root.scale.x, rp = a.root.position;
    const qx = (P.x - rp.x) / k, qz = (P.z - rp.z) / k, qy = (P.y - rp.y) / k;
    const r = Math.hypot(qx, qz);
    const U = qy - TOOL * Math.cos(phi) - SH_Y, V = r - TOOL * Math.sin(phi);
    const a2 = Math.acos(clamp((U * U + V * V - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
    const a1 = Math.atan2(V, U) - Math.atan2(L2 * Math.sin(a2), L1 + L2 * Math.cos(a2));
    out[0] = Math.atan2(qx, qz); out[1] = a1; out[2] = a2; out[3] = phi - a1 - a2; out[4] = open;
    return out;
  }
  // a pick-and-place program: each step moves from the previous step's target to its own, in `d` seconds.
  // 'line' moves the gripper in a straight line (approach, insert, lift); 'joint' sweeps the joints between two poses (transfer).
  function program(a, steps) {
    let T = 0;
    const st = steps.map(s => { const o = Object.assign({}, s, { t0: T, pose: solveArm(a, s.P, s.phi, s.open, [0, 0, 0, 0, 0]) }); T += s.d; return o; });
    const out = [0, 0, 0, 0, 0], P = new THREE.Vector3();
    return {
      period: T,
      at(t) {
        const u = ((t % T) + T) % T;
        let k = 0;
        while (k < st.length - 1 && st[k + 1].t0 <= u) k++;
        const b = st[k], A = st[(k + st.length - 1) % st.length], e = smooth(clamp((u - b.t0) / b.d));
        if (b.mode === 'joint') {
          const dy = Math.atan2(Math.sin(b.pose[0] - A.pose[0]), Math.cos(b.pose[0] - A.pose[0]));   // the short way round
          out[0] = A.pose[0] + dy * e;
          for (let j = 1; j < 5; j++) out[j] = A.pose[j] + (b.pose[j] - A.pose[j]) * e;
        } else {
          P.copy(A.P).lerp(b.P, e);
          solveArm(a, P, A.phi + (b.phi - A.phi) * e, A.open + (b.open - A.open) * e, out);
        }
        return { pose: out, u };
      },
    };
  }
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ───── fallbacks, used only if figures.js could not load ───── */
  function plainHuman(parent) {
    const g = new THREE.Group(); parent.add(g);
    const m = mats.red;
    mesh(new THREE.CapsuleGeometry(0.07, 0.74, 6, 16), m, -0.095, 0.46, 0, g);
    mesh(new THREE.CapsuleGeometry(0.07, 0.74, 6, 16), m, 0.095, 0.46, 0, g);
    mesh(new THREE.CapsuleGeometry(0.165, 0.5, 8, 20), m, 0, 1.13, 0, g);
    mesh(new THREE.SphereGeometry(0.125, 24, 16), m, 0, 1.64, 0, g);
    halo(g, glow.red, 2.4, 0, 1.1, -0.2);
    return { group: g, update() {} };
  }
  function plainTruck(parent) {
    const g = new THREE.Group(); parent.add(g);
    rbox(2.7, 1.12, 1.0, 0.24, mats.shell, 0, 0.78, 0, g);
    rbox(0.08, 0.34, 0.84, 0.03, mats.face, -1.33, 1.0, 0, g);
    const wheel = new THREE.CylinderGeometry(0.17, 0.17, 0.12, 20);
    for (const wx of [-0.85, 0.85]) for (const wz of [-0.42, 0.42]) { const w = new THREE.Mesh(wheel, mats.graphite); w.rotation.x = PI / 2; w.position.set(wx, 0.17, wz); g.add(w); }
    return { group: g, update() {} };
  }
  const figKit = { RoundedBox, envMats, get boxGeo() { return order.boxGeo; }, mats: { led: mats.led, shell: mats.shell, satin: mats.satin, graphite: mats.graphite, face: mats.face, platinum: mats.platinum, card: mats.card }, glowTex, fadeTex };
  const makeHuman = (g) => { try { if (figures?.buildHuman) { const h = figures.buildHuman(THREE, figKit); g.add(h.group); return h; } } catch (e) { console.warn('figures: human', e); } return plainHuman(g); };
  const makeTruck = (g) => { try { if (figures?.buildTruck) { const t = figures.buildTruck(THREE, figKit); g.add(t.group); return t; } } catch (e) { console.warn('figures: truck', e); } return plainTruck(g); };

  /* ───── stands: designed equipment from stands.js. Each one builds whole or not at all; on null or an error
     the station keeps its plain boxes. update(t, dt, work) gets the station's live cycle (see each station). ───── */
  let standKit = null;
  try { standKit = stands?.createStands ? stands.createStands(THREE, { RoundedBox, mats, glowTex, mobile }) : null; } catch (e) { console.warn('stands', e); }
  const makeStand = (id, g) => { try { return standKit?.build(id, g) || null; } catch (e) { console.warn('stands: ' + id, e); return null; } };

  /* ───────────────────────── the ten stations ───────────────────────── */
  const builders = [
    /* 01 — tender: documents arrive, the agent reads each one; the right ones go on, the rest drop */
    (g) => {
      ground(g);
      const a = agent(g, 0.15, 0.25);
      const D = mobile ? 8 : 10;
      // a sheet: A-size, with a slight curl across its width
      const pg = new THREE.PlaneGeometry(0.24, 0.34, 8, 1);
      { const pp = pg.attributes.position; for (let i = 0; i < pp.count; i++) { const x = pp.getX(i) / 0.12; pp.setZ(i, -0.02 * x * x); } pg.computeVertexNormals(); }
      const sheets = [new THREE.InstancedMesh(pg, mats.docA, Math.ceil(D / 2)), new THREE.InstancedMesh(pg, mats.docB, Math.floor(D / 2))];
      sheets.forEach(m => g.add(m));
      const cards = { setMatrixAt: (k, m) => sheets[k % 2].setMatrixAt(k >> 1, m) };
      const seeds = Array.from({ length: D }, (_, k) => ({ s: new THREE.Vector3(rnd(-2.9, -2.1), rnd(1.0, 2.3), rnd(-1.3, -0.3)), bad: k % 4 === 0, r: rnd(-0.4, 0.4) }));
      const reader = new THREE.Vector3(0.03, .78, .85), out = new THREE.Vector3(1.9, 0.4, 0.9), drop = new THREE.Vector3(-0.4, 0.01, 1.1);
      const stand = makeStand('01', g);
      const work = { accepted: 0, rejected: 0, active: 0, dark: 0, focus: 0 }, lastF = new Float32Array(D).fill(-1);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), ctl = new THREE.Vector3(), look = new THREE.Vector3();
      const bez = (a0, c, b0, f, o) => o.set(0, 0, 0).addScaledVector(a0, (1 - f) * (1 - f)).addScaledVector(c, 2 * f * (1 - f)).addScaledVector(b0, f * f);
      return (t, dt, ctx) => {
        let best = -1, scan = 0;
        seeds.forEach((d, k) => {
          const f = ((t * 0.2 + k / D) % 1 + 1) % 1;
          if (lastF[k] >= 0 && f < lastF[k] - 0.5) { if (d.bad) work.rejected++; else work.accepted++; }   // a card finished: filed or dropped
          lastF[k] = f;
          let s = 1, tilt = 0, spin = 0;
          if (f < 0.55) {
            const x = f / 0.55;
            ctl.copy(d.s).lerp(reader, 0.5); ctl.y += 0.36;
            bez(d.s, ctl, reader, smooth(x), v);
            s = x < 0.85 ? 1 : 1 - (x - 0.85) * 2.2; tilt = (1 - x) * d.r + Math.sin(t * 5.3 + k * 1.7) * 0.22 * (1 - x);   // a sheet flutters on the way in, steadies to be read
            v.y += Math.sin(t * 3.1 + k) * 0.04 * (1 - x);
            if (f > best && x > 0.3) { best = f; look.copy(v); scan = smooth(clamp((x - 0.7) / 0.25)); }
          } else if (d.bad) {
            const x = (f - 0.55) / 0.45;
            v.copy(reader).lerp(drop, smooth(x)); s = 1 - x * 0.6; tilt = x * 1.4; spin = x * x * 2.6;   // turned down: it slides off, spinning, onto the plate
          } else {
            const x = (f - 0.55) / 0.45;
            ctl.copy(reader).lerp(out, 0.5); ctl.y += 0.14;
            bez(reader, ctl, out, smooth(x), v);
            s = x < 0.15 ? 0.67 + x * 2.2 : 1 - Math.max(0, x - 0.8) * 5; tilt = x * 0.4;
          }
          e.set(-0.25 + tilt * 0.5, d.r + f * 0.8 + spin, tilt * 0.3); q.setFromEuler(e); sc.setScalar(Math.max(0.001, s));
          m4.compose(v, q, sc); cards.setMatrixAt(k, m4);
        });
        sheets[0].instanceMatrix.needsUpdate = sheets[1].instanceMatrix.needsUpdate = true;
        if (best < 0) look.set(-1.5, 1.6, -0.6);
        agentTick(a, t, dt, look, scan, 0);
        if (stand) { work.active = scan; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 02 — costing: the price rises in white columns; the agent points at each line as it is added */
    (g) => {
      ground(g);
      const a = agent(g, -0.8, 0.3, 0.35);
      const stand = makeStand('02', g);
      if (!stand) rbox(1.7, 0.07, 0.48, 0.03, mats.satin, 0.62, 0.035, 0, g);
      const work = { k: 0, growing: -1, cyc: 0, dark: 0, focus: 0 };
      // the part itself, in five slices: whole on the bench, then drawn apart over the sockets, and every slice is lifted by
      // the column of its own cost
      const HF = order.HALF, SL = 2 * HF / 5, slices = [], cols = [];
      for (let k = 0; k < 5; k++) {
        const x0 = -HF + k * SL, pr = [new THREE.Vector2(0, 0)], n = 56;
        for (let i = 0; i <= n; i++) { const x = x0 + SL * i / n, th = x > -HF + 0.01 && x < -0.15 ? 0.007 * (2 * Math.abs(((x / 0.028) % 1 + 1) % 1 * 2 - 1) - 1) : 0; pr.push(new THREE.Vector2(order.radiusAt(x) + th, SL * i / n)); }
        pr.push(new THREE.Vector2(0, SL));
        const geo = new THREE.LatheGeometry(pr, mobile ? 28 : 44); geo.translate(0, -SL / 2, 0); geo.rotateZ(-PI / 2);
        slices.push(mesh(geo, mats.sliceA || (mats.sliceA = Object.assign(mats.platinum.clone(), { side: THREE.DoubleSide, roughness: 0.3 })), 0, 0, 0, g));
        cols.push(cyl(0.075, 0.075, 1, mats.shell, 0.08 + k * 0.27, 0.5, 0, g, 28));
      }
      envMats.push(mats.sliceA);
      const total = rbox(1.45, 0.018, 0.018, 0.008, mats.led, 0.62, 1.4, 0.32, g);
      const HC = [0.4, 0.7, 0.26, 0.9, 0.54], SUM = 2.8;
      const clk = order.clock(8, q => clamp(q / 0.56) * 7);
      const look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const cyc = clk.tick(dt, progress(ctx, 1)).u / 8;
        const home = cyc > 0.9 ? smooth((cyc - 0.9) / 0.1) : 0, apart = smooth(clamp((cyc - 0.03) / 0.11)) * (1 - smooth(clamp((cyc - 0.95) / 0.05)));
        let sum = 0, growing = -1;
        cols.forEach((c, k) => {
          const lin = clamp((cyc - 0.15 - k * 0.12) / 0.14);
          if (lin > 0 && lin < 1) growing = k;
          const h = Math.max(0.01, HC[k] * smooth(lin) * (1 - home)); sum += h;
          c.scale.y = h; c.position.y = 0.07 + h / 2; c.visible = h > 0.02;
          slices[k].position.set(THREE.MathUtils.lerp(0.62 + (k - 2) * SL, 0.08 + k * 0.27, apart), 0.07 + h + order.radiusAt(-HF + (k + 1) * SL - 0.004) + 0.05 * apart * (h < 0.02 ? 1 : 0) + 0.002, 0);
          slices[k].rotation.x = 0;
        });
        total.position.y = 0.42 + sum * 0.36; total.scale.x = 0.25 + 0.75 * clamp(sum / SUM); total.visible = sum > 0.08;
        if (growing >= 0) look.copy(slices[growing].position); else look.set(0.62, 0.5 + sum * 0.2, 0.1);
        agentTick(a, t, dt, look, growing >= 0 ? 0.5 : 0, growing >= 0 ? 1 : 0);
        if (stand) { work.k = clamp(sum / SUM); work.growing = growing; work.cyc = cyc; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 03 — finance: red roubles and platinum coins rise from the vault and travel with the order */
    (g) => {
      ground(g);
      const a = agent(g, 1.3, 0.35, -0.6);
      const prof = [[0, 0], [0.5, 0], [0.52, 0.025], [0.5, 0.62], [0.47, 0.66], [0, 0.66]].map(([x, y]) => new THREE.Vector2(x, y));
      const stand = makeStand('03', g);
      if (!stand) {
        mesh(new THREE.LatheGeometry(prof, 48), mats.shell, -0.35, 0, 0, g);
        cyl(0.43, 0.43, 0.01, mats.face, -0.35, 0.665, 0, g, 48);
        ring(0.43, 0.006, mats.led, -0.35, 0.672, 0, g);
      }
      const work = { launch: 0, dark: 0, focus: 0 };
      // coins: each leaves the vault's mouth, flips through the air and lands flat on one of three stacks;
      // near the end of the count the stacks slide away with the order and the next count begins
      const NC = 18, STK = 1, C = 9, FLY = 0.8;
      const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.107, 0.107, 0.026, mobile ? 28 : 40, 1), [mats.coinEdge, mats.coinFace, mats.coinFace], NC);
      g.add(coins);
      // one stack, exactly the billet's size: when it is complete, the money becomes the steel it has paid for
      const stacks = [V3(0.46, 0.045, 0.62)];
      cyl(0.2, 0.21, 0.045, mats.graphite, 0.46, 0.0225, 0.62, g, 40);
      const steel = order.part(true); steel.u.uCut.value = 0; steel.g.scale.setScalar(0.62); steel.g.rotation.z = PI / 2; steel.g.position.set(0.46, 0.045 + 0.26, 0.62); g.add(steel.g);
      const sweep = ring(0.135, 0.006, mats.led, 0.46, 0.1, 0.62, g);
      const clk = order.clock(C, q => clamp(q / 0.54) * 7.2);
      const mouth = V3(-0.35, 0.6, 0);
      const cs = Array.from({ length: NC }, (_, k) => ({ j: k % STK, l: Math.floor(k / STK), t0: 0.2 + k * (4.0 / NC), flips: 1 + (k % 2), yaw: rnd(0, PI), jx: rnd(-0.006, 0.006), jz: rnd(-0.006, 0.006), arc: rnd(0.55, 0.7) }));
      // roubles: solid, bevelled, red; they circle above the vault and swing as they turn to the room
      const shp = new THREE.Shape();
      shp.moveTo(0, 0); shp.lineTo(0.16, 0); shp.lineTo(0.16, 0.2); shp.lineTo(0.5, 0.2); shp.lineTo(0.5, 0.32); shp.lineTo(0.16, 0.32); shp.lineTo(0.16, 0.46); shp.lineTo(0.38, 0.46);
      shp.absarc(0.38, 0.73, 0.27, -PI / 2, PI / 2, false);
      shp.lineTo(0, 1); shp.lineTo(0, 0.32); shp.lineTo(-0.12, 0.32); shp.lineTo(-0.12, 0.2); shp.lineTo(0, 0.2); shp.lineTo(0, 0);
      const bowl = new THREE.Path(); bowl.moveTo(0.16, 0.6); bowl.lineTo(0.38, 0.6); bowl.absarc(0.38, 0.73, 0.13, -PI / 2, PI / 2, false); bowl.lineTo(0.16, 0.86); bowl.lineTo(0.16, 0.6);
      shp.holes.push(bowl);
      const rubGeo = new THREE.ExtrudeGeometry(shp, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.022, bevelSegments: 3, curveSegments: mobile ? 10 : 16 });
      rubGeo.center();
      const NR = 1;                                                        // one sign over the vault
      const rub = new THREE.InstancedMesh(rubGeo, mats.ruble, NR);
      rub.frustumCulled = false;
      g.add(rub);
      const o = V3(-0.35, 0.72, 0), look = V3(-0.35, 1.7, 0);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), yAx = V3(0, 1, 0);
      return (t, dt, ctx) => {
        let launch = 0;
        const tc = clk.tick(dt, progress(ctx, 2)).u;
        const turn = smooth(clamp((tc - 5.3) / 1.1)), away = 0, gone = smooth(clamp((tc - (C - 0.9)) / 0.7));
        steel.g.visible = turn > 0.001 && gone < 0.99; steel.u.uGrow.value = turn; steel.g.position.y = 0.305 - gone * 0.6;
        sweep.visible = turn > 0.001 && turn < 0.999; sweep.position.y = 0.045 + turn * 0.52;
        cs.forEach((c, k) => {
          const S = stacks[c.j], restY = S.y + 0.0135 + c.l * 0.0289, f = (tc - c.t0) / FLY;
          let s = 1;
          if (f < 0) { v.copy(mouth); s = 0.001; e.set(0, 0, 0); }
          else if (f < 1) {
            if (f < 0.12) launch = Math.max(launch, 1 - f / 0.12);   // a coin just left the vault
            v.set(mouth.x + (S.x + c.jx - mouth.x) * f, mouth.y + (restY - mouth.y) * f + c.arc * 4 * f * (1 - f), mouth.z + (S.z + c.jz - mouth.z) * f);
            e.set(f * TAU * c.flips, c.yaw, 0); s = clamp(f * 8);
          } else {
            const b = f < 1.3 ? Math.sin((f - 1) / 0.3 * PI) * 0.012 * (1.3 - f) / 0.3 : 0;   // a small bounce as it lands
            v.set(S.x + c.jx, restY + b, S.z + c.jz); e.set(0, c.yaw, 0);
          }
          if (turn > 0 && turn * 18 > c.l + 0.4) s = 0;                             // swept: this coin is steel now
          if (away > 0) { v.x += away * 1.5; v.y += Math.sin(away * PI) * 0.12; s *= 1 - away; }
          q.setFromEuler(e); sc.setScalar(Math.max(0.001, s));
          m4.compose(v, q, sc); coins.setMatrixAt(k, m4);
        });
        coins.instanceMatrix.needsUpdate = true;
        const qf = faceCamera(g, ctx.camera);
        for (let k = 0; k < NR; k++) {
          const a0 = t * 0.42 + k * TAU / NR;
          v.set(o.x, 1.32 + Math.sin(t * 1.3) * 0.04, o.z);
          q2.setFromAxisAngle(yAx, Math.sin(t * 0.9 + k * 1.3) * 0.75);
          q.copy(qf).multiply(q2);
          sc.setScalar(0.62);
          m4.compose(v, q, sc); rub.setMatrixAt(k, m4);
        }
        rub.instanceMatrix.needsUpdate = true;
        look.set(0.46, 0.15 + 0.4 * clamp(tc / 5), 0.62);
        agentTick(a, t, dt, look, turn > 0 && turn < 1 ? 0.8 : 0.2, turn > 0 && turn < 1 ? 1 : 0);
        if (stand) { work.launch = launch; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 04 — CAD: the agent scans the part into being, layer by layer, its fin raised */
    (g) => {
      ground(g);
      const a = agent(g, -0.9, 0.35, 0.55);
      const stand = makeStand('04', g);
      if (!stand) rbox(1.0, 0.56, 0.74, 0.06, mats.satin, 0.5, 0.28, 0.05, g);
      const work = { k: 0, active: 0, dark: 0, focus: 0, cyc: 0, spin: 0 };
      // the customer's part itself, standing on its pin: it grows out of the drawing that lies on the table
      const S4 = 0.9, part = order.model(); part.g.position.set(0.5, 0.612 + order.HALF * S4, 0.05); part.g.rotation.z = PI / 2; part.g.scale.setScalar(S4); g.add(part.g);
      const clk = order.clock(6.5, q => smooth(clamp(q / 0.52)) * 4.4);
      const scan = ring(0.3, 0.006, mats.led, 0.5, 0.6, 0.05, g);
      const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const beam = new THREE.Line(beamGeo, mats.line); g.add(beam);
      const spot = halo(g, glow.white, 0.42, 0, 0, 0);
      const tip = new THREE.Vector3(), look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const q = progress(ctx, 3), cyc = clk.tick(dt, q).u / 6.5;
        const rise = smooth(clamp(cyc / 0.6));
        const fade = cyc > 0.9 ? smooth((cyc - 0.9) / 0.1) : 0, yLocal = 0.612 + rise * 2 * order.HALF * S4;
        part.detail(ctx && ctx.focus > 0.02);
        part.u.uGrow.value = rise * (1 - fade); part.g.visible = rise > 0.002 && !(q > 0.62 && q < 1.05);
        part.mesh.rotation.x = t * 0.3;
        const scanning = cyc > 0.004 && cyc < 0.62;
        scan.position.y = yLocal; scan.visible = scanning; scan.scale.setScalar(0.72 + 0.28 * smooth(rise));
        look.set(0.5, scanning ? yLocal : 0.9, 0.05);
        agentTick(a, t, dt, look, scanning ? 1 : 0, scanning ? 1 : 0);
        beam.visible = spot.visible = scanning && a.raise > 0.6;
        if (stand) {
          work.k = rise; work.active = scanning ? 1 : 0; work.cyc = cyc; work.spin = part.mesh.rotation.x;
          work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0;
          stand.update(t, dt, work);
        }
        if (beam.visible) {
          const ang = t * 2.4;
          finTip(a, g, tip);
          const rr = order.radiusAt((rise * 2 - 1) * order.HALF) * S4, hx = 0.5 + Math.cos(ang) * rr, hz = 0.05 + Math.sin(ang) * rr;
          beamGeo.attributes.position.setXYZ(0, tip.x, tip.y, tip.z);
          beamGeo.attributes.position.setXYZ(1, hx, yLocal, hz);
          beamGeo.attributes.position.needsUpdate = true;
          spot.position.set(hx, yLocal, hz);
        }
      };
    },

    /* 05 — G-code: the agent follows the tool along the toolpath before any metal is cut */
    (g) => {
      ground(g);
      const a = agent(g, -1.05, 0.35, 0.5);
      const stand = makeStand('05', g);
      if (!stand) { rbox(1.3, 0.62, 0.95, 0.08, mats.satin, 0.3, 0.31, 0, g); rbox(1.0, 0.26, 0.7, 0.04, mats.platinum, 0.3, 0.75, 0, g); }
      const work = { k: 0, active: 1, dark: 0, focus: 0, x: 0.3, z: 0 };
      // the programme runs in simulation first: inside the billet's transparent envelope the part appears behind the tool,
      // and the tool leaves its path in the air. No metal is touched here
      const S5 = 0.95, CX = 0.3, CY = 0.8, sim = order.model(), env = order.ghost(true);
      for (const o of [sim, env]) { o.g.position.set(CX, CY, 0); o.g.scale.setScalar(S5); g.add(o.g); }
      const TURNS = 30, SEG = 26, NPT = TURNS * SEG, hp = new Float32Array((NPT + 1) * 3);
      for (let i = 0; i <= NPT; i++) { const x = (i / NPT * 2 - 1) * order.HALF, a0 = i / SEG * TAU, r = order.radiusAt(x) + 0.02; hp[i * 3] = x; hp[i * 3 + 1] = Math.cos(a0) * r; hp[i * 3 + 2] = Math.sin(a0) * r; }
      const path = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(hp, 3)), mats.line);
      path.frustumCulled = false; sim.g.add(path);
      const tool = new THREE.Group(); g.add(tool);
      cyl(0.028, 0.028, 0.5, mats.graphite, 0, 0.3, 0, tool, 16);
      mesh(new THREE.ConeGeometry(0.028, 0.06, 16), mats.platinum, 0, 0.03, 0, tool).rotation.x = PI;
      halo(tool, glow.white, 0.3, 0, 0.0, 0);
      const clk = order.clock(12, q => clamp(q / 0.54) * 10.4), look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const q = progress(ctx, 4), u = clk.tick(dt, q).u, k = clamp((u - 0.4) / 9.6), rest = smooth(clamp((u - 10.1) / 0.8));
        const away = q > 0.62 && q < 1.05, waiting = clk.near && q < 0;
        sim.g.visible = env.g.visible = !away && !waiting;
        sim.detail(ctx && ctx.focus > 0.02); env.detail(ctx && ctx.focus > 0.02);
        sim.u.uCut.value = 1; sim.u.uGrow.value = Math.max(0.001, k);
        path.geometry.setDrawRange(0, Math.floor(k * NPT) + 1);
        sim.mesh.rotation.x = path.rotation.x = env.mesh.rotation.x = -t * 1.1;
        const x = (k * 2 - 1) * order.HALF;
        tool.position.set(CX + x * S5 * (1 - rest), CY + (order.radiusAt(x) + 0.012) * S5 + 0.16 * Math.max(rest, 1 - smooth(clamp(u / 0.4))), 0);
        look.copy(tool.position);
        agentTick(a, t, dt, look, 0.6, 0);
        if (stand) {
          work.k = k; work.x = tool.position.x; work.z = 0;
          work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0;
          stand.update(t, dt, work);
        }
      };
    },

    /* 06 — supply: the agent checks stock; a mobile robot brings the blank to the line */
    (g) => {
      ground(g, 4.6, 3.2);
      const a = agent(g, -1.95, 0.75, 0.6);
      const stand = makeStand('06', g);
      if (!stand) {
        const rack = new THREE.Group(); rack.position.set(-0.9, 0, -0.8); g.add(rack);
        for (const px of [-0.78, 0.78]) for (const pz of [-0.28, 0.28]) rbox(0.05, 2.0, 0.05, 0.02, mats.shell, px, 1.0, pz, rack);
        const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.075, 0.56, 20), mats.platinum, 12);
        const m4 = new THREE.Matrix4(), qb = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PI / 2), one = new THREE.Vector3(1, 1, 1);
        let n = 0;
        for (const sy of [0.45, 1.05, 1.65]) {
          rbox(1.62, 0.04, 0.62, 0.015, mats.satin, 0, sy, 0, rack);
          for (let k = 0; k < 4; k++) bars.setMatrixAt(n++, m4.compose(v1.set(-0.54 + k * 0.36, sy + 0.1, 0), qb, one));
        }
        rack.add(bars);
      }
      const work = { carry: 0, near: 0, ang: 0, dark: 0, focus: 0 };
      // a cart with the hall's own arm on it: it reaches into the rack, takes one billet, drives to the line and stands the
      // billet on the plate, in the ghost of the part
      const agv = new THREE.Group(); g.add(agv);
      const agvSh = mesh(blobGeo, mats.blob, 0, 0.006, 0, agv); agvSh.rotation.x = -PI / 2; agvSh.scale.set(1.2, 0.95, 1);
      rbox(0.86, 0.22, 0.6, 0.09, mats.shell, 0, 0.17, 0, agv);
      rbox(0.7, 0.05, 0.46, 0.02, mats.graphite, 0, 0.055, 0, agv);
      for (const s of [-1, 1]) rbox(0.02, 0.035, 0.4, 0.01, mats.led, s * 0.43, 0.17, 0, agv);
      cyl(0.045, 0.045, 0.05, mats.graphite, 0.33, 0.3, 0.18, agv, 20);
      const lring = ring(0.047, 0.006, mats.led, 0.33, 0.325, 0.18, agv);
      const AS = 0.6, ra = arm(g, 0, 0, AS); ra.root.position.y = 0.275;
      const bar = order.part(true); bar.u.uCut.value = 0; bar.g.scale.setScalar(0.62 / AS); bar.g.position.y = 0.12 / AS; bar.g.rotation.z = PI / 2; ra.held.add(bar.g);
      // seconds · the cart's x, z · the grip from the cart: how far, how high, which way · the tool's pitch · the fingers
      const KEY = [
        [0.0, -0.36, 0.04, 0.42, 0.8, PI, PI / 2, 1], [0.6, -0.36, 0.04, 0.42, 0.577, PI, PI / 2, 1], [1.15, -0.36, 0.04, 0.75, 0.577, PI, PI / 2, 1],
        [1.4, -0.36, 0.04, 0.75, 0.577, PI, PI / 2, 0], [1.6, -0.36, 0.04, 0.75, 0.62, PI, PI / 2, 0], [2.3, -0.36, 0.45, 0.4, 0.68, PI, PI / 2, 0],
        [3.5, 0.74, 1.0, 0.81, 1.02, PI / 2, PI, 0], [4.15, 0.74, 1.0, 0.81, 0.6304, PI / 2, PI, 0], [4.4, 0.74, 1.0, 0.81, 0.6304, PI / 2, PI, 1],
        [5.0, 0.74, 1.0, 0.81, 1.02, PI / 2, PI, 1], [5.4, 0.74, 1.0, 0.6, 1.05, PI / 2, PI, 1]];
      const K = new Float64Array(8), out = [0, 0, 0, 0, 0], T0 = 0.04, T1 = 0.76;
      const look = new THREE.Vector3(), P6 = new THREE.Vector3();
      let wait = 0;
      return (t, dt, ctx) => {
        const q = progress(ctx, 5), here = q > -1 && q < 1.05, v = clamp((q - T0) / (T1 - T0)) * 5.4;
        wait = damp(wait, here ? 1 : 0, 1 - Math.exp(-dt * 3)); if (q >= -0.1 && here) wait = Math.max(wait, clamp(0.7 + (q + 0.1) * 3));
        let i = 0; while (i < KEY.length - 2 && KEY[i + 1][0] <= v) i++;
        const A0 = KEY[i], B0 = KEY[i + 1], f = smooth(clamp((v - A0[0]) / (B0[0] - A0[0])));
        for (let j = 1; j < 8; j++) K[j] = A0[j] + (B0[j] - A0[j]) * f;
        // nobody near: it goes along the shelves and looks them over
        const idle = [0, -0.9 + Math.sin(t * 0.35) * 0.55, 0.3, 0.44 + 0.05 * Math.sin(t * 0.9), 0.85 + 0.25 * Math.sin(t * 0.5), PI, PI / 2, 1];
        for (let j = 1; j < 8; j++) K[j] = idle[j] + (K[j] - idle[j]) * wait;
        agv.position.set(K[1], 0, K[2]); ra.root.position.x = K[1]; ra.root.position.z = K[2];
        P6.set(K[1] + Math.sin(K[5]) * K[3], K[4], K[2] + Math.cos(K[5]) * K[3]);
        const ps = solveArm(ra, P6, K[6], K[7], out); ps[0] = K[5]; setPose(ra, ps);
        lring.scale.setScalar(1 + 0.15 * Math.sin(t * 8));
        const has = here && v >= 1.3;
        bar.g.visible = has && q < orders.PLACED;
        look.copy(P6);
        const near = here && v > 0.4 && v < 1.6 ? 1 : 0;
        agentTick(a, t, dt, look, 0.2, near);
        if (stand) { work.carry = has ? 1 : 0; work.near = near; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 07 — the human: one decision, under the only light left */
    (g) => {
      const h = makeHuman(g);
      return (t, dt, ctx) => h.update(t, dt, ctx.human, ctx.dark);
    },

    /* 08 — production: the arm loads the machine; the cutting zone glows, sparks leave it */
    (g) => {
      ground(g, 4.6, 3.2);
      const stand = makeStand('08', g);
      const winMat = new THREE.MeshBasicMaterial({ color: 0xffe4c8, fog: true });
      if (!stand) {
        rbox(1.75, 1.5, 1.25, 0.14, mats.shell, 0.8, 0.75, -0.35, g);
        rbox(1.1, 0.6, 0.03, 0.03, winMat, 0.8, 1.0, 0.285, g);
        rbox(0.9, 0.04, 0.03, 0.015, mats.led, 0.8, 1.55, 0.285, g);
      }
      const work = { cutting: 0, flick: 0, u: 0, period: 11, door: 0, dark: 0, focus: 0 };
      const winGlowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffb070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
      const winGlow = new THREE.Sprite(winGlowMat); winGlow.position.set(0.8, 1.0, 0.1); winGlow.scale.set(1.1, 0.8, 1); g.add(winGlow);
      const NS = mobile ? 30 : 70;
      const sg = new THREE.BufferGeometry(); const sp = new Float32Array(NS * 3); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffb060, size: 0.018, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
      sparks.frustumCulled = false;
      g.add(sparks);
      const ss = Array.from({ length: NS }, () => ({ v: new THREE.Vector3(rnd(-1.0, 0.5), rnd(0.2, 1.5), rnd(-0.5, 0.32)), ph: rnd(0, 0.8) }));
      // the arm faces the machine's side hatch; the feeder tray is to its left
      const a = arm(g, -1.0, -0.05, 0.95);
      const TRAY = V3(-1.62, 0.64, 0.55), LOAD = V3(0.2, 0.85, 0.05), OUTSIDE = V3(-0.32, 0.85, 0.05);
      // two ways to the same machine: from the feeder while nobody is near, from the docked plate when the order comes
      const OVER8 = V3(-1.62, 1.3, 0.55), DOCK = V3(-1.62, 0.94, 0.55);
      const [prog, progDock] = [TRAY, DOCK].map(PICK => program(a, [
        { d: 0.6, mode: 'line', P: PICK, phi: PI, open: 1 },                          // 0.00 down onto the blank
        { d: 0.25, mode: 'line', P: PICK, phi: PI, open: 0 },                         // 0.60 grip
        { d: 0.5, mode: 'line', P: OVER8, phi: PI, open: 0 },                         // 0.85 lift it out of the feeder
        { d: 1.1, mode: 'joint', P: OUTSIDE, phi: PI / 2, open: 0 },                  // 1.35 swing to the hatch, level
        { d: 0.6, mode: 'line', P: LOAD, phi: PI / 2, open: 0 },                      // 2.45 in through the open hatch
        { d: 0.25, mode: 'line', P: LOAD, phi: PI / 2, open: 1 },                     // 3.05 release in the chuck
        { d: 0.5, mode: 'line', P: OUTSIDE, phi: PI / 2, open: 1 },                   // 3.30 back out
        { d: 1.1, mode: 'joint', P: OVER8, phi: PI, open: 1 },                        // 3.80 back over the feeder
        { d: 6.1, mode: 'line', P: OVER8, phi: PI, open: 1 },                         // 4.90 wait for the machine
      ]));
      if (!stand) rbox(0.56, 0.5, 0.56, 0.05, mats.satin, -1.62, 0.25, 0.55, g);
      // the billet is the order's own part, still uncut. It rides the gripper, then the chuck; the tool turns it into the sub
      const S8 = 0.62, GRIP = 0.12, pc = order.part(); pc.g.scale.setScalar(S8); g.add(pc.g);
      const upQ = new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), PI / 2), dnQ = new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), -PI / 2);
      const inDir = V3(LOAD.x - a.root.position.x, 0, LOAD.z - a.root.position.z).normalize(), inQ = new THREE.Quaternion().setFromUnitVectors(V3(1, 0, 0), inDir), id = new THREE.Quaternion();
      const DROP8 = LOAD.clone().addScaledVector(inDir, GRIP), WORK = V3(0.74, 0.87, 0.02), HL = order.HALF * S8;
      const chuck = new THREE.Group(); g.add(chuck);
      { const c1 = cyl(0.17, 0.17, 0.11, mats.graphite, 0.055, 0, 0, chuck, 40); c1.rotation.z = PI / 2; }
      const quill = cyl(0.12, 0.12, 1, mats.platinum, 0, 0, 0, chuck, 32); quill.rotation.z = PI / 2;      // reaches from the chuck to the wall, never through it
      const jaws = new THREE.Group(); chuck.add(jaws);
      for (let k = 0; k < 3; k++) { const j = new THREE.Group(); j.rotation.x = k * TAU / 3; jaws.add(j); rbox(0.1, 0.05, 0.05, 0.008, mats.satin, -0.02, 0.132, 0, j); }
      const turret = new THREE.Group(); g.add(turret);
      rbox(0.07, 0.3, 0.07, 0.01, mats.graphite, 0, 0.21, 0, turret); rbox(0.03, 0.07, 0.03, 0.006, mats.hot, 0, 0.035, 0, turret);
      const clk = order.clock(11, q => (q < 0.26 ? q / 0.26 * 4.4 : 4.4 + Math.min(1, (q - 0.26) / 0.3) * 5.3));
      const warm = new THREE.Color(0xffd2a0), dim = new THREE.Color(0x8fa0b0);
      let held = false;
      return (t, dt, ctx) => {
        const q = progress(ctx, 7), u = clk.tick(dt, q).u, near = clk.near, away = q > 0.8 && q < 1.05;
        // for the order the arm also takes the finished part out: the loading, played backwards, down to the plate. v is the arm's own time
        const back = near ? clamp((q - 0.57) / 0.21) : 0, v = back > 0 ? 4.9 - 4.3 * back - 0.6 * clamp((q - 0.8) / 0.1) : u;
        const { pose } = (near ? progDock : prog).at(near && q < 0 ? 0 : Math.max(0, v));
        setPose(a, pose);
        const inHand = v >= 0.85 && v < 3.3, inside = v >= 3.3;
        const grab = smooth(clamp((v - 3.35) / 0.55)), leave = near ? 0 : smooth(clamp((u - 10.1) / 0.7));
        if (inHand !== held) { (inHand ? a.held : g).add(pc.g); held = inHand; }
        const cut = clamp((u - 4.5) / 5.1), cutting = u >= 4.5 && cut < 1 && !away;
        if (inHand) { pc.g.position.set(0, GRIP, 0); pc.g.quaternion.copy(upQ); }
        else if (inside) { pc.g.position.copy(DROP8).lerp(WORK, grab); pc.g.position.x += leave * 1.1; pc.g.quaternion.copy(inQ).slerp(id, grab); }
        else { pc.g.position.set(TRAY.x, near ? DOCK.y - GRIP : TRAY.y - GRIP - 0.5 * (1 - smooth(clamp(u / 0.5))), TRAY.z); pc.g.quaternion.copy(dnQ); }
        pc.g.visible = !away && !(near && q < 0) && leave < 0.99;
        pc.detail(ctx.focus > 0.02);
        pc.u.uCut.value = cut;
        const spin = inside && grab > 0.95 && !away && back === 0 ? 1 : 0;
        if (spin) pc.mesh.rotation.x -= dt * (cutting ? 17 : 2.2); else if (!inside) pc.mesh.rotation.x = 0;
        jaws.rotation.x = pc.mesh.rotation.x;
        // the spindle comes for the billet, then draws it to the middle of the window
        const reach = smooth(clamp((v - 2.9) / 0.45));
        chuck.position.set(v < 3.35 ? THREE.MathUtils.lerp(1.36, DROP8.x + HL - 0.05, reach) : inside ? pc.g.position.x + HL - 0.05 : 1.36, 0.87, 0.02);
        if (away) chuck.position.x = 1.36;
        chuck.position.x = Math.min(1.36, chuck.position.x);
        { const l = Math.max(0.02, 1.49 - 0.11 - chuck.position.x); quill.scale.y = l; quill.position.x = 0.11 + l / 2; }
        const tx = (cut / 0.9 * 2 - 1) * order.HALF, over = cut > 0.9 ? 1 : 0, busy = smooth(clamp((u - 4.2) / 0.3)) * (1 - smooth(clamp((u - 9.4) / 0.3)));
        turret.position.set(Math.min(WORK.x + Math.min(order.HALF, tx) * S8, chuck.position.x - 0.09), WORK.y + (cut < 0.9 ? order.radiusAt(Math.min(order.HALF, tx)) : order.RAW) * S8 + 0.16 * (1 - busy) + over * 0.02, WORK.z);
        const door = away ? 0 : smooth(clamp((v - 1.9) / 0.55)) * (1 - smooth(clamp((v - 3.8) / 0.4)));
        const flick = cutting ? 0.8 + Math.random() * 0.2 : 0;
        pc.u.uHot.value = flick * 1.3;
        winMat.color.copy(dim).lerp(warm, flick);
        winGlow.position.set(turret.position.x, turret.position.y, 0.16);
        winGlowMat.opacity = (0.25 + 0.55 * ctx.dark) * flick;
        if (stand) { work.cutting = cutting ? 1 : 0; work.flick = flick; work.u = u; work.door = door; work.dark = ctx.dark; work.focus = ctx.focus; stand.update(t, dt, work); }
        ss.forEach((sp_, k) => {
          const tau = ((t * 1.6 + sp_.ph) % 0.5 + 0.5) % 0.5;
          sp[k * 3] = turret.position.x + sp_.v.x * tau;
          sp[k * 3 + 1] = cutting ? turret.position.y + sp_.v.y * tau * 0.6 - 3.4 * tau * tau : -10;
          sp[k * 3 + 2] = WORK.z + sp_.v.z * tau;
        });
        sg.attributes.position.needsUpdate = true;
      };
    },

    /* 09 — packing: each part goes into a box; boxes ride to the pallet */
    (g) => {
      ground(g, 4.6, 3);
      const stand = makeStand('09', g);
      if (!stand) {
        rbox(2.8, 0.5, 0.66, 0.06, mats.satin, 0.25, 0.25, -0.25, g);
        rbox(2.8, 0.03, 0.56, 0.01, mats.graphite, 0.25, 0.515, -0.25, g);
      }
      // every box on the line is one instanced draw: five on the belt, three already on the pallet; their labels another
      const NB = 5, boxes = new THREE.InstancedMesh(order.boxGeo, mats.shell, NB + 3);
      const tags = new THREE.InstancedMesh(new RoundedBox(0.14, 0.06, 0.006, 2, 0.01), mats.led, NB + 3);
      g.add(boxes, tags);
      if (!stand) rbox(0.95, 0.12, 0.95, 0.03, mats.satin, 1.95, 0.06, 0.35, g);
      const work = { u: 0, belt: 0, packed: 0, speed: 0.65, dark: 0, focus: 0 };
      const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), bp = new THREE.Vector3();
      for (let k = 0; k < 3; k++) {                                     // the pallet: packed goods waiting for the truck
        bp.set(1.74 + (k % 2) * 0.44, 0.29 + Math.floor(k / 2) * 0.33, 0.35);
        boxes.setMatrixAt(NB + k, m4.compose(bp, q0, one));
        tags.setMatrixAt(NB + k, m4.compose(bp.setZ(0.35 + 0.213).setY(bp.y + 0.02), q0, one));
      }
      const a = arm(g, -1.05, 0.65, 0.85);
      const FEED = V3(-1.8, 0.6, 0.75), DROP = V3(-1.05, 0.93, -0.25), ABOVE = V3(-1.05, 1.18, -0.25), OVER = V3(-1.8, 1.15, 0.75), DOCK9 = V3(-1.8, 0.811, 0.75);
      const [prog, progDock] = [FEED, DOCK9].map(PICK => program(a, [
        { d: 0.45, mode: 'line', P: PICK, phi: PI, open: 1 },         // 0.00 down onto the part
        { d: 0.2, mode: 'line', P: PICK, phi: PI, open: 0 },          // 0.45 grip
        { d: 0.4, mode: 'line', P: OVER, phi: PI, open: 0 },          // 0.65 lift it out of the feeder
        { d: 0.95, mode: 'joint', P: ABOVE, phi: PI, open: 0 },       // 1.05 swing over the empty box
        { d: 0.4, mode: 'line', P: DROP, phi: PI, open: 0 },          // 2.00 lower it in
        { d: 0.2, mode: 'line', P: DROP, phi: PI, open: 1 },          // 2.40 let go: the part is in the box
        { d: 0.35, mode: 'line', P: ABOVE, phi: PI, open: 1 },        // 2.60 up and clear
        { d: 1.05, mode: 'joint', P: OVER, phi: PI, open: 1 },        // 2.95 back over the feeder (the belt advances meanwhile)
      ]));
      // the finished part, twice: in the gripper and rising in the feeder; the box it goes into stands open until it is in
      const S9 = 0.36, mk9 = (p, y) => { const o = order.part(true); o.g.scale.setScalar(S9); o.g.rotation.z = PI / 2; o.g.position.y = y; p.add(o.g); return o.g; };
      const part = mk9(a.held, 0.1), feed = mk9(g, FEED.y); feed.position.set(FEED.x, FEED.y - 0.1, FEED.z); feed.rotation.z = -PI / 2;
      const open = order.box(); g.add(open.g);
      const inBox = mk9(open.g, 0.006); inBox.rotation.z = -PI / 2;
      const clk = order.clock(4.0, q => clamp(q / 0.5) * 3.95);
      if (!stand) rbox(0.36, 0.5, 0.36, 0.03, mats.satin, FEED.x, 0.25, FEED.z, g);   // the feeder, when the designed stand is missing
      let lastC = -1;
      return (t, dt, ctx) => {
        const q = progress(ctx, 8), { u, c, near } = clk.tick(dt, q), away = q > 0.62 && q < 1.05;
        const { pose } = (near ? progDock : prog).at(near && q < 0 ? 0 : u);
        setPose(a, pose);
        if (lastC >= 0 && c > lastC) work.packed++;
        lastC = c;
        part.visible = u >= 0.65 && u < 2.6;
        // the feeder pushes the next part up once the arm has taken the last one
        feed.visible = u < 0.65 || u >= 1.2;
        if (near && (q < 0 || u >= 0.65)) feed.visible = false;
        feed.position.y = u < 0.65 ? FEED.y - 0.1 : FEED.y - 0.1 - 0.3 * (1 - smooth(clamp((u - 1.2) / 0.6)));
        if (near) feed.position.y = DOCK9.y - 0.1;                             // the order's own part stands on the docked plate
        // the belt indexes one pitch after each drop
        const m = smooth(clamp((u - 2.95) / 0.8));
        for (let j = 0; j < NB; j++) {
          const slot = ((j + c) % NB + NB) % NB;
          let x = -1.05 + 0.65 * slot, y = 0.69, show = true, tagged = slot > 0 || u >= 2.6;
          if (slot < NB - 1) x += 0.65 * m;                                       // advance one step
          else { y = 0.69 - 0.5 * m; show = m < 0.97; }                           // the full box sinks into the outfeed
          if (slot === 0) y = 0.69 - 0.5 * (1 - smooth(clamp(u / 0.7)));         // a new empty box rises through the erector
          bp.set(x, y, -0.25);
          if (slot === 0) { open.g.position.copy(bp); open.g.visible = y > 0.3 && !away; inBox.visible = u >= 2.6; open.close(clamp((u - 2.75) / 0.7)); show = false; }   // this one is drawn open
          boxes.setMatrixAt(j, m4.compose(bp, q0, show && y > 0.3 ? one : zero));
          bp.set(x, y + 0.02, -0.25 + 0.213);
          tags.setMatrixAt(j, m4.compose(bp, q0, show && tagged && y > 0.6 ? one : zero));
        }
        boxes.instanceMatrix.needsUpdate = true;
        tags.instanceMatrix.needsUpdate = true;
        if (stand) { work.u = u; work.belt = 0.65 * (c + m); work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 10 — shipping: the truck was booked before machining ended. It rolls in from the dark, waits at the bay
       while the shipment is loaded (the bar under the gate fills), and leaves on time. One truck, one bay. */
    (g) => {
      const BAY = -0.6;                                                  // the truck's centre while it loads
      const a = agent(g, 3.25, 1.05, -0.5);                              // the logistician: past the trailer's tail, off the lane
      for (const px of [-2.1, 0.9]) rbox(0.12, 2.8, 0.12, 0.04, mats.shell, px, 1.4, -0.9, g);
      rbox(3.12, 0.12, 0.12, 0.04, mats.shell, -0.6, 2.86, -0.9, g);
      rbox(2.86, 0.025, 0.04, 0.01, mats.led, -0.6, 2.78, -0.86, g);           // the gate's light
      // the loading bar along the bay's near edge: a dim track, and a fill that grows from the left while the truck loads
      const BAR = 6.0;
      rbox(BAR, 0.03, 0.09, 0.01, mats.ledDim, BAY, 0.015, 1.0, g);
      const fillGeo = new RoundedBox(BAR, 0.032, 0.092, 2, 0.01); fillGeo.translate(BAR / 2, 0, 0);
      const fill = mesh(fillGeo, mats.led, BAY - BAR / 2, 0.015, 1.0, g);
      // the lane runs through the bay: in from the dark on the right, out to the left
      const road = mesh(new THREE.PlaneGeometry(50, 2.4), mats.road, -6, 0.004, -0.1, g); road.rotation.x = -PI / 2;
      // the bay: flush with the lane (no kerb for the wheels to sink into), drawn in front of it by depth offset
      const bayMat = mats.satin.clone(); bayMat.polygonOffset = true; bayMat.polygonOffsetFactor = -1; bayMat.polygonOffsetUnits = -2;
      const bay = mesh(new THREE.PlaneGeometry(6.2, 2.4), bayMat, BAY, 0.004, -0.1, g); bay.rotation.x = -PI / 2;
      const dashX = [];
      for (let x = 18; x > -28; x -= 1.8) if (Math.abs(x - BAY) > 3.5) dashX.push(x);
      const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.7, 0.06), basic(0x8a949d), dashX.length);
      const m4 = new THREE.Matrix4();
      dashX.forEach((x, k) => { m4.makeRotationX(-PI / 2); m4.setPosition(x, 0.01, -0.1); dash.setMatrixAt(k, m4); });
      g.add(dash);
      const truck = makeTruck(g);
      truck.group.position.set(BAY + 18, 0, -0.1);
      let lastX = truck.group.position.x;
      const look = new THREE.Vector3();
      const clk = order.clock(16, q => (0.3 + 0.28 * clamp((q - 0.1) / 0.4)) * 16);
      return (t, dt, ctx) => {
        const q = progress(ctx, 9), here = q > -0.95 && q < 1.05;
        // the truck is at the bay before the order is, and leaves once the box is aboard
        const f = here ? (q < 0 ? 0.28 * smooth(clamp((q + 0.95) / 0.7)) : q < 0.62 ? clk.tick(dt, q).u / 16 : 0.6 + 0.4 * clamp((q - 0.62) / 0.42)) : clk.tick(dt, -9).u / 16;
        let x, load = 0;
        if (f < 0.28) x = BAY + 18 * Math.pow(Math.max(0, 1 - f / 0.28), 2.2);              // rolls in and settles at the bay
        else if (f < 0.6) { x = BAY; load = smooth(clamp((f - 0.3) / 0.27)); }   // loading
        else { x = BAY - 30 * Math.pow((f - 0.6) / 0.4, 1.8); load = 1; }        // leaves on time, into the dark
        const dx = Math.abs(x - lastX); lastX = x;
        truck.group.position.x = x;
        truck.update(t, dt, dt > 0 && dx < 3 ? dx / dt : 0);
        // the side door: open while the shipment goes in, shut before the truck moves
        const dq = here && q >= -0.12 ? smooth(clamp((q + 0.12) / 0.17)) * (1 - smooth(clamp((q - 0.4) / 0.13))) : here ? 0 : smooth(clamp((f - 0.29) / 0.05)) * (1 - smooth(clamp((f - 0.53) / 0.05)));
        truck.door?.(dq);
        fill.scale.x = f < 0.28 ? 0.001 : Math.max(0.001, load);
        fill.visible = fill.scale.x > 0.002;
        // watch the cab come in, the trailer while it loads, then see it off with a raised fin
        const tx = f >= 0.28 && f < 0.6 ? BAY + 1.6 : clamp(x - 1.8, BAY - 6, BAY + 7);
        look.set(tx, 0.8, -0.1);
        agentTick(a, t, dt, look, f >= 0.3 && f < 0.6 ? 0.3 : 0, f > 0.58 && f < 0.7 ? 1 : 0);
      };
    },
  ];

  return { mats, envMats, setGlow, frame, order, build: (i, g) => builders[i](g) };
}
