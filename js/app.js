/* Indonesian Passport Index
 * ---------------------------------------------------------------------------
 * Static dashboard. Data is produced by the pipeline in scripts/ and refreshed
 * daily in CI; this file only renders it.
 *
 * Deliberately one control per job:
 *   - the summary counts ARE the category filter (no separate tab strip)
 *   - search filters the list in place (no second dropdown of the same hits)
 *   - the second-visa chips are always visible (no dropdown to open first)
 */
(function () {
  "use strict";

  const LS_VISAS = "ipi-bonus-visas";
  const LS_THEME = "ipi-theme";
  const MOBILE_BP = 640;

  // Lower rank = better access. Used to pick the best status across the
  // baseline and every selected second visa.
  const RANK = { visa_free: 0, voa_or_easy_evisa: 1, eta: 2, visa_required: 3 };

  const state = {
    data: null,
    changelog: null,
    topoIndex: null,
    world: null,
    bonusVisas: new Set(),
    filter: "all",
    search: "",
    selectedIso2: null,
    projection: null,
    pathGen: null,
    zoom: null,
    svg: null,
    g: null,
  };

  /* ================= helpers ================= */

  const $ = (id) => document.getElementById(id);

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function isMobile() {
    return window.innerWidth <= MOBILE_BP;
  }
  async function loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
    return res.json();
  }

  function flagEmoji(iso2) {
    if (!iso2 || iso2.length !== 2) return "🏳️";
    return String.fromCodePoint(
      ...iso2.toUpperCase().split("").map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
    );
  }

  const catLabel = (key) => state.data.categories[key]?.label || key;

  function catColor(key) {
    const map = {
      visa_free: "--c-free",
      voa_or_easy_evisa: "--c-voa",
      eta: "--c-eta",
      visa_required: "--c-req",
    };
    return getComputedStyle(document.documentElement)
      .getPropertyValue(map[key] || "--c-req")
      .trim();
  }
  const homeColor = () =>
    getComputedStyle(document.documentElement).getPropertyValue("--c-home").trim();
  const landColor = () =>
    getComputedStyle(document.documentElement).getPropertyValue("--map-land").trim();

  /**
   * Best status for a country given the currently selected second visas.
   * Returns the baseline unless a held visa unlocks something better.
   */
  function effectiveStatus(country) {
    let best = { category: country.baseline, upgraded: false, via: null, rule: null };
    for (const code of state.bonusVisas) {
      const rule = country.bonus && country.bonus[code];
      if (!rule) continue;
      if (RANK[rule.status] < RANK[best.category]) {
        best = { category: rule.status, upgraded: true, via: code, rule };
      }
    }
    return best;
  }

  /** Countries that issue a held visa are themselves reachable with it. */
  function issuerIso2s() {
    const out = new Set();
    for (const code of state.bonusVisas) {
      if (code === "US") out.add("US");
      else if (code === "UK") out.add("GB");
      else if (code === "IE") out.add("IE");
      else if (code === "AU") out.add("AU");
      else if (code === "NZ") out.add("NZ");
      else if (code === "JP") out.add("JP");
      else if (code === "SCHENGEN") {
        [
          "AT","BE","CZ","DK","EE","FI","FR","DE","GR","HU","IS","IT","LV","LI","LT","LU",
          "MT","NL","NO","PL","PT","SK","SI","ES","SE","CH","HR","BG","RO",
        ].forEach((c) => out.add(c));
      }
    }
    return out;
  }

  /* ================= persistence ================= */

  function restoreBonusVisas() {
    try {
      const raw = localStorage.getItem(LS_VISAS);
      if (!raw) return;
      const codes = JSON.parse(raw);
      if (!Array.isArray(codes)) return;
      const valid = new Set(state.data.referenceVisas.map((v) => v.code));
      codes.filter((c) => valid.has(c)).forEach((c) => state.bonusVisas.add(c));
    } catch {
      /* corrupt or unavailable storage is not worth surfacing */
    }
  }
  function persistBonusVisas() {
    try {
      localStorage.setItem(LS_VISAS, JSON.stringify([...state.bonusVisas]));
    } catch {
      /* private mode */
    }
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(LS_THEME);
    } catch {
      /* ignore */
    }
    if (saved) document.documentElement.setAttribute("data-theme", saved);

    $("themeToggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const isDark = cur
        ? cur === "dark"
        : window.matchMedia("(prefers-color-scheme: dark)").matches;
      const next = isDark ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem(LS_THEME, next);
      } catch {
        /* ignore */
      }
      paintMap(); // colours are read from CSS variables
    });
  }

  /* ================= init ================= */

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
    state.changelog = await loadJSON("data/changelog.json").catch(() => ({ entries: [] }));

    restoreBonusVisas();
    buildVisaChips();
    buildLegend();
    buildMap();
    renderAll();
    renderChanges();
    renderProvenance();
    bindEvents();
  }

  function renderAll() {
    paintMap();
    renderFilters();
    renderList();
    renderDetail();
  }

  /* ================= filter row (counts + filter in one) ================= */

  function categoryCounts() {
    const counts = { all: state.data.countries.length };
    Object.keys(state.data.categories).forEach((k) => (counts[k] = 0));
    state.data.countries.forEach((c) => {
      counts[effectiveStatus(c).category]++;
    });
    return counts;
  }

  function renderFilters() {
    const row = $("filterRow");
    const counts = categoryCounts();
    const defs = [
      { key: "all", label: "All destinations" },
      ...Object.keys(state.data.categories).map((k) => ({ key: k, label: catLabel(k) })),
    ];

    // Build once, then only update counts/selection so the numbers can
    // animate rather than the whole row flashing.
    if (row.children.length !== defs.length) {
      row.innerHTML = defs
        .map(
          (d) => `
        <button type="button" role="tab" class="filter-btn f-${d.key}" data-filter="${d.key}"
                aria-selected="${d.key === state.filter}">
          <span class="filter-count" data-count>${counts[d.key]}</span>
          <span class="filter-label">
            ${d.key === "all" ? "" : '<span class="filter-swatch" style="background:currentColor"></span>'}
            ${d.label}
          </span>
        </button>`
        )
        .join("");
      row.querySelectorAll("[data-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.getAttribute("data-filter");
          state.filter = state.filter === key && key !== "all" ? "all" : key;
          renderFilters();
          renderList();
        });
      });
    } else {
      defs.forEach((d, i) => {
        const btn = row.children[i];
        btn.setAttribute("aria-selected", String(d.key === state.filter));
        const el = btn.querySelector("[data-count]");
        animateCount(el, parseInt(el.textContent, 10) || 0, counts[d.key]);
      });
    }
  }

  /**
   * Counts change when a visa is toggled; animating shows what moved.
   * Each run stamps a generation on the element so that toggling faster than
   * the animation cannot leave an earlier run's stale target on screen.
   */
  let countGeneration = 0;
  function animateCount(el, from, to) {
    const gen = ++countGeneration;
    el.dataset.gen = String(gen);
    if (from === to || reducedMotion()) {
      el.textContent = String(to);
      return;
    }
    const start = performance.now();
    const dur = 400;
    function step(now) {
      if (el.dataset.gen !== String(gen)) return; // superseded
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(from + (to - from) * eased));
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = String(to); // land exactly on the target
    }
    requestAnimationFrame(step);
  }

  /* ================= second-visa chips ================= */

  function buildVisaChips() {
    const wrap = $("visaChips");
    wrap.innerHTML = state.data.referenceVisas
      .map(
        (v) => `
      <button type="button" class="chip" data-visa="${v.code}"
              aria-pressed="${state.bonusVisas.has(v.code)}">
        <svg class="chip-check" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
        <span class="chip-flag">${v.flag}</span>
        <span>${v.label.replace(/ Visa$/, "")}</span>
      </button>`
      )
      .join("");

    wrap.querySelectorAll("[data-visa]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-visa");
        if (state.bonusVisas.has(code)) state.bonusVisas.delete(code);
        else state.bonusVisas.add(code);
        btn.setAttribute("aria-pressed", String(state.bonusVisas.has(code)));
        persistBonusVisas();
        renderAll();
      });
    });
  }

  /* ================= legend ================= */

  function buildLegend() {
    const legend = $("legend");
    const items = Object.entries(state.data.categories).map(
      ([key, cat]) =>
        `<span class="legend-item"><span class="legend-dot" style="background:var(${
          { visa_free: "--c-free", voa_or_easy_evisa: "--c-voa", eta: "--c-eta", visa_required: "--c-req" }[key]
        })"></span>${cat.label}</span>`
    );
    items.push(
      '<span class="legend-item"><span class="legend-dot" style="background:var(--c-home)"></span>Indonesia</span>'
    );
    legend.innerHTML = items.join("");
  }

  /* ================= map ================= */

  function buildMap() {
    const svg = d3.select("#worldMap");
    state.svg = svg;
    state.g = svg.append("g");

    const countries = topojson.feature(state.world, state.world.objects.countries);
    state.projection = d3
      .geoNaturalEarth1()
      .fitExtent([[6, 6], [954, 494]], countries);
    state.pathGen = d3.geoPath(state.projection);

    // topo feature id -> our iso2. Entries are {id, name}; ids are
    // zero-padded strings ("004"), so compare them as strings.
    const idToIso = new Map();
    Object.entries(state.topoIndex).forEach(([iso2, entry]) => {
      const id = entry && typeof entry === "object" ? entry.id : entry;
      if (id != null) idToIso.set(String(id), iso2);
    });
    const byIso = new Map(state.data.countries.map((c) => [c.iso2, c]));

    state.g
      .selectAll("path")
      .data(countries.features)
      .join("path")
      .attr("d", state.pathGen)
      .attr("stroke", "var(--map-stroke)")
      .attr("stroke-width", 0.4)
      .attr("data-iso2", (d) => idToIso.get(String(d.id)) || "")
      .attr("class", (d) => (byIso.has(idToIso.get(String(d.id))) ? "clickable" : ""))
      .on("click", (event, d) => {
        const iso2 = idToIso.get(String(d.id));
        if (iso2 && byIso.has(iso2)) selectCountry(iso2);
      })
      // Hover tooltips are for pointing devices only. On touch there is no
      // hover state to leave, so the tooltip would stick under the finger —
      // and a tap already opens the detail sheet, which says strictly more.
      .on("pointerenter", (event, d) => {
        if (event.pointerType !== "mouse") return;
        const iso2 = idToIso.get(String(d.id));
        const country = byIso.get(iso2);
        if (!country) return;
        showTooltip(event, country);
      })
      .on("pointermove", (event, d) => {
        if (event.pointerType !== "mouse") return;
        const iso2 = idToIso.get(String(d.id));
        if (byIso.has(iso2)) positionTooltip(event);
      })
      .on("pointerleave", hideTooltip)
      .on("pointercancel", hideTooltip);

    state.zoom = d3
      .zoom()
      .scaleExtent([1, 8])
      .on("zoom", (event) => state.g.attr("transform", event.transform));
    svg.call(state.zoom);

    $("zoomIn").addEventListener("click", () => svg.transition().duration(260).call(state.zoom.scaleBy, 1.6));
    $("zoomOut").addEventListener("click", () => svg.transition().duration(260).call(state.zoom.scaleBy, 1 / 1.6));
    $("zoomReset").addEventListener("click", () =>
      svg.transition().duration(320).call(state.zoom.transform, d3.zoomIdentity)
    );
  }

  function paintMap() {
    if (!state.g) return;
    const byIso = new Map(state.data.countries.map((c) => [c.iso2, c]));
    const issuers = issuerIso2s();
    const home = state.data.homeIso2;

    state.g.selectAll("path").attr("fill", function () {
      const iso2 = this.getAttribute("data-iso2");
      if (!iso2) return landColor();
      if (iso2 === home) return homeColor();
      if (issuers.has(iso2)) return catColor("visa_free");
      const country = byIso.get(iso2);
      if (!country) return landColor();
      return catColor(effectiveStatus(country).category);
    });

    state.g
      .selectAll("path")
      .classed("is-selected", function () {
        return this.getAttribute("data-iso2") === state.selectedIso2;
      });
  }

  function showTooltip(event, country) {
    const tip = $("mapTooltip");
    const eff = effectiveStatus(country);
    tip.innerHTML =
      `${flagEmoji(country.iso2)} <strong>${country.name}</strong> ` +
      `<span class="tt-status">· ${catLabel(eff.category)}${
        country.maxStay ? ` · ${country.maxStay}d` : ""
      }</span>`;
    tip.hidden = false;
    positionTooltip(event);
  }
  function positionTooltip(event) {
    const tip = $("mapTooltip");
    const wrap = tip.parentElement.getBoundingClientRect();
    const x = event.clientX - wrap.left;
    const y = event.clientY - wrap.top;
    tip.style.left = Math.min(Math.max(8, x + 14), wrap.width - tip.offsetWidth - 8) + "px";
    tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + "px";
  }
  function hideTooltip() {
    $("mapTooltip").hidden = true;
  }

  /* ================= country list ================= */

  function visibleCountries() {
    let list = state.data.countries.map((c) => ({ c, eff: effectiveStatus(c) }));
    if (state.filter !== "all") list = list.filter((x) => x.eff.category === state.filter);
    if (state.search) {
      const q = state.search.toLowerCase();
      list = list.filter(
        (x) => x.c.name.toLowerCase().includes(q) || x.c.iso2.toLowerCase() === q
      );
    }
    return list.sort((a, b) => a.c.name.localeCompare(b.c.name));
  }

  function renderList() {
    const ul = $("countryList");
    const list = visibleCountries();
    const letters = new Set();
    let last = "";

    const rows = list
      .map(({ c, eff }) => {
        const letter = c.name[0].toUpperCase();
        let head = "";
        if (letter !== last && /[A-Z]/.test(letter)) {
          last = letter;
          letters.add(letter);
          head = `<li class="cl-letter" data-letter="${letter}">${letter}</li>`;
        }
        return (
          head +
          `<li class="cl-item ${eff.upgraded ? "is-upgraded" : ""} ${
            c.iso2 === state.selectedIso2 ? "is-active" : ""
          }" data-iso2="${c.iso2}" role="button" tabindex="0">
            <span class="cl-dot" style="background:${catColor(eff.category)}"></span>
            <span class="cl-flag">${flagEmoji(c.iso2)}</span>
            <span class="cl-name">${c.name}</span>
            <span class="cl-days">${c.maxStay ? c.maxStay + "d" : ""}</span>
          </li>`
        );
      })
      .join("");

    ul.innerHTML = rows || `<li class="cl-empty">No destinations match.</li>`;
    ul.querySelectorAll(".cl-item").forEach((li) => {
      const pick = () => selectCountry(li.getAttribute("data-iso2"));
      li.addEventListener("click", pick);
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      });
    });

    buildAzRail(letters);
  }

  /* A-Z index, Contacts-style: tap or drag to jump. */
  function buildAzRail(available) {
    const rail = $("azRail");
    const bubble = $("azBubble");
    const list = $("countryList");
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

    rail.innerHTML = letters
      .map(
        (l) =>
          `<button type="button" tabindex="-1" data-letter="${l}" class="${
            available.has(l) ? "has-matches" : ""
          }" ${available.has(l) ? "" : "disabled"}>${l}</button>`
      )
      .join("");

    function jumpTo(letter) {
      const target = list.querySelector(`.cl-letter[data-letter="${letter}"]`);
      if (!target) return;
      // Rect deltas, not offsetTop: the offsetParent chain differs between
      // the scroll container and its children.
      const top =
        list.scrollTop +
        (target.getBoundingClientRect().top - list.getBoundingClientRect().top) -
        2;
      // The list is scroll-behavior:smooth for wheel use, but a rail tap must
      // land immediately; "instant" overrides the CSS for this one scroll.
      list.scrollTo({ top, behavior: "instant" });
      bubble.textContent = letter;
      bubble.classList.add("visible");
    }

    function letterAt(clientY, target) {
      const direct = target && target.closest && target.closest("button[data-letter]");
      if (direct) return direct.getAttribute("data-letter");
      // Fall back to the vertically nearest button. Measuring real rects is
      // robust to the rail being centred rather than stretched.
      let best = null;
      let bestDist = Infinity;
      rail.querySelectorAll("button[data-letter]").forEach((b) => {
        const r = b.getBoundingClientRect();
        const dist = Math.abs(clientY - (r.top + r.bottom) / 2);
        if (dist < bestDist) {
          bestDist = dist;
          best = b;
        }
      });
      return best && best.getAttribute("data-letter");
    }

    // Listeners live on the rail, which persists across re-renders, so they
    // are attached once and read the current letter set through the closure.
    if (rail.dataset.bound !== "1") {
      rail.dataset.bound = "1";
      let dragging = false;
      const handle = (e) => {
        const l = letterAt(e.clientY, e.target);
        if (l && rail.__available && rail.__available.has(l)) jumpTo(l);
      };
      rail.addEventListener("pointerdown", (e) => {
        dragging = true;
        // Capture makes the drag continue outside the rail; it also
        // suppresses the synthetic click, so taps are handled here too.
        rail.setPointerCapture(e.pointerId);
        handle(e);
      });
      rail.addEventListener("pointermove", (e) => {
        if (dragging) handle(e);
      });
      ["pointerup", "pointercancel"].forEach((ev) =>
        rail.addEventListener(ev, () => {
          dragging = false;
          bubble.classList.remove("visible");
        })
      );
      rail.__jumpTo = jumpTo;
    }
    rail.__available = available;
  }

  /* ================= detail ================= */

  function selectCountry(iso2) {
    state.selectedIso2 = iso2;
    renderDetail();
    paintMap();
    renderList();
    if (isMobile()) openSheet();
  }

  function deselectCountry() {
    const wasSheet = $("countryDetail").classList.contains("as-sheet");
    state.selectedIso2 = null;
    paintMap();
    renderList();
    // Swapping in the empty state immediately would drop the sheet's
    // positioning classes mid-animation and make it vanish rather than slide
    // out, so on mobile the re-render waits for the transition to finish.
    if (wasSheet) closeSheet(renderDetail);
    else renderDetail();
  }

  // The close animation tears down its classes on a timer. Reopening before
  // that timer fires must cancel it, or it strips `as-sheet` off the sheet
  // that just opened and leaves the panel stranded mid-screen.
  let sheetTeardown = null;

  function openSheet() {
    const el = $("countryDetail");
    const backdrop = $("sheetBackdrop");
    clearTimeout(sheetTeardown);
    sheetTeardown = null;
    el.classList.add("as-sheet");
    backdrop.hidden = false;
    document.body.classList.add("sheet-open");
    requestAnimationFrame(() => {
      el.classList.add("sheet-visible");
      backdrop.classList.add("visible");
    });
  }

  function closeSheet(onDone) {
    const el = $("countryDetail");
    const backdrop = $("sheetBackdrop");
    if (!el.classList.contains("as-sheet")) {
      if (onDone) onDone();
      return;
    }
    el.classList.remove("sheet-visible");
    backdrop.classList.remove("visible");
    document.body.classList.remove("sheet-open");
    clearTimeout(sheetTeardown);
    const done = () => {
      sheetTeardown = null;
      el.classList.remove("as-sheet");
      backdrop.hidden = true;
      if (onDone) onDone();
    };
    if (reducedMotion()) done();
    else sheetTeardown = setTimeout(done, 420);
  }

  function renderDetail() {
    const el = $("countryDetail");
    const country = state.data.countries.find((c) => c.iso2 === state.selectedIso2);

    if (!country) {
      el.className = "detail is-empty";
      el.innerHTML = `<div class="detail-empty"><p>Select a country to see its requirement, allowed stay, and official source.</p></div>`;
      return;
    }

    const eff = effectiveStatus(country);
    const wasSheet = el.classList.contains("as-sheet");
    el.className = "detail" + (wasSheet ? " as-sheet sheet-visible" : "");

    const stay = country.maxStay ? `${country.maxStay} days` : "See official source";

    const viaLabel = eff.via
      ? state.data.referenceVisas.find((v) => v.code === eff.via)?.label || eff.via
      : null;

    const rows = [
      ["Requirement", catLabel(eff.category)],
      ["Allowed stay", stay],
    ];
    if (eff.upgraded) rows.push(["Without that visa", catLabel(country.baseline)]);

    el.innerHTML = `
      <div class="detail-head">
        <span class="detail-flag">${flagEmoji(country.iso2)}</span>
        <div class="detail-title">
          <h2>${country.name}</h2>
          <span class="detail-sub">${country.iso2}</span>
        </div>
        <button class="icon-btn tiny detail-close" id="detailClose" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>

      <span class="status-pill status-${eff.category}">
        <span class="legend-dot" style="background:currentColor"></span>${catLabel(eff.category)}
      </span>

      ${
        eff.upgraded
          ? `<div class="upgrade-note">Unlocked by your ${viaLabel}${
              eff.rule && eff.rule.conditions ? ` — ${eff.rule.conditions}` : ""
            }</div>`
          : ""
      }

      <dl class="detail-rows">
        ${rows
          .map((r) => `<div class="detail-row"><dt>${r[0]}</dt><dd>${r[1]}</dd></div>`)
          .join("")}
      </dl>

      ${country.note ? `<p class="detail-note">${country.note}</p>` : ""}
      ${
        country.overrideReason
          ? `<p class="detail-note">${country.overrideReason}</p>`
          : ""
      }

      <div class="detail-actions">
        <a class="btn btn-primary" href="${country.official.url}" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>
          Official requirements
        </a>
        <button class="btn" id="detailCopy">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
          Copy
        </button>
      </div>
      <p class="source-line">${
        country.isOfficialGov ? country.official.name : `Via ${country.official.name}`
      }</p>
    `;

    $("detailClose").addEventListener("click", deselectCountry);
    $("detailCopy").addEventListener("click", () => copyCountry(country, eff));
  }

  function copyCountry(country, eff) {
    const lines = [
      `${country.name} — ${catLabel(eff.category)} for Indonesian passport holders`,
      country.maxStay ? `Allowed stay: ${country.maxStay} days` : null,
      eff.upgraded
        ? `Unlocked by: ${
            state.data.referenceVisas.find((v) => v.code === eff.via)?.label || eff.via
          }`
        : null,
      country.note || null,
      `Official source: ${country.official.url}`,
      `Verify before booking — requirements change without notice.`,
    ]
      .filter(Boolean)
      .join("\n");

    const ok = () => showToast(`Copied ${country.name}`);
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(lines).then(ok, fallbackCopy);
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      const ta = document.createElement("textarea");
      ta.value = lines;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        ok();
      } catch {
        showToast("Couldn't copy — select the text manually");
      }
      document.body.removeChild(ta);
    }
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 2200);
  }

  /* ================= recent changes ================= */

  function renderChanges() {
    const entries = (state.changelog && state.changelog.entries) || [];
    if (!entries.length) return;

    const section = $("changes");
    const list = $("changeList");
    const byIso = new Map(state.data.countries.map((c) => [c.iso2, c]));

    const shown = entries.slice(0, 8);
    list.innerHTML = shown
      .map((e) => {
        const country = byIso.get(e.iso2);
        const name = e.name || (country && country.name) || e.iso2;
        let detail;
        if (e.type === "category") {
          detail = `<span style="color:${catColor(e.from)}">${catLabel(e.from)}</span>
                    <span class="change-arrow">→</span>
                    <span style="color:${catColor(e.to)}">${catLabel(e.to)}</span>`;
        } else if (e.type === "stay") {
          detail = `Allowed stay ${e.from} → ${e.to} days`;
        } else {
          detail = "Newly tracked";
        }
        return `<li class="change-item">
          <span class="change-flag">${flagEmoji(e.iso2)}</span>
          <span class="change-body">
            <span class="change-name">${name}</span>
            <span class="change-detail">${detail}</span>
          </span>
          <span class="change-date">${e.date}</span>
        </li>`;
      })
      .join("");

    section.hidden = false;
  }

  /* ================= provenance ================= */

  function renderProvenance() {
    const d = state.data;
    const meta = $("dataMeta");
    const freshness = $("freshnessText");

    // The dataset is a reviewed snapshot, so state its date plainly rather
    // than implying a live feed.
    freshness.textContent = d.generated ? `Reviewed ${d.generated}` : "Sources";

    const govLinked = d.countries.filter((c) => c.isOfficialGov).length;
    const parts = [
      `${d.countries.length} destinations tracked, last reviewed ${d.generated}.`,
      `${govLinked} link directly to a government immigration, e-visa, or foreign-ministry page;`,
      `the remaining ${d.countries.length - govLinked} fall back to the`,
      `<a href="${d.fallbackSource.url}" target="_blank" rel="noopener noreferrer">${d.fallbackSource.name}</a>.`,
    ];
    meta.innerHTML = parts.join(" ");
  }

  /* ================= events ================= */

  function bindEvents() {
    const input = $("countrySearch");
    const clear = $("searchClear");

    input.addEventListener("input", () => {
      state.search = input.value.trim();
      clear.hidden = !state.search;
      renderList();
    });
    clear.addEventListener("click", () => {
      input.value = "";
      state.search = "";
      clear.hidden = true;
      renderList();
      input.focus();
    });

    $("sheetBackdrop").addEventListener("click", deselectCountry);

    // Sticky-header hairline appears only once content is behind it.
    const topbar = $("topbar");
    const onScroll = () => topbar.classList.toggle("is-scrolled", window.scrollY > 4);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        input.focus();
        input.select();
      } else if (e.key === "Escape") {
        if (state.search && typing) {
          input.value = "";
          state.search = "";
          clear.hidden = true;
          renderList();
          input.blur();
        } else if (state.selectedIso2) {
          deselectCountry();
        }
      }
    });

    // Leaving the mobile breakpoint must not strand the sheet classes.
    let wasMobile = isMobile();
    window.addEventListener("resize", () => {
      const nowMobile = isMobile();
      if (nowMobile !== wasMobile) {
        wasMobile = nowMobile;
        if (!nowMobile) {
          $("countryDetail").classList.remove("as-sheet", "sheet-visible");
          $("sheetBackdrop").classList.remove("visible");
          $("sheetBackdrop").hidden = true;
          document.body.classList.remove("sheet-open");
        } else if (state.selectedIso2) {
          openSheet();
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
