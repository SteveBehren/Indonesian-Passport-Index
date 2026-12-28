# 🇮🇩 Indonesian Passport Index

Where an Indonesian passport can actually take you, a colour-coded world map of visa
requirements, allowed stay, and a direct link to the government authority that decides
each entry. Plus an **"I also hold a visa from…"** simulator showing how a US, UK,
Schengen, Irish, Australian, New Zealand, or Japanese visa unlocks further access.

Static HTML/CSS/JS deployed to GitHub Pages. No framework, no backend, no build step
for the site itself.

## Requirement tiers

| | Tier | Meaning |
|---|---|---|
| 🟢 | **Visa-free** | No advance authorisation needed. |
| 🔵 | **VoA / eVisa** | Issued at the border, or online in minutes to a few days, on documents a tourist already carries. |
| 🟡 | **ETA required** | A formal Electronic Travel Authorization scheme (ESTA / UK-ETA style). |
| 🔴 | **Visa required** | A consular visa, including "eVisas" that are really an embassy visa in digital form (financial disclosure, sponsorship, biometrics, multi-week adjudication). |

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

**A rule with an end date:** put the last valid day (YYYY-MM-DD) in the `Until` column of `bonus.psv`. The site stops applying it the day after. North Macedonia's US and UK rows end on 31 December 2026, so remove them or extend the date once the ministry announces its decision.

### December 2026 review

All 198 destinations were checked on 27 and 28 December 2026, against official pages wherever one could be read. For the ones below, no current official page stating the rule for Indonesians could be read, so the entry rests on secondary sources or on the previous data. Check these first next time:

- Shown as visa-free: Brunei, Chile, Haiti, Iran, Laos, Morocco, Tunisia, Venezuela.
- Shown as VoA / eVisa: Bahrain, Benin, Burundi, Jordan, Kyrgyzstan, Malawi, Marshall Islands, Palau, Zambia.
- Shown as ETA: Saint Kitts and Nevis (the eTA is official, the 30-day stay is not).
- Shown as visa required: Afghanistan, Central African Republic, El Salvador, Eritrea, Honduras, Nauru, Nicaragua, Niger, North Korea, Republic of the Congo, Sudan, Syria, Turkmenistan, Yemen.

An online visa counts as blue only when a tourist can get it in a few days with ordinary travel documents. Online visas that need an invitation, a sponsor, certified papers or bank statements stay red.

### Sources

- **Official government links**, [`scripts/raw/official-links.psv`](scripts/raw/official-links.psv)
  maps 181 of 198 destinations to their immigration department, e-visa portal, or foreign
  ministry. This is the authority, and every country's detail panel links to it.
- **IATA Travel Centre**, the fallback for the remaining destinations. A wrong "official"
  link is worse than an honest fallback, so countries are left out of the link table
  rather than guessed at.

## Explore

One screen holds the passport, the map and the country list. Details take the place of the list on large screens and open as a sheet below 1000px. Both pages share a 1480px column, so their edges line up.

- **Upgraded:** when a visitor picks a visa they hold, every destination it improves gets its new colour on the map and a written label in the list. The Upgraded button filters both.
- **Full screen:** the map fills the window through CSS and also asks the browser for full screen where that exists. iPhone browsers do not offer it for page elements.
- **Images:** `img/passport-cover.webp` and `img/flag-id.png` were supplied by the site owner. See `THIRD_PARTY_NOTICES.md`.

## Stay Calculator

`stay-calculator.html` has a visa selector. Each visa keeps its own trips, saved on the visitor's device.

**United States, B1/B2.** Each visit stands alone. The border officer's date (stamp or I-94) is the last day, and one day past it voids the visa. Until that date is known the page plans on 180 days. It warns from 91 days and more strongly from 150. US law sets no such number, so both lines are this site's own.

**Schengen, type C** counts days for a multiple-entry visa. Visitors add past and planned trips in one list and see any overstay, the last allowed exit date, and after each trip the next allowed entry, how long that stay can be, and when the full 90 days are available again. Visa dates and a sticker with fewer than 90 days are optional.

The arithmetic is in `js/stay-math.js`, separate from the page (`js/stay.js`), and follows these rules:

- At most 90 days in the 180 days ending on each day of stay, with the entry and exit days both counted (Regulation (EU) 2016/399, Article 6).
- It follows that 90 days outside always restores the full 90. Fewer days outside can be enough when older trips drop out of the 180 days.
- A duration of stay below 90 is a total for the whole visa and does not renew (Regulation (EC) 810/2009, Annex VII).
- The holder leaves by the last valid date.

