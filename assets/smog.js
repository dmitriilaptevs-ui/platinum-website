/* Smog over molten metal — a raw-WebGL1 background for the "gate" section.
 *
 *   import { mountSmog } from './smog.js';
 *   const smog = mountSmog(section, { intensity: 1 });   // → { destroy() } or null
 *
 * A red haze glows down from the top centre (the old .gate-lamp radial gradient is
 * the envelope; slow domain-warped smoke modulates it and pools under the top edge),
 * a band of molten metal churns along the bottom edge and lights the smoke above it,
 * and sparks are thrown up from the melt.
 *
 * Frame: (1) smoke + glow → low-res texture (0.5× CSS px, 0.35× on phones),
 *        (2) spark halos into that texture, (3) texture upscaled to the canvas with the
 *        molten band drawn sharp on the way, (4) crisp spark cores on top. Sparks are GL_LINES whose head/tail positions
 *        come from a static per-spark seed and the time uniform: no per-frame uploads.
 * No libraries, no network. Without WebGL it returns null and leaves the DOM alone.
 *
 * Options: intensity (brightness of everything, 1 = as designed), sparks (spark count
 * multiplier, 0 = none), speed (time scale), adaptive (drop resolution on slow GPUs).
 */

const MQ_PHONE = '(max-width: 640px)';
const MQ_STILL = '(prefers-reduced-motion: reduce)';
const T_STILL = 41.3;              // time of the reduced-motion frame
const BURSTS = [[5.3, 0.7], [6.9, 3.1], [8.3, 5.6]];   // [period s, phase s] of the 3 burst groups
const SPARKS_DESK = [98, 14];      // steady sparks, sparks per burst  → 98 + 3·14 = 140
const SPARKS_PHONE = [39, 7];      //                                  → 39 + 3·7  = 60

/* ───────────────────────── GLSL ───────────────────────── */

// Hot spots of the melt: drift slowly; the band glows hotter there and throws sparks from there.
const SHARED = `
vec3 hotX(float t) {
  return vec3(0.20 + 0.06 * sin(0.037 * t + 1.0),
              0.55 + 0.08 * sin(0.029 * t + 4.0),
              0.84 + 0.05 * sin(0.047 * t + 2.0));
}
vec3 hotS(float t) { return 0.55 + 0.45 * sin(vec3(0.13, 0.09, 0.11) * t + vec3(0.0, 2.1, 4.2)); }
float readMask(vec2 p, vec4 r) {
  return (1.0 - smoothstep(r.x - r.z, r.x + r.z, p.x)) * (1.0 - smoothstep(r.y - r.w, r.y + r.w, p.y));
}
`;

const NOISE = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash22(i), hash22(i + vec2(1.0, 0.0)), u.x),
             mix(hash22(i + vec2(0.0, 1.0)), hash22(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);
float fbm5(vec2 p, float t) {            // the smoke: 5 octaves, each drifting its own way
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = ROT * p * 2.03 + vec2(1.7, 9.2) + vec2(0.021, -0.013) * t;
    a *= 0.5;
  }
  return s * 1.032;
}
vec2 fbm2(vec2 p) {                      // the warp field: 3 octaves, two channels
  vec2 s = vec2(0.0); float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise2(p);
    p = ROT * p * 2.03 + vec2(4.3, 2.9);
    a *= 0.5;
  }
  return s * 1.143;
}
float fbm3(vec2 p) {                     // the melt surface: 3 octaves
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = ROT * p * 2.07 + 3.1; a *= 0.5; }
  return s * 1.143;
}
`;

// Shared by the smoke pass (glow, shimmer) and the upscale pass (the melt itself).
const HEAT = `
uniform vec4 uB0;       // bursts: x px, age s, strength, seed
uniform vec4 uB1;
uniform vec4 uB2;
float flash(vec4 b, float x) {
  float dx = (x - b.x) / 60.0;
  return b.z * step(0.0, b.y) * exp(-6.0 * b.y - dx * dx);
}
float heatAt(float x, float W, float t, out float fl) {   // how hot the melt is below column x
  vec3 dx = (vec3(x) - hotX(t) * W) / (0.09 * W + 40.0);
  fl = flash(uB0, x) + flash(uB1, x) + flash(uB2, x);
  return 0.32 + 0.68 * dot(hotS(t), exp(-dx * dx)) + fl;
}
vec2 shimmer(vec2 px, float t) {                          // heat haze: small, quick
  return (vnoise2(vec2(px.x * 0.045, px.y * 0.07 + t * 2.4)) - 0.5) * vec2(7.0, 5.0);
}
`;

const VS_FULL = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FS_SMOKE = `
uniform vec2 uRes;      // render target, px
uniform vec2 uSize;     // container, CSS px
uniform float uTime;
uniform float uV;       // 100vmax in CSS px (the old lamp is sized in vmax)
uniform float uGain;
uniform vec2 uBand;     // melt band height px, glow scale px
uniform float uLift;    // the melt's near edge sits this many px above the bottom
uniform vec4 uRead;     // headline zone: right edge, bottom edge, feather x, feather y (px)

