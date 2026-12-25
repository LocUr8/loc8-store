(() => {
  const sel = document.getElementById("countrySelect");
  if (sel) sel.addEventListener("change", () => { location.href = sel.value; });
  const el = document.getElementById("map"), P = window.PTS || [];
  if (!el || !P.length || !window.L) return;
  const hover = matchMedia("(hover: hover)").matches, done = {}; let timer = 0;
  // The pop-up of a store: its address with a link on every part, the new ward, links to more stores, directions. Taken from the store's own page.
  function info(name, url, m) {
    if (done[url]) return done[url];
    const d = document.createElement("div"); d.className = "pop";
    const h = document.createElement("h4"), a = document.createElement("a"); a.href = url; a.textContent = name; h.append(a); d.append(h);
    done[url] = d;
    fetch(url).then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => {
      const doc = new DOMParser().parseFromString(t, "text/html"), row = {};
      doc.querySelectorAll(".facts > div").forEach((x) => { row[x.querySelector("dt").firstChild.textContent.trim()] = x.querySelector("dd"); });
      const line = (dd, before, cls) => { if (!dd) return; const p = document.createElement("p"); if (cls) p.className = cls; p.append(before || "", ...document.importNode(dd, true).childNodes); d.append(p); };
      line(row["Địa chỉ"]); line(row["Nay thuộc"], "Nay / Now: "); line(row["Giờ mở cửa"], "Giờ mở cửa / Opening hours: "); line(row["Thêm"], "", "more");
      const go = doc.querySelector("a.btn.primary");
      if (go) { const p = document.createElement("p"), b = document.importNode(go, true); b.className = ""; b.textContent = "Chỉ đường / Directions →"; p.append(b); d.append(p); }
      if (m.isPopupOpen()) m.getPopup().update();
    }).catch(() => { delete done[url]; });
    return d;
  }
  const map = L.map(el, { scrollWheelZoom: false, preferCanvas: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  for (const [lat, lng, color, name, url] of P) {
    const m = L.circleMarker([lat, lng], { radius: 8, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 }).addTo(map);
    m.bindPopup(() => info(name, url, m), { maxWidth: 320, minWidth: 240 });
    if (hover) m.on("mouseover", () => { clearTimeout(timer); timer = setTimeout(() => { if (m.isPopupOpen()) return; const o = m.getPopup().options; o.autoPan = false; m.openPopup(); o.autoPan = true; }, 150); }).on("mouseout", () => clearTimeout(timer));
  }
  if (P.length > 1) map.fitBounds(P.map((p) => [p[0], p[1]]), { padding: [30, 30], maxZoom: 17 }); else map.setView([P[0][0], P[0][1]], 17);
})();
