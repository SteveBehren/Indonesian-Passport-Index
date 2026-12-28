// Builds data/visa-data.json from the curated source files:
//
//   scripts/raw/baseline.psv        canonical name, tier, allowed stay, note
//   scripts/raw/tier-overrides.psv  countries reclassified, with a reason
//   scripts/raw/bonus.psv           second-visa unlock rules
//   scripts/raw/notices.psv         own label and notice for a country, where needed
//   scripts/raw/official-links.psv  authoritative government link per country
//
// Precedence for the displayed category: tier override > baseline.
//
// Any category or allowed-stay change against the previous build is appended
// to data/changelog.json, which the dashboard's "Recent changes" feed reads.
// So editing a .psv and rebuilding produces a dated changelog entry for free.
//
// Run: node scripts/build-visa-data.js

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const RAW_DIR = path.join(__dirname, "raw");
const DATA_DIR = path.join(ROOT, "data");
const OUT_PATH = path.join(DATA_DIR, "visa-data.json");
const CHANGELOG_PATH = path.join(DATA_DIR, "changelog.json");

const VALID_CATS = new Set(["visa_free", "voa_or_easy_evisa", "eta", "visa_required"]);
const VALID_REF = new Set(["US", "UK", "SCHENGEN", "IE", "AU", "NZ", "JP"]);

// Sentence case, per the style guide. Colours live in css/style.css only.
const CATEGORY_LABELS = {
  visa_free: "Visa-free",
  voa_or_easy_evisa: "VoA / eVisa",
  eta: "ETA required",
  visa_required: "Visa required",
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
  const notices = new Map(readPSV("notices.psv").map(([iso2, label, text]) => [iso2, { label, text }]));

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

    const override = overrides.get(iso2) || null;

    // Resolve the displayed tier.
    const baseline = override ? override.category : category;
    const basis = override ? "override" : "curated";

    const dayMatch = (maxDaysRaw || "").match(/\d+/);
    const maxStay = dayMatch ? parseInt(dayMatch[0], 10) : null;

    const note = noteParts.join("|").trim();
    const link = links.get(iso2) || IATA_FALLBACK;

    countries.set(iso2, {
      iso2,
      name,
      baseline,
      basis,
      maxStay,
      note,
      overrideReason: override ? override.reason : "",
      official: link,
      isOfficialGov: links.has(iso2),
      ...(notices.has(iso2) ? { notice: notices.get(iso2) } : {}),
      bonus: {},
    });
  }

  let skippedBonus = 0;
  let appliedBonus = 0;
  for (const row of bonusRows) {
    const [refRaw, , iso2raw, status, conditions, sourceNote, until] = row;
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
    country.bonus[ref] = { status, conditions: conditions || "", source: sourceNote || "", ...(until ? { until } : {}) };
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
    passport: "Indonesia",
    homeIso2: "ID",
    fallbackSource: IATA_FALLBACK,
    categories: {
      visa_free: { label: CATEGORY_LABELS.visa_free },
      voa_or_easy_evisa: { label: CATEGORY_LABELS.voa_or_easy_evisa },
      eta: { label: CATEGORY_LABELS.eta },
      visa_required: { label: CATEGORY_LABELS.visa_required },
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
  const basisCounts = { override: 0, curated: 0 };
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

}

main();