const vec3 RED = vec3(0.902, 0.114, 0.196);     // #e61d32, the lamp
const vec3 EMBER = vec3(0.95, 0.15, 0.07);      // smoke lit by the melt: still a red

float lampCSS(vec2 p, float W, float V) {      // the old .gate-lamp gradient, as alpha
  float r = length((p - vec2(0.5 * W, 0.0)) / vec2(0.40 * V, 0.30 * V));
  return r < 0.55 ? 0.34 - 0.26 * (r / 0.55) : 0.08 * clamp((1.0 - r) / 0.45, 0.0, 1.0);
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 px = vec2(fc.x / uRes.x, 1.0 - fc.y / uRes.y) * uSize;   // CSS px, y down
  float W = uSize.x, H = uSize.y, V = uV, t = uTime;
  float bandH = uBand.x, G = uBand.y;
  float yb = H - uLift - px.y;
  float fl;
  float hot = heatAt(px.x, W, t, fl);

  vec2 sp = px;
  float shz = exp(-max(yb - bandH, 0.0) / (bandH + 24.0));
  if (shz > 0.03) sp += shimmer(px, t) * shz;

  // smoke coordinates: stretched sideways under the top edge (it pools and spreads there),
  // tall and quicker over the melt (fumes rise). Time only shifts them uniformly: no shear.
  float S = 0.36 * V;
  float top = exp(-sp.y / (0.12 * V));
  float Lb = 0.22 * G;
  float low = exp(-max(H - uLift - sp.y, 0.0) / Lb);
  vec2 p = vec2((sp.x - 0.5 * W) / (S * (1.0 + 1.2 * top) * (1.0 - 0.35 * low)),
                (sp.y - 0.65 * Lb * low) / S);
  p += vec2(-0.016, 0.010) * t;
  vec2 q = fbm2(p * 1.2 + vec2(0.0, 0.03 * t));
  float n = fbm5(p * 2.0 + 2.6 * (q - 0.5), t);
  float body = smoothstep(0.36, 0.74, n);
  float wisp = pow(1.0 - abs(2.0 * n - 1.0), 6.0);      // thin filaments along the folds
  float dens = 0.75 * body + 0.35 * wisp;

  // the lamp: the old CSS gradient is the envelope, the smoke modulates it
  float lamp = lampCSS(px, W, V);
  float pool = 1.0 - smoothstep(0.0, 0.15 * V * (0.55 + 0.9 * q.x), px.y);
  float cx = (px.x - 0.5 * W) / (0.45 * V);
  float lit = lamp * (0.55 + 0.85 * dens) * (1.0 + 0.3 * pool) + 0.05 * exp(-cx * cx) * pool * dens;
  lit /= pow(1.0 + pow(lit / 0.45, 4.0), 0.25);          // keep the core near the old peak
  vec3 col = RED * (lit + 0.035 * dens);

  // the melt lights the smoke above it
  float gy = max(yb - bandH, 0.0);
  float g1 = exp(-gy / (0.018 * G + 4.0));
  float g2 = exp(-gy / (0.09 * G));
  float g3 = exp(-gy / (0.30 * G));
  col += EMBER * hot * (g2 * (0.06 + 0.75 * dens) + g3 * 0.10 * dens);
  col += vec3(1.0, 0.33, 0.08) * hot * g1 * 0.28;      // bloom hugging the surface

  col *= uGain;

  // headline zone: soft knee towards ~0.27 red (or the old lamp itself, where that is brighter)
  float cap = max(0.27, 1.35 * 0.902 * lamp);
  float r = max(col.r, 1e-4);
  float rc = r / pow(1.0 + pow(r / cap, 4.0), 0.25);
  col *= mix(1.0, rc / r, readMask(px, uRead));

  col += (hash12(fc + fract(t * 0.618) * 97.0) - 0.5) / 255.0;   // dither before 8-bit
  gl_FragColor = vec4(col, body);                                // alpha: smoke over the melt
}
`;

const FS_COMPOSE = `
uniform sampler2D uTex;
uniform vec2 uRes;      // canvas px
uniform vec2 uSize;
uniform float uTime;
uniform float uV;
uniform float uGain;
uniform vec2 uBand;
uniform float uLift;
uniform float uSeed;
#define RIM_COOL 0.10
#define RIM_DIM 0.85

