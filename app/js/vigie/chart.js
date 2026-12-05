// Vigie — graphiques SVG sans dépendance : courbes avec réticule + info-bulle, légende, vue tableau.
// Couleurs : palette catégorielle de référence (ordre fixe) passée par l'appelant (VG_COLORS).
export const VG_COLORS = { s1: '#2a78d6', s2: '#eb6834', s3: '#1baf7a', ink: 'var(--ink, #0b0b0b)' };
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

function niceTicks(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = []; for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * lineChart(container, { x: [labels], series: [{ name, color, values, dash }], fmt, xfmt, height, title })
 * Les valeurs null créent une interruption (jamais remplacées par zéro).
 */
export function lineChart(container, { x, series, fmt = (v) => v.toLocaleString('fr-FR'), xfmt = (d) => d, height = 220, tableLabel = 'Voir les données' }) {
  container.classList.add('vg-chart');
  container.replaceChildren();
  if (series.length > 1) {
    const lg = document.createElement('div'); lg.className = 'vg-legend';
    for (const s of series) { const span = document.createElement('span'); const i = document.createElement('i'); i.style.borderTopColor = s.color; if (s.dash) i.className = 'dash'; span.append(i, s.name); lg.append(span); }
    container.append(lg);
  }
  const W = Math.max(300, Math.round(container.getBoundingClientRect().width || 640)), H = height, L = 56, R = 12, T = 8, B = 24;
  const all = series.flatMap((s) => s.values).filter((v) => v != null && Number.isFinite(v));
  if (!all.length || x.length < 2) { const p = document.createElement('p'); p.className = 'vg-muted'; p.textContent = 'Données indisponibles pour ce graphique.'; container.append(p); return; }
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const y0 = ticks[0], y1 = ticks.at(-1);
  const sx = (i) => L + (i / (x.length - 1)) * (W - L - R);
  const sy = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': series.map((s) => s.name).join(', ') });
  for (const t of ticks) { svg.append(el('line', { x1: L, x2: W - R, y1: sy(t), y2: sy(t), class: 'vg-grid' })); const tx = el('text', { x: L - 6, y: sy(t) + 4, 'text-anchor': 'end' }); tx.textContent = fmt(t); svg.append(tx); }
  svg.append(el('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'vg-axis' }));
  const xt = [0, Math.floor((x.length - 1) / 2), x.length - 1];
  xt.forEach((i, k) => { const tx = el('text', { x: sx(i), y: H - 6, 'text-anchor': k === 0 ? 'start' : k === 2 ? 'end' : 'middle' }); tx.textContent = xfmt(x[i]); svg.append(tx); });
  for (const s of series) {
    let d = '', pen = false;
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`; pen = true; });
    const path = el('path', { d, class: 'vg-line', stroke: s.color }); if (s.dash) path.setAttribute('stroke-dasharray', '6 4');
    svg.append(path);
  }
  const cross = el('line', { y1: T, y2: H - B, class: 'vg-cross', visibility: 'hidden' });
  const dots = series.map((s) => { const c = el('circle', { r: 4, fill: s.color, stroke: 'var(--surface, #fff)', 'stroke-width': 2, visibility: 'hidden' }); svg.append(c); return c; });
  svg.append(cross);
  const hit = el('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' }); svg.append(hit);
  container.append(svg);
  const tip = document.createElement('div'); tip.className = 'vg-tip'; tip.hidden = true; container.append(tip);
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(x.length - 1, Math.round(((px - L) / (W - L - R)) * (x.length - 1))));
    cross.setAttribute('x1', sx(i)); cross.setAttribute('x2', sx(i)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(); const h = document.createElement('div'); h.style.fontWeight = '600'; h.textContent = xfmt(x[i]); tip.append(h);
    series.forEach((s, k) => { const v = s.values[i]; const line = document.createElement('div'); line.textContent = `${s.name} : ${v == null ? 'indisponible' : fmt(v)}`; tip.append(line);
      if (v != null) { dots[k].setAttribute('cx', sx(i)); dots[k].setAttribute('cy', sy(v)); dots[k].setAttribute('visibility', 'visible'); } else dots[k].setAttribute('visibility', 'hidden'); });
    tip.hidden = false;
    const left = (sx(i) / W) * r.width; tip.style.left = Math.min(Math.max(0, left - 70), r.width - 160) + 'px'; tip.style.top = '24px';
  };
  hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); });
  // Vue tableau (accessibilité)
  const det = document.createElement('details'); const sum = document.createElement('summary'); sum.textContent = tableLabel; det.append(sum);
  det.addEventListener('toggle', () => {
    if (!det.open || det.querySelector('table')) return;
    const wrap = document.createElement('div'); wrap.className = 'vg-scroll'; const t = document.createElement('table'); t.className = 'tbl';
    const hr = t.insertRow(); [''].concat(series.map((s) => s.name)).forEach((n) => { const th = document.createElement('th'); th.textContent = n || 'Date'; hr.append(th); });
    const step = Math.max(1, Math.ceil(x.length / 60));
    for (let i = x.length - 1; i >= 0; i -= step) { const tr = t.insertRow(); tr.insertCell().textContent = xfmt(x[i]); series.forEach((s) => { const c = tr.insertCell(); c.className = 'num'; c.textContent = s.values[i] == null ? 'indisponible' : fmt(s.values[i]); }); }
    wrap.append(t); det.append(wrap);
  });
  container.append(det);
}

/** Barres horizontales de répartition avec repère de limite (en %). */
export function allocationBars(container, rows, { limitPct = null } = {}) {
  container.replaceChildren();
  for (const r of rows) {
    const line = document.createElement('div'); line.className = 'vg-barrow';
    const name = document.createElement('span'); name.style.width = '92px'; name.style.fontSize = '13px'; name.textContent = r.label;
    const track = document.createElement('div'); track.className = 'vg-track'; track.style.position = 'relative';
    const bar = document.createElement('div'); bar.className = 'vg-bar' + (r.cash ? ' cash' : ''); bar.style.width = Math.max(0, Math.min(100, r.pct ?? 0)) + '%';
    bar.title = `${r.label} : ${r.pct ?? 'indisponible'} %`;
    track.append(bar);
    if (limitPct && !r.cash) { const m = document.createElement('div'); Object.assign(m.style, { position: 'absolute', top: '-3px', bottom: '-3px', left: limitPct + '%', borderLeft: '2px dashed var(--crit)' }); m.title = `Limite par ligne ${limitPct} %`; track.append(m); }
    const val = document.createElement('span'); val.style.width = '62px'; val.style.textAlign = 'right'; val.style.fontSize = '13px'; val.style.fontVariantNumeric = 'tabular-nums'; val.textContent = r.pct == null ? 'n/d' : r.pct.toLocaleString('fr-FR') + ' %';
    line.append(name, track, val); container.append(line);
  }
}
