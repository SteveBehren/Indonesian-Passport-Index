// Asserts the invariants the dashboard relies on, so a bad edit to the
// curated source files is caught before it reaches the site.
// Run after every build: node scripts/validate-data.js

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "visa-data.json");
const TOPO_INDEX_PATH = path.join(ROOT, "data", "topo-index.json");

const VALID_CATS = new Set(["visa_free", "voa_or_easy_evisa", "eta", "visa_required"]);
const MIN_COUNTRIES = 190;
const MIN_VISA_FREE = 15; // a collapse below this means an edit went wrong

const errors = [];
const warnings = [];

function fail(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

// Rules from the brand style guide that apply to every published sentence.
// Legal content must be exact or silent, so a rule that is only inferred is
// removed from the data rather than shown with a caveat.
const HEDGING = /\b(unconfirmed|presumed|uncertain|inferred|assumed|beta|may not be accurate|verify)\b/i;
function checkProse(where, text) {
  if (!text) return;
  if (/[\u2014\u2013]/.test(text)) fail(`${where}: contains an em or en dash: "${text.slice(0, 70)}"`);
  if (HEDGING.test(text)) fail(`${where}: hedging language: "${text.slice(0, 70)}"`);
}

const data = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));

/* ---------- shape ---------- */
if (!Array.isArray(data.countries)) fail("countries is not an array");
if (data.passport !== "Indonesia") fail(`unexpected passport: ${data.passport}`);
if (!data.categories || Object.keys(data.categories).length !== 4) {
  fail("expected exactly 4 categories");
}
if (!Array.isArray(data.referenceVisas) || !data.referenceVisas.length) {
  fail("referenceVisas missing or empty");
}

const countries = data.countries || [];

/* ---------- volume ---------- */
if (countries.length < MIN_COUNTRIES) {
  fail(`only ${countries.length} countries (expected >= ${MIN_COUNTRIES})`);
}

/* ---------- per-country invariants ---------- */
const seenIso = new Set();
const counts = { visa_free: 0, voa_or_easy_evisa: 0, eta: 0, visa_required: 0 };

for (const c of countries) {
  const where = c.name || c.iso2 || "<unnamed>";
  if (!c.iso2 || !/^[A-Z]{2}$/.test(c.iso2)) fail(`${where}: bad iso2 "${c.iso2}"`);
  if (seenIso.has(c.iso2)) fail(`${where}: duplicate iso2 ${c.iso2}`);
  seenIso.add(c.iso2);

  if (!c.name || typeof c.name !== "string") fail(`${c.iso2}: missing name`);
  if (!VALID_CATS.has(c.baseline)) fail(`${where}: invalid category "${c.baseline}"`);
  else counts[c.baseline]++;

  if (c.maxStay != null && (!Number.isInteger(c.maxStay) || c.maxStay < 0 || c.maxStay > 3650)) {
    fail(`${where}: implausible maxStay ${c.maxStay}`);
  }

  if (!c.official || !c.official.url || !/^https?:\/\//.test(c.official.url)) {
    fail(`${where}: missing or malformed official source link`);
  }

  for (const [ref, bonus] of Object.entries(c.bonus || {})) {
    if (!VALID_CATS.has(bonus.status)) {
      fail(`${where}: bonus[${ref}] has invalid status "${bonus.status}"`);
    }
    if (bonus.until && !/^\d{4}-\d{2}-\d{2}$/.test(bonus.until)) fail(`${where}: bonus[${ref}] has a malformed until date "${bonus.until}"`);
    checkProse(`${where}: bonus[${ref}]`, bonus.conditions);
  }

  if (c.notice && !(c.notice.label && c.notice.text)) fail(`${where}: notice needs a label and a text`);
  checkProse(`${where}: notice`, c.notice && `${c.notice.label} ${c.notice.text}`);
  checkProse(`${where}: note`, c.note);
  checkProse(`${where}: overrideReason`, c.overrideReason);
  checkProse(`${where}: official.name`, c.official && c.official.name);
}

/* ---------- distribution sanity ---------- */
if (counts.visa_free < MIN_VISA_FREE) {
  fail(`only ${counts.visa_free} visa-free countries (expected >= ${MIN_VISA_FREE})`);
}
if (counts.visa_required === countries.length) {
  fail("every country is visa_required — the build almost certainly went wrong");
}

/* ---------- map coverage ---------- */
if (fs.existsSync(TOPO_INDEX_PATH)) {
  const topoIndex = JSON.parse(fs.readFileSync(TOPO_INDEX_PATH, "utf8"));
  const missing = countries.filter((c) => !(c.iso2 in topoIndex)).map((c) => c.name);
  if (missing.length > 12) {
    fail(`${missing.length} countries have no map geometry: ${missing.slice(0, 15).join(", ")}`);
  } else if (missing.length) {
    warn(`${missing.length} countries not on the map (microstates are expected): ${missing.join(", ")}`);
  }
}

/* ---------- provenance ---------- */
if (!data.generated || !/^\d{4}-\d{2}-\d{2}$/.test(data.generated)) {
  fail(`missing or malformed generated date: ${data.generated}`);
}
if (!data.fallbackSource || !data.fallbackSource.url) {
  fail("fallbackSource missing");
}

/* ---------- report ---------- */
warnings.forEach((w) => console.warn(`WARN  ${w}`));
if (errors.length) {
  errors.forEach((e) => console.error(`ERROR ${e}`));
  console.error(`\nValidation failed: ${errors.length} error(s).`);
  process.exit(1);
}
console.log(`Validation passed: ${countries.length} countries.`);
console.log("Category counts:", counts);
console.log(
  `Official government links: ${countries.filter((c) => c.isOfficialGov).length}/${countries.length}`
);
