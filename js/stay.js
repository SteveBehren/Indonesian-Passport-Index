/* Stay Calculator: the page around js/stay-math.js.
 * ---------------------------------------------------------------------------
 * Trips and visa details live in localStorage on the visitor's device and are
 * never sent anywhere. Results update as dates change; there is no submit step.
 * The menu code mirrors js/app.js, which is tied to the map page's data and sheet.
 */
(function () {
  "use strict";

  const M = window.StayMath;
  const LS_STAY = "ipi-stay";
  const LS_DYS = "ipi-dyslexic";
  const $ = (id) => document.getElementById(id);

  function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function lsSet(key, val) { try { localStorage.setItem(key, val); } catch { /* private mode */ } }
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const date = (day) => FMT.format(new Date(day * 864e5));
  const days = (n) => `${n} ${n === 1 ? "day" : "days"}`;

  /** Today on the visitor's own calendar. Read each time, so a tab left open overnight stays right. */
  function today() {
    const n = new Date();
    return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5;
  }

  /* ================= state: raw input values, exactly as typed ================= */

  const blankVisa = () => ({ from: "", until: "", days: "90" });
  const state = {
    kind: "eu", // the visa being planned: "eu" for Schengen type C, "us" for B1/B2
    lists: { eu: [], us: [] },
    get trips() { return this.lists[this.kind]; },
    set trips(v) { this.lists[this.kind] = v; },
    visa: blankVisa(),
    usUntil: "",
  };
  const blankTrip = () => ({ in: "", out: "", by: "" });
  const filled = (t) => t.in || t.out || t.by;

  function load() {
    let saved = null;
    try { saved = JSON.parse(lsGet(LS_STAY)); } catch { /* damaged entry: start empty */ }
    const iso = (v) => (M.toDay(v) == null ? "" : v);
    saved = saved || {};
    const us = saved.us || {};
    const read = (list) => (Array.isArray(list) ? list : []).filter(Boolean).map((t) => ({ in: iso(t.in), out: iso(t.out), by: iso(t.by) })).filter(filled);
    state.kind = saved.kind === "us" ? "us" : "eu";
    state.lists = { eu: read(saved.trips), us: read(us.trips) };
    state.usUntil = iso(us.until);
    state.visa = saved.visa
      ? { from: iso(saved.visa.from), until: iso(saved.visa.until), days: /^\d{1,2}$/.test(saved.visa.days) ? saved.visa.days : "90" }
      : blankVisa();
    Object.values(state.lists).forEach((l) => { sortTrips(l); if (!l.length) l.push(blankTrip()); });
  }
  function save() {
    const { eu, us } = state.lists;
    lsSet(LS_STAY, JSON.stringify({ kind: state.kind, trips: eu.filter(filled), visa: state.visa, us: { trips: us.filter(filled), until: state.usUntil } }));
  }
  function sortTrips(list) { list.sort((x, y) => (x.in || "9") < (y.in || "9") ? -1 : 1); }

  function wholeNumber(raw, max) {
    const n = Number(raw);
    return raw !== "" && Number.isInteger(n) && n >= 1 && n <= max ? n : null;
  }

  function readVisa() {
    const from = M.toDay(state.visa.from);
    const until = M.toDay(state.visa.until);
    const n = wholeNumber(state.visa.days, M.LIMIT);
    const crossed = from != null && until != null && until < from;
    return {
      error: crossed ? "The valid until date is before the valid from date." : n == null ? "Enter a duration of stay from 1 to 90 days." : "",
      badDays: n == null,
      crossed,
      visa: { from: crossed ? null : from, until: crossed ? null : until, days: n == null ? M.LIMIT : n },
    };
  }

  /* ================= checking ================= */

  /** One entry per row: { kind, trip, lines: [{ text, bad }], problem } */
  function evaluate(visa) {
    const now = today();
    const rows = state.trips.map((t) => {
      const a = M.toDay(t.in), b = M.toDay(t.out);
      if (a == null) return { kind: "blank" };
      if (b == null) return { kind: "open", a };
      return b < a ? { kind: "reversed" } : { kind: "full", trip: { a, b } };
    });
    const full = rows.filter((r) => r.kind === "full").map((r) => r.trip);
    const openFrom = Math.min(...rows.filter((r) => r.kind === "open").map((r) => r.a));

    rows.forEach((r, i) => {
      r.lines = [];
      r.facts = [];
      const say = (text, bad) => r.lines.push({ text, bad: !!bad });
      if (r.kind === "blank") { say(full.length && !Number.isFinite(openFrom) ? entryText(M.afterTrips(full, visa)) : "Add an entry date and an exit date."); return; }
      if (r.kind === "reversed") { say("The exit date is before the entry date.", true); return; }
      // Without the earlier exit date the days in between are unknown, so nothing is promised.
      const a = r.kind === "open" ? r.a : r.trip.a;
      if (a > openFrom) { r.waiting = true; say("Add the exit date of your earlier trip first. This one depends on it."); return; }
      const before = full.filter((t) => t.a <= a);
      if (r.kind === "open") {
        const s = M.longestStay(a, full, visa);
        if (s.days) {
          const leave = a + s.days - 1;
          say(`Leave by ${date(leave)}, the last allowed day. That is ${days(s.days)}. ${stopText(s.stop, visa)}`);
          r.after = M.afterTrips(before.concat({ a, b: leave }), visa);
          r.facts = afterFacts(r.after, visa, "Next allowed entry after that");
        } else {
          r.problem = noStay(a, s.stop, visa);
          say(r.problem, true);
          const n = M.earliestStart(1, a, full, visa);
          say(n == null ? "No later entry is possible on this visa." : `Next allowed entry: ${date(n)}.`);
        }
        return;
      }

      const c = M.checkTrip(r.trip, full, visa);
      const early = visa.from != null && r.trip.a < visa.from && r.trip.a >= now;
      if (early) {
        r.problem = `This trip starts before your visa does. The first valid date is ${date(visa.from)}.`;
        say(r.problem, true);
      }
      if (c.firstBad != null) {
        const why = {
          rule: `Day 91 in 180 falls on ${date(c.firstBad)}, so this trip overstays by ${days(c.badDays)}.`,
          granted: `Your visa's ${days(visa.days)} run out before ${date(c.firstBad)}, so this trip overstays by ${days(c.badDays)}.`,
          expired: `Your visa ends on ${date(visa.until == null ? 0 : visa.until)}, so this trip overstays by ${days(c.badDays)}.`,
        }[c.reason];
        if (!r.problem) r.problem = why;
        say(why, true);
        if (c.firstBad > r.trip.a) say(`Leave by ${date(c.firstBad - 1)} to stay within the limit.`);
        if (r.trip.a >= now) {
          const s = M.earliestStart(c.length, r.trip.a, full.filter((t) => t !== r.trip), visa);
          if (s != null && s !== r.trip.a) say(`The same ${days(c.length)} fit from ${date(s)}.`);
        }
      } else {
        say(`${days(c.length)}. At most ${c.peak} of 90 used on any day of this trip.`);
        if (!early) {
          r.after = M.afterTrips(before, visa);
          r.facts = afterFacts(r.after, visa, "Next allowed entry");
        }
      }
      const j = rows.findIndex((o) => o !== r && o.kind === "full" && o.trip.a < r.trip.b && r.trip.a < o.trip.b);
      if (j >= 0) say(`Overlaps trip ${j + 1}. Shared days count once.`);
    });
    return { rows, full, open: Number.isFinite(openFrom), now };
  }

  function entryText(after) {
    return after.next == null ? "No further entry is possible on this visa."
      : `Next allowed entry: ${date(after.next)}, for up to ${days(after.days)}.`;
  }
  /** What a visitor needs after a trip: when they can come back, for how long, and when the full 90 are back. */
  function afterFacts({ next, days: n, full }, visa, label) {
    if (next == null) return [[label, "None on this visa"]];
    const facts = [[label, date(next)], ["Longest stay from that date", days(n)]];
    if (visa.days === M.LIMIT && n < M.LIMIT) facts.push(["Full 90 days again from", full == null ? "Not on this visa" : date(full)]);
    return facts;
  }

  function stopText(stop, visa) {
    return {
      rule: "One day more passes 90 in 180.",
      granted: `That uses all ${days(visa.days)} your visa grants.`,
      expired: "Your visa ends that day.",
      next: "Your next trip starts the day after.",
      later: "One day more pushes a later trip over 90 in 180.",
    }[stop];
  }
  function noStay(day, stop, visa) {
    return {
      rule: `You have no days left on ${date(day)}.`,
      granted: `You have used all ${days(visa.days)} your visa grants.`,
      expired: `Your visa has ended by ${date(day)}.`,
      early: `Your visa is not valid until ${date(visa.from == null ? 0 : visa.from)}.`,
      next: `${date(day)} is already part of a trip on your list.`,
      later: `A stay on ${date(day)} pushes a later trip over 90 in 180.`,
    }[stop];
  }

  /* ================= checking a US B1/B2 visit ================= */

  // US law gives no number at which a visit becomes suspicious. These two lines are this site's own.
  const US_LONG = 90;
  const US_VERY_LONG = 150;

  /** Same row shape as evaluate(), plus caution: { title, text } for a stay that is allowed but costly. */
  function evaluateUS() {
    const now = today();
    const until = M.toDay(state.usUntil);
    const rows = state.trips.map((t) => {
      const a = M.toDay(t.in), b = M.toDay(t.out), by = M.toDay(t.by);
      const r = { kind: a == null ? "blank" : b == null ? "open" : "full", a, b, by, lines: [], facts: [] };
      if (a != null && ((b != null && b < a) || (by != null && (by < a || by > a + 366)))) r.kind = "reversed";
      return r;
    });
    const valid = rows.filter((r) => r.kind === "open" || r.kind === "full");

    rows.forEach((r) => {
      const { a, b, by } = r;
      const say = (text, cls) => r.lines.push({ text, bad: cls === "bad", warn: cls === "warn" });
      const fail = (text) => { if (!r.problem) r.problem = text; say(text, "bad"); };
      const warn = (title, text) => { if (!r.caution) r.caution = { title, text }; say(text, "warn"); };
      if (r.kind === "blank") { say("Add an entry date."); return; }
      if (r.kind === "reversed") {
        say(b != null && b < a ? "The exit date is before the entry date."
          : by < a ? "The officer's date is before the entry date." : "The officer's date is more than a year after the entry date.", "bad");
        return;
      }

      const v = M.checkVisit(r, until);
      r.limit = v.limit;
      if (v.expired) fail(`Your visa expires on ${date(until)}, so you cannot arrive on ${date(a)}.`);
      const other = valid.findIndex((o) => o !== r && o.a < (b == null ? a + 1 : b) && a < (o.b == null ? o.a + 1 : o.b));
      if (other >= 0) fail(`Overlaps trip ${rows.indexOf(valid[other]) + 1}. Check the dates.`);

      const here = a <= now && (b == null || b >= now);
      if (v.over) {
        fail(by != null
          ? `Your last day to leave is ${date(by)}. This trip overstays by ${days(v.over)}, which voids your visa.`
          : `This trip is ${days(v.length)} long. Plan to leave by ${date(v.limit)}, because visitors are normally given six months at most.`);
      } else if (b == null && here && now > v.limit) {
        fail(by != null
          ? `Your last day to leave was ${date(by)}. Staying past it voids your visa. If you have left, add the exit date.`
          : `180 days passed on ${date(v.limit)}. Add the exit date, or check your I-94 record today.`);
      } else if (b != null) say(`${days(v.length)}.`);

      const length = b != null ? v.length : here ? now - a + 1 : 0;
      if (length > US_LONG) {
        warn(length >= US_VERY_LONG ? "This stay will look like living there" : "This is a long stay for a visitor",
          length >= US_VERY_LONG
            ? `${days(length)} is far longer than a normal holiday. Expect hard questions about money, work and your home in Indonesia. You can be refused at your next entry or visa application, even if you leave on time.`
            : `${days(length)} can be allowed, but officers may ask how you paid for it, whether you worked and where you live. That can count against your next entry or visa application.`);
      }

      const before = rows.filter((o) => o.kind === "full" && o.b <= a && o !== r).sort((x, y) => y.b - x.b);
      const voided = before.find((o) => o.by != null && o.b > o.by);
      if (voided) warn("You need a new visa", `Trip ${rows.indexOf(voided) + 1} overstayed, which voided the visa used then. You need a new visa for this trip.`);
      const last = before[0];
      const gap = last ? a - last.b - 1 : 0;
      if (last && last.b - last.a + 1 > US_LONG && gap < last.b - last.a + 1) {
        warn("You are returning soon after a long stay", `Only ${days(Math.max(0, gap))} outside after a stay of ${days(last.b - last.a + 1)}. An officer may think you live in the US and refuse entry.`);
      }

      if (by == null && !v.over && (b == null || b >= now)) say("Planned on 180 days. The officer sets the real date when you arrive. Check your stamp and your I-94 record.");
      r.facts = [[by == null ? "Latest exit to plan for" : "Last day to leave", date(v.limit)]];
    });
    return { rows, now, until };
  }

  function renderVerdictUS({ rows, now, until }) {
    const nth = (test) => rows.findIndex(test);
    const reversed = nth((r) => r.kind === "reversed");
    const bad = nth((r) => r.problem);
    // The trip that matters now: the one under way, else the next one, else the last one.
    const dated = rows.filter((r) => r.limit != null).sort((x, y) => x.a - y.a);
    const current = dated.find((r) => r.b == null || r.b >= now) || dated[dated.length - 1];
    const careful = current && current.caution ? current : rows.find((r) => r.caution);
    let box;
    if (reversed >= 0) box = resultBox("bad", `Check the dates of trip ${reversed + 1}`, [rows[reversed].lines[0].text]);
    else if (bad >= 0) box = resultBox("bad", `Trip ${bad + 1} has a problem`, [rows[bad].problem, rows[bad].caution && rows[bad].caution.text]);
    else if (careful) box = resultBox("warn", careful.caution.title, [`Trip ${rows.indexOf(careful) + 1}: ${careful.caution.text}`]);
    else if (!current) box = resultBox("", "No trips yet", ["Add your first trip to see the last day to leave."]);
    else {
      box = resultBox("ok", "No overstay", [current.by == null && (current.b == null || current.b >= now)
        ? `Plan to leave by ${date(current.limit)} at the latest. The officer can give you less time.`
        : "Every trip ends by its last day to leave."]);
    }
    fill($("verdict"), [box]);

    const facts = [];
    if (current) {
      facts.push(...current.facts, ["Waiting time between trips", "None fixed"]);
      if (until != null) facts.push(["Last day to arrive", date(until)]);
    }
    fill($("facts"), factRows(facts));
    const old = $("facts").parentNode.querySelector(".meter");
    if (old) old.remove();
  }

  /* ================= rendering ================= */

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  /** Live regions are only touched when their content changes, so screen readers are not flooded. */
  function fill(node, children) {
    const box = el("div");
    box.append(...children);
    if (box.innerHTML !== node.innerHTML) node.replaceChildren(...box.childNodes);
  }
  const factRows = (facts) => facts.map(([k, v]) => { const d = el("div"); d.append(el("dt", "", k), el("dd", "tnum", v)); return d; });
  function factList(facts) { const dl = el("dl", "facts"); dl.append(...factRows(facts)); return dl; }
  function resultBox(tone, title, lines) {
    const box = el("div", `result ${tone}`);
    const h = el("h3", "", title);
    if (tone === "warn") h.prepend(el("span", "dot eta"));
    box.append(h, ...lines.filter(Boolean).map((t) => el("p", "", t)));
    return box;
  }

  /** Builds the rows. Called only when trips are added, removed or reordered, so typing never loses focus. */
  function buildTrips() {
    $("trips").replaceChildren(...state.trips.map((t, i) => {
      const li = el("li", "trip");
      li.dataset.i = i;
      li.innerHTML = `
        <div role="group" aria-labelledby="trip${i}">
          <div class="trip-head">
            <h3 id="trip${i}">Trip ${i + 1}</h3>
            <button type="button" class="icon-btn" data-remove aria-label="Remove trip ${i + 1}" title="Remove"><svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button>
          </div>
          <div class="fields">
            <div class="field"><label for="in${i}">Entry date</label><input type="date" id="in${i}" data-k="in" min="2000-01-01" max="2099-12-31" aria-describedby="out-text${i}" /></div>
            <div class="field"><label for="out${i}">Exit date</label><input type="date" id="out${i}" data-k="out" min="2000-01-01" max="2099-12-31" aria-describedby="out-text${i}" /></div>
            ${state.kind === "us" ? `<div class="field field-wide"><label for="by${i}">Date from the officer, on your stamp or I-94 (after you arrive)</label><input type="date" id="by${i}" data-k="by" min="2000-01-01" max="2099-12-31" aria-describedby="out-text${i}" /></div>` : ""}
          </div>
          <div class="trip-out" id="out-text${i}"></div>
        </div>`;
      li.querySelectorAll("[data-k]").forEach((f) => { f.value = t[f.dataset.k]; });
      return li;
    }));
  }

  function render() {
    if (state.kind === "us") {
      const res = evaluateUS();
      renderRows(res.rows);
      renderVerdictUS(res);
      return;
    }
    const { visa, error, badDays, crossed } = readVisa();
    const res = evaluate(visa);

    const hint = error || (visa.days < M.LIMIT && visa.from == null
      ? "Add the valid from date too. Until then, trips on an earlier visa also count towards these days." : "");
    if ($("visaHint").textContent !== hint) $("visaHint").textContent = hint;
    $("visaDays").setAttribute("aria-invalid", String(badDays));
    $("visaUntil").setAttribute("aria-invalid", String(crossed));

    renderRows(res.rows);
    renderVerdict(res, visa);
  }

  function renderRows(rows) {
    rows.forEach((r, i) => {
      const li = $("trips").children[i];
      fill(li.querySelector(".trip-out"), r.lines.map((l) => el("p", l.bad ? "is-bad" : l.warn ? "is-warn" : "", l.text)).concat(r.facts.length ? [factList(r.facts)] : []));
      li.querySelector('[data-k="out"]').setAttribute("aria-invalid", String(r.kind === "reversed"));
    });
  }

  /** Shows the text, fields and trips that belong to the chosen visa. */
  function paintKind() {
    const kinds = [...$("kind").querySelectorAll("[data-kind]")];
    $("kind").style.setProperty("--i", kinds.findIndex((b) => b.dataset.kind === state.kind));
    kinds.forEach((b) => {
      const on = b.dataset.kind === state.kind;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll("[data-for]").forEach((n) => { n.hidden = n.dataset.for !== state.kind; });
  }
  function setKind(kind) {
    if (kind === state.kind) return;
    state.kind = kind;
    paintKind();
    buildTrips();
    changed();
  }

  function renderVerdict({ rows, full, open, now }, visa) {
    const bad = rows.map((r, i) => ({ r, n: i + 1 })).filter((x) => x.r.problem);
    const reversed = rows.findIndex((r) => r.kind === "reversed");
    let box;
    if (reversed >= 0) {
      box = resultBox("bad", `Check the dates of trip ${reversed + 1}`, ["The exit date is before the entry date, so this trip is not counted."]);
    } else if (bad.length) {
      const list = bad.map((x) => x.n);
      const names = list.length === 1 ? `Trip ${list[0]} breaks a limit` : `Trips ${list.slice(0, -1).join(", ")} and ${list[list.length - 1]} break a limit`;
      box = resultBox("bad", names, [bad[0].r.problem]);
    } else if (!full.length && !open) {
      box = resultBox("", "No trips yet", ["Add your first trip to start the count."]);
    } else if (open) {
      const r = rows.find((x) => x.kind === "open" && !x.waiting);
      box = resultBox("ok", "Within the limit", [r.lines[0].text]);
    } else {
      box = resultBox("ok", "No overstay", [visa.until == null && visa.days === M.LIMIT
        ? "Every trip stays within 90 days in any 180-day period."
        : "Every trip stays within 90 days in any 180-day period and within your visa."]);
    }
    fill($("verdict"), [box]);

    // Someone in Schengen now, without an exit date yet, has used every day up to today.
    const soFar = full.concat(rows.filter((r) => r.kind === "open" && r.a <= now).map((r) => ({ a: r.a, b: now })));
    const set = M.daySet(soFar);
    const n = M.used(set, now);
    const facts = [["Used in the 180 days to today", `${n} of 90`]];
    if (visa.days < M.LIMIT) {
      let all = 0;
      M.daySet(full.concat(soFar)).forEach((d) => { if ((visa.from == null || d >= visa.from) && (visa.until == null || d <= visa.until)) all++; });
      facts.push(["Visa days used or planned", `${all} of ${visa.days}`]);
    }
    // The answer after the last trip on the list, repeated here so it is always in view.
    const last = rows.filter((r) => r.after).sort((x, y) => (y.trip ? y.trip.a : y.a) - (x.trip ? x.trip.a : x.a))[0];
    if (last && !bad.length && reversed < 0 && !rows.some((r) => r.waiting)) facts.unshift(...last.facts);
    const meter = el("div", `meter${n > M.LIMIT ? " is-over" : ""}`);
    meter.setAttribute("aria-hidden", "true");
    const bar = el("i");
    bar.style.width = `${Math.min(100, (n / M.LIMIT) * 100)}%`;
    meter.append(bar);
    fill($("facts"), factRows(facts));
    const old = $("facts").parentNode.querySelector(".meter");
    if (old) old.replaceWith(meter); else $("facts").before(meter);
  }

  /* ================= events ================= */

  function changed() { save(); render(); }

  function bindCalculator() {
    $("kind").addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (b) setKind(b.dataset.kind); });
    $("kind").addEventListener("keydown", (e) => {
      if (!/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(e.key)) return;
      e.preventDefault();
      setKind(e.key === "Home" ? "eu" : e.key === "End" ? "us" : state.kind === "eu" ? "us" : "eu");
      $("kind").querySelector('[aria-checked="true"]').focus();
    });
    $("trips").addEventListener("input", (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      state.trips[+e.target.closest(".trip").dataset.i][k] = e.target.value;
      changed();
    });
    $("trips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-remove]");
      if (!b) return;
      const i = +b.closest(".trip").dataset.i;
      state.trips.splice(i, 1);
      if (!state.trips.length) state.trips.push(blankTrip());
      buildTrips();
      changed();
      $(`in${Math.min(i, state.trips.length - 1)}`).focus();
    });
    $("addBtn").addEventListener("click", () => {
      state.trips.push(blankTrip());
      buildTrips();
      changed();
      $(`in${state.trips.length - 1}`).focus();
    });

    $("usUntil").addEventListener("input", (e) => { state.usUntil = e.target.value; changed(); });
    [["visaFrom", "from"], ["visaUntil", "until"], ["visaDays", "days"]].forEach(([id, k]) => {
      $(id).value = state.visa[k];
      $(id).addEventListener("input", (e) => { state.visa[k] = e.target.value; changed(); });
    });

    // Clearing cannot be undone, so the button asks once, in place.
    const clear = $("clearBtn");
    const calm = () => { delete clear.dataset.sure; clear.textContent = "Clear all"; };
    clear.addEventListener("blur", calm);
    clear.addEventListener("click", () => {
      if (!clear.dataset.sure) { clear.dataset.sure = "1"; clear.textContent = "Clear trips and visa?"; clear.focus(); return; }
      calm();
      state.trips = [blankTrip()];
      if (state.kind === "us") state.usUntil = ""; else state.visa = blankVisa();
      fillVisa();
      buildTrips();
      changed();
    });

    // A tab left open past midnight, or a second tab: bring the result up to date.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
    window.addEventListener("storage", (e) => { if (e.key === LS_STAY) { load(); start(); } });
  }

  function fillVisa() {
    ["From", "Until", "Days"].forEach((k) => { $(`visa${k}`).value = state.visa[k.toLowerCase()]; });
    $("usUntil").value = state.usUntil;
  }

  function start() {
    fillVisa();
    paintKind();
    buildTrips();
    render();
  }

  /* ================= menu, font, scroll ================= */

  function bindChrome() {
    const btn = $("menuBtn"), panel = $("menuPanel"), curtain = $("curtain");
    let timer = null;
    const isOpen = () => panel.classList.contains("open");
    function setMenu(open) {
      if (open === isOpen()) return;
      clearTimeout(timer);
      const hadFocus = panel.contains(document.activeElement);
      panel.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("layer-open", open);
      $("main").inert = $("foot").inert = open;
      if (open) {
        panel.inert = false;
        curtain.hidden = false;
        requestAnimationFrame(() => { if (isOpen()) curtain.classList.add("on"); });
      } else {
        curtain.classList.remove("on");
        timer = setTimeout(() => { panel.inert = true; curtain.hidden = true; }, 360);
        if (hadFocus) btn.focus();
      }
    }
    btn.addEventListener("click", () => setMenu(!isOpen()));
    curtain.addEventListener("click", () => setMenu(false));
    panel.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

    const sw = $("dysSwitch");
    const paint = (on) => { document.documentElement.dataset.dyslexic = String(on); sw.setAttribute("aria-checked", String(on)); };
    paint(lsGet(LS_DYS) === "1");
    sw.closest(".set-row").addEventListener("click", () => {
      const on = sw.getAttribute("aria-checked") !== "true";
      paint(on);
      lsSet(LS_DYS, on ? "1" : "0");
    });

    const top = $("toTop");
    top.hidden = false;
    const onScroll = () => {
      $("gnav").classList.toggle("is-scrolled", window.scrollY > 4);
      top.classList.toggle("show", window.scrollY > 700);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    top.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }));
  }

  bindChrome();
  load();
  bindCalculator();
  start();
  $("stay").hidden = $("kind").hidden = false;
})();
