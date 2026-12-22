// Platinum — the hall. Vanilla ES modules, three.js vendored locally. No network calls.
// Rendering budget: no post-processing, native MSAA, a pixel budget instead of a fixed ratio,
// a constant three-light rig (hemi + one directional + one gliding key), an unlit floor that
// computes every light pool in one shader, instanced beams, sprite glows, one shadow map that follows
// the visitor (a slower machine redraws it every second or fourth frame).
import { $, $$, clamp, store, setMeter, setHeaderTone } from './site.js?v=bar';

const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const N = 10;
/* phones (set in <head>, before first paint): no WebGL hall and no scroll-jack. The stations are a plain list,
   the light model reads their positions, and a CSS floor of ten light pools stands in for the hall. */
const isPhone = document.documentElement.classList.contains('phone');
/* stories (html.tale, also set in <head>): an upright phone with WebGL gets the real hall as ten close shots. A clock of its own
   plays a station while you look and rides on when you tap, scroll or let it play; lights, words and camera all follow that clock */
let tale = document.documentElement.classList.contains('tale');
let phone = isPhone && !tale;
const HUMAN = 6;                       // index of station 07, the one human decision
const hero = $('#hero');
const pipeline = $('#pipeline');
const stationsEl = $$('.pipe-track .st');
const steps = $$('.pipe-lamps button');
const outro = $('.pipe-outro');
const head = $('.pipe-head');
const viewport = $('.pipe-viewport');
const canvas = $('.room');
const fallback = $('.room-fallback');
const themeMeta = document.querySelector('meta[name="theme-color"]');
const pools = $$('.pool');
const floor = $('.floor');

/* ───────── page geometry, cached: the loop reads scrollY only ───────── */
let G = { heroTop: 0, heroH: 1, pipeTop: 0, pipeH: 1, vh: 1, rows: [] };
function measure() {
  const y = scrollY, hr = hero.getBoundingClientRect(), pr = pipeline.getBoundingClientRect();
  G = { heroTop: hr.top + y, heroH: Math.max(1, hr.height), pipeTop: pr.top + y, pipeH: pr.height, vh: innerHeight, rows: [] };
  // phones: where each station row starts, and where the outro starts (the end of station 10)
  if (phone) G.rows = [...stationsEl, outro].map(el => el.getBoundingClientRect().top + y);
  document.documentElement.style.setProperty('--bar-height', $('.top').offsetHeight + 'px');
  placeBots();
  dirty = true;
}

// Кнопки и прокрутка ведут по одному маршруту. Небольшой запас оставляет лампу включённой при входе.
function goTo(i) {
  const top = i < 0 ? 0 : G.pipeTop + (G.pipeH - G.vh) * (i + (i === N ? .5 : .05)) / (N + 1);
  window.scrollTo({ top, behavior: reduced ? 'instant' : 'smooth' });
}
$('.step-back').onclick = () => goTo((tale ? T.at : D.active) - 1);
$('.step-next').onclick = () => goTo((tale ? T.at : D.active) + 1);
steps.forEach((button, i) => { button.onclick = () => goTo(i); });

/* ───────── the light model: a pure function of scroll ─────────
   Every station is lit when you arrive and goes dark while you watch it:
   agents and robots took that job. At the end only the red light is left. */
const M = { enter: 0, p: 0, u: 0, pools: new Float32Array(N), L: 1, i: 0, move: 0, s: 0, outro: 0, gone: false };
/* the stories' clock. The scroll only chooses the station (T.at); T.u plays it, and the ride to the next always takes its time */
const PACE = [.14, .11, .1, .13, .12, .13, .14, .1, .16, .14], STAY = [.6, .6, .6, .6, .6, .8, .6, .8, .6, .6];   // 08 takes its time: the cut is the point
const T = { at: 0, u: 0, own: 0, play: false, hold: false, rest: 0, shown: '' };
function story(dt, raw) {
  if (window.__drSnap) { T.at = Math.min(N, Math.floor(raw + .02)); T.u = M.enter <= .6 ? 0 : raw; return T.u; }
  const at = clamp(Math.floor(raw + .5), 0, N);
  if (at !== T.at) { T.at = at; T.own = 0; T.rest = 0; }
  const open = M.enter > .6, here = Math.abs(T.u - at) < 1 && T.u >= at - .02;
  if (open && here && at < N && !T.hold) T.own = Math.min(STAY[at], T.own + dt * PACE[at]);
  const want = !open ? 0 : at === N ? N + .5 : at + T.own, i = Math.min(N - 1, Math.floor(T.u)), leave = STAY[i];
  if (Math.abs(want - T.u) > 2.2) { T.u = want - Math.sign(want - T.u) * 1.2; T.jump = true; }                    // a long way: join the order just before it arrives
  const pace = T.u - i >= leave && T.u < N ? (1 - leave) / 1.15 : 1.6;
  const before = T.u;
  T.u += clamp((want - T.u) * 6, -2.4, pace) * dt;
  if (T.u !== before) dirty = true;
  if (T.play && !T.hold && open && at < N && T.own >= STAY[at] - .001 && (T.rest += dt) > .7) { T.rest = 0; goTo(at + 1); if (at === N - 1) playing(false); }
  return T.u;
}
function playing(on) {
  T.play = on; T.rest = 0;
  const b = $('.pipe-play'); if (!b) return;
  b.classList.toggle('is-on', on);
  b.dataset.labelRu = on ? 'Пауза' : 'Смотреть подряд'; b.dataset.labelEn = on ? 'Pause' : 'Play through';
  b.setAttribute('aria-label', document.documentElement.dataset.lang === 'en' ? b.dataset.labelEn : b.dataset.labelRu);
}
if (tale) {
  const stage = $('.pipe-sticky');
  $('.pipe-play').onclick = () => playing(!T.play);
  $('.scroll-cue').addEventListener('click', e => { if (!tale) return; e.preventDefault(); goTo(0); playing(true); });
  stage.addEventListener('click', e => { if (!tale || e.target.closest('button, a') || M.outro > .4) return; goTo(T.at + (e.clientX < innerWidth * .3 ? -1 : 1)); });
  stage.addEventListener('pointerdown', () => { T.hold = true; });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { T.hold = false; });
  stage.addEventListener('contextmenu', e => { if (tale) e.preventDefault(); });                                   // a long press holds the story, no menu
  stage.addEventListener('touchmove', () => { if (T.play) playing(false); }, { passive: true });                   // a hand on the page always wins
  stage.addEventListener('wheel', () => { if (T.play) playing(false); }, { passive: true });
}
/* desktop: a wheel moves the page in steps; the hall walks after it, with a soft start and stop. A long jump is not made to wait */
const GL = { u: 0, v: 0, on: false };
function glide(dt, raw, gone) {
  if (!GL.on || gone || reduced || window.__drSnap) { GL.on = true; GL.u = raw; GL.v = 0; return raw; }
  const gap = raw - GL.u, top = .75 + Math.max(0, Math.abs(gap) - .8) * 2.2;            // stations per second
  GL.v += (clamp(gap * 3, -top, top) - GL.v) * (1 - Math.exp(-dt * 7));
  const before = GL.u;
  GL.u += GL.v * dt;
  if (Math.abs(raw - GL.u) < .0004 && Math.abs(GL.v) < .002) { GL.u = raw; GL.v = 0; }
  if (GL.u !== before) dirty = true;
  return GL.u;
}
function model(dt) {
  const y = scrollY;
  M.enter = clamp((y - G.heroTop) / G.heroH);
  if (phone) {
    // a station goes dark while its row crosses a line 68 % down the screen
    const probe = y + G.vh * 0.68, R = G.rows;
    let u = 0;
    if (probe >= R[N]) u = N + clamp((probe - R[N]) / (G.vh * 0.5));
    else for (let i = N - 1; i >= 0; i--) if (probe >= R[i]) { u = i + clamp((probe - R[i]) / Math.max(1, R[i + 1] - R[i])); break; }
    M.u = u; M.p = u / (N + 1);
  } else {
    M.p = clamp((y - G.pipeTop) / Math.max(1, G.pipeH - G.vh));
    M.u = M.p * (N + 1);
    if (tale) { M.u = story(dt, M.u); M.p = M.u / (N + 1); }
    else { M.u = glide(dt, M.u, y > G.pipeTop + G.pipeH); M.p = M.u / (N + 1); }
  }
  let sum = 0;
  for (let i = 0; i < N; i++) { M.pools[i] = 1 - smoothstep(i + 0.15, i + 1.05, M.u); sum += M.pools[i]; }
  M.L = sum / N;
  M.i = Math.min(N - 1, Math.floor(M.u));
  M.move = M.u >= N ? 1 : smoothstep(0.62, 1, M.u - M.i);
  M.s = Math.min(N - 1, M.i + (M.i < N - 1 ? M.move : 0));
  M.outro = smoothstep(N - 0.3, N + 0.25, M.u);
  M.gone = y > G.pipeTop + G.pipeH;
  return M;
}

