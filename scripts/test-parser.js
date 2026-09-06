// Offline unit tests for the wikitext parser.
// Run: node scripts/test-parser.js
//
// These run in CI before the fetched data is allowed anywhere near
// data/visa-data.json, so an upstream markup change that breaks parsing
// fails loudly instead of silently publishing an empty dashboard.

const fs = require("fs");
const path = require("path");
const P = require("./lib/parse-wikitext");

let passed = 0;
let failed = 0;

function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL  ${label}\n        expected: ${e}\n        actual:   ${a}`);
  }
}

function checkTrue(label, condition) {
  if (condition) passed++;
  else {
    failed++;
    console.error(`FAIL  ${label}`);
  }
}

/* ---------- splitTopLevel ---------- */
check("splitTopLevel: plain", P.splitTopLevel("a||b||c", "||"), ["a", "b", "c"]);
check(
  "splitTopLevel: ignores pipes inside templates",
  P.splitTopLevel("{{flag|Japan}}||{{Visa free}}", "||"),
  ["{{flag|Japan}}", "{{Visa free}}"]
);
check(
  "splitTopLevel: ignores pipes inside wikilinks",
  P.splitTopLevel("[[Japan|Nippon]]||x", "||"),
  ["[[Japan|Nippon]]", "x"]
);
check(
  "splitTopLevel: nested templates",
  P.splitTopLevel("{{a|{{b|c}}}}|d", "|"),
  ["{{a|{{b|c}}}}", "d"]
);

/* ---------- template handling ---------- */
check("findTemplates", P.findTemplates("x {{Visa free}} y {{flag|Japan}}"), [
  "Visa free",
  "flag|Japan",
]);
check("parseTemplate", P.parseTemplate("flag|Japan"), { name: "flag", params: ["Japan"] });

/* ---------- toPlainText ---------- */
check("toPlainText: strips refs", P.toPlainText("Hello<ref>junk</ref> world"), "Hello world");
check("toPlainText: strips self-closing refs", P.toPlainText('A<ref name="x"/> B'), "A B");
check("toPlainText: unwraps piped links", P.toPlainText("[[Japan|Nippon]]"), "Nippon");
check("toPlainText: unwraps plain links", P.toPlainText("[[Japan]]"), "Japan");
check("toPlainText: drops templates", P.toPlainText("a {{Visa free}} b"), "a b");
check("toPlainText: strips html comments", P.toPlainText("a<!-- hide -->b"), "ab");

/* ---------- country names ---------- */
check("country: {{flag|X}}", P.extractCountryName("{{flag|Albania}}"), "Albania");
check("country: flagdeco + link", P.extractCountryName("{{flagdeco|JPN}} [[Japan]]"), "Japan");
check(
  "country: prefers wikilink label over flag key",
  P.extractCountryName("{{flagicon|MMR}} [[Myanmar|Burma]]"),
  "Burma"
);

/* ---------- statuses ---------- */
check("status: visa free", P.extractStatus("{{Visa free}}"), "visa_free");
check("status: visa not required", P.extractStatus("{{Visa not required}}"), "visa_free");
check("status: voa", P.extractStatus("{{Visa on arrival}}"), "visa_on_arrival");
check("status: evisa", P.extractStatus("{{eVisa}}"), "evisa");
check("status: eta", P.extractStatus("{{eTA}}"), "eta");
check("status: visa required", P.extractStatus("{{Visa required}}"), "visa_required");
check("status: admission refused", P.extractStatus("{{Admission refused}}"), "admission_refused");
check("status: unknown when absent", P.extractStatus(""), "unknown");

/* ---------- allowed stay ---------- */
check("stay: days", P.extractStay("90 days").days, 90);
check("stay: months normalized", P.extractStay("3 months").days, 90);
check("stay: years normalized", P.extractStay("1 year").days, 365);
check("stay: picks the largest mentioned", P.extractStay("30 days (90 days per year)").days, 90);
check("stay: empty", P.extractStay("").days, null);

/* ---------- full table parse ---------- */
const fixture = fs.readFileSync(
  path.join(__dirname, "fixtures", "sample-visa-table.wiki"),
  "utf8"
);
const rows = P.parseVisaTables(fixture);
const byName = Object.fromEntries(rows.map((r) => [r.name, r]));

checkTrue("parse: found rows from both wikitables", rows.length === 15);
checkTrue("parse: skipped the non-wikitable infobox", !byName["1"]);
check("parse: Albania status", byName["Albania"].status, "visa_free");
check("parse: Albania stay", byName["Albania"].stayDays, 90);
check("parse: Algeria has no stay", byName["Algeria"].stayDays, null);
check("parse: Japan resolved via wikilink", byName["Japan"].status, "visa_free");
check("parse: Japan stay", byName["Japan"].stayDays, 15);
check("parse: multi-line row (Cambodia)", byName["Cambodia"].status, "visa_on_arrival");
check("parse: Cambodia stay", byName["Cambodia"].stayDays, 30);
check("parse: South Korea eTA", byName["South Korea"].status, "eta");
check("parse: Brunei freedom of movement", byName["Brunei"].status, "freedom_of_movement");
check("parse: North Korea admission refused", byName["North Korea"].status, "admission_refused");
check("parse: Georgia year normalized", byName["Georgia"].stayDays, 365);
check("parse: dependent territory table included", byName["Hong Kong"].status, "visa_free");
checkTrue(
  "parse: wrapped note captured",
  byName["Turkey"].notes.includes("wraps across a second physical line")
);
checkTrue("parse: ref urls captured", byName["Albania"].refUrls.includes("https://punetejashtme.gov.al/en/"));
checkTrue("parse: notes exclude ref markup", !byName["Albania"].notes.includes("cite web"));

/* ---------- robustness ---------- */
check("parse: empty input", P.parseVisaTables(""), []);
check("parse: null input", P.parseVisaTables(null), []);
check("parse: junk input", P.parseVisaTables("no tables here at all"), []);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
