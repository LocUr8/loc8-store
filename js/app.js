(function () {
  "use strict";

  const BRANDS = window.BRANDS || {};
  const STORES = (window.STORES || []).slice();
  const PAGE_SIZE = 20;

  const state = {
    brand: "", city: "", district: "", q: "", openNow: false,
    me: null,           // {lat, lng} once the user shares location
    activeId: null,
    shown: PAGE_SIZE
  };

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Strip Vietnamese diacritics so "nguyen hue" matches "Nguyễn Huệ"
  const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  const uniq = (arr) => [...new Set(arr)].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));

  function minutes(hhmm) { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; }
  // true / false, or null when the opening hours are unknown. Always Vietnam time (UTC+7).
  function isOpen(store, now = new Date()) {
    if (!store.open || !store.close) return null;
    const t = (now.getUTCHours() * 60 + now.getUTCMinutes() + 420) % 1440;
    const o = minutes(store.open), c = minutes(store.close);
    if (o === 0 && c >= 1439) return true;
    return c > o ? t >= o && t < c : t >= o || t < c; // handles past-midnight closing
  }
  function hoursLabel(s) { return !s.open ? (s.hours || "") : s.open === "00:00" && s.close === "23:59" ? "Mở cửa 24h" : `${s.open} – ${s.close}`; }
  function haversine(a, b) {
    const R = 6371, toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  const directionsUrl = (s) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;

  const fullAddress = (s) => [s.address, s.district, s.city].filter(Boolean).join(", ");

  // ---------- map ----------
  const map = L.map("map", { zoomControl: true }).setView([16.0, 106.5], 6);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  const markerLayer = L.markerClusterGroup({ disableClusteringAtZoom: 16, spiderfyOnMaxZoom: false, showCoverageOnHover: false, animate: false }).addTo(map);
  const markers = new Map();
  let meMarker = null;

  function pinIcon(store, active) {
    const b = BRANDS[store.brand] || { color: "#555", name: "?" };
    return L.divIcon({
      className: "",
      html: `<div class="pin${active ? " active" : ""}" style="background:${b.color}"><b style="color:${b.ink || "#fff"}">${esc(b.name.charAt(0))}</b></div>`,
      iconSize: active ? [36, 36] : [28, 28],
      iconAnchor: active ? [18, 36] : [14, 28],
      popupAnchor: [0, -30]
    });
  }
  function popupHtml(s) {
    const b = BRANDS[s.brand] || {};
    return `<div class="pop"><h4>${esc(s.name)}</h4>
      <p>${esc(fullAddress(s))}</p>
      <p>${esc([hoursLabel(s), b.category].filter(Boolean).join(" · "))}</p>
      <a href="${directionsUrl(s)}" target="_blank" rel="noopener">Chỉ đường / Directions →</a></div>`;
  }

  // ---------- filters ----------
  function filtered() {
    const q = fold(state.q.trim());
    let list = STORES.filter((s) =>
      (!state.brand || s.brand === state.brand) &&
      (!state.city || s.city === state.city) &&
      (!state.district || s.district === state.district) &&
      (!state.openNow || isOpen(s) === true) &&
      (!q || fold([s.name, s.address, s.district, s.city, (BRANDS[s.brand] || {}).name].join(" ")).includes(q))
    );
    if (state.me) {
      list.forEach((s) => (s._dist = haversine(state.me, s)));
      list.sort((a, b) => a._dist - b._dist);
    } else {
      list.sort((a, b) => a.city.localeCompare(b.city, "vi") || a.district.localeCompare(b.district, "vi") || a.name.localeCompare(b.name, "vi"));
    }
    return list;
  }

  function fillSelect(sel, values, allLabel, current) {
    sel.innerHTML = `<option value="">${allLabel}</option>` +
      values.map((v) => `<option value="${esc(v)}"${v === current ? " selected" : ""}>${esc(v)}</option>`).join("");
  }
  function refreshDropdowns() {
    // cities depend on brand; districts depend on brand + city
    const byBrand = STORES.filter((s) => !state.brand || s.brand === state.brand);
    const cities = uniq(byBrand.map((s) => s.city));
    if (state.city && !cities.includes(state.city)) state.city = "";
    fillSelect($("#citySelect"), cities, "Tất cả / All cities", state.city);

    const districtSel = $("#districtSelect");
    if (state.city) {
      const districts = uniq(byBrand.filter((s) => s.city === state.city).map((s) => s.district));
      if (state.district && !districts.includes(state.district)) state.district = "";
      fillSelect(districtSel, districts, "Tất cả / All wards", state.district);
      districtSel.disabled = false;
    } else {
      state.district = "";
      fillSelect(districtSel, [], "Tất cả / All wards", "");
      districtSel.disabled = true;
    }
    $("#brandSelect").value = state.brand;
  }

  function renderChips() {
    const counts = {};
    STORES.forEach((s) => (counts[s.brand] = (counts[s.brand] || 0) + 1));
    $("#brandChips").innerHTML =
      `<button type="button" class="chip${state.brand ? "" : " active"}" data-brand="">Tất cả <small>${STORES.length}</small></button>` +
      Object.entries(BRANDS).filter(([k]) => counts[k]).map(([k, b]) =>
        `<button type="button" class="chip${state.brand === k ? " active" : ""}" data-brand="${k}">
           <span class="sw" style="background:${b.color}"></span>${esc(b.name)} <small>${counts[k]}</small></button>`).join("");
  }

  // ---------- render ----------
  function render({ fit = true } = {}) {
    const list = filtered();
    $("#resultCount").textContent = list.length;

    // list
    const ul = $("#storeList");
    if (!list.length) {
      ul.innerHTML = `<li class="empty">Không tìm thấy cửa hàng phù hợp.<br>No stores match these filters.</li>`;
    } else {
      ul.innerHTML = list.slice(0, state.shown).map((s) => {
        const b = BRANDS[s.brand] || { name: s.brand, color: "#555" };
        const open = isOpen(s);
        return `<li class="store${s.id === state.activeId ? " active" : ""}" data-id="${s.id}" tabindex="0">
          <div class="store-top">
            <span class="brand-pill" style="background:${b.color};color:${b.ink || "#fff"}">${esc(b.name)}</span>
            ${state.me ? `<span class="dist">${s._dist < 1 ? Math.round(s._dist * 1000) + " m" : s._dist.toFixed(1) + " km"}</span>` : ""}
          </div>
          <h3>${esc(s.name)}</h3>
          <p class="addr">${esc(fullAddress(s))}</p>
          <div class="meta">
            ${open === null ? "" : `<span class="status ${open ? "open" : "closed"}">${open ? "● Đang mở" : "● Đã đóng"}</span>`}
            ${hoursLabel(s) ? `<span>🕒 ${esc(hoursLabel(s))}</span>` : ""}
            ${s.phone ? `<span>📞 ${esc(s.phone)}</span>` : ""}
          </div>
          ${s.tags && s.tags.length ? `<div class="tags">${s.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
          <div class="store-actions">
            <a class="dir" href="${directionsUrl(s)}" target="_blank" rel="noopener">Chỉ đường</a>
            ${s.phone ? `<a href="tel:${esc(s.phone.replace(/\s/g, ""))}">Gọi / Call</a>` : ""}
          </div>
        </li>`;
      }).join("");
    }
    $("#loadMore").hidden = list.length <= state.shown;

    // markers
    markerLayer.clearLayers();
    markers.clear();
    const batch = list.map((s) => {
      const m = L.marker([s.lat, s.lng], { icon: pinIcon(s, s.id === state.activeId), title: s.name })
        .bindPopup(() => popupHtml(s))
        .on("click", () => select(s.id, { fromMap: true }));
      markers.set(s.id, m);
      return m;
    });
    markerLayer.addLayers(batch);

    if (fit) fitTo(list);
  }

  // Remember the wanted view; on phones the map may be hidden and gets it when shown.
  let pendingFit = null;
  function fitTo(points) {
    if (!points.length) return;
    const pts = points.map((s) => [s.lat, s.lng]);
    if (state.me) pts.push([state.me.lat, state.me.lng]);
    pendingFit = L.latLngBounds(pts).pad(0.1);
    applyFit();
  }
  function applyFit() {
    if (!pendingFit || !$("#map").offsetWidth) return;
    map.invalidateSize({ animate: false });
    map.fitBounds(pendingFit, { maxZoom: 15, animate: false });
    pendingFit = null;
  }

  function select(id, { fromMap = false } = {}) {
    const prev = state.activeId;
    state.activeId = id;
    const s = STORES.find((x) => x.id === id);
    if (!s) return;
    [prev, id].forEach((pid) => {
      const m = markers.get(pid); const st = STORES.find((x) => x.id === pid);
      if (m && st) m.setIcon(pinIcon(st, pid === id));
    });
    document.querySelectorAll(".store").forEach((li) => li.classList.toggle("active", Number(li.dataset.id) === id));
    const li = document.querySelector(`.store[data-id="${id}"]`);
    if (fromMap) {
      li && li.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      if (window.matchMedia("(max-width: 860px)").matches) { pendingFit = null; setView("map"); }
      map.setView([s.lat, s.lng], 17, { animate: false });
      const m = markers.get(id); m && m.openPopup();
    }
  }

  function setView(v) {
    $(".locator").dataset.view = v;
    document.querySelectorAll(".mobile-toggle button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    if (v === "map") { map.invalidateSize({ animate: false }); applyFit(); }
  }

  function update(changes, opts) {
    Object.assign(state, changes, { shown: PAGE_SIZE, activeId: null });
    refreshDropdowns();
    renderChips();
    render(opts);
  }

  // ---------- events ----------
  fillSelect($("#brandSelect"), [], "Tất cả thương hiệu / All brands", "");
  $("#brandSelect").innerHTML += Object.entries(BRANDS).map(([k, b]) => `<option value="${k}">${esc(b.name)}</option>`).join("");

  $("#brandSelect").addEventListener("change", (e) => update({ brand: e.target.value }));
  $("#citySelect").addEventListener("change", (e) => update({ city: e.target.value, district: "" }));
  $("#districtSelect").addEventListener("change", (e) => update({ district: e.target.value }));
  let t;
  $("#searchInput").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => update({ q: e.target.value }), 200); });
  $("#openNow").addEventListener("change", (e) => update({ openNow: e.target.checked }));
  $("#brandChips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip"); if (c) update({ brand: c.dataset.brand });
  });
  $("#resetBtn").addEventListener("click", () => {
    $("#searchInput").value = ""; $("#openNow").checked = false;
    if (meMarker) { map.removeLayer(meMarker); meMarker = null; }
    update({ brand: "", city: "", district: "", q: "", openNow: false, me: null });
  });
  $("#loadMore").addEventListener("click", () => { state.shown += PAGE_SIZE; render({ fit: false }); });

  const list = $("#storeList");
  list.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const li = e.target.closest(".store"); if (li) select(Number(li.dataset.id));
  });
  list.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const li = e.target.closest(".store"); if (li) select(Number(li.dataset.id));
  });

  $("#nearMeBtn").addEventListener("click", () => {
    const btn = $("#nearMeBtn");
    if (!navigator.geolocation) { alert("Trình duyệt không hỗ trợ định vị / Geolocation not supported."); return; }
    btn.disabled = true; btn.textContent = "Đang định vị…";
    navigator.geolocation.getCurrentPosition((pos) => {
      btn.disabled = false; btn.textContent = "📍 Gần tôi / Near me";
      const me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (meMarker) map.removeLayer(meMarker);
      meMarker = L.marker([me.lat, me.lng], { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) })
        .bindTooltip("Bạn ở đây / You are here").addTo(map);
      // nearest first: clear city/district so the closest stores anywhere show up
      update({ me, city: "", district: "" }, { fit: false });
      fitTo(filtered().slice(0, 5));
    }, () => {
      btn.disabled = false; btn.textContent = "📍 Gần tôi / Near me";
      alert("Không lấy được vị trí / Couldn't get your location.");
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  document.querySelectorAll(".mobile-toggle button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

  // Deep links: ?brand=kfc&city=Hà Nội
  const params = new URLSearchParams(location.search);
  $("#dataNote").textContent = `${STORES.length.toLocaleString("en")} cửa hàng / stores` + (window.DATA_DATE ? ` · ${window.DATA_DATE}` : "");
  setView("list");
  update({ brand: params.get("brand") || "", city: params.get("city") || "", district: params.get("district") || "" });
})();
