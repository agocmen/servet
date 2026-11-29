/* Bağımlılıksız, hafif SVG grafikler (çizgi + yatay çubuk) ve ortak tooltip. */
const Charts = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const tip = () => document.getElementById("tooltip");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function showTip(html, x, y) {
    const t = tip(); t.innerHTML = html; t.hidden = false;
    const r = t.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    t.style.left = Math.max(8, left) + "px"; t.style.top = Math.max(8, top) + "px";
  }
  const hideTip = () => { tip().hidden = true; };

  function el(name, attrs = {}, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function niceTicks(min, max, count = 4) {
    if (min === max) { max = min + 1; min = Math.max(0, min - 1); }
    const span = max - min, step0 = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || mag * 10;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    return ticks;
  }

  /* series: [{name, color:'var(--series-1)', dashed, points:[{x:'YYYY-MM-DD', y}]}] */
  function line(container, series, { format = Fmt.tl } = {}) {
    container.innerHTML = "";
    const all = series.flatMap((s) => s.points);
    if (all.length < 2) {
      container.innerHTML = `<div class="empty small">Grafik için en az iki günlük veri gerekir. Uygulama her gün otomatik bir anlık görüntü kaydeder.</div>`;
      return;
    }
    if (series.length > 1) {
      container.insertAdjacentHTML("beforeend", `<div class="legend">${series.map((s) =>
        `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>`);
    }
    const W = 560, H = 220, P = { l: 56, r: 12, t: 10, b: 24 };
    const wrap = document.createElement("div"); wrap.className = "chart"; container.appendChild(wrap);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Tarihsel portföy değeri grafiği" }, wrap);
    const xs = [...new Set(all.map((p) => p.x))].sort();
    const t0 = new Date(xs[0]).getTime(), t1 = new Date(xs[xs.length - 1]).getTime();
    const ys = all.map((p) => p.y);
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const X = (d) => P.l + ((new Date(d).getTime() - t0) / Math.max(t1 - t0, 1)) * (W - P.l - P.r);
    const Y = (v) => H - P.b - ((v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);

    for (const t of ticks) {
      el("line", { x1: P.l, x2: W - P.r, y1: Y(t), y2: Y(t), stroke: "var(--grid)", "stroke-width": 1 }, svg);
      el("text", { x: P.l - 8, y: Y(t) + 4, "text-anchor": "end" }, svg).textContent = Fmt.compact(t);
    }
    el("line", { x1: P.l, x2: W - P.r, y1: H - P.b, y2: H - P.b, stroke: "var(--axis)" }, svg);
    // Uçlar her zaman; aradakiler yalnızca komşusuna yeterince uzaksa (etiket çakışmasın)
    const cand = xs.length <= 4 ? xs.map((_, i) => i) : [0, Math.floor((xs.length - 1) / 2), xs.length - 1];
    const labelIdx = [];
    for (const i of cand) {
      const tooCloseToEnd = i !== xs.length - 1 && i !== 0 && X(xs[xs.length - 1]) - X(xs[i]) < 70;
      if (tooCloseToEnd || (labelIdx.length && X(xs[i]) - X(xs[labelIdx[labelIdx.length - 1]]) < 70)) continue;
      labelIdx.push(i);
    }
    if (!labelIdx.includes(xs.length - 1)) { if (labelIdx.length > 1 && X(xs[xs.length - 1]) - X(xs[labelIdx[labelIdx.length - 1]]) < 70) labelIdx.pop(); labelIdx.push(xs.length - 1); }
    for (const i of labelIdx) {
      el("text", { x: X(xs[i]), y: H - 6, "text-anchor": i === 0 ? "start" : i === xs.length - 1 ? "end" : "middle" }, svg)
        .textContent = new Date(xs[i]).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
    }
    for (const s of series) {
      if (s.points.length < 1) continue;
      const d = s.points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
      el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": s.dashed ? "5 4" : "" }, svg);
    }
    // crosshair + tooltip
    const cross = el("line", { y1: P.t, y2: H - P.b, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" }, svg);
    const dots = series.map((s) => el("circle", { r: 4.5, fill: s.color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = el("rect", { x: P.l, y: P.t, width: W - P.l - P.r, height: H - P.t - P.b, fill: "transparent" }, svg);
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W;
      let best = xs[0];
      for (const x of xs) if (Math.abs(X(x) - px) < Math.abs(X(best) - px)) best = x;
      cross.setAttribute("x1", X(best)); cross.setAttribute("x2", X(best)); cross.setAttribute("visibility", "visible");
      let html = `<div class="muted">${Fmt.date(best)}</div>`;
      series.forEach((s, i) => {
        const p = s.points.find((q) => q.x === best);
        if (!p) { dots[i].setAttribute("visibility", "hidden"); return; }
        dots[i].setAttribute("cx", X(p.x)); dots[i].setAttribute("cy", Y(p.y)); dots[i].setAttribute("visibility", "visible");
        html += `<div><span style="color:${s.color}">●</span> ${esc(s.name)}: <b>${format(p.y)}</b></div>`;
      });
      showTip(html, ev.clientX, ev.clientY);
    };
    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); hideTip(); });
  }

  /* items: [{label, value, sub}] — tek renk, büyüklük sıralı yatay çubuklar */
  function bars(container, items, total) {
    container.innerHTML = "";
    if (!items.length) { container.innerHTML = `<div class="empty small">Varlık eklendiğinde dağılım burada görünür.</div>`; return; }
    const max = Math.max(...items.map((i) => i.value));
    const box = document.createElement("div"); box.className = "bars";
    for (const it of items) {
      const row = document.createElement("div"); row.className = "bar-row";
      const share = total > 0 ? it.value / total : 0;
      row.innerHTML = `<span class="lbl">${esc(it.label)}</span>
        <div class="track"><div class="fill" style="width:${(it.value / max) * 100}%"></div></div>
        <span class="num">${Fmt.pctPlain(share)}</span>`;
      row.addEventListener("pointermove", (ev) => showTip(`<b>${esc(it.label)}</b><div>${Fmt.tl(it.value)} · ${Fmt.pctPlain(share)}</div>${it.sub ? `<div class="muted">${esc(it.sub)}</div>` : ""}`, ev.clientX, ev.clientY));
      row.addEventListener("pointerleave", hideTip);
      box.appendChild(row);
    }
    container.appendChild(box);
  }

  return { line, bars, hideTip, esc };
})();
