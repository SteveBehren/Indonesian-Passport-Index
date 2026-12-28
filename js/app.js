/* Indonesian Passport Index
 * ---------------------------------------------------------------------------
 * Static dashboard. The data is produced by scripts/build-visa-data.js; this
 * file only renders it.
 *
 * Design rules from the brand and web style guide that shape the code:
 *   - The theme follows the system. There is no toggle and no stored theme.
 *   - One selector design (the segmented control), chips only as filters.
 *   - No toasts or alerts: feedback is shown in the content itself.
 *   - Motion explains, then gets out of the way, and respects reduced motion.
 *   - Every layer closes with Escape, the curtain, or its own close control.
 */
(function () {
  "use strict";

  const LS_VISAS = "ipi-visas";
  const LS_DYS = "ipi-dyslexic";
  const HOME = "ID";

  // Lower rank is better access. Used to pick the best status across the
  // passport alone and every second visa the visitor holds.
  const RANK = { visa_free: 0, voa_or_easy_evisa: 1, eta: 2, visa_required: 3 };
  const CATS = ["visa_free", "voa_or_easy_evisa", "eta", "visa_required"];
  const CLS = { visa_free: "free", voa_or_easy_evisa: "voa", eta: "eta", visa_required: "req" };
  const QUICK = ["JP", "SG", "KR", "AU", "SA", "US"];

  const TIER_TEXT = {
    visa_free: "No visa or authorisation is needed before you travel.",
    voa_or_easy_evisa: "Granted on arrival, or online within minutes to a few days.",
    eta: "Apply online for an electronic travel authorisation before you fly.",
    visa_required: "Apply for a visa at an embassy or consulate before you travel.",
  };
  const TIER_DEF = {
    visa_free: "No visa or authorisation is needed before you travel.",
    voa_or_easy_evisa: "Granted on arrival, or online within minutes to a few days, on documents a tourist already carries.",
    eta: "An electronic travel authorisation, applied for online before you fly.",
    visa_required: "A consular visa. This includes eVisas that are an embassy application in digital form, with financial proof, sponsorship or weeks of review.",
  };

  const state = {
    data: null,
    changelog: { entries: [] },
    topoIndex: null,
    world: null,
    byIso: new Map(),
    eff: new Map(),
    visas: new Set(),
    filter: "all",
    onlyUp: false, // show only destinations a second visa improves
    listQ: "",
    full: false, // map open full screen
    selected: null,
    layer: null, // "search" | "menu" | "sheet" | null
    zoomK: 1,
    paths: new Map(),
    svg: null,
    zoom: null,
    mapReady: false,
  };

  /* ================= helpers ================= */

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const compactMQ = window.matchMedia("(max-width: 999px)");
  const isCompact = () => compactMQ.matches;
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function lsSet(key, val) { try { localStorage.setItem(key, val); } catch { /* private mode */ } }

  const DAY_MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  function when(iso, fmt) {
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : fmt.format(d);
  }

  function flag(iso2) {
    if (!iso2 || iso2.length !== 2) return "";
    return String.fromCodePoint(...iso2.toUpperCase().split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }
  const catLabel = (k) => (state.data.categories[k] && state.data.categories[k].label) || k;
  /** What a country asks for in words. A notice replaces the group's name until a second visa changes the rule. */
  const noticeOf = (c, eff) => (c.notice && !eff.upgraded ? c.notice : null);
  const statusLabel = (c, eff) => (noticeOf(c, eff) || { label: catLabel(eff.category) }).label;
  const refLabel = (code) => {
    const v = state.data.referenceVisas.find((r) => r.code === code);
    return v ? v.label.replace(/ Visa$/, "") : code;
  };

  async function loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
    return res.json();
  }

  /** Best status for a country given the second visas currently selected. */
  function effective(country) {
    let best = { category: country.baseline, upgraded: false, via: null, rule: null };
    const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
    for (const code of state.visas) {
      const rule = country.bonus && country.bonus[code];
      if (rule && !(rule.until && today > rule.until) && RANK[rule.status] < RANK[best.category]) {
        best = { category: rule.status, upgraded: true, via: code, rule };
      }
    }
    return best;
  }
  function computeEff() {
    state.eff = new Map(state.data.countries.map((c) => [c.iso2, effective(c)]));
  }
  function counts() {
    const c = { all: state.data.countries.length };
    CATS.forEach((k) => (c[k] = 0));
    state.eff.forEach((e) => c[e.category]++);
    return c;
  }
  const upgrades = () => [...state.eff.values()].filter((e) => e.upgraded).length;
  const shown = (eff) => (state.filter === "all" || eff.category === state.filter) && (!state.onlyUp || eff.upgraded);
  const stayText = (c) => (c.maxStay ? `${c.maxStay} days` : null);

  /* ================= init ================= */

  async function init() {
    initDyslexia();
    bindChrome();

    try {
      const [visaData, topoIndex] = await Promise.all([
        loadJSON("data/visa-data.json"),
        loadJSON("data/topo-index.json"),
      ]);
      state.data = visaData;
      state.topoIndex = topoIndex;
    } catch (err) {
      $("heroLead").textContent = "The data could not load. Check your connection and refresh the page.";
      return;
    }
    state.changelog = await loadJSON("data/changelog.json").catch(() => ({ entries: [] }));
    state.world = await loadJSON("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json").catch(() => null);
    start();
  }

  function start() {
    state.byIso = new Map(state.data.countries.map((c) => [c.iso2, c]));
    restoreState();
    buildSeg();
    buildChips();
    buildLegend();
    buildQuick();
    buildMap();
    renderStatic();
    update();
    if (state.selected) select(state.selected, "restore");
    $("toTop").hidden = false;
  }

  /** Central re-render after anything that changes what the data shows. */
  function update() {
    computeEff();
    if (!upgrades()) state.onlyUp = false;
    renderHero();
    renderGlance();
    renderSeg();
    paintMap();
    renderList();
    renderInspector(false);
    renderReset();
    syncUrl();
  }

  /* ================= state persistence and deep links ================= */

  function restoreState() {
    const valid = new Set(state.data.referenceVisas.map((v) => v.code));
    const params = new URLSearchParams(location.search);
    const fromUrl = (params.get("visa") || "").split(",").map((s) => s.trim().toUpperCase()).filter((c) => valid.has(c));
    let stored = [];
    try { stored = JSON.parse(lsGet(LS_VISAS) || "[]"); } catch { stored = []; }
    const list = fromUrl.length ? fromUrl : Array.isArray(stored) ? stored.filter((c) => valid.has(c)) : [];
    list.forEach((c) => state.visas.add(c));
    const country = (params.get("country") || "").toUpperCase();
    if (state.byIso.has(country)) state.selected = country;
  }

  function syncUrl() {
    try {
      const p = new URLSearchParams();
      if (state.visas.size) p.set("visa", [...state.visas].join(","));
      if (state.selected) p.set("country", state.selected);
      const qs = p.toString();
      history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
    } catch { /* sandboxed frames may refuse */ }
  }

  /* ================= hero, legend, static copy ================= */

  function renderHero() {
    const c = counts();
    const open = c.visa_free + c.voa_or_easy_evisa + c.eta;
    const n = state.visas.size;
    $("heroLead").textContent = n
      ? `With your ${n === 1 ? "visa" : `${n} visas`}, ${open} of ${c.all} destinations need no embassy visa.`
      : `${open} of ${c.all} destinations need no embassy visa. Add a visa you already hold to see what it unlocks.`;
  }

  /** The panel beside the passport, the share bar, and every "upgraded" count. */
  function renderGlance() {
    const c = counts();
    const up = upgrades();
    const open = c.all - c.visa_required;
    const rows = [["No embassy visa", `${open} of ${c.all}`], ["Share of destinations", `${Math.round((open / c.all) * 100)}%`]];
    if (state.visas.size) rows.push(["Upgraded by your visas", String(up)]);
    rows.push(["Updated", when(state.data.generated, DAY_MONTH_YEAR)]);
    $("glance").innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="tnum">${esc(v)}</dd></div>`).join("");
    $("split").innerHTML = CATS.map((k) => `<i class="${CLS[k]}" style="flex-grow:${c[k]}"></i>`).join("");
    $("upBtn").hidden = !up;
    $("upBtn").textContent = `Upgraded ${up}`;
    $("upBtn").setAttribute("aria-pressed", String(state.onlyUp));
  }

  function buildLegend() {
    $("legend").innerHTML =
      CATS.map((k) => `<li><span class="dot ${CLS[k]}"></span>${esc(catLabel(k))}</li>`).join("") +
      `<li><span class="dot home"></span>Indonesia</li>`;
  }

  function renderStatic() {
    const d = state.data;
    const gov = d.countries.filter((c) => c.isOfficialGov).length;
    $("govNote").textContent =
      `${gov} of ${d.countries.length} destinations link to an immigration department, e-visa portal or foreign ministry. ` +
      `The other ${d.countries.length - gov} link to the ${d.fallbackSource.name}, which airlines check at the desk.`;

    $("defs").innerHTML = CATS.map(
      (k) => `<div class="row"><dt><span class="dot ${CLS[k]}"></span>${esc(catLabel(k))}</dt><dd>${esc(TIER_DEF[k])}</dd></div>`
    ).join("");

    $("dataMeta").textContent = `Updated: ${when(d.generated, DAY_MONTH_YEAR)}. ${d.countries.length} destinations tracked.`;
    renderChanges();
  }

  function renderChanges() {
    const entries = (state.changelog && state.changelog.entries) || [];
    if (!entries.length) return;
    $("changeList").innerHTML = entries
      .slice(0, 8)
      .map((e) => {
        const c = state.byIso.get(e.iso2);
        const name = e.name || (c && c.name) || e.iso2;
        let what;
        if (e.type === "category") what = `${catLabel(e.from)} to ${catLabel(e.to)}`;
        else if (e.type === "stay") what = `Allowed stay ${e.from} to ${e.to} days`;
        else what = "Newly tracked";
        return `<li class="change"><span class="change-flag">${flag(e.iso2)}</span><span class="change-body"><b>${esc(name)}</b><span>${esc(what)}</span></span><time datetime="${esc(e.date)}">${esc(when(e.date, DAY_MONTH_YEAR))}</time></li>`;
      })
      .join("");
    $("changes").hidden = false;
  }

  /* ================= segmented control ================= */

  let segCounts = {};
  let countGen = 0;

  function segDefs() {
    return [{ key: "all", label: "All" }, ...CATS.map((k) => ({ key: k, label: catLabel(k) }))];
  }

  function buildSeg() {
    const seg = $("seg");
    seg.innerHTML =
      `<span class="seg-thumb" aria-hidden="true"></span>` +
      segDefs().map((d) => `<button type="button" role="radio" class="seg-btn" data-key="${d.key}" aria-checked="false" tabindex="-1"><span class="seg-n">0</span><span class="seg-l">${esc(d.label)}</span></button>`).join("");

    seg.addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) setFilter(b.dataset.key);
    });

    seg.addEventListener("keydown", (e) => {
      const keys = segDefs().map((d) => d.key);
      let i = keys.indexOf(state.filter);
      if (e.key === "ArrowRight" || e.key === "ArrowDown") i = (i + 1) % keys.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") i = (i - 1 + keys.length) % keys.length;
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = keys.length - 1;
      else return;
      e.preventDefault();
      setFilter(keys[i]);
      seg.querySelector(`[data-key="${keys[i]}"]`).focus();
    });

    // Dragging: the lens follows the pointer and snaps to the nearest option on release.
    let drag = null;
    const geometry = () => {
      const r = seg.getBoundingClientRect();
      const n = segDefs().length;
      return { r, n, w: (r.width - 6) / n };
    };
    seg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, id: e.pointerId, moved: false, at: state.filter };
    });
    seg.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.x) < 6) return;
        drag.moved = true;
        seg.classList.add("dragging");
        try { seg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      const { r, n, w } = geometry();
      const x = Math.max(0, Math.min(e.clientX - r.left - 3 - w / 2, w * (n - 1)));
      seg.querySelector(".seg-thumb").style.transform = `translateX(${x}px)`;
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved;
      drag = null;
      if (!moved) return;
      const { r, n, w } = geometry();
      const x = Math.max(0, Math.min(e.clientX - r.left - 3 - w / 2, w * (n - 1)));
      const idx = Math.round(x / w);
      seg.classList.remove("dragging");
      seg.querySelector(".seg-thumb").style.transform = "";
      setFilter(segDefs()[idx].key);
    };
    seg.addEventListener("pointerup", endDrag);
    seg.addEventListener("pointercancel", (e) => {
      if (!drag) return;
      drag = null;
      seg.classList.remove("dragging");
      seg.querySelector(".seg-thumb").style.transform = "";
    });
  }

  function setFilter(key) {
    if (state.filter === key) { renderSeg(); return; }
    state.filter = key;
    renderSeg();
    paintMap();
    renderList();
    renderReset();
  }

  function renderSeg() {
    const seg = $("seg");
    const c = counts();
    const defs = segDefs();
    seg.style.setProperty("--n", defs.length);
    seg.style.setProperty("--i", Math.max(0, defs.findIndex((d) => d.key === state.filter)));
    seg.querySelectorAll(".seg-btn").forEach((b) => {
      const on = b.dataset.key === state.filter;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
      const el = b.querySelector(".seg-n");
      const to = c[b.dataset.key];
      const from = segCounts[b.dataset.key];
      if (from == null) el.textContent = String(to);
      else animateCount(el, from, to);
    });
    segCounts = c;
  }

  /** Counts change when a visa is toggled; animating shows what moved. */
  function animateCount(el, from, to) {
    const gen = ++countGen;
    el.dataset.gen = String(gen);
    if (from === to || reduced()) { el.textContent = String(to); return; }
    const start = performance.now();
    const dur = 400;
    function step(now) {
      if (el.dataset.gen !== String(gen)) return; // superseded by a newer change
      const p = Math.min(1, (now - start) / dur);
      el.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = String(to);
    }
    requestAnimationFrame(step);
  }

  /* ================= chips and reset ================= */

  function buildChips() {
    const wrap = $("chips");
    wrap.innerHTML = state.data.referenceVisas
      .map((v) => `<button type="button" class="chip" data-visa="${esc(v.code)}" aria-pressed="false"><span class="chip-flag">${v.flag}</span>${esc(refLabel(v.code))}</button>`)
      .join("");
    wrap.addEventListener("click", (e) => {
      const b = e.target.closest(".chip");
      if (!b) return;
      const code = b.dataset.visa;
      if (state.visas.has(code)) state.visas.delete(code);
      else state.visas.add(code);
      lsSet(LS_VISAS, JSON.stringify([...state.visas]));
      update();
    });
  }

  function renderReset() {
    wrapChips();
    const touched = state.filter !== "all" || state.onlyUp || state.listQ || state.visas.size > 0 || state.selected || state.zoomK > 1.001;
    $("resetBtn").hidden = !touched;
  }
  function wrapChips() {
    $("chips").querySelectorAll(".chip").forEach((b) => b.setAttribute("aria-pressed", String(state.visas.has(b.dataset.visa))));
  }

  function reset() {
    state.filter = "all";
    state.onlyUp = false;
    state.listQ = $("listQ").value = "";
    state.visas.clear();
    lsSet(LS_VISAS, "[]");
    state.zoomK = 1;
    if (state.svg) state.svg.transition().duration(reduced() ? 0 : 320).call(state.zoom.transform, d3.zoomIdentity);
    const had = state.selected;
    state.selected = null;
    if (had && state.layer === "sheet") closeSheet(() => renderInspector(false));
    markSelected();
    update();
  }

  /* ================= map ================= */

  function buildMap() {
    const well = $("mapWell");
    if (!state.world) {
      well.innerHTML = `<p class="insp-empty">The map could not load. The destinations list has everything the map shows.</p>`;
      return;
    }
    const svg = d3.select("#worldMap");
    state.svg = svg;
    const g = svg.append("g");

    // Antarctica takes a third of the height and has no entry rules, so it is left off.
    const all = topojson.feature(state.world, state.world.objects.countries).features.filter((f) => String(f.id) !== "010");
    const fc = { type: "FeatureCollection", features: all };
    const projection = d3.geoNaturalEarth1().fitWidth(952, fc);
    const t = projection.translate();
    projection.translate([t[0] + 4, t[1] + 4]);
    const path = d3.geoPath(projection);
    const b = path.bounds(fc);
    const H = Math.ceil(b[1][1] + 4);
    svg.attr("viewBox", `0 0 960 ${H}`);

    const idToIso = new Map();
    Object.entries(state.topoIndex).forEach(([iso2, entry]) => {
      const id = entry && typeof entry === "object" ? entry.id : entry;
      if (id != null) idToIso.set(String(id), iso2);
    });

    // A few shapes (Kosovo) have no numeric id in the topology, so they are matched by name.
    const byName = new Map(Object.entries(state.topoIndex).filter(([, e]) => e && /NOID/.test(e.id)).map(([iso2, e]) => [e.name, iso2]));
    const isoOf = (d) => idToIso.get(String(d.id)) || (d.id == null ? byName.get(d.properties && d.properties.name) : undefined);

    g.selectAll("path")
      .data(all)
      .join("path")
      .attr("d", path)
      .each(function (d) {
        const iso = isoOf(d);
        if (iso) { this.dataset.iso2 = iso; (state.paths.get(iso) || state.paths.set(iso, []).get(iso)).push(this); }
      })
      .on("click", (event, d) => {
        const iso = isoOf(d);
        if (iso && state.byIso.has(iso)) select(iso, "map");
      })
      .on("pointerenter", (event, d) => {
        if (event.pointerType !== "mouse") return; // there is no hover state to leave on touch
        const iso = isoOf(d);
        if (state.byIso.has(iso)) showTip(event, iso);
      })
      .on("pointermove", (event, d) => {
        if (event.pointerType !== "mouse") return;
        if (state.byIso.has(isoOf(d))) moveTip(event);
      })
      .on("pointerleave", hideTip)
      .on("pointercancel", hideTip);

    // Zoom: buttons, pinch, or Ctrl/Cmd and scroll. A plain scroll must still scroll the page.
    state.zoom = d3.zoom()
      .scaleExtent([1, 8])
      .extent([[0, 0], [960, H]])
      .translateExtent([[0, 0], [960, H]])
      .filter((event) => {
        if (event.type === "wheel") return event.ctrlKey || event.metaKey;
        if (event.type.startsWith("touch")) return (event.touches && event.touches.length > 1) || state.zoomK > 1.001;
        return !event.button && (!event.ctrlKey || event.type === "wheel");
      })
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
        state.zoomK = event.transform.k;
        svg.style("touch-action", state.zoomK > 1.001 ? "none" : "pan-y");
        hideTip();
        renderReset();
      });
    svg.call(state.zoom).on("dblclick.zoom", null).style("touch-action", "pan-y");

    const dur = () => (reduced() ? 0 : 280);
    $("zoomIn").addEventListener("click", () => svg.transition().duration(dur()).call(state.zoom.scaleBy, 1.6));
    $("zoomOut").addEventListener("click", () => svg.transition().duration(dur()).call(state.zoom.scaleBy, 1 / 1.6));
    $("zoomReset").addEventListener("click", () => svg.transition().duration(dur()).call(state.zoom.transform, d3.zoomIdentity));
    state.mapReady = true;
  }

  function paintMap() {
    if (!state.mapReady) return;
    state.paths.forEach((nodes, iso) => {
      const eff = state.eff.get(iso);
      const cls = [];
      if (iso === HOME) cls.push("is-home");
      else if (eff) {
        cls.push("pick", `c-${CLS[eff.category]}`);
        if (!shown(eff)) cls.push("dim");
      }
      if (iso === state.selected) cls.push("is-selected");
      nodes.forEach((node) => node.setAttribute("class", cls.join(" ")));
    });
    raiseSelected();
  }

  function showTip(event, iso) {
    const c = state.byIso.get(iso);
    const eff = state.eff.get(iso);
    const tip = $("tip");
    tip.innerHTML = `<b>${esc(c.name)}</b> <span>${esc(statusLabel(c, eff))}${c.maxStay ? `, ${c.maxStay} days` : ""}${eff.upgraded ? `. Upgraded by your ${esc(refLabel(eff.via))} visa` : ""}</span>`;
    tip.hidden = false;
    moveTip(event);
  }
  function moveTip(event) {
    const tip = $("tip");
    const r = $("mapWell").getBoundingClientRect();
    const x = Math.min(Math.max(8, event.clientX - r.left + 14), r.width - tip.offsetWidth - 8);
    const y = Math.max(8, event.clientY - r.top - tip.offsetHeight - 12);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }
  function hideTip() { $("tip").hidden = true; }

  /* ================= destinations list and A to Z rail ================= */

  function renderList() {
    const scroller = $("listScroll");
    const keep = scroller.scrollTop;
    const q = state.listQ.trim().toLowerCase();
    const items = state.data.countries
      .filter((c) => shown(state.eff.get(c.iso2)) && (!q || c.name.toLowerCase().includes(q) || c.iso2.toLowerCase() === q))
      .sort((a, b) => a.name.localeCompare(b.name));

    const letters = new Set();
    let last = "";
    const html = items.map((c) => {
      const eff = state.eff.get(c.iso2);
      const L = c.name[0].toUpperCase();
      let head = "";
      if (L !== last && /[A-Z]/.test(L)) { last = L; letters.add(L); head = `<li class="clist-letter" data-letter="${L}" aria-hidden="true">${L}</li>`; }
      const meta = `${statusLabel(c, eff)}${c.maxStay ? `, ${c.maxStay} days` : ""}`;
      return head + `<li><button type="button" class="dest${eff.upgraded ? " up" : ""}" data-iso2="${c.iso2}" aria-current="${c.iso2 === state.selected}"><span class="dest-flag">${flag(c.iso2)}</span><span class="dest-main"><span class="dest-name">${esc(c.name)}</span><span class="dest-meta"><span class="dot ${CLS[eff.category]}"></span>${esc(meta)}</span>${eff.upgraded ? `<span class="dest-meta">With your ${esc(refLabel(eff.via))} visa</span>` : ""}</span>${eff.upgraded ? `<span class="up-tag">Upgraded</span>` : ""}</button></li>`;
    }).join("");

    $("countryList").innerHTML = html || `<li class="list-empty">No destination matches.</li>`;
    scroller.scrollTop = keep;

    const plain = state.filter === "all" && !state.onlyUp && !q;
    $("listTitle").textContent = plain ? `All ${items.length} destinations`
      : `${items.length} ${items.length === 1 ? "destination" : "destinations"}${state.filter === "all" ? "" : `: ${catLabel(state.filter)}`}`;
    $("listAll").hidden = plain;
    $("azRail").hidden = items.length < 16; // a short list does not need an index, and 26 letters would not fit
    buildRail(letters);
  }

  function buildRail(available) {
    const rail = $("azRail");
    const bubble = $("azBubble");
    const scroller = $("listScroll");
    rail.innerHTML = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => `<button type="button" tabindex="-1" data-letter="${l}"${available.has(l) ? "" : " disabled"}>${l}</button>`).join("");
    rail.__available = available;

    if (rail.dataset.bound === "1") return;
    rail.dataset.bound = "1";

    const jump = (letter) => {
      const target = scroller.querySelector(`.clist-letter[data-letter="${letter}"]`);
      if (!target) return;
      // Rect deltas, not offsetTop: the offsetParent chain differs between scroller and child.
      const top = scroller.scrollTop + (target.getBoundingClientRect().top - scroller.getBoundingClientRect().top) - 4;
      // A tap must land immediately, so this overrides any smooth scrolling.
      scroller.scrollTo({ top, behavior: "instant" });
      bubble.textContent = letter;
      bubble.classList.add("on");
    };
    const letterAt = (y, target) => {
      const direct = target && target.closest && target.closest("button[data-letter]");
      if (direct) return direct.dataset.letter;
      let best = null, dist = Infinity;
      rail.querySelectorAll("button").forEach((b) => {
        const r = b.getBoundingClientRect();
        const d = Math.abs(y - (r.top + r.bottom) / 2);
        if (d < dist) { dist = d; best = b; }
      });
      return best && best.dataset.letter;
    };
    let dragging = false;
    const go = (e) => { const l = letterAt(e.clientY, e.target); if (l && rail.__available.has(l)) jump(l); };
    rail.addEventListener("pointerdown", (e) => { dragging = true; rail.setPointerCapture(e.pointerId); go(e); });
    rail.addEventListener("pointermove", (e) => { if (dragging) go(e); });
    ["pointerup", "pointercancel"].forEach((ev) => rail.addEventListener(ev, () => { dragging = false; bubble.classList.remove("on"); }));
  }

  /* ================= selection and the inspector ================= */

  let lastTrigger = null;

  function select(iso2, via) {
    if (!state.byIso.has(iso2)) return;
    state.selected = iso2;
    if (via === "list" || via === "search") lastTrigger = document.activeElement;
    markSelected();
    renderInspector(true);
    renderReset();
    syncUrl();
    if (isCompact()) openSheet();
    else if (via === "list" || via === "search") { const h = $("inspTitle"); if (h) h.focus({ preventScroll: true }); }
    if (!isCompact() && !state.full && (via === "list" || via === "search")) bringMapIntoView();
  }

  function deselect() {
    const was = state.selected;
    state.selected = null;
    markSelected();
    renderReset();
    syncUrl();
    // On phones the sheet must finish sliding out before its content is swapped for the empty state.
    if (state.layer === "sheet") closeSheet(() => renderInspector(false));
    else {
      const hadFocus = $("inspector").contains(document.activeElement);
      renderInspector(false);
      // The list takes its place back, so focus returns to the row it was opened from.
      if (hadFocus && !state.full) {
        const row = $("countryList").querySelector(`.dest[data-iso2="${was}"]`);
        if (row) row.focus({ preventScroll: true });
      }
    }
  }

  /** On large screens the details cover the list, so the list must leave the tab order. */
  function syncSide() {
    $("inspector").classList.toggle("has-sel", !!state.selected);
    $("destinations").inert = state.full || (!!state.selected && !isCompact());
  }

  function markSelected() {
    state.paths.forEach((nodes, iso) => nodes.forEach((n) => n.classList.toggle("is-selected", iso === state.selected)));
    raiseSelected();
    $("countryList").querySelectorAll(".dest").forEach((b) => b.setAttribute("aria-current", String(b.dataset.iso2 === state.selected)));
  }

  function raiseSelected() {
    (state.paths.get(state.selected) || []).forEach((n) => n.parentNode && n.parentNode.appendChild(n)); // draw the outline above its neighbours
  }

  function bringMapIntoView() {
    const r = $("mapTile").getBoundingClientRect();
    if (r.bottom < 140 || r.top > window.innerHeight - 200) {
      $("mapTile").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
    }
  }

  function shareLink(c) {
    if (!/^https?:$/.test(location.protocol)) return null;
    const p = new URLSearchParams();
    if (state.visas.size) p.set("visa", [...state.visas].join(","));
    p.set("country", c.iso2);
    return `${location.origin}${location.pathname}?${p.toString()}`;
  }

  function renderInspector(animate) {
    const body = $("inspBody");
    const c = state.byIso.get(state.selected);
    syncSide();
    if (!c) {
      if (sheetTimer) return; // the sheet is still sliding out; its teardown renders the empty state
      body.innerHTML = `<div class="insp-empty"><p>Select a country on the map, or in the list, to see its requirement, allowed stay and official source.</p></div>`;
      return;
    }
    const eff = state.eff.get(c.iso2);
    const cat = eff.category;
    const notice = noticeOf(c, eff);
    const box = cat === "visa_free" ? "ok" : cat === "visa_required" ? "bad" : "";
    const stay = stayText(c);
    const gov = c.isOfficialGov;

    const unlocked = eff.upgraded
      ? `<p>Unlocked by your ${esc(refLabel(eff.via))} visa.</p>${eff.rule && eff.rule.conditions ? `<p>${esc(eff.rule.conditions)}</p>` : ""}`
      : "";

    const facts = [["Allowed stay", stay || "See the official source"]];
    if (eff.upgraded) facts.push(["Passport only", c.notice ? c.notice.label : catLabel(c.baseline)]);

    body.innerHTML = `
      <div class="insp-main">
      <div class="insp-head">
        <span class="insp-flag">${flag(c.iso2)}</span>
        <div class="insp-name"><h2 tabindex="-1" id="inspTitle">${esc(c.name)}</h2><span>${esc(c.iso2)}</span></div>
        <button type="button" class="icon-btn" id="inspClose" aria-label="Close details"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button>
      </div>
      <div class="result ${box}">
        <h3>${box ? "" : `<span class="dot ${CLS[cat]}"></span>`}${esc(statusLabel(c, eff))}</h3>
        <p>${esc(notice ? notice.text : TIER_TEXT[cat])}</p>
        ${unlocked}
      </div>
      <dl class="facts">${facts.map((f) => `<div><dt>${esc(f[0])}</dt><dd>${esc(f[1])}</dd></div>`).join("")}</dl>
      ${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}
      ${c.overrideReason ? `<p class="note"><span class="label">Why this is visa required</span>${esc(c.overrideReason)}</p>` : ""}
      </div>
      <div class="insp-foot">
      <div class="insp-actions">
        <a class="btn btn-primary" href="${esc(c.official.url)}" target="_blank" rel="noopener noreferrer">${gov ? "Check official source" : "Check IATA Travel Centre"}<svg class="ico" aria-hidden="true"><use href="#i-out"/></svg></a>
        <button type="button" class="btn btn-secondary btn-sm" id="inspCopy">Copy summary</button>
      </div>
      <p class="insp-src">Source: ${esc(c.official.name)}. Updated: ${esc(when(state.data.generated, DAY_MONTH_YEAR))}.</p>
      </div>`;

    $("inspClose").addEventListener("click", deselect);
    $("inspCopy").addEventListener("click", (e) => copySummary(c, eff, e.currentTarget));

    if (animate && !reduced()) {
      body.classList.remove("swap");
      void body.offsetWidth;
      body.classList.add("swap");
    }
  }

  function copySummary(c, eff, btn) {
    const stay = stayText(c);
    const link = shareLink(c);
    const text = [
      `${c.name}: ${statusLabel(c, eff)} for Indonesian passport holders.`,
      noticeOf(c, eff) ? noticeOf(c, eff).text : null,
      stay ? `Allowed stay: ${stay}.` : null,
      eff.upgraded ? `Unlocked by: ${refLabel(eff.via)} visa.` : null,
      `Official source: ${c.official.url}`,
      link ? `Link: ${link}` : null,
      "Not legal advice. Confirm with the official source before you travel.",
    ].filter(Boolean).join("\n");

    const done = (ok) => {
      btn.textContent = ok ? "Copied" : "Copy failed, select the text instead";
      setTimeout(() => { if (btn.isConnected) btn.textContent = "Copy summary"; }, 2000);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => done(true), () => fallbackCopy());
    } else fallbackCopy();

    function fallbackCopy() {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      document.body.removeChild(ta);
      done(ok);
    }
  }

  /* ================= layers: flyouts, curtain, sheet ================= */

  const FLY = { search: { btn: "searchBtn", panel: "searchPanel" }, menu: { btn: "menuBtn", panel: "menuPanel" } };
  let curtainTimer = null;
  let sheetTimer = null;

  function showCurtain(asSheet) {
    const c = $("curtain");
    clearTimeout(curtainTimer);
    c.hidden = false;
    c.classList.toggle("sheet", asSheet);
    requestAnimationFrame(() => c.classList.add("on"));
  }
  function hideCurtain() {
    const c = $("curtain");
    c.classList.remove("on");
    clearTimeout(curtainTimer);
    curtainTimer = setTimeout(() => { c.hidden = true; c.classList.remove("sheet"); }, 320);
  }
  function lock(on) {
    document.body.classList.toggle("layer-open", on);
    $("main").inert = on && state.layer !== "sheet";
    $("foot").inert = state.full || (on && state.layer !== "sheet");
  }

  function openFly(name) {
    if (state.layer === name) { closeLayer(); return; }
    if (state.layer) closeLayer(true);
    state.layer = name;
    const { btn, panel } = { btn: $(FLY[name].btn), panel: $(FLY[name].panel) };
    panel.inert = false;
    panel.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    showCurtain(false);
    lock(true);
    if (name === "search") {
      $("q").value = "";
      runSearch("");
      if (finePointer()) setTimeout(() => $("q").focus(), 80);
    }
  }

  function closeFlyPanel(name, restoreFocus) {
    const btn = $(FLY[name].btn);
    const panel = $(FLY[name].panel);
    const hadFocus = panel.contains(document.activeElement);
    panel.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    setTimeout(() => { if (!panel.classList.contains("open")) panel.inert = true; }, 360);
    if (hadFocus && restoreFocus) btn.focus();
  }

  /** Close whatever layer is open. `keepCurtain` is used when another layer opens straight after. */
  function closeLayer(keepCurtain) {
    const l = state.layer;
    if (!l) return;
    if (l === "sheet") { closeSheet(null); return; }
    state.layer = null;
    closeFlyPanel(l, !keepCurtain);
    if (!keepCurtain) { hideCurtain(); lock(false); }
  }

  function openSheet() {
    if (state.layer && state.layer !== "sheet") closeLayer(true);
    clearTimeout(sheetTimer);
    sheetTimer = null;
    state.layer = "sheet";
    $("inspector").classList.add("open");
    document.body.classList.add("sheet-open");
    showCurtain(true);
    lock(true);
    const h = $("inspTitle");
    if (h) setTimeout(() => h.focus({ preventScroll: true }), 60);
  }

  /** Slide the sheet out, then run `done`. Reopening before the timer fires cancels the teardown. */
  function closeSheet(done) {
    const insp = $("inspector");
    if (state.layer !== "sheet") { if (done) done(); return; }
    state.layer = null;
    insp.classList.remove("open");
    document.body.classList.remove("sheet-open");
    hideCurtain();
    lock(false);
    clearTimeout(sheetTimer);
    const finish = () => { sheetTimer = null; if (done) done(); };
    if (reduced()) finish(); else sheetTimer = setTimeout(finish, 360);
    if (lastTrigger && lastTrigger.isConnected && document.contains(lastTrigger)) { try { lastTrigger.focus({ preventScroll: true }); } catch { /* ignore */ } }
    lastTrigger = null;
  }

  /* ================= full-screen map ================= */

  // The page fills the window through CSS, so this works where browsers have no
  // full-screen mode for page elements (iPhone). Where they do, the browser's bars go too.
  // The visa chips move into the map tile, so a visa can be switched on while looking at the map.
  function setFull(on) {
    if (state.full === on) return;
    state.full = on;
    document.body.classList.toggle("map-full", on);
    [$("gnav"), $("passport"), $("sources"), $("foot"), $("split"), $("seg"), document.querySelector(".intro"), $("toTop")].forEach((n) => { n.inert = on; });
    if (on) $("mapTile").insertBefore($("visaRow"), $("mapWell"));
    else $("explore").before($("visaRow"));
    syncSide();
    const btn = $("fullBtn");
    btn.setAttribute("aria-label", on ? "Close the full-screen map" : "Open the map full screen");
    btn.title = on ? "Close full screen" : "Full screen";
    btn.querySelector("use").setAttribute("href", on ? "#i-close" : "#i-full");
    hideTip();
    if (state.mapReady) {
      // On an upright phone the whole world is a thin strip, so the map opens closer in, on Indonesia.
      const r = $("mapWell").getBoundingClientRect();
      const home = state.paths.get(HOME);
      if (on && home && r.height > r.width) {
        const b = home[0].getBBox();
        state.svg.call(state.zoom.transform, d3.zoomIdentity);
        state.svg.call(state.zoom.scaleTo, 2.4);
        state.svg.call(state.zoom.translateTo, b.x + b.width / 2, b.y + b.height / 2);
      } else if (!on) state.svg.call(state.zoom.transform, d3.zoomIdentity);
    }
    const root = document.documentElement;
    if (on && root.requestFullscreen) root.requestFullscreen().then(() => { if (!state.full && document.fullscreenElement) document.exitFullscreen(); }, () => { /* the CSS version is already showing */ });
    else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  /* ================= search ================= */

  function buildQuick() {
    $("quickList").innerHTML = QUICK.filter((iso) => state.byIso.has(iso))
      .map((iso) => `<li><a href="?country=${iso}" data-iso2="${iso}">${esc(state.byIso.get(iso).name)}<svg class="ico" aria-hidden="true"><use href="#i-chev"/></svg></a></li>`).join("");
  }

  function runSearch(raw) {
    if (!state.data) return;
    const q = raw.trim().toLowerCase();
    $("qClear").hidden = !q;
    $("quick").hidden = !!q;
    const list = $("results");
    if (!q) { list.innerHTML = ""; $("qEmpty").hidden = true; return; }
    const hits = state.data.countries
      .filter((c) => c.name.toLowerCase().includes(q) || c.iso2.toLowerCase() === q)
      .sort((a, b) => {
        const A = a.name.toLowerCase().startsWith(q) ? 0 : 1;
        const B = b.name.toLowerCase().startsWith(q) ? 0 : 1;
        return A - B || a.name.localeCompare(b.name);
      })
      .slice(0, 8);
    $("qEmpty").hidden = hits.length > 0;
    list.innerHTML = hits.map((c) => {
      const eff = state.eff.get(c.iso2);
      const meta = `${statusLabel(c, eff)}${c.maxStay ? `, ${c.maxStay} days` : ""}`;
      return `<li><button type="button" class="res" data-iso2="${c.iso2}"><span class="dest-flag">${flag(c.iso2)}</span><span class="res-name">${esc(c.name)}</span><span class="res-meta">${esc(meta)}</span><span class="dot ${CLS[eff.category]}"></span></button></li>`;
    }).join("");
  }

  function pickFromSearch(iso) {
    const trigger = $("searchBtn");
    closeLayer();
    lastTrigger = trigger;
    select(iso, "search");
  }

  /* ================= chrome: navigation, keyboard, scroll ================= */

  function initDyslexia() {
    const sw = $("dysSwitch");
    const on = lsGet(LS_DYS) === "1";
    document.documentElement.dataset.dyslexic = on ? "true" : "false";
    sw.setAttribute("aria-checked", String(on));
    const toggle = () => {
      const next = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(next));
      document.documentElement.dataset.dyslexic = next ? "true" : "false";
      lsSet(LS_DYS, next ? "1" : "0");
    };
    sw.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
    sw.closest(".set-row").addEventListener("click", (e) => { if (!sw.contains(e.target)) toggle(); });
  }

  function bindChrome() {
    $("searchBtn").addEventListener("click", () => openFly("search"));
    $("menuBtn").addEventListener("click", () => openFly("menu"));
    $("curtain").addEventListener("click", () => { if (state.layer === "sheet") deselect(); else closeLayer(); });
    $("menuPanel").addEventListener("click", (e) => { if (e.target.closest("a")) closeLayer(); });
    $("resetBtn").addEventListener("click", reset);
    $("listAll").addEventListener("click", () => {
      state.onlyUp = false;
      state.listQ = $("listQ").value = "";
      state.filter = "all";
      update();
    });
    $("upBtn").addEventListener("click", () => { state.onlyUp = !state.onlyUp; update(); $("listScroll").scrollTop = 0; });
    $("listQ").addEventListener("input", (e) => { if (!state.data) return; state.listQ = e.target.value; renderList(); renderReset(); $("listScroll").scrollTop = 0; });
    $("fullBtn").addEventListener("click", () => setFull(!state.full));
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) setFull(false); });

    const q = $("q");
    q.addEventListener("input", () => runSearch(q.value));
    $("qClear").addEventListener("click", () => { q.value = ""; runSearch(""); q.focus(); });
    q.addEventListener("keydown", (e) => {
      const first = $("results").querySelector(".res");
      if (e.key === "Enter" && first) { e.preventDefault(); pickFromSearch(first.dataset.iso2); }
      else if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
    });
    $("results").addEventListener("click", (e) => { const b = e.target.closest(".res"); if (b) pickFromSearch(b.dataset.iso2); });
    $("results").addEventListener("keydown", (e) => {
      const all = [...$("results").querySelectorAll(".res")];
      const i = all.indexOf(document.activeElement);
      if (i < 0) return;
      if (e.key === "ArrowDown") { e.preventDefault(); (all[i + 1] || all[i]).focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (i === 0) q.focus(); else all[i - 1].focus(); }
    });
    $("quickList").addEventListener("click", (e) => { const a = e.target.closest("a"); if (a) { e.preventDefault(); pickFromSearch(a.dataset.iso2); } });

    $("countryList").addEventListener("click", (e) => { const b = e.target.closest(".dest"); if (b) select(b.dataset.iso2, "list"); });

    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && state.data) { e.preventDefault(); setFull(false); openFly("search"); }
      else if (e.key === "Escape") {
        if (state.layer === "sheet") deselect();
        else if (state.layer) closeLayer();
        else if (state.selected) deselect();
        else if (state.full) setFull(false);
      }
    });

    const nav = $("gnav");
    const top = $("toTop");
    const onScroll = () => {
      nav.classList.toggle("is-scrolled", window.scrollY > 4);
      top.classList.toggle("show", window.scrollY > 700);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    top.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }));

    // Crossing the breakpoint with the sheet open must not strand its curtain or scroll lock.
    compactMQ.addEventListener("change", () => {
      syncSide();
      if (state.layer === "sheet" && !isCompact()) {
        state.layer = null;
        $("inspector").classList.remove("open");
        document.body.classList.remove("sheet-open");
        hideCurtain();
        lock(false);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
