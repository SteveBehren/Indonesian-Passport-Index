// Pure parser for MediaWiki "Visa requirements for <X> citizens" tables.
//
// Kept dependency-free and side-effect-free so it can be unit-tested offline
// against fixtures (see scripts/test-parser.js) without any network access.
//
// The upstream page is community-maintained but citation-backed, and tracks
// government policy changes within days. It is used here as the *change
// detection feed*: it supplies allowed-stay values and tells us when a
// requirement flips. Authoritative per-country links live in
// scripts/sources/official-links.psv and are what users are pointed at.

/** Status vocabulary emitted by this parser (upstream's own granularity). */
const UPSTREAM_STATUS = {
  VISA_FREE: "visa_free",
  VISA_ON_ARRIVAL: "visa_on_arrival",
  EVISA: "evisa",
  ETA: "eta",
  VISA_REQUIRED: "visa_required",
  FREEDOM_OF_MOVEMENT: "freedom_of_movement",
  ADMISSION_REFUSED: "admission_refused",
  UNKNOWN: "unknown",
};

// Template name (lowercased, trimmed) -> normalized status.
const STATUS_TEMPLATES = new Map([
  ["visa not required", UPSTREAM_STATUS.VISA_FREE],
  ["visa free", UPSTREAM_STATUS.VISA_FREE],
  ["visa-free", UPSTREAM_STATUS.VISA_FREE],
  ["visa waiver", UPSTREAM_STATUS.VISA_FREE],
  ["visa on arrival", UPSTREAM_STATUS.VISA_ON_ARRIVAL],
  ["visa on arrival/evisa", UPSTREAM_STATUS.VISA_ON_ARRIVAL],
  ["voa", UPSTREAM_STATUS.VISA_ON_ARRIVAL],
  ["evisa", UPSTREAM_STATUS.EVISA],
  ["e-visa", UPSTREAM_STATUS.EVISA],
  ["online visa", UPSTREAM_STATUS.EVISA],
  ["eta", UPSTREAM_STATUS.ETA],
  ["e-ta", UPSTREAM_STATUS.ETA],
  ["electronic authorisation", UPSTREAM_STATUS.ETA],
  ["electronic authorization", UPSTREAM_STATUS.ETA],
  ["electronic travel authorisation", UPSTREAM_STATUS.ETA],
  ["electronic travel authorization", UPSTREAM_STATUS.ETA],
  ["visa required", UPSTREAM_STATUS.VISA_REQUIRED],
  ["visa requried", UPSTREAM_STATUS.VISA_REQUIRED], // upstream typo seen in the wild
  ["freedom of movement", UPSTREAM_STATUS.FREEDOM_OF_MOVEMENT],
  ["admission refused", UPSTREAM_STATUS.ADMISSION_REFUSED],
  ["travel banned", UPSTREAM_STATUS.ADMISSION_REFUSED],
]);

/**
 * Strip <ref>...</ref>, self-closing refs, and HTML comments.
 * Refs carry the upstream citations; we keep them out of display text but
 * surface their raw URLs separately via extractRefUrls().
 */
function stripRefs(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>/]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "");
}

/** Pull citation URLs out of a cell's <ref> blocks, in document order. */
function extractRefUrls(text) {
  const urls = [];
  const refBlocks = text.match(/<ref[^>]*>[\s\S]*?<\/ref>/gi) || [];
  for (const block of refBlocks) {
    // Both bare URLs and {{cite web|url=...}} forms.
    const re = /https?:\/\/[^\s|}\]<]+/g;
    let m;
    while ((m = re.exec(block)) !== null) {
      const url = m[0].replace(/[.,;)]+$/, "");
      if (!urls.includes(url)) urls.push(url);
    }
  }
  return urls;
}

/**
 * Split a string on a delimiter, but only at brace/bracket depth zero, so
 * that `||` or `|` inside {{templates}} and [[links]] is not treated as a
 * cell separator. This is the crux of parsing MediaWiki tables correctly.
 */
