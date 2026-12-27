// Browser tests for the Stay Calculator page, on a fixed date (27 December 2026).
// Serve the site, then: node scripts/test/stay-ui.js   (TEST_URL overrides the address)

const { chromium, devices } = require("playwright");
const HOME = process.env.TEST_URL || "http://localhost:8791/index.html";
const PAGE = new URL("stay-calculator.html", HOME).href;

let pass = 0, fail = 0;
const ok = (label, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${extra}`); }
};

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const errs = [];
  async function open(opts, stored) {
    const ctx = await browser.newContext(opts);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await p.clock.setFixedTime(new Date("2026-12-27T10:00:00"));
    if (stored) await p.addInitScript((v) => { if (!localStorage.getItem("ipi-stay")) localStorage.setItem("ipi-stay", v); }, stored);
    await p.goto(PAGE, { waitUntil: "load" });
    return p;
  }
  const trip = async (p, i, a, b) => { await p.fill(`#in${i}`, a); if (b) await p.fill(`#out${i}`, b); };
  const text = (p, sel) => p.locator(sel).innerText();
  const has = async (label, p, sel, re) => { const t = await text(p, sel); ok(label, re.test(t), JSON.stringify(t)); };

  console.log("\n[1] checking trips");
  let p = await open({ viewport: { width: 1440, height: 900 } });
  await has("starts empty", p, "#verdict", /No trips yet/);
  await trip(p, 0, "2026-11-01", "2026-12-20"); // 50 days
  await has("a trip inside the limit", p, "#verdict", /No overstay/);
  await has("days used up to today", p, "#facts", /50 of 90/);
  await has("next allowed entry and the days left", p, "#out-text0", /Next allowed entry\s+21 December 2026\s+Longest stay from that date\s+40 days\s+Full 90 days again from\s+21 March 2027/);
  await p.click("#addBtn");
  await has("an empty row says when you can come back", p, "#out-text1", /Next allowed entry: 21 December 2026, for up to 40 days/);
  ok("the new row takes focus", await p.evaluate(() => document.activeElement.id === "in1"));
  await trip(p, 1, "2027-01-10", "2027-02-28"); // 50 more
  await has("the overstay is named", p, "#verdict", /Trip 2 breaks a limit/);
  await has("with the first bad day, its size and the last safe exit", p, "#out-text1", /19 February 2027.*10 days[\s\S]*Leave by 18 February 2027/);
  await has("and when the same trip fits", p, "#out-text1", /same 50 days fit from \d+ \w+ 2027/);
  await p.fill("#out1", "2027-02-18");
  await has("shortening to that date fixes it", p, "#verdict", /No overstay/);
  await has("at exactly 90", p, "#out-text1", /At most 90 of 90/);
  await p.fill("#out1", "2027-01-01");
  await has("exit before entry is refused", p, "#verdict", /Check the dates of trip 2/);

  console.log("\n[2] saving, removing, clearing");
  await p.fill("#out1", "2027-02-18");
  await p.reload();
  ok("trips survive a reload", (await p.inputValue("#in1")) === "2027-01-10");
  await p.click('.trip:nth-child(1) [data-remove]');
  ok("removing keeps the other trip", (await p.inputValue("#in0")) === "2027-01-10" && (await p.locator(".trip").count()) === 1);
  await p.click("#clearBtn");
  ok("clear asks once first", (await p.inputValue("#in0")) === "2027-01-10");
  await p.click("#clearBtn");
  ok("then clears", (await p.inputValue("#in0")) === "" && !/2027/.test(await p.evaluate(() => localStorage.getItem("ipi-stay"))));

  console.log("\n[3] in Schengen now, no exit date yet");
  await trip(p, 0, "2026-12-01");
  await has("gives the last safe day", p, "#verdict", /Leave by 28 February 2027/);
  await has("counts the days up to today", p, "#facts", /27 of 90/);

  console.log("\n[4] visa details");
  await p.fill("#out0", "2027-01-20");
  await p.fill("#visaUntil", "2027-01-15");
  await has("a trip past the visa's end", p, "#verdict", /visa ends on 15 January 2027.*5 days/);
  await p.fill("#visaUntil", "2027-12-31");
  await p.fill("#visaDays", "30");
  await has("a 30-day sticker", p, "#verdict", /30 days run out before 31 December 2026/);
  await has("asks for the start date", p, "#visaHint", /valid from/);
  await p.fill("#visaDays", "95");
  await has("rejects more than 90", p, "#visaHint", /1 to 90/);
  await p.fill("#visaDays", "90");
  await p.fill("#visaFrom", "2028-01-01");
  await has("rejects crossed dates", p, "#visaHint", /before the valid from/);
  await p.close();

  console.log("\n[5] planning several trips in the same box");
  p = await open({ viewport: { width: 1440, height: 900 } });
  ok("one box, no separate planner", (await p.locator("#planEntry").count()) === 0);
  await trip(p, 0, "2027-01-01");
  await has("an entry date alone gives the last day and the way back", p, "#out-text0", /Leave by 31 March 2027[\s\S]*30 June 2027[\s\S]*90 days/);
  await p.fill("#out0", "2027-03-31");
  await has("90 days in, 90 out: next entry in the result", p, "#facts", /Next allowed entry\s+30 June 2027\s+Longest stay from that date\s+90 days/);
  await p.click("#addBtn");
  await trip(p, 1, "2027-04-07");
  await has("returning a week later is refused, with the right date", p, "#out-text1", /no days left on 7 April 2027[\s\S]*Next allowed entry: 30 June 2027/);
  await trip(p, 1, "2027-06-30", "2027-09-27");
  await has("returning after 90 days outside is fine", p, "#verdict", /No overstay/);
  await has("and the chain continues", p, "#out-text1", /Next allowed entry\s+27 December 2027/);
  await p.fill("#out0", "");
  await has("a later trip waits for the earlier exit date", p, "#out-text1", /exit date of your earlier trip/);
  await p.close();

  console.log("\n[6] navigation and damaged data");
  p = await open({ viewport: { width: 1440, height: 900 } }, '{"trips":[null,{"in":"nonsense"},{"in":"2027-02-30"}],"visa":{"days":"<b>"}}');
  await has("damaged saved data starts empty", p, "#verdict", /No trips yet/);
  ok("the tab is marked as current", (await p.locator('.gnav-links a[aria-current="page"]').innerText()) === "Stay Calculator");
  await p.click('.gnav-links a:has-text("Sources")');
  ok("links back to the map page", /index\.html#sources$/.test(p.url()), p.url());
  await p.click('.gnav-links a:has-text("Stay Calculator")');
  ok("and forward again", p.url() === PAGE, p.url());
  await p.close();

  console.log("\n[7] layout");
  for (const [name, o] of [["701px", { viewport: { width: 701, height: 900 } }], ["1000px", { viewport: { width: 1000, height: 800 } }], ["phone", { ...devices["iPhone 14 Pro"] }], ["320px", { viewport: { width: 320, height: 640 } }]]) {
    p = await open(o);
    ok(`${name}: no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    ok(`${name}: bar items do not overlap`, await p.evaluate(() => {
      const b = [".gnav-brand", ".gnav-links", ".gnav-tools"].map((s) => document.querySelector(s).getBoundingClientRect()).filter((r) => r.width);
      return b.every((r, i) => !i || r.left >= b[i - 1].right + 12);
    }));
    await trip(p, 0, "2027-06-01");
    ok(`${name}: results stay on one line inside their box`, await p.evaluate(() => [...document.querySelectorAll(".facts dd")].every((d) => {
      const r = d.getBoundingClientRect(), box = d.closest(".facts").getBoundingClientRect();
      return r.height < 30 && r.right <= box.right + 1;
    })));
    if (name === "phone") {
      await p.tap("#menuBtn");
      await p.waitForTimeout(500);
      ok("phone: the menu opens and lists the page", await p.locator('.menu-links a:has-text("Stay Calculator")').isVisible());
      await p.keyboard.press("Escape");
      await p.waitForTimeout(500);
      ok("phone: Escape closes it", await p.evaluate(() => document.getElementById("menuPanel").inert && !document.getElementById("main").inert));
    }
    await p.close();
  }

  // Both pages share one column, so nothing shifts sideways when moving between them.
  for (const width of [1280, 1920, 2560]) {
    const p = await browser.newPage({ viewport: { width, height: 900 } });
    const edges = [];
    for (const file of ["index.html", "stay-calculator.html"]) {
      await p.goto(new URL(file, process.env.TEST_URL || "http://localhost:8791/index.html").href);
      edges.push(await p.evaluate(() => { const r = document.querySelector(".explorer, .stay").getBoundingClientRect(); return [document.querySelector(".gnav-brand").getBoundingClientRect().left, r.left, r.right].join(); }));
    }
    ok(`${width}px: same margins as Explore`, edges[0] === edges[1], edges.join(" vs "));
    await p.close();
  }

  ok("no console or page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
