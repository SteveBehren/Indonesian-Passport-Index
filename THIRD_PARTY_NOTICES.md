# Third-party notices

This project loads the following open-source packages from jsDelivr at runtime (see the `<script>` tags in `index.html` and the topology fetch in `js/app.js`):

## D3 (`d3@7/dist/d3.min.js`)

Copyright 2010-2023 Mike Bostock. ISC-style license (permission to use, copy, modify, and/or distribute with the copyright notice retained). https://d3js.org/

## topojson-client (`topojson-client@3/dist/topojson-client.min.js`)

Copyright 2012-2019 Michael Bostock. Same ISC-style license. https://github.com/topojson/topojson-client

## world-atlas (`world-atlas@2/countries-50m.json`)

Copyright 2013-2019 Michael Bostock. Same ISC-style license. World topology derived from Natural Earth (public domain). https://github.com/topojson/world-atlas

`data/topo-index.json` in this repo is a small derived build artifact (an ISO 3166-1 alpha-2 → topojson numeric id lookup table), generated locally against the same `world-atlas` package via `scripts/build-topo-index.js`.
