"use strict";
const $ = id => document.getElementById(id);
const DAY = 864e5;
let D = null;                       // toutes les données du serveur
const state = { range: 90, sport: "", query: "", limit: 40, plan: "next", race: "p10k" };

// ---------- outils ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e[k] = v;
    else if (k === "class") e.className = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
}
const NS = "http://www.w3.org/2000/svg";
function s(tag, props, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props || {})) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
const css = name => `var(--${name})`;
const time = d => Date.parse(d + "T12:00:00");
const iso = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fr = (n, k = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: k, maximumFractionDigits: k });
const fdate = (d, o = { day: "numeric", month: "short" }) => new Date(time(d)).toLocaleDateString("fr-FR", o);
const long = { weekday: "long", day: "numeric", month: "long" };
const km = (m, k = 1) => m ? fr(m / 1000, k) + " km" : "–";
function hms(x) {
  x = Math.round(x || 0);
  const a = Math.floor(x / 3600), b = Math.floor(x % 3600 / 60), c = String(x % 60).padStart(2, "0");
  return a ? `${a}:${String(b).padStart(2, "0")}:${c}` : `${b}:${c}`;
}
const hm = x => `${Math.floor(x / 3600)} h ${String(Math.floor(x % 3600 / 60)).padStart(2, "0")}`;
const isRun = a => (a.type || "").includes("running");
const pace = a => isRun(a) && a.distance > 100 ? hms(a.duration / a.distance * 1000) : null;
const monday = d => { const t = new Date(time(d)); return iso(time(d) - ((t.getDay() + 6) % 7) * DAY); };
const add = (d, n) => iso(time(d) + n * DAY);
const SPORTS = { running: "Course", trail_running: "Trail", track_running: "Piste", treadmill_running: "Tapis", cycling: "Vélo", road_biking: "Vélo route",
  hiking: "Randonnée", walking: "Marche", lap_swimming: "Natation", open_water_swimming: "Eau libre", strength_training: "Musculation", soccer: "Football",
  indoor_cycling: "Vélo intérieur", other: "Autre", tennis: "Tennis", tennis_v2: "Tennis", volleyball: "Volley", kayaking_v2: "Kayak", kayaking: "Kayak" };
const sport = t => SPORTS[t] || (t || "Autre").replace(/_v2$/, "").replaceAll("_", " ");
const STATE = { ok: ["Fait", "good", "✓"], autre: ["Fait autrement", "warning", "~"], plus: ["Hors programme", "blue", "+"], non: ["Non fait", "critical", "✕"] };
const KIND = { rest: "Repos", easy: "Facile", key: "Qualité", long: "Longue", race: "Course" };
const tag = st => STATE[st] && h("span", { class: "tag" }, h("span", { style: `color:${css(STATE[st][1])};font-weight:700` }, STATE[st][2]), STATE[st][0]);
const card = (span, title, sub, ...body) => h("section", { class: "card " + span },
  title && h("div", { class: "cardhead" }, h("div", {}, h("h2", {}, title), sub && h("p", { class: "sub" }, sub))), ...body);
const stat = (value, unit, label) => h("div", { class: "stat" }, h("b", {}, value ?? "–", unit && value != null && h("small", {}, " " + unit)), h("span", {}, label));