vec3 melt(float T) {                            // blood red → red → #ff6a1a → yellow-white
  vec3 c = mix(vec3(0.10, 0.0, 0.01), vec3(0.48, 0.02, 0.03), smoothstep(0.00, 0.28, T));
  c = mix(c, vec3(0.90, 0.11, 0.05), smoothstep(0.22, 0.50, T));
  c = mix(c, vec3(1.00, 0.416, 0.102), smoothstep(0.45, 0.72, T));
  c = mix(c, vec3(1.00, 0.78, 0.42), smoothstep(0.70, 0.90, T));
  return mix(c, vec3(1.00, 0.96, 0.86), smoothstep(0.88, 1.00, T));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 s = texture2D(uTex, uv);
  vec3 c = s.rgb;
  vec2 px = vec2(uv.x, 1.0 - uv.y) * uSize;
  float W = uSize.x, H = uSize.y, V = uV, t = uTime, bandH = uBand.x;

  // the molten band, at full resolution (only these few rows pay for it)
  float ys0 = H - uLift - px.y;          // px above the melt's near edge; negative = the floor in front
  if (ys0 < 1.4 * bandH + 6.0) {
    float fl;
    float hot = heatAt(px.x, W, t, fl);
    // the light the melt throws onto the floor at its near edge. The band blends into it over its last few px,
    // and the floor falls off from it: one continuous gradient into black, no line where the band ends
    vec3 floor0 = melt(clamp(0.22 + 0.42 * min(hot, 1.3) - RIM_COOL, 0.0, 1.0)) * RIM_DIM
                + vec3(0.30, 0.045, 0.015) * (0.35 + 0.65 * hot) * 0.4;
    if (ys0 < 0.0) {
      float d = -ys0;
      float near = exp(-d / (0.14 * uLift + 6.0));
      float far = exp(-d / (0.45 * uLift + 1.0));
      vec3 g = (floor0 - vec3(0.30, 0.045, 0.015) * (0.35 + 0.65 * hot) * 0.4) * near
             + vec3(0.30, 0.045, 0.015) * (0.35 + 0.65 * hot) * 0.4 * far;
      c = g * uGain * (1.0 - smoothstep(0.3 * uLift, uLift, d));
    } else {
      vec2 sp = px + shimmer(px, t);
      float ys = H - uLift - sp.y;
      float edge = bandH * (0.85 + 0.30 * vnoise(vec2(px.x / (0.06 * V) - 0.05 * t, 0.11 * t)));
      float cov = 1.0 - smoothstep(edge - 0.8, edge + 0.8, ys);
      if (cov > 0.0) {
        float v = clamp(ys / edge, 0.0, 1.0);
        float z = 1.0 / (1.0 - 0.6 * v);                  // perspective: the far side is squashed
        vec2 lp = vec2((sp.x - 0.5 * W) * z / (0.05 * V), z * 1.1);
        vec2 lw = vnoise2(lp * 0.6 + vec2(0.07, -0.05) * t);
        float l = smoothstep(0.2, 0.8, fbm3(lp + 1.8 * lw + vec2(0.12 * t, 0.0)));
        float rim = smoothstep(0.0, 0.4, v);              // the near rim runs a little cooler
        float T = 0.22 + 0.42 * min(hot, 1.3) + 0.55 * (l - 0.5) + 0.3 * fl + 0.06 * v - RIM_COOL * (1.0 - rim);
        vec3 m = melt(clamp(T, 0.0, 1.0)) * (1.0 - 0.45 * smoothstep(0.45, 0.85, s.a)) * mix(RIM_DIM, 1.0, rim);
        m = mix(floor0, m, smoothstep(0.0, 7.0, ys0));    // the last 7 px melt into the floor's light
        c = mix(c, m * uGain, cov);
      }
    }
  }

  float d = hash12(gl_FragCoord.xy + uSeed) - hash12(gl_FragCoord.xy + uSeed + 41.7);
  c += d / 255.0 * clamp(dot(c, vec3(255.0)), 0.0, 1.0);   // pure black stays pure black
  gl_FragColor = vec4(c, 1.0);
}
`;

const VS_SPARK = `
precision highp float;
attribute vec2 aSpark;   // x: spark index, y: 0 head, 1 tail
uniform vec2 uSize;      // CSS px
uniform float uTime;
uniform vec4 uPhys;      // gravity px/s², drag 1/s, flight scale px, band height px
uniform vec2 uSplit;     // index of the first burst spark, sparks per burst
uniform vec4 uB0;
uniform vec4 uB1;
uniform vec4 uB2;
uniform vec4 uRead;
uniform float uGain;
uniform float uLift;
varying float vU;
varying float vHeat;
varying float vA;
${SHARED}
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