function splitTopLevel(text, delimiter) {
  const parts = [];
  let depthCurly = 0;
  let depthSquare = 0;
  let buf = "";
  let i = 0;
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    if (two === "{{") { depthCurly++; buf += two; i += 2; continue; }
    if (two === "}}") { depthCurly = Math.max(0, depthCurly - 1); buf += two; i += 2; continue; }
    if (two === "[[") { depthSquare++; buf += two; i += 2; continue; }
    if (two === "]]") { depthSquare = Math.max(0, depthSquare - 1); buf += two; i += 2; continue; }
    if (depthCurly === 0 && depthSquare === 0 && text.startsWith(delimiter, i)) {
      parts.push(buf);
      buf = "";
      i += delimiter.length;
      continue;
    }
    buf += text[i];
    i += 1;
  }
  parts.push(buf);
  return parts;
}

/** Extract the top-level {{template}} invocations from a cell. */
function findTemplates(text) {
  const templates = [];
  let depth = 0;
  let start = -1;
  let i = 0;
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    if (two === "{{") {
      if (depth === 0) start = i + 2;
      depth++;
      i += 2;
      continue;
    }
    if (two === "}}") {
      depth--;
      if (depth === 0 && start >= 0) {
        templates.push(text.slice(start, i));
        start = -1;
      }
      i += 2;
      continue;
    }
    i += 1;
  }
  return templates;
}

/** Template invocation -> { name, params[] }. */
function parseTemplate(inner) {
  const parts = splitTopLevel(inner, "|");
  return {
    name: (parts[0] || "").trim().toLowerCase(),
    params: parts.slice(1).map((p) => p.trim()),
  };
}

/**
 * Reduce wikitext to plain readable text: unwrap links, drop templates and
 * markup, collapse whitespace.
 */
