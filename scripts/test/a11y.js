// Accessibility audit (axe-core, WCAG 2.2 AA plus best practice) over light, dark and phone,
// with the page, a selected destination, the search panel and the menu panel open,
// plus the Stay Calculator page with an overstay showing.
// Serve the site, then: node scripts/test/a11y.js   (TEST_URL overrides the address)
const { chromium, devices } = require('playwright');
const SITE = process.env.TEST_URL || 'http://localhost:8791/index.html';

const axeSrc = require('axe-core').source;
const runs = [
  ['desktop light', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
  ['desktop dark', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }],
  ['phone light', { ...devices['iPhone 14 Pro'], colorScheme: 'light' }],
  ['phone dark', { ...devices['Pixel 7'], colorScheme: 'dark' }],
];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  let total = 0;
  for (const [name, o] of runs) {
    for (const state of ['page', 'selected', 'full', 'search', 'menu', 'stay', 'stay us', 'stay menu']) {
      const q = state === 'selected' ? '?country=JP&visa=US' : '?visa=US';
      const p = await b.newPage(o);
      const stay = state.startsWith('stay');
      if (stay) await p.addInitScript(() => localStorage.setItem('ipi-stay', JSON.stringify({ trips: [{ in: '2027-01-01', out: '2027-02-28' }, { in: '2027-03-10', out: '2027-05-01' }], visa: { days: '80' } })));
      await p.goto(stay ? new URL('stay-calculator.html', SITE).href : SITE + q, { waitUntil: 'load' });
      await p.waitForTimeout(1200);
      if (state === 'full') { await p.click('#fullBtn'); await p.waitForTimeout(500); }
      if (state === 'search') { await p.click('#searchBtn'); await p.waitForTimeout(700); await p.fill('#q', 'ja'); await p.waitForTimeout(300); }
      if (state === 'stay us') { await p.click('[data-kind="us"]'); await p.fill('#in0', '2027-02-01'); await p.fill('#out0', '2027-07-15'); await p.waitForTimeout(700); }
      if (state.endsWith('menu')) { await p.click('#menuBtn'); await p.waitForTimeout(700); }
      await p.addScriptTag({ content: axeSrc });
      const res = await p.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
      for (const v of res.violations) {
        total++;
        console.log(`[${name} / ${state}] ${v.id} (${v.impact}) x${v.nodes.length}: ${v.help}`);
        v.nodes.slice(0, 3).forEach((n) => console.log('     ', n.target.join(' '), '|', (n.failureSummary || '').split('\n').slice(1, 3).join(' ').slice(0, 170)));
      }
      await p.close();
    }
  }
  console.log('total violations:', total);
  await b.close();
  process.exit(total === 0 ? 0 : 1);
})();