/* eased light state: wheel steps and jumps never pop */
const S = { L: 1, pools: new Float32Array(N).fill(1), human: 0, init: false };

/* Лампы включаются от ближних к дальним. Стартовый кадр остаётся дневным. */
const W = { at: 0, amb: 1, lamp: new Float32Array(N), done: false };
const E = { L: 0, pools: new Float32Array(N) };
const flicker = x => x <= 0 ? 0 : x >= 0.42 ? 1 : x < 0.05 ? 1 : x < 0.12 ? 0.06 : x < 0.16 ? 0.85 : x < 0.25 ? 0.12 : x < 0.3 ? 1 : 0.62 + 0.38 * (x - 0.3) / 0.12;
function wake(now) {
  if (!W.at || W.done) return;
  const t = (now - W.at) / 1000;
  if (reduced || window.__drSnap) {
    W.amb = 1; W.lamp.fill(1); W.done = true;
    return;
  }
  W.amb = .86 + .14 * smoothstep(.25, 1.8, t);
  for (let i = 0; i < N; i++) W.lamp[i] = flicker(t - 0.2 - i * 0.1);
  W.done = t > 2.7;
}

/* ───────── film: a vignette, plain alpha (no blend modes) ───────── */
const film = document.createElement('div');
film.className = 'film';
film.setAttribute('aria-hidden', 'true');
canvas.after(film);
// (no grain: on HiDPI screens it read as pixelation)

