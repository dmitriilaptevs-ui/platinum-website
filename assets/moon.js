/* The Moon — a raw-WebGL1 globe for the last item of the outlook timeline.
 *
 *   import { mountMoon } from './moon.js';
 *   const moon = mountMoon(el, { speed: 1 });      // → { canvas, destroy() } or null
 *
 * Almost real: the near-side maria, Tycho / Copernicus / Kepler / Aristarchus with their
 * rays, crater fields at several scales, Lommel–Seeliger reflectance (no plastic-ball limb
 * darkening), a crisp terminator with cast shadows, faint earthshine on the night side.
 * It turns once in 100 s and the sun drifts so 55 … 80 % of the disc is lit (24 s period),
 * always from the right. No libraries, no network, no texture files.
 *
 * How: the surface is generated ONCE on the GPU into a small cube map (RGBA8: object-space
 * slope vector in RGB, albedo in A) — maria and named craters from a table of real
 * selenographic positions, plus procedural craters and roughness for everything else. The cube
 * map is rendered in thin slices over a few frames (no long GPU stall), and only once the
 * element is near the viewport. A frame is then 1 cube lookup for the surface, plus 10 for a
 * short shadow march towards the sun on the part of the disc near the terminator (a branch;
 * on drivers that flatten it, all 11 reads run on every pixel). Estimates, not GPU
 * measurements: ≈ 100–400 flops per pixel per frame against ≈ 6000 per texel for the generator,
 * which a procedural-only shader would pay on every frame. Built on a CPU 2D canvas instead,
 * the same map would cost a few hundred ms of main thread.
 *
 * Without WebGL (or highp floats, or a renderable cube map) it returns null and the container
 * is left untouched. While the map bakes (a fraction of a second; only once the element is within 700 px
 * of the viewport) the canvas is transparent and the CSS fallback shows. With the first drawn
 * frame the class `has-moon` goes onto the container and the canvas fades in over 1.6 s; if you
 * hide the fallback on `.has-moon`, give that a 1.6 s transition. The class is removed again
 * if the context is lost. The disc fills the container (diameter = its shorter side), the
 * canvas is absolutely positioned and never changes the container's size.
 *
 * Options: speed (time scale, 0 = frozen), t0 (start time, s), still (force the single
 * still frame), mapSize (cube face size, 256 | 512; default by size on screen).
 * prefers-reduced-motion: reduce → one still frame at 2/3 lit, then nothing moves.
 */

const MQ_STILL = '(prefers-reduced-motion: reduce)';
const MAX_DPR = 2;
const MAX_PIXELS = 3.2e6;
const FRAME_GAP = 30;                 // ms; rAF stamps at 60 Hz come every 16.7 → 30 fps
const SPIN_S = 100;                   // one revolution
const PHASE_S = 24;                   // one phase cycle
const WRAP_S = 600;                   // lcm of both: time wraps without a jump
const LIT_MEAN = 0.675, LIT_AMP = 0.125;      // lit fraction 0.55 … 0.80
const LIT_STILL = 2 / 3;
const SPIN0 = 0.52;                   // rad: which side faces us at t = 0
const TILT = 7 * Math.PI / 180;       // north pole leans towards us (libration in latitude)
const ROLL = -7 * Math.PI / 180;      // …and a little to the right
const SUN_ROLL = -9 * Math.PI / 180;  // sun a touch below the horizontal: tilted terminator
const BAKE_TEXELS = 70000;            // texels per bake slice
const GMAX = 0.8;                     // slope range stored in the cube map

/* ───────────────────────── the table of the real Moon ───────────────────────── */

// Maria as soft ellipses: lat°, lon° (east +), semi-axes a (E–W) b (N–S) in degrees, tilt°, darkness.
// (Not all are maria: the last is the South Pole–Aitken basin, merely darker.)
const MARIA = [
  //  lat    lon    a     b   tilt dark  soft
  [ 33.0, -17.0, 17.0, 14.5,   0, 0.95, 0.09],   // Imbrium
  [ 28.0,  18.0, 11.5, 11.0,   0, 1.00, 0.04],   // Serenitatis
  [  8.0,  30.0, 13.5,  9.0,  20, 1.05, 0.07],   // Tranquillitatis
  [  3.0,  21.0,  6.5,  5.5,   0, 1.00, 0.07],   //   its western lobe
  [ 17.0,  59.0,  8.0,  6.5,   0, 1.15, 0.03],   // Crisium
  [ -7.0,  51.0,  7.0, 11.0,   8, 0.90, 0.07],   // Fecunditatis
  [-16.0,  52.0,  5.0,  5.0,   0, 0.90, 0.07],
  [-15.0,  35.0,  5.0,  5.0,   0, 0.90, 0.05],   // Nectaris
  [-21.0, -16.5, 11.0,  8.0,   0, 0.78, 0.10],   // Nubium
  [-10.0, -23.0,  6.0,  5.0,   0, 0.90, 0.08],   // Cognitum
  [-24.0, -39.0,  6.5,  6.0,   0, 1.05, 0.04],   // Humorum
  [  7.5, -31.0,  9.0,  7.0,   0, 0.85, 0.10],   // Insularum
  [ 10.0, -50.0, 14.0, 16.0,   0, 1.00, 0.16],   // Oceanus Procellarum
  [ 30.0, -55.0, 11.0, 12.0,   0, 1.00, 0.16],
  [ -3.0, -58.0,  9.0,  8.0,   0, 1.00, 0.14],
  [ 51.0, -42.0, 10.0,  6.0,   0, 0.95, 0.12],   // Sinus Roris
  [ 57.0,  -3.0, 25.0,  4.0,   0, 0.70, 0.10],   // Frigoris
  [ 13.0,   3.0,  4.0,  4.0,   0, 0.90, 0.06],   // Vaporum
  [  0.5,   1.5,  4.0,  3.0,   0, 0.90, 0.06],   // Sinus Medii
  [ 12.0,  -9.0,  4.5,  4.0,   0, 0.95, 0.08],   // Sinus Aestuum
  [ 38.0,  29.0,  8.0,  4.0,  20, 0.95, 0.08],   // Somniorum
  [ 57.0,  82.0,  4.0,  3.0,   0, 1.00, 0.05],   // Humboldtianum
  [ 13.0,  86.0,  4.0,  3.0,   0, 1.05, 0.05],   // Marginis
  [  1.5,  87.0,  3.0,  4.0,   0, 1.10, 0.05],   // Smythii
  [-38.0,  93.0,  8.0,  5.0,   0, 0.80, 0.12],   // Australe
  [-19.4, -92.8,  3.5,  3.5,   0, 1.00, 0.04],   // Orientale
  [ 27.0, 148.0,  5.5,  5.0,   0, 1.10, 0.04],   // Moscoviense   (far side, a little generous)
  [-34.0, 163.0,  5.0,  4.0,   0, 1.10, 0.05],   // Ingenii
  [-36.0,-152.0,  4.5,  4.5,   0, 1.00, 0.05],   // Apollo
  [-45.0, 176.0,  3.5,  3.5,   0, 1.05, 0.05],   // Von Kármán floor
  [-53.0, 191.0, 32.0, 22.0,   0, 1.80, 0.25],   // South Pole–Aitken (darker, not a mare)
];

