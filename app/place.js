(() => {
  const sel = document.getElementById("countrySelect");
  if (sel) sel.addEventListener("change", () => { location.href = sel.value; });
  const el = document.getElementById("map"), P = window.PTS || [];
  if (!el || !P.length || !window.L) return;
  const map = L.map(el, { scrollWheelZoom: false, preferCanvas: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  for (const [lat, lng, color, name, url] of P) {
    const a = document.createElement("a"); a.href = url; a.textContent = name;
    L.circleMarker([lat, lng], { radius: 8, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 }).bindPopup(a).addTo(map);
  }
  if (P.length > 1) map.fitBounds(P.map((p) => [p[0], p[1]]), { padding: [30, 30], maxZoom: 17 }); else map.setView([P[0][0], P[0][1]], 17);
})();
