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
  const state = { trips: [], visa: blankVisa() };

  function load() {
    let saved = null;
    try { saved = JSON.parse(lsGet(LS_STAY)); } catch { /* damaged entry: start empty */ }
    const iso = (v) => (M.toDay(v) == null ? "" : v);
    if (saved && Array.isArray(saved.trips)) {
      state.trips = saved.trips.filter(Boolean).map((t) => ({ in: iso(t.in), out: iso(t.out) })).filter((t) => t.in || t.out);
      sortTrips();
    }
    if (saved && saved.visa) {
      state.visa = { from: iso(saved.visa.from), until: iso(saved.visa.until), days: /^\d{1,2}$/.test(saved.visa.days) ? saved.visa.days : "90" };
    }
    if (!state.trips.length) state.trips.push({ in: "", out: "" });
  }
  function save() { lsSet(LS_STAY, JSON.stringify({ trips: state.trips.filter((t) => t.in || t.out), visa: state.visa })); }
  function sortTrips() { state.trips.sort((x, y) => (x.in || "9") < (y.in || "9") ? -1 : 1); }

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
      const say = (text, bad) => r.lines.push({ text, bad: !!bad });
      if (r.kind === "blank") { say("Add an entry date and an exit date."); return; }
      if (r.kind === "reversed") { say("The exit date is before the entry date.", true); return; }
      if (r.kind === "open") {
        const s = M.longestStay(r.a, full, visa);
        if (s.days) say(`Leave by ${date(r.a + s.days - 1)}, the last safe day. That is ${days(s.days)}. ${stopText(s.stop, visa)}`);
        else { r.problem = noStay(r.a, s.stop, visa); say(r.problem, true); }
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
      }
      if (r.trip.a > openFrom) say("An earlier trip has no exit date, so its days are not counted here yet.");
      const j = rows.findIndex((o) => o !== r && o.kind === "full" && o.trip.a < r.trip.b && r.trip.a < o.trip.b);
      if (j >= 0) say(`Overlaps trip ${j + 1}. Shared days count once.`);
    });
    return { rows, full, open: Number.isFinite(openFrom), now };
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
  function resultBox(tone, title, lines) {
    const box = el("div", `result ${tone}`);
    box.append(el("h3", "", title), ...lines.filter(Boolean).map((t) => el("p", "", t)));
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
          </div>
          <div class="trip-out" id="out-text${i}"></div>
        </div>`;
      li.querySelector('[data-k="in"]').value = t.in;
      li.querySelector('[data-k="out"]').value = t.out;
      return li;
    }));
  }

  function render() {
    const { visa, error, badDays, crossed } = readVisa();
    const res = evaluate(visa);

    const hint = error || (visa.days < M.LIMIT && visa.from == null
      ? "Add the valid from date too. Until then, trips on an earlier visa also count towards these days." : "");
    if ($("visaHint").textContent !== hint) $("visaHint").textContent = hint;
    $("visaDays").setAttribute("aria-invalid", String(badDays));
    $("visaUntil").setAttribute("aria-invalid", String(crossed));

    res.rows.forEach((r, i) => {
      const li = $("trips").children[i];
      fill(li.querySelector(".trip-out"), r.lines.map((l) => el("p", l.bad ? "is-bad" : "", l.text)));
      li.querySelector('[data-k="out"]').setAttribute("aria-invalid", String(r.kind === "reversed"));
    });

    renderVerdict(res, visa);
    renderPlan(res, visa);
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
      const r = rows.find((x) => x.kind === "open");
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
    const meter = el("div", `meter${n > M.LIMIT ? " is-over" : ""}`);
    meter.setAttribute("aria-hidden", "true");
    const bar = el("i");
    bar.style.width = `${Math.min(100, (n / M.LIMIT) * 100)}%`;
    meter.append(bar);
    fill($("facts"), facts.map(([k, v]) => { const d = el("div"); d.append(el("dt", "", k), el("dd", "tnum", v)); return d; }));
    const old = $("facts").parentNode.querySelector(".meter");
    if (old) old.replaceWith(meter); else $("facts").before(meter);
  }

  let planned = null; // the trip the button adds

  /** Plans start after the last trip on the list, or today when that is later. */
  function defaultPlanEntry() {
    const ends = state.trips.map((t) => M.toDay(t.out)).filter((d) => d != null);
    $("planEntry").value = M.toISO(Math.max(today(), ...ends.map((d) => d + 1)));
  }

  function renderPlan({ full, open }, visa) {
    planned = null;
    const start = M.toDay($("planEntry").value);
    const cap = Math.min(M.LIMIT, visa.days);
    const want = wholeNumber($("planDays").value, cap);
    let out;
    if (open) out = [el("p", "hint", "Add an exit date to every trip first. The plan depends on when you leave.")];
    else if (start == null) out = [el("p", "hint", "Choose an entry date.")];
    else {
      const s = M.longestStay(start, full, visa);
      const lines = s.days
        ? [`You can stay until ${date(start + s.days - 1)}. ${stopText(s.stop, visa)}`]
        : [noStay(start, s.stop, visa)];
      if (want == null) lines.push(`Enter a number of days from 1 to ${cap}.`);
      else {
        const at = s.days >= want ? start : M.earliestStart(want, start, full, visa);
        if (at === start) lines.push(`Your ${days(want)} fit. Leave by ${date(start + want - 1)}.`);
        else if (at != null) lines.push(`Your ${days(want)} do not fit on this date. The earliest start is ${date(at)}.`);
        else lines.push(`Your ${days(want)} do not fit before your visa runs out.`);
        if (at != null) planned = { a: at, b: at + want - 1 };
      }
      const fits = planned && planned.a === start;
      out = [resultBox(fits ? "ok" : "", s.days ? `Up to ${days(s.days)}` : "No stay on this date", lines)];
    }
    fill($("plan"), out);
    const btn = $("planAdd");
    btn.hidden = !planned;
    if (planned) btn.textContent = planned.a === start ? "Add this trip" : `Add trip from ${date(planned.a)}`;
  }

  /* ================= events ================= */

  function changed() { save(); render(); }

  function bindCalculator() {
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
      if (!state.trips.length) state.trips.push({ in: "", out: "" });
      buildTrips();
      changed();
      $(`in${Math.min(i, state.trips.length - 1)}`).focus();
    });
    $("addBtn").addEventListener("click", () => {
      state.trips.push({ in: "", out: "" });
      buildTrips();
      changed();
      $(`in${state.trips.length - 1}`).focus();
    });

    [["visaFrom", "from"], ["visaUntil", "until"], ["visaDays", "days"]].forEach(([id, k]) => {
      $(id).value = state.visa[k];
      $(id).addEventListener("input", (e) => { state.visa[k] = e.target.value; changed(); });
    });

    $("planEntry").addEventListener("input", render);
    $("planDays").addEventListener("input", render);
    $("planAdd").addEventListener("click", () => {
      if (!planned) return;
      const t = { in: M.toISO(planned.a), out: M.toISO(planned.b) };
      state.trips = state.trips.filter((x) => x.in || x.out).concat(t);
      sortTrips();
      buildTrips();
      $("planEntry").value = M.toISO(planned.b + 1);
      changed();
      const i = state.trips.indexOf(t);
      $(`in${i}`).focus({ preventScroll: true });
      $("trips").children[i].scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
    });

    // Clearing cannot be undone, so the button asks once, in place.
    const clear = $("clearBtn");
    const calm = () => { delete clear.dataset.sure; clear.textContent = "Clear all"; };
    clear.addEventListener("blur", calm);
    clear.addEventListener("click", () => {
      if (!clear.dataset.sure) { clear.dataset.sure = "1"; clear.textContent = "Clear trips and visa?"; clear.focus(); return; }
      calm();
      state.trips = [{ in: "", out: "" }];
      state.visa = blankVisa();
      ["From", "Until", "Days"].forEach((k) => { $(`visa${k}`).value = state.visa[k.toLowerCase()]; });
      defaultPlanEntry();
      buildTrips();
      changed();
    });

    // A tab left open past midnight, or a second tab: bring the result up to date.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
    window.addEventListener("storage", (e) => { if (e.key === LS_STAY) { load(); start(); } });
  }

  function start() {
    ["From", "Until", "Days"].forEach((k) => { $(`visa${k}`).value = state.visa[k.toLowerCase()]; });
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
  defaultPlanEntry();
  bindCalculator();
  start();
  $("stay").hidden = false;
})();
