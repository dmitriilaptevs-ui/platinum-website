// Platinum — who does each job. Every actor is built from primitives; no model files.
// One material language: white shells, graphite joints, black glass faces; light only where it means something.
// createKit(THREE, opts) → { mats, envMats, setGlow(k), build(i, group) → update(t, dt, ctx) }
//   ctx = { dark, L, focus (0…1: the camera is here), human (0…1: attention on the human), camera }
// No lights live in here: the hall keeps one constant rig, so no material ever recompiles.

export function createKit(THREE, { mobile = false, RoundedBox, figures = null, stands = null, agents = null } = {}) {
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
  const rubleTex = canvasTex(128, 128, (c) => {
    c.strokeStyle = '#fff'; c.lineWidth = 12; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(46, 112); c.lineTo(46, 16); c.lineTo(74, 16);
    c.bezierCurveTo(104, 16, 104, 70, 74, 70); c.lineTo(28, 70);
    c.moveTo(28, 92); c.lineTo(82, 92); c.stroke();
  });

  /* ───── materials: cheap where pixels are many, physically based only on the shells ───── */
  const basic = (hex) => new THREE.MeshBasicMaterial({ color: hex, fog: true });
  const mats = {
    shell: new THREE.MeshStandardMaterial({ color: 0xeceef0, roughness: 0.3, metalness: 0 }),
    satin: new THREE.MeshLambertMaterial({ color: 0xd9dde1 }),
    graphite: new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.38, metalness: 0.5 }),
    face: new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.14, metalness: 0.6 }),
    platinum: new THREE.MeshStandardMaterial({ color: 0xe6e9ec, roughness: 0.26, metalness: 0.9 }),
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
  const envMats = [mats.shell, mats.graphite, mats.face, mats.platinum];

  /* glows: additive sprites sharing four materials; the hall sets their strength from the darkness */
  const spriteMat = (hex) => new THREE.SpriteMaterial({ map: glowTex, color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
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

  /* ───── the agent: a hovering teardrop, a floating head, a black glass face, two eyes, two fins.
     It moves as one solid piece: steady hover, the head turns to the work on a damped spring,
     the body follows a little, the fins stay close until one rises to scan. ───── */
  const bodyGeo = (() => {
    const geo = new THREE.SphereGeometry(0.27, 40, 28);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = y < 0 ? 1 + (y / 0.27) * 0.4 : 1;
      p.setXYZ(i, p.getX(i) * k, y * (y < 0 ? 1.6 : 1.04), p.getZ(i) * k);
    }
    geo.computeVertexNormals();
    return geo;
  })();
  const HEAD = [1.12, 0.8, 1.02];
  const headGeo = new THREE.SphereGeometry(0.2, 40, 28);
  const faceGeo = new THREE.SphereGeometry(0.203, 40, 20, PI / 2 - 1.05, 2.1, PI * 0.3, PI * 0.42);
  // eyes: flat glowing ovals painted on the black visor, halo baked into the texture (no bulbs, no sprites)
  const eyeTex = canvasTex(128, 96, (c) => {
    c.shadowColor = 'rgba(130,190,255,.95)'; c.shadowBlur = 22;
    c.fillStyle = '#e9f6ff';
    c.beginPath(); c.ellipse(64, 48, 27, 19, 0, 0, PI * 2); c.fill();
    c.shadowBlur = 8; c.fill();
  });
  const eyeMat = new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, side: THREE.DoubleSide });
  const eyeGeo = new THREE.PlaneGeometry(0.19, 0.1425);
  // the body's radius at a height Y above its centre (the teardrop above), so the fins can hug it
  const bodyR = (Y) => {
    if (Y >= 0) { const y0 = Math.min(0.2699, Y / 1.04); return Math.sqrt(0.0729 - y0 * y0); }
    const y0 = Math.max(-0.2699, Y / 1.6); return Math.sqrt(0.0729 - y0 * y0) * (1 + (y0 / 0.27) * 0.4);
  };
  // fins are curved panels shaped on the body's own surface: flush at rest, one solid piece with it
  const FIN = 0.17;                                          // half-length; the panel spans the body's equator ±FIN
  const finGeos = [-1, 1].map(s => {
    const geo = new THREE.SphereGeometry(1, 20, 14);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) * s, Y = p.getY(i) * FIN, w = p.getZ(i) * s;   // t: inner…outer, w: across (two mirrors keep the winding)
      const r = bodyR(Y) + 0.007 + (t + 1) * 0.5 * 0.042;
      const phi = s * PI / 2 + w * 0.36;
      p.setXYZ(i, r * Math.sin(phi), Y, r * Math.cos(phi));
    }
    geo.computeVertexNormals();
    return geo;
  });
  const GLANCE = new THREE.Vector3(0, 3.1, 9.5);           // roughly where the visitor's camera stands, in station space

  function agentBuiltin(parent, x, z, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; parent.add(g);
    const sh = mesh(blobGeo, mats.blob, 0, 0.008, 0, g); sh.rotation.x = -PI / 2; sh.scale.set(0.85, 0.85, 1);
    const hover = new THREE.Group(); g.add(hover);
    mesh(bodyGeo, mats.shell, 0, 0.8, 0, hover);
    const head = new THREE.Group(); head.position.y = 1.28; hover.add(head);
    mesh(headGeo, mats.shell, 0, 0, 0, head).scale.set(...HEAD);
    mesh(faceGeo, mats.face, 0, 0, 0, head).scale.set(...HEAD);
    const eyes = [-1, 1].map(s => {
      const th = PI * 0.48, ph = PI / 2 + s * 0.32, r = 0.2085;
      const e = mesh(eyeGeo, eyeMat, -r * Math.cos(ph) * Math.sin(th) * HEAD[0], r * Math.cos(th) * HEAD[1], r * Math.sin(ph) * Math.sin(th) * HEAD[2], head);
      // face outward along the visor's surface normal (ellipsoid normal ∝ x/a², y/b², z/c²), then tilt a touch
      const n = new THREE.Vector3(e.position.x / (HEAD[0] * HEAD[0]), e.position.y / (HEAD[1] * HEAD[1]), e.position.z / (HEAD[2] * HEAD[2])).normalize();
      e.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      e.rotateZ(s * -0.1);
      return e;
    });
    const fins = [-1, 1].map(s => {
      const px = s * (bodyR(FIN) + 0.02);
      const pivot = new THREE.Group(); pivot.position.set(px, 0.8 + FIN, 0); hover.add(pivot);   // hinged at the panel's top edge
      mesh(finGeos[s > 0 ? 1 : 0], mats.shell, -px, -FIN, 0, pivot);
      const tip = new THREE.Object3D(); tip.position.set(s * (bodyR(-FIN) + 0.03) - px, -2 * FIN, 0); pivot.add(tip);
      return { pivot, tip, s };
    });
    return { g, hover, head, eyes, fins, sh, yaw: 0, pitch: 0, raise: 0, squint: 0, nextBlink: rnd(1, 4), blinkT: -1, glanceT: rnd(3, 8), k: Math.random() * 6 };
  }

  function tickBuiltin(a, t, dt, look, scan = 0, raise = 0) {
    const kf = 1 - Math.exp(-dt * 5.5), ks = 1 - Math.exp(-dt * 2.2);
    a.hover.position.y = Math.sin(t * 1.1 + a.k) * 0.01;
    // where to look: the work, and now and then the visitor
    let T = look;
    a.glanceT -= dt;
    if (a.glanceT < 0) { if (a.glanceT < -1.2) a.glanceT = rnd(6, 11); else T = GLANCE; }
    if (window.__drGlance) T = GLANCE;                      // test hook: everyone looks at the camera
    const dx = T.x - a.g.position.x, dz = T.z - a.g.position.z, dy = T.y - (1.28 + a.hover.position.y);
    let yaw = Math.atan2(dx, dz) - a.g.rotation.y;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
    a.yaw = damp(a.yaw, clamp(yaw, -1.0, 1.0), kf);
    a.pitch = damp(a.pitch, clamp(pitch, -0.45, 0.4), kf);
    a.hover.rotation.y = damp(a.hover.rotation.y, a.yaw * 0.35, ks);
    a.hover.rotation.x = damp(a.hover.rotation.x, scan * 0.06, ks);
    a.head.rotation.set(a.pitch, a.yaw - a.hover.rotation.y, 0);
    // fins: held close; the right one rises to point at the work
    a.raise = damp(a.raise, raise, kf);
    a.fins[0].pivot.rotation.set(-0.06 * a.raise, 0, 0);
    a.fins[1].pivot.rotation.set(-1.4 * a.raise, -0.3 * a.raise, 0.22 * a.raise);
    // eyes: random blinks, a squint while reading
    a.squint = damp(a.squint, scan, kf);
    a.nextBlink -= dt;
    if (a.nextBlink < 0) { a.blinkT = 0; a.nextBlink = rnd(2.2, 5.8); }
    let bl = 1;
    if (a.blinkT >= 0) { a.blinkT += dt; const b = a.blinkT / 0.16; bl = b < 1 ? 0.1 + 0.9 * Math.abs(1 - 2 * b) : 1; if (b >= 1) a.blinkT = -1; }
    const sy = bl * (1 - 0.42 * a.squint);
    a.eyes[0].scale.y = a.eyes[1].scale.y = sy;
    a.sh.scale.setScalar(0.85 - a.hover.position.y * 2);
  }
  // the right fin's tip, in the station's space
  const tipBuiltin = (a, g, out) => { a.fins[1].tip.getWorldPosition(out); return g.worldToLocal(out); };

  /* ───── the agent model may come from agents.js under the same contract; any failure keeps the built-in one ───── */
  let agentMod = null, tickErr = false;
  try { agentMod = agents?.createAgents ? agents.createAgents(THREE, { mats, envMats, glowTex, blobGeo, mobile, GLANCE, rnd, damp, clamp, smooth, glow: () => glowK }) : null; } catch (e) { console.warn('agents', e); }
  function agent(parent, x, z, ry = 0) {
    if (agentMod) { try { const a = agentMod.agent(parent, x, z, ry); if (a) { a.__mod = true; return a; } } catch (e) { console.warn('agents: build', e); } }
    return agentBuiltin(parent, x, z, ry);
  }
  function agentTick(a, t, dt, look, scan = 0, raise = 0) {
    if (!a.__mod) return tickBuiltin(a, t, dt, look, scan, raise);
    try { agentMod.tick(a, t, dt, look, scan, raise); } catch (e) { if (!tickErr) { tickErr = true; console.warn('agents: tick', e); } }
  }
  const finTip = (a, g, out) => a.__mod ? agentMod.finTip(a, g, out) : tipBuiltin(a, g, out);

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
  const figKit = { RoundedBox, mats: { shell: mats.shell, satin: mats.satin, graphite: mats.graphite, face: mats.face, platinum: mats.platinum, card: mats.card }, glowTex, fadeTex };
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
      const D = mobile ? 7 : 10;
      const cards = new THREE.InstancedMesh(new RoundedBox(0.22, 0.3, 0.008, 2, 0.012), mats.card, D);
      g.add(cards);
      const seeds = Array.from({ length: D }, (_, k) => ({ s: new THREE.Vector3(rnd(-2.9, -2.1), rnd(1.0, 2.3), rnd(-1.3, -0.3)), bad: k % 4 === 0, r: rnd(-0.4, 0.4) }));
      const reader = new THREE.Vector3(0.15, 1.3, 0.62), out = new THREE.Vector3(1.9, 0.4, 0.9), drop = new THREE.Vector3(-0.4, 0.01, 1.1);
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
          let s = 1, tilt = 0;
          if (f < 0.55) {
            const x = f / 0.55;
            ctl.copy(d.s).lerp(reader, 0.5); ctl.y += 0.7;
            bez(d.s, ctl, reader, smooth(x), v);
            s = x < 0.85 ? 1 : 1 - (x - 0.85) * 2.2; tilt = (1 - x) * d.r;
            if (f > best && x > 0.3) { best = f; look.copy(v); scan = smooth(clamp((x - 0.7) / 0.25)); }
          } else if (d.bad) {
            const x = (f - 0.55) / 0.45;
            v.copy(reader).lerp(drop, smooth(x)); s = 1 - x; tilt = x * 1.2;
          } else {
            const x = (f - 0.55) / 0.45;
            ctl.copy(reader).lerp(out, 0.5); ctl.y += 0.45;
            bez(reader, ctl, out, smooth(x), v);
            s = x < 0.15 ? 0.67 + x * 2.2 : 1 - Math.max(0, x - 0.8) * 5; tilt = x * 0.4;
          }
          e.set(-0.25 + tilt * 0.5, d.r + f * 0.8, tilt * 0.3); q.setFromEuler(e); sc.setScalar(Math.max(0.001, s));
          m4.compose(v, q, sc); cards.setMatrixAt(k, m4);
        });
        cards.instanceMatrix.needsUpdate = true;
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
      const cols = [], caps = [];
      for (let k = 0; k < 5; k++) {
        cols.push(cyl(0.075, 0.075, 1, mats.shell, 0.08 + k * 0.27, 0.5, 0, g, 28));
        caps.push(cyl(0.077, 0.077, 0.012, mats.led, 0.08 + k * 0.27, 1, 0, g, 28));
      }
      const total = rbox(1.45, 0.018, 0.018, 0.008, mats.led, 0.62, 1.4, 0.32, g);
      const H = [0.5, 0.86, 0.32, 1.12, 0.66];
      const look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const cyc = ((t % 6.4) + 6.4) % 6.4 / 6.4;
        let sum = 0, growing = -1;
        cols.forEach((c, k) => {
          const lin = clamp((cyc - k * 0.12) / 0.14);
          if (lin > 0 && lin < 1) growing = k;
          const grow = smooth(lin) * (cyc > 0.9 ? 1 - smooth((cyc - 0.9) / 0.1) : 1);
          const h = Math.max(0.01, H[k] * grow);
          c.scale.y = h; c.position.y = 0.07 + h / 2; caps[k].position.y = 0.075 + h; sum += h;
        });
        total.position.y = 0.2 + sum * 0.33; total.scale.x = 0.25 + 0.75 * clamp(sum / 3.46);
        if (growing >= 0) look.set(0.08 + growing * 0.27, caps[growing].position.y, 0);
        else look.set(0.62, total.position.y, 0.32);
        agentTick(a, t, dt, look, growing >= 0 ? 0.5 : 0, growing >= 0 ? 1 : 0);
        if (stand) { work.k = clamp(sum / 3.46); work.growing = growing; work.cyc = cyc; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
      };
    },

    /* 03 — finance: red roubles and platinum coins rise from the vault and travel with the order */
    (g) => {
      ground(g);
      const a = agent(g, 0.95, 0.5, -0.45);
      const prof = [[0, 0], [0.5, 0], [0.52, 0.025], [0.5, 0.62], [0.47, 0.66], [0, 0.66]].map(([x, y]) => new THREE.Vector2(x, y));
      const stand = makeStand('03', g);
      if (!stand) {
        mesh(new THREE.LatheGeometry(prof, 48), mats.shell, -0.35, 0, 0, g);
        cyl(0.43, 0.43, 0.01, mats.face, -0.35, 0.665, 0, g, 48);
        ring(0.43, 0.006, mats.led, -0.35, 0.672, 0, g);
      }
      const work = { launch: 0, dark: 0, focus: 0 };
      const NC = mobile ? 14 : 22, NR = mobile ? 9 : 15;
      const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.026, 32), mats.platinum, NC);
      g.add(coins);
      const cs = Array.from({ length: NC }, () => ({ v: new THREE.Vector3(rnd(-0.2, 1.0), rnd(2.4, 3.2), rnd(-0.1, 0.6)), ph: rnd(0, 2.6), sp: new THREE.Vector3(rnd(3, 8), rnd(1, 3), rnd(2, 6)) }));
      // roubles: one instanced draw of camera-facing quads (Points would pop at the screen edge)
      const rub = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: rubleTex, color: 0xff2a40, transparent: true, depthWrite: false, fog: true }), NR);
      rub.frustumCulled = false;
      g.add(rub);
      const rs = Array.from({ length: NR }, () => ({ v: new THREE.Vector3(rnd(-0.4, 1.1), rnd(1.6, 2.2), rnd(-0.2, 0.7)), ph: rnd(0, 3.4) }));
      const o = new THREE.Vector3(-0.35, 0.72, 0.0), look = new THREE.Vector3(-0.35, 1.7, 0);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      return (t, dt, ctx) => {
        let launch = 0;
        cs.forEach((c, k) => {
          const T = 2.6, tau = ((t + c.ph) % T + T) % T;
          if (tau < 0.15) launch = Math.max(launch, 1 - tau / 0.15);     // a coin just left the vault
          v.copy(o).addScaledVector(c.v, tau); v.y += -0.5 * 3.4 * tau * tau;
          const s = v.y < 0.05 ? 0.001 : clamp((T - tau) * 3) * clamp(tau * 6);
          e.set(c.sp.x * tau, c.sp.y * tau, c.sp.z * tau); q.setFromEuler(e); sc.setScalar(Math.max(0.001, s));
          m4.compose(v, q, sc); coins.setMatrixAt(k, m4);
        });
        coins.instanceMatrix.needsUpdate = true;
        const qf = faceCamera(g, ctx.camera);
        rs.forEach((r, k) => {
          const T = 3.4, tau = ((t + r.ph) % T + T) % T;
          const y = o.y + 0.2 + r.v.y * tau - 0.5 * 1.2 * tau * tau;
          v.set(o.x + r.v.x * tau + Math.sin(tau * 3 + k) * 0.07, y, o.z + r.v.z * tau);
          sc.setScalar(y < 0.1 ? 0.001 : clamp(tau * 5) * clamp((T - tau) * 2));
          m4.compose(v, qf, sc); rub.setMatrixAt(k, m4);
        });
        rub.instanceMatrix.needsUpdate = true;
        look.y = 1.5 + Math.sin(t * 0.9) * 0.25;
        agentTick(a, t, dt, look, 0.2, 0);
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
      const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
      const partMat = mats.shell.clone(); partMat.clippingPlanes = [plane]; partMat.side = THREE.DoubleSide;
      envMats.push(partMat);
      const prof = [[0.12, -0.32], [0.46, -0.32], [0.46, -0.2], [0.22, -0.2], [0.22, 0.22], [0.29, 0.22], [0.29, 0.32], [0.12, 0.32]].map(([x, y]) => new THREE.Vector2(x, y));
      const part = mesh(new THREE.LatheGeometry(prof, 56), partMat, 0.5, 0.92, 0.05, g);
      const scan = ring(0.56, 0.008, mats.led, 0.5, 0.6, 0.05, g);
      const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const beam = new THREE.Line(beamGeo, mats.line); g.add(beam);
      const spot = halo(g, glow.white, 0.42, 0, 0, 0);
      const wp = new THREE.Vector3(), tip = new THREE.Vector3(), look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const cyc = ((t % 6.5) + 6.5) % 6.5 / 6.5;
        const rise = smooth(clamp(cyc / 0.6));
        const yLocal = 0.58 + rise * 0.7;
        const fade = cyc > 0.9 ? smooth((cyc - 0.9) / 0.1) : 0;
        g.updateWorldMatrix(true, false);
        wp.set(0, yLocal - fade * 0.7, 0).applyMatrix4(g.matrixWorld);
        plane.constant = wp.y;
        part.rotation.y = t * 0.3;
        const scanning = cyc < 0.62;
        scan.position.y = yLocal; scan.visible = scanning; scan.scale.setScalar(1 - 0.15 * Math.sin(rise * PI));
        look.set(0.5, scanning ? yLocal : 0.9, 0.05);
        agentTick(a, t, dt, look, scanning ? 1 : 0, scanning ? 1 : 0);
        beam.visible = spot.visible = scanning && a.raise > 0.6;
        if (stand) {
          work.k = rise; work.active = scanning ? 1 : 0; work.cyc = cyc; work.spin = part.rotation.y;
          work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0;
          stand.update(t, dt, work);
        }
        if (beam.visible) {
          const ang = t * 2.4;
          finTip(a, g, tip);
          const hx = 0.5 + Math.cos(ang) * 0.5, hz = 0.05 + Math.sin(ang) * 0.5;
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
      const pts = [];
      let w = 0.42, d = 0.28;
      while (w > 0.06) { pts.push(new THREE.Vector3(-w, 0, -d), new THREE.Vector3(w, 0, -d), new THREE.Vector3(w, 0, d), new THREE.Vector3(-w, 0, d)); w -= 0.06; d -= 0.06; }
      const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mats.line);
      path.position.set(0.3, 0.884, 0); g.add(path);
      const tool = new THREE.Group(); g.add(tool);
      cyl(0.028, 0.028, 0.55, mats.graphite, 0, 0.3, 0, tool, 12);
      mesh(new THREE.SphereGeometry(0.03, 12, 10), mats.hot, 0, 0.02, 0, tool);
      halo(tool, glow.warm, 0.28, 0, 0.03, 0);
      const P = pts.length, look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const f = (((t * 0.09) % 1) + 1) % 1;
        const RET = 0.08;                                    // the cycle ends like a real machine: retract, rapid back, plunge
        let tx, tz, lift = 0, k = 1;
        if (f < 1 - RET) {
          k = f / (1 - RET);
          const seg = k * (P - 1), i0 = Math.min(P - 2, Math.max(0, Math.floor(seg))), fr = seg - i0;
          path.geometry.setDrawRange(0, i0 + 2);
          const p0 = pts[i0], p1 = pts[i0 + 1];
          tx = p0.x + (p1.x - p0.x) * fr; tz = p0.z + (p1.z - p0.z) * fr;
        } else {
          const r = (f - (1 - RET)) / RET, m = smooth(clamp((r - 0.25) / 0.5)), pe = pts[P - 1], ps = pts[0];
          lift = 0.09 * Math.min(smooth(clamp(r / 0.25)), smooth(clamp((1 - r) / 0.25)));
          tx = pe.x + (ps.x - pe.x) * m; tz = pe.z + (ps.z - pe.z) * m;
          path.geometry.setDrawRange(0, r < 0.5 ? P : 0);
        }
        tool.position.set(0.3 + tx, 0.884 + lift, tz);
        look.copy(tool.position);
        agentTick(a, t, dt, look, 0.6, 0);
        if (stand) {
          work.k = k; work.x = tool.position.x; work.z = tool.position.z;
          work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0;
          stand.update(t, dt, work);
        }
      };
    },

    /* 06 — supply: the agent checks stock; a mobile robot brings the blank to the line */
    (g) => {
      ground(g, 4.6, 3.2);
      const a = agent(g, -1.55, 0.8, 0.6);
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
      const agv = new THREE.Group(); g.add(agv);
      const agvSh = mesh(blobGeo, mats.blob, 0, 0.006, 0, agv); agvSh.rotation.x = -PI / 2; agvSh.scale.set(1.2, 0.85, 1);
      rbox(0.95, 0.24, 0.62, 0.1, mats.shell, 0, 0.17, 0, agv);
      rbox(0.02, 0.04, 0.42, 0.01, mats.led, 0.48, 0.17, 0, agv);
      cyl(0.065, 0.065, 0.05, mats.graphite, 0.28, 0.315, 0, agv, 20);
      const lring = ring(0.067, 0.008, mats.led, 0.28, 0.34, 0, agv);
      halo(agv, glow.white, 0.3, 0.28, 0.36, 0);
      const load = cyl(0.1, 0.1, 0.56, mats.platinum, -0.1, 0.39, 0, agv, 20); load.rotation.x = PI / 2;
      const look = new THREE.Vector3();
      return (t, dt, ctx) => {
        const ang = t * 0.45;
        agv.position.set(0.35 + Math.cos(ang) * 1.25, 0, 0.55 + Math.sin(ang) * 0.55);
        agv.rotation.y = -Math.atan2(Math.cos(ang) * 0.55, -Math.sin(ang) * 1.25);
        lring.scale.setScalar(1 + 0.15 * Math.sin(t * 8));
        load.visible = Math.sin(ang) < 0.2;
        // she watches the robot, and points when it carries the blank past her
        look.set(agv.position.x, 0.4, agv.position.z);
        const near = load.visible && agv.position.x < 0.4 ? 1 : 0;
        agentTick(a, t, dt, look, 0.2, near);
        if (stand) { work.carry = load.visible ? 1 : 0; work.near = near; work.ang = ang; work.dark = ctx ? ctx.dark : 0; work.focus = ctx ? ctx.focus : 0; stand.update(t, dt, work); }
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
      const work = { cutting: 0, flick: 0, u: 0, door: 0, dark: 0, focus: 0 };
      const winGlowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffb070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
      const winGlow = new THREE.Sprite(winGlowMat); winGlow.position.set(0.8, 1.0, 0.45); winGlow.scale.set(2.2, 1.5, 1); g.add(winGlow);
      const NS = mobile ? 22 : 40;
      const sg = new THREE.BufferGeometry(); const sp = new Float32Array(NS * 3); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffc080, size: 0.04, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
      sparks.frustumCulled = false;
      g.add(sparks);
      const ss = Array.from({ length: NS }, () => ({ v: new THREE.Vector3(rnd(-1.0, 1.0), rnd(0.3, 1.6), rnd(0.4, 1.4)), ph: rnd(0, 0.8) }));
      // the arm faces the machine's side hatch; the feeder tray is to its left
      const a = arm(g, -1.0, -0.05, 0.95);
      const TRAY = V3(-1.62, 0.64, 0.55), LOAD = V3(0.2, 0.85, 0.05), OUTSIDE = V3(-0.32, 0.85, 0.05);
      const prog = program(a, [
        { d: 0.6, mode: 'line', P: TRAY, phi: PI, open: 1 },                          // 0.00 down onto the blank
        { d: 0.25, mode: 'line', P: TRAY, phi: PI, open: 0 },                         // 0.60 grip
        { d: 0.5, mode: 'line', P: V3(-1.62, 1.0, 0.55), phi: PI, open: 0 },          // 0.85 lift it out of the feeder
        { d: 1.1, mode: 'joint', P: OUTSIDE, phi: PI / 2, open: 0 },                  // 1.35 swing to the hatch, level
        { d: 0.6, mode: 'line', P: LOAD, phi: PI / 2, open: 0 },                      // 2.45 in through the open hatch
        { d: 0.25, mode: 'line', P: LOAD, phi: PI / 2, open: 1 },                     // 3.05 release in the chuck
        { d: 0.5, mode: 'line', P: OUTSIDE, phi: PI / 2, open: 1 },                   // 3.30 back out
        { d: 1.1, mode: 'joint', P: V3(-1.62, 1.0, 0.55), phi: PI, open: 1 },         // 3.80 back over the feeder
        { d: 1.1, mode: 'line', P: V3(-1.62, 1.0, 0.55), phi: PI, open: 1 },          // 4.90 wait for the machine
      ]);
      const blank = cyl(0.085, 0.085, 0.28, mats.platinum, 0, 0, 0, a.held, 20);
      if (!stand) rbox(0.56, 0.5, 0.56, 0.05, mats.satin, -1.62, 0.25, 0.55, g);
      const onTray = cyl(0.085, 0.085, 0.28, mats.platinum, TRAY.x, TRAY.y, TRAY.z, g, 20);
      // the blank left in the chuck: level, along the arm's line into the hatch
      const placed = cyl(0.085, 0.085, 0.28, mats.platinum, LOAD.x, LOAD.y, LOAD.z, g, 20);
      const yawIn = Math.atan2(LOAD.x - a.root.position.x, LOAD.z - a.root.position.z);
      placed.quaternion.setFromUnitVectors(V3(0, 1, 0), V3(Math.sin(yawIn), 0, Math.cos(yawIn)));
      const warm = new THREE.Color(0xffe4c8), dim = new THREE.Color(0x5a4a3c);
      return (t, dt, ctx) => {
        const { pose, u } = prog.at(t);
        setPose(a, pose);
        blank.visible = u >= 0.85 && u < 3.3;
        placed.visible = u >= 3.3 && u < 4.2;
        // the feeder pushes the next blank up while the arm is away
        onTray.visible = u < 0.85 || u >= 4.4;
        onTray.position.y = TRAY.y - 0.28 * (1 - smooth(clamp((u - 4.4) / 0.6)));
        if (u < 0.85) onTray.position.y = TRAY.y;
        const door = smooth(clamp((u - 1.9) / 0.55)) * (1 - smooth(clamp((u - 3.8) / 0.4)));
        const cutting = u >= 4.2 && u < 5.85;
        const flick = cutting ? 0.85 + Math.random() * 0.15 : 0;
        winMat.color.copy(dim).lerp(warm, flick);
        winGlowMat.opacity = (0.15 + 0.85 * ctx.dark) * (cutting ? 0.55 + 0.25 * flick : 0.08);
        if (stand) { work.cutting = cutting ? 1 : 0; work.flick = flick; work.u = u; work.door = door; work.dark = ctx.dark; work.focus = ctx.focus; stand.update(t, dt, work); }
        ss.forEach((sp_, k) => {
          const tau = ((t + sp_.ph) % 0.8 + 0.8) % 0.8;
          sp[k * 3] = 0.8 + sp_.v.x * tau * 0.6;
          sp[k * 3 + 1] = cutting ? 0.8 + sp_.v.y * tau - 4.9 * tau * tau : -10;
          sp[k * 3 + 2] = 0.3 + sp_.v.z * tau;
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
      const NB = 5, boxes = new THREE.InstancedMesh(new RoundedBox(0.42, 0.32, 0.42, 3, 0.04), mats.shell, NB + 3);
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
      const FEED = V3(-1.8, 0.6, 0.75), DROP = V3(-1.05, 0.93, -0.25), ABOVE = V3(-1.05, 1.18, -0.25), OVER = V3(-1.8, 0.95, 0.75);
      const prog = program(a, [
        { d: 0.45, mode: 'line', P: FEED, phi: PI, open: 1 },         // 0.00 down onto the part
        { d: 0.2, mode: 'line', P: FEED, phi: PI, open: 0 },          // 0.45 grip
        { d: 0.4, mode: 'line', P: OVER, phi: PI, open: 0 },          // 0.65 lift it out of the feeder
        { d: 0.95, mode: 'joint', P: ABOVE, phi: PI, open: 0 },       // 1.05 swing over the empty box
        { d: 0.4, mode: 'line', P: DROP, phi: PI, open: 0 },          // 2.00 lower it in
        { d: 0.2, mode: 'line', P: DROP, phi: PI, open: 1 },          // 2.40 let go: the part is in the box
        { d: 0.35, mode: 'line', P: ABOVE, phi: PI, open: 1 },        // 2.60 up and clear
        { d: 1.05, mode: 'joint', P: OVER, phi: PI, open: 1 },        // 2.95 back over the feeder (the belt advances meanwhile)
      ]);
      const part = cyl(0.065, 0.065, 0.2, mats.platinum, 0, 0, 0, a.held, 16);
      const feed = cyl(0.065, 0.065, 0.2, mats.platinum, FEED.x, FEED.y, FEED.z, g, 16);
      if (!stand) rbox(0.36, 0.5, 0.36, 0.03, mats.satin, FEED.x, 0.25, FEED.z, g);   // the feeder, when the designed stand is missing
      let lastC = -1;
      return (t, dt, ctx) => {
        const { pose, u } = prog.at(t);
        setPose(a, pose);
        const c = Math.floor(t / prog.period);
        if (lastC >= 0 && c > lastC) work.packed++;
        lastC = c;
        part.visible = u >= 0.65 && u < 2.6;
        // the feeder pushes the next part up once the arm has taken the last one
        feed.visible = u < 0.65 || u >= 1.2;
        feed.position.y = u < 0.65 ? FEED.y : FEED.y - 0.2 * (1 - smooth(clamp((u - 1.2) / 0.6)));
        // the belt indexes one pitch after each drop
        const m = smooth(clamp((u - 2.95) / 0.8));
        for (let j = 0; j < NB; j++) {
          const slot = ((j + c) % NB + NB) % NB;
          let x = -1.05 + 0.65 * slot, y = 0.69, show = true, tagged = slot > 0 || u >= 2.6;
          if (slot < NB - 1) x += 0.65 * m;                                       // advance one step
          else { y = 0.69 - 0.5 * m; show = m < 0.97; }                           // the full box sinks into the outfeed
          if (slot === 0) y = 0.69 - 0.5 * (1 - smooth(clamp(u / 0.7)));         // a new empty box rises through the erector
          bp.set(x, y, -0.25);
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
      return (t, dt) => {
        const f = ((t / 16) % 1 + 1) % 1;
        let x, load = 0;
        if (f < 0.28) x = BAY + 18 * Math.pow(1 - f / 0.28, 2.2);              // rolls in and settles at the bay
        else if (f < 0.6) { x = BAY; load = smooth(clamp((f - 0.3) / 0.27)); }   // loading
        else { x = BAY - 30 * Math.pow((f - 0.6) / 0.4, 1.8); load = 1; }        // leaves on time, into the dark
        const dx = Math.abs(x - lastX); lastX = x;
        truck.group.position.x = x;
        truck.update(t, dt, dt > 0 && dx < 3 ? dx / dt : 0);
        fill.scale.x = f < 0.28 ? 0.001 : Math.max(0.001, load);
        fill.visible = fill.scale.x > 0.002;
        // watch the cab come in, the trailer while it loads, then see it off with a raised fin
        const tx = f >= 0.28 && f < 0.6 ? BAY + 1.6 : clamp(x - 1.8, BAY - 6, BAY + 7);
        look.set(tx, 0.8, -0.1);
        agentTick(a, t, dt, look, f >= 0.3 && f < 0.6 ? 0.3 : 0, f > 0.58 && f < 0.7 ? 1 : 0);
      };
    },
  ];

  // once per frame, after every station has updated: lets a pooled agent model write all its transforms in one pass
  const frame = () => { if (agentMod?.frame) { try { agentMod.frame(); } catch (e) { if (!tickErr) { tickErr = true; console.warn('agents: frame', e); } } } };
  return { mats, envMats, setGlow, frame, build: (i, g) => builders[i](g) };
}
