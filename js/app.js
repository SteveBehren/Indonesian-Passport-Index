/* ============================================================
   Indonesian Passport Index — dashboard logic
   ============================================================ */
(function () {
  "use strict";

  const CATEGORY_RANK = { visa_free: 0, voa_or_easy_evisa: 1, eta: 2, visa_required: 3 };
  const CATEGORY_ORDER = ["visa_free", "voa_or_easy_evisa", "eta", "visa_required"];
  const LS_KEY_VISAS = "ipi-bonus-visas";
  const LS_KEY_THEME = "ipi-theme";
  const MOBILE_BREAKPOINT = 640;

  const state = {
    data: null,          // visa-data.json
    topoIndex: null,     // iso2 -> {id, name}
    world: null,         // topojson
    projection: null,
    path: null,
    svg: null,
    gCountries: null,
    zoom: null,
    bonusVisas: new Set(),  // currently selected reference visa codes, empty = none
    selectedIso2: null,
    activeTab: "all",
    lastCounts: null,     // for animated stat counters
  };

  function flagEmoji(iso2) {
    if (!iso2 || iso2.length !== 2) return "🏳️";
    const A = 0x1f1e6;
    const chars = iso2.toUpperCase().split("").map((c) => String.fromCodePoint(A + (c.charCodeAt(0) - 65)));
    return chars.join("");
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function isMobileViewport() {
    return window.innerWidth <= MOBILE_BREAKPOINT;
  }

  function effectiveStatus(country) {
    const baseRank = CATEGORY_RANK[country.baseline];
    let bestCat = country.baseline;
    let bestRank = baseRank;
    let via = null;
    let viaCode = null;
    if (country.bonus) {
      state.bonusVisas.forEach((code) => {
        const b = country.bonus[code];
        if (!b) return;
        const r = CATEGORY_RANK[b.status];
        if (r < bestRank) {
          bestRank = r;
          bestCat = b.status;
          via = b;
          viaCode = code;
        }
      });
    }
    return { category: bestCat, upgraded: bestCat !== country.baseline, via, viaCode };
  }

  function catColor(cat) {
    const c = state.data.categories[cat];
    return c ? c.color : "var(--c-nodata)";
  }
  function catLabel(cat) {
    const c = state.data.categories[cat];
    return c ? c.label : "No data";
  }

  /* ---------------- Data loading ---------------- */
  async function loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Failed to load " + url);
    return res.json();
  }

  async function init() {
    initTheme();
    const [visaData, topoIndex, world] = await Promise.all([
      loadJSON("data/visa-data.json"),
      loadJSON("data/topo-index.json"),
      loadJSON("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json"),
    ]);
    state.data = visaData;
    state.topoIndex = topoIndex;
    state.world = world;

    restoreBonusVisas();
    populateBonusSelect();
    buildLegend();
    buildMap();
    renderAll();
    bindGlobalEvents();
    initStickyHeader();
    initKeyboardShortcuts();

    const meta = document.getElementById("dataMeta");
    if (meta) meta.textContent = `Dataset last compiled: ${visaData.generated || "n/a"} · ${visaData.countries.length} destinations tracked.`;
  }

  function initTheme() {
    const saved = localStorage.getItem(LS_KEY_THEME);
    if (saved) document.documentElement.setAttribute("data-theme", saved);
    document.getElementById("themeToggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const isDark = cur ? cur === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
      const next = isDark ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem(LS_KEY_THEME, next);
    });
  }

  function initStickyHeader() {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return;
    const onScroll = () => topbar.classList.toggle("is-scrolled", window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  function restoreBonusVisas() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY_VISAS) || "[]");
      const valid = new Set(state.data.referenceVisas.map((rv) => rv.code));
      saved.forEach((code) => { if (valid.has(code)) state.bonusVisas.add(code); });
    } catch (e) { /* ignore malformed storage */ }
  }
  function persistBonusVisas() {
    try { localStorage.setItem(LS_KEY_VISAS, JSON.stringify(Array.from(state.bonusVisas))); } catch (e) { /* storage unavailable */ }
  }

  function populateBonusSelect() {
    const toggle = document.getElementById("bonusVisaToggle");
    const panel = document.getElementById("bonusVisaPanel");

    panel.innerHTML = state.data.referenceVisas.map((rv) => `
      <button type="button" class="ms-option" data-code="${rv.code}" role="option" aria-selected="false">
        <span class="ms-check">✓</span>
        <span class="ms-flag">${rv.flag || ""}</span>
        <span class="ms-label">${rv.label}</span>
      </button>
    `).join("") + `
      <div class="ms-footer"><button type="button" class="ms-clear" id="msClearAll">Clear all</button></div>
    `;

    panel.querySelectorAll(".ms-option").forEach((btn) => {
      btn.addEventListener("click", () => toggleBonusVisa(btn.getAttribute("data-code")));
    });
    document.getElementById("msClearAll").addEventListener("click", () => {
      state.bonusVisas.clear();
      persistBonusVisas();
      refreshBonusUI();
      renderAll();
    });

    toggle.addEventListener("click", () => {
      const open = panel.classList.toggle("hidden") === false;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) document.getElementById("searchResults").classList.add("hidden");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".visa-select-group")) {
        panel.classList.add("hidden");
        toggle.setAttribute("aria-expanded", "false");
      }
    });

    refreshBonusUI();
  }

  function toggleBonusVisa(code) {
    if (state.bonusVisas.has(code)) state.bonusVisas.delete(code);
    else state.bonusVisas.add(code);
    persistBonusVisas();
    refreshBonusUI();
    renderAll();
  }

  function refreshBonusUI() {
    const panel = document.getElementById("bonusVisaPanel");
    const toggleText = document.getElementById("bonusVisaToggleText");
    const hint = document.getElementById("bonusVisaHint");
    const footnoteBonus = document.getElementById("footnoteBonus");
    const selected = state.data.referenceVisas.filter((rv) => state.bonusVisas.has(rv.code));

    panel.querySelectorAll(".ms-option").forEach((btn) => {
      const checked = state.bonusVisas.has(btn.getAttribute("data-code"));
      btn.classList.toggle("checked", checked);
      btn.setAttribute("aria-selected", String(checked));
    });

    if (!selected.length) {
      toggleText.innerHTML = `<span>None selected — baseline passport only</span>`;
      hint.textContent = "";
      footnoteBonus.textContent = "(baseline only)";
    } else {
      toggleText.innerHTML = selected.map((rv) => `<span class="toggle-chip">${rv.flag || ""} ${rv.code}</span>`).join("");
      const names = selected.map((rv) => rv.label).join(" + ");
      hint.textContent = `Simulating access with your ${names} held valid — countries that upgrade are marked "↑".`;
      footnoteBonus.textContent = `+ ${selected.map((rv) => rv.label).join(" + ")} holder bonus`;
    }
  }

  function buildLegend() {
    const legend = document.getElementById("legend");
    legend.innerHTML = "";
    CATEGORY_ORDER.forEach((cat) => {
      const c = state.data.categories[cat];
      const item = document.createElement("div");
      item.className = "legend-item";
      item.innerHTML = `<span class="legend-swatch" style="background:${c.color}"></span>${c.label}`;
      legend.appendChild(item);
    });
    const home = document.createElement("div");
    home.className = "legend-item";
    home.innerHTML = `<span class="legend-swatch" style="background:var(--c-home)"></span>Indonesia (home)`;
    legend.appendChild(home);
  }

  /* ---------------- Map ---------------- */
  function buildMap() {
    const svg = d3.select("#worldMap");
    state.svg = svg;
    const width = 960, height = 500;

    state.projection = d3.geoNaturalEarth1().scale(168).translate([width / 2, height / 2 + 10]);
    state.path = d3.geoPath(state.projection);

    const features = topojson.feature(state.world, state.world.objects.countries).features;

    const g = svg.append("g").attr("class", "countries-g");
    state.gCountries = g;

    // Build iso2 lookup by topo id / name for fast reverse mapping
    const idToIso2 = {};
    const nameToIso2 = {};
    Object.entries(state.topoIndex).forEach(([iso2, info]) => {
      idToIso2[info.id] = iso2;
      nameToIso2[info.name] = iso2;
    });

    g.selectAll("path.country")
      .data(features)
      .join("path")
      .attr("class", "country")
      .attr("d", state.path)
      .attr("data-iso2", (d) => idToIso2[d.id] || nameToIso2[d.properties && d.properties.name] || "")
      .on("mousemove", onCountryHover)
      .on("mouseleave", onCountryLeave)
      .on("click", onCountryClick);

    state.zoom = d3.zoom()
      .scaleExtent([1, 8])
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
      });
    svg.call(state.zoom);

    document.getElementById("shareSummary").addEventListener("click", shareSummary);
    document.getElementById("zoomIn").addEventListener("click", () => svg.transition().duration(200).call(state.zoom.scaleBy, 1.5));
    document.getElementById("zoomOut").addEventListener("click", () => svg.transition().duration(200).call(state.zoom.scaleBy, 1 / 1.5));
    document.getElementById("zoomReset").addEventListener("click", () => svg.transition().duration(300).call(state.zoom.transform, d3.zoomIdentity));
  }

  function countryByIso2(iso2) {
    if (!iso2) return null;
    if (iso2 === state.data.homeIso2) return { home: true, iso2, name: state.data.passport };
    return state.data.countries.find((c) => c.iso2 === iso2) || null;
  }

  function fillForIso2(iso2) {
    if (!iso2) return "var(--c-nodata)";
    if (iso2 === state.data.homeIso2) return "var(--c-home)";
    const country = countryByIso2(iso2);
    if (!country) return "var(--c-nodata)";
    return catColor(effectiveStatus(country).category);
  }

  function paintMap() {
    state.gCountries.selectAll("path.country")
      .classed("is-home", function () { return this.getAttribute("data-iso2") === state.data.homeIso2; })
      .classed("is-selected", function () { return this.getAttribute("data-iso2") === state.selectedIso2; })
      .attr("fill", function () { return fillForIso2(this.getAttribute("data-iso2")); });
  }

  function onCountryHover(event, d) {
    const iso2 = event.currentTarget.getAttribute("data-iso2");
    const tt = document.getElementById("mapTooltip");
    if (iso2 === state.data.homeIso2) {
      tt.innerHTML = `${flagEmoji(iso2)} <strong>${state.data.passport}</strong> <span class="tt-status">home country</span>`;
    } else {
      const country = countryByIso2(iso2);
      if (!country) {
        tt.innerHTML = `<strong>${(d.properties && d.properties.name) || "Unknown"}</strong> <span class="tt-status">no data</span>`;
      } else {
        const eff = effectiveStatus(country);
        tt.innerHTML = `${flagEmoji(iso2)} <strong>${country.name}</strong> <span class="tt-status">${catLabel(eff.category)}${eff.upgraded ? " ↑" : ""}</span>`;
      }
    }
    tt.classList.remove("hidden");
    const wrap = document.querySelector(".map-wrap").getBoundingClientRect();
    tt.style.left = (event.clientX - wrap.left) + "px";
    tt.style.top = (event.clientY - wrap.top) + "px";
  }
  function onCountryLeave() {
    document.getElementById("mapTooltip").classList.add("hidden");
  }
  function onCountryClick(event) {
    const iso2 = event.currentTarget.getAttribute("data-iso2");
    if (!iso2 || iso2 === state.data.homeIso2) return;
    selectCountry(iso2);
  }

  /* ---------------- Detail panel / bottom sheet ---------------- */
  function selectCountry(iso2) {
    state.selectedIso2 = iso2;
    paintMap();
    renderDetail();
    if (isMobileViewport()) {
      openSheet();
    } else {
      document.getElementById("countryDetail").scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
    }
  }

  function deselectCountry() {
    state.selectedIso2 = null;
    paintMap();
    closeSheet();
    renderDetail();
  }

  function openSheet() {
    const el = document.getElementById("countryDetail");
    const backdrop = document.getElementById("sheetBackdrop");
    el.classList.add("as-sheet");
    backdrop.classList.add("visible");
    document.body.classList.add("sheet-open");
    requestAnimationFrame(() => el.classList.add("sheet-visible"));
  }
  function closeSheet() {
    const el = document.getElementById("countryDetail");
    const backdrop = document.getElementById("sheetBackdrop");
    el.classList.remove("sheet-visible");
    backdrop.classList.remove("visible");
    document.body.classList.remove("sheet-open");
    window.setTimeout(() => el.classList.remove("as-sheet"), prefersReducedMotion() ? 0 : 400);
  }

  function shareCountry(country, eff) {
    const lines = [
      `${flagEmoji(country.iso2)} ${country.name} — ${catLabel(eff.category)}`,
      country.maxStay ? `Max stay: ${country.maxStay} days` : null,
      eff.upgraded ? `(Upgraded from ${catLabel(country.baseline)} via a held reference visa)` : null,
      "",
      "Indonesian Passport Index",
    ].filter(Boolean).join("\n");
    copyToClipboard(lines, `Copied ${country.name} details`);
  }

  function shareSummary() {
    const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };
    state.data.countries.forEach((c) => { counts[effectiveStatus(c).category]++; });
    const selected = state.data.referenceVisas.filter((rv) => state.bonusVisas.has(rv.code));
    const via = selected.length ? ` (holding ${selected.map((rv) => rv.label).join(" + ")})` : "";
    const lines = [
      `🇮🇩 Indonesian Passport Index${via}`,
      `${counts.visa_free} Visa-Free · ${counts.voa_or_easy_evisa} VoA/eVisa · ${counts.eta} ETA · ${counts.visa_required} Visa Required`,
      `(${state.data.countries.length} destinations tracked)`,
    ].join("\n");
    copyToClipboard(lines, "Copied summary to clipboard");
  }

  function copyToClipboard(text, successMessage) {
    const done = () => showToast(successMessage);
    const fail = () => {
      // Fallback for contexts without Clipboard API permission
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        done();
      } catch (e) {
        showToast("Couldn't copy — select and copy manually");
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fail);
    } else {
      fail();
    }
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 2200);
  }

  function renderDetail() {
    const el = document.getElementById("countryDetail");
    const iso2 = state.selectedIso2;
    if (!iso2) {
      el.classList.add("empty");
      el.innerHTML = `<div class="cd-empty-state"><div class="cd-empty-icon">🗺️</div><p>Select a country on the map, or search above, to see visa details.</p></div>`;
      return;
    }
    const country = countryByIso2(iso2);
    if (!country) return;
    el.classList.remove("empty");
    const eff = effectiveStatus(country);
    const color = catColor(eff.category);

    let upgradeHtml = "";
    if (eff.upgraded && eff.via) {
      const rv = state.data.referenceVisas.find((r) => r.code === eff.viaCode);
      upgradeHtml = `<div class="cd-upgrade">↑ Upgraded from <strong>${catLabel(country.baseline)}</strong> to <strong>${catLabel(eff.category)}</strong> because you hold a valid ${rv ? rv.label : eff.viaCode}.
        ${eff.via.conditions ? `<br/><span style="font-weight:400">Conditions: ${eff.via.conditions}</span>` : ""}</div>`;

      // Other selected visas that also grant a benefit here (not necessarily the best one)
      const others = state.data.referenceVisas.filter((rv2) =>
        rv2.code !== eff.viaCode && state.bonusVisas.has(rv2.code) && country.bonus && country.bonus[rv2.code]
      );
      if (others.length) {
        upgradeHtml += `<div class="cd-note" style="margin-top:8px">Also applicable: ${others.map((rv2) => {
          const b = country.bonus[rv2.code];
          return `<strong>${rv2.label}</strong> → ${catLabel(b.status)}`;
        }).join("; ")}.</div>`;
      }
    }

    el.innerHTML = `
      <div class="cd-header">
        <span class="cd-flag">${flagEmoji(iso2)}</span>
        <div class="cd-title">
          <h2>${country.name}</h2>
          <span class="cd-iso">${iso2}</span>
        </div>
        <button class="cd-close" aria-label="Close">&times;</button>
      </div>
      <div class="cd-badge" style="background:${color}22; color:${color}">
        <span class="dot" style="background:${color}"></span>${catLabel(eff.category)}
      </div>
      <div class="cd-row"><span class="cd-k">Baseline (passport only)</span><span class="cd-v">${catLabel(country.baseline)}</span></div>
      <div class="cd-row"><span class="cd-k">Max stay</span><span class="cd-v">${country.maxStay ? country.maxStay + " days" : "—"}</span></div>
      ${upgradeHtml}
      ${country.note ? `<div class="cd-note">${country.note}</div>` : ""}
      <button type="button" class="cd-share">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>
        Copy details
      </button>
    `;
    if (!prefersReducedMotion()) {
      el.classList.remove("cd-fade-enter");
      void el.offsetWidth;
      el.classList.add("cd-fade-enter");
    }
    el.querySelector(".cd-close").addEventListener("click", deselectCountry);
    el.querySelector(".cd-share").addEventListener("click", () => shareCountry(country, eff));
  }

  /* ---------------- Stats strip (animated counters) ---------------- */
  function animateValue(el, from, to, duration) {
    if (from === to) { el.textContent = to; return; }
    if (prefersReducedMotion() || duration <= 0) { el.textContent = to; return; }
    const start = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3); // ease-out cubic
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const val = Math.round(from + (to - from) * ease(t));
      el.textContent = val;
      if (t < 1) requestAnimationFrame(tick);
      else el.textContent = to;
    }
    requestAnimationFrame(tick);
  }

  function renderStats() {
    const strip = document.getElementById("statsStrip");
    const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };
    state.data.countries.forEach((c) => { counts[effectiveStatus(c).category]++; });
    const total = state.data.countries.length;

    const cards = [
      { key: "total", label: "Destinations tracked", value: total, color: "var(--text-faint)" },
      ...CATEGORY_ORDER.map((cat) => ({ key: cat, label: catLabel(cat), value: counts[cat], color: catColor(cat) })),
    ];

    if (!strip.children.length) {
      strip.innerHTML = cards.map((c) => `
        <div class="stat-card ${c.key === "total" ? "total" : ""}" style="--stat-color:${c.color}" data-key="${c.key}">
          <div class="stat-value" data-value="${c.value}">${c.value}</div>
          <div class="stat-label">${c.label}</div>
        </div>
      `).join("");
    } else {
      cards.forEach((c) => {
        const card = strip.querySelector(`.stat-card[data-key="${c.key}"]`);
        if (!card) return;
        const valEl = card.querySelector(".stat-value");
        const from = parseInt(valEl.getAttribute("data-value") || "0", 10);
        valEl.setAttribute("data-value", c.value);
        animateValue(valEl, from, c.value, 450);
      });
    }
    state.lastCounts = counts;
  }

  /* ---------------- Country list ---------------- */
  function buildTabs() {
    const tabs = document.getElementById("listTabs");
    const defs = [{ key: "all", label: "All" }, ...CATEGORY_ORDER.map((c) => ({ key: c, label: catLabel(c) }))];
    tabs.innerHTML = `<div class="seg-thumb" id="segThumb"></div>` +
      defs.map((t) => `<button type="button" class="seg-btn ${t.key === state.activeTab ? "active" : ""}" data-tab="${t.key}" role="tab" aria-selected="${t.key === state.activeTab}">${t.label}</button>`).join("");
    tabs.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.getAttribute("data-tab");
        buildTabs();
        renderList();
      });
    });
    positionSegThumb();
  }

  function positionSegThumb() {
    const tabs = document.getElementById("listTabs");
    const thumb = document.getElementById("segThumb");
    const active = tabs.querySelector(".seg-btn.active");
    if (!active || !thumb) return;
    thumb.style.width = active.offsetWidth + "px";
    thumb.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  }

  function buildAzRail(availableLetters) {
    const rail = document.getElementById("azRail");
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    rail.innerHTML = letters.map((l) =>
      `<button type="button" data-letter="${l}" class="${availableLetters.has(l) ? "has-matches" : ""}" ${availableLetters.has(l) ? "" : "disabled"}>${l}</button>`
    ).join("");

    const bubble = document.getElementById("azBubble");
    const list = document.getElementById("countryList");

    function jumpTo(letter) {
      const target = list.querySelector(`.cl-section-label[data-letter="${letter}"]`);
      if (!target) return;
      // Use rect deltas (not offsetTop) so this works regardless of the
      // offsetParent chain between the list and its section-label children.
      const listRect = list.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const newTop = list.scrollTop + (targetRect.top - listRect.top) - 2;
      // `.country-list` has scroll-behavior:smooth for wheel/scrollbar use,
      // but a rail tap/drag should snap immediately (Contacts-app style) —
      // an eased scroll across the full list takes the better part of a
      // second and reads as sluggish. behavior:"instant" overrides the CSS.
      list.scrollTo({ top: newTop, behavior: "instant" });
      bubble.textContent = letter;
      bubble.classList.add("visible");
      bubble.style.top = "calc(50% - 22px)";
    }
    function hideBubble() { bubble.classList.remove("visible"); }

    const railButtons = () => Array.from(rail.querySelectorAll("button[data-letter]"));
    function letterFromPointer(clientY, target) {
      // Prefer the exact button under the pointer (precise for a simple tap);
      // otherwise pick whichever button's own rect is vertically closest —
      // more robust than a linear ratio, since the rail is vertically
      // centered (justify-content:center), not stretched edge-to-edge.
      const btn = target && target.closest && target.closest("button[data-letter]");
      if (btn) return btn.getAttribute("data-letter");
      let closest = null, closestDist = Infinity;
      railButtons().forEach((b) => {
        const r = b.getBoundingClientRect();
        const mid = (r.top + r.bottom) / 2;
        const dist = Math.abs(clientY - mid);
        if (dist < closestDist) { closestDist = dist; closest = b; }
      });
      return closest ? closest.getAttribute("data-letter") : null;
    }

    // A single pointer-event path handles both a tap and a drag-scrub across
    // the rail (Contacts-app style) — setPointerCapture on the rail would
    // otherwise suppress the click event on individual <button> children, so
    // this intentionally does not rely on separate button click listeners.
    let dragging = false;
    rail.addEventListener("pointerdown", (e) => {
      dragging = true;
      rail.setPointerCapture(e.pointerId);
      const l = letterFromPointer(e.clientY, e.target);
      if (availableLetters.has(l)) jumpTo(l);
    });
    rail.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const l = letterFromPointer(e.clientY, e.target);
      if (availableLetters.has(l)) jumpTo(l);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => {
      rail.addEventListener(ev, () => { dragging = false; hideBubble(); });
    });
  }

  function renderList(filterText) {
    const ul = document.getElementById("countryList");
    let list = state.data.countries.map((c) => ({ c, eff: effectiveStatus(c) }));
    if (state.activeTab !== "all") list = list.filter((x) => x.eff.category === state.activeTab);
    if (filterText) {
      const q = filterText.toLowerCase();
      list = list.filter((x) => x.c.name.toLowerCase().includes(q) || x.c.iso2.toLowerCase() === q);
    }
    list.sort((a, b) => a.c.name.localeCompare(b.c.name));

    const availableLetters = new Set();
    let lastLetter = "";
    const rows = list.map(({ c, eff }) => {
      const letter = c.name[0].toUpperCase();
      let sectionHtml = "";
      if (letter !== lastLetter && /[A-Z]/.test(letter)) {
        lastLetter = letter;
        availableLetters.add(letter);
        sectionHtml = `<li class="cl-section-label" data-letter="${letter}">${letter}</li>`;
      }
      return sectionHtml + `
      <li class="cl-item ${eff.upgraded ? "upgraded" : ""} ${c.iso2 === state.selectedIso2 ? "is-active" : ""}" data-iso2="${c.iso2}">
        <span class="cl-dot" style="background:${catColor(eff.category)}"></span>
        <span class="cl-name">${flagEmoji(c.iso2)} ${c.name}</span>
        <span class="cl-days">${c.maxStay ? c.maxStay + "d" : ""}</span>
      </li>`;
    }).join("");

    ul.innerHTML = rows || `<li class="cl-empty">No matches.</li>`;

    ul.querySelectorAll(".cl-item").forEach((li) => {
      li.addEventListener("click", () => selectCountry(li.getAttribute("data-iso2")));
    });

    buildAzRail(availableLetters);
  }

  /* ---------------- Search ---------------- */
  function bindGlobalEvents() {
    const input = document.getElementById("countrySearch");
    const results = document.getElementById("searchResults");
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      renderList(input.value.trim());
      if (!q) { results.classList.add("hidden"); results.innerHTML = ""; return; }
      const matches = state.data.countries
        .filter((c) => c.name.toLowerCase().includes(q) || c.iso2.toLowerCase() === q)
        .slice(0, 8);
      if (!matches.length) { results.classList.add("hidden"); results.innerHTML = ""; return; }
      results.innerHTML = matches.map((c) => {
        const eff = effectiveStatus(c);
        return `<button data-iso2="${c.iso2}"><span class="sr-dot" style="background:${catColor(eff.category)}"></span>${flagEmoji(c.iso2)} ${c.name}<span class="sr-status">${catLabel(eff.category)}</span></button>`;
      }).join("");
      results.classList.remove("hidden");
      results.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectCountry(btn.getAttribute("data-iso2"));
          results.classList.add("hidden");
          input.value = "";
          renderList("");
        });
      });
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-group")) results.classList.add("hidden");
    });

    document.getElementById("sheetBackdrop").addEventListener("click", deselectCountry);

    window.addEventListener("resize", () => positionSegThumb());
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea";

      if (e.key === "/" && !typing) {
        e.preventDefault();
        document.getElementById("countrySearch").focus();
        return;
      }
      if (e.key === "Escape") {
        const panel = document.getElementById("bonusVisaPanel");
        const results = document.getElementById("searchResults");
        if (!panel.classList.contains("hidden")) {
          panel.classList.add("hidden");
          document.getElementById("bonusVisaToggle").setAttribute("aria-expanded", "false");
        } else if (!results.classList.contains("hidden")) {
          results.classList.add("hidden");
        } else if (state.selectedIso2) {
          deselectCountry();
        }
        if (typing) e.target.blur();
      }
    });
  }

  function renderAll() {
    paintMap();
    renderStats();
    buildTabs();
    renderList(document.getElementById("countrySearch").value.trim());
    renderDetail();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
