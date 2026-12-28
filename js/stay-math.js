/* Stay arithmetic: Schengen first, then the United States. No DOM, so it runs in the browser and in Node tests.
 * ---------------------------------------------------------------------------
 * The rule, from Regulation (EU) 2016/399 (Schengen Borders Code), Article 6:
 *   - At most 90 days in any 180-day period, looking at the 180 days that end
 *     on each day of stay (6(1)).
 *   - The entry date is the first day of stay and the exit date is the last,
 *     so both count (6(2)).
 * The visa sticker, from the Visa Code (Regulation (EC) 810/2009), Annex VII:
 *   - A duration below 90 is a total for the whole visa, spread over any
 *     number of stays. It does not renew every 180 days.
 *   - The holder leaves by the end of the last valid date.
 *
 * Dates are whole day numbers (days since 1970-01-01 UTC), so time zones and
 * daylight saving cannot shift a count. A trip is { a, b }: entry and exit.
 * A visa is { days, from, until }; from and until are null when not given.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StayMath = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LIMIT = 90;
  const WINDOW = 180;

  /** "2027-03-01" to a day number, or null when it is not a real date from 2000 to 2099. */
  function toDay(iso) {
    const m = /^(20\d\d)-(\d\d)-(\d\d)$/.exec(iso || "");
    if (!m) return null;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return new Date(ms).toISOString().slice(0, 10) === iso ? ms / 864e5 : null;
  }
  const toISO = (day) => new Date(day * 864e5).toISOString().slice(0, 10);

  /** Every day present, once each: leaving and re-entering on one date is one day. */
  function daySet(trips) {
    const set = new Set();
    for (const t of trips) for (let d = t.a; d <= t.b; d++) set.add(d);
    return set;
  }

  /** Days present in the 180 days that end on `day`, that day included. */
  function used(set, day) {
    let n = 0;
    for (let d = day - WINDOW + 1; d <= day; d++) if (set.has(d)) n++;
    return n;
  }

  const onVisa = (day, visa) => (visa.from == null || day >= visa.from) && (visa.until == null || day <= visa.until);

  /** Days present that a short sticker (under 90 days) has already spent, up to and including `day`. */
  function spent(set, day, visa) {
    let n = 0;
    set.forEach((d) => { if (d <= day && onVisa(d, visa)) n++; });
    return n;
  }

  /**
   * Check one trip against every trip on the list (itself included).
   * Returns the peak 180-day count and the first day that breaks a limit, with the reason:
   *   "rule"     more than 90 days in 180
   *   "granted"  more days than the sticker grants
   *   "expired"  after the visa's last valid date
   */
  function checkTrip(trip, trips, visa) {
    const set = daySet(trips);
    let peak = 0, firstBad = null, reason = null, badDays = 0;
    for (let d = trip.a; d <= trip.b; d++) {
      const n = used(set, d);
      peak = Math.max(peak, n);
      let why = null;
      // Expiry comes first: it is the hard stop whatever the counts say.
      if (visa.until != null && d > visa.until) why = "expired";
      else if (n > LIMIT) why = "rule";
      else if (visa.days < LIMIT && onVisa(d, visa) && spent(set, d, visa) > visa.days) why = "granted";
      if (why) { badDays++; if (firstBad == null) { firstBad = d; reason = why; } }
    }
    return { length: trip.b - trip.a + 1, peak, firstBad, reason, badDays };
  }

  /**
   * The longest stay that can start on `start` without breaking a limit, on that
   * stay or on any trip already on the list. `stop` says what ends it:
   *   "rule" | "granted" | "expired" | "early" (before the visa starts)
   *   "next" (the next listed trip begins) | "later" (a later trip would overstay)
   */
  function longestStay(start, trips, visa, index) {
    const { set, after } = index || indexTrips(trips);
    let total = visa.days < LIMIT ? spent(set, Infinity, visa) : 0;
    let days = 0;
    for (let d = start; ; d++) {
      if (set.has(d)) return { days, stop: "next" };
      if (visa.from != null && d < visa.from) return { days, stop: "early" };
      if (visa.until != null && d > visa.until) return { days, stop: "expired" };
      if (visa.days < LIMIT && ++total > visa.days) return { days, stop: "granted" };
      if (used(set, d) + (d - start + 1) > LIMIT) return { days, stop: "rule" };
      // A longer stay now can push a trip that is already planned over the limit.
      for (const t of after) {
        if (t.day > d && t.day - WINDOW < d && t.n + d - Math.max(start, t.day - WINDOW + 1) + 1 > LIMIT) return { days, stop: "later" };
      }
      days++;
    }
  }

  /** The days on the list, plus the 180-day count of each day that is still within the limit. */
  function indexTrips(trips) {
    const set = daySet(trips);
    const after = [...set].map((day) => ({ day, n: used(set, day) })).filter((t) => t.n <= LIMIT);
    return { set, after };
  }

  /** First date from `from` on which a stay of `length` days fits, or null if there is none. */
  function earliestStart(length, from, trips, visa) {
    if (length < 1 || length > Math.min(LIMIT, visa.days)) return null;
    // 180 days after the last trip the count is empty, so the search always ends.
    let end = Math.max(from, visa.from == null ? from : visa.from, ...trips.map((t) => t.b + WINDOW));
    if (visa.until != null) end = Math.min(end, visa.until - length + 1);
    const index = indexTrips(trips);
    for (let s = from; s <= end; s++) if (longestStay(s, trips, visa, index).days >= length) return s;
    return null;
  }

  /**
   * After the last of `trips`: the next allowed entry and how long that stay can be,
   * and the first date the full 90 days are available again. Null when the visa rules it out.
   * 90 days outside always restores the full 90; it comes sooner when older trips drop out first.
   */
  function afterTrips(trips, visa) {
    const from = Math.max(...trips.map((t) => t.b)) + 1;
    const next = earliestStart(1, from, trips, visa);
    return {
      next,
      days: next == null ? 0 : longestStay(next, trips, visa).days,
      full: visa.days < LIMIT ? null : earliestStart(LIMIT, from, trips, visa),
    };
  }

  /* ---- United States, B1/B2 ----
   * Each visit stands alone: no rolling count and no fixed wait between visits.
   *   - The border officer sets the last day, on the stamp and in the I-94 record.
   *   - Staying past it voids the visa (8 U.S.C. 1202(g)).
   *   - The visa's expiry date limits when someone may arrive, not how long they stay.
   * B-2 visitors are normally admitted for six months (8 CFR 214.2(b)(2)). Before the real
   * date is known, 180 days with the arrival day counted is always inside six calendar months.
   */
  const US_PLAN = 180;

  /** `trip` is { a, b, by }: arrival, departure and the officer's date, the last two null when not known. */
  function checkVisit({ a, b, by }, until) {
    const limit = by == null ? a + US_PLAN - 1 : by;
    return {
      limit,
      length: b == null ? null : b - a + 1,
      over: b == null ? 0 : Math.max(0, b - limit),
      expired: until != null && a > until,
    };
  }

  return { US_PLAN, checkVisit, afterTrips, LIMIT, WINDOW, toDay, toISO, daySet, used, checkTrip, longestStay, earliestStart };
});
