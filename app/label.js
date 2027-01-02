// Two steps on every map. Mouse: moving over a store shows a short label, a click opens the full window.
// Finger: the first tap shows the short label, the second tap (on the store or on the label) opens the full window.
window.twoStep = (map) => {
  let tip = null, shown = null, finger = false;
  addEventListener("pointerdown", (e) => { finger = e.pointerType !== "mouse"; }, true);
  const hide = () => { if (tip) tip.remove(); tip = shown = null; };
  function full(m) { hide(); m.openPopup(); }
  function show(m, html, up) {
    hide();
    tip = L.tooltip({ direction: "top", offset: m.moved ? [m.moved[0], m.moved[1] - up] : [0, -up], className: finger ? "brief tap" : "brief", opacity: 1 }).setLatLng(m.getLatLng()).setContent(html()).addTo(map);
    shown = m;
    if (!finger) return;
    const el = tip.getElement();
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.on(el, "click", () => full(m));
    // keep the whole label inside the map on a small screen
    const a = el.getBoundingClientRect(), b = map.getContainer().getBoundingClientRect(), g = 8;
    const x = Math.min(0, a.left - b.left - g) || Math.max(0, a.right - b.right + g), y = Math.min(0, a.top - b.top - g);
    if (x || y) map.panBy([x, y]);
  }
  map.on("click zoomstart", hide).on("popupopen", hide);
  // on a phone the full window needs the room of the + and - buttons (style.css)
  map.on("popupopen popupclose", (e) => map.getContainer().classList.toggle("reading", e.type === "popupopen"));
  return (m, html, up) => {
    m.off("click", m._openPopup, m); // Leaflet's own "click opens the pop-up" (1.9.4)
    m.on("mouseover", () => { if (!finger && !m.isPopupOpen()) show(m, html, up); });
    m.on("mouseout", () => { if (!finger && shown === m) hide(); });
    m.on("remove", () => { if (shown === m) hide(); });
    m.on("click", (e) => {
      L.DomEvent.stop(e);
      if (!finger) { hide(); m.togglePopup(); }
      else if (shown === m) full(m);
      else if (m.isPopupOpen()) m.closePopup();
      else { map.closePopup(); show(m, html, up); }
    });
    return m;
  };
};