void main() {
  float id = aSpark.x, u = aSpark.y;
  float W = uSize.x, H = uSize.y;
  float g = uPhys.x, k = uPhys.y, S = uPhys.z, bandH = uPhys.w;
  float age, sd, str, x0, spread, high;
  if (id < uSplit.x) {
    // the steady trickle: each spark relaunches every P seconds from a hot spot
    float P = mix(1.3, 3.0, h11(id * 1.37 + 0.11));
    float tt = uTime + h11(id * 3.17 + 5.1) * P;
    float cyc = floor(tt / P);
    age = tt - cyc * P;
    sd = id * 7.31 + mod(cyc, 241.0) * 3.77;
    float ts = uTime - age;
    vec3 hx = hotX(ts), hs = hotS(ts);
    float pick = h11(sd + 0.5);
    float cxp = pick < 0.3 ? hx.x : (pick < 0.65 ? hx.y : hx.z);
    float cst = pick < 0.3 ? hs.x : (pick < 0.65 ? hs.y : hs.z);
    float anywhere = step(0.8, h11(sd + 0.9));
    x0 = mix(cxp + (h11(sd + 1.3) + h11(sd + 1.7) - 1.0) * 0.07, h11(sd + 2.1), anywhere) * W;
    str = step(h11(sd + 2.9), mix(cst, 0.5, anywhere));
    spread = 0.8;
    high = 0.07;
  } else {
    // bursts: a whole group leaves one spot at once
    float grp = floor((id - uSplit.x) / uSplit.y);
    vec4 B = grp < 0.5 ? uB0 : (grp < 1.5 ? uB1 : uB2);
    sd = id * 5.71 + B.w * 17.3;
    age = B.y - 0.06 * h11(sd + 0.3);
    x0 = B.x + (h11(sd + 1.1) - 0.5) * 20.0;
    str = B.z;
    spread = 1.15;
    high = 0.2;
  }
  float f = 0.04 + 0.26 * pow(h11(sd + 3.3), 2.0);           // apex, as a share of the flight scale
  if (h11(sd + 3.9) < high) f = 0.34 + 0.36 * h11(sd + 4.4);  // a few fly high
  float vy = sqrt(2.0 * g * f * S);
  vy *= 1.0 + 0.33 * k * vy / g;                              // drag takes some height back
  vec2 v0 = vec2(vy * tan((h11(sd + 5.1) + h11(sd + 5.7) - 1.0) * spread), -vy);
  float life = vy / g * mix(0.75, 1.9, h11(sd + 6.3));
  float trail = mix(0.05, 0.10, h11(sd + 7.1));               // streak = where the head was
  float vt = g / k;                                           // terminal fall speed

  float a = max(age - u * trail, 0.0);
  float e = (1.0 - exp(-k * a)) / k;
  vec2 pos = vec2(x0 + v0.x * e, H - uLift - 0.8 * bandH + vt * a + (v0.y - vt) * e);

  float live = str * step(0.0, age) * step(age, life);
  float fade = smoothstep(0.0, 0.04, age) * (1.0 - smoothstep(0.5 * life, life, age));
  float falling = step(0.0, vt + (v0.y - vt) * exp(-k * age));
  fade *= mix(1.0, 1.0 - smoothstep(H - uLift - 1.5 * bandH, H - uLift - 0.6 * bandH, pos.y), falling);
  fade *= 0.8 + 0.2 * sin(age * 47.0 + sd);                   // sizzle
  vA = live * fade * uGain * mix(0.7, 1.0, h11(sd + 8.2)) * (1.0 - 0.8 * readMask(pos, uRead));
  vHeat = 1.0 - 0.75 * age / life;
  vU = u;
  gl_Position = live > 0.0 ? vec4(pos.x / W * 2.0 - 1.0, 1.0 - pos.y / H * 2.0, 0.0, 1.0)
                           : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FS_SPARK = `
varying float vU;
varying float vHeat;
varying float vA;
uniform float uGlow;    // 0: crisp core on the canvas, 1: soft halo in the smoke texture
vec3 ramp(float T) {    // deep red → red → orange → yellow → yellow-white
  vec3 c = mix(vec3(0.35, 0.01, 0.0), vec3(0.85, 0.10, 0.03), smoothstep(0.0, 0.3, T));
  c = mix(c, vec3(1.0, 0.42, 0.10), smoothstep(0.25, 0.55, T));
  c = mix(c, vec3(1.0, 0.78, 0.42), smoothstep(0.55, 0.80, T));
  return mix(c, vec3(1.0, 0.97, 0.88), smoothstep(0.80, 1.0, T));
}
void main() {
  float T = clamp(vHeat - 0.55 * vU, 0.0, 1.0);
  vec3 c = ramp(T) * vA * pow(1.0 - vU, 1.5);
  gl_FragColor = vec4(uGlow > 0.5 ? c * vec3(0.8, 0.3, 0.1) : c * 1.35, 1.0);
}
`;

/* ───────────────────────── GL helpers ───────────────────────── */

function getGL(canvas) {
  const attrs = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false };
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
  if (!gl.isContextLost()) console.warn('[smog] shader:', gl.getShaderInfoLog(s));
  gl.deleteShader(s);
  return null;
}