/* ───────── DOM: written only when a value changes ───────── */
const INK = [12, 14, 16], INK2 = [69, 77, 85], LUMEN = [233, 238, 242], STEEL = [138, 148, 157];
const mixc = (a, b, k) => a.map((v, j) => Math.round(v + (b[j] - v) * k));
const D = { s: -1, active: -1, tone: -1, outro: -1, gone: null, theme: -1, film: -1, lit: -1, hero: -1, pools: new Float32Array(N).fill(-1), floor: -1 };
function applyDom(m) {
  // the light floor and the station rows: one value per pool, written only when it changes
  if (no3d) {
    for (let j = 0; j < N; j++) {
      const v = E.pools[j];
      if (Math.abs(v - D.pools[j]) < 0.004) continue;
      D.pools[j] = v;
      pools[j]?.style.setProperty('--p', v.toFixed(3));
      if (phone) stationsEl[j].style.setProperty('--p', v.toFixed(3));
      ACT.bots[j]?.style.setProperty('--p', v.toFixed(3));
    }
    const h = S.human.toFixed(2);
    if (h !== D.h) { pools[HUMAN]?.style.setProperty('--h', h); if (phone) stationsEl[HUMAN].style.setProperty('--h', h); D.h = h; }
    const f = 1 - smoothstep(.4, 1, m.outro) * .24;
    if (floor && Math.abs(f - D.floor) > 0.004) { floor.style.opacity = f.toFixed(3); if (ACT.layer) ACT.layer.style.opacity = f.toFixed(3); D.floor = f; }
  }
  // Номер на плане связывает описание операции с её лампой. В финале виден пост инженера.
  if (phone && ACT.on) {
    const marker = m.outro >= .5 ? HUMAN : m.u > 0 ? Math.round(m.s) : -1;
    if (marker !== D.marker) {
      ACT.bots[D.marker]?.classList.remove('is-current');
      ACT.bots[marker]?.classList.add('is-current');
      D.marker = marker;
    }
  }
  const active = Math.round(m.s);
  if (tale) {
    const q = T.at < N ? clamp((m.u - T.at) / STAY[T.at]) : 1, key = T.at + ':' + q.toFixed(2);
    if (key !== T.shown) { T.shown = key; steps.forEach((b, k) => b.style.setProperty('--q', k < T.at ? 1 : k > T.at ? 0 : q.toFixed(3))); }
  }
  if (active !== D.active) {
    stationsEl.forEach((el, k) => { el.classList.toggle('is-active', k === active); el.classList.toggle('is-past', k < active); });
    steps.forEach((button, k) => {
      if (k === active) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    D.active = active;
  }
  // Фон темнеет непрерывно. В сумерках подписи становятся контрастнее.
  const tone = smoothstep(.97, .075, E.L);
  const k = tone >= .52 ? 1 : 0;
  if (Math.abs(tone - D.tone) > 0.003 || k !== D.hero) {
    const st = pipeline.style;
    const ground = mixc([242, 243, 244], [0, 0, 0], tone);
    document.documentElement.style.setProperty('--ground', `rgb(${ground.join(' ')})`);
    const dusk = 1 - smoothstep(.035, .34, Math.abs(tone - .52));
    document.documentElement.style.setProperty('--dusk', dusk.toFixed(2));
    const contrast = k ? [255, 255, 255] : [0, 0, 0];
    const fg = mixc(k ? LUMEN : INK, contrast, dusk);
    const fg2 = mixc(k ? STEEL : INK2, contrast, dusk);
    st.setProperty('--fg', `rgb(${fg.join(' ')})`);
    st.setProperty('--fg2', `rgb(${fg2.join(' ')})`);
    st.setProperty('--line', `rgb(${fg.join(' ')} / ${(0.2 - 0.06 * k).toFixed(3)})`);
    pipeline.classList.toggle('is-dark', k > 0.5);
    if (phone) hero.classList.toggle('is-dark', k > 0.5);
    D.tone = tone;
  }
  setHeaderTone(m.gone ? 1 : k);
  setMeter(m.gone ? 0 : E.L);
  const heroK = k;
  if (Math.abs(heroK - D.hero) > 0.003) { hero.style.setProperty('--hero-k', heroK.toFixed(3)); D.hero = heroK; }
  if (Math.abs(tone - D.theme) > 0.04) {
    const c = mixc([242, 243, 244], [0, 0, 0], tone);
    themeMeta.content = '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    D.theme = tone;
  }
  const fv = tone * 0.38 + S.human * 0.3;
  if (Math.abs(fv - D.film) > 0.004) {
    film.style.setProperty('--vig', Math.min(1, fv).toFixed(3));
    D.film = fv;
  }
  if (!phone && Math.abs(m.outro - D.outro) > 0.002) {
    outro.style.opacity = smoothstep(.44, 1, m.outro).toFixed(3);
    viewport.inert = m.outro > .44;
    head.style.opacity = viewport.style.opacity = (1 - smoothstep(0, .42, m.outro)).toFixed(3);
    D.outro = m.outro;
  }
  if (m.gone !== D.gone) {
    canvas.classList.toggle('is-gone', m.gone);
    fallback.classList.toggle('is-gone', m.gone);
    film.classList.toggle('is-gone', m.gone);
    D.gone = m.gone;
  }
  if (no3d && Math.abs(E.L - D.lit) > 0.003) {
    fallback.style.setProperty('--lit', E.L.toFixed(3)); fallback.style.setProperty('--tone', tone.toFixed(3)); D.lit = E.L;
  }
}

/* ───────── the cable: pull it, the inside keeps thinking ───────── */
const rig = $('.rig'), rigCtl = $('.rig-controls');
if (rig && rigCtl) {
  const btn = $('.cable', rigCtl), clock = $('.lcd-clock', rig);
  let cutAt = 0, timer = 0;
  const tick = () => {
    const sec = Math.floor((Date.now() - cutAt) / 1000);
    clock.textContent = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':');
  };
  const set = out => {
    rig.dataset.cable = rigCtl.dataset.cable = out ? 'out' : 'in';
    btn.setAttribute('aria-pressed', String(out));
    clearInterval(timer);
    if (out) { cutAt = Date.now(); tick(); timer = setInterval(tick, 1000); }
  };
  rigCtl.dataset.cable = 'in';
  btn.addEventListener('click', () => set(rig.dataset.cable !== 'out'));
  $('.wire', rig).addEventListener('click', () => set(rig.dataset.cable !== 'out'));
}

/* ───────── the floor at work (the no-WebGL floor: phones, and desktops without WebGL) ─────────
   An agent hovers over every lamp; station 07 is a person. An order rides the centre line and stops at each pair
   of stations: the two agents lean in and scan it, at 07 it turns red for the person. When the lamps go out the
   agents carry on; only their eyes are lit. Upright figures sit in screen space over the pools' projected centres.
   Now and then the person turns an order down: an arm goes up, a red cross, and the order goes back (amber) to an
   earlier pair of stations; those agents rework their decision and send it back, and this time it is approved. */
const ACT = { on: false, layer: null, bots: [], beams: [], parcel: null, path: null, c: null, route: null, leg: 0, legAt: 0, since: 1, phase: '', fade: -1 };
const MOVE = 0.6, STOP = 1.25, BOT = 0.45;                     // seconds; BOT: agent width / pool width
const GATE = 3;                                                // the row of stations 07 (the person) and 08

/* one order's journey. Path points: 0 = entry, 1…5 = rows 0…4, 6 = exit. A leg is a move between points or a stop at a row. */
function buildRoute() {
  const reject = ACT.since >= 2 || Math.random() < 0.4;        // random, but never more than two clean runs in a row
  ACT.since = reject ? 0 : ACT.since + 1;
  const L = [], move = (a, b, d = MOVE, rw = false) => L.push({ move: true, a, b, d, rw }), stop = (row, mode, d = STOP) => L.push({ row, mode, d });
  move(0, 1); stop(0, 'work'); move(1, 2); stop(1, 'work'); move(2, 3); stop(2, 'work'); move(3, GATE + 1);
  if (reject) {
    const back = Math.random() < 0.5 ? 1 : 2;                  // whose decision goes back: Finance/Design or Process/Supply
    stop(GATE, 'reject', 1.7);
    move(GATE + 1, back + 1, MOVE * 1.1 * (GATE - back), true);
    stop(back, 'rework', 2.1);
    move(back + 1, GATE + 1, MOVE * 1.1 * (GATE - back), true);
  }
  stop(GATE, 'approve', 1.7); move(GATE + 1, 5); stop(4, 'work'); move(5, 6);
  return L;
}
function mountActivity() {
  if (ACT.on || !floor || pools.length !== N) return;
  const layer = document.createElement('div');
  layer.className = 'bots';
  layer.setAttribute('aria-hidden', 'true');
  for (let j = 0; j < 2; j++) { const b = document.createElement('i'); b.className = 'beam'; layer.append(b); ACT.beams.push(b); }
  ACT.parcel = document.createElement('span');
  ACT.parcel.className = 'parcel';
  ACT.parcel.innerHTML = '<i class="verdict"></i>';
  layer.append(ACT.parcel);
  for (let k = N - 1; k >= 0; k--) {                         // far to near: nearer figures overlap farther ones
    const el = document.createElement('span');
    el.className = k === HUMAN ? 'bot bot-h' : 'bot';
    el.style.setProperty('--k', k);
    el.dataset.number = String(k + 1).padStart(2, '0');
    if (k % 2) el.classList.add('right');
    el.innerHTML = k === HUMAN ? '<span class="bot-in"><i class="h-arm"></i><i class="h-head"></i><i class="h-body"></i></span>'
      : '<span class="bot-in"><i class="bot-v"><b></b><b></b></i></span>';
    layer.append(el);
    ACT.bots[k] = el;
  }
  floor.after(layer);                                          // outside the floor's fade mask; same opacity, set in applyDom
  ACT.layer = layer; ACT.on = true; ACT.t0 = performance.now();
  if (reduced) ACT.parcel.hidden = true;
  placeBots();
}
function placeBots() {
  if (!ACT.on) return;
  const fr = ACT.layer.getBoundingClientRect();
  const c = pools.map(p => { const r = p.getBoundingClientRect(); return { x: r.left - fr.left + r.width / 2, y: r.top - fr.top + r.height / 2, w: r.width }; });
  if (!c[0].w) return;                                         // not laid out yet
  c.forEach((q, k) => {
    const b = ACT.bots[k].style;
    b.left = q.x.toFixed(1) + 'px'; b.top = q.y.toFixed(1) + 'px'; b.width = (q.w * (k === HUMAN ? .179 : BOT)).toFixed(1) + 'px';
    b.setProperty('--lean', (k % 2 ? -11 : 11) + 'deg');
  });
  const R = [0, 1, 2, 3, 4].map(r => ({ x: (c[2 * r].x + c[2 * r + 1].x) / 2, y: (c[2 * r].y + c[2 * r + 1].y) / 2, w: (c[2 * r].w + c[2 * r + 1].w) / 2 }));
  ACT.path = [{ x: R[0].x, y: R[0].y + (R[0].y - R[1].y) * 0.9, w: R[0].w * 1.15 }, ...R, { x: R[4].x, y: R[4].y - (R[3].y - R[4].y) * 0.75, w: R[4].w * 0.85 }];
  ACT.c = c; ACT.phase = '';                                   // re-aim the beams at the next frame
}
function aimBeams(row, ks, rework) {
  ACT.beams.forEach(b => b.classList.remove('on'));
  if (row < 0) return;
  const P = ACT.path[row + 1];
  ks.forEach((k, j) => {
    const q = ACT.c[k], bw = q.w * BOT, ex = q.x, ey = q.y - bw * .63;   // the visor of a hovering agent
    const dx = P.x - ex, dy = P.y - ey, beam = ACT.beams[j];
    beam.style.width = Math.hypot(dx, dy).toFixed(1) + 'px';
    beam.style.height = Math.max(1, bw * 0.07).toFixed(1) + 'px';
    beam.style.transform = `translate3d(${ex.toFixed(1)}px,${ey.toFixed(1)}px,0) rotate(${Math.atan2(dy, dx)}rad)`;
    beam.classList.toggle('rework', rework);
    beam.classList.add('on');
  });
}
/* what the figures, beams and the order show in one phase of a leg; written only when the phase changes */
function stage(leg, sub) {
  const busy = [], beams = [];
  let row = -1, rework = false, cls = '';
  if (leg.move) {
    if (leg.rw) cls = 'is-rework';
  } else if (leg.mode === 'work' || leg.mode === 'rework') {
    row = leg.row; rework = leg.mode === 'rework';
    busy.push(2 * row, 2 * row + 1); beams.push(2 * row, 2 * row + 1);
    if (rework) cls = 'is-rework';
  } else {                                                     // at the person: review, then the verdict
    row = GATE; busy.push(HUMAN);
    cls = 'is-red';
    if (sub >= 1) cls += leg.mode === 'reject' ? ' v-no' : ' v-ok';
    if (leg.mode === 'approve' && sub >= 2) { busy.push(HUMAN + 1); beams.push(HUMAN + 1); }   // 08 takes it over
  }
  ACT.bots.forEach((b, k) => {
    b.classList.toggle('busy', busy.includes(k));
    b.classList.toggle('rework', rework && busy.includes(k));
  });
  ACT.bots[HUMAN].classList.toggle('deny', !leg.move && leg.mode === 'reject' && sub >= 1);
  ACT.parcel.className = 'parcel ' + cls;
  aimBeams(beams.length ? row : -1, beams, rework);
}
function activity(now) {
  if (!ACT.on || !ACT.path || reduced) return;
  if (!ACT.route || now - ACT.legAt > 20000) { ACT.route = buildRoute(); ACT.leg = 0; ACT.legAt = now; }   // first run, or back from a hidden tab
  let leg = ACT.route[ACT.leg];
  while (now - ACT.legAt >= leg.d * 1000) {
    ACT.legAt += leg.d * 1000;
    if (++ACT.leg >= ACT.route.length) { ACT.route = buildRoute(); ACT.leg = 0; }
    leg = ACT.route[ACT.leg];
  }
  const u = (now - ACT.legAt) / (leg.d * 1000);
  let pos, fade = 1, sub = 0;
  if (leg.move) {
    const e = smoothstep(0, 1, u), a = ACT.path[leg.a], b = ACT.path[leg.b];
    pos = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e };
    if (leg.a === 0) fade = u; else if (leg.b === 6) fade = 1 - u;
  } else {
    pos = ACT.path[leg.row + 1];
    if (leg.mode === 'reject' || leg.mode === 'approve') sub = u < 0.4 ? 0 : (leg.mode === 'approve' && u >= 0.62 ? 2 : 1);
  }
  const s = pos.w * 0.16 / 40;                                 // the parcel is 40 px wide at scale 1
  ACT.parcel.style.transform = `translate3d(${pos.x.toFixed(1)}px,${pos.y.toFixed(1)}px,0) scale(${s.toFixed(3)}) translate(-50%,-50%)`;
  if (Math.abs(fade - ACT.fade) > 0.01) { ACT.parcel.style.opacity = fade.toFixed(2); ACT.fade = fade; }
  const phase = ACT.leg + ':' + sub + ':' + ACT.route.length;
  if (phase !== ACT.phase) { stage(leg, sub); ACT.phase = phase; }
}