// Named craters and basins: lat°, lon°, diameter km, age (0 fresh … 1 worn), bright ejecta,
// ray reach (× 12 radii), dark floor (>0) or −1 = basin ring only.
const CRATERS = [
  [-43.3,  -11.4,  85, 0.05, 1.00, 2.4, 0.0],   // Tycho
  [  9.7,  -20.1,  93, 0.10, 0.80, 1.3, 0.0],   // Copernicus
  [  8.1,  -38.0,  32, 0.08, 0.90, 1.2, 0.0],   // Kepler
  [ 23.7,  -47.4,  40, 0.05, 1.20, 0.8, 0.0],   // Aristarchus
  [ 16.1,   46.9,  28, 0.10, 0.90, 1.6, 0.0],   // Proclus
  [ 35.9,  102.8,  22, 0.05, 1.00, 1.6, 0.0],   // Giordano Bruno
  [  5.0,  120.5,  76, 0.15, 0.60, 0.9, 0.0],   // King
  [ 14.5,  -11.3,  58, 0.20, 0.45, 0.3, 0.0],   // Eratosthenes
  [ 20.5,  -20.6,  20, 0.15, 0.55, 0.0, 0.0],   // Pytheas
  [ 26.7,  -13.1,  34, 0.20, 0.45, 0.0, 0.0],   // Timocharis
  [ 33.9,    1.2,  55, 0.20, 0.50, 0.4, 0.0],   // Aristillus
  [ 14.5,    9.1,  39, 0.15, 0.70, 0.3, 0.0],   // Manilius
  [ 16.3,   16.0,  27, 0.15, 0.60, 0.0, 0.0],   // Menelaus
  [ 21.8,   17.9,  16, 0.10, 0.70, 0.3, 0.0],   // Bessel
  [ -1.9,   47.6,  14, 0.20, 0.50, 0.0, 0.0],   // Messier
  [-20.7,  -22.2,  61, 0.25, 0.40, 0.4, 0.0],   // Bullialdus
  [ -8.9,   61.1, 132, 0.35, 0.35, 0.5, 0.0],   // Langrenus
  [ 51.6,   -9.3, 101, 0.50, 0.00, 0.0, 0.85],  // Plato
  [ -5.5,  -68.3, 172, 0.60, 0.00, 0.0, 0.80],  // Grimaldi
  [ -3.3,  -74.3, 146, 0.60, 0.00, 0.0, 0.50],  // Riccioli
  [ 29.7,   -3.9,  83, 0.50, 0.00, 0.0, 0.80],  // Archimedes
  [ -9.3,   -1.9, 153, 0.70, 0.00, 0.0, 0.30],  // Ptolemaeus
  [-13.4,   -3.2, 119, 0.50, 0.00, 0.0, 0.35],  // Alphonsus
  [-18.2,   -1.9,  97, 0.40, 0.10, 0.0, 0.00],  // Arzachel
  [ -5.1,    5.2, 150, 0.80, 0.00, 0.0, 0.20],  // Hipparchus
  [-11.2,    4.1, 136, 0.60, 0.00, 0.0, 0.00],  // Albategnius
  [-11.4,   26.4, 100, 0.25, 0.20, 0.0, 0.00],  // Theophilus
  [-13.2,   24.0,  98, 0.50, 0.00, 0.0, 0.00],  // Cyrillus
  [-18.1,   23.4, 100, 0.60, 0.00, 0.0, 0.00],  // Catharina
  [ 31.8,   29.9,  95, 0.50, 0.00, 0.0, 0.40],  // Posidonius
  [ 50.2,   17.3,  87, 0.35, 0.10, 0.0, 0.00],  // Aristoteles
  [ 46.7,   44.4,  87, 0.50, 0.00, 0.0, 0.30],  // Atlas
  [ 53.6,   56.4, 123, 0.60, 0.00, 0.0, 0.90],  // Endymion
  [ 27.7,   55.5, 126, 0.50, 0.00, 0.0, 0.50],  // Cleomedes
  [-58.8,  -14.0, 225, 0.60, 0.00, 0.0, 0.00],  // Clavius
  [-50.5,   -6.3, 194, 0.80, 0.00, 0.0, 0.00],  // Maginus
  [-44.3,  -54.6, 227, 0.70, 0.00, 0.0, 0.30],  // Schickard
  [-25.1,   60.4, 177, 0.50, 0.15, 0.0, 0.20],  // Petavius
  [-27.0,   81.5, 207, 0.60, 0.00, 0.0, 0.50],  // Humboldt
  [-20.4,  129.1, 180, 0.30, 0.20, 0.0, 1.00],  // Tsiolkovskiy
  [  5.7,  141.1, 313, 0.50, 0.00, 0.0, 0.60],  // Mendeleev
  [ 22.4, -163.1,  71, 0.10, 0.90, 1.2, 0.0],   // Jackson
  [ -5.3,  123.2,  30, 0.08, 0.80, 1.0, 0.0],   // Necho
  [ 20.6,  117.8,  80, 0.20, 0.60, 0.8, 0.0],   // Olcott
  [-75.0,  132.4, 312, 0.60, 0.00, 0.0, 0.40],  // Schrödinger
  [-19.5,  122.6, 183, 0.50, 0.00, 0.0, 0.45],  // Fermi
  [-57.3, -163.6, 319, 0.60, 0.00, 0.0, 0.35],  // Poincaré
  [ 58.7, -146.1, 345, 0.60, 0.00, 0.0, 0.35],  // Birkhoff
  [-57.4,  136.8, 314, 0.60, 0.00, 0.0, 0.45],  // Planck
  [-41.6, -119.0, 214, 0.55, 0.00, 0.0, 0.40],  // Landau
  [ 18.5,  149.3, 180, 0.50, 0.00, 0.0, 0.40],  // Mach
  [ 13.4, -158.4, 470, 0.60, 0.00, 0.0, 0.45],  // Dirichlet–Jackson
  [ -4.4, -157.4, 437, 0.70, 0.00, 0.0, 0.00],  // Korolev
  [-36.1, -151.8, 538, 0.60, 0.00, 0.0, 0.70],  // Apollo
  [  2.6, -128.7, 536, 0.60, 0.00, 0.0, 0.55],  // Hertzsprung
  // basin rims (rings only)
  [ 35.0,  -16.0, 1160, 0.40, 0.00, 0.0, -1.0], // Imbrium
  [ 28.0,   19.0,  700, 0.50, 0.00, 0.0, -1.0], // Serenitatis
  [ 17.0,   59.0,  520, 0.50, 0.00, 0.0, -1.0], // Crisium
  [-15.5,   34.5,  690, 0.60, 0.00, 0.0, -1.0], // Nectaris
  [-24.0,  -39.0,  400, 0.60, 0.00, 0.0, -1.0], // Humorum
  [-19.4,  -92.8,  480, 0.20, 0.00, 0.0, -1.0], // Orientale: three rings
  [-19.4,  -92.8,  620, 0.20, 0.00, 0.0, -1.0],
  [-19.4,  -92.8,  930, 0.30, 0.00, 0.0, -1.0],
  [ 27.0,  148.0,  420, 0.40, 0.00, 0.0, -1.0], // Moscoviense
];