function toPlainText(text) {
  let out = stripRefs(text);
  // [[target|label]] -> label ; [[target]] -> target
  out = out.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  out = out.replace(/\[\[([^\]]+)\]\]/g, "$1");
  // [http://x label] -> label
  out = out.replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1");
  out = out.replace(/\[https?:\/\/[^\s\]]+\]/g, "");
  // Drop remaining templates entirely (status/flag templates handled elsewhere).
  let prev;
  do {
    prev = out;
    out = out.replace(/\{\{[^{}]*\}\}/g, "");
  } while (out !== prev);
  out = out.replace(/'''?/g, "");        // bold / italic
  out = out.replace(/<br\s*\/?>/gi, " ");
  out = out.replace(/<[^>]+>/g, "");     // stray html
  out = out.replace(/&nbsp;/g, " ");
  out = out.replace(/\s+/g, " ").trim();
  out = out.replace(/^[|*#:;\s-]+/, "").trim();
  return out;
}

/**
 * Country name from the first cell. Handles {{flag|X}}, {{flagicon|X}} [[X]],
 * {{flagdeco|X}} [[X|Y]], and bare [[X]].
 */
function extractCountryName(cell) {
  const templates = findTemplates(cell).map(parseTemplate);
  const flagTpl = templates.find((t) =>
    ["flag", "flagcountry", "flagdeco", "flagicon", "flag+link"].includes(t.name)
  );

  // A wikilink label is more precise than the flag template's country key
  // whenever both are present (e.g. {{flagdeco|MMR}} [[Myanmar]]).
  const withoutTemplates = cell.replace(/\{\{[^{}]*\}\}/g, " ");
  const linkMatch = withoutTemplates.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
  if (linkMatch) {
    const label = (linkMatch[2] || linkMatch[1]).trim();
    const cleaned = label.replace(/^Visa requirements for .*$/i, "").trim();
    if (cleaned) return toPlainText(cleaned);
  }

  if (flagTpl && flagTpl.params.length) return toPlainText(flagTpl.params[0]);

  const plain = toPlainText(cell);
  return plain || null;
}

/** Status from the second cell's template, falling back to prose matching. */
function extractStatus(cell) {
  const templates = findTemplates(cell).map(parseTemplate);
  for (const tpl of templates) {
    const hit = STATUS_TEMPLATES.get(tpl.name);
    if (hit) return hit;
  }
  const plain = toPlainText(cell).toLowerCase();
  if (!plain) return UPSTREAM_STATUS.UNKNOWN;
  for (const [key, value] of STATUS_TEMPLATES) {
    if (plain.includes(key)) return value;
  }
  return UPSTREAM_STATUS.UNKNOWN;
}

/**
 * Allowed stay -> { days, text }. Normalizes months/years to days so the
 * dashboard can sort and compare, while keeping the original wording.
 */
function extractStay(cell) {
  const text = toPlainText(cell);
  if (!text) return { days: null, text: "" };

  // Prefer the largest explicit day-equivalent mentioned (some cells read
  // "30 days (90 days per year)").
  const patterns = [
    { re: /(\d+)\s*day/gi, mult: 1 },
    { re: /(\d+)\s*month/gi, mult: 30 },
    { re: /(\d+)\s*year/gi, mult: 365 },
    { re: /(\d+)\s*week/gi, mult: 7 },
  ];
  let best = null;
  for (const { re, mult } of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const value = parseInt(m[1], 10) * mult;
      if (Number.isFinite(value) && (best === null || value > best)) best = value;
    }
  }
  return { days: best, text };
}

/**
 * Parse every wikitable in the page into country rows.
 * Returns [{ name, status, stayDays, stayText, notes, refUrls }].
 */
function parseVisaTables(wikitext) {
  if (typeof wikitext !== "string" || !wikitext.trim()) return [];

  const rows = [];
  const seen = new Set();

  // Grab each table body between {| ... |}
  const tableRe = /\{\|([\s\S]*?)\n\|\}/g;
  let tableMatch;
  while ((tableMatch = tableRe.exec(wikitext)) !== null) {
    const body = tableMatch[1];
    if (!/class\s*=\s*"[^"]*wikitable/i.test(body.slice(0, 200))) continue;

    // Rows are separated by lines that are exactly `|-` (plus optional style).
    const rawRows = body.split(/\n\|-[^\n]*\n/);
    for (const rawRow of rawRows) {
      if (!rawRow.trim()) continue;
      // Skip header rows.
      if (/^\s*!/.test(rawRow)) continue;

      const cells = extractCells(rawRow);
      if (cells.length < 2) continue;

      const name = extractCountryName(cells[0]);
      if (!name || name.length > 60) continue;
      // Header-ish or footnote rows.
      if (/^(country|territory|notes?|visa requirement)$/i.test(name)) continue;

      const status = extractStatus(cells[1]);
      if (status === UPSTREAM_STATUS.UNKNOWN) continue;

      const stay = extractStay(cells[2] || "");
      const notes = toPlainText(cells[3] || "");
      const refUrls = [
        ...extractRefUrls(cells[1] || ""),
        ...extractRefUrls(cells[3] || ""),
      ];

      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      rows.push({
        name,
        status,
        stayDays: stay.days,
        stayText: stay.text,
        notes,
        refUrls,
      });
    }
  }
  return rows;
}

/**
 * Split one table row's wikitext into cells. MediaWiki allows both
 * `| a || b || c` on one line and one `| cell` per line; pages mix the two.
 */
function extractCells(rawRow) {
  const lines = rawRow.split("\n").filter((l) => l.trim() !== "");
  const cells = [];
  for (const line of lines) {
    const trimmed = line.replace(/^\s+/, "");
    if (!trimmed.startsWith("|")) {
      // Continuation of the previous cell (wrapped notes).
      if (cells.length) cells[cells.length - 1] += " " + line.trim();
      continue;
    }
    const withoutLeading = trimmed.replace(/^\|+/, "");
    const inline = splitTopLevel(withoutLeading, "||");
    for (const part of inline) cells.push(part.trim());
  }
  return cells;
}

module.exports = {
  UPSTREAM_STATUS,
  parseVisaTables,
  // exported for unit tests
  splitTopLevel,
  findTemplates,
  parseTemplate,
  toPlainText,
  extractCountryName,
  extractStatus,
  extractStay,
  extractCells,
  extractRefUrls,
  stripRefs,
};