/* ───────── one loop for the page and the hall ───────── */
let dirty = true, lastY = -1, no3d = false, hall = null, last = performance.now();
let wide = innerWidth;
addEventListener('resize', () => {
  const at = T.at, inside = tale && M.enter > .6 && !M.gone;
  measure(); hall?.resize();
  if (inside && innerWidth !== wide) { window.scrollTo({ top: G.pipeTop + (G.pipeH - G.vh) * (at + (at === N ? .5 : .05)) / (N + 1), behavior: 'instant' }); lastY = -1; }   // a turned phone stays at its station
  wide = innerWidth;
}, { passive: true });
if (tale) new ResizeObserver(() => hall?.resize()).observe(canvas);
document.fonts?.ready?.then(measure);
new ResizeObserver(() => measure()).observe(document.body);

function loop(now) {
  requestAnimationFrame(loop);
  const dtMs = now - last; last = now;
  const dt = Math.min(0.05, Math.max(0, dtMs / 1000)) || 0;
  if (scrollY !== lastY) { lastY = scrollY; dirty = true; }
  const m = model(dt);
  const snap = !S.init || reduced || window.__drSnap;
  const k = snap ? 1 : 1 - Math.exp(-dt * 4);
  S.init = true;
  let moving = Math.abs(m.L - S.L) > 1e-4;
  S.L += (m.L - S.L) * k;
  for (let j = 0; j < N; j++) S.pools[j] += (m.pools[j] - S.pools[j]) * k;
  const human = Math.max(m.outro, 1 - smoothstep(0.35, 1.25, Math.abs(m.s - HUMAN)));
  S.human += (human - S.human) * k;
  // Последний кадр включения тоже должен обновить индикатор, даже если прокрутки не было.
  const waking = !W.done;
  wake(now);
  E.L = S.L * W.amb;
  for (let j = 0; j < N; j++) E.pools[j] = S.pools[j] * W.lamp[j];
  if (dirty || moving || waking) applyDom(m);
  if (ACT.on && !m.gone && !document.hidden) activity(now);
  if (hall && !m.gone && !document.hidden) {
    if (!reduced || dirty || moving || waking || hall.pending()) hall.render(dt, dtMs, m);
  }
  dirty = false;
}
measure();
requestAnimationFrame(loop);

