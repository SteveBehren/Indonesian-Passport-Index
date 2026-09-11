# 🇮🇩 Indonesian Passport Index

Where an Indonesian passport can actually take you — a colour-coded world map of visa
requirements, allowed stay, and a direct link to the government authority that decides
each entry. Plus an **"I also hold a visa from…"** simulator showing how a US, UK,
Schengen, Irish, Australian, New Zealand, or Japanese visa unlocks further access.

Static HTML/CSS/JS deployed to GitHub Pages. No framework, no backend, no build step
for the site itself.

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

## How the data works

The dataset is **curated and reviewed by hand, not fetched live.** An earlier version of
this project tried to refresh itself daily from an upstream policy feed; that parser did
not survive contact with the real source markup, so the automation was removed rather
than left failing. The site states its review date plainly and does not claim to be live.

```
scripts/raw/*.psv ──► build-visa-data.js ──► data/visa-data.json
  baseline                                   data/changelog.json
  tier-overrides                                    ▲
  bonus                                             │
  official-links                     validate-data.js gates the result
```

Editing a source file and rebuilding diffs the result against the previous build, so any
tier or allowed-stay change is written to `data/changelog.json` with today's date and
appears in the site's **Recent policy changes** section automatically.

### Sources

- **Official government links** — [`scripts/raw/official-links.psv`](scripts/raw/official-links.psv)
  maps 175 of 198 destinations to their immigration department, e-visa portal, or foreign
  ministry. This is the authority, and every country's detail panel links to it.
- **IATA Travel Centre** — the fallback for the remaining destinations. A wrong "official"
  link is worse than an honest fallback, so countries are left out of the link table
  rather than guessed at.

## Not legal or immigration advice

This is a planning tool. Requirements depend on your purpose of travel, passport type, and
history, and can change without notice. Confirm with the destination's official government
website or your airline before you travel.

## Development

```bash
npm install
npm start          # serve on http://localhost:8765

npm run rebuild    # rebuild data/visa-data.json, then validate it
npm run test:ui    # Playwright UI regression suite (needs the site served)
```

`npm run test:ui` expects the site on `http://localhost:8791`; override with
`TEST_URL=...`. Every check in it corresponds to a bug that actually shipped and was
confirmed to fail against the code before its fix.

`data/topo-index.json` (ISO 3166-1 alpha-2 → topojson numeric id, matched against Natural
Earth 1:50m via the `world-atlas` package) is a build artifact; regenerate with
`npm run build:topo-index` only if the upstream topology's ids change.

### Editing the data

| File | Holds |
|---|---|
| `scripts/raw/baseline.psv` | Canonical country name per ISO2, tier, allowed stay, display note |
| `scripts/raw/tier-overrides.psv` | Countries deliberately reclassified, with reasons |
| `scripts/raw/bonus.psv` | Second-visa unlock rules and their conditions |
| `scripts/raw/official-links.psv` | Authoritative government URL per destination |

Run `npm run rebuild` after editing any of them. The validator enforces schema, volume,
category distribution, map coverage, well-formed source URLs, and the absence of hedging
language in published prose.

## Deployment

`.github/workflows/deploy.yml` publishes the repository's **default branch** to GitHub
Pages on every push, after the dataset validates. It resolves the default branch at run
time rather than naming one — pointing it at a hardcoded `main` that did not exist is why
the site previously never deployed.
