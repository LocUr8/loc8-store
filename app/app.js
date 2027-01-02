/* Shared store locator. Each country page sets window.LOC8 = { data, v, lang, miles, t: {texts} }. */
(async function () {
  "use strict";
  const cfg = window.LOC8, T = cfg.t;
  const PAGE_SIZE = 20;
  const TAGS = ["Wi-Fi", "Drive-thru", "Outdoor seating"];
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Ignore accents, Vietnamese đ and apostrophes when searching
  const fold = (s) => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").replace(/['’`]/g, "").toLowerCase();
  const num = (n) => n.toLocaleString("en");
  const collator = new Intl.Collator(cfg.lang, { numeric: true });

  $("#countrySelect").addEventListener("change", (e) => { location.href = e.target.value; });

  // ---------- a comma after the shop, building or lot number: "123, Orchard Road" ----------
  // Only commas are added, when shown; the stored data stays as it is. cfg.comma (pages.py) switches it on; Vietnam's data already has them
  // comma:start
  const NUM = "(?:(?:No|Nos|Lot|Blk|Block|Unit|Shop)\\.? *)?#?[A-Z]{0,3}\\d+[A-Za-z]?(?:/\\d+[A-Za-z]?)*(?: ?[-–&] ?#?[A-Z]{0,2}\\d+[A-Za-z]?(?:[/-]\\d+)*)*";
  const ROAD = "(?:Street|St|Avenue|Ave|Av|Road|Rd|Mile|Miles|Highway|Hwy|Line|Court|Place|Way|Drive|Dr|Terrace|Side ?road)";
  const COMMA = new RegExp("(^|, *)(" + NUM + ") +(?!(?:Utama|Borneo|Mont|Shamelin|Speedmart|Somerset|Stor(?:e?y|ies|eys)|Floors?|Levels?|Units?|Hours?|Km|Miles?|Star|and|to|or|of|dan|Ulu|Ilir|Chome|AM|Corners|Points)\\b|" + ROAD + "\\.?(?: *(?:,|#|\\(|$)| +[NSEW]{1,2}\\b)|[A-Z]\\d*(?:,|$)|[-–&/(,.號号¿@+])(?=[^\\d\\s]|\\d+(?:st|nd|rd|th)\\b|\\d+[A-Za-z]? " + ROAD + "\\b)", "gi");
  // zip: how many digits a postcode has where it can stand in front of a town ("42600 Jenjarom")
  const comma = (a, zip) => {
    for (let i = 0; i < 3; i++) a = a.replace(COMMA, (all, pre, n) => (zip && n.length === zip && /^\d+$/.test(n) && (pre || zip > 4)) || (/^[A-Z]+\d+$/i.test(n) && !/^(?:No|Lot|Blk|Block|Unit|Shop)/i.test(n)) ? all : `${pre}${n}, `);
    return a;
  };
  // comma:end
  const commaName = (n) => { const i = n.indexOf(" – "); return i < 0 ? n : n.slice(0, i + 3) + comma(n.slice(i + 3), cfg.comma); };

  // ---------- data ----------
  const getJson = async (f) => {
    const r = await fetch(`${cfg.data}/${f}?v=${cfg.v}`);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return r.json();
  };
  const pagesP = window.LOC8.pages ? fetch(`${window.LOC8.data}/pages.json?v=${window.LOC8.v}`).then((r) => r.json()).catch(() => null) : null;
  let idx;
  try { idx = await getJson("index.json"); }
  catch (e) { $("#storeList").innerHTML = `<li class="empty">${T.error}</li>`; return; }
  const BK = idx.brands.map((b) => b.id);
  const B = Object.fromEntries(idx.brands.map((b) => [b.id, b]));
  const files = [...new Set(idx.regions.map((r) => r.f))];
  const single = files.length === 1; // small countries load in one go
  const stores = [], byId = new Map(), loading = new Map(), ready = new Set();

  function loadFile(f) {
    if (!loading.has(f)) loading.set(f, getJson(f).then((d) => {
      d.s.forEach((a) => {
        const s = { id: stores.length + 1, brand: BK[a[0]], lat: a[1] / 1e5, lng: a[2] / 1e5, name: a[3], address: a[4], region: a[5], city: d.c[a[6]] || "", phone: a[7] || "", hours: d.h[a[8]] || "", tags: a[9] || 0, pc: a[10] || "" };
        if (cfg.comma >= 0) { s.address = comma(s.address, cfg.comma); s.name = commaName(s.name); }
        stores.push(s); byId.set(s.id, s);
      });
      ready.add(f);
    }).catch((e) => { loading.delete(f); throw e; }));
    return loading.get(f);
  }

  // ---------- opening hours (common OpenStreetMap patterns) ----------
  const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const parsed = new Map();
  function parseHours(raw) {
    if (parsed.has(raw)) return parsed.get(raw);
    // "Mo-Sa 08:00-22:00, Su 10:00-16:00", "00:00+", "08:00-18:00+", "24 hours"
    const txt = raw.trim().replace(/([\d+]|off|closed)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/gi, "$1; ").replace(/\b00:00\+/g, (x, i, s) => (/-\s*$/.test(s.slice(0, i)) ? "24:00" : "00:00-24:00")).replace(/(-\s*\d{1,2}:\d\d)\+/g, "$1").replace(/^24 hours$/i, "24/7");
    const D = "(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)";
    const re = new RegExp(`^((?:${D}(?:\\s*-\\s*${D})?(?:\\s*,\\s*|\\s*(?=[\\d:oc])|$))*):?\\s*(.*)$`);
    let week = Array.from({ length: 7 }, () => []), ok = true;
    if (txt === "24/7") week = week.map(() => [[0, 1440]]);
    else for (let rule of txt.split(";")) {
      rule = rule.trim();
      if (!rule || /^(PH|SH)\s/.test(rule)) continue; // public-holiday rules are not evaluated
      const m = rule.match(re), days = new Set();
      if (m[1].trim()) m[1].split(",").forEach((p) => {
        const [a, b] = p.trim().split(/\s*-\s*/); let i = DAYS.indexOf(a); if (i < 0) return;
        const end = b ? DAYS.indexOf(b) : i; if (end < 0) return;
        for (;;) { days.add(i); if (i === end) break; i = (i + 1) % 7; }
      }); else for (let i = 0; i < 7; i++) days.add(i);
      const body = m[2].trim();
      if (/^(off|closed)$/i.test(body)) { days.forEach((d) => (week[d] = [])); continue; }
      const spans = body.split(",").map((x) => x.trim().match(/^(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)$/));
      if (spans.some((x) => !x)) { ok = false; break; }
      const t = spans.map((x) => { const o = x[1] * 60 + +x[2]; let c = x[3] * 60 + +x[4]; if (c <= o) c += 1440; return [o, c]; });
      days.forEach((d) => (week[d] = t));
    }
    const res = ok && (week.some((d) => d.length) || /^(off|closed)$/i.test(txt)) ? week : null;
    parsed.set(raw, res); return res;
  }
  // Current weekday and minute in a store's own time zone
  const clocks = new Map(); let clockAt = 0;
  function localNow(tz) {
    if (Date.now() - clockAt > 20000) { clocks.clear(); clockAt = Date.now(); }
    if (!clocks.has(tz)) {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
      clocks.set(tz, { d: DAYS.indexOf(p.weekday.slice(0, 2)), t: +p.hour * 60 + +p.minute });
    }
    return clocks.get(tz);
  }
  // true / false, or null when the hours are unknown
  function isOpen(s) {
    const w = s.hours && parseHours(s.hours); if (!w) return null;
    const n = localNow(idx.regions[s.region].tz);
    return w[n.d].some(([o, c]) => n.t >= o && n.t < c) || w[(n.d + 6) % 7].some(([, c]) => n.t < c - 1440);
  }
  const hm = (m) => { m %= 1440; return String(m / 60 | 0).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  function hoursLabel(s) { // today's hours
    if (!s.hours) return "";
    const w = parseHours(s.hours); if (!w) return /\d/.test(s.hours) ? s.hours.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, (x) => ({ Mo: "Mon", Tu: "Tue", We: "Wed", Th: "Thu", Fr: "Fri", Sa: "Sat", Su: "Sun" })[x]).replace(/\bPH\b/g, "holidays") : ""; // never codes
    const d = w[localNow(idx.regions[s.region].tz).d];
    if (!d.length) return T.closedToday;
    return d[0][1] - d[0][0] >= 1439 ? T.h24 : d.map(([o, c]) => `${hm(o)} – ${hm(c)}`).join(", ");
  }

  // ---------- distance ----------
  function km(a, b) {
    const r = (d) => d * Math.PI / 180;
    const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
  }
  const kmToBox = (p, [s, w, n, e]) => km(p, { lat: Math.min(n, Math.max(s, p.lat)), lng: Math.min(e, Math.max(w, p.lng)) });
  const distLabel = (d) => cfg.miles ? `${(d * 0.621371).toFixed(1)} mi` : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`;

  // ---------- state ----------
  const state = { brand: "", region: -1, city: "", q: "", openNow: false, me: null, activeId: null, shown: PAGE_SIZE };
  // Large countries start with a list of regions instead of tens of thousands of stores
  const overview = () => !single && state.region < 0 && !state.me && !state.q.trim() && !state.openNow;
  function filesNeeded() {
    if (single) return files;
    if (state.region >= 0) return [idx.regions[state.region].f];
    if (state.me && !state.q.trim()) { // the visitor's region, plus any others close by
      const near = idx.regions.filter(countIn).map((r) => [kmToBox(state.me, r.box), r.f]).sort((a, b) => a[0] - b[0]);
      return [...new Set(near.filter((x, i) => i === 0 || x[0] < 40).map((x) => x[1]))];
    }
    return state.q.trim() || state.openNow ? files : [];
  }

  // ---------- map ----------
  const map = L.map("map"), steps = twoStep(map); // short label first, then the full window: label.js
  const [bs, bw, bn, be] = idx.box;
  map.setView([(bs + bn) / 2, (bw + be) / 2], 5);
  const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, ...(cfg.clear ? { crossOrigin: true } : {}), attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  const NOLOGO = cfg.noLogo || [], LOGO = cfg.logos === 1 ? BK.filter((b) => !NOLOGO.includes(b)) : cfg.logos || []; // without a logo: the letter pin
  const logoVar = (id) => cfg.icons ? ` style="--logo:url(${cfg.icons}${id}.png)"` : "";
  // One standard logo size for each zoom level: small over a whole country, larger among the streets
  const CLEAR = !!cfg.clear; // small circles and logos that keep clear of names and of each other; country by country (pages.py)
  const logoSize = (z) => !CLEAR ? 34 : z <= 8 ? 22 : z <= 11 ? 24 : z <= 14 ? 26 : z <= 16 ? 28 : z === 17 ? 31 : 34;
  const clusters = L.markerClusterGroup({ iconCreateFunction: (c) => {
    const n = c.getChildCount(); // a group of one single brand shows its logo; large mixed groups are not looked through
    let one = state.brand;
    if (!one && n <= 50) { const k = c.getAllChildMarkers(); one = k.every((m) => m.brand === k[0].brand) ? k[0].brand : ""; }
    if (!LOGO.includes(one)) one = "";
    const d = !CLEAR ? (one ? 40 : n < 10 ? 32 : n < 100 ? 37 : n < 1000 ? 42 : 48) : one ? logoSize(c._zoom) : n < 10 ? 20 : n < 100 ? 24 : n < 1000 ? 28 : 34;
    return L.divIcon({ className: "", iconSize: [d, d], html: one ? `<div class="logo-pin"${logoVar(one)}><b>${num(n)}</b></div>` : `<div class="grp">${num(n)}</div>` });
  }, disableClusteringAtZoom: 16, spiderfyOnMaxZoom: false, showCoverageOnHover: false, animate: false }).addTo(map);
  const bubbles = L.layerGroup().addTo(map);
  // Circles with a number step aside to the nearest spot without writing. The map is a picture, so its dark letters are found by looking at it; circles also keep clear of each other and of the pins.
  const SPOTS = [[0, 0]]; // directions, nearest first; straight down is preferred
  for (const r of [1, 1.5, 2, 2.6]) for (let i = 0; i < 12; i++) SPOTS.push([r * Math.sin(i * Math.PI / 6), r * Math.cos(i * Math.PI / 6)]);
  // Stores in the same building lie on top of each other: each logo after the first moves to a free spot beside it, with a fine line to the store's true place
  const ASIDE = [];
  for (const r of [37, 46, 58, 72, 90, 110]) for (let i = 0; i < 16; i++) ASIDE.push([r * Math.sin(i * Math.PI / 8), -r * Math.cos(i * Math.PI / 8), r]);
  function movePin(m, off) { // off: how far from the true place, or null
    const el = m._icon, o = m.options.icon.options; if (!el) return;
    const on = m.sid === state.activeId, [dx, dy] = m.moved = off || [0, 0], logo = el.firstElementChild.matches(".logo-pin");
    if (!off) m.moved = null;
    const d = logo ? logoSize(map.getZoom()) + (on ? 6 : 0) : o.iconSize[0];
    if (logo) { el.style.width = el.style.height = `${d}px`; o.iconSize = [d, d]; o.iconAnchor = [d / 2, d]; }
    el.style.marginLeft = `${dx - d / 2}px`; el.style.marginTop = `${dy - o.iconAnchor[1]}px`; o.popupAnchor = [dx, dy - d + 4];
    let line = el.querySelector(".lead"); if (line) line.remove();
    if (off) {
      const x = d / 2 - dx, y = o.iconAnchor[1] - dy; line = document.createElement("i"); line.className = "lead";
      line.style.cssText = `left:${x}px;top:${y}px;width:${Math.hypot(d / 2 - x, d / 2 - y)}px;transform:rotate(${Math.atan2(d / 2 - y, d / 2 - x)}rad)`; el.append(line);
    }
    if (m.isPopupOpen()) m.getPopup().update();
  }
  function spread(pins, placed, ink, W, H) {
    const z = map.getZoom(), R = logoSize(z) / 2;
    pins = pins.filter((p) => p.x > -80 && p.y > -80 && p.x < W + 80 && p.y < H + 80).sort((a, b) => a.m.sid - b.m.sid);
    const free = [];
    for (const p of pins) { // those settled at this zoom stay where they are while the map is moved
      if (p.m.zoomed === z) { const [dx, dy] = p.m.moved || [0, 0]; placed.push([p.x + dx, p.y + dy, R]); } else free.push(p);
    }
    const wait = [];
    for (const p of free) { if (placed.some(([x, y, r]) => Math.hypot(x - p.x, y - p.y) < r + R - 4)) wait.push(p); else { placed.push([p.x, p.y, R]); p.m.zoomed = z; movePin(p.m, null); } }
    for (const p of wait) {
      let best = null;
      for (const [ax, ay, k] of ASIDE) {
        const q = R / 17, dx = ax * q, dy = ay * q, far = k * q;
        const x = p.x + dx, y = p.y + dy;
        let cost = ink(x, y, R) * .25 + far * .8 + (x < R || y < R || x > W - R || y > H - R ? 30 : 0);
        for (const [ox, oy, or] of placed) { const over = R + or + 2 - Math.hypot(x - ox, y - oy); if (over > 0) cost += 30 + over * 8; }
        if (!best || cost < best[0]) best = [cost, dx, dy, x, y];
      }
      placed.push([best[3], best[4], R]); p.m.zoomed = z; movePin(p.m, [best[1], best[2]]);
    }
  }
  let tidyT = 0, movedAt = Date.now();
  const tidySoon = () => { clearTimeout(tidyT); tidyT = setTimeout(tidy, 80); };
  function tidy() {
    const box = map.getContainer().getBoundingClientRect(), W = Math.round(box.width), H = Math.round(box.height);
    if (!W || !H) return;
    if (tiles.isLoading() && Date.now() - movedAt < 1000) { tidyT = setTimeout(tidy, 250); return; } // give the map picture a second to arrive
    const all = [...map.getPane("markerPane").children].map((el) => ({ el, c: el.firstElementChild }));
    const round = all.filter((m) => m.c && (m.c.matches(".grp, .bubble") || m.c.querySelector("b") && m.c.matches(".logo-pin")));
    if (!all.length) return;
    let sum = null; // running total of dark points, so any square is counted at once
    try {
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const g = cv.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      map.getPane("tilePane").querySelectorAll("img.leaflet-tile-loaded").forEach((t) => { const r = t.getBoundingClientRect(); g.drawImage(t, r.left - box.left, r.top - box.top, r.width, r.height); });
      const px = g.getImageData(0, 0, W, H).data; sum = new Uint32Array((W + 1) * (H + 1));
      for (let y = 0, p = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++, p += 4) {
        const l = px[p] * .3 + px[p + 1] * .59 + px[p + 2] * .11;
        row += l < 90 ? 3 : l < 135 ? 1 : 0;
        sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row;
      }
    } catch (e) { sum = null; } // the map picture may not be read: only keep the circles apart
    const at = (v, m) => Math.max(0, Math.min(m, Math.round(v)));
    const ink = (x, y, r) => { if (!sum) return 0; const a = at(x - r, W), b = at(x + r, W), c = at(y - r, H), d = at(y + r, H), w = W + 1; return sum[d * w + b] - sum[c * w + b] - sum[d * w + a] + sum[c * w + a]; };
    const home = (m) => { const p = L.DomUtil.getPosition(m.el), q = map.containerPointToLayerPoint([0, 0]); return [p.x - q.x, p.y - q.y]; };
    const byEl = new Map([...markers.values()].filter((m) => m._icon).map((m) => [m._icon, m])), pins = [], placed = [];
    all.forEach((e) => { if (round.includes(e) || !e.c) return; const [x, y] = home(e), m = byEl.get(e.el); if (m) pins.push({ m, x, y: y - logoSize(map.getZoom()) / 2 }); else placed.push([x, y - 17, 15]); });
    spread(pins, placed, ink, W, H);
    round.map((m) => ({ ...m, d: m.el.offsetWidth, p: home(m) })).sort((a, b) => b.d - a.d).forEach((m) => {
      const r = m.d / 2, [hx, hy] = m.p, badge = m.c.matches(".logo-pin"); let best = null;
      if (hx < -40 || hy < -40 || hx > W + 40 || hy > H + 40) return;
      for (const [sx, sy] of SPOTS) {
        const dx = sx * (r + 5), dy = sy * (r + 5), x = hx + dx, y = hy + dy;
        let cost = 1.5 * ink(x, y, r + 1) + (badge ? 1.5 * ink(x + r + 1, y - r - 1, 11) : 0) + Math.hypot(dx, dy) * .55 - (sy > 0 ? 2 : 0);
        for (const [ox, oy, or] of placed) { const over = r + or + 1 - Math.hypot(x - ox, y - oy); if (over > 0) cost += 12 + over * 6; }
        if (x > r && x < W - r && y > r && y < H - r || (!sx && !sy)) if (!best || cost < best[0]) best = [cost, dx, dy, x, y];
      }
      placed.push([best[3], best[4], r]);
      m.el.style.marginLeft = `${best[1] - r}px`; m.el.style.marginTop = `${best[2] - r}px`;
    });
  }
  if (CLEAR) { tiles.on("load", tidySoon); map.on("moveend layeradd resize", tidySoon).on("movestart", () => { movedAt = Date.now(); });
  map.on("zoomend", () => markers.forEach((m) => { if (m._icon) movePin(m, null); })); } // the size for the new zoom at once
  const markers = new Map();
  let pendingFit = null, meMarker = null;

  function pinIcon(s, active) {
    const b = B[s.brand];
    if (LOGO.includes(s.brand)) { const d = logoSize(map.getZoom()) + (active ? (CLEAR ? 6 : 8) : 0); return L.divIcon({ className: "", html: `<div class="logo-pin${active ? " active" : ""}"${logoVar(s.brand)}></div>`, iconSize: [d, d], iconAnchor: [d / 2, d], popupAnchor: [0, -30] }); }
    return L.divIcon({
      className: "", html: `<div class="pin${active ? " active" : ""}" style="background:${b.c}"><b style="color:${b.ink}">${esc(b.n.charAt(0))}</b></div>`,
      iconSize: active ? [36, 36] : [28, 28], iconAnchor: active ? [18, 36] : [14, 28], popupAnchor: [0, -30]
    });
  }
  // Countries with a landing page for each store: the store name links to it (same order as the store file)
  const PG = await pagesP;
  const nameHtml = (s) => PG && PG.s[s.id - 1] ? `<a href="${esc(PG.s[s.id - 1])}">${esc(s.name)}</a>` : esc(s.name);
  // The street, ward, district and city named in an address become links to their own pages; those not named follow on a line below
  function addressHtml(s) {
    const text = fullAddress(s), links = PG && PG.x[s.id - 1];
    if (!links) return esc(text);
    const low = text.toLowerCase(), hits = [], rest = [], now = [];
    const flat = (t) => [...t.normalize("NFC")].map((ch) => { const f = fold(ch); return f.length === ch.length ? f : ch; }).join(""); // same length, no accents: "Xuân Thuỷ" and "Xuân Thủy" are one street
    [0, 3, 4, 5, 2, 1].forEach((k) => { // street, former ward, district and province, city; then the new ward
      const i = links[k];
      if (!(i >= 0)) return;
      const [url, name] = PG.p[i], short = name.split(", ")[0];
      let at = -1;
      if (k === 0 && text === text.normalize("NFC") && low.indexOf(short.toLowerCase()) < 0) { // the street, written with other accents or without "Đường"
        const f = flat(text), w = [short, short.replace(/^Đường /, "")].map(flat).find((x) => new RegExp("(?<![\\p{L}\\d])" + x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\d])", "u").test(f));
        if (w) { const p = f.search(new RegExp("(?<![\\p{L}\\d])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\d])", "u")); hits.push({ a: p, b: p + w.length, url }); return; }
      }
      for (const w of k === 1 ? [] : [short, short.replace(/^(Phường|Xã|Quận|Huyện|Thị xã|Thị trấn|Thành phố) (?=\D)/, "")]) {
        for (let p = k ? low.lastIndexOf(w.toLowerCase()) : low.indexOf(w.toLowerCase()); p >= 0 && at < 0; p = k ? (p ? low.lastIndexOf(w.toLowerCase(), p - 1) : -1) : low.indexOf(w.toLowerCase(), p + 1)) // the street from the front, areas from the end ("Hà Nội Centre, …, Hà Nội")
          if (!/[\p{L}\d]/u.test(text[p - 1] || " ") && !/[\p{L}\d]/u.test(text[p + w.length] || " ") && !hits.some((h) => p < h.b && p + w.length > h.a)) { at = p; const pre = k === 3 && text.slice(0, p).match(/(?:^|\s)((?:Phường|Xã|Thị trấn) )$/); hits.push({ a: p - (pre ? pre[1].length : 0), b: p + w.length, url }); }
        if (at >= 0) break;
      }
      if (at < 0 && (k > 0)) (k === 1 || k === 2 ? now : rest).push(`<a href="${esc(url)}">${esc(short)}</a>`);
    });
    if (now.length) rest.push("Nay / Now: " + now.reverse().join(", "));
    let out = "", from = 0;
    for (const h of hits.sort((x, y) => x.a - y.a)) { out += esc(text.slice(from, h.a)) + `<a href="${esc(h.url)}">${esc(text.slice(h.a, h.b))}</a>`; from = h.b; }
    return out + esc(text.slice(from)) + (rest.length ? `<br><span class="areas-line">${rest.join(", ")}</span>` : "");
  }
  const pageLink = (i, label) => `<a href="${esc(PG.p[i][0])}">${esc(label || PG.p[i][1])}</a> (${num(PG.p[i][2])})`;
  const hasPage = (s) => PG && PG.x[s.id - 1];
  // "More": the same brand in the district, the city and the country, all stores of the street, all of the same type
  function moreHtml(s) {
    const x = hasPage(s); if (!x) return "";
    const [street, , city, , dist, , brand, bCity, bDist, type, tCity] = x, b = B[s.brand].n, name = (i) => PG.p[i][1];
    return `<p class="more" translate="no">${[bDist >= 0 && pageLink(bDist, `${b} ${name(dist)}`), pageLink(bCity, `${b} ${name(city)}`), pageLink(brand, `${b} Việt Nam / Vietnam`), street >= 0 && pageLink(street), dist >= 0 && pageLink(dist), pageLink(tCity, `${name(tCity)}, ${name(city)}`), pageLink(type, `${name(type)}, Việt Nam / Vietnam`)].filter(Boolean).join(" · ")}</p>`;
  }
  const typeHtml = (s) => hasPage(s) ? `<a href="${esc(PG.p[hasPage(s)[10]][0])}">${esc(PG.p[hasPage(s)[10]][1])}</a>` : esc(B[s.brand].k);
  // pc is the postcode, or "=" when the address is already complete
  const fullAddress = (s) => s.pc === "=" ? s.address : [s.address, s.city === idx.regions[s.region].n ? "" : s.city, `${idx.regions[s.region].n} ${s.pc}`.trim()].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
  const directionsUrl = (s) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
  const hoursHtml = (s) => { const h = hoursLabel(s); return h && (T.hours && /^\d\d:\d\d/.test(h) ? `${T.hours}: ` : "") + esc(h); };
  // Browser translators rewrite addresses ("123, Nguyễn Huệ" -> "123 Nguyen Hue Street"): keep those in Latin letters as they are
  const asIs = (s) => (/[\u0E00-\u0E7F\u3040-\u9FFF]/.test(s.address) ? "" : ' translate="no"');
  const popupHtml = (s) => `<div class="pop"><h4 translate="no">${nameHtml(s)}</h4><p${asIs(s)}>${addressHtml(s)}</p>
    <p>${[hoursHtml(s), typeHtml(s), ...TAGS.filter((_, i) => s.tags & (1 << i))].filter(Boolean).join(" · ")}</p>${s.phone ? `<p>📞 <a href="tel:${esc(s.phone.replace(/[^\d+]/g, ""))}">${esc(s.phone)}</a></p>` : ""}${moreHtml(s)}
    <a href="${directionsUrl(s)}" target="_blank" rel="noopener">${T.dir} →</a></div>`;
  function fitTo(points, pad = 0.05) { if (points.length) { pendingFit = L.latLngBounds(points).pad(pad); applyFit(); } }
  function applyFit() {
    if (!pendingFit || !$("#map").offsetWidth) return; // the map is hidden on phones until shown
    map.invalidateSize({ animate: false });
    map.options.zoomSnap = 0.25; // closer in: not rounded down to a whole zoom step
    map.fitBounds(pendingFit, { maxZoom: 15, animate: false }); map.options.zoomSnap = 1;
    pendingFit = null;
  }

  // ---------- filters ----------
  const haystack = (s) => s._h || (s._h = fold([s.name, B[s.brand].n, s.address, s.city, PG && PG.x[s.id - 1] ? PG.p[PG.x[s.id - 1][1]][1] : "", idx.regions[s.region].n, s.pc].join(" ")));
  // Vietnam: "Quan 1", "Q1", "Q.1", "District 1" mean that district only (not 10, 11, 12, nor "Quan ... 1" elsewhere); the same for wards and numbered streets; other numbers match whole
  function terms(q) {
    q = fold(q.trim());
    if (cfg.lang !== "vi") return q.split(/\s+/).filter(Boolean);
    const exact = [];
    q = q.replace(/[,;]+/g, " ")
      .replace(/(?<![a-z0-9])(?:(quan|q\.?|district|dist\.?)|(phuong|p\.|ward)|((?:duong |street )?(?:so|no\.?)|street))\s*0*(\d{1,2})(?![a-z0-9])/g, (m, d, w, s, n) => { exact.push(`${d ? "quan" : w ? "phuong" : /^(duong|street)/.test(s) ? "duong so" : "so"} ${n}`); return " "; });
    return [...exact.map((t) => new RegExp(`(?<![a-z0-9])${t.replace(/ (?=\d)/, " 0*")}(?![a-z0-9])`)),
      ...q.split(/\s+/).filter(Boolean).map((w) => /^\d+$/.test(w) ? new RegExp(`(?<!\\d)${w}(?!\\d)`) : w)];
  }
  const hit = (s, w) => typeof w === "string" ? haystack(s).includes(w) : w.test(haystack(s));
  function filtered() {
    const words = terms(state.q);
    const list = stores.filter((s) =>
      (!state.brand || s.brand === state.brand) && (state.region < 0 || s.region === state.region) &&
      (!state.city || s.city === state.city) && words.every((w) => hit(s, w)) &&
      (!state.openNow || isOpen(s) === true));
    if (state.me) {
      list.forEach((s) => (s._d = km(state.me, s)));
      list.sort((a, b) => a._d - b._d);
      // Without search words or a region: stores within 50 km, or the 20 nearest when there are none
      if (!words.length && state.region < 0) return list.slice(0, list.filter((s) => s._d <= 50).length || 20);
    } else if (list.length < 15000) {
      list.sort((a, b) => a.region - b.region || collator.compare(a.city, b.city) || collator.compare(a.name, b.name));
    }
    return list;
  }
  const countIn = (r) => state.brand ? r.b[BK.indexOf(state.brand)] : r.c;
  const options = (all, vals, cur) => `<option value="">${all}</option>` + vals.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(l)}</option>`).join("");
  function refreshDropdowns() {
    const regs = idx.regions.map((r, i) => [i, r.n, countIn(r)]).filter((r) => r[2]).sort((a, b) => collator.compare(a[1].replace(/^TP\. /, ""), b[1].replace(/^TP\. /, "")));
    if (state.region >= 0 && !regs.some((r) => r[0] === state.region)) { state.region = -1; state.city = ""; }
    $("#regionSelect").innerHTML = options(T.allRegions, regs.map((r) => [r[0], `${r[1]} (${num(r[2])})`]), state.region);
    const cities = state.region < 0 ? [] : [...new Set(stores.filter((s) => s.region === state.region && (!state.brand || s.brand === state.brand)).map((s) => s.city))].filter(Boolean).sort(collator.compare);
    if (state.city && cities.length && !cities.includes(state.city)) state.city = "";
    $("#citySelect").innerHTML = options(T.allCities, cities.map((c) => [c, c]), state.city);
    $("#citySelect").disabled = state.region < 0;
    $("#brandSelect").value = state.brand;
    const on3 = !!state.brand + (state.region >= 0) + !!state.city, fbtn = $("#filterBtn"); // phone: how many of the three lists are in use while they are folded away
    if (on3) fbtn.dataset.on = on3; else delete fbtn.dataset.on;
    fbtn.setAttribute("aria-label", fbtn.textContent.trim() + (on3 ? ` (${on3})` : ""));
    $("#brandChips").innerHTML = `<button type="button" class="chip${state.brand ? "" : " active"}" data-brand="">${T.all} <small>${num(idx.total)}</small></button>` +
      idx.brands.map((b) => `<button type="button" class="chip${state.brand === b.id ? " active" : ""}" data-brand="${b.id}">${cfg.icons && !NOLOGO.includes(b.id) ? `<span class="sw logo" style="background-image:url(${cfg.icons}${b.id}.png)!important"></span>` : `<span class="sw${LOGO.includes(b.id) ? " logo" : ""}" style="background:${b.c}"></span>`}<span translate="no">${esc(b.n)}</span> <small>${num(b.x)}</small></button>`).join("");
    const bar = $("#brandChips"), on = bar.querySelector(".chip.active"); // the chosen brand stays in sight in the sliding row
    if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }

  // ---------- render ----------
  let current = [], turn = 0;
  // The left panel stays simple: brand, name, address, today's hours, buttons. All links are in the full window on the map
  function card(s) {
    const b = B[s.brand], open = isOpen(s), hrs = hoursLabel(s);
    return `<li class="store${s.id === state.activeId ? " active" : ""}" data-id="${s.id}" tabindex="0">
      <div class="store-top"><span class="brand-pill" translate="no" style="background:${b.c};color:${b.ink}">${esc(b.n)}</span>${state.me ? `<span class="dist">${distLabel(s._d)}</span>` : ""}</div>
      <h3 translate="no">${esc(s.name)}</h3><p class="addr"${asIs(s)}>${esc(fullAddress(s))}</p>
      ${open !== null || hrs ? `<div class="meta">${open === null ? "" : `<span class="status ${open ? "open" : "closed"}">● ${open ? T.open : T.closed}</span>`}${hrs ? `<span>${esc(hrs)}</span>` : ""}</div>` : ""}
      <div class="store-actions"><a class="dir" href="${directionsUrl(s)}" target="_blank" rel="noopener">${T.dir}</a>${s.phone ? `<a href="tel:${esc(s.phone.replace(/[^\d+]/g, ""))}">${T.call}</a>` : ""}</div></li>`;
  }
  const isFar = () => state.me && current.length && current[0]._d > 100;
  function renderList() {
    $("#storeList").innerHTML = (isFar() ? `<li class="notice">${T.far}</li>` : "") +
      (current.length ? current.slice(0, state.shown).map(card).join("") : `<li class="empty">${T.none}</li>`);
    $("#loadMore").hidden = current.length <= state.shown;
  }
  function renderOverview(fit) {
    const regs = idx.regions.map((r, i) => ({ r, i, n: countIn(r) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
    $("#resultCount").textContent = num(regs.reduce((a, x) => a + x.n, 0));
    $("#storeList").innerHTML = `<li class="notice">${T.pick}</li>` + regs.map((x) => `<li class="region" data-region="${x.i}" tabindex="0"><span>${esc(x.r.n)}</span><small>${num(x.n)}</small>${PG && PG.r[x.r.n] ? ` <a href="${esc(PG.r[x.r.n])}" aria-label="${esc(x.r.n)}">→</a>` : ""}</li>`).join("");
    $("#loadMore").hidden = true;
    regs.forEach((x) => {
      const d = Math.round(CLEAR ? 16 + 4.5 * Math.log10(x.n) : 26 + 6 * Math.log10(x.n)), g = CLEAR ? 26 : 40;
      L.marker([x.r.lat, x.r.lng], { title: `${x.r.n}: ${num(x.n)}`, icon: LOGO.includes(state.brand) ? L.divIcon({ className: "", html: `<div class="logo-pin"${logoVar(state.brand)}><b>${num(x.n)}</b></div>`, iconSize: [g, g] }) : L.divIcon({ className: "", html: `<div class="bubble" style="width:${d}px;height:${d}px">${x.n > 999 ? (x.n / 1000).toFixed(1) + "k" : x.n}</div>`, iconSize: [d, d] }) })
        .on("click", () => update({ region: x.i, city: "" })).addTo(bubbles);
    });
    if (fit) fitTo([[bs, bw], [bn, be]], 0);
  }
  async function render(fit = true) {
    const mine = ++turn, need = filesNeeded();
    if (need.some((f) => !ready.has(f))) $("#storeList").innerHTML = `<li class="empty">${T.loading}</li>`;
    try { await Promise.all(need.map(loadFile)); }
    catch (e) { if (mine === turn) $("#storeList").innerHTML = `<li class="empty">${T.error}</li>`; return; }
    if (mine !== turn) return; // a newer filter change took over
    refreshDropdowns();
    clusters.clearLayers(); bubbles.clearLayers(); markers.clear();
    if (overview()) return renderOverview(fit);
    current = filtered();
    $("#resultCount").textContent = num(current.length);
    renderList();
    clusters.addLayers(current.map((s) => {
      const m = L.marker([s.lat, s.lng], { icon: pinIcon(s, false), alt: s.name }).bindPopup(() => popupHtml(s));
      steps(m, () => `<strong translate="no">${esc(s.name)}</strong><span${asIs(s)}>${esc(fullAddress(s))}</span><small>${esc(T.tip)}</small>`, 34).on("click", () => select(s.id, true));
      m.brand = s.brand; m.sid = s.id; markers.set(s.id, m); return m;
    }));
    if (!fit) return;
    if (state.me && state.region < 0 && current.length && !isFar()) fitTo(current.slice(0, 5).map((s) => [s.lat, s.lng]).concat([[state.me.lat, state.me.lng]]), 0.2);
    else fitTo(current.map((s) => [s.lat, s.lng]));
  }

  function select(id, fromMap) {
    const old = state.activeId, s = byId.get(id), m = markers.get(id);
    state.activeId = id;
    const dress = (k, on) => { k.setIcon(pinIcon(byId.get(k.sid), on)); if (CLEAR) k.setZIndexOffset(on ? 1000 : 0); if (k.moved) movePin(k, k.moved); };
    if (old !== id && markers.has(old)) dress(markers.get(old), false);
    if (m) dress(m, true);
    if (fromMap) {
      const at = current.indexOf(s);
      if (at >= state.shown && at < 400) { state.shown = at + 5; renderList(); }
    } else {
      pendingFit = null;
      if (phone()) { setView("map"); frameIt("map"); }
      map.setView([s.lat, s.lng], 17, { animate: false });
      if (m) m.openPopup();
    }
    document.querySelectorAll(".store").forEach((li) => li.classList.toggle("active", +li.dataset.id === id));
    if (fromMap) { const li = $(`.store[data-id="${id}"]`); if (li) li.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  }
  function setView(v) {
    $(".locator").dataset.view = v;
    document.querySelectorAll(".mobile-toggle button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    if (v === "map") { map.invalidateSize({ animate: false }); applyFit(); }
  }
  // Phone: the list fills the screen between the top bar and the List / Map buttons; the map goes back to the first screen, under the search box and brands
  const phone = () => matchMedia("(max-width: 860px)").matches;
  function frameIt(v) {
    if (!phone()) return;
    if (v === "list") return $(".locator").scrollIntoView({ behavior: "smooth" });
    if ($(".filters").classList.contains("open")) $("#filterBtn").click(); // fold the lists away; the number on the button shows what is still on
    scrollTo({ top: 0, behavior: "smooth" });
  }
  function update(changes, fit) {
    Object.assign(state, changes, { shown: PAGE_SIZE, activeId: null });
    refreshDropdowns();
    return render(fit);
  }

  // ---------- events ----------
  $("#brandSelect").innerHTML = options(T.allBrands, idx.brands.map((b) => [b.id, b.n]), "");
  $("#brandSelect").addEventListener("change", (e) => update({ brand: e.target.value }));
  $("#regionSelect").addEventListener("change", (e) => update({ region: e.target.value === "" ? -1 : +e.target.value, city: "" }));
  $("#citySelect").addEventListener("change", (e) => update({ city: e.target.value }));
  // Search runs on the button or Enter; clearing the box shows everything again
  function showResults() {
    if (phone()) { $("#searchInput").blur(); setView("list"); frameIt("list"); }
  }
  function search() {
    showResults();
    return update({ q: $("#searchInput").value });
  }
  $("#searchBtn").addEventListener("click", search);
  $("#searchInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) search(); });
  $("#searchInput").addEventListener("input", (e) => { if (!e.target.value && state.q) update({ q: "" }); });
  // Near me: the browser asks for the location only when this button is pressed. The location is not stored or sent anywhere.
  const nearBtn = $("#nearBtn"), nearLabel = nearBtn.innerHTML;
  let asking = 0;
  const nearNote = (txt) => { $("#nearNote").innerHTML = txt; $("#nearNote").hidden = !txt; };
  function setMe(me) {
    asking++; nearNote("");
    if (meMarker) map.removeLayer(meMarker);
    meMarker = me && L.marker([me.lat, me.lng], { zIndexOffset: 5000, icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).bindTooltip(T.here).addTo(map);
    state.me = me;
    nearBtn.disabled = false; nearBtn.innerHTML = me ? nearLabel.replace("📍", "✕") : nearLabel;
    nearBtn.setAttribute("aria-pressed", String(!!me));
  }
  nearBtn.addEventListener("click", () => {
    if (state.me) { setMe(null); return update({}); } // second press turns it off
    nearNote("");
    if (!navigator.geolocation) return nearNote(T.noGeo);
    const mine = ++asking;
    nearBtn.disabled = true; nearBtn.textContent = T.locating;
    navigator.geolocation.getCurrentPosition((p) => {
      if (mine !== asking) return; // reset was pressed meanwhile
      setMe({ lat: p.coords.latitude, lng: p.coords.longitude });
      showResults();
      update({ q: $("#searchInput").value, region: -1, city: "" });
    }, (e) => {
      if (mine !== asking) return;
      setMe(null); nearNote(e.code === 1 ? T.denied : T.noGeo);
    }, { timeout: 15000, maximumAge: 300000 });
  });
  $("#openNow").addEventListener("change", (e) => update({ openNow: e.target.checked }));
  $("#brandChips").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) update({ brand: c.dataset.brand }); });
  $("#resetBtn").addEventListener("click", () => {
    $("#searchInput").value = ""; $("#openNow").checked = false; setMe(null);
    update({ brand: "", region: -1, city: "", q: "", openNow: false });
  });
  $("#loadMore").addEventListener("click", () => { state.shown += PAGE_SIZE; renderList(); });
  function pick(e) {
    if (e.target.closest("a")) return;
    const r = e.target.closest(".region"); if (r) return update({ region: +r.dataset.region, city: "" });
    const li = e.target.closest(".store"); if (li) select(+li.dataset.id);
  }
  $("#storeList").addEventListener("click", pick);
  $("#storeList").addEventListener("keydown", (e) => { if (e.key === "Enter") pick(e); });
  document.querySelectorAll(".mobile-toggle button").forEach((b) => b.addEventListener("click", () => { setView(b.dataset.view); frameIt(b.dataset.view); }));

  // Links such as ?brand=kfc&region=Texas open with that filter
  $("#dataNote").textContent = `${num(idx.total)} ${T.stores} · ${idx.date}`;
  const q = new URLSearchParams(location.search), rq = fold(q.get("region") || "");
  const fb = $("#filterBtn"), fp = $(".filters");
  fb.addEventListener("click", () => fb.setAttribute("aria-expanded", String(fp.classList.toggle("open"))));
  const frame = $(".brandbar"); // brand row in its own frame: arrows, mouse wheel, finger
  if (frame) {
    const row = $("#brandChips"), [back, next] = frame.querySelectorAll(".bar-btn");
    const edges = () => {
      const x = row.scrollLeft, end = row.scrollWidth - row.clientWidth;
      frame.classList.toggle("slides", end > 1); frame.classList.toggle("more-l", x > 1); frame.classList.toggle("more-r", x < end - 1);
      back.disabled = x <= 1; next.disabled = x >= end - 1;
    };
    const go = (d) => row.scrollBy({ left: d * row.clientWidth * 0.7, behavior: "smooth" });
    back.addEventListener("click", () => go(-1)); next.addEventListener("click", () => go(1));
    row.addEventListener("scroll", edges, { passive: true });
    row.addEventListener("wheel", (e) => { // at either end the wheel moves the page again
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || (e.deltaY < 0 ? back : next).disabled) return;
      e.preventDefault(); row.scrollLeft += e.deltaMode ? e.deltaY * 30 : e.deltaY;
    }, { passive: false });
    new ResizeObserver(edges).observe(row); new MutationObserver(edges).observe(row, { childList: true }); edges();
  }
  setView(matchMedia("(max-width: 860px)").matches ? "map" : "list"); // phones open on the map
  await update({ brand: B[q.get("brand")] ? q.get("brand") : "", region: rq ? idx.regions.findIndex((r) => fold(r.n).replace(/^tp\.? /, "") === rq.replace(/^tp\.? /, "")) : -1 });
  cfg.keep = () => state.me ? null : { brand: state.brand, region: state.region >= 0 ? idx.regions[state.region].n : "", city: state.city, q: $("#searchInput").value, openNow: state.openNow };
  try { // after fresh.js loaded a new version: back to what the visitor was looking at
    const k = JSON.parse(sessionStorage.getItem("loc8.keep") || "null"); sessionStorage.removeItem("loc8.keep");
    if (k && k.p === location.pathname) {
      const r = k.region ? idx.regions.findIndex((x) => x.n === k.region) : -1;
      $("#searchInput").value = k.q || ""; $("#openNow").checked = !!k.openNow;
      await update({ brand: B[k.brand] ? k.brand : "", region: r, q: k.q || "", openNow: !!k.openNow });
      if (k.city && r >= 0 && [...$("#citySelect").options].some((o) => o.value === k.city)) await update({ city: k.city });
      scrollTo(0, k.y || 0);
    }
  } catch (e) { /* start afresh */ }
  document.body.dataset.ready = "1";
})();
