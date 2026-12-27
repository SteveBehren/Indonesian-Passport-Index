// Tests for the Schengen day arithmetic. No browser and no server needed:
//   node scripts/test/stay-math.js
//
// Hand-worked cases first, then random trips compared with a second, deliberately
// naive implementation written straight from the text of the regulation.

const M = require("../../js/stay-math.js");

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}\n        got  ${g}\n        want ${w}`); }
};
const D = (iso) => { const d = M.toDay(iso); if (d == null) throw new Error(`bad test date ${iso}`); return d; };
const T = (a, b) => ({ a: D(a), b: D(b) });
const FULL = { days: 90, from: null, until: null };
const iso = (d) => (d == null ? null : M.toISO(d));

console.log("\n[1] dates");
eq("rejects 30 February", M.toDay("2027-02-30"), null);
eq("rejects a half-typed year", M.toDay("0002-01-01"), null);
eq("accepts 29 February in a leap year", iso(M.toDay("2028-02-29")), "2028-02-29");

console.log("\n[2] the 90/180 rule");
eq("entry and exit days both count", M.checkTrip(T("2027-01-01", "2027-01-10"), [T("2027-01-01", "2027-01-10")], FULL).length, 10);
eq("same-day visit is one day", M.checkTrip(T("2027-01-01", "2027-01-01"), [T("2027-01-01", "2027-01-01")], FULL).peak, 1);
{
  const ninety = T("2027-01-01", "2027-03-31"); // 31 + 28 + 31
  eq("exactly 90 days is allowed", M.checkTrip(ninety, [ninety], FULL).firstBad, null);
  const over = T("2027-01-01", "2027-04-01");
  const r = M.checkTrip(over, [over], FULL);
  eq("day 91 is the overstay", [iso(r.firstBad), r.reason, r.badDays], ["2027-04-01", "rule", 1]);
  eq("90 days used: the next day of stay is 180 days after the first entry", iso(M.earliestStart(1, D("2027-04-01"), [ninety], FULL)), "2027-06-30");
  eq("a full 90 days fits from that same date", M.longestStay(D("2027-06-30"), [ninety], FULL), { days: 90, stop: "rule" });
  eq("the day before, none", M.longestStay(D("2027-06-29"), [ninety], FULL), { days: 0, stop: "rule" });
}
{
  const a = T("2027-01-01", "2027-01-10"), b = T("2027-01-10", "2027-01-20");
  eq("leaving and re-entering on one date counts once", M.checkTrip(b, [a, b], FULL).peak, 20);
}
eq("a fresh traveller gets 90 days", M.longestStay(D("2027-05-01"), [], FULL), { days: 90, stop: "rule" });
{
  // The new calendar year does not reset anything.
  const a = T("2026-11-01", "2026-12-30"); // 60 days
  eq("no reset on 1 January", M.longestStay(D("2027-01-05"), [a], FULL), { days: 30, stop: "rule" });
}
{
  // 60 days are already planned from 1 July; a stay just before leaves 30.
  const later = T("2027-07-01", "2027-08-29");
  eq("a new stay cannot push a planned trip over", M.longestStay(D("2027-05-01"), [later], FULL), { days: 30, stop: "later" });
  eq("a stay ends where the next trip starts", M.longestStay(D("2027-06-20"), [later], FULL), { days: 11, stop: "next" });
}

{
  const show = (r) => [iso(r.next), r.days, iso(r.full)];
  eq("90 days in, then 90 full days out, then 90 again", show(M.afterTrips([T("2027-01-01", "2027-03-31")], FULL)), ["2027-06-30", 90, "2027-06-30"]);
  eq("50 days in: 40 left from the next day, all 90 after 90 days out", show(M.afterTrips([T("2027-01-01", "2027-02-19")], FULL)), ["2027-02-20", 40, "2027-05-21"]);
  eq("60 in, a week out, 60 in is an overstay", iso(M.checkTrip(T("2027-03-09", "2027-05-07"), [T("2027-01-01", "2027-03-01"), T("2027-03-09", "2027-05-07")], FULL).firstBad), "2027-04-08");
}

console.log("\n[3] the visa sticker");
{
  const visa = { days: 90, from: D("2027-01-01"), until: D("2027-06-30") };
  const t = T("2027-06-20", "2027-07-02");
  const r = M.checkTrip(t, [t], visa);
  eq("staying past the last valid date", [iso(r.firstBad), r.reason, r.badDays], ["2027-07-01", "expired", 2]);
  eq("the visa's last valid date is still allowed", M.longestStay(D("2027-06-30"), [], visa), { days: 1, stop: "expired" });
  eq("nothing before the visa starts", M.longestStay(D("2026-12-31"), [], visa), { days: 0, stop: "early" });
  eq("no 30-day window left", M.earliestStart(30, D("2027-06-10"), [], visa), null);
}
{
  const visa = { days: 30, from: D("2027-01-01"), until: D("2028-12-31") };
  const a = T("2027-02-01", "2027-02-20");
  eq("a 30-day sticker has 10 left after 20", M.longestStay(D("2027-03-10"), [a], visa), { days: 10, stop: "granted" });
  eq("and does not renew after 180 days", M.longestStay(D("2028-06-01"), [a], visa), { days: 10, stop: "granted" });
  const old = T("2026-10-01", "2026-10-20");
  eq("days on an earlier visa do not use up this sticker", M.longestStay(D("2027-05-01"), [old], visa), { days: 30, stop: "granted" });
}

console.log("\n[4] random trips against a naive reading of the regulation");
{
  let seed = 20261227;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
  // A list of trips breaks a limit on `day` if... (each clause straight from the text)
  const badOn = (days, day, visa) => {
    if (!days.includes(day)) return false;
    const uniq = [...new Set(days)];
    if (uniq.filter((x) => x <= day && x > day - 180).length > 90) return true;
    if (visa.until != null && day > visa.until) return true;
    if (visa.days < 90 && !(visa.from != null && day < visa.from)) {
      return uniq.filter((x) => x <= day && (visa.from == null || x >= visa.from) && (visa.until == null || x <= visa.until)).length > visa.days;
    }
    return false;
  };
  const expand = (ts) => ts.flatMap((t) => Array.from({ length: t.b - t.a + 1 }, (_, i) => t.a + i));
  const base = D("2027-01-01");
  let reset = null; // 90 days outside must restore the full 90, whatever came before
  let mismatch = null, checked = 0, overs = 0;
  for (let i = 0; i < 400 && !mismatch; i++) {
    const trips = Array.from({ length: 1 + rnd(4) }, () => { const a = base + rnd(380); return { a, b: a + rnd(70) }; });
    const visa = { days: rnd(3) ? 90 : 10 + rnd(79), from: rnd(2) ? base + rnd(40) : null, until: rnd(2) ? base + 200 + rnd(300) : null };
    const days = expand(trips);
    const back = Math.max(...trips.map((t) => t.b)) + 91;
    if (M.longestStay(back, trips, FULL).days !== 90) reset = { trips, back };
    for (const t of trips) {
      const got = M.checkTrip(t, trips, visa).firstBad;
      let want = null;
      for (let d = t.a; d <= t.b && want == null; d++) if (badOn(days, d, visa)) want = d;
      if (want != null) overs++;
      checked++;
      if (got !== want) mismatch = { kind: "checkTrip", trips, visa, got, want };
    }
    // Longest stay: grow the stay a day at a time until any new day on the whole list goes bad.
    // Short stickers and trips already over the limit are covered by the cases above.
    if (visa.days === 90) {
      const s = base + rnd(450);
      // The 90/180 limit is judged on its own: a planned day that is already past the
      // visa's end is no licence to push that day over 90 as well.
      const RULE = { days: 90, from: null, until: null };
      const before = new Set(days.filter((d) => badOn(days, d, RULE)));
      let want = 0;
      for (;;) {
        const d = s + want;
        if (days.includes(d) || (visa.from != null && d < visa.from) || (visa.until != null && d > visa.until)) break;
        const next = days.concat(Array.from({ length: want + 1 }, (_, k) => s + k));
        if (next.some((x) => !before.has(x) && badOn(next, x, RULE))) break;
        want++;
      }
      const got = M.longestStay(s, trips, visa).days;
      checked++;
      if (got !== want) mismatch = { kind: "longestStay", s, trips, visa, got, want };
    }
  }
  eq("90 days outside always restores the full 90 (400 random histories)", reset, null);
  eq(`${checked} comparisons agree, ${overs} of them overstays`, mismatch, null);
}

console.log("\n[US] B1/B2 visits");
{
  const V = (a, b, by) => ({ a: D(a), b: b ? D(b) : null, by: by ? D(by) : null });
  const plan = M.checkVisit(V("2027-01-01"), null);
  eq("without the officer's date, plan on 180 days, arrival day included", iso(plan.limit), "2027-06-29");
  eq("leaving on the officer's date is on time", M.checkVisit(V("2027-01-01", "2027-03-01", "2027-03-01"), null).over, 0);
  eq("one day later is an overstay", M.checkVisit(V("2027-01-01", "2027-03-02", "2027-03-01"), null).over, 1);
  eq("arriving on the expiry date is allowed, the day after is not", [D("2027-01-01"), D("2026-12-31")].map((u) => M.checkVisit(V("2027-01-01"), u).expired), [false, true]);
  // CBP's own example: arrive 10 July, leave by 10 January. The planning limit must never pass that.
  let late = 0;
  for (let d = D("2027-01-01"); d < D("2031-01-01"); d++) {
    const [y, m, day] = M.toISO(d).split("-").map(Number);
    const end = new Date(Date.UTC(y, m - 1 + 6, 1));
    const lastOfMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    if (M.checkVisit({ a: d, b: null, by: null }, null).limit > Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(day, lastOfMonth)) / 864e5) late++;
  }
  eq("180 days never passes six calendar months, for every arrival day in four years", late, 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
