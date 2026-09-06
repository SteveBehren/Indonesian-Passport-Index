# 🇮🇩 Indonesian Passport Index

Where an Indonesian passport can actually take you — a colour-coded world map of visa
requirements, allowed stay, and a direct link to the government authority that decides
each entry. Plus an **"I also hold a visa from…"** simulator showing how a US, UK,
Schengen, Irish, Australian, New Zealand, or Japanese visa unlocks further access.

The dataset **refreshes itself daily** from a citation-backed policy feed. No build step,
no framework, no backend — static HTML/CSS/JS deployed to GitHub Pages.

## Requirement tiers

| | Tier | Meaning |
|---|---|---|
| 🟢 | **Visa-Free** | No advance authorisation needed. |
| 🔵 | **VoA / eVisa** | Issued at the border, or online in minutes to a few days, on documents a tourist already carries. |
| 🟡 | **ETA Required** | A formal Electronic Travel Authorization scheme (ESTA / UK-ETA style). |
| 🔴 | **Visa Required** | A consular visa — including "eVisas" that are really an embassy visa in digital form (financial disclosure, sponsorship, biometrics, multi-week adjudication). |

That last distinction is the one travellers get caught by, so it is maintained
explicitly in [`scripts/raw/tier-overrides.psv`](scripts/raw/tier-overrides.psv), with a
written reason per country.

## How the data stays current

```
Wikipedia policy feed ──► fetch-upstream.js ──► data/upstream-snapshot.json
   (citation-backed,          (parser +                      │
    tracks government         sanity guards)                 ▼
    announcements)                              build-visa-data.js ──► data/visa-data.json
                                                        ▲                data/changelog.json
scripts/raw/*.psv ──────────────────────────────────────┘
  (curated tiers, notes, bonus-visa rules, official links)
```

A [scheduled workflow](.github/workflows/update-data.yml) runs this every day at 02:15 UTC:

1. **Unit-test the parser** (`scripts/test-parser.js`) — 48 assertions over a fixture. If
   upstream markup drifts, the run fails here rather than publishing bad data.
2. **Fetch** the upstream feed. Guards abort the run if the parse yields implausibly few
   rows or the response is truncated.
3. **Rebuild** `data/visa-data.json`, recording every requirement and allowed-stay change
   in `data/changelog.json` (surfaced as "Recent policy changes" in the UI).
4. **Validate** (`scripts/validate-data.js`) — schema, volume, distribution, map coverage,
   and a check that no hedging language reached the published product.
5. **Commit** only if something actually changed.

Precedence for a country's displayed tier is `tier override → upstream status → curated fallback`.

### Sources and their roles

- **Upstream policy feed** — Wikipedia's *Visa requirements for Indonesian citizens*. Chosen
  as the automated feed because it is citation-backed, tracks government announcements within
  days, and is machine-readable. It is the **change detector**, not the authority.
- **Official government links** — [`scripts/raw/official-links.psv`](scripts/raw/official-links.psv)
  maps 175 of 198 destinations to their immigration department, e-visa portal, or foreign
  ministry. This is the **authority**, and every country's detail panel links to it.
- **IATA Travel Centre** — the fallback for destinations without a verified government URL.
  A wrong "official" link is worse than an honest fallback, so countries are left out of the
  link table rather than guessed at.

## Not legal or immigration advice

This is a planning tool. Requirements depend on your purpose of travel, passport type, and
history, and can change without notice. Confirm with the destination's official government
website or your airline before you travel.

## Development

```bash
npm install
npm start            # serve on http://localhost:8765

npm test             # parser unit tests (offline, no network)
npm run fetch        # refresh data/upstream-snapshot.json from the live feed
npm run build        # rebuild data/visa-data.json + changelog
npm run validate     # assert the published dataset's invariants
npm run refresh      # test → fetch → build → validate, as CI runs it
```

`node scripts/fetch-upstream.js --fixture --dry-run` exercises the whole fetch/parse path
offline against `scripts/fixtures/sample-visa-table.wiki`.

`data/topo-index.json` (ISO 3166-1 alpha-2 → topojson numeric id, matched against Natural
Earth 1:50m via the `world-atlas` package) is a build artifact; regenerate with
`npm run build:topo-index` only if the upstream topology's ids change.

### Editing the curated layer

| File | Holds |
|---|---|
| `scripts/raw/baseline.psv` | Canonical country name per ISO2, display note, fallback tier |
| `scripts/raw/tier-overrides.psv` | Countries deliberately reclassified away from their upstream status, with reasons |
| `scripts/raw/bonus.psv` | Second-visa unlock rules and their conditions |
| `scripts/raw/official-links.psv` | Authoritative government URL per destination |

Run `npm run build && npm run validate` after editing any of them.
