/* ============================================================
   Indonesian Passport Index — dashboard logic
   ============================================================ */
(function () {
  "use strict";

  const CATEGORY_RANK = { visa_free: 0, voa_or_easy_evisa: 1, eta: 2, visa_required: 3 };
  const CATEGORY_ORDER = ["visa_free", "voa_or_easy_evisa", "eta", "visa_required"];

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
  };

  function flagEmoji(iso2) {
    if (!iso2 || iso2.length !== 2) return "🏳️";
    const A = 0x1f1e6;
    const chars = iso2.toUpperCase().split("").map((c) => String.fromCodePoint(A + (c.charCodeAt(0) - 65)));
    return chars.join("");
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

    populateBonusSelect();
    buildLegend();
    buildMap();
    renderAll();
    bindGlobalEvents();

    const meta = document.getElementById("dataMeta");
    if (meta) meta.textContent = `Dataset last compiled: ${visaData.generated || "n/a"} · ${visaData.countries.length} destinations tracked.`;
  }

  function initTheme() {
    const saved = localStorage.getItem("ipi-theme");
    if (saved) document.documentElement.setAttribute("data-theme", saved);
    document.getElementById("themeToggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const isDark = cur ? cur === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
      const next = isDark ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("ipi-theme", next);
    });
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
      refreshBonusUI();
      renderAll();
    });

    toggle.addEventListener("click", () => {
      const open = panel.classList.toggle("hidden") === false;
      toggle.setAttribute("aria-expanded", String(open));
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
      toggleText.innerHTML = `<span>None — baseline Indonesian passport only</span>`;
      hint.textContent = "";
      footnoteBonus.textContent = "(baseline only)";
    } else {
      toggleText.innerHTML = selected.map((rv) => `<span class="toggle-chip">${rv.flag || ""} ${rv.code}</span>`).join("");
      const names = selected.map((rv) => rv.label).join(" + ");
      hint.textContent = `Simulating access with your ${names} held valid — countries that upgrade are marked "↑ upgraded".`;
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

  /* ---------------- Detail panel ---------------- */
  function selectCountry(iso2) {
    state.selectedIso2 = iso2;
    paintMap();
    renderDetail();
    document.getElementById("countryDetail").scrollIntoView({ behavior: "smooth", block: "nearest" });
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
    `;
    el.querySelector(".cd-close").addEventListener("click", () => {
      state.selectedIso2 = null;
      paintMap();
      renderDetail();
    });
  }

  /* ---------------- Stats strip ---------------- */
  function renderStats() {
    const strip = document.getElementById("statsStrip");
    const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };
    state.data.countries.forEach((c) => { counts[effectiveStatus(c).category]++; });
    const total = state.data.countries.length;

    const cards = [
      { key: "total", label: "Destinations tracked", value: total, color: "var(--text-faint)" },
      ...CATEGORY_ORDER.map((cat) => ({ key: cat, label: catLabel(cat), value: counts[cat], color: catColor(cat) })),
    ];
    strip.innerHTML = cards.map((c) => `
      <div class="stat-card ${c.key === "total" ? "total" : ""}" style="--stat-color:${c.color}">
        <div class="stat-value">${c.value}</div>
        <div class="stat-label">${c.label}</div>
      </div>
    `).join("");
  }

  /* ---------------- Country list ---------------- */
  function buildTabs() {
    const tabs = document.getElementById("listTabs");
    const defs = [{ key: "all", label: "All" }, ...CATEGORY_ORDER.map((c) => ({ key: c, label: catLabel(c) }))];
    tabs.innerHTML = defs.map((t) => `<button class="clt-btn ${t.key === state.activeTab ? "active" : ""}" data-tab="${t.key}">${t.label}</button>`).join("");
    tabs.querySelectorAll(".clt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.getAttribute("data-tab");
        buildTabs();
        renderList();
      });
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

    ul.innerHTML = list.map(({ c, eff }) => `
      <li class="cl-item ${eff.upgraded ? "upgraded" : ""}" data-iso2="${c.iso2}">
        <span class="cl-dot" style="background:${catColor(eff.category)}"></span>
        <span class="cl-name">${flagEmoji(c.iso2)} ${c.name}</span>
        <span class="cl-days">${c.maxStay ? c.maxStay + "d" : ""}</span>
      </li>
    `).join("") || `<li style="padding:14px; color:var(--text-faint); font-size:13px;">No matches.</li>`;

    ul.querySelectorAll(".cl-item").forEach((li) => {
      li.addEventListener("click", () => selectCountry(li.getAttribute("data-iso2")));
    });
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
