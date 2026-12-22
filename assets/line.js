// Platinum — the line. The one drawn on the hall's floor does not end with the hall: it runs on through the whole page, and
// the order rides it. It passes the four checks, turns red where a person decides, feeds the four industries, goes into the
// company's perimeter by the network cable, starts the next halls, climbs the steps to the Moon and stops at the audit button.
// The route is measured from the layout, so the text is never crossed; the scroll moves the order. No libraries.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountLine() {
  const main = $('#main'), gate = $('#gate'), btn = $('#contact .btn-red'), pathOl = $('.path'), halls = () => $('.halls');
  if (!main || !gate || !btn) return;
  main.classList.add('has-line');
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'line'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<defs><linearGradient id="ln-ink" gradientUnits="userSpaceOnUse" x1="0" x2="0"></linearGradient></defs>';
  const order = document.createElement('i'); order.className = 'line-order'; order.setAttribute('aria-hidden', 'true');
  main.append(svg, order);
  let legs = [], stops = [], keys = [], exitX = 0.574, at = -1, shown = '';
  addEventListener('platinum:exit', e => { exitX = e.detail; layout(); });

  // a polyline with rounded corners
  const draw = (pts, R = 26) => pts.map(([x, y], i) => {
    if (!i) return 'M' + x + ' ' + y;
    const n = pts[i + 1]; if (!n) return 'L' + x + ' ' + y;
    const p = pts[i - 1], a = Math.hypot(x - p[0], y - p[1]), b = Math.hypot(n[0] - x, n[1] - y), r = Math.min(R, a / 2, b / 2);
    if (r < 1) return 'L' + x + ' ' + y;
    return 'L' + (x + (p[0] - x) / a * r) + ' ' + (y + (p[1] - y) / a * r) + 'Q' + x + ' ' + y + ' ' + (x + (n[0] - x) / b * r) + ' ' + (y + (n[1] - y) / b * r);
  }).join('');

  function layout() {
    const o = main.getBoundingClientRect(), W = o.width;
    // offsets, not client rects: a block that is still rising into place is measured where it will stand
    const box = el => { let l = 0, t = 0, e = el; while (e && e !== main) { l += e.offsetLeft; t += e.offsetTop; e = e.offsetParent; } const w = el.offsetWidth, h = el.offsetHeight; return { l, t, r: l + w, b: t + h, x: l + w / 2, y: t + h / 2 }; };
    const g = box(gate), h2 = box($('h2', gate)), pad = Math.max(9, h2.l / 2), L = pad, R = W - pad, wide = W > 900;
    const checks = $$('.gate-checks li').map(box), today = box($('.gate-today')), wl = box($('.where-list')), rigF = box($('.rig-fence')), out = box($('.outside')), proof = box($('.fence-proof')), steps = $$('li', pathOl).map(box), B = box(btn), pl = box(pathOl).l + 7.5, H = halls() && box(halls());
    const cx = checks[0].l + 4.5, top = g.t + 118, x0 = Math.abs(W * exitX - cx) < 70 ? cx : W * exitX, redY = today.t - 22, plan = [];
    if (wide) {
      plan.push({ p: [[x0, top], [x0, checks[0].t - 62], [cx, checks[0].t - 62], [cx, redY], [today.l + 1, redY], [today.l + 1, today.b], [today.l + 1, today.b + 34], [L, today.b + 34], [L, wl.t], [R, wl.t], [R, out.y], [out.r + 10, out.y]] });
      plan.push({ p: [[rigF.l - 2, rigF.y], [L, rigF.y], [L, proof.t], [R, proof.t], [R, H ? H.t + (H.b - H.t) * 0.95 : steps[0].t - 60], [W / 2, H ? H.t + (H.b - H.t) * 0.95 : steps[0].t - 60]] });
      plan.push({ p: [[W / 2, H ? H.t + (H.b - H.t) * 0.95 : steps[0].t - 60], [pl, H ? H.t + (H.b - H.t) * 0.95 : steps[0].t - 60], [pl, steps[steps.length - 1].t - 36]] });                     // down to the Moon's edge
    } else {
      plan.push({ p: [[L, top], [L, H ? H.t + 10 : steps[0].t - 40], [L, steps[0].t - 24], [pl, steps[0].t - 24], [pl, steps[steps.length - 1].t - 18]] });
    }
    const moonB = steps[steps.length - 1].b + (wide ? 34 : 24);
    plan.push({ p: [[pl, moonB], [pl, moonB + 30], [L, moonB + 30], [L, B.y], [B.l - 2, B.y]] });

    svg.setAttribute('width', W); svg.setAttribute('height', o.height); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + o.height);
    legs.forEach(l => { l.dim.remove(); l.lit.remove(); });
    legs = plan.map(({ p }) => {
      const mk = c => { const e = document.createElementNS(NS, 'path'); e.setAttribute('class', c); e.setAttribute('d', draw(p)); svg.append(e); return e; };
      const dim = mk('ln-dim'), lit = mk('ln-lit'), len = lit.getTotalLength(); lit.style.strokeDasharray = len + ' ' + (len + 10); lit.style.strokeDashoffset = len;
      return { dim, lit, len, p };
    });
    // which place on the line belongs to which place of the page: level runs take a share of the scroll too, and at both ends
    // of every leg the order is where the eye is
    keys = [];
    legs.forEach((l, k) => {
      const N = Math.max(8, Math.ceil(l.len / 24)), raw = []; let c = 0, prev = l.lit.getPointAtLength(0);
      for (let i = 0; i <= N; i++) { const q = l.lit.getPointAtLength(l.len * i / N); c += Math.abs(q.y - prev.y) + 0.24 * Math.abs(q.x - prev.x); raw.push([c, l.len * i / N, q.x, q.y]); prev = q; }
      const y0 = l.p[0][1], y1 = l.p[l.p.length - 1][1], end = k === legs.length - 1 ? y1 : Math.max(y1, y0 + 60);
      for (const [q, s, x, y] of raw) keys.push([y0 + (end - y0) * q / (c || 1), k, s, x, y]);
    });
    for (let i = 1; i < keys.length; i++) if (keys[i][0] <= keys[i - 1][0]) keys[i][0] = keys[i - 1][0] + 0.01;
    // what wakes as the order goes by: the nearest place on the line to each thing
    const near = (el, x, y, cls = 'on') => { let b = 0, d = 1e9; keys.forEach(([key, , , kx, ky]) => { const q = Math.abs(kx - x) + Math.abs(ky - y) * 1.5; if (q < d) { d = q; b = key; } }); return { el, key: b, cls }; };
    stops = [
      ...$$('.gate-checks li').map((el, i) => near(el, wide ? cx : L, checks[i].t + 22)),
      near($('.gate-today'), wide ? today.l : L, today.t),
      ...$$('.where-list li').map(el => { const q = box(el); return near(el, wide ? q.l + 22 : L, q.t); }),
      near($('.rig'), wide ? out.r : L, out.y),
      ...$$('.fence-proof li').map(el => { const q = box(el); return near(el, wide ? q.l + 10 : L, q.t); }),
      ...$$('li', pathOl).map((el, i) => near(el, pl, steps[i].t + (i === steps.length - 1 ? -30 : 34))),
      { el: btn, key: keys[keys.length - 1][0] - 4, cls: 'arrived' },
    ];
    const red = wide ? [redY, today.b + 34] : [today.t, today.b];
    // the ink: the hall's grey at the start, red along the person's decision, light everywhere else
    const ink = $('#ln-ink', svg), h = o.height; ink.setAttribute('y1', 0); ink.setAttribute('y2', h);
    ink.innerHTML = [[top, '#dfe7ee', 0], [top + 70, '#dfe7ee', 1], [red[0] - 60, '#dfe7ee', 1], [red[0] - 4, '#ff3148', 1], [red[1] + 10, '#ff3148', 1], [red[1] + 150, '#dfe7ee', 1]].map(([y, c, a]) => '<stop offset="' + (y / h).toFixed(5) + '" stop-color="' + c + '" stop-opacity="' + a + '"/>').join('');
    layout.red = red; at = -1; dirty = true;
  }

  let dirty = true, on = false;
  function place(v) {
    let i = 0, j = keys.length - 1; while (j - i > 1) { const m = (i + j) >> 1; if (keys[m][0] <= v) i = m; else j = m; }
    const a = keys[i], b = keys[j], f = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0] || 1))), same = a[1] === b[1];
    const x = same ? a[3] + (b[3] - a[3]) * f : a[3], y = same ? a[4] + (b[4] - a[4]) * f : a[4], s = same ? a[2] + (b[2] - a[2]) * f : a[2];
    legs.forEach((l, k) => { l.lit.style.strokeDashoffset = k < a[1] ? 0 : k > a[1] ? l.len : l.len - s; });
    order.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) translate(-50%,-50%)';
    const st = (v <= keys[0][0] ? 'off' : !same ? 'in' : y > layout.red[0] - 2 && y < layout.red[1] ? 'red' : v >= keys[keys.length - 1][0] - 2 ? 'done' : '');
    if (st !== shown) { order.dataset.is = st; shown = st; }
    for (const s of stops) s.el.classList.toggle(s.cls, v >= s.key);
  }
  function frame() {
    if (!on) return;
    requestAnimationFrame(frame);
    const r = main.getBoundingClientRect(), last = keys[keys.length - 1][0], floor = document.documentElement.scrollHeight - innerHeight - scrollY;
    // the order keeps to the middle of the window; at the very end of the page it always gets to the button
    let want = innerHeight * 0.6 - r.top; if (floor < innerHeight * 0.35) want += (last - want) * (1 - Math.max(0, floor) / (innerHeight * 0.35)) * (want < last ? 1 : 0);
    want = Math.min(last, Math.max(keys[0][0], want));
    const next = at < 0 || still || Math.abs(want - at) > innerHeight * 1.5 ? want : at + (want - at) * 0.13;
    if (Math.abs(next - at) > 0.05 || dirty) { at = next; dirty = false; place(at); }
  }

  layout();
  let t = 0; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(layout, 60); }).observe(main);
  document.fonts?.ready?.then(layout);
  new IntersectionObserver(es => { const was = on; on = es.some(e => e.isIntersecting) || (on && scrollY > gate.offsetTop - innerHeight); if (on && !was) requestAnimationFrame(frame); }, { rootMargin: '100% 0px' }).observe(gate);
  addEventListener('scroll', () => { const want = scrollY > gate.getBoundingClientRect().top + scrollY - innerHeight * 1.5; if (want !== on) { on = want; if (on) requestAnimationFrame(frame); } }, { passive: true });

  /* the words arrive with the order: everything below the hall rises into place once, as it comes into view */
  if (!still) {
    const items = $$('#gate h2, .gate-lead, .gate-checks-title, .gate-checks li, .gate-today, #where h2, .where-lead, .where-list li, .fence-head > *, .rig, .rig-controls, .plate, .fence-proof li, .dream-big, .dream-lead, .path li, .contact-main > *, .contact-join');
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -9% 0px' });
    items.forEach(el => { const sib = [...el.parentElement.children].indexOf(el); el.classList.add('rv'); el.style.setProperty('--rv', el.matches('.where-list li, .fence-proof li') ? sib * 90 + 'ms' : '0ms'); io.observe(el); });
  }
}
