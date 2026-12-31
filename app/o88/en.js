/* Two-language countries: wraps the English half of "local text / English" in <i class="en"> (smaller italics, style.css), also in everything the page adds later.
   Store names and addresses are left alone. pages.py puts this file only on pages whose language has local texts. */
(() => {
  const skip = "script,style,option,textarea,.en,.store h3,.store .addr,.pop h4,.brief strong,.brief span,.nm,.facts strong,.leaflet-control-attribution";
  const all = /(?<=\S |^)\/ (?=\p{L})[^·(:)]*[^·(:)\s]/gu, short = /(?<=\S |^)\/ (?=\p{L})[^·(:),]*[^·(:),\s]/gu; // short: "Cà phê / Coffee, Cần Thơ" ends at the comma
  function one(t) {
    const p = t.parentElement, s = t.data; if (!p || !s.trim() || p.closest(skip)) return;
    const own = p.closest(".pop h4 + p, .cards p"); // an address, except its "Nay / Now" line
    if (own && !p.closest(".areas-line") && !s.startsWith("Nay / Now")) return;
    const out = document.createDocumentFragment(); let from = 0;
    const add = (x) => { const i = document.createElement("i"); i.className = "en"; i.lang = "en"; i.textContent = x; out.append(i); };
    if (t.previousSibling && t.previousSibling.nodeName === "BR" && p.closest(".empty,.notice,.near-note")) add(s);
    else {
      for (const m of s.matchAll(p.closest(".pop,.links,.crumbs,.facts a,.place h1") ? short : all)) { out.append(s.slice(from, m.index)); add(m[0]); from = m.index + m[0].length; }
      if (!from) return;
      out.append(s.slice(from));
    }
    t.replaceWith(out);
  }
  function walk(n) {
    if (n.nodeType === 3) return one(n);
    if (n.nodeType !== 1) return;
    const w = document.createTreeWalker(n, 4), l = []; while (w.nextNode()) l.push(w.currentNode); l.forEach(one);
  }
  walk(document.body);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.isConnected && walk(n)))).observe(document.body, { childList: true, subtree: true });
})();
