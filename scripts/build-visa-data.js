// Builds data/visa-data.json from three layers, and records what changed.
//
//   1. data/upstream-snapshot.json   live requirement per country (daily, CI)
//   2. scripts/raw/tier-overrides.psv  editorial tier nuance
//   3. scripts/raw/baseline.psv        canonical names, notes, fallback tier
//      scripts/raw/bonus.psv           second-visa unlock rules
//      scripts/raw/official-links.psv  authoritative link per country
//
// Precedence for the displayed category:
//   tier override  >  upstream status  >  curated fallback
//
// Any category change against the previous build is appended to
// data/changelog.json, which is what the dashboard's "Recent changes" feed
// reads. Run: node scripts/build-visa-data.js

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const RAW_DIR = path.join(__dirname, "raw");
const DATA_DIR = path.join(ROOT, "data");
const OUT_PATH = path.join(DATA_DIR, "visa-data.json");
const CHANGELOG_PATH = path.join(DATA_DIR, "changelog.json");
const SNAPSHOT_PATH = path.join(DATA_DIR, "upstream-snapshot.json");

const VALID_CATS = new Set(["visa_free", "voa_or_easy_evisa", "eta", "visa_required"]);
const VALID_REF = new Set(["US", "UK", "SCHENGEN", "IE", "AU", "NZ", "JP"]);

// Upstream's vocabulary -> this dashboard's four tiers.
const UPSTREAM_TO_TIER = {
  visa_free: "visa_free",
  freedom_of_movement: "visa_free",
  visa_on_arrival: "voa_or_easy_evisa",
  evisa: "voa_or_easy_evisa",
  eta: "eta",
  visa_required: "visa_required",
  admission_refused: "visa_required",
};

const CATEGORY_LABELS = {
  visa_free: "Visa-Free",
  voa_or_easy_evisa: "VoA / eVisa",
  eta: "ETA Required",
  visa_required: "Visa Required",
};

// Airline industry passport & visa database — what check-in desks verify
// against. Used where we have no verified official government URL.
const IATA_FALLBACK = {
  name: "IATA Travel Centre",
  url: "https://www.iatatravelcentre.com/",
};

function readPSV(file) {
  const p = path.join(RAW_DIR, file);
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("|").map((c) => c.trim()));
}

