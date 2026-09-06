// Fetches the current visa-requirements table for Indonesian passport holders
// and writes data/upstream-snapshot.json.
//
//   node scripts/fetch-upstream.js              # live fetch
//   node scripts/fetch-upstream.js --fixture    # parse the offline fixture
//   node scripts/fetch-upstream.js --dry-run    # fetch + report, write nothing
//
// Runs in CI (see .github/workflows/update-data.yml) where outbound network
// access is available. It refuses to write a snapshot that fails the sanity
// guards below, so a markup change or a truncated response can never publish
// a hollowed-out dataset.

const fs = require("fs");
const path = require("path");
const { parseVisaTables } = require("./lib/parse-wikitext");
const { resolveIso2, normalizeName } = require("./lib/country-aliases");

const ROOT = path.join(__dirname, "..");
const RAW_DIR = path.join(__dirname, "raw");
const OUT_PATH = path.join(ROOT, "data", "upstream-snapshot.json");

const SOURCE_PAGE = "Visa_requirements_for_Indonesian_citizens";
const API_URL =
  `https://en.wikipedia.org/w/api.php?action=parse&page=${SOURCE_PAGE}` +
  `&prop=wikitext|revid&format=json&formatversion=2`;
const PAGE_URL = `https://en.wikipedia.org/wiki/${SOURCE_PAGE}`;

// Wikimedia's policy requires a descriptive UA with a contact URL.
const USER_AGENT =
  "IndonesianPassportIndex/1.0 (https://github.com/SteveBehren/Indonesian-Passport-Index) Node";

// Sanity guards. The real page lists ~190-230 destinations; anything far
// outside that means the markup changed or the response was truncated.
const MIN_ROWS = 150;
const MIN_MATCHED = 140;

function readBaselineNames() {
  const file = path.join(RAW_DIR, "baseline.psv");
  const nameToIso = new Map();
  const isoToName = new Map();
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const [name, iso2] = trimmed.split("|").map((c) => c.trim());
    if (!name || !iso2 || iso2.length !== 2) continue;
    nameToIso.set(normalizeName(name), iso2.toUpperCase());
    isoToName.set(iso2.toUpperCase(), name);
  }
  return { nameToIso, isoToName };
}

async function fetchWikitext() {
  const res = await fetch(API_URL, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Upstream fetch failed: HTTP ${res.status} ${res.statusText}`);
  const json = await res.json();
  if (json.error) throw new Error(`Upstream API error: ${json.error.info || json.error.code}`);
  const wikitext = json?.parse?.wikitext;
  const revid = json?.parse?.revid ?? null;
  if (typeof wikitext !== "string" || wikitext.length < 5000) {
    throw new Error(`Upstream returned suspiciously short wikitext (${wikitext?.length ?? 0} chars)`);
  }
  return { wikitext, revid };
}

async function main() {
  const args = process.argv.slice(2);
  const useFixture = args.includes("--fixture");
  const dryRun = args.includes("--dry-run");

  let wikitext;
  let revid = null;

  if (useFixture) {
    wikitext = fs.readFileSync(
      path.join(__dirname, "fixtures", "sample-visa-table.wiki"),
      "utf8"
    );
    console.log("Parsing offline fixture (no network).");
  } else {
    console.log(`Fetching ${PAGE_URL} ...`);
    ({ wikitext, revid } = await fetchWikitext());
    console.log(`Fetched ${wikitext.length} chars, revision ${revid}.`);
  }

  const rows = parseVisaTables(wikitext);
  console.log(`Parsed ${rows.length} rows.`);

  if (!useFixture && rows.length < MIN_ROWS) {
    throw new Error(
      `Guard tripped: parsed only ${rows.length} rows (expected >= ${MIN_ROWS}). ` +
      `Upstream markup likely changed — refusing to write a snapshot.`
    );
  }

  const { nameToIso, isoToName } = readBaselineNames();
  const matched = [];
  const unmatched = [];

  for (const row of rows) {
    const iso2 = resolveIso2(row.name, nameToIso);
    if (!iso2) {
      unmatched.push(row.name);
      continue;
    }
    matched.push({
      iso2,
      name: isoToName.get(iso2) || row.name,
      upstreamName: row.name,
      status: row.status,
      stayDays: row.stayDays,
      stayText: row.stayText,
      notes: row.notes,
      refUrls: row.refUrls.slice(0, 3),
    });
  }

  console.log(`Matched ${matched.length} to known ISO2 codes.`);
  if (unmatched.length) {
    console.log(
      `Unmatched upstream rows (${unmatched.length}) — these are usually ` +
      `dependent territories we do not track: ${unmatched.slice(0, 25).join(", ")}` +
      (unmatched.length > 25 ? ", ..." : "")
    );
  }

  if (!useFixture && matched.length < MIN_MATCHED) {
    throw new Error(
      `Guard tripped: only ${matched.length} rows matched a known country ` +
      `(expected >= ${MIN_MATCHED}). Refusing to write a snapshot.`
    );
  }

  const snapshot = {
    fetched: new Date().toISOString(),
    source: {
      name: "Wikipedia — Visa requirements for Indonesian citizens",
      url: PAGE_URL,
      revision: revid,
    },
    counts: {
      parsed: rows.length,
      matched: matched.length,
      unmatched: unmatched.length,
    },
    unmatched,
    countries: matched.sort((a, b) => a.iso2.localeCompare(b.iso2)),
  };

  if (dryRun) {
    console.log("--dry-run: not writing. Status distribution:");
    const dist = {};
    matched.forEach((m) => { dist[m.status] = (dist[m.status] || 0) + 1; });
    console.log(dist);
    return;
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(snapshot, null, 2) + "\n");
  console.log(`Wrote ${path.relative(ROOT, OUT_PATH)}`);
}

main().catch((err) => {
  console.error(`\nfetch-upstream failed: ${err.message}`);
  process.exit(1);
});