**When Schengen membership changes, update the country list, the "29 countries" heading and the checked date in `stay-calculator.html`.** On 1 December 2026 the European Commission concluded that Cyprus is ready to join. The Council has not decided yet.

## Not legal or immigration advice

This is a planning tool. Requirements depend on your purpose of travel, passport type, and
history, and can change without notice. Confirm with the destination's official government
website or your airline before you travel.

## Design

The interface follows the Stephen Behren brand and web style guide (v1.0): the Appendix A tokens, the Appendix B component snippets, the motion spec, and the voice rules. In short: solid tiles, one blue accent, SF Pro (Inter elsewhere), squircle corners, capsule buttons, one segmented-control design, frosted bar and flyouts only where a layer floats above content, and no glow, gradient controls or toasts.

**The theme follows the system setting, and there is no toggle.** Light and dark are two token sets switched by `prefers-color-scheme`, and the map recolours through the same CSS variables. The only things stored, always in the visitor's own browser, are the second visas they select, the dyslexia-friendly font, and the trips and visa details they enter in the Stay Calculator.

Where the build departs from the guide, and why (the guide asks for departures to be logged):

| Departure | Reason |
|---|---|
| The map page uses anchored sections, not one page per menu item. The Stay Calculator is its own page | The map, filter and visa selection must keep their state while a visitor moves between sections |
| Inline text links are underlined | WCAG 1.4.1: colour alone cannot mark a link. The guide targets AA |
| Inactive segment text is `#636366`, not `#767680` | `#767680` fails AA on the segment track (3.9 to 1) |
| Tertiary text is `#6e6e73` | The guide's own proposed fix for its known contrast gap |
| Reset pill is 12px, not 9.5px | The guide's minimum for words is 11px |
| Large map fills use the guide's data colours; status text uses its solid result boxes | Category colours cannot be text, so the tier is always written out as well |
| English only | The guide asks for eight languages. This is an open item, not a decision |

Fonts are served from `fonts/`, never from a third party: Inter (variable, only fetched on devices without SF Pro) and Atkinson Hyperlegible (only fetched when dyslexia-friendly mode is on). See `THIRD_PARTY_NOTICES.md`.

Shareable links: `?country=JP&visa=US,SCHENGEN` opens a destination with the second visas applied. The Copy summary button includes this link.

## Development

```bash
npm install
npm start               # serve on http://localhost:8765

npm run rebuild         # rebuild data/visa-data.json, then validate it
npm run test:ui         # Playwright regression suite (needs the site served)
npm run test:stay       # Stay Calculator: day arithmetic, then the page (needs the site served)
npm run test:a11y       # axe-core audit: WCAG 2.2 AA, light, dark and phone
```

The browser tests read `TEST_URL` (default `http://localhost:8791/index.html`), for example `TEST_URL=http://localhost:8765/index.html npm run test:ui`. The site loads D3 and the world topology from jsDelivr, so the machine running them needs internet access. Every race-condition check in the suite corresponds to a bug that actually shipped and was confirmed to fail before its fix.

`data/topo-index.json` (ISO 3166-1 alpha-2 to topojson numeric id, matched against Natural Earth 1:50m via the `world-atlas` package) is a build artifact; regenerate with `npm run build:topo-index` only if the upstream topology's ids change.

### Editing the data

| File | Holds |
|---|---|
| `scripts/raw/baseline.psv` | Canonical country name per ISO2, tier, allowed stay, display note |
| `scripts/raw/tier-overrides.psv` | Countries deliberately reclassified, with reasons |
| `scripts/raw/notices.psv` | Own label and notice for a country, such as Japan's e-passport waiver |
| `scripts/raw/bonus.psv` | Second-visa unlock rules and their conditions |
| `scripts/raw/official-links.psv` | Authoritative government URL per destination |

Run `npm run rebuild` after editing any of them. The validator enforces schema, volume,
category distribution, map coverage, well-formed source URLs, and the style guide's copy rules in every displayed sentence: no em or en dashes, no hedging language.

## Deployment

The site is static: Vercel serves the repository root as it is. **Do not add an npm script named `build`.** Vercel runs it automatically and then fails looking for a `public/` folder, which is what stopped every deploy after the redesign. The data build is `npm run build:data` for that reason.


`.github/workflows/deploy.yml` publishes the repository's **default branch** to GitHub
Pages on every push, after the dataset validates. It resolves the default branch at run
time rather than naming one, pointing it at a hardcoded `main` that did not exist is why
the site previously never deployed.
