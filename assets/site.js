// Platinum — shared page chrome for every page: language, the control strip (tabs + light meter).
// No network calls. Pages without the 3D hall load only this module.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};

const root = document.documentElement;
const TITLES = { ru: root.dataset.titleRu || document.title, en: root.dataset.titleEn || document.title };

/* ───────── language ───────── */
export function setLang(lang) {
  root.dataset.lang = lang;
  root.lang = lang;
  document.title = TITLES[lang];
  $$('[data-label-ru]').forEach(el => el.setAttribute('aria-label', el.dataset[lang === 'en' ? 'labelEn' : 'labelRu']));
  store.set('platinum-lang', lang);
  dispatchEvent(new CustomEvent('platinum:lang', { detail: lang }));
}
$('.lang')?.addEventListener('click', () => setLang(root.dataset.lang === 'ru' ? 'en' : 'ru'));
if (store.get('platinum-lang') === 'en') setLang('en');

/* ───────── the control strip ───────── */
const top = $('.top');
const meter = $('.meter');
const cells = meter ? $$('.meter-cells i', meter) : [];
const reading = meter ? $('.meter-val', meter) : null;
let lastMeter = -1;

/** The light meter: v = 0…1. One cell for each operation. */
export function setMeter(v) {
  if (!meter) return;
  const q = Math.round(clamp(v) * 100);
  if (q === lastMeter) return;
  lastMeter = q;
  const on = (q / 100) * cells.length;
  cells.forEach((c, k) => { c.style.opacity = String(Math.max(0.16, clamp(on - (meter.dataset.mode === 'static' ? k : cells.length - 1 - k)))); });
  if (reading && meter.dataset.mode !== 'static') reading.textContent = q + ' %';
}

let lastTone = -1;
/** Header colours: 0 = over light ground (ink), 1 = over dark ground (white). No blend modes: they cost a compositor pass per frame. */
export function setHeaderTone(k) {
  const q = Math.round(clamp(k) * 40) / 40;
  if (q === lastTone || !top) return;
  lastTone = q;
  top.style.setProperty('--top-k', q.toFixed(3));
}

// pages other than the hall carry a static reading in the markup: data-v (0…1)
if (meter && meter.dataset.v) {
  meter.dataset.mode = 'static';
  setMeter(parseFloat(meter.dataset.v));
}

/* ───────── the capacity calculator: a segmented switch that swaps one number ───────── */
$$('[data-calc]').forEach(box => {
  const out = $('.calc-n', box), btns = $$('.seg button', box);
  const show = b => {
    btns.forEach(x => { const on = x === b; x.setAttribute('aria-checked', String(on)); x.tabIndex = on ? 0 : -1; });
    const ru = document.createElement('span'), en = document.createElement('span');
    ru.lang = 'ru'; en.lang = 'en';
    ru.textContent = b.dataset.nRu.replace(/ /g, ' '); en.textContent = b.dataset.nEn.replace(/ /g, ' ');
    out.replaceChildren(ru, en);
    out.animate?.([{ opacity: 0.15, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
  };
  btns.forEach((b, k) => {
    b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1;
    b.addEventListener('click', () => show(b));
    b.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const n = btns[(k + d + btns.length) % btns.length]; n.focus(); show(n);
    });
  });
});
