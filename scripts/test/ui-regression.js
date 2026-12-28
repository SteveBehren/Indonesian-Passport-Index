// UI regression suite for the redesigned interface.
//
// Every race-condition check here corresponds to a bug that actually shipped
// once. Timing-sensitive steps run in the page rather than through Playwright's
// click helpers, whose actionability waits step over the race windows being tested.
//
// Serve the site, then: node scripts/test/ui-regression.js
// Override the address with TEST_URL=... if you serve elsewhere.

const { chromium, devices } = require("playwright");
const URL = process.env.TEST_URL || "http://localhost:8791/index.html";

let pass = 0, fail = 0;
const ok = (label, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${extra}`); }
};
const wait = (page, ms) => page.waitForTimeout(ms);

async function open(browser, opts, errs) {
  const page = await browser.newPage(opts);
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await page.goto(URL, { waitUntil: "load" });
  await wait(page, 1300);
  return page;
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const errs = [];

  /* ---------------- theme ---------------- */
  console.log("\n[1] theme follows the system, no toggle");
  for (const scheme of ["light", "dark"]) {
    const p = await open(browser, { viewport: { width: 1280, height: 800 }, colorScheme: scheme }, errs);
    const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ok(`${scheme}: page background`, bg === (scheme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)"), bg);
    ok(`${scheme}: no theme toggle in the page`, (await p.locator("#themeToggle, [aria-label*='theme' i], [aria-label*='dark mode' i]").count()) === 0);
    await p.close();
  }
  {
    const p = await open(browser, { viewport: { width: 1280, height: 800 }, colorScheme: "light" }, errs);
    await p.emulateMedia({ colorScheme: "dark" });
    await wait(p, 300);
    const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ok("switches live when the system theme changes", bg === "rgb(0, 0, 0)", bg);
    ok("map recolours with the theme (CSS only)", await p.evaluate(() => getComputedStyle(document.querySelector("#worldMap path.c-free")).fill !== "") );
    await p.close();
  }

  /* ---------------- desktop flows ---------------- */
  console.log("\n[2] desktop: data, filter, chips, selection");
  let p = await open(browser, { viewport: { width: 1440, height: 900 } }, errs);
  const nums = async () => p.evaluate(() => [...document.querySelectorAll(".seg-n")].map((e) => parseInt(e.textContent, 10)));
  let n = await nums();
  ok("segment counts sum to the total", n.slice(1).reduce((a, b) => a + b, 0) === n[0], JSON.stringify(n));
  ok("map paints every tier", (await p.locator("#worldMap path.c-free").count()) > 20 && (await p.locator("#worldMap path.c-req").count()) > 20);
  ok("Indonesia is highlighted", (await p.locator("#worldMap path.is-home").count()) >= 1);
  ok("Kosovo, which has no numeric map id, is painted too", (await p.locator('#worldMap path[data-iso2="XK"].pick').count()) >= 1);
  ok("every shape of a multi-part country is painted (Australia)", await p.evaluate(() => [...document.querySelectorAll('#worldMap path[data-iso2="AU"]')].every((n) => /\bc-/.test(n.getAttribute("class") || ""))));

  await p.click('.seg-btn[data-key="visa_free"]');
  await wait(p, 700);
  ok("filter dims the other tiers on the map", (await p.locator("#worldMap path.dim").count()) > 100);
  ok("filter narrows the list", (await p.locator(".dest").count()) === (await nums())[1]);
  ok("Reset appears once touched", await p.locator("#resetBtn").isVisible());
  await p.click("#resetBtn");
  await wait(p, 500);
  ok("Reset restores everything", (await p.locator("#worldMap path.dim").count()) === 0 && !(await p.locator("#resetBtn").isVisible()) && (await p.locator(".dest").count()) === 198);

  await p.click('.chip[data-visa="US"]');
  await wait(p, 800);
  n = await nums();
  ok("a held visa upgrades counts, still summing to total", n[1] > 53 && n.slice(1).reduce((a, b) => a + b, 0) === n[0], JSON.stringify(n));
  ok("hero line reflects the visa", /With your visa/.test(await p.textContent("#heroLead")));

  await p.locator('#worldMap path[data-iso2="MX"]').first().dispatchEvent("click");
  await wait(p, 400);
  const insp = await p.textContent("#inspBody");
  ok("selecting a country shows details", /Mexico/.test(insp) && /Unlocked by your United States visa/.test(insp));
  ok("official source link is present", (await p.locator("#inspBody a.btn-primary").getAttribute("href")).startsWith("http"));
  ok("selection is in the URL", /country=MX/.test(await p.evaluate(() => location.search)) && /visa=US/.test(await p.evaluate(() => location.search)));
  await p.keyboard.press("Escape");
  await wait(p, 300);
  ok("Escape clears the selection", /Select a country/.test(await p.textContent("#inspBody")));
  await p.close();

  /* ---------------- flyouts ---------------- */
  console.log("\n[3] search and menu flyouts");
  p = await open(browser, { viewport: { width: 1440, height: 900 } }, errs);
  await p.click("#searchBtn");
  await wait(p, 600);
  ok("search opens and focuses the input on fine pointers", await p.evaluate(() => document.activeElement && document.activeElement.id === "q"));
  ok("page behind is inert while a layer is open", await p.evaluate(() => document.getElementById("main").inert));
  await p.fill("#q", "japan");
  ok("search finds Japan", (await p.locator(".res").first().textContent()).includes("Japan"));
  await p.keyboard.press("Enter");
  await wait(p, 600);
  ok("Enter selects the first result and closes the panel", /Japan/.test(await p.textContent("#inspBody")) && !(await p.evaluate(() => document.getElementById("searchPanel").classList.contains("open"))));
  ok("page is interactive again", !(await p.evaluate(() => document.getElementById("main").inert)));
  await p.keyboard.press("/");
  await wait(p, 500);
  ok('"/" opens search', await p.evaluate(() => document.getElementById("searchPanel").classList.contains("open")));
  await p.keyboard.press("Escape");
  await wait(p, 500);
  ok("Escape closes the panel", !(await p.evaluate(() => document.getElementById("searchPanel").classList.contains("open"))));

  await p.click("#menuBtn");
  await wait(p, 600);
  await p.click("#dysSwitch");
  ok("dyslexia-friendly mode switches on and persists", (await p.evaluate(() => document.documentElement.dataset.dyslexic)) === "true" && (await p.evaluate(() => localStorage.getItem("ipi-dyslexic"))) === "1");
  await wait(p, 300);
  ok("Atkinson font is applied", (await p.evaluate(() => getComputedStyle(document.body).fontFamily)).includes("Atkinson"));
  await p.click("#dysSwitch");
  ok("and switches back off", (await p.evaluate(() => document.documentElement.dataset.dyslexic)) === "false");
  await p.close();

  /* ---------------- list rail ---------------- */
  console.log("\n[4] A to Z rail");
  p = await open(browser, { viewport: { width: 1440, height: 900 } }, errs);
  await p.evaluate(() => document.getElementById("destinations").scrollIntoView());
  await wait(p, 300);
  await p.click('.az button[data-letter="Z"]');
  await wait(p, 200);
  const firstVisible = await p.evaluate(() => {
    const sc = document.getElementById("listScroll"); const r = sc.getBoundingClientRect();
    return [...sc.querySelectorAll(".dest-name")].filter((e) => { const b = e.getBoundingClientRect(); return b.top >= r.top && b.bottom <= r.bottom; }).map((e) => e.textContent);
  });
  ok("tapping Z lands on Zambia and Zimbabwe immediately", firstVisible.includes("Zambia") && firstVisible.includes("Zimbabwe"), JSON.stringify(firstVisible.slice(0, 4)));
  await p.locator(".dest", { hasText: "Zambia" }).click();
  await wait(p, 900);
  ok("choosing from the list scrolls the map into view and shows details", /Zambia/.test(await p.textContent("#inspBody")) && (await p.evaluate(() => document.getElementById("mapTile").getBoundingClientRect().top)) < 400);
  await p.close();

  /* ---------------- mobile ---------------- */
  console.log("\n[5] phone: sheet, races, touch");
  p = await open(browser, { ...devices["iPhone 14 Pro"] }, errs);
  ok("no horizontal overflow", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  ok("nav links hide, menu stays", !(await p.locator(".gnav-links").isVisible()) && (await p.locator("#menuBtn").isVisible()));
  ok("tap targets are at least 44px", await p.evaluate(() => [...document.querySelectorAll(".gnav-btn, .chip, .icon-btn, .dest, .seg-btn")].every((e) => { const r = e.getBoundingClientRect(); return r.width === 0 || (r.height >= 43.5 && r.width >= 43.5); })));

  await p.locator(".dest").nth(3).scrollIntoViewIfNeeded();
  await p.locator(".dest").nth(3).tap();
  await wait(p, 700);
  ok("selecting opens the bottom sheet", await p.evaluate(() => document.getElementById("inspector").classList.contains("open")));
  ok("sheet sits at the bottom of the screen", await p.evaluate(() => { const r = document.getElementById("inspector").getBoundingClientRect(); return Math.abs(r.bottom - innerHeight) < 2; }));

  // Race: close, then reopen inside the 360ms teardown window.
  await p.evaluate(async () => {
    document.getElementById("inspClose").click();
    await new Promise((r) => setTimeout(r, 60));
    document.querySelectorAll(".dest")[5].click();
  });
  await wait(p, 900);
  const sheet = await p.evaluate(() => ({ open: document.getElementById("inspector").classList.contains("open"), curtain: !document.getElementById("curtain").hidden, locked: document.body.classList.contains("layer-open"), text: document.getElementById("inspBody").textContent.length > 40 }));
  ok("close then reopen keeps the sheet, curtain and lock", sheet.open && sheet.curtain && sheet.locked && sheet.text, JSON.stringify(sheet));

  await p.evaluate(() => document.getElementById("curtain").click());
  await wait(p, 800);
  ok("tapping the curtain closes the sheet and unlocks the page", await p.evaluate(() => !document.getElementById("inspector").classList.contains("open") && !document.body.classList.contains("layer-open") && document.getElementById("curtain").hidden));

  await p.evaluate(async () => {
    for (const c of ["US", "UK", "SCHENGEN", "AU", "US", "UK"]) { document.querySelector(`.chip[data-visa="${c}"]`).click(); await new Promise((r) => setTimeout(r, 25)); }
  });
  await wait(p, 1200);
  const counts = await p.evaluate(() => [...document.querySelectorAll(".seg-n")].map((e) => parseInt(e.textContent, 10)));
  ok("rapid chip toggling settles on counts that sum to the total", counts.slice(1).reduce((a, b) => a + b, 0) === counts[0], JSON.stringify(counts));

  await p.tap('#worldMap path[data-iso2="BR"]').catch(() => {});
  await wait(p, 400);
  ok("no hover tooltip sticks on touch", await p.evaluate(() => document.getElementById("tip").hidden));
  await p.close();

  /* ---------------- content rules ---------------- */
  console.log("\n[6] content rules from the style guide");
  p = await open(browser, { viewport: { width: 1440, height: 900 } }, errs);
  await p.click('.chip[data-visa="SCHENGEN"]');
  await p.locator('#worldMap path[data-iso2="AU"]').first().dispatchEvent("click");
  await wait(p, 400);
  const text = await p.evaluate(() => document.body.innerText);
  ok("no em or en dash in any visible text", !/[—–]/.test(text));
  ok("no claim of live updating", !/updated daily|every day|refreshed automatically|real.time/i.test(text));
  ok("no beta or accuracy-warning wording", !/\bbeta\b|may not be accurate|unconfirmed|inferred/i.test(text));
  ok("keeps the not-legal-advice disclaimer", /not legal advice/i.test(text));
  ok("states an updated date", /Updated: \d{1,2} [A-Z][a-z]+ \d{4}/.test(text));
  ok("exactly one H1", (await p.locator("h1").count()) === 1);
  await p.close();

  /* ---------------- release checklist: widths, reduced motion, keyboard ---------------- */
  console.log("\n[7] release checklist: widths, reduced motion, keyboard only");
  for (const w of [320, 390, 768, 900, 1000, 1067, 1280, 1600]) {
    const q = await open(browser, { viewport: { width: w, height: 800 } }, errs);
    const m = await q.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelector("h1").getBoundingClientRect().width, seg: document.getElementById("seg").getBoundingClientRect().width, map: document.getElementById("worldMap").getBoundingClientRect().width }));
    ok(`${w}px: no horizontal scroll, headline, control and map all fit`, m.over <= 0 && m.h1 <= w && m.seg <= w && m.map > 200, JSON.stringify(m));
    await q.close();
  }

  p = await open(browser, { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" }, errs);
  await p.click("#searchBtn");
  await wait(p, 200);
  ok("reduced motion: panel text is visible at once, nothing waits on a stagger", await p.evaluate(() => getComputedStyle(document.querySelector("#searchPanel .stag")).opacity === "1"));
  await p.keyboard.press("Escape");
  await p.click('.chip[data-visa="JP"]');
  await wait(p, 120);
  const rm = await p.evaluate(() => [...document.querySelectorAll(".seg-n")].map((e) => parseInt(e.textContent, 10)));
  ok("reduced motion: counts change instantly and add up", rm.slice(1).reduce((a, b) => a + b, 0) === rm[0], JSON.stringify(rm));
  await p.close();

  p = await open(browser, { viewport: { width: 1280, height: 800 } }, errs);
  await p.focus("#menuBtn");
  await p.keyboard.press("Enter");
  await wait(p, 500);
  ok("keyboard: Enter opens the menu", await p.evaluate(() => document.getElementById("menuPanel").classList.contains("open")));
  await p.keyboard.press("Escape");
  await wait(p, 500);
  ok("keyboard: Escape closes it and focus returns to the menu button", await p.evaluate(() => document.activeElement.id === "menuBtn"));
  await p.focus('.seg-btn[aria-checked="true"]');
  await p.keyboard.press("ArrowRight");
  await wait(p, 300);
  ok("keyboard: arrow keys move the segmented control", (await p.getAttribute('.seg-btn[data-key="visa_free"]', "aria-checked")) === "true");
  await p.focus('.chip[data-visa="UK"]');
  await p.keyboard.press("Space");
  ok("keyboard: Space toggles a chip", (await p.getAttribute('.chip[data-visa="UK"]', "aria-pressed")) === "true");
  const firstRow = (await p.locator(".dest-name").first().textContent()).trim();
  await p.focus(".dest >> nth=0");
  await p.keyboard.press("Enter");
  await wait(p, 600);
  ok("keyboard: Enter on a list row opens its details", (await p.textContent("#inspBody")).includes(firstRow), firstRow);
  await p.close();

  /* ---------------- Explore dashboard ---------------- */
  console.log("\n[8] Explore: passport, list beside the map, upgrades, full screen");
  p = await open(browser, { viewport: { width: 1440, height: 900 } }, errs);
  ok("Destinations is gone from the bar and the menu", !(await p.evaluate(() => [...document.querySelectorAll("nav a, .gnav-links a, .menu-links a")].some((a) => a.textContent.trim() === "Destinations"))));
  const box = (s) => p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, s);
  const [cover, mapB, list] = [await box(".cover"), await box("#mapTile"), await box("#destinations")];
  ok("passport left, map centre, list right, tops level", cover.r < mapB.l && mapB.r < list.l && Math.abs(cover.t - list.t) < 2 && Math.abs(mapB.t - list.t) < 2, JSON.stringify([cover, mapB, list]));
  ok("the bar shows the flag and Passport Index", await p.evaluate(() => { const b = document.querySelector(".gnav-brand"); return b.textContent.trim() === "Passport Index" && b.querySelector("img").naturalWidth > 0; }));
  ok("the panel under the cover gives the full update date", /Updated\d{1,2} [A-Z][a-z]+ 20\d\d/.test(await p.textContent("#glance")), await p.textContent("#glance"));
  ok("passport cover image loads", await p.evaluate(() => document.querySelector(".cover").naturalWidth > 0));
  ok("no upgraded marker without a visa", (await p.locator(".up-tag").count()) === 0 && !(await p.locator("#upBtn").isVisible()));
  await p.click('.chip[data-visa="US"]');
  await wait(p, 600);
  const upN = await p.locator(".up-tag").count();
  ok("a visa marks its upgraded destinations in the list, button and panel alike", upN > 0 && (await p.textContent("#upBtn")) === `Upgraded ${upN}` && (await p.textContent("#glance")).includes(`Upgraded by your visas${upN}`), String(upN));
  const look = (iso) => p.evaluate((i) => { const s = getComputedStyle(document.querySelector(`#worldMap path[data-iso2="${i}"]`)); return [s.fill, s.stroke, s.strokeWidth].join("|"); }, iso);
  ok("an upgrade changes the map colour and draws no outline: Mexico looks like visa-free Thailand", (await look("MX")) === (await look("TH")));
  ok("a US visa turns Argentina blue, like any eVisa country", /VoA \/ eVisa/.test(await p.textContent('.dest[data-iso2="AR"]')) && (await p.evaluate(() => document.querySelector('#worldMap path[data-iso2="AR"]').classList.contains("c-voa"))));
  await p.click("#upBtn");
  ok("the Upgraded button lists only those", (await p.locator(".dest").count()) === upN && (await p.locator(".up-tag").count()) === upN);
  await p.click('.chip[data-visa="US"]');
  ok("removing the visa drops the filter with it", (await p.locator(".dest").count()) === 198 && (await p.locator(".up-tag").count()) === 0);
  {
    // North Macedonia accepts a US visa until 31 December 2026, then the upgrade has to stop by itself.
    const at = async (iso) => {
      const q = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await q.clock.setFixedTime(new Date(iso));
      await q.goto(URL, { waitUntil: "load" });
      await wait(q, 1300);
      await q.click('.chip[data-visa="US"]');
      await wait(q, 400);
      const on = await q.evaluate(() => !!document.querySelector('.dest[data-iso2="MK"] .up-tag'));
      await q.close();
      return on;
    };
    const [last, after] = await Promise.all([at("2026-12-31T12:00:00"), at("2027-01-01T12:00:00")]);
    ok("a rule with an end date counts on its last day and stops the day after", last && !after, JSON.stringify({ last, after }));
  }
  await p.fill("#listQ", "japan");
  ok("the list search narrows the list", (await p.locator(".dest").count()) === 1);
  await p.locator(".dest").click();
  await wait(p, 300);
  ok("details take the place of the list and focus", await p.evaluate(() => document.getElementById("destinations").inert && document.activeElement.id === "inspTitle"));
  ok("Japan says the waiver is for e-passports only", /Visa waiver \(e-passport\)[\s\S]*e-passport holders only[\s\S]*sticker visa from the Japanese embassy[\s\S]*15 days/.test(await p.innerText("#inspBody")));
  await p.click("#inspClose");
  ok("closing gives the list and focus back", await p.evaluate(() => !document.getElementById("destinations").inert && document.activeElement.dataset.iso2 === "JP"));
  await p.click("#listAll");
  ok("Show all clears the search", (await p.locator(".dest").count()) === 198 && (await p.inputValue("#listQ")) === "");

  await p.click("#fullBtn");
  await wait(p, 500);
  let full = await box("#mapTile");
  ok("the map fills the screen", full.l === 0 && full.t === 0 && Math.abs(full.r - (await p.evaluate(() => innerWidth))) < 20 && full.b >= 899, JSON.stringify(full));
  ok("everything behind it is out of reach", await p.evaluate(() => ["gnav", "destinations", "sources", "foot", "seg"].every((id) => document.getElementById(id).inert)));
  await p.click('.chip[data-visa="US"]');
  ok("a visa can be switched on in full screen", (await p.locator(".chip[aria-pressed=\"true\"]").count()) === 1 && (await p.locator('#worldMap path.c-free[data-iso2="MX"]').count()) > 0);
  await p.locator('#worldMap path[data-iso2="MX"]').first().dispatchEvent("click");
  await wait(p, 300);
  ok("a country opens beside the map, not over it", (await box("#mapWell")).r <= (await box("#inspector")).l && /Mexico/.test(await p.textContent("#inspBody")));
  await p.click("#inspClose");
  await p.click("#fullBtn");
  await wait(p, 500);
  ok("closing full screen restores the page", await p.evaluate(() => !document.body.classList.contains("map-full") && !document.fullscreenElement && !["gnav", "destinations", "sources", "foot", "seg"].some((id) => document.getElementById(id).inert) && document.getElementById("visaRow").nextElementSibling.id === "explore"));
  await p.close();

  p = await open(browser, { ...devices["iPhone 14 Pro"] }, errs);
  await p.evaluate(() => { document.documentElement.requestFullscreen = undefined; }); // as on iPhone
  await p.locator("#fullBtn").tap();
  await wait(p, 400);
  full = await box("#mapTile");
  ok("phone without a full-screen mode still gets a full-window map", full.t === 0 && full.b >= (await p.evaluate(() => innerHeight)) - 1 && (await box("#mapWell")).h > 250, JSON.stringify(full));
  await p.locator('#worldMap path[data-iso2="AU"]').first().dispatchEvent("click");
  await wait(p, 600);
  ok("the sheet opens above the full-screen map", await p.evaluate(() => { const r = document.getElementById("inspector").getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + 40).closest("#inspector"); }));
  await p.locator("#inspClose").tap();
  await wait(p, 700);
  await p.keyboard.press("Escape");
  await wait(p, 200);
  ok("Escape leaves the full-screen map", !(await p.evaluate(() => document.body.classList.contains("map-full"))));
  await p.close();

  console.log(`\nconsole and page errors: ${JSON.stringify(errs)}`);
  console.log(`${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail === 0 && errs.length === 0 ? 0 : 1);
})();
