// Platinum — station stands: the equipment the agents work at (stations 01 02 03 04 05 06 08 09).
//
// One family, different tops. A stand is a black-glass plinth set back under a white shell body (so the body seems
// to hover on a dark gap), a black-glass table or details on it, and one dark strip in the visor's own glass whose
// marks are lit in the agents' eye colour by the station's live value. The same two materials as the agents, and the
// same light: white shell, black glass, eye colour. Machined metal (platinum) appears only where there is some. Each
// stand has one playful reaction, a spring that settles, and no red or amber (those belong to the human and the rouble;
// the one warm thing is 08's window, which is the machine cutting).
//
//   01 intake tray, its counters kick when a document is taken or dropped · 02 the bench of five sockets, one grows,
//   the sloped strip is the candidate's k · 03 the vault, a glass band that twinkles on each launch · 04 the turntable
//   with its strobe ring · 05 the vise, its gantry following the toolpath · 06 the rack of twelve platinum bars, one
//   leaves on the cart and comes back with an overshoot · 08 the machine: a loading hatch whose door slides up
//   (work.door) over a dark pocket and a chuck, the window that warms while it cuts, a hollow tray the next blank rises
//   through · 09 the conveyor: an erector opening where each empty box rises, an outfeed where the full one sinks, ribs on
//   the belt that move only while it indexes (work.belt), a hollow parts feeder, the pallet.
//
// Cost: static parts are merged per material, so a stand is one draw per material (shell, face, and platinum where
// there is raw metal) plus one small instanced draw for the marks. The marks are the only detail too small to read
// from the hero, so they are hidden (no draw) while the station is far from the visitor's scroll (work.focus low; the
// pilot stands keep them a little wider, 01 has them at the hero). The few parts that move inside a merged mesh
// (05's gantry, 08's door) are moved on the CPU in the vertex buffer, and sent only when they change.
// update() allocates no arrays, objects or closures and touches only typed arrays.
//
// createStands(THREE, kit) → { build(id, g) → { update(t, dt, work) } | null }
export function createStands(THREE, kit) {
  const { RoundedBox, mats, mobile } = kit;
  const PI = Math.PI, TAU = PI * 2;

  // keep every triangle facing the way its vertex normals say (parts built from flat quads do not have to care about winding)
  function faceOut(pos, nor, idx) {
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      if (cx * nor[a] + cy * nor[a + 1] + cz * nor[a + 2] < 0) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
    }
  }

  /* ───────── parts, merged ─────────
     A collector gathers boxes and turned parts for one material into plain arrays. Boxes are rounded boxes with a
     single segment: two facets per edge, smooth-shaded, 108 triangles. Turned parts are revolved from a profile with
     hard edges between profile segments, so a chamfer stays a chamfer. */
  function collector() {
    const P = [], N = [], I = [];
    const m4 = new THREE.Matrix4(), nm = new THREE.Matrix3(), qq = new THREE.Quaternion(), ee = new THREE.Euler(), vv = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const add = (pos, nor, idx, x, y, z, rx, ry, rz) => {
      m4.compose(vv.set(x, y, z), qq.setFromEuler(ee.set(rx, ry, rz)), one);
      nm.getNormalMatrix(m4);
      const base = P.length / 3, n = pos.length / 3;
      for (let i = 0; i < n; i++) {
        vv.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(m4); P.push(vv.x, vv.y, vv.z);
        vv.set(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]).applyMatrix3(nm).normalize(); N.push(vv.x, vv.y, vv.z);
      }
      if (idx) for (let i = 0; i < idx.length; i++) I.push(idx[i] + base);
      else for (let i = 0; i < n; i++) I.push(base + i);
      return [base, base + n];                                  // the vertex range: a part that moves is addressed by it
    };
    const box = (w, h, d, r, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = new RoundedBox(w, h, d, 1, r);
      const range = add(g.attributes.position.array, g.attributes.normal.array, g.index ? g.index.array : null, x, y, z, rx, ry, rz);
      g.dispose();
      return range;
    };
    // prof: [radius, y] pairs, outer wall first and upward, then inward over the top: the normal is (dy, -dr).
    // a0…a1 turns only part of the way round (a band that follows a curved front), from +x towards +z.
    const rev = (prof, segs, x, y, z, rx = 0, ry = 0, rz = 0, a0 = 0, a1 = TAU) => {
      const pos = [], nor = [], idx = [];
      for (let s = 0; s < prof.length - 1; s++) {
        const [r0, y0] = prof[s], [r1, y1] = prof[s + 1];
        const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy) || 1, nr = dy / l, ny = -dr / l, b = pos.length / 3;
        for (let j = 0; j <= segs; j++) {
          const a = a0 + j / segs * (a1 - a0), c = Math.cos(a), sn = Math.sin(a);
          pos.push(r0 * c, y0, r0 * sn, r1 * c, y1, r1 * sn);
          nor.push(nr * c, ny, nr * sn, nr * c, ny, nr * sn);
        }
        for (let j = 0; j < segs; j++) { const a = b + j * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
      }
      return add(pos, nor, idx, x, y, z, rx, ry, rz);
    };
    // a convex profile of (z, y) points, extruded along x from x0 to x1: hard edges, flat sides
    const prism = (poly, x0, x1) => {
      let A = 0;
      for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; }
      const pl = A < 0 ? poly.slice().reverse() : poly, n = pl.length;
      const pos = [], nor = [], idx = [];
      for (let i = 0; i < n; i++) {                                   // the sides
        const a = pl[i], b = pl[(i + 1) % n], ez = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ez, ey) || 1, nz = ey / l, ny = -ez / l, v = pos.length / 3;
        pos.push(x0, a[1], a[0], x1, a[1], a[0], x1, b[1], b[0], x0, b[1], b[0]);
        for (let k = 0; k < 4; k++) nor.push(0, ny, nz);
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
      for (const [x, sx] of [[x1, 1], [x0, -1]]) {                    // the two ends
        const v = pos.length / 3;
        for (let i = 0; i < n; i++) { pos.push(x, pl[i][1], pl[i][0]); nor.push(sx, 0, 0); }
        for (let i = 1; i < n - 1; i++) { if (sx > 0) idx.push(v, v + i, v + i + 1); else idx.push(v, v + i + 1, v + i); }
      }
      faceOut(pos, nor, idx);
      return add(pos, nor, idx, 0, 0, 0, 0, 0, 0);
    };
    // a rectangular plate from y0 to y1 with a round hole in it, centred at (x, z); segs a multiple of 8, so a square's corners are vertices
    const plate = (w, d, y0, y1, r, segs, x, z) => {
      const hx = w / 2, hz = d / 2, n = segs, pos = [], nor = [], idx = [], cir = [], rect = [];
      for (let i = 0; i <= n; i++) {
        const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a), t = Math.min(hx / Math.max(Math.abs(c), 1e-9), hz / Math.max(Math.abs(s), 1e-9));
        cir.push([r * c, r * s, c, s]); rect.push([t * c, t * s]);
      }
      for (const [y, ny] of [[y1, 1], [y0, -1]]) {                    // top and bottom: the ring between the rectangle and the circle
        for (let i = 0; i < n; i++) {
          const v = pos.length / 3;
          pos.push(cir[i][0], y, cir[i][1], cir[i + 1][0], y, cir[i + 1][1], rect[i + 1][0], y, rect[i + 1][1], rect[i][0], y, rect[i][1]);
          for (let k = 0; k < 4; k++) nor.push(0, ny, 0);
          idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
        }
      }
      for (let i = 0; i < n; i++) {                                   // the hole's wall, facing the axis
        const v = pos.length / 3, c0 = cir[i], c1 = cir[i + 1];
        pos.push(c0[0], y0, c0[1], c1[0], y0, c1[1], c1[0], y1, c1[1], c0[0], y1, c0[1]);
        nor.push(-c0[2], 0, -c0[3], -c1[2], 0, -c1[3], -c1[2], 0, -c1[3], -c0[2], 0, -c0[3]);
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {      // the four sides
        const v = pos.length / 3, px = nx * hx, pz = nz * hz, tx = nz * hx, tz = nx * hz;
        pos.push(px - tx, y0, pz - tz, px + tx, y0, pz + tz, px + tx, y1, pz + tz, px - tx, y1, pz - tz);
        for (let k = 0; k < 4; k++) nor.push(nx, 0, nz);
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
      faceOut(pos, nor, idx);
      return add(pos, nor, idx, x, 0, z, 0, 0, 0);
    };
    const geometry = (dynamic = false) => {
      const g = new THREE.BufferGeometry(), pa = new THREE.BufferAttribute(new Float32Array(P), 3);
      if (dynamic) pa.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', pa);
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3));
      g.setIndex(new THREE.BufferAttribute(P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I), 1));
      g.computeBoundingSphere();
      return g;
    };
    return { box, rev, prism, plate, geometry };
  }
  const solid = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; parent.add(m); return m; };

  /* ───────── per frame: nothing allocated, nothing boxed ─────────
     Every update works on typed arrays and on this scratch. No object, array or closure is created in a frame, and no
     helper below is handed a number as an argument (the engine would box it), so a frame leaves the heap as it found it. */
  const FR = new Float64Array(4);                                      // [0] dt · [1] how much of the marks to show · [2] an unlit mark's tone · [3] darkness
  // the marks are drawn only near the visitor (wide: the pilot's reach, a little further); sets FR, says whether to draw them
  function begin(work, wide) {
    const f = work.focus || 0, dk = work.dark || 0;
    let x = wide ? (f - 0.015) / 0.075 : (f - 0.2) / 0.35;
    x = x < 0 ? 0 : x > 1 ? 1 : x;
    const det = x * x * (3 - 2 * x);
    FR[1] = det; FR[2] = 0.05 + 0.07 * dk; FR[3] = dk;
    return det > 0.004;
  }

  /* ───────── marks: one instanced draw in the agents' eye colour ─────────
     A mark is a flat quad. Its brightness is the instance colour (the material is the hall's own eye material), its
     size is the instance matrix, so a mark can light up, pop and settle without a second draw. Every winding is kept
     right-handed: a mirrored instance would be culled. A mark keeps its place and direction from the build; a frame sets
     only S (a size factor, across and along) and T (a tone) and calls flush(). Marks from index nfix on are placed by
     hand every frame (the turning ring): flush leaves their matrices alone. */
  function marks(n, cx, cy, cz, radius) {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mats.eye, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), radius);
    const M = mesh.instanceMatrix.array, C = mesh.instanceColor.array;
    const AX = new Float32Array(n * 3), AY = new Float32Array(n * 3), S = new Float32Array(n * 2).fill(1), T = new Float32Array(n);
    let nfix = n;
    const put = (i, ax, ay, az, bx, by, bz, cx_, cy_, cz_, x, y, z) => {
      const o = i * 16, k = i * 3;
      M[o] = ax; M[o + 1] = ay; M[o + 2] = az; M[o + 3] = 0;
      M[o + 4] = bx; M[o + 5] = by; M[o + 6] = bz; M[o + 7] = 0;
      M[o + 8] = cx_; M[o + 9] = cy_; M[o + 10] = cz_; M[o + 11] = 0;
      M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
      AX[k] = ax; AX[k + 1] = ay; AX[k + 2] = az; AY[k] = bx; AY[k + 1] = by; AY[k + 2] = bz;
    };
    return {
      mesh, M, S, T,
      // the build-time placements ─ facing the camera's side (+z), w × h
      front(i, x, y, z, w, h) { put(i, w, 0, 0, 0, h, 0, 0, 0, 1, x, y, z); },
      // lying flat, facing up: w along x, d along z
      up(i, x, y, z, w, d) { put(i, w, 0, 0, 0, 0, -d, 0, 1, 0, x, y, z); },
      // leaning back by a from the vertical (so it faces forward and up): w across, h along the slope
      tilt(i, x, y, z, w, h, a) { const c = Math.cos(a), s = Math.sin(a); put(i, w, 0, 0, 0, h * c, -h * s, 0, s, c, x, y, z); },
      // on a round wall: polar angle a (from +x towards +z) around (x, z), radius r
      wall(i, x, z, r, a, y, w, h) {
        const c = Math.cos(a), s = Math.sin(a);
        put(i, s * w, 0, -c * w, 0, h, 0, c, 0, s, x + c * r, y, z + s * r);
      },
      fix(k) { nfix = k; },
      flush() {
        for (let i = 0; i < nfix; i++) {
          const o = i * 16, k = i * 3, sw = S[i * 2], sh = S[i * 2 + 1];
          M[o] = AX[k] * sw; M[o + 1] = AX[k + 1] * sw; M[o + 2] = AX[k + 2] * sw;
          M[o + 4] = AY[k] * sh; M[o + 5] = AY[k + 1] * sh; M[o + 6] = AY[k + 2] * sh;
        }
        for (let i = 0; i < n; i++) { const k = i * 3, v = T[i]; C[k] = C[k + 1] = C[k + 2] = v; }
        mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
      },
    };
  }

  /* springs with a little overshoot: a mark that ignites arrives, swells a touch and settles. A frame writes the
     targets into t (and, if it wants another damping, z), then calls run(); dt comes from FR[0]. */
  const SPR_W = 20, SPR_Z = 0.55, SPR_W2 = SPR_W * SPR_W;
  function springs(n) {
    const x = new Float32Array(n), v = new Float32Array(n), t = new Float32Array(n), z = new Float32Array(n).fill(SPR_Z);
    return {
      x, v, t, z,
      run() {
        const h = FR[0] * 0.5;
        for (let i = 0; i < n; i++) {
          let xi = x[i], vi = v[i];
          const ti = t[i], c = 2 * z[i] * SPR_W;
          for (let k = 0; k < 2; k++) { vi += (SPR_W2 * (ti - xi) - c * vi) * h; xi += vi * h; }
          x[i] = xi; v[i] = vi;
        }
      },
    };
  }

  // a row of cells lit by a spring set (targets 0…1 already in sp.t, run() already called): brightness follows the
  // spring, size swells with the speed of its ignition and settles. gain < 1 keeps a lit cell a little under full.
  function cells(mk, sp, i0, n, gain = 1) {
    const S = mk.S, T = mk.T;
    return () => {
      const off = FR[2], det = FR[1];
      for (let i = 0; i < n; i++) {
        const x = sp.x[i], q = sp.v[i] * 0.075, k = (i0 + i) * 2;
        S[k] = S[k + 1] = 0.8 + 0.2 * (x > 0 ? x : 0) + 0.5 * (q < 0 ? 0 : q > 1 ? 1 : q);
        T[i0 + i] = (off + (1 - off) * gain * (x < 0 ? 0 : x > 1 ? 1 : x)) * det;
      }
    };
  }

  /* ═════════ 04 — CAD: the scanning table ═════════
     A black-glass turntable under the part, carried by the white body. A ring of strobe marks runs round the table
     and turns with the part; while the agent scans, a bright patch runs round it with the beam. On the front, a
     dark strip: a bar that fills with the layers. */
  function stand04(g) {
    const CX = 0.5, CZ = 0.05;
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const BODY_TOP = 0.32, FRONT = 0.59, STRIP_Y = 0.19;

    face.box(1.16, 0.06, 1.0, 0.01, CX, 0.03, CZ);                            // the plinth, set back under the body
    shell.box(1.24, BODY_TOP - 0.06, 1.08, 0.02, CX, (BODY_TOP + 0.06) / 2, CZ);   // the body: x −0.12…1.12, z −0.49…0.59
    const seg = mobile ? 40 : 64;
    face.rev([[0.4, BODY_TOP - 0.02], [0.4, 0.38]], seg, CX, 0, CZ);           // the neck: a dark gap between body and table
    face.rev([[0.486, 0.36], [0.5, 0.374], [0.5, 0.585], [0.486, 0.599], [0, 0.599]], seg, CX, 0, CZ);   // the table; its top is the part's floor
    face.box(0.8, 0.075, 0.01, 0.012, CX, STRIP_Y, FRONT + 0.002);             // the strip's glass, 7 mm proud of the body

    solid(shell.geometry(), mats.shell, root);
    solid(face.geometry(), mats.face, root);

    const NB = 12, NR = mobile ? 24 : 36, WALL = 0.501, WALL_Y = 0.48, GLOW = NB, R0 = NB + 1;
    const mk = marks(R0 + NR, CX, 0.4, CZ, 1.1);
    root.add(mk.mesh);
    const zFront = FRONT + 0.008;
    for (let i = 0; i < NB; i++) mk.front(i, CX + (i - (NB - 1) / 2) * 0.0625, STRIP_Y, zFront, 0.044, 0.04);
    mk.front(GLOW, CX, 0.028, CZ + 0.5 + 0.001, 1.04, mobile ? 0.026 : 0.014);   // a line of light in the gap under the body
    const TW = mobile ? 0.04 : 0.026, TH = mobile ? 0.07 : 0.06;                // a mark must stay a few pixels wide on a phone
    for (let i = 0; i < NR; i++) mk.wall(R0 + i, CX, CZ, WALL, i / NR * TAU, WALL_Y, i % 6 === 0 ? TW * 1.3 : TW, i % 6 === 0 ? TH * 1.7 : TH);   // the ring: every sixth tick is a long one
    mk.fix(R0);                                                                   // the ring is placed by hand every frame
    const M = mk.M, T = mk.T;

    const sp = springs(NB), act = springs(1), row = cells(mk, sp, 0, NB);

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, true);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3];
        // the part's visible height as a fraction: it rises with the scan, then is taken away from the top
        const cyc = work.cyc || 0, u = (cyc - 0.9) * 10, fade = cyc > 0.9 ? u * u * (3 - 2 * u) : 0, k = (work.k || 0) - fade;
        const lit = (k < 0 ? 0 : k > 1 ? 1 : k) * NB;
        for (let i = 0; i < NB; i++) sp.t[i] = lit > i + 0.02 ? 1 : 0;
        sp.run(); row();
        // the ring: turns with the part; brighter while scanning; a patch runs round it with the beam
        act.t[0] = work.active || 0; act.run();
        const a = act.x[0], ac = a < 0 ? 0 : a > 1 ? 1 : a, spin = work.spin || 0;
        const base = 0.08 + 0.07 * dk + 0.12 * ac, ang = t * 2.4;                  // ang: the scan beam's sweep, as in the station's own loop
        let q = (a - 0.55) / 0.35; q = q < 0 ? 0 : q > 1 ? 1 : q;
        const amp = q * q * (3 - 2 * q);
        for (let i = 0; i < NR; i++) {
          const phi = i / NR * TAU - spin;                                         // rotation.y = spin carries a point from φ to φ − spin
          let d = phi - ang; d -= TAU * Math.round(d / TAU);                       // d < 0: the tick is behind the beam, in its tail
          const v = base + (1 - base) * amp * (d >= 0 ? Math.exp(-d * d / 0.03) : Math.exp(d / 0.65));
          const c = Math.cos(phi), s = Math.sin(phi), major = i % 6 === 0, w = major ? TW * 1.3 : TW, h = major ? TH * 1.7 : TH, o = (R0 + i) * 16;
          M[o] = s * w; M[o + 2] = -c * w; M[o + 5] = h; M[o + 8] = c; M[o + 10] = s;                 // the wall's matrix, as in marks().wall
          M[o + 12] = CX + c * WALL; M[o + 13] = WALL_Y; M[o + 14] = CZ + s * WALL;
          let e = (s - 0.1) / 0.3; e = e < 0 ? 0 : e > 1 ? 1 : e;                  // a mark turning edge-on to the visitor fades out instead of shimmering
          T[R0 + i] = v * det * e * e * (3 - 2 * e);
        }
        T[GLOW] = (0.1 + 0.2 * ac + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 05 — G-code: the machining table with a gantry ═════════
     The same body, a black-glass table, a vise on it holding a block of raw metal, two rails and a portal that rides
     them. The portal carries the spindle: it follows the tool exactly, in the frame it is drawn. On the front, a
     strip of six marks that step forward with each pass. */
  function stand05(g) {
    const CX = 0.3;
    const root = new THREE.Group();
    const shell = collector(), face = collector(), metal = collector();
    const BODY_TOP = 0.36, FRONT = 0.55, STRIP_Y = 0.2;

    face.box(1.3, 0.06, 1.0, 0.01, CX, 0.03, 0);
    shell.box(1.4, BODY_TOP - 0.06, 1.1, 0.02, CX, (BODY_TOP + 0.06) / 2, 0);   // x −0.4…1.0, z −0.55…0.55
    face.box(1.0, 0.06, 0.7, 0.008, CX, 0.37, 0);                              // the dark gap
    face.box(1.14, 0.12, 0.9, 0.012, CX, 0.46, 0);                             // the table, top at 0.52
    face.box(1.0, 0.14, 0.1, 0.012, CX, 0.59, 0.4);                            // the vise: front and back jaws
    face.box(1.0, 0.14, 0.1, 0.012, CX, 0.59, -0.4);
    face.rev([[0.018, 0.45], [0.018, 0.58], [0, 0.58]], 16, CX, 0.59, 0, PI / 2);                  // the lead screw
    face.rev([[0, -0.08], [0.011, -0.08], [0.011, 0.08], [0, 0.08]], 12, CX, 0.59, 0.585, 0, 0, PI / 2);   // and its handle
    face.box(0.8, 0.075, 0.01, 0.012, CX, STRIP_Y, FRONT + 0.002);

    metal.box(1.0, 0.36, 0.7, 0.012, CX, 0.7, 0);                               // the stock: its top at 0.88, 4 mm under the toolpath line
    for (const x of [-0.35, 0.95]) metal.box(0.04, 0.03, 1.0, 0.006, x, BODY_TOP + 0.015, 0);   // the rails

    // the portal and the carriage: the only parts that move, kept at the end of the buffer
    const legs = [face.box(0.07, 1.21, 0.1, 0.01, -0.35, 0.995, 0), face.box(0.07, 1.21, 0.1, 0.01, 0.95, 0.995, 0)];
    const beam = face.box(1.37, 0.08, 0.09, 0.01, CX, 1.56, 0);
    const block = face.box(0.17, 0.13, 0.15, 0.01, CX, 1.565, 0);
    const spindle = face.rev([[0.035, 1.355], [0.035, 1.385], [0.05, 1.385], [0.05, 1.7], [0.042, 1.71], [0, 1.71]], mobile ? 20 : 32, CX, 0, 0);
    const from = legs[0][0], portalTo = beam[1], carFrom = block[0], carTo = spindle[1];

    solid(shell.geometry(), mats.shell, root);
    const fg = face.geometry(true);
    fg.boundingSphere.radius += 0.5;
    solid(fg, mats.face, root);
    solid(metal.geometry(), mats.platinum, root);
    const pos = fg.attributes.position, P = pos.array, B = new Float32Array(P);

    const NB = 6, zFront = FRONT + 0.008, ST = 0.12, GLOW = NB;
    const mk = marks(NB + 1, CX, 0.8, 0, 1.4);
    root.add(mk.mesh);
    for (let i = 0; i < NB; i++) mk.front(i, CX + (i - (NB - 1) / 2) * ST, STRIP_Y, zFront, 0.09, 0.04);
    mk.front(GLOW, CX, 0.028, 0.5 + 0.001, 1.14, mobile ? 0.026 : 0.014);       // a line of light in the gap under the body
    const sp = springs(NB), row = cells(mk, sp, 0, NB);

    g.add(root);
    return {
      update(t, dt, work) {
        // the portal moves with the tool's z, the carriage with its x and z: this frame, rigidly, no lag
        const dx = (work.x === undefined ? CX : work.x) - CX, dz = work.z || 0;
        for (let i = from * 3 + 2; i < portalTo * 3; i += 3) P[i] = B[i] + dz;
        for (let i = carFrom * 3; i < carTo * 3; i += 3) { P[i] = B[i] + dx; P[i + 2] = B[i + 2] + dz; }
        pos.needsUpdate = true;

        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, true);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3];
        // six passes of four moves each (the spiral in the station's loop has 24 points)
        const k = work.k || 0, seg = (k < 0 ? 0 : k > 1 ? 1 : k) * 23, pass = Math.min(5, Math.floor(seg / 4));
        let frac = (seg - pass * 4) / (pass < 5 ? 4 : 3); frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
        for (let i = 0; i < NB; i++) sp.t[i] = i < pass ? 1 : i === pass ? (frac > 0.999 ? 1 : 0.16 + 0.42 * frac) : 0;
        sp.run(); row();
        mk.T[GLOW] = (0.12 + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 01 — tender: the filing tray and the reject plate ═════════
     The agent reads each card in front of its face. A filed card shrinks into the tray's dark hopper, which lights for
     an instant and settles while the strip counts the card; a rejected card falls onto a dark floor plate that gives a
     dimmer flash. No red anywhere: the plate is glass like the visors. */
  function stand01(g) {
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const TX = 1.9, TZ = 0.9, TW = 0.86, TD = 0.72, TOP = 0.37;                 // the tray: x 1.47…2.33, z 0.54…1.26
    const RX = -0.4, RZ = 1.1, RT = 0.03;                                         // the plate: x −0.7…−0.1, z 0.9…1.3, 0.03 tall
    face.box(TW - 0.08, 0.06, TD - 0.08, 0.01, TX, 0.03, TZ);                    // plinth, set back
    shell.box(TW, 0.27, TD, 0.02, TX, 0.195, TZ);                                   // body, y 0.06…0.33
    shell.box(TW - 0.04, 0.04, TD - 0.04, 0.015, TX, 0.35, TZ);                      // a lid, a step in from the body, top at 0.37
    face.box(0.4, 0.014, 0.22, 0.006, TX, TOP + 0.004, TZ);                       // the hopper: dark glass, top at 0.381, the opening cards shrink into
    face.box(0.74, 0.075, 0.01, 0.012, TX, 0.2, TZ + TD / 2 + 0.002);            // strip glass
    face.box(0.6, RT, 0.4, 0.008, RX, RT / 2, RZ);                                 // the reject plate

    solid(shell.geometry(), mats.shell, root);
    solid(face.geometry(), mats.face, root);

    const NB = 12, HOP = NB, TLINE = NB + 1, RPLATE = NB + 2, RLINE = NB + 3, ROUT = NB + 4;   // ROUT: four lines outlining the plate
    const mk = marks(NB + 8, 0.75, 0.2, 0.9, 1.9);
    root.add(mk.mesh);
    const zS = TZ + TD / 2 + 0.008;
    for (let i = 0; i < NB; i++) mk.front(i, TX + (i - (NB - 1) / 2) * 0.0585, 0.2, zS, 0.042, 0.04);
    mk.up(HOP, TX, TOP + 0.0145, TZ, 0.36, 0.18);                                  // the hopper's light
    mk.front(TLINE, TX, 0.028, TZ + (TD - 0.08) / 2 + 0.001, TW - 0.2, mobile ? 0.026 : 0.014);   // a line of light in the gap under the tray
    mk.up(RPLATE, RX, RT + 0.001, RZ, 0.5, 0.3);                                   // the plate's light
    mk.front(RLINE, RX, RT / 2, RZ + 0.2 + 0.001, 0.5, mobile ? 0.018 : 0.012);
    for (const [k, dz] of [[0, -0.18], [1, 0.18]]) mk.up(ROUT + k, RX, RT + 0.0012, RZ + dz, 0.56, 0.014);
    for (const [k, dx] of [[2, -0.28], [3, 0.28]]) mk.up(ROUT + k, RX + dx, RT + 0.0012, RZ, 0.014, 0.36);
    const T = mk.T;

    const sp = springs(NB), fl = springs(2), act = springs(1), row = cells(mk, sp, 0, NB);
    fl.z.fill(0.7);
    let lastA = 0, lastR = 0, synced = false;

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) { synced = false; return; }
        const det = FR[1], dk = FR[3];
        const A = work.accepted | 0, R = work.rejected | 0;
        if (!synced) { lastA = A; lastR = R; synced = true; }                      // counters ran on while the marks were hidden
        if (A !== lastA) { fl.v[0] += 16; lastA = A; }                              // a card was filed: kick the hopper's light
        if (R !== lastR) { fl.v[1] += 16; lastR = R; }
        const lit = A % (NB + 1);
        for (let i = 0; i < NB; i++) sp.t[i] = i < lit ? 1 : 0;
        sp.run(); row();
        fl.run(); act.t[0] = work.active || 0; act.run();                            // the flashes fall back to 0 (fl.t stays 0)
        const f0 = fl.x[0] < 0 ? 0 : fl.x[0] > 1 ? 1 : fl.x[0], f1 = fl.x[1] < 0 ? 0 : fl.x[1] > 1 ? 1 : fl.x[1];
        const a = act.x[0], ac = a < 0 ? 0 : a > 1 ? 1 : a, o = (0.1 + 0.5 * dk + 0.6 * f1) * det;
        T[HOP] = 0.8 * f0 * det;
        T[RPLATE] = 0.45 * f1 * det;
        T[TLINE] = (0.09 + 0.2 * ac + 0.5 * dk + 0.4 * f0) * det;
        T[RLINE] = (0.07 + 0.5 * dk + 0.6 * f1) * det;
        T[ROUT] = T[ROUT + 1] = T[ROUT + 2] = T[ROUT + 3] = o;
        mk.flush();
      },
    };
  }

  /* ═════════ 02 — costing: the plinth the price columns rise from ═════════
     One black slab, a dark socket round the foot of every column, and a low console at the front whose sloped glass
     faces the visitor. The socket of the column that is rising lights its ring of ticks and settles when it is done;
     the strip is the running total. */
  function stand02(g) {
    const root = new THREE.Group();
    const face = collector();
    const CX = 0.62, NCOL = 5, X0 = 0.08, DX = 0.27;
    face.box(1.6, 0.04, 0.65, 0.01, CX, 0.02, 0.075);                             // plinth, set back: x −0.18…1.42, z −0.25…0.40
    face.box(1.7, 0.03, 0.75, 0.012, CX, 0.055, 0.075);                           // the slab: x −0.23…1.47, z −0.30…0.45, top 0.07
    face.prism([[0.27, 0.07], [0.45, 0.07], [0.45, 0.085], [0.37, 0.15], [0.27, 0.15]], CX - 0.45, CX + 0.45);   // the console, no higher than 0.15
    const A = Math.atan2(0.08, 0.065);                                               // the slope leans back 51° from the vertical
    face.box(0.8, 0.092, 0.008, 0.004, CX, 0.121, 0.4128, -A, 0, 0);              // its glass
    const sock = mobile ? 20 : 28;
    for (let k = 0; k < NCOL; k++) {
      const x = X0 + k * DX;
      face.rev([[0.115, 0.07], [0.115, 0.12], [0.088, 0.12], [0.088, 0.07]], sock, x, 0, 0);   // a socket: the column rises out of it
      face.rev([[0.088, 0.0715], [0, 0.0715]], sock, x, 0, 0);
    }
    solid(face.geometry(), mats.face, root);

    const NB = 12, NT = mobile ? 8 : 10, GLOW = NB, T0 = NB + 1;
    const mk = marks(T0 + NCOL * NT, CX, 0.1, 0.1, 1.2);
    root.add(mk.mesh);
    const sy = 0.1175 + Math.sin(A) * 0.0095, sz = 0.41 + Math.cos(A) * 0.0095;         // marks sit 1 mm in front of the glass (9.5 mm off the slope)
    for (let i = 0; i < NB; i++) mk.tilt(i, CX + (i - (NB - 1) / 2) * 0.0625, sy, sz, 0.044, 0.04, A);
    mk.front(GLOW, CX, 0.016, 0.075 + 0.325 + 0.001, 1.4, mobile ? 0.02 : 0.012);
    for (let k = 0; k < NCOL; k++) for (let j = 0; j < NT; j++) mk.wall(T0 + k * NT + j, X0 + k * DX, 0, 0.1165, j / NT * TAU + 0.3, 0.095, 0.03, 0.03);
    const T = mk.T, S = mk.S;

    const sp = springs(NB), so = springs(NCOL), row = cells(mk, sp, 0, NB);
    const LC = new Float64Array(1);                                                  // the cycle position last frame
    let hi = -1;

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3];
        const cyc = work.cyc || 0, gr = work.growing === undefined ? -1 : work.growing;
        if (cyc < LC[0] - 0.5) hi = -1;                                            // a new cycle
        LC[0] = cyc;
        if (gr > hi) hi = gr;
        if (cyc > 0.9) hi = -1;                                                    // the columns are being taken away
        const k = work.k || 0, lit = (k < 0 ? 0 : k > 1 ? 1 : k) * NB;
        for (let i = 0; i < NB; i++) sp.t[i] = lit > i + 0.02 ? 1 : 0;
        sp.run(); row();
        for (let c = 0; c < NCOL; c++) so.t[c] = gr === c ? 1 : c <= hi ? 0.3 : 0.06;
        so.run();
        for (let c = 0; c < NCOL; c++) {
          const x = so.x[c], q = so.v[c] * 0.075, s = 0.8 + 0.2 * (x > 0 ? x : 0) + 0.5 * (q < 0 ? 0 : q > 1 ? 1 : q);
          const v = (0.04 + 0.05 * dk + (0.96 - 0.05 * dk) * (x < 0 ? 0 : x > 1 ? 1 : x)) * det;
          for (let j = 0; j < NT; j++) { const i = T0 + c * NT + j; S[i * 2] = S[i * 2 + 1] = s; T[i] = v; }
        }
        T[GLOW] = (0.12 + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 03 — finance: the vault ═════════
     A round white vault with a black glass band whose ticks twinkle as coins leave the open mouth, and a strip that
     reads the flow like a level meter. The mouth stays open: nothing of the vault rises above 0.64. */
  function stand03(g) {
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const VX = -0.35, seg = mobile ? 32 : 48;
    face.rev([[0.46, 0], [0.46, 0.07]], seg, VX, 0, 0);                            // plinth, set back
    shell.rev([[0.488, 0.06], [0.5, 0.072], [0.5, 0.488], [0.488, 0.5], [0, 0.5]], seg, VX, 0, 0);   // the body, with a ledge on top
    face.rev([[0.42, 0.48], [0.42, 0.545]], seg, VX, 0, 0);                        // the dark gap
    face.rev([[0.488, 0.54], [0.5, 0.552], [0.5, 0.628], [0.488, 0.64], [0.38, 0.64]], seg, VX, 0, 0);   // the band round the mouth
    shell.rev([[0.38, 0.64], [0.38, 0.545]], seg, VX, 0, 0);                       // the mouth's white lining
    face.rev([[0.38, 0.545], [0, 0.545]], seg, VX, 0, 0);                          // and its dark floor, 0.1 down
    const half = 0.8;
    face.rev([[0.5, 0.22], [0.505, 0.225], [0.505, 0.295], [0.5, 0.3]], 28, VX, 0, 0, 0, 0, 0, PI / 2 - half, PI / 2 + half);   // the strip's glass, a band that follows the drum
    solid(shell.geometry(), mats.shell, root);
    solid(face.geometry(), mats.face, root);

    const NB = 12, NT = mobile ? 18 : 24, T0 = NB, NG = 8, G0 = NB + NT;
    const mk = marks(NB + NT + NG, VX, 0.4, 0, 1.2);
    root.add(mk.mesh);
    for (let j = 0; j < NG; j++) mk.wall(G0 + j, VX, 0, 0.4615, PI / 2 + (j - (NG - 1) / 2) * 0.215, 0.028, 0.11, mobile ? 0.026 : 0.014);   // a line of light under the vault
    for (let i = 0; i < NB; i++) mk.wall(i, VX, 0, 0.506, PI / 2 - (i - (NB - 1) / 2) * 0.125, 0.26, 0.044, 0.04);   // the strip, left to right
    for (let j = 0; j < NT; j++) mk.wall(T0 + j, VX, 0, 0.5005, j / NT * TAU, 0.59, 0.03, 0.05);                      // the ticks on the band
    const T = mk.T, S = mk.S;

    const sp = springs(NB), tw = springs(NT), row = cells(mk, sp, 0, NB);
    tw.z.fill(0.6);
    const LV = new Float64Array(2);                                                  // [0] the launch last frame · [1] the smoothed flow
    let next = 0;

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3], L = work.launch || 0;
        if (L - LV[0] > 0.3) { tw.v[next] += 18; next = (next + 7) % NT; }          // a coin left: a tick catches the light
        LV[0] = L;
        LV[1] += (L - LV[1]) * (1 - Math.exp(-FR[0] * 5));
        const lvl = LV[1], lit = lvl * NB;
        for (let i = 0; i < NB; i++) sp.t[i] = lit > i + 0.5 ? 1 : 0;
        sp.run(); row();
        tw.run();
        const base = 0.08 + 0.07 * dk + 0.1 * lvl;
        for (let j = 0; j < NT; j++) {
          const x = tw.x[j], xc = x < 0 ? 0 : x > 1 ? 1 : x, i = T0 + j;
          S[i * 2] = S[i * 2 + 1] = 0.9 + 0.5 * xc;
          T[i] = (base + (1 - base) * xc) * det;
        }
        for (let j = 0; j < NG; j++) T[G0 + j] = (0.1 + 0.2 * lvl + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 06 — stock: the rack ═════════
     Black posts, white shelves, bars of raw metal. Each shelf's edge carries a strip with one cell under every bar: lit
     when the bar is there. While the cart carries a blank, one slot is empty: its bar shrinks away and comes back with
     a settle when the cart has gone. */
  function stand06(g) {
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const RX = -0.9, RZ = -0.83, SH = [0.45, 1.05, 1.65];                           // 3 cm further back than the old rack: the cart passes 0.17 from the strips
    face.box(1.74, 0.04, 0.62, 0.01, RX, 0.02, RZ);                                // the base: x −1.77…−0.03, z −1.14…−0.52
    for (const px of [-0.78, 0.78]) for (const pz of [-0.27, 0.27]) face.box(0.06, 1.96, 0.06, 0.01, RX + px, 1.02, RZ + pz);   // posts, 2.0 tall
    for (const sy of SH) {
      shell.box(1.64, 0.04, 0.62, 0.012, RX, sy, RZ);                              // the shelf, a centimetre proud of the posts
      shell.box(1.64, 0.095, 0.025, 0.01, RX, sy - 0.0325, RZ + 0.3075);           // its front edge, deep enough to carry a strip
      face.box(1.5, 0.05, 0.008, 0.004, RX, sy - 0.035, RZ + 0.323);               // the strip's glass
    }
    solid(shell.geometry(), mats.shell, root);
    solid(face.geometry(), mats.face, root);

    const bg = new THREE.CylinderGeometry(0.075, 0.075, 0.56, mobile ? 14 : 20); bg.rotateX(PI / 2);
    const bars = new THREE.InstancedMesh(bg, mats.platinum, 12);
    const BM = bars.instanceMatrix.array;
    for (let k = 0; k < 12; k++) { const o = k * 16; BM[o] = BM[o + 5] = BM[o + 10] = BM[o + 15] = 1; BM[o + 12] = RX - 0.54 + 0.36 * (k % 4); BM[o + 13] = SH[(k / 4) | 0] + 0.1; BM[o + 14] = RZ; }
    bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(bars);

    const NB = 12, GLOW = NB, EMPTY = 3;
    const mk = marks(NB + 1, RX, 1.0, RZ, 2.2);
    root.add(mk.mesh);
    for (let k = 0; k < NB; k++) mk.front(k, RX - 0.54 + 0.36 * (k % 4), SH[(k / 4) | 0] - 0.035, RZ + 0.328, 0.1, 0.04);   // a cell under every bar
    mk.front(GLOW, RX, 0.02, RZ + 0.311, 1.5, mobile ? 0.024 : 0.012);
    const T = mk.T;

    const sp = springs(NB), bar = springs(1), row = cells(mk, sp, 0, NB, 0.8);
    bar.x[0] = 1;
    const LS = new Float64Array(1); LS[0] = 1;                                       // the empty bar's scale as last written

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        // the empty slot: the bar leaves quickly (no overshoot below nothing) and returns with a settle
        const carry = work.carry ? 1 : 0;
        bar.t[0] = 1 - carry; bar.z[0] = carry ? 1 : 0.45; bar.run();
        const sc = bar.x[0] < 0.001 ? 0.001 : bar.x[0];
        if (Math.abs(sc - LS[0]) > 0.0005) { const o = EMPTY * 16; BM[o] = BM[o + 5] = BM[o + 10] = sc; bars.instanceMatrix.needsUpdate = true; LS[0] = sc; }

        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3];
        for (let k = 0; k < NB; k++) sp.t[k] = 1;
        sp.run();
        sp.x[EMPTY] = bar.x[0] > 1.2 ? 1.2 : bar.x[0] < 0 ? 0 : bar.x[0]; sp.v[EMPTY] = bar.v[0];   // that cell follows its bar
        row();
        T[GLOW] = (0.12 + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 08 — production: the machine, its loading hatch, the tray feeder ═════════
     A white cell with a black bezel round its window; the window glass is the stand's own material, warm while the
     machine cuts and settling back to dim after. The arm loads through a hatch in the left face: a sliding door
     (work.door, 0 closed … 1 open, straight up into the wall) over a dark pocket 0.55 deep with a chuck at the back. The tray is a
     hollow pedestal; its dark glass top, exactly at 0.5, has a round opening the next blank rises through. On top of
     the machine, a dark status bar whose cells fill with the cycle. */
  function stand08(g) {
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const X0 = -0.075, X1 = 1.675, Z0 = -0.975, Z1 = 0.275, Y0 = 0.06, Y1 = 1.44, MX = 0.8, MZ = -0.35;   // the enclosure's footprint, unchanged
    const HY = 0.85, HZ = 0.0, HH = 0.22, PK = 0.48;                               // the hatch: 0.44 × 0.44, its pocket reaching x 0.48. Centred on z 0, not 0.05:
                                                                                   // at 0.05 the opening's front edge would sit 5 mm from the machine's front face
    face.box(1.65, 0.06, 1.15, 0.01, MX, 0.03, MZ);                                // plinth, set back
    // the body round the pocket, as boxes that overlap one another, so no seam shows where they meet
    const bx = (x0, x1, y0, y1, z0, z1) => shell.box(x1 - x0, y1 - y0, z1 - z0, 0.02, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    // the front is one slab across the whole width, so no two faces share the front plane (where two boxes' bevels met
    // there, a hairline of the one showed through the window); the right block stops short inside it and 3 mm in from the side
    bx(PK, X1 - 0.003, Y0, Y1, Z0, HZ + HH + 0.02);                                // the right block: its left face is the pocket's back wall
    bx(X0, 0.62, Y0, HY - HH, Z0, Z1);                                             // below the hatch
    bx(X0, 0.62, HY + HH, Y1, Z0, Z1);                                             // above it
    bx(X0, 0.62, Y0, Y1, Z0, HZ - HH);                                             // behind it
    bx(X0, X1, Y0, Y1, HZ + HH, Z1);                                               // in front of it, and the whole front
    shell.box(1.67, 0.06, 1.17, 0.015, MX, 1.47, MZ);                              // a step on top
    shell.box(0.07, 0.12, 0.52, 0.02, X0 + 0.035, 1.5, HZ);                        // a hood on the roof's left edge: the open door's top ends in it, so nothing stands in front of the face
    face.box(0.9, 0.06, 0.07, 0.012, MX, 1.53, 0.17);                              // the status bar, set back from the front
    // the window opening 1.1 × 0.6 at (0.8, 1.0): a bezel round it, the glass inside
    face.box(1.22, 0.06, 0.012, 0.008, MX, 1.33, 0.281);
    face.box(1.22, 0.06, 0.012, 0.008, MX, 0.67, 0.281);
    face.box(0.06, 0.6, 0.012, 0.008, MX - 0.58, 1.0, 0.281);
    face.box(0.06, 0.6, 0.012, 0.008, MX + 0.58, 1.0, 0.281);
    face.box(1.1, 0.04, 0.008, 0.006, MX, 0.45, 0.2775);                           // a dark inlay low on the front
    for (let i = 0; i < 5; i++) face.box(0.022, 0.5, 0.008, 0.006, 1.678, 0.75, MZ + (i - 2) * 0.14);   // vents on the right side
    // the pocket: dark glass lining from 3.5 cm inside the opening, a chuck round the blank's far end, the spindle behind it
    const lin = (x0, x1, y0, y1, z0, z1) => face.box(x1 - x0, y1 - y0, z1 - z0, 0.002, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    lin(-0.04, PK - 0.002, HY - HH + 0.002, HY - HH + 0.006, HZ - HH + 0.002, HZ + HH - 0.002);       // floor
    lin(-0.04, PK - 0.002, HY + HH - 0.006, HY + HH - 0.002, HZ - HH + 0.002, HZ + HH - 0.002);       // ceiling
    lin(-0.04, PK - 0.002, HY - HH + 0.002, HY + HH - 0.002, HZ - HH + 0.002, HZ - HH + 0.006);       // behind
    lin(-0.04, PK - 0.002, HY - HH + 0.002, HY + HH - 0.002, HZ + HH - 0.006, HZ + HH - 0.002);       // in front
    lin(PK - 0.006, PK - 0.002, HY - HH + 0.002, HY + HH - 0.002, HZ - HH + 0.002, HZ + HH - 0.002);  // back wall
    face.rev([[0.15, -0.04], [0.15, 0.04], [0.1, 0.04], [0.1, -0.04], [0.15, -0.04]], 32, 0.28, HY, 0.05, 0, 0, -PI / 2);   // the chuck: a ring the blank's far end passes through
    face.rev([[0, 0], [0.12, 0], [0.12, PK - 0.34 - 0.002], [0, PK - 0.34 - 0.002]], 32, 0.34, HY, 0.05, 0, 0, -PI / 2);           // the spindle it ends against
    // the tray: x −1.855…−1.385, z 0.315…0.785 (0.47 square, so its corner stays 0.16 from the arm's base flange), hollow; its top
    // at exactly 0.5 with a round opening
    const TX = -1.62, TZ = 0.55;
    face.box(0.42, 0.05, 0.42, 0.01, TX, 0.025, TZ);
    face.plate(0.47, 0.47, 0.46, 0.5, 0.11, 32, TX, TZ);                           // the glass top, a 0.11 opening in its centre
    face.rev([[0.11, 0.46], [0.11, 0.18], [0, 0.18]], 32, TX, 0, TZ);              // the pedestal is hollow 0.32 down: a dark shaft the next blank rises in
    shell.box(0.04, 0.41, 0.47, 0.01, TX - 0.215, 0.255, TZ);
    shell.box(0.04, 0.41, 0.47, 0.01, TX + 0.215, 0.255, TZ);
    shell.box(0.47, 0.41, 0.04, 0.01, TX, 0.255, TZ - 0.215);
    shell.box(0.47, 0.41, 0.04, 0.01, TX, 0.255, TZ + 0.215);
    // the hatch door, last in the buffer: the only part of the shell that moves. It sits 4 cm behind the wall's face, in the
    // lip's shadow, a little wider than the opening so it overlaps the lip; it rises straight up (0.47 for door = 1) inside
    // the wall above the hatch, where the body hides it, and its top ends in the hood on the roof
    const door = shell.box(0.02, 0.46, 0.46, 0.006, X0 + 0.049, HY, HZ);
    const dFrom = door[0], dTo = door[1];

    const sg = shell.geometry(true);
    sg.boundingSphere.radius += 0.5;
    solid(sg, mats.shell, root);
    solid(face.geometry(), mats.face, root);
    const spos = sg.attributes.position, SP = spos.array, SB = new Float32Array(SP);

    const DIM = new THREE.Color(0x5a4a3c), WARM = new THREE.Color(0xffe4c8);
    const winMat = new THREE.MeshBasicMaterial({ color: 0x5a4a3c, fog: true }), wc = winMat.color;
    const win = new THREE.Mesh(new RoundedBox(1.104, 0.604, 0.01, 1, 0.004), winMat);   // 2 mm bigger than the opening: its edge tucks under the bezel
    win.position.set(MX, 1.0, 0.2785); win.matrixAutoUpdate = false; win.updateMatrix(); root.add(win);

    const NB = 12, GLOW = NB, GLOW2 = NB + 1;
    const mk = marks(NB + 2, 0.4, 0.8, 0.2, 2.6);
    root.add(mk.mesh);
    for (let i = 0; i < NB; i++) mk.front(i, MX + (i - (NB - 1) / 2) * 0.0675, 1.53, 0.17 + 0.035 + 0.001, 0.045, 0.04);
    mk.front(GLOW, MX, 0.028, MZ + 0.575 + 0.001, 1.4, mobile ? 0.026 : 0.014);
    mk.front(GLOW2, TX, 0.025, TZ + 0.21 + 0.001, 0.3, mobile ? 0.026 : 0.014);
    const T = mk.T;

    const sp = springs(NB), row = cells(mk, sp, 0, NB);
    const ST = new Float64Array(2);                                                  // [0] how warm the glass is · [1] the door as last written

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        // the door: straight up with work.door, exactly; the buffer is sent only while it moves
        const d0 = work.door || 0, d = d0 < 0 ? 0 : d0 > 1 ? 1 : d0;
        if (Math.abs(d - ST[1]) > 0.0004) {
          const dy = d * 0.47;
          for (let i = dFrom * 3 + 1; i < dTo * 3; i += 3) SP[i] = SB[i] + dy;
          spos.needsUpdate = true; ST[1] = d;
        }
        // the glass: the flicker as it comes (the sprite in front of it does the same), a soft fall when the cut is over
        const f = work.flick || 0, w0 = ST[0], w = w0 + (f - w0) * (f > w0 ? 1 : 1 - Math.exp(-FR[0] * 9));
        ST[0] = w;
        wc.r = DIM.r + (WARM.r - DIM.r) * w; wc.g = DIM.g + (WARM.g - DIM.g) * w; wc.b = DIM.b + (WARM.b - DIM.b) * w;

        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) return;
        const det = FR[1], dk = FR[3];
        // the bar follows the cycle (0…6 s)
        const lit = ((work.u || 0) / 6) * NB;
        for (let i = 0; i < NB; i++) sp.t[i] = lit > i + 0.02 ? 1 : 0;
        sp.run(); row();
        T[GLOW] = (0.1 + 0.15 * w + 0.5 * dk) * det;
        T[GLOW2] = (0.1 + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  /* ═════════ 09 — packing: the conveyor, the feeder, the pallet ═════════
     A white conveyor, hollow, with a black belt that has an opening at each end of the line: the erector, where each
     empty box rises from, and the outfeed, where the full box sinks. Both are dark shafts 0.5 deep. Faint ribs ride the
     belt with work.belt (it moves only while the line indexes), the openings glow while it does, and a strip on the front
     counts the boxes that have gone down, a cell per box, settling as it lights. The parts feeder is a hollow pedestal. */
  function stand09(g) {
    const root = new THREE.Group();
    const shell = collector(), face = collector();
    const CX = 0.25, CZ = -0.25, BX0 = -1.38, BX1 = 1.88, Z0 = -0.58, Z1 = 0.08;   // the body: x −1.38…1.88 (the old belt, 0.23 longer each way so the openings have walls), z −0.58…0.08
    const PITS = [-1.05, 1.55], PH = 0.24;                                         // the openings: x −1.05 and 1.55 each ± 0.24, z −0.25 ± 0.24
    face.box(3.18, 0.03, 0.58, 0.008, CX, 0.015, CZ);                              // plinth, set back; its top is the shafts' floor, 0.5 under the belt
    shell.box(BX1 - BX0, 0.46, 0.03, 0.015, CX, 0.26, Z1 - 0.015);                  // the walls: the body is hollow
    shell.box(BX1 - BX0, 0.46, 0.03, 0.015, CX, 0.26, Z0 + 0.015);
    shell.box(0.03, 0.46, Z1 - Z0, 0.015, BX0 + 0.015, 0.26, CZ);
    shell.box(0.03, 0.46, Z1 - Z0, 0.015, BX1 - 0.015, 0.26, CZ);
    const deck = (x0, x1, z0, z1) => face.box(x1 - x0, 0.04, z1 - z0, 0.008, (x0 + x1) / 2, 0.51, (z0 + z1) / 2);   // the belt deck, top at 0.53, in overlapping pieces
    deck(-0.81, 1.31, Z0, Z1);
    deck(BX0, PITS[0] - PH, Z0, Z1); deck(BX0, -0.75, Z0, CZ - PH); deck(BX0, -0.75, CZ + PH, Z1);
    deck(PITS[1] + PH, BX1, Z0, Z1); deck(1.25, BX1, Z0, CZ - PH); deck(1.25, BX1, CZ + PH, Z1);
    const wl = (x0, x1, z0, z1) => face.box(x1 - x0, 0.46, z1 - z0, 0.002, (x0 + x1) / 2, 0.26, (z0 + z1) / 2);   // dark lining on the walls the shafts show
    wl(BX0 + 0.03, BX1 - 0.03, Z0 + 0.03, Z0 + 0.034);
    wl(BX0 + 0.03, BX0 + 0.034, Z0 + 0.03, Z1 - 0.03);
    wl(BX1 - 0.034, BX1 - 0.03, Z0 + 0.03, Z1 - 0.03);
    face.box(0.8, 0.075, 0.01, 0.012, CX, 0.26, Z1 + 0.002);                       // strip glass
    // the pallet: x 1.475…2.425, z 0.12…0.825 (trimmed at the back to clear the longer conveyor), top at 0.12, three bearers under a deck
    const PX = 1.95, PZ = 0.4725;
    face.box(0.95, 0.025, 0.705, 0.008, PX, 0.1075, PZ);
    for (const dx of [-0.415, 0, 0.415]) face.box(0.12, 0.095, 0.705, 0.008, PX + dx, 0.0475, PZ);
    // the parts feeder: x −1.98…−1.62, z 0.57…0.93, hollow; its top at exactly 0.5 with a round opening
    const FX = -1.8, FZ = 0.75;
    face.box(0.3, 0.05, 0.3, 0.01, FX, 0.025, FZ);
    face.plate(0.36, 0.36, 0.46, 0.5, 0.1, 32, FX, FZ);
    face.rev([[0.1, 0.46], [0.1, 0.28], [0, 0.28]], 32, FX, 0, FZ);                 // a dark shaft 0.22 down
    shell.box(0.03, 0.41, 0.36, 0.01, FX - 0.165, 0.255, FZ);
    shell.box(0.03, 0.41, 0.36, 0.01, FX + 0.165, 0.255, FZ);
    shell.box(0.36, 0.41, 0.03, 0.01, FX, 0.255, FZ - 0.165);
    shell.box(0.36, 0.41, 0.03, 0.01, FX, 0.255, FZ + 0.165);
    solid(shell.geometry(), mats.shell, root);
    solid(face.geometry(), mats.face, root);

    const NB = 12, NR = 10, NP = 8, R0 = NB, P0 = NB + NR, GLOW = P0 + NP, GLOW2 = GLOW + 1, SEG0 = -0.81, SEGL = 2.12, PITCH = SEGL / NR;
    const mk = marks(GLOW2 + 1, 0.2, 0.4, 0.2, 3.6);
    root.add(mk.mesh);
    for (let i = 0; i < NB; i++) mk.front(i, CX + (i - (NB - 1) / 2) * 0.0625, 0.26, Z1 + 0.008, 0.044, 0.04);
    for (let j = 0; j < NR; j++) mk.up(R0 + j, 0, 0.5315, CZ, 0.022, 0.46);
    PITS.forEach((px, k) => {                                                      // a light line round each opening, on the belt
      mk.up(P0 + k * 4, px, 0.5315, CZ - 0.26, 0.52, 0.012); mk.up(P0 + k * 4 + 1, px, 0.5315, CZ + 0.26, 0.52, 0.012);
      mk.up(P0 + k * 4 + 2, px - 0.26, 0.5315, CZ, 0.012, 0.52); mk.up(P0 + k * 4 + 3, px + 0.26, 0.5315, CZ, 0.012, 0.52);
    });
    mk.front(GLOW, CX, 0.015, CZ + 0.29 + 0.001, 2.4, mobile ? 0.02 : 0.012);
    mk.front(GLOW2, FX, 0.025, FZ + 0.15 + 0.001, 0.22, mobile ? 0.026 : 0.014);
    const M = mk.M, T = mk.T;

    const sp = springs(NB), row = cells(mk, sp, 0, NB);
    const LV = new Float64Array(2);                                                  // [0] belt travel last frame · [1] how busy the line is
    let synced = false;

    g.add(root);
    return {
      update(t, dt, work) {
        FR[0] = Math.min(dt || 0.016, 0.05);
        const show = begin(work, false);
        mk.mesh.visible = show;
        if (!show) { synced = false; return; }
        const det = FR[1], dk = FR[3];
        const lit = (work.packed | 0) % (NB + 1);
        for (let i = 0; i < NB; i++) sp.t[i] = i < lit ? 1 : 0;
        sp.run(); row();
        // the belt moves only while the line indexes: the ribs follow its travel, the openings glow while it moves
        const belt = work.belt || 0;
        if (!synced) { LV[0] = belt; LV[1] = 0; synced = true; }
        const v = (belt - LV[0]) / FR[0];
        LV[0] = belt;
        LV[1] += ((v > 0.05 ? 1 : 0) - LV[1]) * (1 - Math.exp(-FR[0] * 8));
        const tone = (0.12 + 0.3 * dk) * det;
        for (let j = 0; j < NR; j++) {
          let x = (j * PITCH + belt) % SEGL; if (x < 0) x += SEGL;
          let e = x / 0.15, e2 = (SEGL - x) / 0.15; e = e < e2 ? e : e2; e = e > 1 ? 1 : e;
          M[(R0 + j) * 16 + 12] = SEG0 + x;
          T[R0 + j] = tone * e * e * (3 - 2 * e);
        }
        const po = (0.1 + 0.5 * dk + 0.45 * LV[1]) * det;
        for (let j = 0; j < NP; j++) T[P0 + j] = po;
        T[GLOW] = (0.1 + 0.5 * dk) * det;
        T[GLOW2] = (0.1 + 0.5 * dk) * det;
        mk.flush();
      },
    };
  }

  const builders = { '01': stand01, '02': stand02, '03': stand03, '04': stand04, '05': stand05, '06': stand06, '08': stand08, '09': stand09 };
  return { build(id, g) { const f = builders[id]; return f ? f(g) : null; } };
}
