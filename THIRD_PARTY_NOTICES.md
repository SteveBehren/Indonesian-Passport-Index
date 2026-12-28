# Third-party notices

This project loads the following open-source packages from jsDelivr at runtime (see the `<script>` tags in `index.html` and the topology fetch in `js/app.js`):

## D3 (`d3@7/dist/d3.min.js`)

Copyright 2010-2023 Mike Bostock. ISC-style license (permission to use, copy, modify, and/or distribute with the copyright notice retained). https://d3js.org/

## topojson-client (`topojson-client@3/dist/topojson-client.min.js`)

Copyright 2012-2019 Michael Bostock. Same ISC-style license. https://github.com/topojson/topojson-client

## world-atlas (`world-atlas@2/countries-50m.json`)

Copyright 2013-2019 Michael Bostock. Same ISC-style license. World topology derived from Natural Earth (public domain). https://github.com/topojson/world-atlas

`data/topo-index.json` in this repo is a small derived build artifact (an ISO 3166-1 alpha-2 → topojson numeric id lookup table), generated locally against the same `world-atlas` package via `scripts/build-topo-index.js`.

## Fonts (`fonts/`)

Both typefaces are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org), obtained through the Fontsource packages and served from this repository, never from a third-party host.

- **Inter** (variable, latin subset), `fonts/inter-latin-wght.woff2`. Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter). Used on devices that do not have SF Pro, so that the type matches Apple's.
- **Atkinson Hyperlegible** (400 and 700, latin subset), `fonts/atkinson-latin-400.woff2` and `fonts/atkinson-latin-700.woff2`. Copyright 2020 Braille Institute of America, Inc. (https://brailleinstitute.org/freefont). Loaded only when a visitor switches on dyslexia-friendly mode.

SF Pro is never bundled or hosted. Apple devices render it natively through the system font stack.

## Images (`img/`)

`passport-cover.webp` and `flag-id.png` were supplied by the site owner and resized for this site. The original source and licence of the passport cover drawing are not recorded here. Add them when known.