function program(gl, vsSrc, fsSrc, attr, names) {
  const vs = shader(gl, gl.VERTEX_SHADER, vsSrc), fs = vs && shader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) { if (vs) gl.deleteShader(vs); return null; }
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, attr);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('[smog] link:', gl.getProgramInfoLog(p));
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
  const head = `precision ${hp && hp.precision > 0 ? 'highp' : 'mediump'} float;\n`;
  const smoke = program(gl, VS_FULL, head + SHARED + NOISE + HEAT + FS_SMOKE, 'aPos',
    ['uRes', 'uSize', 'uTime', 'uV', 'uGain', 'uBand', 'uLift', 'uRead', 'uB0', 'uB1', 'uB2']);
  const compose = smoke && program(gl, VS_FULL, head + SHARED + NOISE + HEAT + FS_COMPOSE, 'aPos',
    ['uTex', 'uRes', 'uSize', 'uTime', 'uV', 'uGain', 'uBand', 'uLift', 'uSeed', 'uB0', 'uB1', 'uB2']);
  const spark = compose && program(gl, VS_SPARK, 'precision mediump float;\n' + FS_SPARK, 'aSpark',
    ['uSize', 'uTime', 'uPhys', 'uSplit', 'uB0', 'uB1', 'uB2', 'uRead', 'uGain', 'uGlow', 'uLift']);
  if (!spark) {
    for (const x of [smoke, compose]) if (x) gl.deleteProgram(x.p);
    return null;
  }
  const tri = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tri);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const res = { smoke, compose, spark, tri, tex, fb, sparkBuf: gl.createBuffer(), sparkCount: 0, tw: 4, th: 4,
    maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048 };
  if (!complete) { free(gl, res); return null; }
  gl.enableVertexAttribArray(0);
  gl.disable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE);
  return res;
}

