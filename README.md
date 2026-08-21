# 🇮🇩 Indonesian Passport Index

An interactive, Henley/Arton-style dashboard built specifically for the **Indonesian passport** — a color-coded world map of visa requirements, plus a unique **"I also hold a visa from…"** simulator that shows how holding a valid US, UK, Schengen, Irish, Australian, New Zealand, or Japanese visa unlocks additional visa-free / visa-on-arrival access for Indonesian travelers.

No build step, no framework, no backend — pure static HTML/CSS/JS. Open `index.html` or deploy to any static host (GitHub Pages workflow included).

## Features

- **Interactive choropleth world map** (D3 + TopoJSON) color-coded by access level:
  - 🟢 **Visa-Free** — no visa needed
  - 🔵 **Visa on Arrival / Easy e-Visa** — obtainable on arrival or online, approved instantly to within ~3 days
  - 🟡 **ETA Required** — a formal Electronic Travel Authorization scheme (ESTA/UK-ETA style)
  - 🔴 **Visa Required** — full embassy/consulate visa, or a complex e-visa requiring extensive documentation
- **"I also hold a visa from…" simulator** — pick a reference visa (🇺🇸 US, 🇬🇧 UK, 🇪🇺 Schengen, 🇮🇪 Ireland, 🇦🇺 Australia, 🇳🇿 New Zealand, 🇯🇵 Japan) and the map + stats + country list instantly recompute which destinations upgrade (e.g. Mexico, Panama, Georgia, the Balkans and others waive their normal visa requirement for travelers already holding one of these "reference" visas).
- Country search, clickable country detail panel, category filter tabs, live summary stats, light/dark theme, pan & zoom.
- D3, topojson-client, and the world map topology (`world-atlas`) load from jsDelivr at runtime. `data/topo-index.json` (ISO 3166-1 alpha-2 → topojson numeric id) is generated locally and committed, since it only needs regenerating if the upstream topology's ids ever change.

## Data

`data/visa-data.json` holds the dataset: baseline status per destination for a plain Indonesian passport, plus a `bonus` map per destination for each reference visa where holding it changes the outcome.

Compiled from public sources — Wikipedia's "Visa requirements for Indonesian citizens" and "Visa policy of [country]" pages, Henley Passport Index, official immigration/foreign-ministry pages, and immigration-law summaries. **Visa policy changes frequently and reference-visa waiver rules often carry conditions (multiple-entry only, must be previously used, minimum remaining validity, residence permit vs. visa, etc.) that are summarized but not exhaustive.** This dashboard is for travel-planning research only — always confirm with the destination's embassy, consulate, or a IATA Travel Centre / Timatic lookup before booking travel.

### Regenerating the map topology index

`data/topo-index.json` (ISO 3166-1 alpha-2 → topojson numeric id mapping, matched against Natural Earth 1:50m via the `world-atlas` npm package) is a build artifact. To regenerate:

```bash
npm install
npm run build:topo-index
```

## Running locally

```bash
npm run start   # serves the static site on http://localhost:8765
```

Or just open `index.html` directly in a browser (all data is fetched via relative paths, so a local static server is recommended over `file://` to avoid CORS restrictions on `fetch`).

## Disclaimer

Not legal or immigration advice. All data is provided for general research and trip-planning purposes; verify current requirements directly with official government sources before travel.