const MOON_KM = 1737.4;
const rad = (d) => d * Math.PI / 180;
const unit = (lat, lon) => [Math.cos(rad(lat)) * Math.sin(rad(lon)), Math.sin(rad(lat)), Math.cos(rad(lat)) * Math.cos(rad(lon))];

function tables() {
  const mr = new Float32Array(MARIA.length * 8);
  MARIA.forEach(([lat, lon, a, b, rot, dk, soft], i) => {
    mr.set([...unit(lat, lon), rad(a), rad(b), rad(rot), dk, soft], i * 8);
  });
  // Craters: one vec4 each (centre, radius; the radius is negative when there are rays) and the
  // four shape parameters packed as 4 × 5 bits into one float: 16 vec4 hold all 64.
  const q5 = (v, max) => Math.max(0, Math.min(31, Math.round(v / max * 31)));
  const cr = new Float32Array(CRATERS.length * 4);
  const cp = new Float32Array(Math.ceil(CRATERS.length / 4) * 4);
  CRATERS.forEach(([lat, lon, d, age, bright, rays, dark], i) => {
    const R = d / 2 / MOON_KM;
    cr.set([...unit(lat, lon), rays > 0 ? -R : R], i * 4);
    const dq = dark < 0 ? 0 : 1 + Math.max(0, Math.min(30, Math.round(dark * 30)));     // 0 = basin ring only
    cp[i] = q5(age, 1) + 32 * q5(bright, 1.25) + 1024 * q5(rays, 3) + 32768 * dq;
  });
  return { mr, cr, cp };
}

/* ───────────────────────── GLSL ───────────────────────── */