function free(gl, res) {
  if (!res || gl.isContextLost()) return;
  for (const x of [res.smoke, res.compose, res.spark]) if (x) gl.deleteProgram(x.p);
  gl.deleteBuffer(res.tri);
  gl.deleteBuffer(res.sparkBuf);
  gl.deleteTexture(res.tex);
  gl.deleteFramebuffer(res.fb);
}

/* ───────────────────────── bursts (CPU side: a few uniforms per frame) ───────────────────────── */

const hotXJS = (k, t) => k === 0 ? 0.20 + 0.06 * Math.sin(0.037 * t + 1.0)
  : k === 1 ? 0.55 + 0.08 * Math.sin(0.029 * t + 4.0) : 0.84 + 0.05 * Math.sin(0.047 * t + 2.0);
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function burst(k, t, W) {
  const [P, ph] = BURSTS[k];
  const tt = t + ph, c = Math.floor(tt / P), age = tt - c * P;
  const r = (j) => hash(k * 31.7 + c * 7.13 + j * 1.91);
  const x = (hotXJS(Math.floor(r(1) * 3), t - age) + (r(2) - 0.5) * 0.12) * W;
  const strength = r(3) < 0.22 ? 0 : 0.65 + 0.35 * r(4);     // some cycles stay quiet
  return [x, age, strength, (c % 61) + k * 0.37];
}

// the reduced-motion frame: two bursts caught mid-flight
const stillBursts = (W) => [[0.66 * W, 0.34, 1, 5], [0.27 * W, 0.6, 0.85, 11], [0, -1, 0, 0]];

/* ───────────────────────── mount ───────────────────────── */

