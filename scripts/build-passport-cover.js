// Draws img/passport-cover.svg: an original illustration in the style of an Indonesian
// passport cover, not a copy of the official artwork. Run: node scripts/build-passport-cover.js
const fs = require("fs");
const path = require("path");

const n = (v) => +v.toFixed(1);
/** One feather: a pointed leaf of length l and width w, from (x, y) at angle a (0 = right, 90 = down). */
const feather = (x, y, a, l, w, cls) =>
  `<path class="${cls}" transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" d="M0 0C${n(l * 0.3)} ${n(-w)} ${n(l * 0.8)} ${n(-w * 0.8)} ${n(l)} 0C${n(l * 0.8)} ${n(w * 0.55)} ${n(l * 0.3)} ${n(w * 0.6)} 0 0Z"/>`;

// The emblem's feathers stand for 17 August 1945: 17 on each wing, 8 on the tail.
let wing = "";
for (let i = 0; i < 17; i++) {
  const t = i / 16;
  // Roots run along a raised arm; the feathers turn from up and out to straight down.
  const x = 12 + 34 * Math.sin((1 - t) * Math.PI * 0.5);
  const y = -26 - 34 * (1 - t) + 20 * t;
  wing += feather(x, y, -62 + 142 * t, 46 - 20 * t * t, 4.4, "f");
}
for (let i = 0; i < 9; i++) {
  const t = i / 8;
  wing += feather(8 + 30 * Math.sin((1 - t) * Math.PI * 0.5), -22 - 30 * (1 - t) + 14 * t, -50 + 125 * t, 21 - 5 * t, 3.4, "s");
}
let tail = "";
for (let i = 0; i < 8; i++) tail += feather((i - 3.5) * 2.4, 30, 90 - (i - 3.5) * 9, 36 - Math.abs(i - 3.5) * 1.6, 3.8, "f");

const star = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 1.7 : 4.2, a = (i * Math.PI) / 5 - Math.PI / 2;
  return `${n(r * Math.cos(a))} ${n(r * Math.sin(a))}`;
}).join("L");

const emblem = `
  <g transform="translate(150 196) scale(1.2)">
    ${tail}
    <g>${wing}</g><g transform="scale(-1 1)">${wing}</g>
    <path class="s" d="M-13 -22C-13 -36 -9 -44 -6 -52C-8 -62 -2 -70 6 -69C5 -66 6 -64 9 -62C8 -56 9 -48 12 -38C14 -32 14 -26 13 -22L10 30H-10Z"/>
    <path class="s" d="M-5.500 -61C-10 -62 -14 -60 -15 -55C-12 -57 -9 -56 -6 -55"/>
    <path class="l" d="M0 -69C2 -74 7 -76 11 -74M4 -69C7 -72 11 -72 13 -69M-7 -46C-3 -44 4 -44 9 -47M-9 -39C-4 -36 5 -36 11 -40M-11 -32C-5 -29 6 -29 12 -32"/>
    <circle class="g" cx="-3" cy="-61" r="1.300"/>
    <path class="p" d="M-16 -24H16V0C16 13 8 20 0 25C-8 20 -16 13 -16 0Z"/>
    <path class="l" d="M0 -24V25M-16 -1H16"/>
    <path class="p" d="M-7.500 -9H7.500V-1C7.500 5 4 8 0 10.500C-4 8 -7.500 5 -7.500 -1Z"/>
    <path class="g" transform="translate(0 -.5)" d="M${star}Z"/>
    <path class="l" d="M7 -18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M10 -15V-11M-13 -19Q-9 -12 -5 -19M-9 -16V-11M-12 6V13M-9 6V16M-14 8H-6M10 6C6 8 6 12 10 14C14 12 14 8 10 6"/>
    <path class="l" d="M-8 27L-13 40M8 27L13 40"/>
    <path class="p" d="M-52 34C-30 46 -14 47 0 47C14 47 30 46 52 34L55 44C32 57 14 58 0 58C-14 58 -32 57 -55 44Z"/>
    <path class="l" d="M-52 34L-60 30L-58 38L-63 42L-55 44M52 34L60 30L58 38L63 42L55 44"/>
    <path id="r" d="M-50 43C-30 54 -14 55 0 55C14 55 30 54 50 43" fill="none"/>
    <text class="t" font-size="6.200" font-weight="700"><textPath href="#r" startOffset="50%" text-anchor="middle" textLength="86">BHINNEKA TUNGGAL IKA</textPath></text>
  </g>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 426">
  <style>
    .f,.s,.p{fill:#0f6672;stroke:#e0c078;stroke-width:.9;stroke-linejoin:round}
    .s{stroke-width:.8}.p{stroke-width:1.300}
    .l{fill:none;stroke:#e0c078;stroke-width:1;stroke-linecap:round;stroke-linejoin:round}
    .g,.t{fill:#e0c078}
    .t{font-family:Georgia,"Times New Roman","Liberation Serif",serif;text-anchor:middle}
  </style>
  <path fill="#0f6672" d="M0 0H282a18 18 0 0 1 18 18V408a18 18 0 0 1 -18 18H0Z"/>
  <path fill="#000" opacity=".14" d="M0 0H9V426H0Z"/>
  <text class="t" x="150" y="62" font-size="21" font-weight="700" textLength="218">REPUBLIK INDONESIA</text>
  ${emblem}
  <text class="t" x="150" y="326" font-size="18" font-weight="700" textLength="72">PASPOR</text>
  <path class="l" d="M114 333H186"/>
  <text class="t" x="150" y="348" font-size="12" font-style="italic" textLength="62">PASSPORT</text>
  <g transform="translate(150 382)"><rect class="l" x="-16" y="-9" width="32" height="18" rx="1.500"/><circle class="l" r="4.500"/><path class="l" d="M-16 0H-4.500M4.500 0H16"/></g>
</svg>
`;
const out = path.join(__dirname, "..", "img", "passport-cover.svg");
fs.writeFileSync(out, svg.replace(/\n\s+/g, "\n"));
console.log(`Wrote ${path.relative(process.cwd(), out)}, ${svg.length} bytes`);
