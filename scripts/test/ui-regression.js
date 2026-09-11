// UI regression suite.
//
// Each check corresponds to a bug that actually shipped, and each was
// confirmed to fail against the code before its fix. Timing-sensitive
// interactions are driven in-page rather than through Playwright's click
// helpers, whose actionability waits are slow enough to step over the very
// race windows being tested.
//
// Serve the site first, then: node scripts/test/ui-regression.js
// Override the URL with TEST_URL=... if you serve on another port.
const { chromium, devices } = require('playwright');
const URL = process.env.TEST_URL || 'http://localhost:8791/index.html';
let pass = 0, fail = 0;
const ok = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${extra}`); }
};

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

  /* ---- 1. sheet teardown race (mobile) ---- */
  console.log('\n[1] sheet close->reopen race');
  let page = await browser.newPage({ ...devices['iPhone 14 Pro'] });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(1300);

  await page.click('.cl-item');                 // open
  await page.waitForTimeout(500);
  ok('sheet open has as-sheet', await page.evaluate(() =>
    document.getElementById('countryDetail').classList.contains('as-sheet')));

  // Driven in-page: Playwright's actionability waits are slow enough to miss
  // the 420ms teardown window entirely, which is what we need to land inside.
  await page.evaluate(async () => {
    document.getElementById('detailClose').click();      // close
    await new Promise(r => setTimeout(r, 60));           // deep inside teardown
    document.querySelectorAll('.cl-item')[2].click();    // reopen
  });
  await page.waitForTimeout(800);                        // past the stale timer

  const sheet = await page.evaluate(() => {
    const el = document.getElementById('countryDetail');
    const bd = document.getElementById('sheetBackdrop');
    return {
      asSheet: el.classList.contains('as-sheet'),
      visible: el.classList.contains('sheet-visible'),
      backdropHidden: bd.hidden,
      bodyLocked: document.body.classList.contains('sheet-open'),
    };
  });
  ok('reopened sheet kept as-sheet', sheet.asSheet, JSON.stringify(sheet));
  ok('reopened sheet is visible', sheet.visible, JSON.stringify(sheet));
  ok('backdrop still shown', sheet.backdropHidden === false, JSON.stringify(sheet));
  ok('body scroll still locked', sheet.bodyLocked, JSON.stringify(sheet));
  await page.close();

  /* ---- 2. rapid visa toggling leaves correct counts ---- */
  console.log('\n[2] rapid visa toggle count accuracy');
  page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(1300);

  // Again in-page, so the toggles land well inside the 400ms count animation.
  await page.evaluate(async () => {
    for (const c of ['US', 'UK', 'SCHENGEN', 'AU', 'US', 'UK']) {
      document.querySelector(`.chip[data-visa="${c}"]`).click();
      await new Promise(r => setTimeout(r, 25));
    }
  });
  await page.waitForTimeout(1200);               // let everything settle

  const counts = await page.evaluate(() => ({
    shown: Array.from(document.querySelectorAll('.filter-count')).map((e) => parseInt(e.textContent, 10)),
  }));
  const sum = counts.shown.slice(1).reduce((a, b) => a + b, 0);
  ok('category counts sum to total', sum === counts.shown[0],
     `total=${counts.shown[0]} sum=${sum} shown=${JSON.stringify(counts.shown)}`);

  // and they must match the actual filtered list lengths
  const listLen = await page.evaluate(async () => {
    document.querySelector('.filter-btn.f-visa_free').click();
    await new Promise(r => setTimeout(r, 300));
    return document.querySelectorAll('.cl-item').length;
  });
  ok('visa-free count matches list length', listLen === counts.shown[1],
     `count=${counts.shown[1]} list=${listLen}`);
  await page.close();

  /* ---- 3. no tooltip on touch ---- */
  console.log('\n[3] tooltip suppressed on touch');
  page = await browser.newPage({ ...devices['iPhone 14 Pro'] });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(1300);
  await page.tap('#worldMap path[data-iso2="BR"]').catch(() => {});
  await page.waitForTimeout(400);
  const tipHidden = await page.evaluate(() => document.getElementById('mapTooltip').hidden);
  ok('map tooltip stays hidden after tap', tipHidden === true);
  await page.close();

  /* ---- 4. provenance wording makes no automation claim ---- */
  console.log('\n[4] no false freshness claims');
  page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(1300);
  const text = await page.evaluate(() => document.body.innerText.toLowerCase());
  ok('no "updated daily"', !text.includes('updated daily'));
  ok('no "every day"', !text.includes('every day'));
  ok('no "refreshed automatically"', !text.includes('refreshed automatically'));
  ok('states a review date', /reviewed \d{4}-\d{2}-\d{2}/.test(text), text.slice(0, 0));
  ok('keeps the not-legal-advice disclaimer', text.includes('not legal or immigration advice'));
  await page.close();

  console.log(`\nerrors: ${JSON.stringify(errs)}`);
  console.log(`${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail === 0 && errs.length === 0 ? 0 : 1);
})();