async function post(path, body) {
  const r = await fetch("/api/" + path, { method: "POST", headers: { "X-Coach": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error);
  return json;
}

// ---------- éléments d'interface ----------
const ICONS = {
  "": "M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10",
  seances: "M13 3 5 13h6l-1 8 9-11h-6z",
  plan: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  forme: "M3 12h4l3-7 4 14 3-7h4",
  carnet: "M6 3h13v18H6zM6 3v18M10 8h6M10 12h6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
};
function icon(name) {
  const svg = s("svg", { viewBox: "0 0 24 24", class: "ico", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
  svg.append(s("path", { d: ICONS[name] }));
  return svg;
}
const segmented = (options, value, pick) => h("div", { class: "seg" }, options.map(([k, t]) => h("button", { class: value === k && "on", "aria-pressed": String(value === k), onclick: () => pick(k) }, t)));

// ---------- graphes ----------
function tip(e, text) {
  const t = $("tip");
  if (!text) return void (t.hidden = true);
  t.textContent = text;
  t.hidden = false;
  t.style.left = Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 8) + "px";
  t.style.top = Math.max(8, e.clientY - t.offsetHeight - 12) + "px";
}
function ticks(lo, hi, n, steps) {
  const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw));
  const step = steps ? steps.find(x => x >= raw) || steps.at(-1) : [1, 2, 5, 10].map(x => x * p).find(x => x >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
const TIME_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];

/* Courbe. series: [{name, color, data: [[x, y]], area}] ; x en ms ou en mètres. */
function line(series, o = {}) {
  const box = h("div", {}), H = o.height || 190;
  const draw = () => {
    const W = box.clientWidth || 600, L = 46, R = 14, T = 12, B = 24;
    const all = series.flatMap(q => q.data), ys = all.map(p => p[1]).filter(v => v != null);
    if (ys.length < 2) return box.replaceChildren(h("p", { class: "muted" }, "Pas assez de données sur cette période."));
    const xs = all.map(p => p[0]), x0 = o.x0 ?? Math.min(...xs), x1 = o.x1 ?? Math.max(...xs);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = (hi - lo) * .12 || 1;
    lo -= pad; hi += pad;
    if (o.min != null) lo = Math.max(o.min, lo);
    const X = v => L + (v - x0) / (x1 - x0 || 1) * (W - L - R);
    const Y = v => { const k = (v - lo) / (hi - lo); return o.invert ? T + k * (H - T - B) : H - B - k * (H - T - B); };
    const fmt = o.fmt || (v => fr(v)), svg = s("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.label || series[0].name });
    for (const v of ticks(lo, hi, 4, o.time && TIME_STEPS)) {
      svg.append(s("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: "gridline" }), s("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }, (o.axis || fmt)(v)));
    }
    if (o.xfmt) for (const v of ticks(x0, x1, W / 110)) svg.append(s("text", { x: X(v), y: H - 6, "text-anchor": "middle" }, o.xfmt(v)));
    else {
      const n = Math.max(2, Math.floor(W / 110));
      for (let i = 0; i <= n; i++) {
        const v = x0 + (x1 - x0) * i / n;
        svg.append(s("text", { x: X(v), y: H - 6, "text-anchor": i ? i === n ? "end" : "middle" : "start" },
          new Date(v).toLocaleDateString("fr-FR", x1 - x0 > 200 * DAY ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" })));
      }
    }
    for (const q of series) {
      const parts = [], run = q.data.filter(p => p[1] != null);
      run.forEach((p, i) => i && !(o.gap && p[0] - run[i - 1][0] > o.gap) ? parts.at(-1).push(p) : parts.push([p]));
      const path = part => part.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
      const d = parts.map(path).join("");
      if (q.area) for (const part of parts) svg.append(s("path", { d: path(part) + `L${X(part.at(-1)[0])} ${H - B}L${X(part[0][0])} ${H - B}Z`, fill: css(q.color), opacity: .1 }));
      svg.append(s("path", { d, fill: "none", stroke: css(q.color), "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      if (o.end !== false && run.length) svg.append(s("circle", { cx: X(run.at(-1)[0]), cy: Y(run.at(-1)[1]), r: 4, fill: css(q.color), stroke: css("surface"), "stroke-width": 2 }));
    }
    const cross = s("line", { y1: T, y2: H - B, stroke: css("muted"), "stroke-width": 1, visibility: "hidden" });
    const marks = series.map(q => s("circle", { r: 4, fill: css(q.color), stroke: css("surface"), "stroke-width": 2, visibility: "hidden" }));
    const hit = s("rect", { x: L, y: 0, width: Math.max(1, W - L - R), height: H, fill: "transparent" });
    hit.onpointermove = e => {
      const at = x0 + (e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * (x1 - x0);
      const near = series.map(q => q.data.reduce((b, p) => p[1] != null && (!b || Math.abs(p[0] - at) < Math.abs(b[0] - at)) ? p : b, null));
      const lead = near.filter(Boolean).reduce((a, b) => Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a);
      cross.setAttribute("x1", X(lead[0])); cross.setAttribute("x2", X(lead[0])); cross.setAttribute("visibility", "visible");
      const lines = [o.xtip ? o.xtip(lead[0]) : new Date(lead[0]).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })];
      near.forEach((p, i) => {
        const same = p && Math.abs(p[0] - lead[0]) < (x1 - x0) / 60 + 1;
        marks[i].setAttribute("visibility", same ? "visible" : "hidden");
        if (!same) return;
        marks[i].setAttribute("cx", X(p[0])); marks[i].setAttribute("cy", Y(p[1]));
        lines.push(`${series[i].name} : ${fmt(p[1])}`);
      });
      tip(e, lines.join("\n"));
    };
    hit.onpointerleave = () => { tip(); cross.setAttribute("visibility", "hidden"); marks.forEach(m => m.setAttribute("visibility", "hidden")); };
    svg.append(cross, ...marks, hit);
    box.replaceChildren(svg);
  };
  new ResizeObserver(draw).observe(box);
  return box;
}

/* Barres. data: [{label, value, target, tip, now}] */
function bars(data, o = {}) {
  const box = h("div", {}), H = o.height || 210;
  const draw = () => {
    const W = box.clientWidth || 600, L = 34, R = 4, T = 22, B = 24;
    const top = Math.max(1, ...data.map(d => Math.max(d.value, d.target || 0))) * 1.05, band = (W - L - R) / data.length, w = Math.min(24, band * .62);
    const Y = v => H - B - v / top * (H - T - B), svg = s("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.label });
    for (const v of ticks(0, top, 4)) svg.append(s("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: "gridline" }), s("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }, fr(v)));
    const skip = Math.ceil(44 / band), best = Math.max(...data.map(d => d.value));
    data.forEach((d, i) => {
      const c = L + band * (i + .5), y = Y(d.value), r = Math.min(4, H - B - y);
      if (d.value > 0) svg.append(s("path", { d: `M${c - w / 2} ${H - B}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${H - B}Z`, fill: css("blue"), opacity: d.now ? .55 : 1 }));
      if (d.target) svg.append(s("line", { x1: c - w / 2 - 4, x2: c + w / 2 + 4, y1: Y(d.target), y2: Y(d.target), stroke: css("text"), "stroke-width": 2 }));
      if (d.value && (d.value === best || i === data.length - 1)) svg.append(s("text", { x: c, y: (d.target ? Math.min(y, Y(d.target)) : y) - 7, "text-anchor": "middle", class: "val" }, fr(d.value)));
      if ((data.length - 1 - i) % skip === 0) svg.append(s("text", { x: c, y: H - 6, "text-anchor": "middle" }, d.label));
      const hit = s("rect", { x: c - band / 2, y: 0, width: band, height: H, fill: "transparent" });
      hit.onpointermove = e => tip(e, d.tip);
      hit.onpointerleave = () => tip();
      svg.append(hit);
    });
    box.replaceChildren(svg);
  };
  new ResizeObserver(draw).observe(box);
  return box;
}
function tableView(head, rows) {
  return h("details", {}, h("summary", {}, "Voir les chiffres"), h("div", { class: "scroll" }, h("table", {},
    h("tr", {}, head.map((x, i) => h("th", { class: i && "n" }, x))), rows.map(r => h("tr", {}, r.map((x, i) => h("td", { class: i && "n" }, x ?? "–")))))));
}

// ---------- calculs ----------
function weeks(n) {
  const last = monday(D.today), out = [];
  for (let i = n - 1; i >= 0; i--) {
    const a = add(last, -7 * i), b = add(a, 6);
    const list = D.activities.filter(x => isRun(x) && x.start.slice(0, 10) >= a && x.start.slice(0, 10) <= b);
    const planned = D.plan.filter(p => p.date >= a && p.date <= b);
    out.push({ start: a, km: list.reduce((t, x) => t + (x.distance || 0), 0) / 1000, up: list.reduce((t, x) => t + (x.elevation || 0), 0), n: list.length,
      time: list.reduce((t, x) => t + x.duration, 0), long: Math.max(0, ...list.map(x => x.distance || 0)), target: planned.length ? planned.reduce((t, p) => t + (p.km || 0), 0) : null });
  }
  return out;
}
const metric = (key, from) => D.days.filter(d => d[key] != null && (!from || d.date >= from)).map(d => [time(d.date), d[key]]).reverse();
const latest = key => D.days.find(d => d[key] != null);

// ---------- pages ----------
function volumeCard(span) {
  const w = weeks(14);
  return card(span, "Volume de course", "Kilomètres par semaine, course à pied",
    h("div", { class: "legend" }, h("span", {}, h("i", { style: `background:${css("blue")}` }), "Réalisé"), h("span", {}, h("i", { class: "tick" }), "Prévu")),
    bars(w.map((x, i) => ({ label: fdate(x.start, { day: "numeric", month: "numeric" }), value: x.km, target: x.target, now: i === w.length - 1,
      tip: `Semaine du ${fdate(x.start)}\nRéalisé : ${fr(x.km, 1)} km en ${x.n} sorties${x.target != null ? `\nPrévu : ${fr(x.target, 1)} km` : ""}\nD+ : ${fr(x.up)} m` })), { label: "Volume hebdomadaire" }),
    tableView(["Semaine", "Réalisé", "Prévu", "Sorties", "D+", "Plus longue"], w.slice().reverse().map(x => [fdate(x.start), fr(x.km, 1) + " km", x.target != null ? fr(x.target) + " km" : null, x.n, fr(x.up) + " m", km(x.long)])));
}
function sessionItem(a) {
  return h("li", {}, h("a", { class: "item", href: "#/seance/" + a.id },
    h("span", { class: "row" }, h("b", {}, a.kind || a.name || sport(a.type)), h("span", { class: "muted small" }, fdate(a.start.slice(0, 10)))),
    h("span", { class: "muted small" }, [km(a.distance, 2), hms(a.duration), pace(a) && pace(a) + " /km", a.avg_hr && Math.round(a.avg_hr) + " bpm"].filter(x => x && x !== "–").join(" · ")),
    a.comment && h("span", { class: "small clamp" }, a.comment)));
}

/* Les 7 jours d'une semaine : prévu (plan) et réalisé (course à pied). */
function weekDays(start) {
  return [0, 1, 2, 3, 4, 5, 6].map(i => {
    const date = add(start, i), list = D.activities.filter(a => isRun(a) && a.start.startsWith(date));
    return { date, plan: D.plan.find(p => p.date === date), done: list.reduce((t, a) => t + (a.distance || 0), 0) };
  });
}
const plannedKm = days => days.reduce((t, d) => t + (d.plan?.km || 0), 0);
const doneKm = days => days.reduce((t, d) => t + d.done, 0) / 1000;
const kindOf = p => p?.kind || "rest";
const kindChip = k => k && h("span", { class: "chip k-" + k }, KIND[k] || k);
const shortKm = n => fr(n, n % 1 ? 1 : 0) + " km";

function progress(done, planned, label) {
  const pct = planned ? Math.max(0, Math.min(100, done / planned * 100)) : 0;
  return h("div", { class: "progress", role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(pct) },
    h("div", { style: `width:${pct}%` }));
}

/* Détail sans la répétition du titre : "Repos (léger)" sous le titre "Repos" devient "léger". */
function extraDetail(p) {
  let d = plain(p?.detail || "");
  const after = d.slice((p?.title || "").length);
  if (p?.title && d.startsWith(p.title) && /^($|[\s:,.;(–-])/.test(after)) d = after.replace(/^[\s:,.;–-]+/, "").replace(/^\(([^()]*)\)$/, "$1");
  return d.replace(/^./, c => c.toUpperCase());
}

// ---------- tendances ----------
const USUAL_DAYS = 28, SPARK_DAYS = 30, MIN_VALUES = 5, STABLE = .02, EDGE_DAYS = 7;
/* Compare la dernière valeur à la moyenne des 28 jours qui la précèdent. */
function trend(key) {
  const last = latest(key);
  if (!last) return null;
  const from = add(last.date, -USUAL_DAYS), before = D.days.filter(d => d[key] != null && d.date < last.date && d.date >= from).map(d => d[key]);
  const mean = before.length >= MIN_VALUES ? before.reduce((a, b) => a + b, 0) / before.length : null;
  return { value: last[key], date: last.date, delta: mean == null ? null : last[key] - mean, mean };
}
function spark(data) {
  if (data.length < 2) return null;
  const W = 120, H = 32, xs = data.map(p => p[0]), ys = data.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
  const pt = p => `${((p[0] - x0) / (x1 - x0 || 1) * (W - 6) + 3).toFixed(1)} ${(H - 4 - (p[1] - lo) / (hi - lo || 1) * (H - 8)).toFixed(1)}`;
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "spark", preserveAspectRatio: "none", "aria-hidden": "true" });
  svg.append(s("path", { d: "M" + data.map(pt).join("L"), fill: "none", stroke: css("blue"), "stroke-width": 1.5, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
  return svg;
}
/* better : 1 si une hausse est bonne, -1 si une baisse est bonne, 0 si ni l'un ni l'autre. */
function deltaTag(delta, base, better, fmt, suffix) {
  if (delta == null) return null;
  // Un écart qui s'afficherait « 0 » est lui aussi stable.
  const flat = Math.abs(delta) <= Math.abs(base) * STABLE || fmt(Math.abs(delta)) === fmt(0);
  const tone = flat || !better ? "" : delta * better > 0 ? " up" : " down";
  return h("span", { class: "delta" + tone }, flat ? "≈ stable" : `${delta > 0 ? "▲" : "▼"} ${fmt(Math.abs(delta))}`, suffix && h("span", { class: "muted" }, " " + suffix));
}
function metricTile(label, key, unit, better, fmt = v => fr(v), deltaFmt = fmt) {
  const t = trend(key), old = t && t.date < add(D.today, -1);
  return h("div", { class: "tile" }, h("span", { class: "muted small" }, label, old && ` (${fdate(t.date)})`),
    h("b", {}, t ? fmt(t.value) : "–", t && unit && h("small", {}, " " + unit)),
    t && deltaTag(t.delta, t.mean, better, deltaFmt),
    spark(metric(key, add(D.today, -SPARK_DAYS))));
}

function home() {
  const today = D.plan.find(p => p.date === D.today), next = D.plan.find(p => p.date > D.today && p.kind !== "rest"), race = D.plan.find(p => p.kind === "race" && p.date >= D.today);
  const t = D.todo, days = weekDays(monday(D.today)), planned = plannedKm(days), done = doneKm(days);
  const now = days.find(d => d.date === D.today);
  const missing = t.mesures_garmin_connect.length + t.seances_a_commenter.length + t.jours_du_plan_a_valider.length + t.douleurs_a_relancer.length;
  const open = D.pains.filter(p => !/disparu/i.test(p.status || "")), calm = open.filter(p => /plus rien/i.test(p.last || "")), pains = open.filter(p => !calm.includes(p));
  const from = add(D.today, -90), left = race && Math.round((time(race.date) - time(D.today)) / DAY);
  const start = D.plan[0]?.date, elapsed = race && start < race.date ? (time(D.today) - time(start)) / (time(race.date) - time(start)) : 0;
  const detail = today && extraDetail(today), night = latest("sommeil");
  return [
    h("div", { class: "head" }, h("h1", {}, fdate(D.today, long).replace(/^./, c => c.toUpperCase()))),
    h("div", { class: "grid" },
      h("section", { class: `card hero k-${kindOf(today)} ${race ? "s8" : ""}` },
        h("div", { class: "row" }, h("h2", { class: "eyebrow" }, "Aujourd'hui"), today && kindChip(today.kind)),
        h("div", { class: "big" }, today ? today.title : "Rien de prévu"),
        detail && h("p", {}, detail),
        h("div", { class: "facts" }, today?.km > 0 && h("span", {}, "Prévu " + shortKm(today.km)), now.done > 0 && h("span", {}, "Couru " + km(now.done)), today && tag(today.state)),
        next && h("p", { class: "next muted" }, `Ensuite, ${fdate(next.date, { weekday: "long" })} : ${next.title}${next.km ? `, ${shortKm(next.km)}` : ""}`)),
      race && h("section", { class: "card race s4" }, h("h2", { class: "eyebrow" }, "Objectif"),
        h("div", { class: "countdown" }, left ? "J−" + left : "Jour J"), h("b", {}, race.title),
        h("p", { class: "muted small" }, fdate(race.date, long)),
        progress(elapsed, 1, "Temps écoulé sur le plan"), h("p", { class: "muted small" }, "Temps écoulé depuis le début du plan")),
      card("", "Cette semaine", `${fr(done, 1)} km courus${planned ? ` sur ${fr(planned)} km prévus` : ""}`,
        planned > 0 && progress(done, planned, "Kilomètres de la semaine"),
        h("div", { class: "strip" }, days.map(d => h("a", { href: "#/plan", class: `pill k-${kindOf(d.plan)} ${d.date === D.today ? "today" : ""} ${d.date < D.today ? "past" : ""}`, title: d.plan?.title },
          h("span", { class: "muted small" }, fdate(d.date, { weekday: "short" })), h("b", {}, fdate(d.date, { day: "numeric" })),
          h("span", { class: "what" }, d.plan?.title || "–"),
          h("span", { class: "km small" }, d.done > 0 ? fr(d.done / 1000, 1) + " km" : d.plan?.km > 0 ? shortKm(d.plan.km) : " "),
          h("span", { class: "mark" }, STATE[d.plan?.state] ? h("span", { style: `color:${css(STATE[d.plan.state][1])}`, title: STATE[d.plan.state][0] }, STATE[d.plan.state][2]) : " "))))),
      card("", "Récupération", `${night ? `Nuit du ${fdate(add(night.date, -1), { day: "numeric", month: "long" })} au ${fdate(night.date, { day: "numeric", month: "long" })}. ` : ""}Écart avec ta moyenne des ${USUAL_DAYS} jours précédents.`,
        h("div", { class: "tiles" },
          metricTile("Sommeil", "sommeil", null, 1, hm, v => v >= 3600 ? hm(v) : Math.round(v / 60) + " min"),
          metricTile("Score de sommeil", "score", "/100", 1), metricTile("VFC", "vfc", "ms", 1), metricTile("FC de repos", "fc_repos", "bpm", -1),
          metricTile("Body Battery max", "bb_max", null, 1), metricTile("Stress moyen", "stress", null, -1),
          metricTile("VO₂ max", "vo2", null, 1, v => fr(v, 1)), metricTile("Charge aiguë", "charge", null, 0))),
      volumeCard("s8"),
      card("s4", "Dernières séances", null, h("ul", { class: "list" }, D.activities.slice(0, 4).map(sessionItem)), h("a", { class: "btn", href: "#/seances" }, "Toutes les séances")),
      card("s6", "VO₂ max", "90 derniers jours", line([{ name: "VO₂ max", color: "blue", data: metric("vo2", from), area: true }], { fmt: v => fr(v, 1), height: 170 })),
      card("s6", "Prévision 10 km", "Estimation de la montre, plus bas = plus rapide", line([{ name: "10 km", color: "blue", data: metric("p10k", from) }], { fmt: hms, time: true, height: 170 })),
      card("s6", "Douleurs suivies", null, pains.length ? h("ul", { class: "list" }, pains.map(painItem)) : h("p", { class: "ok" }, "✓ Aucune douleur active."),
        calm.length > 0 && h("div", {}, h("p", { class: "muted small" }, "À surveiller, sans douleur au dernier point :"), h("div", { class: "chips" }, calm.map(p => h("span", { class: "chip" }, p.location))))),
      card("s6", "À compléter par le coach", missing ? "Ce que l'API Garmin ne fournit pas" : null,
        missing ? h("ul", { class: "list" },
          t.mesures_garmin_connect.length > 0 && h("li", {}, `Prévisions et charge : ${t.mesures_garmin_connect.length} jour(s) à relever sur Garmin Connect`),
          t.seances_a_commenter.length > 0 && h("li", {}, "Séances sans commentaire ou chaussures : ", t.seances_a_commenter.slice(0, 5).map((x, i) => [i ? ", " : "", h("a", { href: "#/seance/" + x.id }, fdate(x.start.slice(0, 10)))])),
          t.jours_du_plan_a_valider.length > 0 && h("li", {}, `Jours du plan à valider : ${t.jours_du_plan_a_valider.length}`),
          t.douleurs_a_relancer.length > 0 && h("li", {}, `Douleurs à relancer : ${t.douleurs_a_relancer.map(p => p.location).join(", ")}`))
          : h("p", { class: "ok" }, "✓ Tout est à jour."))),
  ];
}
const editButton = (label, onclick) => h("button", { class: "icon", title: "Modifier", "aria-label": "Modifier : " + label, onclick }, icon("edit"));
function painItem(p) {
  return h("li", { class: "pain" }, h("div", { class: "row" }, h("b", {}, p.location), editButton(p.location, () => form("Douleur", [["last", "Dernier point"], ["status", "Statut"]], p, v => post("pain", { location: p.location, ...v })))),
    h("div", {}, p.last), h("div", { class: "muted small" }, [p.start && "Depuis " + p.start, p.status].filter(Boolean).join(" · ")));
}

/* Recherche sans accents ni majuscules. */
const fold = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = n => `${n} séance${n > 1 ? "s" : ""}`;
function sessionRow(a) {
  const cell = (label, value) => h("span", { class: "cell" }, h("small", {}, label), value);
  return h("a", { class: "srow", href: "#/seance/" + a.id },
    h("span", { class: "date" }, h("b", {}, fdate(a.start.slice(0, 10), { day: "numeric" })), h("small", {}, fdate(a.start.slice(0, 10), { weekday: "short" }))),
    h("span", { class: "title" }, h("b", {}, a.kind || a.name || "Activité", a.pr && h("span", { class: "pr", title: "Record personnel" }, " ★")),
      h("span", { class: "muted small clamp" }, [sport(a.type), a.comment].filter(Boolean).join(" · "))),
    cell("Distance", km(a.distance, 2)), cell("Durée", hms(a.duration)), cell("Allure", pace(a) || "–"), cell("FC", a.avg_hr ? Math.round(a.avg_hr) : "–"),
    cell("D+", a.elevation ? Math.round(a.elevation) + " m" : "–"), cell("RPE", a.rpe ?? "–"), cell("Charge", a.load ? Math.round(a.load) : "–"));
}
function sessions() {
  const types = [...new Set(D.activities.map(a => a.type))].sort((a, b) => sport(a).localeCompare(sport(b)));
  const summary = h("p", { class: "sub" }), box = h("div", {});
  // Seule la liste est redessinée : le champ de recherche garde le curseur.
  const draw = () => {
    const words = fold(state.query).split(/\s+/).filter(Boolean);
    const list = D.activities.filter(a => (!state.sport || (state.sport === "run" ? isRun(a) : a.type === state.sport))
      && words.every(w => fold([a.kind, a.name, a.comment, a.shoes, sport(a.type)].join(" ")).includes(w)));
    summary.textContent = `${plural(list.length)}, ${fr(list.reduce((t, a) => t + (a.distance || 0), 0) / 1000)} km`;
    const months = new Map();
    for (const a of list) {
      const key = a.start.slice(0, 7);
      if (!months.has(key)) months.set(key, []);
      months.get(key).push(a);
    }
    let shown = 0;
    const blocks = [];
    for (const [key, all] of months) {
      if (shown >= state.limit) break;
      const part = all.slice(0, state.limit - shown);
      shown += part.length;
      blocks.push(h("div", { class: "monthhead" }, h("h2", {}, fdate(key + "-01", { month: "long", year: "numeric" }).replace(/^./, c => c.toUpperCase())),
        h("span", { class: "muted small" }, `${plural(all.length)} · ${fr(all.reduce((t, a) => t + (a.distance || 0), 0) / 1000)} km · ${hm(all.reduce((t, a) => t + a.duration, 0))}`)),
        h("section", { class: "card flush" }, part.map(sessionRow)));
    }
    if (!list.length) blocks.push(h("p", { class: "muted" }, "Aucune séance ne correspond."));
    if (list.length > shown) blocks.push(h("p", {}, h("button", { onclick: () => { state.limit += 100; draw(); } }, "Afficher plus")));
    box.replaceChildren(...blocks);
  };
  const reset = (key, value) => { state[key] = value; state.limit = 40; draw(); };
  const select = h("select", { "aria-label": "Sport", onchange: e => reset("sport", e.target.value) },
    h("option", { value: "" }, "Tous les sports"), h("option", { value: "run" }, "Toute la course à pied"), types.map(t => h("option", { value: t }, sport(t))));
  select.value = state.sport;
  const search = h("input", { type: "search", placeholder: "Chercher : titre, commentaire, chaussures", "aria-label": "Chercher une séance", oninput: e => reset("query", e.target.value) });
  search.value = state.query;
  draw();
  return [h("div", { class: "head" }, h("div", {}, h("h1", {}, "Séances"), summary), h("div", { class: "filters" }, search, select)), box];
}

function gps(points) {
  const p = points.filter(q => q[5] != null && q[6] != null);
  if (p.length < 10) return null;
  const k = Math.cos(p[0][5] * Math.PI / 180), xs = p.map(q => q[6] * k), ys = p.map(q => -q[5]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1, z = 300 / size;
  const W = (Math.max(...xs) - x0) * z + 20, H = (Math.max(...ys) - y0) * z + 20, at = i => [(xs[i] - x0) * z + 10, (ys[i] - y0) * z + 10];
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, style: "max-height:320px", role: "img", "aria-label": "Tracé GPS" });
  svg.append(s("path", { d: p.map((_, i) => (i ? "L" : "M") + at(i).map(v => v.toFixed(1)).join(" ")).join(""), fill: "none", stroke: css("blue"), "stroke-width": 2.5, "stroke-linejoin": "round" }));
  for (const [i, c] of [[p.length - 1, "text"], [0, "good"]]) svg.append(s("circle", { cx: at(i)[0], cy: at(i)[1], r: 5, fill: css(c), stroke: css("surface"), "stroke-width": 2 }));
  return svg;
}
async function session(id) {
  const r = await fetch("/api/activity/" + id), a = await r.json();
  if (!r.ok) return [h("p", {}, a.error)];
  const e = a.extra, pts = a.track.points, run = isRun(a), date = a.start.slice(0, 10), planned = D.plan.find(p => p.date === date);
  const byDistance = pts.some(p => p[1] > 0), X = p => byDistance ? p[1] : p[0];
  const serie = (i, f = v => v) => pts.filter(p => X(p) != null).map(p => [X(p), p[i] == null ? null : f(p[i])]);
  const axis = { xfmt: byDistance ? v => fr(v / 1000, v % 1000 ? 1 : 0) + " km" : v => hms(v), xtip: byDistance ? v => fr(v / 1000, 2) + " km" : v => hms(v), end: false, height: 170 };
  const speed = pts.filter(p => p[3] > 1).length > 10, map = gps(pts), total = a.zones.reduce((x, y) => x + y, 0);
  const has = i => pts.filter(p => p[i] != null).length > 10, alts = pts.map(p => p[4]).filter(v => v != null), hilly = Math.max(...alts) - Math.min(...alts) > 3;
  const names = ["Échauffement", "Facile", "Aérobie", "Seuil", "Maximum"];
  const lapPaces = a.track.laps.map(l => l.m > 20 ? l.m / l.s : 0), fastest = Math.max(...lapPaces);
  return [
    h("div", { class: "head" }, h("div", {}, h("a", { class: "sub", href: "#/seances" }, "← Séances"), h("h1", {}, a.kind || a.name || sport(a.type)),
      h("p", { class: "sub" }, `${fdate(date, { ...long, year: "numeric" })} à ${a.start.slice(11, 16)} · ${sport(a.type)}${a.kind && a.name ? " · " + a.name : ""}`)),
      h("div", { class: "filters" }, h("button", { onclick: () => form("Séance", [["kind", "Type de séance"], ["shoes", "Chaussures"], ["rpe", "Effort ressenti (0 à 10)", "number"], ["comment", "Commentaire", "area"]], a, v => post("annotation", { activity_id: a.id, ...v })) }, "Modifier"),
        a.file && h("a", { class: "btn", href: "/files/" + a.id }, "Fichier .FIT"))),
    h("div", { class: "grid" },
      card(map ? "s8" : "", null, null,
        h("div", { class: "stats key" }, stat(a.distance ? fr(a.distance / 1000, 2) : null, "km", "Distance"), stat(hms(a.duration), null, "Durée"), run && stat(pace(a), "/km", "Allure moyenne"),
          !run && a.distance > 0 && stat(fr(a.distance / a.duration * 3.6, 1), "km/h", "Vitesse moyenne"), stat(a.avg_hr && Math.round(a.avg_hr), "bpm", "FC moyenne")),
        h("div", { class: "stats" }, stat(e.maxHR, "bpm", "FC max"),
          stat(a.elevation != null ? Math.round(a.elevation) : null, "m", "Dénivelé +"), e.averageRunningCadenceInStepsPerMinute && stat(Math.round(e.averageRunningCadenceInStepsPerMinute), "pas/min", "Cadence"),
          e.avgPower && stat(Math.round(e.avgPower), "W", "Puissance"), a.load && stat(Math.round(a.load), null, "Charge"), e.aerobicTrainingEffect && stat(fr(e.aerobicTrainingEffect, 1), "/5", "Effet aérobie"),
          e.anaerobicTrainingEffect > 0 && stat(fr(e.anaerobicTrainingEffect, 1), "/5", "Effet anaérobie"), e.calories && stat(fr(e.calories), "kcal", "Calories"), stat(a.rpe, "/10", "RPE")),
        a.shoes && h("div", { class: "chips" }, h("span", { class: "chip" }, "Chaussures : " + a.shoes)),
        a.comment && h("p", { class: "quote" }, a.comment), planned && h("p", { class: "muted small" }, "Prévu ce jour : " + (planned.detail || planned.title)), a.track_error && h("p", { class: "muted" }, "Courbes indisponibles pour ce fichier.")),
      map && card("s4", "Tracé", "Départ en vert", map),
      speed && run && card("", "Allure", "min/km, plus haut = plus rapide", line([{ name: "Allure", color: "blue", data: serie(3, v => v > 1.2 ? 1000 / v : null) }], { ...axis, fmt: v => hms(v) + " /km", axis: hms, time: true, invert: true })),
      speed && !run && card("", "Vitesse", "km/h", line([{ name: "Vitesse", color: "blue", data: serie(3, v => v * 3.6) }], { ...axis, fmt: v => fr(v, 1) })),
      has(2) && card(hilly ? "s6" : "", "Fréquence cardiaque", "bpm", line([{ name: "FC", color: "orange", data: serie(2) }], axis)),
      has(4) && hilly && card("s6", "Altitude", "mètres", line([{ name: "Altitude", color: "aqua", data: serie(4), area: true }], axis)),
      total > 0 && card("s5 top", "Temps par zone cardiaque", null, h("div", { class: "zones" }, a.zones.map((z, i) => h("div", { class: "zone" }, h("span", {}, h("b", {}, "Z" + (i + 1)), h("small", { class: "muted" }, " " + names[i])),
        h("div", { class: "track" }, h("div", { style: `background:${css("z" + (i + 1))};width:${z / Math.max(...a.zones) * 100}%` })), h("span", {}, hms(z)), h("span", { class: "muted" }, Math.round(z / total * 100) + " %"))).reverse())),
      a.track.laps.length > 1 && card(total > 0 ? "s7 top" : "top", "Tours", run ? "La barre montre l'allure : plus longue = plus rapide" : null, h("div", { class: "scroll" }, h("table", {}, h("tr", {}, h("th", {}, "Tour"), ["Distance", "Temps", run ? "Allure" : "Vitesse", "FC", "D+"].map(x => h("th", { class: "n" }, x)), h("th", { class: "barcol" })),
        a.track.laps.map((l, i) => h("tr", {}, h("td", {}, i + 1), h("td", { class: "n" }, fr(l.m / 1000, 2) + " km"), h("td", { class: "n" }, hms(l.s)),
          h("td", { class: "n" }, l.m > 20 ? run ? hms(l.s / l.m * 1000) : fr(l.m / l.s * 3.6, 1) : "–"), h("td", { class: "n" }, l.hr ?? "–"), h("td", { class: "n" }, l.up != null ? l.up + " m" : "–"),
          h("td", { class: "barcol" }, lapPaces[i] > 0 && h("div", { class: "lapbar", style: `width:${lapPaces[i] / fastest * 100}%` })))))))),
  ];
}

function planPage() {
  const first = monday(D.plan[0]?.date || D.today), last = monday(D.plan.at(-1)?.date || D.today), now = monday(D.today), list = [];
  for (let w = first; w <= last; w = add(w, 7)) list.push(w);
  const shown = list.filter(w => state.plan === "all" || (state.plan === "next" ? w >= now : w < now));
  if (state.plan === "past") shown.reverse();
  const edit = (date, p) => form(fdate(date, long), [["title", "Séance"], ["kind", "Type", KIND], ["km", "Distance prévue (km)", "number"], ["detail", "Détail", "area"], ["shoes", "Chaussures"],
    ["state", "État", { "": "À venir", ...Object.fromEntries(Object.entries(STATE).map(([k, v]) => [k, v[0]])) }], ["done", "Réalisé"]], p || { kind: "easy" }, v => post("plan", { date, ...v }));
  const seg = segmented([["next", "À venir"], ["past", "Passé"], ["all", "Tout"]], state.plan, k => { state.plan = k; render(); });
  return [
    h("div", { class: "head" }, h("div", {}, h("h1", {}, "Plan d'entraînement"), h("p", { class: "sub" }, "Prévu et réalisé, jour par jour. Touche un jour pour le modifier.")), seg),
    h("div", { class: "legend kinds" }, Object.entries(KIND).map(([k, v]) => h("span", { class: "k-" + k }, h("i", {}), v))),
    !shown.length && h("p", { class: "muted" }, "Aucune semaine à afficher."),
    shown.map(w => {
      const days = weekDays(w), planned = plannedKm(days), done = doneKm(days);
      return h("section", { class: "weekblock" },
        h("div", { class: "weekhead" }, h("h2", {}, `Semaine du ${fdate(w, { day: "numeric", month: "long" })}`, w === now && h("span", { class: "chip" }, "En cours")),
          h("span", { class: "muted small" }, planned ? `Prévu ${fr(planned)} km` : "Sans distance prévue", w <= now && ` · Réalisé ${fr(done, 1)} km`)),
        planned > 0 && w <= now && progress(done, planned, "Kilomètres réalisés sur la semaine"),
        h("div", { class: "week" }, days.map(({ date, plan: p, done: m }) =>
          h("button", { class: `day k-${kindOf(p)} ${date === D.today ? "today" : ""} ${date < D.today ? "past" : ""}`, title: p?.detail, onclick: () => edit(date, p) },
            h("span", { class: "d muted" }, fdate(date, { weekday: "short", day: "numeric" })), h("span", { class: "t" }, p?.title || "–"),
            p?.km > 0 && h("span", { class: "p" }, "Prévu " + shortKm(p.km)),
            h("span", { class: "foot" }, m > 0 && h("span", {}, "Fait " + km(m)), p && tag(p.state))))));
    }),
  ];
}

const RACES = [["p5k", "5 km"], ["p10k", "10 km"], ["semi", "Semi"], ["marathon", "Marathon"]];
function fitness() {
  const from = state.range ? add(D.today, -state.range) : null, x1 = time(D.today), x0 = from ? time(from) : undefined, o = { x0, x1, gap: 45 * DAY };
  const seg = segmented([[30, "30 j"], [90, "90 j"], [365, "1 an"], [0, "Tout"]], state.range, k => { state.range = k; render(); });
  const smooth = d => d.map((p, i) => { const g = d.slice(Math.max(0, i - 6), i + 1).filter(q => p[0] - q[0] < 7 * DAY); return [p[0], g.reduce((t, q) => t + q[1], 0) / g.length]; });
  /* Compare la moyenne de la première semaine à celle de la dernière : un jour isolé ne veut rien dire. */
  const mean = list => list.reduce((t, p) => t + p[1], 0) / list.length;
  const now = (data, better, fmt, deltaFmt = fmt) => {
    if (!data.length) return null;
    const head = data.filter(p => p[0] - data[0][0] < EDGE_DAYS * DAY), tail = data.filter(p => data.at(-1)[0] - p[0] < EDGE_DAYS * DAY);
    const apart = data.at(-1)[0] - data[0][0] >= 2 * EDGE_DAYS * DAY;
    return h("div", { class: "current" }, h("b", {}, fmt(data.at(-1)[1])),
      apart && better !== 0 && deltaTag(mean(tail) - mean(head), mean(head), better, deltaFmt, "entre la 1re et la dernière semaine"));
  };
  const one = (title, sub, key, color, better, opt = {}) => {
    const data = metric(key, from), fmt = opt.fmt || (v => fr(v));
    return card("s6", title, sub, now(data, better, fmt), line([{ name: title, color, data, area: opt.area }], { ...o, height: 170, ...opt }));
  };
  const average = (title, sub, data, color, better, fmt, opt, deltaFmt) => card("s6", title, sub, now(data, better, fmt, deltaFmt),
    line([{ name: "Moyenne 7 j", color, data, area: opt.area }], { ...o, gap: 10 * DAY, height: 170, fmt, ...opt }));
  const sleep = smooth(metric("sommeil", from).map(p => [p[0], p[1] / 3600])), hrv = smooth(metric("vfc", from));
  const [raceKey, raceName] = RACES.find(x => x[0] === state.race), raceData = metric(raceKey, from);
  const recent = D.days.filter(d => !from || d.date >= from).slice(0, 60);
  return [
    h("div", { class: "head" }, h("div", {}, h("h1", {}, "Forme"), h("p", { class: "sub" }, "Performance et récupération, mesurées par la montre")), seg),
    h("h2", { class: "section" }, "Performance"),
    h("div", { class: "grid" },
      h("section", { class: "card" }, h("div", { class: "cardhead" }, h("div", {}, h("h2", {}, "Temps de course estimés"), h("p", { class: "sub" }, "Estimation de la montre, plus bas = plus rapide")),
        segmented(RACES, state.race, k => { state.race = k; render(); })),
        h("div", { class: "races" }, RACES.map(([k, name]) => h("button", { class: "tile" + (k === state.race ? " on" : ""), onclick: () => { state.race = k; render(); } },
          h("span", { class: "muted small" }, name), h("b", {}, latest(k) ? hms(latest(k)[k]) : "–")))),
        now(raceData, -1, hms), line([{ name: raceName, color: "blue", data: raceData }], { ...o, height: 210, fmt: hms, time: true })),
      one("VO₂ max", "ml/kg/min", "vo2", "blue", 1, { fmt: v => fr(v, 1), area: true }),
      one("Charge aiguë", "Relevée sur Garmin Connect par le coach", "charge", "blue", 0, { area: true, min: 0 })),
    h("h2", { class: "section" }, "Récupération"),
    h("div", { class: "grid" },
      average("Sommeil", "Moyenne sur 7 jours, sans les nuits sans montre", sleep, "blue", 1, v => hm(v * 3600), { area: true, axis: v => fr(v, v % 1 ? 1 : 0) + " h" }, v => Math.round(v * 60) + " min"),
      average("VFC nocturne", "Moyenne sur 7 jours, sans les nuits sans montre", hrv, "aqua", 1, v => fr(v) + " ms", { axis: fr }),
      one("FC de repos", "bpm", "fc_repos", "orange", -1, { gap: 10 * DAY }), one("Stress moyen", "Sur 100", "stress", "orange", -1, { gap: 10 * DAY, min: 0 }),
      card("", "Jour par jour", `${recent.length} derniers jours de la période`, h("details", {}, h("summary", {}, "Voir le tableau"), h("div", { class: "scroll" }, h("table", {}, h("tr", {}, h("th", {}, "Date"), ["Sommeil", "Score", "VFC", "FC repos", "VO₂ max", "10 km", "Marathon", "Charge"].map(x => h("th", { class: "n" }, x))),
        recent.map(d => h("tr", {}, h("td", { style: "white-space:nowrap" }, fdate(d.date)), [d.sommeil && hm(d.sommeil), d.score, d.vfc, d.fc_repos, d.vo2 && fr(d.vo2, 1), d.p10k && hms(d.p10k), d.marathon && hms(d.marathon), d.charge].map(x => h("td", { class: "n" }, x ?? "–"))))))))),
  ];
}

function journal() {
  const current = D.notes.filter(n => !n.archived), old = D.notes.filter(n => n.archived);
  const item = n => h("li", {}, h("a", { class: "item row", href: "#/note/" + encodeURIComponent(n.name) }, h("b", {}, n.name), h("span", { class: "muted small" }, fdate(n.updated.slice(0, 10)))));
  return [
    h("div", { class: "head" }, h("h1", {}, "Carnet"), h("button", { class: "main", onclick: () => form("Nouvelle entrée", [["date", "Date", "date"], ["text", "Ressenti, douleur, sommeil…", "area"]], { date: D.today }, v => post("log", v)) }, "Ajouter une entrée")),
    h("div", { class: "grid" },
      card("s7", "Journal de santé et ressentis", null, h("ul", { class: "timeline" }, D.log.map(l => h("li", {}, h("div", { class: "row" }, h("span", { class: "muted small" }, fdate(l.date, long)),
        editButton(fdate(l.date), () => form("Entrée du journal", [["date", "Date", "date"], ["text", "Texte", "area"]], l, v => post("log", { id: l.id, ...v })))), h("p", {}, plain(l.text)))))),
      h("div", { class: "s5 stack" },
        card("", "Douleurs", null, h("ul", { class: "list" }, D.pains.map(painItem)), h("button", { onclick: () => form("Nouvelle douleur", [["location", "Localisation"], ["start", "Depuis"], ["last", "Dernier point"], ["status", "Statut"]], { status: "actif" }, v => post("pain", v)) }, "Ajouter")),
        card("", "Notes", null, h("ul", { class: "list" }, current.map(item)), old.length > 0 && h("details", {}, h("summary", {}, `Archives (${old.length})`), h("ul", { class: "list" }, old.map(item)))))),
  ];
}

// Rendu Markdown minimal, tout en textContent : aucune injection possible.
const plain = t => t.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").replace(/`|\[![a-z]+\]/g, "").replace(/(^|\s)_(.+?)_(?=\s|$|[.,;)])/g, "$1$2").trim();
const rich = t => plain(t).split(/\*\*/).map((x, i) => i % 2 ? h("b", {}, x) : x);
function markdown(src) {
  const box = h("div", { class: "md" });
  let table = null, code = null;
  for (const l of src.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n")) {
    if (l.startsWith("```")) { if (code) code = null; else box.append(code = h("pre", { class: "scroll" })); continue; }
    if (code) { code.append(l + "\n"); continue; }
    if (l.startsWith("|")) {
      if (/^\|[\s:|-]+\|?$/.test(l)) continue;
      const head = !table;
      if (head) { table = h("table", {}); box.append(h("div", { class: "scroll" }, table)); }
      table.append(h("tr", {}, l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(c => h(head ? "th" : "td", {}, rich(c)))));
      continue;
    }
    table = null;
    const m = l.match(/^(#{1,4}) (.*)/), text = l.replace(/^>\s?/, "");
    if (m) box.append(h(["h1", "h2", "h3", "h3"][m[1].length - 1], {}, plain(m[2])));
    else if (/^\s*- /.test(text)) box.append(h("p", {}, "• ", rich(text.replace(/^\s*- /, ""))));
    else if (plain(text) && text !== "---") box.append(h("p", {}, rich(text)));
  }
  return box;
}
async function notePage(name) {
  const r = await fetch("/api/note/" + encodeURIComponent(name)), n = await r.json();
  if (!r.ok) return [h("p", {}, n.error)];
  const csv = name.endsWith(".csv"), view = h("section", { class: "card" }, csv ? h("pre", { class: "scroll" }, n.text) : markdown(n.text));
  const edit = h("button", { onclick: () => {
    const area = h("textarea", { style: "min-height:60vh;font-family:ui-monospace,monospace;font-size:13px", "aria-label": "Texte de la note" }, n.text), msg = h("span", { class: "muted" });
    view.replaceChildren(area, h("p", {}, h("button", { class: "main", onclick: async () => {
      try { await post("note", { name, text: area.value, version: n.version, archived: !!n.archived }); await refresh(); } catch (err) { msg.textContent = err.message; }
    } }, "Enregistrer"), " ", h("button", { onclick: render }, "Annuler"), " ", msg));
    edit.hidden = true;
  } }, "Modifier");
  return [h("div", { class: "head" }, h("div", {}, h("a", { class: "sub", href: "#/carnet" }, "← Carnet"), h("p", { class: "sub" }, `Version ${n.version}, ${n.updated.slice(0, 16)}`)), edit), view];
}

// ---------- formulaires ----------
function form(title, fields, values, save) {
  const inputs = {}, msg = h("p", { style: "color:var(--critical)" });
  const rows = fields.map(([k, label, type]) => {
    const v = values?.[k] ?? "";
    const input = type === "area" ? h("textarea", { rows: 4 }, v) : typeof type === "object" ? h("select", {}, Object.entries(type).map(([a, b]) => h("option", { value: a }, b)))
      : h("input", { type: type || "text", step: type === "number" && "any" });
    if (type !== "area") input.value = v;
    inputs[k] = [input, type];
    return h("label", {}, label, input);
  });
  const send = async e => {
    e.preventDefault();
    try {
      await save(Object.fromEntries(Object.entries(inputs).map(([k, [i, t]]) => [k, t === "number" ? i.value === "" ? null : +i.value : i.value])));
      $("dialog").close();
      await refresh();
    } catch (err) { msg.textContent = err.message; }
  };
  $("dialog").replaceChildren(h("form", { onsubmit: send }, h("h2", {}, title), rows, msg, h("div", { class: "row" }, h("button", { type: "button", onclick: () => $("dialog").close() }, "Annuler"), h("button", { class: "main" }, "Enregistrer"))));
  $("dialog").showModal();
}

// ---------- navigation ----------
const PAGES = [["", "Accueil", home], ["seances", "Séances", sessions], ["plan", "Plan", planPage], ["forme", "Forme", fitness], ["carnet", "Carnet", journal]];
let turn = 0;
async function render() {
  const mine = ++turn, [page, ...rest] = location.hash.replace(/^#\/?/, "").split("/"), arg = decodeURIComponent(rest.join("/"));
  const active = { seance: "seances", note: "carnet" }[page] ?? page;
  $("nav").replaceChildren(...PAGES.map(([k, t]) => h("a", { href: "#/" + k, class: k === active && "on", "aria-current": k === active && "page" }, icon(k), h("span", {}, t))));
  tip();
  const content = page === "seance" ? await session(arg) : page === "note" ? await notePage(arg) : (PAGES.find(p => p[0] === page) || PAGES[0])[2]();
  if (mine === turn) $("main").replaceChildren(...content.flat(9).filter(Boolean));
}
async function refresh(quiet) {
  try {
    const r = await fetch("/api/data");
    if (!r.ok) throw new Error((await r.json()).error);
    D = await r.json();
    const { last_sync, error } = D.status;
    $("sync").textContent = error ? "Synchro : " + error : last_sync ? "Synchro le " + last_sync : "Synchro en cours…";
    $("sync").className = error ? "bad" : "";
    if (!quiet) await render();
  } catch (err) {
    $("sync").textContent = "Serveur injoignable";
    $("sync").className = "bad";
    if (!D) $("main").textContent = "Impossible de charger les données : " + err.message;
  }
}
onhashchange = async () => { await render(); scrollTo(0, 0); };
refresh();
setInterval(() => refresh(true), 5 * 60000);
