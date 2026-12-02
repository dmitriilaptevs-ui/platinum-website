// Platinum — the agents' model.
// An egg-shaped body, an ellipsoid head floating above it, a recessed black-glass visor with two glowing eyes, and two
// shell panels hinged near their top edge. All the agents in the hall are drawn from the same few instanced meshes
// (six draws for all of them, one more for the pools of light under them once the hall goes dark), filled once per
// frame from frame() and trimmed to the camera in the scene's onBeforeRender hook.
//
// contract (see actors.js): createAgents(THREE, kit) → { agent(parent, x, z, ry), tick(a, t, dt, look, scan, raise), finTip(a, g, out), frame() }
// The station group passed to agent() must already be in the scene: the pool is added to parent.parent.
// Steady state allocates nothing per frame.

export function createAgents(THREE, kit) {
  const { envMats, GLANCE, rnd, clamp, glow } = kit;
  const mobile = !!kit.mobile;
  const PI = Math.PI, TAU = PI * 2;
  const CAP = 12;                                              // most agents the pool can hold

  /* ───────────────────────── dimensions: metres, agent space (origin on the floor under the agent, +z forward) ───────────────────────── */
  const EGG = { R: 0.2745, L: 0.385, yc: 0.715, e: 0.05, p: 2.25 };   // body: width 0.55, y 0.33…1.10, widest a little above the middle; p > 2 makes the ends fuller than an ellipse's
  const SEAMS = [{ y: 0.995, w: 0.0036, d: 0.0017, tint: 0.8 }, { y: 0.5, w: 0.0036, d: 0.0017, tint: 0.8 }];   // slim grooves above and below the side panels
  const HY = 1.29;                                              // the head floats here, 2.5 cm above the body, and turns about its own centre
  const HA = 0.215, HB = 0.165, HC = 0.192;                     // head ellipsoid: 0.43 wide, 0.33 tall, 0.384 deep (the CSS face is 1.3 : 1)
  const HQ = 0.035;                                             // its equator sits this fraction of the height below the centre: a fuller dome, a flatter chin, as on the CSS face
  const HT = 2 * HB * (0.5 + HQ), HU = 2 * HB * (0.5 - HQ), YQ = -2 * HB * HQ;   // vertical semi-axes above / below the equator, and the equator's height
  const VX = 0.82 * HA, VY = 0.3 * 2 * HB, VO = -0.002;        // visor: 82 % of the head's width, 60 % of its height, as on the Платина face
  const DV = 0.0018, SL = 0.0055;                               // the glass sits this far below the shell; the shell's edge rolls over it in this width
  const FIN = { yc: 0.75, H: 0.175, W: 0.092, n: 3, g: 0.003, te: 0.002, tc: 0.0075, bt: 0.8 };   // panel: centre height, half length, half width, outline exponent, gap, edge and centre thickness, hinge position
  const LEAN_Y = 0.33;                                          // the body leans about its lowest point

  /* ───────────────────────── small maths ───────────────────────── */
  const eggU = (u) => { const s = 1 - Math.abs(u) ** EGG.p; return s > 0 ? EGG.R * s ** (1 / EGG.p) * (1 + EGG.e * u) : 0; };   // radius at u = -1 (bottom) … 1 (top)
  const eggR = (y) => eggU((y - EGG.yc) / EGG.L);
  const bump = (x) => Math.abs(x) < 1 ? 0.5 * (1 + Math.cos(PI * x)) : 0;
  const nrm3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

  // geometry accumulator; each triangle is wound to agree with its vertex normals, degenerate ones (pole rows) are dropped
  function builder() {
    const P = [], N = [], C = [], U = [], I = [];
    let nv = 0;
    const b = {
      v(x, y, z, nx, ny, nz, c = 1, u = 0, w = 0) { P.push(x, y, z); N.push(nx, ny, nz); C.push(c, c, c); U.push(u, w); return nv++; },
      tri(a, p, q) {
        const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
        const ux = P[p * 3] - ax, uy = P[p * 3 + 1] - ay, uz = P[p * 3 + 2] - az, vx = P[q * 3] - ax, vy = P[q * 3 + 1] - ay, vz = P[q * 3 + 2] - az;
        const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
        if (gx * gx + gy * gy + gz * gz < 1e-14) return;
        const sx = N[a * 3] + N[p * 3] + N[q * 3], sy = N[a * 3 + 1] + N[p * 3 + 1] + N[q * 3 + 1], sz = N[a * 3 + 2] + N[p * 3 + 2] + N[q * 3 + 2];
        if (gx * sx + gy * sy + gz * sz < 0) I.push(a, q, p); else I.push(a, p, q);
      },
      // rows × cols vertices from i0, row-major; wrap joins the last column to the first
      grid(i0, rows, cols, wrap) {
        const at = (r, c) => i0 + r * cols + (wrap ? c % cols : c), nc = wrap ? cols : cols - 1;
        for (let r = 0; r < rows - 1; r++) for (let c = 0; c < nc; c++) {
          const A = at(r, c), B = at(r, c + 1), Cc = at(r + 1, c), D = at(r + 1, c + 1);
          b.tri(A, Cc, B); b.tri(B, Cc, D);
        }
      },
      get nv() { return nv; },
      get ni() { return I.length; },
      mirrorX() { for (let i = 0; i < P.length; i += 3) { P[i] = -P[i]; N[i] = -N[i]; } for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } return b; },
      build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
        g.setIndex(I);
        return g;
      },
      // append another builder's geometry (indices re-based); used to put the head's two surfaces in one buffer
      append(o) { const off = nv, d = o.dump(); for (let i = 0; i < d.P.length / 3; i++) b.v(d.P[i * 3], d.P[i * 3 + 1], d.P[i * 3 + 2], d.N[i * 3], d.N[i * 3 + 1], d.N[i * 3 + 2], d.C[i * 3], d.U[i * 2], d.U[i * 2 + 1]); for (const k of d.I) I.push(k + off); },
      dump() { return { P, N, C, U, I }; },
    };
    return b;
  }

  /* ───────────────────────── the body: an egg with two slim seams ───────────────────────── */
  function bodyProfile(psi) {                                  // psi 0 (top) … π (bottom)
    const y = EGG.yc + EGG.L * Math.cos(psi);
    let r = eggU(Math.cos(psi)), tint = 1;
    for (const s of SEAMS) { const k = bump((y - s.y) / s.w); r -= s.d * k; tint -= (1 - s.tint) * k; }
    const ao = Math.min(1, Math.max(0, (y - 1.01) / 0.09));          // the head above shades the top cap a little
    tint -= 0.2 * ao * ao;
    return [r, y, tint];
  }
  function bodyGeometry() {
    const g = builder(), M = mobile ? 32 : 44, N0 = mobile ? 20 : 28;
    const psi = [];
    for (let i = 0; i <= N0; i++) psi.push(PI * i / N0);
    const extra = [];
    for (const s of SEAMS) {                                   // dense rows across each groove
      const ps = Math.acos(clamp((s.y - EGG.yc) / EGG.L, -1, 1)), hp = s.w / (EGG.L * Math.sin(ps));
      for (let k = psi.length - 1; k >= 0; k--) if (psi[k] > 0 && psi[k] < PI && Math.abs(psi[k] - ps) < hp * 1.2) psi.splice(k, 1);
      for (const x of [-1, -0.5, 0, 0.5, 1]) extra.push(ps + hp * x);
    }
    const rows = psi.concat(extra).sort((a, b) => a - b);
    const h = 1e-4;
    for (const ps of rows) {
      const [r, y, tint] = bodyProfile(ps), [r1, y1] = bodyProfile(ps + h), [r0, y0] = bodyProfile(ps - h);
      const dr = (r1 - r0) / (2 * h), dy = (y1 - y0) / (2 * h);
      const l = Math.hypot(dy, dr), nr = l > 1e-9 ? -dy / l : 0, ny = l > 1e-9 ? dr / l : (ps < 1 ? 1 : -1);   // the pole rows have no slope to read: straight up or down
      for (let j = 0; j < M; j++) {
        const ph = TAU * j / M, sp = Math.sin(ph), cp = Math.cos(ph);
        g.v(r * sp, y, r * cp, nr * sp, ny, nr * cp, tint, j / M, ps / PI);
      }
    }
    g.grid(0, rows.length, M, true);
    return g.build();
  }

  /* ───────────────────────── the head: white shell and black glass, one buffer, two material groups ───────────────────────── */
  const hb = (yy) => yy >= 0 ? HT : HU;                           // vertical semi-axis at a height above the equator
  const unitY = (y) => (y - YQ) / hb(y - YQ);
  const surfZ = (x, y) => HC * Math.sqrt(Math.max(0, 1 - (x / HA) ** 2 - unitY(y) ** 2));
  const bump01 = (x) => x < 1 ? 0.5 * (1 + Math.cos(PI * Math.max(0, x))) : 0;
  // a point on the ellipsoid by unit direction d, pulled in along the surface normal by `dep`
  function ellP(dx, dy, dz, dep) {
    const h = hb(dy), nx = dx / HA, ny = dy / h, nz = dz / HC, l = Math.hypot(nx, ny, nz);
    return [HA * dx - nx / l * dep, YQ + h * dy - ny / l * dep, HC * dz - nz / l * dep, nx / l, ny / l, nz / l];
  }
  // the shell outside the visor: meridians run from the visor's outline to the back pole along great circles
  function shellP(w, beta) {
    const xe = VX * Math.cos(beta), ye = VO + VY * Math.sin(beta), ze = surfZ(xe, ye);
    const ex = xe / HA, ey = unitY(ye), ez = ze / HC;
    const om = Math.acos(clamp(-ez, -1, 1)), so = Math.sin(om);
    const a = Math.sin((1 - w) * om) / so, b = Math.sin(w * om) / so;
    const dx = a * ex, dy = a * ey, dz = a * ez - b;
    const arc = w * om * 0.19, dep = DV * bump01(arc / SL);
    return ellP(dx, dy, dz, dep);
  }
  const EYE = { cx: 0.128 * 2 * HA, cy: VO + 0.004, w: 0.17 * 2 * HA, h: 0.13 * 2 * HB, rot: 10 * PI / 180 };   // the eyes' size, spacing and tilt as on the CSS face
  const EYEV = (EYE.cy - (VO - VY)) / (2 * VY);                   // the eye line in the visor's texture
  function headGeometry() {
    const M = mobile ? 40 : 56, shell = builder(), visor = builder();
    // — shell rows: arc distances from the outline for the rolled edge, then equal steps to the back pole
    const lip = [0, 0.0009, 0.002, 0.0033, 0.0048, SL], N2 = mobile ? 10 : 14;
    const rowsN = lip.length + N2;
    for (let k = 0; k < rowsN; k++) for (let j = 0; j < M; j++) {
      const beta = TAU * j / M, om = Math.acos(clamp(-surfZ(VX * Math.cos(beta), VO + VY * Math.sin(beta)) / HC, -1, 1));
      let w;
      if (k < lip.length) w = lip[k] / (om * 0.19);
      else { const wl = SL / (om * 0.19); w = wl + (1 - wl) * ((k - lip.length + 1) / N2); }
      w = Math.min(1, w);
      const p = shellP(w, beta);
      let n;
      if (w >= 0.9999) n = [0, 0, -1];
      else {
        const e = 0.0015, pa = shellP(Math.min(1, w + e), beta), pb = shellP(Math.max(0, w - e), beta), pc = shellP(w, beta + e), pd = shellP(w, beta - e);
        const tx = pa[0] - pb[0], ty = pa[1] - pb[1], tz = pa[2] - pb[2], sx = pc[0] - pd[0], sy = pc[1] - pd[1], sz = pc[2] - pd[2];
        n = nrm3(ty * sz - tz * sy, tz * sx - tx * sz, tx * sy - ty * sx);
        if (n[0] * p[3] + n[1] * p[4] + n[2] * p[5] < 0) n = [-n[0], -n[1], -n[2]];
      }
      shell.v(p[0], p[1], p[2], n[0], n[1], n[2], 1, j / M, k / rowsN);
    }
    shell.grid(0, rowsN, M, true);
    // — the visor: a patch over the face, recessed, with a faint sheen toward the upper left; its uv maps the eye texture
    const rings = [0, 0.2, 0.4, 0.58, 0.72, 0.83, 0.92, 1];
    const cxs = -0.1 * 2 * VX, cys = VO + 0.25 * 2 * VY, rx = 0.8485 * 2 * VX, ry = 1.06 * 2 * VY;
    for (const v of rings) for (let j = 0; j < M; j++) {
      const beta = TAU * j / M, x = v * VX * Math.cos(beta), y = VO + v * VY * Math.sin(beta), z = surfZ(x, y);
      const p = ellP(x / HA, unitY(y), z / HC, DV);
      const t = Math.hypot((x - cxs) / rx, (y - cys) / ry), sheen = 0.07 + 0.93 * (1 - clamp(t / 0.66)) ** 1.5;
      visor.v(p[0], p[1], p[2], p[3], p[4], p[5], sheen, (x + VX) / (2 * VX), (y - (VO - VY)) / (2 * VY));
    }
    visor.grid(0, rings.length, M, true);
    const n0 = shell.ni;
    shell.append(visor);
    const geo = shell.build();
    geo.addGroup(0, n0, 0);
    geo.addGroup(n0, shell.ni - n0, 1);
    return geo;
  }
  // The eyes are painted into the visor's emissive map: flat glowing ovals with a brighter centre and a soft halo, sized as the CSS
  // face's (box-shadow 0 0 14px 3px and 0 0 46px 10px at 270 px per 0.43 m). No overlay, so nothing can fight the glass.
  function eyeTexture() {
    const W = 1024, H = 576, kx = W / (2 * VX), ky = H / (2 * VY);   // texels per metre
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const rx = EYE.w / 2 * kx, ry = EYE.h / 2 * ky, ey = H / 2 - (EYE.cy - VO) * ky, far = 6000, css = kx / 628;   // texels per CSS px of the 270 px face
    for (const s of [-1, 1]) {
      const ex = W / 2 + s * EYE.cx * kx, rot = -s * EYE.rot;
      g.globalCompositeOperation = 'lighter';
      for (const [spread, blur, col] of [[12 * css, 50 * css, 'rgba(120,180,255,.36)'], [3 * css, 14 * css, 'rgba(150,200,255,.8)']]) {
        g.save(); g.shadowColor = col; g.shadowBlur = blur; g.shadowOffsetX = -far; g.fillStyle = '#000';
        g.translate(ex + far, ey); g.rotate(rot); g.beginPath(); g.ellipse(0, 0, rx + spread, ry + spread, 0, 0, TAU); g.fill(); g.restore();
      }
      g.globalCompositeOperation = 'source-over';
      g.save(); g.translate(ex, ey); g.rotate(rot); g.scale(1, ry / rx);
      const gr = g.createRadialGradient(-rx * 0.1, -rx * 0.12, 0, 0, 0, rx);
      gr.addColorStop(0, '#f6fbff'); gr.addColorStop(0.5, '#e8f4ff'); gr.addColorStop(0.92, '#d8ebff'); gr.addColorStop(1, '#d0e6ff');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill();
      g.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  /* ───────────────────────── the side panels: curved plates on the body's own surface, hinged near the top edge ───────────────────────── */
  const profN = (Y) => { const h = 1e-4, dr = (eggR(Y + h) - eggR(Y - h)) / (2 * h), l = Math.hypot(1, dr); return [1 / l, -dr / l]; };
  const rho2 = (xi, eta) => Math.min(1, (Math.abs(xi / FIN.W) ** FIN.n + Math.abs(eta / FIN.H) ** FIN.n) ** (2 / FIN.n));
  const offOut = (xi, eta) => FIN.g + FIN.te + (FIN.tc - FIN.te) * (1 - rho2(xi, eta));
  // (xi across, + front; eta along, + up; off from the body) → position and the base normal
  function finP(xi, eta, off) {
    const Y = FIN.yc + eta, r = eggR(Y), [nr, ny] = profN(Y), phi = PI / 2 - xi / r, sp = Math.sin(phi), cp = Math.cos(phi);
    return [(r + nr * off) * sp, Y + ny * off, (r + nr * off) * cp, nr * sp, ny, nr * cp];
  }
  const sgn = (x) => x < 0 ? -1 : 1;
  const finHinge = new THREE.Vector3(), finTipRest = new THREE.Vector3();
  function finGeometry(mirror) {
    const g = builder(), NT = mobile ? 24 : 32, NR = 5, ex = 2 / FIN.n;
    const xy = (t, th) => [t * FIN.W * sgn(Math.cos(th)) * Math.abs(Math.cos(th)) ** ex, t * FIN.H * sgn(Math.sin(th)) * Math.abs(Math.sin(th)) ** ex];
    // outer face (a shallow lens: thin at the edge)
    const o0 = g.nv;
    for (let k = 0; k <= NR; k++) for (let j = 0; j < NT; j++) {
      const [xi, eta] = xy(Math.sin(k / NR * PI / 2) , TAU * j / NT);
      const p = finP(xi, eta, offOut(xi, eta));
      const e = 0.0012, a = finP(xi + e, eta, offOut(xi + e, eta)), b = finP(xi - e, eta, offOut(xi - e, eta)), c = finP(xi, eta + e, offOut(xi, eta + e)), d = finP(xi, eta - e, offOut(xi, eta - e));
      const tx = a[0] - b[0], ty = a[1] - b[1], tz = a[2] - b[2], sx = c[0] - d[0], sy = c[1] - d[1], sz = c[2] - d[2];
      let n = nrm3(ty * sz - tz * sy, tz * sx - tx * sz, tx * sy - ty * sx);
      if (n[0] * p[3] + n[1] * p[4] + n[2] * p[5] < 0) n = [-n[0], -n[1], -n[2]];
      g.v(p[0], p[1], p[2], n[0], n[1], n[2], 1);
    }
    g.grid(o0, NR + 1, NT, true);
    // the edge: a short wall down to the body, its normal pointing out across the surface
    const w0 = g.nv;
    for (const off of [FIN.g + FIN.te, FIN.g]) for (let j = 0; j < NT; j++) {
      const [xi, eta] = xy(1, TAU * j / NT), [xj, ej] = xy(1.02, TAU * j / NT);
      const p = finP(xi, eta, off), q = finP(xj, ej, off);
      const n = nrm3(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      g.v(p[0], p[1], p[2], n[0], n[1], n[2], 0.62);
    }
    g.grid(w0, 2, NT, true);
    // the underside: graphite, facing the body
    const i0 = g.nv, NRi = 2;
    for (let k = 0; k <= NRi; k++) for (let j = 0; j < NT; j++) {
      const [xi, eta] = xy(k / NRi, TAU * j / NT), p = finP(xi, eta, FIN.g);
      g.v(p[0], p[1], p[2], -p[3], -p[4], -p[5], 0.3);
    }
    g.grid(i0, NRi + 1, NT, true);
    // the hinge pin: a short graphite boss on the outer face, near the top edge
    const eb = FIN.bt * FIN.H, ob = offOut(0, eb), pb = finP(0, eb, ob), nb = [pb[3], pb[4], pb[5]];
    const ta = nrm3(0, 1, 0), t1 = nrm3(nb[1] * ta[2] - nb[2] * ta[1], nb[2] * ta[0] - nb[0] * ta[2], nb[0] * ta[1] - nb[1] * ta[0]);   // across
    const t2 = [nb[1] * t1[2] - nb[2] * t1[1], nb[2] * t1[0] - nb[0] * t1[2], nb[0] * t1[1] - nb[1] * t1[0]];                        // along
    const MB = 14, rb = [0.0175, 0.0165], hb = [-0.0015, 0.0013], b0 = g.nv;
    for (let k = 0; k < 2; k++) for (let j = 0; j < MB; j++) {
      const ph = TAU * j / MB, c = Math.cos(ph), s = Math.sin(ph);
      const dx = c * t1[0] + s * t2[0], dy = c * t1[1] + s * t2[1], dz = c * t1[2] + s * t2[2];
      g.v(pb[0] + dx * rb[k] + nb[0] * hb[k], pb[1] + dy * rb[k] + nb[1] * hb[k], pb[2] + dz * rb[k] + nb[2] * hb[k], dx * 0.9 + nb[0] * 0.3, dy * 0.9 + nb[1] * 0.3, dz * 0.9 + nb[2] * 0.3, 0.26);
    }
    g.grid(b0, 2, MB, true);
    const bc = g.v(pb[0] + nb[0] * hb[1], pb[1] + nb[1] * hb[1], pb[2] + nb[2] * hb[1], nb[0], nb[1], nb[2], 0.26);
    for (let j = 0; j < MB; j++) g.tri(bc, b0 + MB + j, b0 + MB + (j + 1) % MB);
    if (!mirror) {
      finHinge.set(pb[0], pb[1], pb[2]);
      const tp = finP(0, -FIN.H, FIN.g + FIN.te); finTipRest.set(tp[0], tp[1], tp[2]);
    }
    if (mirror) g.mirrorX();
    return g.build();
  }

  /* ───────────────────────── materials and the shared pool ───────────────────────── */
  const shellMat = new THREE.MeshStandardMaterial({ color: 0xe1e4e8, roughness: 0.22, metalness: 0, vertexColors: true });
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x0a0d11, roughness: 0.18, metalness: 0.7, vertexColors: true, emissive: 0xffffff, emissiveMap: eyeTexture() });
  // blink and squint: each agent squashes the eye texture about the eye line (a per-instance factor), so the eyes stay glued to the glass
  visorMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBlink;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_EMISSIVEMAP\n vEmissiveMapUv.y = (vEmissiveMapUv.y - ${EYEV.toFixed(4)}) / max(aBlink, 0.02) + ${EYEV.toFixed(4)};\n#endif`);
  };
  const glowMat = new THREE.MeshBasicMaterial({ map: kit.glowTex, color: 0x9cc8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, opacity: 0 });
  const shadowMat = kit.mats.blob.clone();                       // private copy: one material shared with plain meshes would re-select its program at each switch
  envMats.push(shellMat, visorMat);

  const geo = { body: bodyGeometry(), head: headGeometry(), finR: finGeometry(false), finL: finGeometry(true) };
  const blinkAttr = new THREE.InstancedBufferAttribute(new Float32Array(CAP).fill(1), 1);
  blinkAttr.setUsage(THREE.DynamicDrawUsage);
  geo.head.setAttribute('aBlink', blinkAttr);
  const pool = new THREE.Group();
  const mk = (g, m) => { const o = new THREE.InstancedMesh(g, m, CAP); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; o.matrixAutoUpdate = false; o.count = 0; pool.add(o); return o; };
  const M = {
    shadow: mk(new THREE.PlaneGeometry(1, 1), shadowMat), glow: mk(new THREE.PlaneGeometry(1, 1), glowMat),
    body: mk(geo.body, shellMat), head: mk(geo.head, [shellMat, visorMat]),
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
      ball.center.set(wc[o], wc[o + 1] + 0.9, wc[o + 2]); ball.radius = 0.62;
      let seen = frus.intersectsSphere(ball);
      if (!seen) { ball.center.set(wc[o], wc[o + 1] + 0.02, wc[o + 2]); ball.radius = 0.62; seen = frus.intersectsSphere(ball); }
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

  function compose(a, slot) {
    const s = a.s;
    bodyPose(s, mT); mH.multiplyMatrices(mA, mT);
    put(K_BODY, slot, mH);
    // head: its geometry is centred on itself, so it turns about its own centre
    eul.set(s[PITCH], s[YAW] - s[BYAW], 0, 'YXZ');
    mT.makeRotationFromEuler(eul);
    const q = mT.elements;
    q[12] = 0; q[13] = HY; q[14] = 0;
    mHead.multiplyMatrices(mH, mT);
    put(K_HEAD, slot, mHead);
    stgB[slot] = s[EYES];
    // panels
    finPose(s, mT, 1); mOut.multiplyMatrices(mH, mT); put(K_FIN_R, slot, mOut);
    finPose(s, mT, -1); mOut.multiplyMatrices(mH, mT); put(K_FIN_L, slot, mOut);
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
    s[HOVER] = Math.sin(t * 1.1 + s[PHASE]) * 0.01;
    // where to look: the work, and now and then the visitor
    let T = look;
    s[GLANCE_T] -= dt;
    if (s[GLANCE_T] < 0) { if (s[GLANCE_T] < -1.2) s[GLANCE_T] = 6 + Math.random() * 5; else T = GLANCE; }
    if (window.__drGlance) T = GLANCE;
    const dx = T.x - a.x, dz = T.z - a.z, dy = T.y - (HY + s[HOVER]);
    let yaw = Math.atan2(dx, dz) - a.ry;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    let pitch = -Math.atan2(dy, Math.sqrt(dx * dx + dz * dz));
    yaw = yaw < -1 ? -1 : yaw > 1 ? 1 : yaw;
    pitch = pitch < -0.45 ? -0.45 : pitch > 0.4 ? 0.4 : pitch;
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
    bodyPose(s, mT); mH.copy(mT);
    finPose(s, mT, 1); mOut.multiplyMatrices(mH, mT);
    out.copy(finTipRest).applyMatrix4(mOut).applyMatrix4(a.local);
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