const VS = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// The generator. One fragment = one texel of one cube face; writes (slope vector, albedo).
const bakeFS = (NM, NC) => `
precision highp float;
uniform float uFace;
uniform float uN;
uniform vec4 uMr[${2 * NM}];
uniform vec4 uCr[${NC}];
uniform vec4 uCp[${Math.ceil(NC / 4)}];
const float PI = 3.14159265359;
const float GMAX = ${GMAX.toFixed(2)};

float h13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 h33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float vn(vec3 x) {                                   // value noise, 0…1
  vec3 i = floor(x), f = fract(x);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1.0, 0.0, 0.0)), u.x),
                 mix(h13(i + vec3(0.0, 1.0, 0.0)), h13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
             mix(mix(h13(i + vec3(0.0, 0.0, 1.0)), h13(i + vec3(1.0, 0.0, 1.0)), u.x),
                 mix(h13(i + vec3(0.0, 1.0, 1.0)), h13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
vec4 vnd(vec3 x) {                                   // value noise + its gradient (iq)
  vec3 i = floor(x), w = fract(x);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  float a = h13(i), b = h13(i + vec3(1.0, 0.0, 0.0)), c = h13(i + vec3(0.0, 1.0, 0.0)), d = h13(i + vec3(1.0, 1.0, 0.0));
  float e = h13(i + vec3(0.0, 0.0, 1.0)), f = h13(i + vec3(1.0, 0.0, 1.0)), g = h13(i + vec3(0.0, 1.0, 1.0)), h = h13(i + vec3(1.0, 1.0, 1.0));
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + g, k6 = a - b - e + f, k7 = -a + b + c - d + e - f - g + h;
  return vec4(a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z,
              du * vec3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
                        k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
                        k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y));
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; }
  return s * 1.0667;
}

vec3 faceDir(vec2 st) {                              // the GL cube-map convention
  if (uFace < 0.5) return vec3(1.0, -st.y, -st.x);
  if (uFace < 1.5) return vec3(-1.0, -st.y, st.x);
  if (uFace < 2.5) return vec3(st.x, 1.0, st.y);
  if (uFace < 3.5) return vec3(st.x, -1.0, -st.y);
  if (uFace < 4.5) return vec3(st.x, -st.y, 1.0);
  return vec3(-st.x, -st.y, -1.0);
}

// How far inside the nearest mare p lies (1 at the heart, 0 at the nominal coast, <0 outside),
// with a ragged, warped coast; dk = the darkness of that mare.
float mareField(vec3 p, out float dk, out float sf) {
  vec3 wv = vec3(vn(p * 6.0 + 1.1), vn(p * 6.0 + 7.3), vn(p * 6.0 + 13.7)) - 0.5;
  float pert = (fbm(p * 4.0 + 3.7) - 0.5) * 0.50 + (vn(p * 13.0 + 1.9) - 0.5) * 0.22 + (vn(p * 31.0 + 5.1) - 0.5) * 0.12 + (vn(p * 67.0 + 9.7) - 0.5) * 0.09;
  float best = -1.0;
  dk = 1.0; sf = 0.1;
  for (int i = 0; i < ${NM}; i++) {
    vec4 A = uMr[2 * i], B = uMr[2 * i + 1];
    if (dot(p, A.xyz) < 0.2) continue;
    vec3 pw = normalize(p + wv * (0.30 * A.w));                // bays and capes, in proportion to the mare
    vec3 e1 = normalize(vec3(A.z, 0.0, -A.x));
    vec3 e2 = cross(A.xyz, e1);
    float cr = cos(B.y), sr = sin(B.y);
    float x = dot(pw, e1), y = dot(pw, e2);
    float u = (x * cr + y * sr) / A.w, v = (y * cr - x * sr) / B.x;
    float t = 1.0 - sqrt(u * u + v * v) + pert;
    if (t > best) { best = t; dk = B.z; sf = B.w; }
  }
  return best;
}

// One crater: adds its slope to g (the gradient of the height field, tangent, dimensionless)
// and its albedo effects. R in radians of the globe; x = distance / R.
void crater(vec3 p, vec3 c, float R, float age, float bright, float rays, float dark,
            inout vec3 g, inout float aMul, inout float aAdd) {
  vec3 dv = p - c;
  float d2 = dot(dv, dv);
  float xmax = 1.55 + 12.0 * rays;
  if (d2 > R * R * xmax * xmax) return;
  float x = sqrt(d2) / R;
  bool basin = dark < -0.5;
  float big = smoothstep(0.012, 0.045, R);                 // complex craters: flat floor, central peak
  float D  = basin ? 0.0 : mix(0.26, 0.04, age) * (1.0 - 0.7 * big);
  float fl = basin ? 0.0 : 0.6 * big;
  float Hr = basin ? 0.010 : mix(0.06, 0.012, age) * (1.0 - 0.4 * big);
  float w  = basin ? 0.05 : mix(0.10, 0.20, age);
  float Hp = basin ? 0.0 : big * (1.0 - 0.6 * age) * 0.08;
  float fw = max(1.0 - fl, 0.05);
  float u = clamp((x - fl) / fw, 0.0, 1.0);
  float S = u * u * (3.0 - 2.0 * u);
  float dS = 6.0 * u * (1.0 - u) / fw;
  float dx = x - 1.0;
  float wr = dx < 0.0 ? w : 2.4 * w;
  float q = dx / wr;
  float Q = exp(-q * q);
  float dQ = -2.0 * q * Q / wr;
  float pk = exp(-x * x / 0.0256);
  float dPk = -2.0 * x / 0.0256 * pk;
  float dH = D * dS + Hr * dQ + Hp * dPk;
  vec3 rv = dv - p * dot(dv, p);
  g += dH * rv / max(length(rv), 1e-6);

  if (!basin) aMul *= 1.0 - (0.05 + 0.55 * max(dark, 0.0)) * (1.0 - S);     // darker floor
  float hw = 1.0 - smoothstep(xmax - 0.6, xmax, x);
  aAdd += 0.55 * bright * exp(-max(x - 0.8, 0.0) / (0.45 + 0.8 * rays)) * hw; // bright ejecta
  if (rays > 0.01 && x > 0.8) {                                                // and the rays
    vec3 e1 = normalize(vec3(c.z + 1e-4, 0.0, -c.x));
    vec3 e2 = cross(c, e1);
    float ph = atan(dot(dv, e2), dot(dv, e1));
    vec3 qv = vec3(cos(ph), sin(ph), c.x * 9.1 + c.y * 5.3);
    float nr = 0.62 * vn(qv * 2.2) + 0.38 * vn(qv * 5.3 + 7.0);
    float lobe = smoothstep(0.50, 0.82, nr) * (0.55 + 0.45 * vn(vec3(qv.xy * 3.1, x * 0.4)));
    float fade = exp(-(x - 1.0) / (2.0 + 3.5 * rays)) * (1.0 - smoothstep(xmax - 4.0, xmax, x));
    aAdd += 0.27 * bright * lobe * fade * smoothstep(0.8, 1.8, x);
  }
}

void main() {
  vec2 st = gl_FragCoord.xy / uN * 2.0 - 1.0;
  vec3 p = normalize(faceDir(st));
  vec3 g = vec3(0.0);
  float aMul = 1.0, aAdd = 0.0;

  float dk, sf;
  float field = mareField(p, dk, sf);
  float M = smoothstep(-sf, sf, field - (dk < 0.72 ? 0.30 * vn(p * 11.0 + 41.0) : 0.0));   // 1 on a mare, 0 on the highlands
  float Mc = M * (dk > 1.5 ? 0.2 : 1.0);                    // (the Aitken basin is old: craters stay)

  // named craters and basins (centre + radius; shape parameters unpacked from one float)
  for (int i = 0; i < ${NC}; i++) {
    vec4 A = uCr[i];
    float R = abs(A.w);
    float xm = A.w < 0.0 ? 37.55 : 1.55;                       // negative radius: has rays, reaches far
    vec3 dv = p - A.xyz;
    if (dot(dv, dv) > R * R * xm * xm) continue;
    float pk = uCp[i / 4][i - 4 * (i / 4)];
    float qa = mod(pk, 32.0); pk = (pk - qa) / 32.0;
    float qb = mod(pk, 32.0); pk = (pk - qb) / 32.0;
    float qr = mod(pk, 32.0);
    float qd = (pk - qr) / 32.0;
    crater(p, A.xyz, R, qa / 31.0, qb / 31.0 * 1.25, qr / 31.0 * 3.0, qd < 0.5 ? -1.0 : (qd - 1.0) / 30.0, g, aMul, aAdd);
  }

  // the rest: five layers of craters on a latitude/longitude grid, one candidate per cell
  float lat = asin(clamp(p.y, -1.0, 1.0)), lon = atan(p.x, p.z);
  for (int L = 0; L < 5; L++) {
    float Lf = float(L);
    float Nr = L == 4 ? 100.0 : 8.0 * exp2(Lf);
    float dens = L == 0 ? 0.55 : L == 1 ? 0.75 : L == 2 ? 0.88 : 0.92;
    float supp = L == 0 ? 0.95 : L == 1 ? 0.88 : L == 2 ? 0.75 : L == 3 ? 0.50 : 0.30;
    float cellH = PI / Nr;
    float rowf = (lat + 0.5 * PI) / cellH;
    float row0 = floor(rowf);
    float dr = rowf - row0 >= 0.5 ? 1.0 : -1.0;
    for (int ir = 0; ir < 2; ir++) {
      float row = row0 + (ir == 0 ? 0.0 : dr);
      if (row < 0.0 || row >= Nr) continue;
      float latc = (row + 0.5) * cellH - 0.5 * PI;
      float ncol = max(3.0, floor(2.0 * PI * cos(latc) / cellH + 0.5));
      float colf = (lon + PI) / (2.0 * PI) * ncol;
      float col0 = floor(colf);
      float dc = colf - col0 >= 0.5 ? 1.0 : -1.0;
      for (int ic = 0; ic < 2; ic++) {
        float col = mod(col0 + (ic == 0 ? 0.0 : dc) + ncol, ncol);
        vec3 h = h33(vec3(col, row, Lf * 7.0 + 1.0));
        vec3 h2 = h33(vec3(row + 11.3, col + 5.7, Lf * 13.0 + 2.0));
        if (h2.z > dens * (1.0 - supp * Mc)) continue;
        float latk = (row + 0.12 + 0.76 * h.y) * cellH - 0.5 * PI;
        float lonk = (col + 0.12 + 0.76 * h.x) / ncol * 2.0 * PI - PI;
        vec3 c = vec3(cos(latk) * sin(lonk), sin(latk), cos(latk) * cos(lonk));
        float age = pow(h2.x, 0.55);
        float fresh = 1.0 - age;
        crater(p, c, cellH * (0.13 + 0.19 * h.z * h.z), age, (L < 2 ? 0.4 : 0.7) * fresh * fresh * fresh * (1.0 - 0.6 * Mc), 0.0, 0.0, g, aMul, aAdd);
      }
    }
  }

  // regolith roughness: finer in the highlands, almost none on the maria
  vec4 n1 = vnd(p * 34.0), n2 = vnd(p * 70.0 + 3.3);
  g += (n1.yzw * (34.0 * 0.00050) + n2.yzw * (70.0 * 0.00018)) * (1.0 - 0.75 * M);

  // wrinkle ridges on the maria: ridged noise, a sharp crest every ~7°
  vec4 rn = vnd(p * 8.0 + 21.0);
  g += (-2.0 * sign(2.0 * rn.x - 1.0) * 8.0 * 0.0022) * rn.yzw * M;

  g -= p * dot(g, p);                                       // keep it tangent

  // albedo
  float terra = 0.58 + 0.34 * (fbm(p * 2.2 + 1.3) - 0.5) + 0.22 * (fbm(p * 7.0 + 5.7) - 0.5)
              + 0.14 * (vn(p * 19.0 + 2.0) - 0.5) + 0.05 * smoothstep(0.1, -0.7, p.z);
  float mott = 0.5 * fbm(p * 5.0 + 9.1) + 0.3 * fbm(p * 14.0 + 2.2) + 0.2 * smoothstep(0.35, 0.65, fbm(p * 3.0 + 31.0));
  float mareA = 0.185 * dk * (0.50 + 1.10 * mott) * (0.82 + 0.26 * smoothstep(0.05, 0.8, field));
  float A = clamp(mix(terra, mareA, M) * aMul + aAdd, 0.04, 1.0);
  gl_FragColor = vec4(g * (0.5 / GMAX) + 0.5, A);
}
`;