export function mountSmog(container, { intensity = 1, sparks = 1, speed = 1, adaptive = true } = {}) {
  if (!container || typeof container.insertBefore !== 'function') return null;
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

  const gain = Math.max(0, Number(intensity) || 0);
  const sparkMul = Math.max(0, Number.isFinite(+sparks) ? +sparks : 1);
  const rate = Number.isFinite(+speed) ? +speed : 1;
  const mqPhone = win.matchMedia(MQ_PHONE), mqStill = win.matchMedia(MQ_STILL);
  const listen = (mq, fn, on = true) => {
    if (mq.addEventListener) mq[on ? 'addEventListener' : 'removeEventListener']('change', fn);
    else mq[on ? 'addListener' : 'removeListener'](fn);       // Safari < 14
  };

  // 2. the canvas: first child, behind everything in the section
  canvas.className = 'smog';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;width:100%;height:100%;z-index:0;pointer-events:none;display:block;outline-offset:100vmax';
  // (outline-offset is inert without an outline; it lets us read CSS vmax exactly, as the old lamp used it)
  let prevPos = null;
  if (win.getComputedStyle(container).position === 'static') { prevPos = container.style.position; container.style.position = 'relative'; }
  container.insertBefore(canvas, container.firstChild);
  container.classList.add('has-smog');

  let cssW = 0, cssH = 0, vmax = 0, dprSeen = 0, needSize = true;
  let quality = 1, minGap = 10, prevTick = 0, lastDraw = 0, govSum = 0, govN = 0;
  let t = 0, raf = 0, onScreen = true, lost = false, dead = false, stillDirty = true;
  let still = mqStill.matches;
  let nSteady = 0, perBurst = 0;

  const readVmax = () => parseFloat(win.getComputedStyle(canvas).outlineOffset) || Math.max(win.innerWidth, win.innerHeight);

  function measure() {
    const w = container.clientWidth, h = container.clientHeight, v = readVmax();
    if (w !== cssW || h !== cssH || v !== vmax) { cssW = w; cssH = h; vmax = v; needSize = true; stillDirty = true; }
  }

  function setSparks() {
    if (!res) return;
    const [a, b] = mqPhone.matches ? SPARKS_PHONE : SPARKS_DESK;
    nSteady = Math.round(a * sparkMul);
    perBurst = Math.round(b * sparkMul);
    const n = nSteady + 3 * perBurst, data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) data.set([i, 0, i, 1], i * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.sparkBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    res.sparkCount = n;
  }

  function applySize() {
    needSize = false;
    dprSeen = win.devicePixelRatio || 1;
    const W = cssW, H = cssH;
    if (!W || !H) return false;
    let cs = Math.max(0.5, Math.min(dprSeen, 1.5) * quality);       // canvas: crisp spark cores
    if (W * H * cs * cs > 4e6) cs = Math.sqrt(4e6 / (W * H));
    const cw = Math.max(1, Math.round(W * cs)), ch = Math.max(1, Math.round(H * cs));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    let fs = (mqPhone.matches ? 0.35 : 0.5) * quality;              // smoke: soft, so low-res
    if (W * H * fs * fs > 6e5) fs = Math.sqrt(6e5 / (W * H));
    const tw = Math.min(res.maxTex, Math.max(1, Math.round(W * fs))), th = Math.min(res.maxTex, Math.max(1, Math.round(H * fs)));
    if (tw !== res.tw || th !== res.th) {
      gl.bindTexture(gl.TEXTURE_2D, res.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      res.tw = tw; res.th = th;
    }
    return true;
  }

  function drawSparks(B, W, H, V, glow, time) {
    if (!res.sparkCount) return;
    const { p, u } = res.spark;
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.sparkBuf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u.uSize, W, H);
    gl.uniform1f(u.uTime, time);
    const S = Math.min(Math.max(H, 480), 1000) * 0.9;
    gl.uniform4f(u.uPhys, 1.35 * S, 1.1, S, bandHeight(W, H, V));
    gl.uniform1f(u.uLift, liftPx(H));
    gl.uniform2f(u.uSplit, nSteady, Math.max(1, perBurst));
    gl.uniform4fv(u.uB0, B[0]); gl.uniform4fv(u.uB1, B[1]); gl.uniform4fv(u.uB2, B[2]);
    gl.uniform4fv(u.uRead, readZone(W, H));
    gl.uniform1f(u.uGain, gain);
    gl.uniform1f(u.uGlow, glow);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.LINES, 0, res.sparkCount * 2);
    gl.disable(gl.BLEND);
  }

  const bandHeight = (W, H, V) => Math.min(32, Math.max(14, 0.03 * Math.min(H, V)));
  // the melt floats above the bottom edge; below it the lit floor fades to black, so the next section joins seamlessly
  const liftPx = (H) => Math.round(Math.min(170, Math.max(64, 0.15 * H)));
  const readZone = (W, H) => W <= 640 ? [W * 2, 0.40 * H, 1, 0.04 * H] : [0.47 * W, 0.40 * H, 0.03 * W, 0.04 * H];

  function render(time, frozen) {
    if (lost || gl.isContextLost()) return;
    if (needSize || (win.devicePixelRatio || 1) !== dprSeen) { if (!applySize()) return; }
    const W = cssW, H = cssH, V = vmax || Math.max(W, H);
    if (!W || !H) return;
    const B = frozen ? stillBursts(W) : [0, 1, 2].map((k) => burst(k, time, W));

    // 1. smoke + melt → low-res texture
    gl.bindFramebuffer(gl.FRAMEBUFFER, res.fb);
    gl.viewport(0, 0, res.tw, res.th);
    gl.disable(gl.BLEND);
    const s = res.smoke;
    gl.useProgram(s.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.tri);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(s.u.uRes, res.tw, res.th);
    gl.uniform2f(s.u.uSize, W, H);
    gl.uniform1f(s.u.uTime, time);
    gl.uniform1f(s.u.uV, V);
    gl.uniform1f(s.u.uGain, gain);
    gl.uniform2f(s.u.uBand, bandHeight(W, H, V), Math.min(H, V));
    gl.uniform1f(s.u.uLift, liftPx(H));
    gl.uniform4fv(s.u.uRead, readZone(W, H));
    gl.uniform4fv(s.u.uB0, B[0]); gl.uniform4fv(s.u.uB1, B[1]); gl.uniform4fv(s.u.uB2, B[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. spark halos, softened by the upscale (alpha keeps the smoke density for the melt)
    gl.colorMask(true, true, true, false);
    drawSparks(B, W, H, V, 1, time);
    gl.colorMask(true, true, true, true);

    // 3. upscale to the canvas, with the melt drawn sharp
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const dw = gl.drawingBufferWidth, dh = gl.drawingBufferHeight;
    gl.viewport(0, 0, dw, dh);
    const c = res.compose;
    gl.useProgram(c.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.tri);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, res.tex);
    gl.uniform1i(c.u.uTex, 0);
    gl.uniform2f(c.u.uRes, dw, dh);
    gl.uniform2f(c.u.uSize, W, H);
    gl.uniform1f(c.u.uTime, time);
    gl.uniform1f(c.u.uV, V);
    gl.uniform1f(c.u.uGain, gain);
    gl.uniform2f(c.u.uBand, bandHeight(W, H, V), Math.min(H, V));
    gl.uniform1f(c.u.uLift, liftPx(H));
    gl.uniform4fv(c.u.uB0, B[0]); gl.uniform4fv(c.u.uB1, B[1]); gl.uniform4fv(c.u.uB2, B[2]);
    gl.uniform1f(c.u.uSeed, frozen ? 0 : (time * 61.7) % 97);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 4. crisp spark cores
    drawSparks(B, W, H, V, 0, time);
  }

  // adaptive quality: if frames crawl for a few seconds, drop resolution, then frame rate
  function govern(gap) {
    govSum += gap; govN++;
    if (govSum < 2500) return;
    const avg = govSum / govN;
    govSum = 0; govN = 0;
    if (avg <= 42) return;
    if (quality > 0.5) { quality *= 0.7; needSize = true; } else minGap = Math.min(66, minGap * 2);
  }

  function frame(now) {
    raf = win.requestAnimationFrame(frame);
    if (adaptive && prevTick) govern(now - prevTick);
    prevTick = now;
    if (lastDraw && now - lastDraw < minGap) return;        // ~60 fps is plenty for slow smoke
    const dt = lastDraw ? Math.min(now - lastDraw, 100) : 0;
    lastDraw = now;
    t = (t + dt * 0.001 * rate) % 14400;
    render(t, false);
  }

  const running = () => !dead && !lost && onScreen && !doc.hidden;
  function stop() { if (raf) win.cancelAnimationFrame(raf); raf = 0; }
  function update() {
    if (still) {
      stop();
      if (stillDirty && running() && cssW && cssH) { stillDirty = false; render(T_STILL, true); }
      return;
    }
    if (!running()) return stop();
    if (!raf) { prevTick = 0; lastDraw = 0; raf = win.requestAnimationFrame(frame); }
  }

  const io = 'IntersectionObserver' in win
    ? new win.IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; update(); }, { rootMargin: '80px' }) : null;
  const ro = 'ResizeObserver' in win ? new win.ResizeObserver(() => { measure(); update(); }) : null;
  const onWinResize = () => { measure(); update(); };
  const onVis = () => update();
  const onMotion = () => { still = mqStill.matches; stillDirty = true; update(); };
  const onPhone = () => { setSparks(); needSize = true; stillDirty = true; update(); };
  const onLost = (e) => {
    e.preventDefault();                       // allow a restore
    lost = true;
    stop();
    container.classList.remove('has-smog');   // the CSS fallback takes over meanwhile
    canvas.style.visibility = 'hidden';
  };
  const onRestored = () => {
    if (dead) return;
    try {
      res = build(gl);
      if (!res) return;
      setSparks();
      lost = false; needSize = true; stillDirty = true;
      canvas.style.visibility = '';
      container.classList.add('has-smog');
      update();
    } catch { /* stay on the CSS fallback */ }
  };

  setSparks();
  measure();
  io?.observe(container);
  ro?.observe(container);
  win.addEventListener('resize', onWinResize);
  doc.addEventListener('visibilitychange', onVis);
  listen(mqStill, onMotion);
  listen(mqPhone, onPhone);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  update();

  return {
    destroy() {
      if (dead) return;
      dead = true;
      stop();
      io?.disconnect();
      ro?.disconnect();
      win.removeEventListener('resize', onWinResize);
      doc.removeEventListener('visibilitychange', onVis);
      listen(mqStill, onMotion, false);
      listen(mqPhone, onPhone, false);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      try { free(gl, res); } catch { /* context may be gone */ }
      dropContext(gl);
      canvas.remove();
      container.classList.remove('has-smog');
      if (prevPos !== null) container.style.position = prevPos;
    },
  };
}
