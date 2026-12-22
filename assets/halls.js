// Platinum — "a factory that builds factories": the hall the visitor has just walked through, seen from outside, and the
// halls it starts. Each is the same: ten lamps, the seventh red, because a person stays in every one.
// 2D canvas, no libraries. It draws only while it is on screen; the scroll sets how many halls are running.
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
export function mountHalls(section) {
  const cv = document.createElement('canvas'); cv.className = 'halls'; cv.setAttribute('aria-hidden', 'true'); section.querySelector('.dream-lead').after(cv);
  const c = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the halls spread outward from the first one; each is started by its nearest elder
  const halls = [];
  for (let z = 0; z < 9; z++) for (let x = -7; x <= 7; x++) halls.push({ x: x + (z % 2) * 0.5, z, d: Math.hypot((x + (z % 2) * 0.5) * 1.25, z * 1.1) });
  halls.sort((a, b) => a.d - b.d);
  halls.forEach((h, i) => { let best = null, bd = 9e9; for (let j = 0; j < i; j++) { const e = halls[j], q = Math.hypot(e.x - h.x, e.z - h.z); if (q < bd) { bd = q; best = e; } } h.from = best; });
  let W = 0, H = 0, on = false, grown = 0;
  const size = () => { const r = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; cv.width = Math.round(W * k); cv.height = Math.round(H * k); c.setTransform(k, 0, 0, k, 0, 0); };
  // the plain seen from a low flight: x across, z away, y up
  const at = (x, y, z) => { const p = 1 / (1 + z * 0.36), u = Math.max(W * 0.2, 170); return [W / 2 + x * u * p, H * 0.06 + H * 0.74 * p - y * u * p, p]; };
  const HW = 0.36, HD = 0.27, WALL = 0.085;
  const poly = (pts, fill, stroke) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.stroke(); } };
  const ink = (a) => 'rgba(233,238,242,' + clamp(a).toFixed(3) + ')';
  function hall(h, i, born, t) {
    const far = clamp(1.1 - h.z * 0.1), x0 = h.x - HW, x1 = h.x + HW, z0 = h.z - HD, z1 = h.z + HD;
    // the ground plan is drawn first, then the walls rise, then the lamps come on one by one
    const plan = smooth(born / 0.35), rise = smooth((born - 0.25) / 0.35) * WALL, lamps = clamp((born - 0.5) / 0.5) * 10;
    const cx = h.x, k = plan, P = (x, y, z) => at(cx + (x - cx) * k, y, h.z + (z - h.z) * k), p = at(h.x, 0, h.z)[2];
    c.lineWidth = Math.max(0.5, 1.2 * p);
    poly([P(x0, 0, z0), P(x1, 0, z0), P(x1, 0, z1), P(x0, 0, z1)], 'rgb(9 11 13)', rise < 0.002 ? ink(0.5 * far) : null);
    // ten lamps on the floor: two rows of five, the seventh is the person's
    for (let s = 0; s < 10; s++) {
      const on1 = smooth(lamps - s); if (on1 <= 0) continue;
      const red = s === 6, [x, y, q] = at(x0 + (0.1 + 0.2 * (s % 5)) * 2 * HW, 0, z0 + (s < 5 ? 0.3 : 0.74) * 2 * HD), u = Math.max(W * 0.2, 170) * q;
      const R = u * (red ? 0.085 : 0.05), hum = red ? 1 : 0.75 + 0.25 * Math.sin(t * 0.0013 + i * 1.7 + s * 2.3);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, R), col = red ? '255,48,69' : '223,236,248';
      g.addColorStop(0, 'rgba(' + col + ',' + (on1 * hum * far * (red ? 1 : 0.8)).toFixed(3) + ')'); g.addColorStop(0.35, 'rgba(' + col + ',' + (on1 * hum * far * (red ? 0.55 : 0.26)).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + col + ',0)');
      c.save(); c.translate(x, y); c.scale(1, 0.42); c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill(); c.restore();
    }
    if (rise > 0.002) {
      c.lineWidth = Math.max(0.5, 1.1 * p);
      const wall = (a, b, f, e) => poly([P(a[0], 0, a[1]), P(b[0], 0, b[1]), P(b[0], rise, b[1]), P(a[0], rise, a[1])], f, ink(e * far));
      wall([x0, z1], [x1, z1], 'rgba(24,28,32,.55)', 0.26);
      if (h.x > 0.2) wall([x0, z0], [x0, z1], 'rgba(34,39,44,.5)', 0.34); else if (h.x < -0.2) wall([x1, z0], [x1, z1], 'rgba(34,39,44,.5)', 0.34);
      wall([x0, z0], [x1, z0], 'rgba(40,46,52,.42)', 0.62);
    }
  }
  function draw(t) {
    const r = cv.getBoundingClientRect(), goal = still ? 1 : clamp((innerHeight * 0.98 - r.top) / (innerHeight * 0.85));
    grown += (goal - grown) * (still ? 1 : 0.06);
    c.clearRect(0, 0, W, H);
    const n = 0.35 + grown * 0.65 + Math.pow(grown, 2.2) * (halls.length - 1), live = [];
    halls.forEach((h, i) => { const born = i === 0 ? clamp(n) : clamp((n - i) / (1.2 + i * 0.3)); if (born > 0) live.push([h, i, born]); });
    // what one hall sends to the next: a line across the plain
    for (const [h, i, born] of live) if (h.from && born < 0.9) { const a = at(h.from.x, 0, h.from.z), b = at(h.x, 0, h.z), k = smooth(born * 3); c.strokeStyle = ink(0.5 * (1 - born)); c.lineWidth = 1; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k); c.stroke(); }
    live.sort((a, b) => b[0].z - a[0].z || Math.abs(b[0].x) - Math.abs(a[0].x));
    for (const [h, i, born] of live) hall(h, i, born, t);
    if (on && !still) requestAnimationFrame(draw);
  }
  size(); new ResizeObserver(() => { size(); if (still) draw(0); }).observe(cv);
  new IntersectionObserver(es => { const was = on; on = es[es.length - 1].isIntersecting; if (on && !was) requestAnimationFrame(draw); }).observe(cv);
}