// Per frame: one lookup for the surface, a short shadow march towards the sun, photometry.
function renderFS() {
  // sample distances along the great circle towards the sun (rad): dense near the point,
  // reaching 0.08 rad (16 px on a 400 px disc). Trapezoid rule on the stored slopes.
  const S = [0.003, 0.0065, 0.0105, 0.015, 0.020, 0.027, 0.036, 0.048, 0.062, 0.080];
  const f6 = (x) => x.toFixed(6);
  let march = '';
  for (let i = 0; i < S.length; i++) {
    const s0 = i ? S[i - 1] : 0, s1 = S[i];
    march += `
  d1 = dot(dec(textureCube(uMap, p * ${f6(Math.cos(s1))} + tt * ${f6(Math.sin(s1))}).rgb), tt * ${f6(Math.cos(s1))} - p * ${f6(Math.sin(s1))});
  dh += 0.5 * (d0 + d1) * ${f6(s1 - s0)};  d0 = d1;
  hmax = max(hmax, (1.0 + dh) * (${f6(Math.cos(s1))} * ce - ${f6(Math.sin(s1))} * se) - ce);`;
  }
  return `
precision highp float;
uniform samplerCube uMap;
uniform vec2 uRes;
uniform float uR;
uniform vec3 uSun;
uniform vec3 uSunO;
uniform mat3 uMv;
uniform mat3 uMo;
uniform vec4 uK;        // x relief, y exposure, z earthshine, w shadow softness
const float GMAX = ${GMAX.toFixed(2)};
vec3 dec(vec3 c) { return (c * 2.0 - 1.0) * GMAX; }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 q = (fc - 0.5 * uRes) / uR;
  float r = length(q);
  float cover = clamp((1.0 - r) * uR + 0.5, 0.0, 1.0);        // anti-aliased disc edge
  vec2 qq = q * min(1.0, 0.9992 / max(r, 1e-4));
  vec3 n = vec3(qq, sqrt(max(1.0 - dot(qq, qq), 0.0)));       // sphere normal, view space
  vec3 p = uMo * n;                                           // same point in the globe's frame
  vec4 s = textureCube(uMap, p);
  float A = s.a;
  vec3 nb = normalize(n - uK.x * (uMv * dec(s.rgb)));         // normal with relief

  // cast shadows: walk towards the sun over the relief, comparing with the sun's ray
  float se = dot(uSunO, p);                                   // sin of the sun's elevation here
  vec3 tt = uSunO - p * se;
  float ce = max(length(tt), 1e-3);
  tt /= ce;
  float d0 = dot(dec(s.rgb), tt), d1, dh = 0.0, hmax = -1.0;
  if (se < 0.55 && se > -0.45) {                              // only near the terminator can relief shade the ground
    ${march}
  }
  float sh = 1.0 - smoothstep(-0.3 * uK.w, uK.w, hmax);

  // Lommel–Seeliger with a little Lambert (the real surface is in between): no limb darkening
  float mu0 = max(dot(nb, uSun), 0.0);
  float mu = max(n.z, 0.05);
  float phi = mix(2.0 * mu0 / (mu0 + mu), mu0, 0.28) * sh * smoothstep(-0.52, -0.40, se);   // (no lit slopes deep in the night)
  vec3 tint = mix(vec3(0.97, 0.975, 1.0), vec3(1.02, 0.985, 0.93), smoothstep(0.20, 0.62, A));
  vec3 lin = tint * A * uK.y * phi + vec3(0.58, 0.72, 1.0) * A * uK.z * max(nb.z, 0.0);   // + earthshine

  lin = 1.0 - exp(-lin * 1.15);                               // soft shoulder: highlights roll off, never clip flat
  vec3 col = pow(lin, vec3(1.0 / 2.2));
  col += (hash12(fc) - 0.5) / 255.0;                          // static dither: no banding in the dark
  col = clamp(col, 0.0, 1.0);
  gl_FragColor = vec4(col * cover, cover);                    // premultiplied
}
`;
}

