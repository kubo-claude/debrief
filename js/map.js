// Track map as SVG text. The outline comes from the team's file; without it corners are a plain grid.

function project(cl) {
  const mean = cl.lat.reduce((a, b) => a + b, 0) / cl.lat.length;
  const k = Math.cos((mean * Math.PI) / 180);
  return cl.lat.map((la, i) => [cl.lon[i] * k, -la]);
}

const box = (pts) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, w: x1 - x0 || 1e-9, h: y1 - y0 || 1e-9 };
};

/** Points of the outline and corners inside a w × h picture; turned by 90° when that fits clearly better. */
export function layout(def, w, h, pad, r) {
  const cl = def.centerline;
  if (!cl || !def.corners.every((c) => c.frac !== undefined)) return null;
  let pts = project(cl);
  const scaleOf = (b) => Math.min((w - 2 * pad) / b.w, (h - 2 * pad) / b.h);
  const turned = pts.map(([x, y]) => [y, -x]);
  if (scaleOf(box(turned)) > scaleOf(box(pts)) * 1.25) pts = turned;
  const b = box(pts);
  const s = scaleOf(b);
  const line = pts.map(([x, y]) => [(w - s * b.w) / 2 + (x - b.x0) * s, (h - s * b.h) / 2 + (y - b.y0) * s]);
  const corners = def.corners.map((c) => {
    let best = 0;
    for (let i = 1; i < cl.frac.length; i++) if (Math.abs(cl.frac[i] - c.frac) < Math.abs(cl.frac[best] - c.frac)) best = i;
    return { number: c.number, x: line[best][0], y: line[best][1] };
  });
  // corners of a chicane would cover each other: push them apart until they only touch
  for (let round = 0; round < 40; round++) {
    for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++) {
      const [p, q] = [corners[i], corners[j]];
      const dx = q.x - p.x; const dy = q.y - p.y; const d = Math.hypot(dx, dy);
      if (d >= 2 * r) continue;
      const [ux, uy] = d > 0.01 ? [dx / d, dy / d] : [1, 0];
      const m = (2 * r - d) / 2 + 0.05;
      p.x -= ux * m; p.y -= uy * m; q.x += ux * m; q.y += uy * m;
    }
  }
  return { line, corners };
}

const f = (v) => v.toFixed(1);

export function mapHtml(def, { w, h, r = 15, pad = 34, current = null, filled = [], tap = false }) {
  const state = (n) => (n === current ? 'cur' : filled.includes(n) ? 'done' : '');
  const say = (n) => `Corner ${n}${n === current ? ', current' : ''}${filled.includes(n) ? ', filled' : ''}`;
  const l = layout(def, w, h, pad, r);
  if (!l) {
    return `<div class="grid-map">${def.corners.map((c) => (tap
      ? `<button type="button" class="dot ${state(c.number)}" data-corner="${c.number}" aria-label="${say(c.number)}">${c.number}</button>`
      : `<span class="dot">${c.number}</span>`)).join('')}</div>`;
  }
  const d = `M${l.line.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
  const order = [...l.corners].sort((a, b) => (a.number === current) - (b.number === current));
  return `<svg class="map" viewBox="0 0 ${w} ${h}" ${tap ? 'data-tap' : 'aria-hidden="true"'}>
    <path class="road" d="${d}"/><path class="mid" d="${d}"/>
    ${order.map((c) => {
    const rr = c.number === current ? r + 5 : r;
    return `<g class="dot ${state(c.number)}" ${tap ? `role="button" tabindex="0" aria-label="${say(c.number)}"` : ''} data-corner="${c.number}" data-x="${f(c.x)}" data-y="${f(c.y)}">
      <circle cx="${f(c.x)}" cy="${f(c.y)}" r="${rr}"/><text x="${f(c.x)}" y="${f(c.y + r * 0.36)}" font-size="${r}">${c.number}</text></g>`;
  }).join('')}</svg>`;
}

/** Corner nearest to a tap, so that small circles are easy to hit. */
export function cornerAt(svg, clientX, clientY) {
  const m = svg.getScreenCTM();
  if (!m) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  let best = null;
  let dist = Infinity;
  for (const g of svg.querySelectorAll('[data-corner]')) {
    const d = Math.hypot(g.dataset.x - p.x, g.dataset.y - p.y);
    if (d < dist) { dist = d; best = Number(g.dataset.corner); }
  }
  return dist < 45 ? best : null;
}
