// Корпус, стекло и ладони используют общие сетки для всего зала. Взгляд, моргание,
// пружины, отсечение за кадром и наведение сканера остаются у каждой станции свои.
// contract (see actors.js): createAgents(THREE, kit) → { agent(parent, x, z, ry), tick(a, t, dt, look, scan, raise), finTip(a, g, out), frame() }
// The station group passed to agent() must already be in the scene: the pool is added to parent.parent.
// Steady state allocates nothing per frame.

export function createAgents(THREE, kit) {
  const { envMats, GLANCE, rnd, glow } = kit;
  const PI = Math.PI;
  const CAP = 12;
  const HY = 1.15, LEAN_Y = 0.55;
  const { sin, cos, abs, sign } = Math;
  const pow = (v, p) => sign(v) * abs(v) ** p;

  // Поперечные сечения от середины к правому краю. Левую половину отражаем.
  function hull(rows, p, n = 36) {
    const pos = [], idx = [], last = rows.length - 1;
    let prev = 0;
    for (let i = -last; i <= last; i++) {
      const [x, y, h, d, z = 0, bend = 0] = rows[abs(i)];
      const start = pos.length / 3, end = abs(i) === last;
      for (let j = 0; j < n; j++) {
        const t = 2 * PI * j / n, v = h * pow(sin(t), p);
        if (!end || !j) pos.push(sign(i) * (x + v * sin(bend)), y + v * cos(bend), z + d * pow(cos(t), p));
        if (i === -last) continue;
        const k = (j + 1) % n;
        if (i === 1 - last) idx.push(prev, start + j, start + k);
        else if (end) idx.push(prev + j, start, prev + k);
        else idx.push(prev + j, start + j, prev + k, prev + k, start + j, start + k);
      }
      prev = start;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function rounded(w, h, d, p, n = 36) {
    const rows = [];
    for (let j = 0; j <= n / 2; j++) {
      const t = PI * j / n, r = j === n / 2 ? 0 : cos(t) ** p;
      rows.push([w * sin(t) ** p / 2, 0, h * r / 2, d * r / 2]);
    }
    return hull(rows, p, n);
  }

  function shell() {
    const rows = [];
    for (let i = 0; i <= 32; i++) {
      const u = i / 32, x = .5 - .5 * cos(PI * u), r = Math.sqrt(1 - x * x);
      rows.push([.50 * x, .142 * x ** 3, r * (.092 + .19 * (1 - x ** 2) ** 3.8),
        r * (.105 + .161 * (1 - x * x)), -.145 * x * x]);
    }
    return hull(rows, .8);
  }

  // Положение стекла и ладоней относительно центра корпуса.
  const width = .49, height = .32, front = .29, level = 0, px = .305, py = -.203;
  const visor = rounded(width, height, .16, .57);
  const vertices = visor.getAttribute('position'), uv = [];
  for (let i = 0; i < vertices.count; i++) {
    uv.push(.5 + vertices.getX(i) / width, .5 + vertices.getY(i) / height);
  }
  visor.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  visor.translate(0, level, front - .046);

  // Свечение рисуется на стекле один раз. Вершинный шейдер сжимает его при моргании.
  function eyeTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = Math.round(c.width * height / width);
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    const w = c.width * .12, h = Math.min(c.height * .44, w * 1.72);
    for (const side of [-1, 1]) {
      const x = (.5 + side * .165) * c.width;
      g.fillStyle = '#e6f4ff';
      g.shadowColor = '#82c0ff';
      g.beginPath();
      g.roundRect(x - w / 2, (c.height - h) / 2, w, h, w / 2);
      g.shadowBlur = w * 1.5;
      g.fill();
      g.shadowBlur = w * .42;
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  const finHinge = new THREE.Vector3(px, py + .1, .045);
  const finTipRest = new THREE.Vector3(px, py - .105, .086);
  const palm = side => rounded(.117, .216, .17, .81, 20).rotateZ(side * .22).translate(side * px, py, .045);

  /* ───────────────────────── materials and the shared pool ───────────────────────── */
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xe1e4e8, roughness: 0.245, metalness: .12 });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x0a0d11, roughness: 0.18, metalness: 0.62, emissive: 0xffffff, emissiveMap: eyeTexture() });
  // blink and squint: each agent squashes the eye texture about the eye line (a per-instance factor), so the eyes stay glued to the glass
  visorMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBlink;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_EMISSIVEMAP\n vEmissiveMapUv.y = (vEmissiveMapUv.y - 0.5) / max(aBlink, 0.02) + 0.5;\n#endif`);
  };
  const glowMat = new THREE.MeshBasicMaterial({ map: kit.glowTex, color: 0x9cc8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, opacity: 0 });
  const shadowMat = kit.mats.blob.clone();                       // private copy: one material shared with plain meshes would re-select its program at each switch
  envMats.push(shellMat, visorMat);

  const geo = { body: shell(), head: visor, finR: palm(1), finL: palm(-1) };
  const blinkAttr = new THREE.InstancedBufferAttribute(new Float32Array(CAP).fill(1), 1);
  blinkAttr.setUsage(THREE.DynamicDrawUsage);
  geo.head.setAttribute('aBlink', blinkAttr);
  const pool = new THREE.Group();
  const mk = (g, m) => { const o = new THREE.InstancedMesh(g, m, CAP); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; o.matrixAutoUpdate = false; o.count = 0; pool.add(o); return o; };
  const M = {
    shadow: mk(new THREE.PlaneGeometry(1, 1), shadowMat), glow: mk(new THREE.PlaneGeometry(1, 1), glowMat),
    body: mk(geo.body, shellMat), head: mk(geo.head, visorMat),
    finR: mk(geo.finR, shellMat), finL: mk(geo.finL, shellMat),
  };
  const meshes = Object.values(M);
  let poolRoot = null, frameNo = 0, awakeN = 0;
  const list = [];
  // Matrices are composed into staging arrays; publish() copies the agents that are on screen into the instance buffers.
  // frame() publishes all of them, then the scene's onBeforeRender hook republishes only those the camera of the frame being
  // rendered can see (that hook runs after the camera's matrices update and before three.js uploads the instance buffers).
  const stgM = meshes.map(() => new Float32Array(CAP * 16)), stgB = new Float32Array(CAP);
  const wc = new Float64Array(CAP * 3), visF = new Uint8Array(CAP);          // the awake agents' world positions, and which of them to draw
  const frus = new THREE.Frustum(), mPV = new THREE.Matrix4(), ball = new THREE.Sphere();
  function publish(all) {
    let j = 0;
    for (let i = 0; i < awakeN; i++) {
      if (!all && visF[i] === 0) continue;
      for (let k = 0; k < meshes.length; k++) { const src = stgM[k], dst = meshes[k].instanceMatrix.array, o = i * 16, d = j * 16; for (let q = 0; q < 16; q++) dst[d + q] = src[o + q]; }
      blinkAttr.array[j] = stgB[i];
      j++;
    }
    for (let k = 0; k < meshes.length; k++) { const m = meshes[k]; m.count = j; m.visible = j > 0; m.instanceMatrix.needsUpdate = true; }
    blinkAttr.needsUpdate = true;
    M.glow.visible = j > 0 && glowMat.opacity > 0.004;                   // the lit hall has no pool of light: no draw
  }
  // frustum test per awake agent: the standing figure, then its pool on the floor
  function cull(c) {
    if (awakeN === 0) return;
    mPV.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); frus.setFromProjectionMatrix(mPV);
    for (let i = 0; i < awakeN; i++) {
      const o = i * 3;
      ball.center.set(wc[o], wc[o + 1] + 0.9, wc[o + 2]); ball.radius = 0.90;
      let seen = frus.intersectsSphere(ball);
      if (!seen) { ball.center.set(wc[o], wc[o + 1] + 0.02, wc[o + 2]); ball.radius = 0.90; seen = frus.intersectsSphere(ball); }
      visF[i] = seen ? 1 : 0;
    }
    publish(false);
  }

  /* ───────────────────────── per-frame scratch (nothing below allocates) ─────────────────────────
     Each agent's animation state is one Float64Array. Springs are [x, v, target] triples; the helpers take only small
     integers and read their numbers from typed arrays, so no double gets boxed on the way. */
  const K_SHADOW = 0, K_GLOW = 1, K_BODY = 2, K_HEAD = 3, K_FIN_R = 4, K_FIN_L = 5;   // the order of the meshes in M
  const YAW = 0, PITCH = 3, BYAW = 6, LEAN = 9, RAISE = 12;       // springs
  const SQUINT = 15, HOVER = 16, EYES = 17, BLINK = 18, NEXT_BLINK = 19, GLANCE_T = 20, PHASE = 21, NS = 22;
  const mA = new THREE.Matrix4(), mH = new THREE.Matrix4(), mT = new THREE.Matrix4(), mHead = new THREE.Matrix4(), mOut = new THREE.Matrix4();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ'), eulF = new THREE.Euler(0, 0, 0, 'XYZ');
  const vP = new THREE.Vector3(), vS = new THREE.Vector3(), qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -PI / 2);
  const DT = new Float64Array(1), PV = new Float64Array(4);        // this frame's dt; the pivot (x, y, z) and lift for pivotRot
  // critically damped spring at s[i..i+2] = [x, v, target]: stable for any dt, no overshoot
  function spr(s, i, w) {
    const dt = DT[0], d = s[i] - s[i + 2], c = s[i + 1] + w * d, e = Math.exp(-w * dt);
    s[i + 1] = (s[i + 1] - w * c * dt) * e;
    s[i] = s[i + 2] + (d + c * dt) * e;
  }
  // m = rotation e about the point PV[0..2], then a lift of PV[3]
  function pivotRot(m, e) {
    m.makeRotationFromEuler(e);
    const q = m.elements, px = PV[0], py = PV[1], pz = PV[2];
    q[12] = px - (q[0] * px + q[4] * py + q[8] * pz);
    q[13] = py - (q[1] * px + q[5] * py + q[9] * pz) + PV[3];
    q[14] = pz - (q[2] * px + q[6] * py + q[10] * pz);
    return m;
  }
  const put = (k, slot, m) => m.toArray(stgM[k], slot * 16);
  // the body's pose (hover + lean + turn) in agent space
  function bodyPose(s, m) { eul.set(s[LEAN], s[BYAW], 0, 'YXZ'); PV[0] = 0; PV[1] = LEAN_Y; PV[2] = 0; PV[3] = s[HOVER]; return pivotRot(m, eul); }
  // a panel's swing about its hinge in agent space, applied after the body's pose: side +1 is the right one
  function finPose(s, m, side) {
    const r = s[RAISE];
    if (side > 0) eulF.set(-1.4 * r, -0.3 * r, 0.22 * r, 'XYZ'); else eulF.set(-0.06 * r, 0, 0, 'XYZ');
    PV[0] = side * finHinge.x; PV[1] = finHinge.y; PV[2] = finHinge.z; PV[3] = 0;
    return pivotRot(m, eulF);
  }

  function headPose(s, base) {
    bodyPose(s, mT); mH.multiplyMatrices(base, mT);

    // head: its geometry is centred on itself, so it turns about its own centre
    eul.set(s[PITCH], s[YAW] - s[BYAW], 0, 'YXZ');
    mT.makeRotationFromEuler(eul);
    const q = mT.elements;
    q[12] = 0; q[13] = HY; q[14] = 0;
    mHead.multiplyMatrices(mH, mT);
  }
  function compose(a, slot) {
    const s = a.s;
    headPose(s, mA);
    put(K_BODY, slot, mHead);
    put(K_HEAD, slot, mHead);
    stgB[slot] = s[EYES];
    // panels
    finPose(s, mT, 1); mOut.multiplyMatrices(mHead, mT); put(K_FIN_R, slot, mOut);
    finPose(s, mT, -1); mOut.multiplyMatrices(mHead, mT); put(K_FIN_L, slot, mOut);
    // contact shadow follows the hover; the pool of light under it grows in the dark
    const sc = 0.85 - s[HOVER] * 2;
    mT.compose(vP.set(0, 0.008, 0), qFlat, vS.set(sc, sc, 1)); mOut.multiplyMatrices(mA, mT); put(K_SHADOW, slot, mOut);
    const gs = 1.25 - s[HOVER] * 2;
    mT.compose(vP.set(0, 0.012, 0), qFlat, vS.set(gs, gs, 1)); mOut.multiplyMatrices(mA, mT); put(K_GLOW, slot, mOut);
  }

  /* ───────────────────────── the contract ───────────────────────── */
  function agent(parent, x, z, ry = 0) {
    if (!parent || !parent.parent) throw new Error('agents: the station group must already be in the scene');
    if (list.length >= CAP) throw new Error('agents: pool is full');
    if (!poolRoot) {
      poolRoot = parent.parent; poolRoot.add(pool);
      const prev = poolRoot.onBeforeRender;                       // keep any previous handler
      poolRoot.onBeforeRender = function (r, sc, c, t) { if (prev) prev.call(this, r, sc, c, t); cull(c); };
    }
    const local = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
    const s = new Float64Array(NS);
    s[PHASE] = Math.random() * 6; s[EYES] = 1; s[BLINK] = -1;
    s[NEXT_BLINK] = rnd(1, 4); s[GLANCE_T] = rnd(3, 8);
    const a = { parent, x, z, ry, local, s, stamp: -1, init: false, raise: 0 };   // raise: the eased value, read by the stations
    list.push(a);
    return a;
  }

  function tick(a, t, dt, look, scan = 0, raise = 0) {
    const s = a.s;
    if (dt > 0.1) dt = 0.1;                                      // a long frame must not fling the springs
    DT[0] = dt;
    a.stamp = frameNo;
    s[HOVER] = Math.sin(t * 1.85 + s[PHASE]) * 0.04;
    // where to look: the work, and now and then the visitor
    let T = look;
    s[GLANCE_T] -= dt;
    if (s[GLANCE_T] < 0) { if (s[GLANCE_T] < -1.2) s[GLANCE_T] = 6 + Math.random() * 5; else T = GLANCE; }
    if (window.__drGlance) T = GLANCE;
    const dx = T.x - a.x, dz = T.z - a.z, dy = T.y - (HY + s[HOVER]);
    let yaw = Math.atan2(dx, dz) - a.ry;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    let pitch = -Math.atan2(dy, Math.sqrt(dx * dx + dz * dz));
    yaw = Math.max(-.78, Math.min(.78, yaw));
    pitch = pitch < -0.38 ? -0.38 : pitch > 0.24 ? 0.24 : pitch;
    s[YAW + 2] = yaw; s[PITCH + 2] = pitch;
    if (!a.init) { a.init = true; s[YAW] = yaw; s[PITCH] = pitch; s[BYAW] = yaw * 0.35; s[LEAN] = scan * 0.06; }
    spr(s, YAW, 9); spr(s, PITCH, 10);
    s[BYAW + 2] = s[YAW] * 0.35; spr(s, BYAW, 3);                // the body follows 35 % of the turn
    s[LEAN + 2] = scan * 0.06; spr(s, LEAN, 3);
    // the right panel rises from its hinge; the left barely moves with it
    s[RAISE + 2] = raise; spr(s, RAISE, 7);
    a.raise = s[RAISE] < 0 ? 0 : s[RAISE] > 1 ? 1 : s[RAISE];
    // eyes: a blink each 2.2-5.8 s, a squint while reading
    s[SQUINT] += (scan - s[SQUINT]) * (1 - Math.exp(-dt * 5.5));
    s[NEXT_BLINK] -= dt;
    if (s[NEXT_BLINK] < 0 && s[BLINK] < 0) { s[BLINK] = 0; s[NEXT_BLINK] = 2.2 + Math.random() * 3.6; }
    let bl = 1;
    if (s[BLINK] >= 0) { s[BLINK] += dt; const b = s[BLINK] / 0.18; if (b >= 1) s[BLINK] = -1; else { const q = Math.sin(PI * b); bl = 1 - 0.92 * q * q; } }
    s[EYES] = bl * (1 - 0.42 * s[SQUINT]);
  }

  // the right panel's lower tip, in g's local space
  function finTip(a, g, out) {
    const s = a.s;
    headPose(s, a.local);
    finPose(s, mT, 1); mOut.multiplyMatrices(mHead, mT);
    out.copy(finTipRest).applyMatrix4(mOut);
    if (g !== a.parent) { a.parent.updateWorldMatrix(true, false); out.applyMatrix4(a.parent.matrixWorld); g.worldToLocal(out); }
    return out;
  }

  function frame() {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.stamp !== frameNo) continue;
      a.parent.updateWorldMatrix(true, false);
      mA.multiplyMatrices(a.parent.matrixWorld, a.local);
      const e = mA.elements, o = n * 3;
      wc[o] = e[12]; wc[o + 1] = e[13]; wc[o + 2] = e[14];
      compose(a, n++);
    }
    awakeN = n;
    frameNo++;
    // the eyes and the pool of light under each agent read the hall's darkness
    const gl = glow(), k = (gl - 0.3) / 0.7;
    visorMat.emissiveIntensity = 0.9 + 0.1 * gl;
    glowMat.opacity = 0.55 * (k < 0 ? 0 : k > 1 ? 1 : k);
    shadowMat.opacity = kit.mats.blob.opacity;                   // the hall sets the contact shadows' strength from the light
    publish(true);
  }

  return { agent, tick, finTip, frame };
}