/* ───────────────────────── GL helpers ───────────────────────── */

function getGL(canvas) {
  const attrs = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
    preserveDrawingBuffer: false, powerPreference: 'low-power' };
  try { return canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs); } catch { return null; }
}

function dropContext(gl) {
  try { gl && gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already gone */ }
}

function shader(gl, type, src) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
  if (!gl.isContextLost()) console.warn('[moon] shader:', gl.getShaderInfoLog(s));
  gl.deleteShader(s);
  return null;
}

function program(gl, fsSrc, names) {
  const vs = shader(gl, gl.VERTEX_SHADER, VS), fs = vs && shader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) { if (vs) gl.deleteShader(vs); return null; }
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('[moon] link:', gl.getProgramInfoLog(p));
    gl.deleteProgram(p);
    return null;
  }
  const u = {};
  for (const n of names) u[n] = gl.getUniformLocation(p, n);
  return { p, u };
}

// Everything the context owns. Built at mount and again after a context restore.
function build(gl) {
  const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  if (!hp || hp.precision <= 0) return null;                       // the generator needs highp
  const NM = MARIA.length, NC = CRATERS.length;
  if ((gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) || 0) < 2 * NM + NC + Math.ceil(NC / 4) + 32) return null;
  const bake = program(gl, bakeFS(NM, NC), ['uFace', 'uN', 'uMr', 'uCr', 'uCp']);
  const draw = bake && program(gl, renderFS(), ['uMap', 'uRes', 'uR', 'uSun', 'uSunO', 'uMv', 'uMo', 'uK']);
  if (!draw) { if (bake) gl.deleteProgram(bake.p); return null; }
  const tri = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tri);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, map);
  for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, 4, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, map, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const res = { bake, draw, tri, map, fb, size: 4, maxCube: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE) || 512, ...tables() };
  if (!complete) { free(gl, res); return null; }
  gl.enableVertexAttribArray(0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  return res;
}

