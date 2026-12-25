/* Keeps an open or remembered page up to date. Every publish writes a new number into /version.txt; when this page carries an older one,
   it reloads itself: at once when it was just opened or is looked at again, otherwise only after 20 seconds without any use. The chosen filters are kept. */
(() => {
  const mine = ((document.currentScript || {}).src || "").split("?v=")[1];
  if (!mine || !window.fetch) return;
  let used = 0, last = 0, stale = "", timer = 0;
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return "off"; } };
  for (const e of ["pointerdown", "keydown", "wheel", "touchstart", "pointermove"]) addEventListener(e, () => { used = Date.now(); }, { passive: true, capture: true });
  function reload() {
    clearTimeout(timer);
    if (!stale) return;
    const tried = store("loc8.tried"); // never in a loop: a page tries the same version once in two minutes
    if (tried === "off") return;
    if (tried) { const [v, t, p] = tried.split("|"); if (v === stale && p === location.pathname && Date.now() - t < 120000) return; }
    const keep = window.LOC8 && window.LOC8.keep ? window.LOC8.keep() : {};
    if (!keep) return; // "Near me" is in use: leave the page alone
    if (Date.now() - used < 20000 && !document.hidden) { timer = setTimeout(reload, 5000); return; }
    store("loc8.tried", stale + "|" + Date.now() + "|" + location.pathname);
    store("loc8.keep", JSON.stringify({ p: location.pathname, y: scrollY, ...keep }));
    location.reload();
  }
  async function check() {
    if (Date.now() - last < 15000) return;
    last = Date.now();
    try {
      const r = await fetch("/version.txt?t=" + last, { cache: "no-store" }); if (!r.ok) return;
      const v = (await r.text()).trim();
      if (/^\d{12}$/.test(v) && v > mine) { stale = v; reload(); }
    } catch (e) { /* offline: try again later */ }
  }
  check();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  addEventListener("pageshow", (e) => { if (e.persisted) { last = 0; check(); } });
  setInterval(() => { if (!document.hidden) check(); }, 180000);
})();
