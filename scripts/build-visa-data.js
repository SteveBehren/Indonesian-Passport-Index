// Merges raw research output (pipe-delimited text files) into data/visa-data.json.
//
// Inputs:
//   scripts/raw/baseline.psv   Name|ISO2|Category|MaxDays|Note
//   scripts/raw/bonus.psv      ReferenceVisa|DestinationCountry|ISO2|ResultingStatus|Conditions|SourceNote
//
// Category values expected in baseline.psv: visa_free | voa_or_easy_evisa | eta | visa_required
// ReferenceVisa values expected in bonus.psv: US | UK | SCHENGEN | IE | AU | NZ | JP
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const RAW_DIR = path.join(__dirname, "raw");
const VALID_CATS = new Set(["visa_free", "voa_or_easy_evisa", "eta", "visa_required"]);
const VALID_REF = new Set(["US", "UK", "SCHENGEN", "IE", "AU", "NZ", "JP"]);

function readPSV(file) {
  const p = path.join(RAW_DIR, file);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("|").map((c) => c.trim()));
}

function main() {
  const baselineRows = readPSV("baseline.psv");
  const bonusRows = readPSV("bonus.psv");

  const countries = new Map(); // iso2 -> country obj
  let skippedBaseline = 0;

  for (const row of baselineRows) {
    const [name, iso2raw, category, maxDaysRaw, ...noteParts] = row;
    const iso2 = (iso2raw || "").toUpperCase();
    if (!name || iso2.length !== 2 || !VALID_CATS.has(category)) { skippedBaseline++; continue; }
    if (iso2 === "ID") continue; // home country, not a destination
    const dayMatch = (maxDaysRaw || "").match(/\d+/);
    const maxStay = dayMatch ? parseInt(dayMatch[0], 10) : null;
    let note = noteParts.join("|").trim();
    const uncertain = /\[UNCERTAIN/i.test(note);
    note = note.replace(/\s*\[UNCERTAIN[^\]]*\]/gi, "").trim();
    if (uncertain) note += (note ? " " : "") + "(Unconfirmed by a primary source — please verify before booking.)";
    countries.set(iso2, {
      iso2, name, baseline: category, maxStay, note,
      bonus: {},
    });
  }

  let skippedBonus = 0, appliedBonus = 0;
  for (const row of bonusRows) {
    const [refRaw, destName, iso2raw, status, conditions, sourceNote] = row;
    const ref = (refRaw || "").toUpperCase().replace("NEWZEALAND", "NZ").replace("IRELAND", "IE");
    const iso2 = (iso2raw || "").toUpperCase();
    if (!VALID_REF.has(ref) || !VALID_CATS.has(status) || iso2.length !== 2) { skippedBonus++; continue; }
    const country = countries.get(iso2);
    if (!country) { skippedBonus++; continue; }
    country.bonus[ref] = { status, conditions: conditions || "", source: sourceNote || "" };
    appliedBonus++;
  }

  const out = {
    generated: new Date().toISOString().slice(0, 10),
    passport: "Indonesia",
    homeIso2: "ID",
    categories: {
      visa_free: { label: "Visa-Free", color: "#1fa363" },
      voa_or_easy_evisa: { label: "Visa on Arrival / Easy e-Visa", color: "#2f9be0" },
      eta: { label: "ETA Required", color: "#e0ab13" },
      visa_required: { label: "Visa Required", color: "#d94141" },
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
    countries: Array.from(countries.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };

  fs.writeFileSync(path.join(ROOT, "data", "visa-data.json"), JSON.stringify(out, null, 2));
  console.log(`Wrote data/visa-data.json: ${out.countries.length} countries, ${appliedBonus} bonus rules applied.`);
  console.log(`Skipped: ${skippedBaseline} baseline rows, ${skippedBonus} bonus rows (bad format or unknown iso2).`);

  // Sanity: report countries with no bonus even though a bonus visa could plausibly help
  const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };
  out.countries.forEach((c) => counts[c.baseline]++);
  console.log("Baseline category counts:", counts);
}

main();