function free(gl, res) {
  if (!res || gl.isContextLost()) return;
  for (const x of [res.bake, res.draw]) if (x) gl.deleteProgram(x.p);
  gl.deleteBuffer(res.tri);
  gl.deleteTexture(res.map);
  gl.deleteFramebuffer(res.fb);
}

/* ───────────────────────── pose: rotation and sun ───────────────────────── */

// 3×3 matrices, column-major (what uniformMatrix3fv wants)
const mul3 = (a, b) => {
  const o = new Float32Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  return o;
};
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return Float32Array.of(1, 0, 0, 0, c, s, 0, -s, c); };
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return Float32Array.of(c, 0, -s, 0, 1, 0, s, 0, c); };
const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return Float32Array.of(c, s, 0, -s, c, 0, 0, 0, 1); };
const transpose3 = (m) => Float32Array.of(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]);
const apply3 = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];

// t in seconds. The globe turns about its (tilted) axis and the sun drifts: the lit part is
// LIT_MEAN ± LIT_AMP of the disc, always lit from the right (a touch below).
function pose(t, still) {
  const spin = SPIN0 + 2 * Math.PI * (t / SPIN_S);
  const lit = still ? LIT_STILL : LIT_MEAN + LIT_AMP * Math.sin(2 * Math.PI * (t / PHASE_S));
  const g = Math.acos(Math.max(-1, Math.min(1, 2 * lit - 1)));             // phase angle
  const Mv = mul3(rotZ(ROLL), mul3(rotX(TILT), rotY(spin)));              // globe → view
  const Mo = transpose3(Mv);                                               // view → globe
  const sun = apply3(rotZ(SUN_ROLL), [Math.sin(g), 0, Math.cos(g)]);
  return { Mv, Mo, sun, sunO: apply3(Mo, sun) };
}

/* ───────────────────────── mount ───────────────────────── */