/* ───────── WebGL hall ───────── */
async function boot() {
  let THREE, RoomEnvironment, RoundedBox, createKit, figures = null, stands = null, agents = null, orders = null;
  try {
    // all at once: the hall wakes sooner. figures and stands are optional, the kit falls back to plain shapes
    let env, rb, act;
    [THREE, env, rb, act, figures, stands, agents, orders] = await Promise.all([
      import('three'),
      import('./vendor/jsm/environments/RoomEnvironment.js'),
      import('./vendor/jsm/geometries/RoundedBoxGeometry.js'),
      import('./actors.js?v=bar'),
      import('./figures.js?v=bar').catch(() => null),
      import('./stands.js?v=bar').catch(() => null),
      import('./agents.js?v=bar'),
      import('./order.js?v=bar'),
    ]);
    ({ RoomEnvironment } = env); ({ RoundedBoxGeometry: RoundedBox } = rb); ({ createKit } = act);
  } catch (err) { console.warn('three.js failed to load', err); return fail(); }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: false, powerPreference: 'high-performance' });
  } catch (err) { return fail(); }
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;                      // asked for frame by frame, by quality tier

  const mobile = matchMedia('(max-width: 640px)').matches;
  let mobileCam = innerWidth / innerHeight < 0.8;

  /* resolution: a pixel budget, not a fixed ratio (a 4K panel at DPR 2 is 8 MP; integrated GPUs want about 3) */
  const TIERS = mobile ? [2.4e6, 1.7e6, 1.2e6] : [5.2e6, 3.6e6, 2.6e6];
  // the tier lasts one visit: a slow moment must not leave every later visit soft. Tiers stored by older builds are dropped
  const ses = { get(k) { try { return sessionStorage.getItem(k); } catch { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* fine */ } } };
  try { localStorage.removeItem('dr-tier'); } catch { /* fine */ }
  let tier = clamp(parseInt(ses.get('dr-q') || '0', 10) || 0, 0, TIERS.length - 1);
  const pickDpr = () => {
    const want = Math.min(devicePixelRatio || 1, 2);
    const floor = want >= 1.5 ? 1.5 : Math.min(1, want);   // a HiDPI screen never drops below 1.5×: past that, soft turns into pixelated
    return Math.max(floor, Math.min(want, Math.sqrt(TIERS[tier] / (innerWidth * innerHeight))));
  };
  let dpr = pickDpr();

  const scene = new THREE.Scene();
  const BLACK = new THREE.Color(0x000000), PAPER = new THREE.Color(0xf2f3f4);
  scene.background = PAPER.clone();
  scene.fog = new THREE.FogExp2(0xf2f3f4, 0.012);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 160);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();

  /* the hall: ten stations on a serpentine line into the dark */
  const GAP = 6.0;
  const line = [];
  for (let i = 0; i < N; i++) line.push(new THREE.Vector3(Math.sin(i * 0.95) * 3.4 + 1.2, 0, -i * GAP));
  const curve = new THREE.CatmullRomCurve3(
    [new THREE.Vector3(line[0].x - 3, 0, 4), ...line, new THREE.Vector3(line[N - 1].x + 2, 0, -N * GAP - 6)], false, 'centripetal');
  const side = i => (i % 2 ? -1 : 1);
  const CAM = { desk: [6.25, 3.5, 7.7], mob: [4.9, 4.6, 10.2] };

  /* the floor is unlit: one shader draws its colour, every station's pool, the torch and the red pool */
  const FLOOR_D = new THREE.Color(0x0b0c0e), FLOOR_L = new THREE.Color(0xc2c9cf);
  const fu = {
    uBase: { value: FLOOR_L.clone() },
    uPools: { value: Array.from({ length: N }, () => new THREE.Vector4(0, 0, 3, 0)) },
    uPoolCol: { value: new THREE.Color(1.0, 0.9, 0.74) },
    uKey: { value: new THREE.Vector4(0, 0, 3, 0) },
    uKeyCol: { value: new THREE.Color(1.0, 0.88, 0.7) },
    uRed: { value: new THREE.Vector4(0, 0, 2.1, 0) },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.012 },
  };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), new THREE.ShaderMaterial({
    uniforms: fu,
    vertexShader: /* glsl */`
      varying vec3 vW; varying float vD;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uBase; uniform vec4 uPools[${N}]; uniform vec3 uPoolCol;
      uniform vec4 uKey; uniform vec3 uKeyCol; uniform vec4 uRed;
      uniform vec3 uFogColor; uniform float uFogDensity;
      varying vec3 vW; varying float vD;
      void main() {
        // Плиты цеха. Толщина швов зависит от размера пикселя на поверхности.
        vec2 uv = vW.xz / 2.4;
        vec2 edge = abs(fract(uv + .5) - .5) / max(fwidth(uv), vec2(.00001));
        float grid = 1.0 - smoothstep(.05, .86, min(edge.x, edge.y));
        float detail = 1.0 - smoothstep(6., 38., vD);
        vec3 c = uBase * (1.0 - .095 * grid * detail);
        c += vec3(.024,.026,.029) * detail * grid * (1.0 - smoothstep(.01,.18, uBase.r));
        for (int i = 0; i < ${N}; i++) {
          vec4 p = uPools[i];
          if (p.w < 0.002) continue;
          float d = length(vW.xz - p.xy) / p.z;                       // 0 centre … 1 rim of the top light
          float pool = smoothstep(1.0, 0.9, d) * (0.6 + 0.4 * (1.0 - d * d));
          float spill = exp(-d * d * 1.6) * 0.16;
          c += uPoolCol * p.w * (pool + spill);
        }
        float dk = length(vW.xz - uKey.xy) / uKey.z;
        c += uKeyCol * uKey.w * (smoothstep(1.0, 0.72, dk) * 0.75 + exp(-dk * dk * 2.0) * 0.25);
        float dr = length(vW.xz - uRed.xy) / uRed.z;
        c += vec3(0.75, 0.05, 0.08) * uRed.w * (smoothstep(1.0, 0.86, dr) * 0.5 + exp(-dr * dr * 3.0) * 0.5);
        c = mix(c, uFogColor, clamp(1.0 - exp(-uFogDensity * uFogDensity * vD * vD), 0.0, 1.0));
        c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(max(c, 0.0), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -26;
  scene.add(floor);

  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.012, 6, false), new THREE.MeshBasicMaterial({ color: 0x9aa3ab, fog: true }));
  tube.position.y = 0.02;
  scene.add(tube);

  const kit = createKit(THREE, { mobile, RoundedBox, figures, stands, agents, orders });

  const st = [];
  for (let i = 0; i < N; i++) {
    const s = side(i);
    const g = new THREE.Group();
    g.position.set(line[i].x + s * 2.2, 0, line[i].z);
    g.rotation.y = Math.atan2(-s * CAM.desk[0], CAM.desk[2]);
    scene.add(g);
    st.push({ g, update: kit.build(i, g), s });
  }

  // the order itself: it stands at a station while the work is done, then rides the line to the next one
  const journey = orders.createJourney(THREE, { kit, order: kit.order, scene, stations: st, linePoint: (k, out) => curve.getPoint((k + 1) / (N + 1), out) });

  /* one ring of light over each station and its beam: instanced, so ten lamps cost two draws */
  const lamps = new THREE.InstancedMesh(new THREE.TorusGeometry(1.15, 0.011, 6, 96), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }), N);
  const BEAM_W = 2.5, BEAM_H = 4.6;
  const beamGeo = new THREE.PlaneGeometry(BEAM_W, BEAM_H); beamGeo.translate(0, -BEAM_H / 2, 0);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uFogDensity: { value: 0.012 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol; varying float vD;
      void main() {
        vec3 top = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = cameraPosition - top; toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + vec3(1e-4, 0.0, 0.0));
        float down = -position.y / ${BEAM_H.toFixed(2)};           // 0 at the lamp … 1 at the floor
        vec3 w = top + right * position.x * mix(0.28, 1.0, down) + vec3(0.0, position.y, 0.0);
        vec4 mv = viewMatrix * vec4(w, 1.0);
        vD = -mv.z; vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uFogDensity;
      varying vec2 vUv; varying vec3 vCol; varying float vD;
      void main() {
        float x = abs(vUv.x * 2.0 - 1.0);
        float edge = pow(1.0 - x * x, 2.2);
        float y = vUv.y;                                            // 1 at the lamp … 0 at the floor
        float a = edge * (0.16 + 0.84 * y * y) * smoothstep(0.0, 0.14, y);
        gl_FragColor = vec4(vCol * a * exp(-uFogDensity * uFogDensity * vD * vD), 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const beams = new THREE.InstancedMesh(beamGeo, beamMat, N);
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), one = new THREE.Vector3(1, 1, 1);
    st.forEach((o, i) => {
      const p = o.g.position;
      lamps.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, 4.7, p.z), q, one));
      beams.setMatrixAt(i, m4.makeTranslation(p.x, 4.68, p.z));
      lamps.setColorAt(i, new THREE.Color(1, 1, 1));
      beams.setColorAt(i, new THREE.Color(0, 0, 0));
    });
  }
  beams.frustumCulled = false;
  scene.add(lamps, beams);

  /* agents' packets travelling the order line; red while they pass the human */
  const P = mobile ? 8 : 14;
  const packetGeo = new THREE.SphereGeometry(0.03, 8, 6); packetGeo.scale(1, 1, 3.2);
  const packets = new THREE.InstancedMesh(packetGeo, new THREE.MeshBasicMaterial({ fog: true }), P);
  const pOff = Array.from({ length: P }, (_, k) => k / P + Math.random() * 0.006);
  const pColW = new THREE.Color(0xf4f7fa), pColR = new THREE.Color(0xff2a40);
  for (let k = 0; k < P; k++) packets.setColorAt(k, pColW);
  scene.add(packets);
  const tGate = 7 / (N + 1);
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tmpP = new THREE.Vector3(), tmpT = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1);

  /* lights: constant for the page's lifetime, so no material ever recompiles */
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8e969e, 0.6);
  const dir = new THREE.DirectionalLight(0xffffff, 2.4);         // the sun in the light, a cold back rim in the dark
  const key = new THREE.PointLight(0xffe2b8, 0, 11, 1.4);        // the top light: glides with your attention
  scene.add(hemi, dir, dir.target, key);
  // one shadow map that follows the visitor's attention: things stand on the floor instead of hovering over a smudge
  dir.castShadow = true;
  dir.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  dir.shadow.bias = -0.0004; dir.shadow.normalBias = 0.025; dir.shadow.radius = 5;
  Object.assign(dir.shadow.camera, { near: 4, far: 60 });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(80, 110), new THREE.ShadowMaterial({ color: 0x0a0e12, opacity: 0.3, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2; shade.position.set(0, 0.0055, -26); shade.receiveShadow = true;
  scene.add(shade);
  scene.traverse(o => {
    if (!o.isMesh || o === shade || o === floor) return;
    const mt = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!mt || !(mt.isMeshStandardMaterial || mt.isMeshLambertMaterial) || mt === kit.mats.road || o.geometry.type === 'PlaneGeometry' && !mt.map) return;
    o.castShadow = true; o.receiveShadow = !mt.map;
  });
  let shadowSpan = 0;
  const SUN = new THREE.Vector3(-9, 16, 11).normalize(), RIM = new THREE.Vector3(6, 7, -14).normalize();
  const WHITE = new THREE.Color(0xffffff), COLD = new THREE.Color(0xdfe6ee), WARM_K = new THREE.Color(0xffe2b8), RED_K = new THREE.Color(0xff3045);
  const BEAM_C = new THREE.Color(1.0, 0.88, 0.7);
  const dirV = new THREE.Vector3(), focusP = new THREE.Vector3(), tmpC = new THREE.Color();

  function resize() {
    const w = tale ? canvas.clientWidth : innerWidth, h = tale ? canvas.clientHeight : innerHeight;   // stories: the tall viewport, so a browser bar sliding away changes nothing
    dpr = pickDpr();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    mobileCam = w / h < 0.8;
    camera.fov = mobileCam ? 56 : 2 * Math.atan(Math.tan(16 * Math.PI / 180) * Math.max(1, 1.55 / camera.aspect)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  }
  resize();

  /* camera poses */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const POSE = { heroM: [V(-1.2, 8.5, 13.5), V(2.6, 0.4, -12)], heroD: [V(1.25, 5.05, 11.85), V(1.6, .78, -5.2)], outM: [V(-4, 21, 16), V(3, 0, -30)], outD: [V(-4, 6.3, -21), V(1.52, .48, -36)] };
  const stPose = [];
  const buildPoses = () => {
    stPose.length = 0;
    for (let k = 0; k < N; k++) {
      const o = mobileCam ? CAM.mob : CAM.desk, Sx = st[k].g.position, s = st[k].s;
      const far = k === N - 1 ? 1.28 : 1;          // the shipping bay is wide: on phones step back so the whole truck fits
      stPose.push([V(Sx.x - s * o[0] * far, o[1] * far, Sx.z + o[2] * far), V(Sx.x, mobileCam ? 0.35 : 0.82, Sx.z)]);
    }
  };
  buildPoses();
  /* while a station works the camera leans in; at 08 it goes up to the machine's window */
  const PUSH = [.1, .2, .22, .2, .22, .12, .1, .44, .2, .26], AIM = { 1: V(.35, 1.0, 0), 2: V(.35, .95, .2), 5: V(.35, .75, .2), 9: V(.35, .7, 0), 7: V(.62, .92, .2), 3: V(.3, .95, 0), 4: V(.2, .9, 0) };
  const tp = new THREE.Vector3(), tl = new THREE.Vector3(), aim = new THREE.Vector3();
  function lean(k, amount) {
    if (mobileCam || amount <= 0) return;
    aim.copy(AIM[k] || tl); if (AIM[k]) aim.applyMatrix4(st[k].g.matrixWorld);
    tl.lerp(aim, amount); tp.lerp(aim, PUSH[k] * amount);
  }
  /* stories: one shot per station (where the camera stands, what it looks at; the station's own metres), near and low. While the
     station works the camera creeps in; on the ride it rises, keeps its eye on the order and comes down at the next station */
  const SHOT = [
    [[1.6, 1.55, 8.6], [.85, 1.2, .3]], [[-1.4, 1.3, 6.8], [.62, 1.1, 0]], [[1.5, 1.35, 8.2], [.5, 1.1, .1]], [[1.9, 1.15, 4.9], [.47, .95, .05]], [[-1.3, 1.6, 5.1], [.3, .88, 0]],
    [[2.6, 1.8, 9.2], [.62, .92, .4]], [[-.9, 1.25, 6.7], [.68, 1.02, .1]], [[.2, 1.45, 4.6], [.8, .9, 0]], [[-2.4, 1.9, 8.2], [-.75, .8, .1]], [[2.8, 1.35, 8.2], [.55, .85, .2]]];
  const WIDE = { 7: [[-1.0, 2.1, 10.8], [-.38, .95, .1]], 9: [[2.2, 2.0, 16], [-.6, 1.0, 0]] };       // 08 begins with the arm, then goes to the window; at 10 it steps back and the truck leaves
  const sp = new THREE.Vector3(), sl = new THREE.Vector3(), sp1 = new THREE.Vector3(), sl1 = new THREE.Vector3(), up = new THREE.Vector3(), HERO_T = [V(-1.5, 7.6, 13.5), V(2.2, -1.6, -9)], OUT_T = [V(-4, 11, -19), V(1.6, -2.4, -38)];
  function shotAt(k, q, p, l) {
    const S0 = SHOT[k], w = k === 7 ? 1 - smoothstep(.13, .3, q) + smoothstep(.62, .78, q) : k === 9 ? smoothstep(.34, .52, q) : 0;
    p.fromArray(S0[0]); l.fromArray(S0[1]);
    if (w) { p.lerp(sp1.fromArray(WIDE[k][0]), w); l.lerp(sp1.fromArray(WIDE[k][1]), w); }
    p.sub(l).multiplyScalar(1.05 - .13 * clamp(q / .8) * (1 - w)).add(l);
    l.y -= .085 * p.distanceTo(l);                               // the subject stands above the words
    p.applyMatrix4(st[k].g.matrixWorld); l.applyMatrix4(st[k].g.matrixWorld);
  }
  /* on a ride the order never leaves the picture: whatever the camera is doing, it turns just enough to keep it inside the frame */
  function keepOrder(m) {
    const k = Math.min(N - 1, Math.floor(m.u));
    if (k === N - 1 || m.u - k <= STAY[k]) return;
    sl.copy(curLook);
    for (let i = 0; i < 3; i++) {
      camera.updateMatrixWorld(); sp.copy(journey.pos).project(camera);
      if (sp.z > 1) return;
      const ox = sp.x - clamp(sp.x, -.62, .62), oy = sp.y - clamp(sp.y, -.22, .62);
      if (!ox && !oy) return;
      const h = Math.tan(camera.fov * Math.PI / 360) * camera.position.distanceTo(sl);
      sl.addScaledVector(up.setFromMatrixColumn(camera.matrixWorld, 0), ox * h * camera.aspect).addScaledVector(up.setFromMatrixColumn(camera.matrixWorld, 1), oy * h);
      camera.lookAt(sl);
    }
  }
  let taleFov = 46;
  function taleCamera(m) {
    const k = Math.min(N - 1, Math.floor(m.u)), q = m.u - k, from = k === N - 1 ? .62 : STAY[k], r = smoothstep(from, 1, q);
    shotAt(k, Math.min(q, from), tp, tl);
    if (r > 0) {
      if (k < N - 1) shotAt(k + 1, 0, sp, sl); else { sp.copy(OUT_T[0]); sl.copy(OUT_T[1]); }
      const arch = Math.sin(r * Math.PI);
      tp.lerp(sp, r); tl.lerp(sl, r);
      if (k < N - 1) {                                             // the ride belongs to the order: the eye takes hold of it at once and lets go only on arrival
        tp.y += 1.9 * arch; tp.z += 2.6 * arch;
        up.copy(journey.pos); up.y -= .085 * tp.distanceTo(up);
        tl.lerp(up, smoothstep(0, .28, r) * (1 - smoothstep(.76, 1, r)));
      }
    }
    const e = 1 - smoothstep(.1, 1, m.enter);
    if (e > 0) { const w = (1 - W.amb) * 3; tp.lerp(HERO_T[0], e); tl.lerp(HERO_T[1], e); tp.x -= .6 * w; tp.y += 1.1 * w; tp.z += 2.6 * w; }
    taleFov = 38 + 8 * Math.max(e, k === N - 1 ? r : 0);
  }
  function cameraTarget(m) {
    if (tale && mobileCam) return taleCamera(m);
    const hero = mobileCam ? POSE.heroM : POSE.heroD, outp = mobileCam ? POSE.outM : POSE.outD;
    if (m.p <= 0) {
      const k = smoothstep(0, 1, m.enter); tp.copy(hero[0]).lerp(stPose[0][0], k); tl.copy(hero[1]).lerp(stPose[0][1], k);
      const w = (1 - W.amb) * (1 - k) * 3;                       // while the hall wakes, the camera stands further back and settles in
      tp.x -= 0.6 * w; tp.y += 1.1 * w; tp.z += 2.6 * w;
      return;
    }
    if (m.u >= N) { tp.copy(outp[0]); tl.copy(outp[1]); return; }
    const a = stPose[m.i], b = m.i < N - 1 ? stPose[m.i + 1] : outp;
    tp.copy(a[0]); tl.copy(a[1]);
    lean(m.i, smoothstep(m.i === 7 ? 0.2 : 0, m.i === 7 ? 0.36 : 0.4, O.U - m.i) * (m.i === 7 ? 1 - 0.9 * smoothstep(0.55, 0.64, O.U - 7) : 1));   // at 08 it steps back again when the part is done
    tp.lerp(b[0], m.move); tl.lerp(b[1], m.move);
  }

  /* pointer → torch target (only matters once everything is dark) */
  const ndc = new THREE.Vector2(0.2, -0.2), ndcT = ndc.clone();
  let lastPointer = -1e9;
  const ray = new THREE.Raycaster();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3(0, 0, -20);
  addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || M.outro < .65 || reduced) return;
    ndcT.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    lastPointer = performance.now();
  }, { passive: true });

  /* compile every program once, with everything visible, before the first frame */
  try {
    if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
  } catch { /* the first frame compiles */ }

  /* quality ladder: median frame interval over 90 frames, after a warm-up; one recovery attempt per tier */
  const samples = [];
  let warm = 60, calm = 0;
  const tried = new Set();
  function sample(dtMs, m) {
    if (window.__drNoDegrade) return;
    if (!W.done || m.outro > 0.02) return;              // the wake-up and the molten section's frames are not the hall's cost
    if (warm > 0) { warm--; return; }
    if (dtMs > 100) return;
    samples.push(dtMs);
    if (samples.length < 90) return;
    samples.sort((a, b) => a - b);
    const med = samples[45];
    samples.length = 0;
    let next = tier;
    if (med > 20.5 && tier < TIERS.length - 1) { next = tier + 1; calm = 0; }
    else if (med < 17.6 && tier > 0 && !tried.has(tier) && ++calm >= 3) { tried.add(tier); next = tier - 1; calm = 0; }
    else if (med >= 17.6) calm = 0;
    if (next !== tier) { tier = next; ses.set('dr-q', String(tier)); resize(); warm = 60; }
  }

  /* optional HUD: ?perf */
  let hud = null, hudT = 0;
  const hudDts = [];
  if (/[?&]perf\b/.test(location.search)) {
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:99;font:12px/1.4 ui-monospace,monospace;color:#0f0;background:rgb(0 0 0 / .7);padding:6px 9px;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.append(hud);
  }

  const INK_D = new THREE.Color(0xbfe0ff), INK_L = new THREE.Color(0x2b3947);
  const lampQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  // where the hall's line leaves the last picture: the page's line starts there
  function lineExit() {
    const c = camera.clone(), p = new THREE.Vector3(), o = mobileCam ? [POSE.outM[0], POSE.outM[1]] : [POSE.outD[0], POSE.outD[1]];
    c.position.copy(o[0]); c.lookAt(o[1]); c.updateMatrixWorld(true); c.updateProjectionMatrix(); c.projectionMatrix.elements[8] = mobileCam ? 0 : -2 * .192;
    let x = null;
    for (let i = 0; i <= 400 && x === null; i++) { curve.getPoint(1 - i / 400, p); p.y = 0.02; p.project(c); if (p.z < 1 && p.y < -0.98) x = p.x * 0.5 + 0.5; }
    if (x !== null && x > 0.1 && x < 0.95) dispatchEvent(new CustomEvent('platinum:exit', { detail: x }));
  }
  let curInit = false, simT = 2.3, rendered = 0;
  const curPos = new THREE.Vector3(), curLook = new THREE.Vector3();
  const ctx = { dark: 0, L: 1, focus: 0, human: 0, camera, U: 0 };
  /* the order's clock follows the scroll at the pace of machinery, and works on by itself while the visitor stays:
     a click never skips the work, and a pause lets it finish. The ride (from 0.62) starts only with the scroll */
  const O = { U: 0, at: -1, own: 0 };
  function orderClock(dt, m) {
    if (tale) { if (T.jump) { T.jump = false; kit.order.jumps.n++; } O.U = Math.min(N, m.u); return O.U; }
    const i = Math.min(N - 1, Math.floor(m.u)), fr = m.u - i;
    if (i !== O.at) { O.at = i; O.own = 0; }
    if (m.enter > 0.6 && Math.abs(O.U - m.u) < 1) O.own = Math.min(STAY[i], O.own + dt * PACE[i]);
    const want = m.enter <= 0.6 ? 0 : i + Math.max(Math.min(1, fr), O.own);
    if (reduced) { O.U = i + Math.max(fr, 0.56); return O.U; }
    if (window.__drSnap) { O.U = m.enter <= 0.6 ? 0 : m.u; return O.U; }
    const gap = want - O.U;
    if (Math.abs(gap) > 1.6) { O.U = want - Math.sign(gap) * 1.6; kit.order.jumps.n++; }                 // a long jump joins the order just before it arrives
    O.U += clamp((want - O.U) * 5, -2.2, 1.15) * dt;
    return O.U;
  }
  let pendingFrames = 3, size = [canvas.clientWidth, canvas.clientHeight];

  hall = {
    pending() { return pendingFrames > 0; },
    resize() {
      if (tale && canvas.clientWidth === size[0] && canvas.clientHeight === size[1]) return;
      size = [canvas.clientWidth, canvas.clientHeight];
      resize(); buildPoses(); pendingFrames = 2; lineExit(); },
    render(dt, dtMs, m) {
      if (pendingFrames > 0) pendingFrames--;
      renderer.info.reset();
      simT += reduced ? 0 : dt;
      const L = E.L, dark = 1 - L, human = S.human;
      const overview = tale ? m.enter < .6 || m.u >= N - .12 : (m.p <= 0 && m.enter < 0.5) || m.u >= N - .44;

      /* global light */
      hemi.intensity = 0.05 + L * 0.42;
      dir.color.copy(WHITE).lerp(COLD, dark);
      dir.intensity = L * 1.28 + dark * 0.48;
      scene.background.copy(BLACK).lerp(PAPER, L);
      scene.fog.color.copy(scene.background);
      scene.fog.density = .011 + dark * .019;
      for (const mt of kit.envMats) mt.envMapIntensity = 0.105 + L * 0.36;
      kit.setGlow(0.22 + 0.78 * dark);
      kit.mats.blob.opacity = 0.2 * L + 0.08;
      shade.material.opacity = 0.34 * L + 0.4 * dark;
      fu.uBase.value.copy(FLOOR_D).lerp(FLOOR_L, L * L);
      fu.uFogColor.value.copy(scene.fog.color);
      fu.uFogDensity.value = beamMat.uniforms.uFogDensity.value = scene.fog.density;

      /* per station: the pool on the floor, the ring above, the beam between them */
      ctx.dark = dark; ctx.L = L; ctx.human = human; ctx.U = orderClock(dt, m);
      kit.order.ghostU.uInk.value.copy(INK_D).lerp(INK_L, smoothstep(0.35, 0.65, L));
      for (let k = 0; k < N; k++) {
        const o = st[k], pk = E.pools[k], gp = o.g.position;
        const att = k === HUMAN ? 1 : 1 - 0.7 * human;          // attention shifts to the human
        fu.uPools.value[k].set(gp.x, gp.z, 2.9, pk * (0.23 + 0.39 * dark) * att);
        lamps.setColorAt(k, tmpC.setScalar(0.06 + 0.94 * pk * att));
        beams.setColorAt(k, tmpC.copy(BEAM_C).multiplyScalar(pk * (.004 + dark * .095) * att * (k === HUMAN ? 0 : 1)));
        // the camera passes the lamp rings on its way out of the hall: one that is about to fill the frame is not drawn
        const lk = Math.hypot(camera.position.x - gp.x, camera.position.y - 4.7, camera.position.z - gp.z) < 3.2 ? 0.0001 : 1;
        if (lk !== o.lk) { o.lk = lk; lamps.setMatrixAt(k, tmpM.compose(tmpP.set(gp.x, 4.7, gp.z), lampQ, tmpT.setScalar(lk))); lamps.instanceMatrix.needsUpdate = true; }
        const vis = (overview || Math.abs(k - m.s) < 2.6 || (k === HUMAN && m.u > N - .5)) && (camera.position.distanceTo(gp) > 4.2 || (tale && Math.abs(k - m.u) < 1.7)) && !(tale && k === 8 && m.u > 9.34 && m.u < 9.75);   // the packing line stays out of the truck's last picture
        o.g.visible = vis;
        if (vis) { ctx.focus = 1 - smoothstep(0.3, 1.2, Math.abs(m.s - k)); o.update(simT, dt, ctx); }
      }
      kit.frame();
      journey.update(ctx.U, simT, dark);
      lamps.instanceColor.needsUpdate = true;
      beams.instanceColor.needsUpdate = true;
      const hp = st[HUMAN].g.position;
      fu.uRed.value.set(hp.x, hp.z, 2.1, (0.15 + 0.85 * Math.max(human, 1 - E.pools[HUMAN])) * (0.35 + 0.65 * dark));

      /* the key light glides on the continuous focus: no reassignment, no pop */
      const i0 = Math.floor(m.s), i1 = Math.min(N - 1, i0 + 1), f = m.s - i0;
      focusP.copy(st[i0].g.position).lerp(st[i1].g.position, f);
      const poolAt = E.pools[i0] + (E.pools[i1] - E.pools[i0]) * f;
      dirV.copy(SUN).lerp(RIM, dark).normalize().multiplyScalar(24);
      dir.target.position.copy(focusP); dir.position.copy(focusP).add(dirV);
      const span = overview ? 17 : 7;
      if (span !== shadowSpan) { shadowSpan = span; Object.assign(dir.shadow.camera, { left: -span, right: span, top: span, bottom: -span }); dir.shadow.camera.updateProjectionMatrix(); }
      key.position.set(focusP.x, 3.7, focusP.z + 0.7);
      key.color.copy(WARM_K).lerp(RED_K, human);
      key.intensity = overview ? 0 : poolAt * (0.35 + 0.65 * dark) * 10 + human * dark * 4;

      /* camera */
      cameraTarget(m);
      if (!curInit || reduced || window.__drSnap) { curPos.copy(tp); curLook.copy(tl); curInit = true; }
      const ck = 1 - Math.exp(-dt * (tale ? 11 : 3.4));
      if (tale && mobileCam && Math.abs(camera.fov - taleFov) > .01) { camera.fov = taleFov; camera.updateProjectionMatrix(); }
      curPos.lerp(tp, ck); curLook.lerp(tl, ck);
      camera.position.copy(curPos);
      if (!reduced) camera.position.x += Math.sin(simT * 0.2) * (tale ? .035 : 0.12);
      camera.lookAt(curLook);
      if (tale && mobileCam && m.enter >= 1) keepOrder(m);
      // Ось камеры проходит через свободную от текста правую часть кадра.
      const shift = mobileCam ? 0 : .192 * smoothstep(0, 1, m.enter) + (1 - smoothstep(0, 1, m.enter)) * (.206 - .143 / camera.aspect);
      camera.projectionMatrix.elements[8] = -2 * shift;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      /* the outro: the key becomes a torch that follows the pointer */
      if (m.outro > 0) {
        const torch = m.outro * (1 - smoothstep(650, 1850, performance.now() - lastPointer));
        ndc.lerp(ndcT, 0.08);
        ray.setFromCamera(ndc, camera);
        if (ray.ray.intersectPlane(floorPlane, tmpT)) hit.lerp(tmpT, 0.12);
        key.position.lerp(tmpP.set(hit.x, 3.2, hit.z), m.outro);
        key.color.copy(WARM_K);
        key.intensity = Math.max(key.intensity * (1 - m.outro), 6 * torch);
        fu.uKey.value.set(hit.x, hit.z, 2.2, .16 * torch);
      } else fu.uKey.value.w = 0;

      /* packets */
      for (let j = 0; j < P; j++) {
        let u = (pOff[j] + simT * 0.016) % 1;
        const dg = u - tGate;
        if (Math.abs(dg) < 0.035) u = tGate + dg * 0.35;
        const tt = clamp(u, 0.001, 0.999);
        curve.getPointAt(tt, tmpP); curve.getTangentAt(tt, tmpT);
        tmpP.y = 0.14;
        tmpQ.setFromUnitVectors(zAxis, tmpT.normalize());
        packets.setMatrixAt(j, tmpM.compose(tmpP, tmpQ, one));
        packets.setColorAt(j, u > tGate - 0.012 && u < tGate + 0.045 ? pColR : pColW);
      }
      packets.instanceMatrix.needsUpdate = true;
      packets.instanceColor.needsUpdate = true;

      renderer.shadowMap.needsUpdate = rendered < 4 || rendered % [1, 2, 4][tier] === 0;
      renderer.render(scene, camera);
      if (window.__dr) { tmpP.copy(journey.pos).project(camera); window.__dr.at = [tmpP.x * .5 + .5, .5 - tmpP.y * .5]; window.__dr.U = ctx.U; window.__dr.calls = renderer.info.render.calls; window.__dr.tris = renderer.info.render.triangles; window.__dr.dpr = dpr; window.__dr.tier = tier; }
      if (++rendered > 2) sample(dtMs, m);
      if (hud) {
        hudDts.push(dtMs); if (hudDts.length > 60) hudDts.shift();
        if ((hudT += dt) > 0.5) {
          hudT = 0;
          const srt = hudDts.slice().sort((a, b) => a - b), med = srt[srt.length >> 1] || 16.7;
          hud.textContent = `fps ${(1000 / med).toFixed(0)}  (median ${med.toFixed(1)} ms)\ndpr ${dpr.toFixed(2)}  tier ${tier}  ${Math.round(innerWidth * innerHeight * dpr * dpr / 1e5) / 10} MP\ncalls ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(1)}k`;
        }
      }
    },
  };
  lineExit(); setTimeout(lineExit, 600);
  document.documentElement.classList.add('webgl');
  measure();
  W.at = performance.now();                                   // the hall is ready: wake it
}

function fail() {
  if (tale) {                                                 // no hall after all: the plan and the list take over
    tale = false; phone = true; document.documentElement.classList.remove('tale');
    for (const el of [outro, viewport, head]) el.style.opacity = '';
    viewport.inert = false; measure();
  }
  no3d = true; document.documentElement.classList.add('no-webgl'); dirty = true; W.at = performance.now(); mountActivity(); }

/* the gate: red smog over molten metal, with sparks (own small WebGL; CSS glow if unavailable) */
if (!isPhone) import('./smog.js').then(m => m.mountSmog($('.gate'))).catch(() => { /* CSS fallback stays */ });
/* the hall's line goes on through the page */
import('./line.js?v=bar').then(m => m.mountLine()).catch(e => console.warn('line', e));
/* the hall multiplied: the picture of what all this is for */
import('./halls.js?v=bar').then(m => m.mountHalls($('#dream'))).catch(() => { /* the headline stands alone */ });
/* the living cable in the perimeter demo, and the moon at the end of the outlook (each keeps its CSS fallback) */
import('./rope.js').then(m => { try { m.mountRope($('.rig')); } catch (e) { console.warn('rope', e); } }).catch(() => {});
const moonHost = $('.moon-host');
if (moonHost && 'IntersectionObserver' in window) {
  // mount only when the outlook comes near: its one-off shader compile never lands during the hall
  const io = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    io.disconnect();
    import('./moon.js').then(m => { try { m.mountMoon(moonHost); } catch (e) { console.warn('moon', e); } }).catch(() => {});
  }, { rootMargin: '1200px 0px' });
  io.observe(moonHost);
}

if (phone) fail();
else boot().catch(err => {
  console.warn('Трёхмерный цех недоступен, включён план', err);
  fail();
});
