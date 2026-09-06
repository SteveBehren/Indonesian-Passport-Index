// Reconciles upstream country naming with the ISO2 keys this project uses.
//
// The canonical name for each ISO2 lives in scripts/raw/baseline.psv; this
// table only lists the *alternative* spellings upstream may use, so a rename
// there doesn't silently drop a country from the dashboard.

/** alias (lowercased) -> canonical name as used in baseline.psv */
const ALIASES = new Map(Object.entries({
  "burma": "Myanmar",
  "cape verde": "Cabo Verde",
  "cabo verde": "Cabo Verde",
  "côte d'ivoire": "Ivory Coast",
  "cote d'ivoire": "Ivory Coast",
  "ivory coast": "Ivory Coast",
  "czech republic": "Czechia",
  "east timor": "Timor-Leste",
  "timor leste": "Timor-Leste",
  "swaziland": "Eswatini",
  "holy see": "Vatican City",
  "vatican": "Vatican City",
  "vatican city state": "Vatican City",
  "russian federation": "Russia",
  "korea, south": "South Korea",
  "republic of korea": "South Korea",
  "south korea": "South Korea",
  "korea, north": "North Korea",
  "democratic people's republic of korea": "North Korea",
  "north korea": "North Korea",
  "united states of america": "United States",
  "usa": "United States",
  "united kingdom of great britain and northern ireland": "United Kingdom",
  "great britain": "United Kingdom",
  "macau": "Macao",
  "macao sar": "Macao",
  "hong kong sar": "Hong Kong",
  "dr congo": "Democratic Republic of the Congo",
  "democratic republic of congo": "Democratic Republic of the Congo",
  "congo, democratic republic of the": "Democratic Republic of the Congo",
  "congo-kinshasa": "Democratic Republic of the Congo",
  "congo": "Republic of the Congo",
  "congo, republic of the": "Republic of the Congo",
  "congo-brazzaville": "Republic of the Congo",
  "são tomé and príncipe": "Sao Tome and Principe",
  "sao tome and principe": "Sao Tome and Principe",
  "state of palestine": "Palestine",
  "palestinian territories": "Palestine",
  "türkiye": "Turkey",
  "turkiye": "Turkey",
  "the gambia": "Gambia",
  "the bahamas": "Bahamas",
  "federated states of micronesia": "Micronesia",
  "micronesia, federated states of": "Micronesia",
  "netherlands, kingdom of the": "Netherlands",
  "republic of ireland": "Ireland",
  "north macedonia": "North Macedonia",
  "macedonia": "North Macedonia",
  "moldova, republic of": "Moldova",
  "brunei darussalam": "Brunei",
  "lao people's democratic republic": "Laos",
  "laos": "Laos",
  "viet nam": "Vietnam",
  "syrian arab republic": "Syria",
  "tanzania, united republic of": "Tanzania",
  "bolivia, plurinational state of": "Bolivia",
  "venezuela, bolivarian republic of": "Venezuela",
  "iran, islamic republic of": "Iran",
  "saint vincent and grenadines": "Saint Vincent and the Grenadines",
  "st. kitts and nevis": "Saint Kitts and Nevis",
  "st. lucia": "Saint Lucia",
  "st. vincent and the grenadines": "Saint Vincent and the Grenadines",
  "eswatini (swaziland)": "Eswatini",
  "republic of china": "Taiwan",
  "chinese taipei": "Taiwan",
}));

/**
 * Normalize a name for matching: lowercase, strip diacritics, drop
 * parentheticals and punctuation, collapse whitespace.
 */
function normalizeName(name) {
  if (!name) return "";
  return String(name)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z\s'-]/g, " ")
    .replace(/\b(the|republic of|kingdom of|state of)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolve an upstream name to an ISO2 code.
 * @param {string} upstreamName
 * @param {Map<string,string>} nameToIso  normalized canonical name -> iso2
 */
function resolveIso2(upstreamName, nameToIso) {
  if (!upstreamName) return null;

  const direct = nameToIso.get(normalizeName(upstreamName));
  if (direct) return direct;

  const aliased = ALIASES.get(String(upstreamName).trim().toLowerCase());
  if (aliased) {
    const hit = nameToIso.get(normalizeName(aliased));
    if (hit) return hit;
  }

  // Alias table keyed by normalized form too, for diacritic variants.
  for (const [alias, canonical] of ALIASES) {
    if (normalizeName(alias) === normalizeName(upstreamName)) {
      const hit = nameToIso.get(normalizeName(canonical));
      if (hit) return hit;
    }
  }
  return null;
}

module.exports = { ALIASES, normalizeName, resolveIso2 };