export function mountMoon(container, opts = {}) {
  if (!container || typeof container.appendChild !== 'function') return null;
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || window;

  // 1. everything that can fail happens before the DOM is touched
  let canvas, gl, res;
  try {
    canvas = doc.createElement('canvas');
    gl = getGL(canvas);
    if (!gl) return null;
    res = build(gl);
    if (!res) { dropContext(gl); return null; }
  } catch {
    dropContext(gl);
    return null;
  }

  const rate = Number.isFinite(+opts.speed) ? +opts.speed : 1;
  const mqStill = win.matchMedia(MQ_STILL);
  const listen = (mq, fn, on = true) => {
    if (mq.addEventListener) mq[on ? 'addEventListener' : 'removeEventListener']('change', fn);
    else mq[on ? 'addListener' : 'removeListener'](fn);       // Safari < 14
  };

  // 2. the canvas fills the container and takes no part in its layout
  canvas.className = 'moon-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none;opacity:0';
  let prevPos = null;
  if (win.getComputedStyle(container).position === 'static') { prevPos = container.style.position; container.style.position = 'relative'; }
  container.appendChild(canvas);

  let cssW = 0, cssH = 0, cw = 0, ch = 0, discR = 0, needSize = true, dprSeen = 0;
  let t = (Number(opts.t0) || 0) % WRAP_S;
  let raf = 0, lastDraw = 0;
  let onScreen = false, near = false, lost = false, dead = false;
  let baking = false, ready = false, shown = false, stillDirty = true;
  let step = null;                                            // bake progress { face, row, size, rows }
  let still = !!opts.still || mqStill.matches;

  function measure() {
    const w = container.clientWidth, h = container.clientHeight;
    if (w !== cssW || h !== cssH) { cssW = w; cssH = h; needSize = true; stillDirty = true; }
  }

  function applySize() {
    needSize = false;
    if (!cssW || !cssH) return false;
    dprSeen = win.devicePixelRatio || 1;
    let dpr = Math.min(dprSeen, MAX_DPR);
    if (cssW * cssH * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / (cssW * cssH));
    cw = Math.max(1, Math.round(cssW * dpr));
    ch = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    discR = Math.max(1, 0.5 * Math.min(cw, ch) - 1);
    return true;
  }

  /* ── bake: one slice of the cube map per call ── */
  function startBake() {
    if (baking || ready || lost || dead) return;
    const want = Number(opts.mapSize) || (discR > 0 && discR < 100 ? 256 : 512);
    const size = Math.min(res.maxCube, want);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, res.map);
    for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    res.size = size;
    step = { face: 0, row: 0, size, rows: Math.max(8, Math.round(BAKE_TEXELS / size)) };
    baking = true;
  }

  function bakeSlice() {
    const b = res.bake, s = step;
    gl.bindFramebuffer(gl.FRAMEBUFFER, res.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + s.face, res.map, 0);
    gl.viewport(0, 0, s.size, s.size);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, s.row, s.size, Math.min(s.rows, s.size - s.row));
    gl.useProgram(b.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.tri);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(b.u.uFace, s.face);
    gl.uniform1f(b.u.uN, s.size);
    gl.uniform4fv(b.u.uMr, res.mr);
    gl.uniform4fv(b.u.uCr, res.cr);
    gl.uniform4fv(b.u.uCp, res.cp);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    s.row += s.rows;
    if (s.row >= s.size) { s.row = 0; s.face++; }
    if (s.face >= 6) {                                        // done: mip chain, switch to trilinear
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, res.map);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      baking = false; ready = true; step = null; stillDirty = true;
      gl.deleteProgram(b.p); res.bake = null;                  // the generator is not needed again (until a context restore)
    }
  }

  /* ── one frame ── */
  function render(time, frozen) {
    if (lost || gl.isContextLost() || !ready) return;
    if (needSize || (win.devicePixelRatio || 1) !== dprSeen) { if (!applySize()) return; }
    if (!cw || !ch) return;
    const P = pose(time, frozen);
    const d = res.draw;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(d.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.tri);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, res.map);
    gl.uniform1i(d.u.uMap, 0);
    gl.uniform2f(d.u.uRes, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(d.u.uR, discR);
    gl.uniform3fv(d.u.uSun, P.sun);
    gl.uniform3fv(d.u.uSunO, P.sunO);
    gl.uniformMatrix3fv(d.u.uMv, false, P.Mv);
    gl.uniformMatrix3fv(d.u.uMo, false, P.Mo);
    gl.uniform4f(d.u.uK, 1.0, 1.5, 0.009, 0.0006);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!shown) {
      shown = true;
      container.classList.add('has-moon');
      if (!still) canvas.style.transition = 'opacity 1.6s ease-out';
      canvas.style.opacity = '1';
    }
  }

  function frame(now) {
    raf = win.requestAnimationFrame(frame);
    if (baking) {
      if (needSize) applySize();
      if (lastDraw && now - lastDraw > 45 && step.rows > 16) step.rows >>= 1;   // a slow GPU: thinner slices
      lastDraw = now;
      bakeSlice();
      if (!baking) { lastDraw = 0; update(); }                 // just finished: still frame, or on with the show
      return;
    }
    if (!ready) return;
    if (lastDraw && now - lastDraw < FRAME_GAP) return;       // 30 fps is plenty for a slow globe
    const dt = lastDraw ? Math.min(now - lastDraw, 100) : 0;
    lastDraw = now;
    t = (t + dt * 0.001 * rate) % WRAP_S;
    render(t, false);
  }

  const active = () => !dead && !lost && !doc.hidden;
  function stop() { if (raf) win.cancelAnimationFrame(raf); raf = 0; }
  function update() {
    if (!active()) return stop();
    if (!ready && !baking && near) { if (needSize) applySize(); startBake(); }
    if (baking) { if (!raf) raf = win.requestAnimationFrame(frame); return; }
    if (!ready) return stop();
    if (still) {
      stop();
      if (stillDirty && onScreen && cssW && cssH) { stillDirty = false; render(t, true); }
      return;
    }
    if (!onScreen) return stop();
    if (!raf) { lastDraw = 0; raf = win.requestAnimationFrame(frame); }
  }

  const ioNear = 'IntersectionObserver' in win
    ? new win.IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; update(); }, { rootMargin: '700px 0px' }) : null;
  const ioView = 'IntersectionObserver' in win
    ? new win.IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; update(); }, { rootMargin: '40px' }) : null;
  if (!ioNear) { near = true; onScreen = true; }
  const ro = 'ResizeObserver' in win ? new win.ResizeObserver(() => { measure(); update(); }) : null;
  const onWinResize = () => { measure(); update(); };
  const onVis = () => update();
  const onMotion = () => { still = !!opts.still || mqStill.matches; stillDirty = true; update(); };
  const onLost = (e) => {
    e.preventDefault();                                       // allow a restore
    lost = true; baking = false; ready = false; shown = false; step = null;
    stop();
    container.classList.remove('has-moon');                   // the CSS fallback takes over meanwhile
    canvas.style.transition = 'none';
    canvas.style.opacity = '0';
  };
  const onRestored = () => {
    if (dead) return;
    try {
      res = build(gl);
      if (!res) return;
      lost = false; needSize = true; stillDirty = true;
      update();
    } catch { /* stay on the CSS fallback */ }
  };

  measure();
  ioNear?.observe(container);
  ioView?.observe(container);
  ro?.observe(container);
  win.addEventListener('resize', onWinResize);
  doc.addEventListener('visibilitychange', onVis);
  listen(mqStill, onMotion);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  update();

  return {
    canvas,
    destroy() {
      if (dead) return;
      dead = true;
      stop();
      ioNear?.disconnect();
      ioView?.disconnect();
      ro?.disconnect();
      win.removeEventListener('resize', onWinResize);
      doc.removeEventListener('visibilitychange', onVis);
      listen(mqStill, onMotion, false);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      try { free(gl, res); } catch { /* context may be gone */ }
      dropContext(gl);
      canvas.remove();
      container.classList.remove('has-moon');
      if (prevPos !== null) container.style.position = prevPos;
    },
  };
}