function readJSON(p, fallback) {
  if (!fs.existsSync(p)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (err) {
    console.warn(`Warning: could not parse ${path.relative(ROOT, p)}: ${err.message}`);
    return fallback;
  }
}

function main() {
  const baselineRows = readPSV("baseline.psv");
  const bonusRows = readPSV("bonus.psv");
  const overrideRows = readPSV("tier-overrides.psv");
  const linkRows = readPSV("official-links.psv");

  const snapshot = readJSON(SNAPSHOT_PATH, null);
  const upstreamByIso = new Map();
  if (snapshot && Array.isArray(snapshot.countries)) {
    for (const row of snapshot.countries) upstreamByIso.set(row.iso2, row);
  }

  const overrides = new Map();
  for (const [iso2raw, category, reason] of overrideRows) {
    const iso2 = (iso2raw || "").toUpperCase();
    if (iso2.length !== 2 || !VALID_CATS.has(category)) continue;
    overrides.set(iso2, { category, reason: reason || "" });
  }

  const links = new Map();
  for (const [iso2raw, name, url] of linkRows) {
    const iso2 = (iso2raw || "").toUpperCase();
    if (iso2.length !== 2 || !url || !/^https?:\/\//.test(url)) continue;
    links.set(iso2, { name: name || "Official government source", url });
  }

  const countries = new Map();
  let skippedBaseline = 0;

  for (const row of baselineRows) {
    const [name, iso2raw, category, maxDaysRaw, ...noteParts] = row;
    const iso2 = (iso2raw || "").toUpperCase();
    if (!name || iso2.length !== 2 || !VALID_CATS.has(category)) {
      skippedBaseline++;
      continue;
    }
    if (iso2 === "ID") continue; // home country, not a destination

    const upstream = upstreamByIso.get(iso2) || null;
    const override = overrides.get(iso2) || null;

    // Resolve the displayed tier.
    let baseline = category;
    let basis = "curated";
    if (upstream && UPSTREAM_TO_TIER[upstream.status]) {
      baseline = UPSTREAM_TO_TIER[upstream.status];
      basis = "upstream";
    }
    if (override) {
      baseline = override.category;
      basis = "override";
    }

    // Allowed stay: upstream is fresher when it has a value.
    const curatedDays = (() => {
      const m = (maxDaysRaw || "").match(/\d+/);
      return m ? parseInt(m[0], 10) : null;
    })();
    const maxStay = upstream && upstream.stayDays != null ? upstream.stayDays : curatedDays;

    const note = noteParts.join("|").trim();
    const link = links.get(iso2) || IATA_FALLBACK;

    countries.set(iso2, {
      iso2,
      name,
      baseline,
      basis,
      maxStay,
      stayText: upstream ? upstream.stayText || "" : "",
      note,
      overrideReason: override ? override.reason : "",
      upstreamStatus: upstream ? upstream.status : null,
      upstreamNote: upstream ? upstream.notes || "" : "",
      official: link,
      isOfficialGov: links.has(iso2),
      sourceRefs: upstream ? upstream.refUrls || [] : [],
      bonus: {},
    });
  }

  let skippedBonus = 0;
  let appliedBonus = 0;
  for (const row of bonusRows) {
    const [refRaw, , iso2raw, status, conditions, sourceNote] = row;
    const ref = (refRaw || "").toUpperCase().replace("NEWZEALAND", "NZ").replace("IRELAND", "IE");
    const iso2 = (iso2raw || "").toUpperCase();
    if (!VALID_REF.has(ref) || !VALID_CATS.has(status) || iso2.length !== 2) {
      skippedBonus++;
      continue;
    }
    const country = countries.get(iso2);
    if (!country) {
      skippedBonus++;
      continue;
    }
    country.bonus[ref] = { status, conditions: conditions || "", source: sourceNote || "" };
    appliedBonus++;
  }

  const list = Array.from(countries.values()).sort((a, b) => a.name.localeCompare(b.name));

  /* ---------- changelog: diff against the previous build ---------- */
  const previous = readJSON(OUT_PATH, null);
  const prevByIso = new Map();
  if (previous && Array.isArray(previous.countries)) {
    for (const c of previous.countries) prevByIso.set(c.iso2, c);
  }

  const today = new Date().toISOString().slice(0, 10);
  const changes = [];
  if (prevByIso.size) {
    for (const c of list) {
      const before = prevByIso.get(c.iso2);
      if (!before) {
        changes.push({ date: today, iso2: c.iso2, name: c.name, type: "added", to: c.baseline });
        continue;
      }
      if (before.baseline !== c.baseline) {
        changes.push({
          date: today,
          iso2: c.iso2,
          name: c.name,
          type: "category",
          from: before.baseline,
          to: c.baseline,
        });
      } else if (before.maxStay !== c.maxStay && c.maxStay != null && before.maxStay != null) {
        changes.push({
          date: today,
          iso2: c.iso2,
          name: c.name,
          type: "stay",
          from: before.maxStay,
          to: c.maxStay,
        });
      }
    }
  }

  const changelog = readJSON(CHANGELOG_PATH, { entries: [] });
  if (!Array.isArray(changelog.entries)) changelog.entries = [];
  if (changes.length) {
    changelog.entries = [...changes, ...changelog.entries].slice(0, 300);
    changelog.updated = new Date().toISOString();
    fs.writeFileSync(CHANGELOG_PATH, JSON.stringify(changelog, null, 2) + "\n");
  } else if (!fs.existsSync(CHANGELOG_PATH)) {
    fs.writeFileSync(
      CHANGELOG_PATH,
      JSON.stringify({ updated: new Date().toISOString(), entries: [] }, null, 2) + "\n"
    );
  }

  /* ---------- emit ---------- */
  const out = {
    generated: today,
    lastVerified: snapshot ? snapshot.fetched : null,
    passport: "Indonesia",
    homeIso2: "ID",
    source: snapshot
      ? snapshot.source
      : { name: "Curated dataset", url: null, revision: null },
    fallbackSource: IATA_FALLBACK,
    categories: {
      visa_free: { label: CATEGORY_LABELS.visa_free, color: "#1fa363" },
      voa_or_easy_evisa: { label: CATEGORY_LABELS.voa_or_easy_evisa, color: "#2f9be0" },
      eta: { label: CATEGORY_LABELS.eta, color: "#e0ab13" },
      visa_required: { label: CATEGORY_LABELS.visa_required, color: "#d94141" },
    },
    referenceVisas: [
      { code: "US", label: "United States Visa", flag: "🇺🇸" },
      { code: "UK", label: "United Kingdom Visa", flag: "🇬🇧" },
      { code: "SCHENGEN", label: "Schengen Visa", flag: "🇪🇺" },
      { code: "IE", label: "Ireland Visa", flag: "🇮🇪" },
      { code: "AU", label: "Australia Visa", flag: "🇦🇺" },
      { code: "NZ", label: "New Zealand Visa", flag: "🇳🇿" },
      { code: "JP", label: "Japan Visa", flag: "🇯🇵" },
    ],
    countries: list,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n");

  /* ---------- report ---------- */
  const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };
  const basisCounts = { upstream: 0, override: 0, curated: 0 };
  let withGovLink = 0;
  list.forEach((c) => {
    counts[c.baseline]++;
    basisCounts[c.basis]++;
    if (c.isOfficialGov) withGovLink++;
  });

  console.log(`Wrote data/visa-data.json: ${list.length} countries, ${appliedBonus} bonus rules.`);
  console.log(`Skipped: ${skippedBaseline} baseline rows, ${skippedBonus} bonus rows.`);
  console.log("Category counts:", counts);
  console.log("Category basis:", basisCounts);
  console.log(`Official government links: ${withGovLink}/${list.length} (rest use IATA Travel Centre).`);
  if (!snapshot) {
    console.log("No upstream snapshot present — built from the curated layer only.");
    console.log("Run `node scripts/fetch-upstream.js` first for live data.");
  }
  if (changes.length) {
    console.log(`\nRecorded ${changes.length} change(s) to data/changelog.json:`);
    changes.slice(0, 20).forEach((ch) => {
      if (ch.type === "category") {
        console.log(`  ${ch.name}: ${CATEGORY_LABELS[ch.from]} -> ${CATEGORY_LABELS[ch.to]}`);
      } else if (ch.type === "stay") {
        console.log(`  ${ch.name}: stay ${ch.from}d -> ${ch.to}d`);
      } else {
        console.log(`  ${ch.name}: ${ch.type}`);
      }
    });
  }

  /* ---------- divergence report (maintenance signal) ---------- */
  if (snapshot) {
    const diverged = list.filter(
      (c) =>
        c.basis === "override" &&
        c.upstreamStatus &&
        UPSTREAM_TO_TIER[c.upstreamStatus] !== c.baseline
    );
    if (diverged.length) {
      console.log(`\n${diverged.length} country/countries intentionally overridden away from upstream:`);
      diverged.forEach((c) =>
        console.log(`  ${c.name}: upstream ${c.upstreamStatus} -> ${c.baseline}`)
      );
    }
    const missing = list.filter((c) => !c.upstreamStatus);
    if (missing.length) {
      console.log(`\n${missing.length} country/countries not found upstream (using curated tier):`);
      console.log("  " + missing.map((c) => c.name).join(", "));
    }
  }
}

main();
