import { describe, expect, it } from "vitest";
import { insertCaptureLine, parseDuration, formatDuration } from "../src/parser";
import { parseTaskLine, toggleLine } from "../src/tasks";
import { parseDateToken, isoWeek, friendlyDate } from "../src/dates";
import { isFlagged } from "../src/favorites";
import { cleanColor, parseDone, sortHabits, streakOf, toggleDay, windowDays } from "../src/habits";
import { DEFAULT_LOG_TYPES, buildLogNote, formatRating, hostOf, ratingMaxOf, parseLogTypes, yamlString } from "../src/logs";

// Monday 2 November 2026
const today = new Date(2026, 10, 2, 9, 30);

describe("dates", () => {
  it("parses date words", () => {
    expect(parseDateToken("tomorrow", today)).toBe("2026-11-03");
    expect(parseDateToken("fri", today)).toBe("2026-11-06");
    expect(parseDateToken("mon", today)).toBe("2026-11-09");
    expect(parseDateToken("nextweek", today)).toBe("2026-11-09");
    expect(parseDateToken("+2w", today)).toBe("2026-11-16");
    expect(parseDateToken("2026-12-25", today)).toBe("2026-12-25");
    expect(parseDateToken("banana", today)).toBeNull();
  });
  it("computes week and friendly names", () => {
    expect(isoWeek(today)).toBe(45);
    expect(friendlyDate("2026-11-06", today)).toBe("Fri 6 Nov");
    expect(friendlyDate("2026-10-30", today)).toBe("3 days ago");
  });
});

describe("durations", () => {
  it("reads and writes them", () => {
    expect(parseDuration("1h30m")).toBe(90);
    expect(parseDuration("45")).toBe(45);
    expect(parseDuration("soon")).toBeUndefined();
    expect(formatDuration(90)).toBe("1h30m");
  });
});

describe("tasks", () => {
  it("parses states and ignores non-tasks", () => {
    expect(parseTaskLine("- [x] done thing ✅ 2026-11-01")?.state).toBe("done");
    expect(parseTaskLine("  * [ ] nested #home")?.tags).toEqual(["home"]);
    expect(parseTaskLine("- not a task")).toBeNull();
  });
  it("toggles both ways", () => {
    const done = toggleLine("- [ ] a thing 📅 2026-11-05", today);
    expect(done).toBe("- [x] a thing 📅 2026-11-05 ✅ 2026-11-02");
    expect(toggleLine(done, today)).toBe("- [ ] a thing 📅 2026-11-05");
    expect(toggleLine("- [ ] crlf\r", today)).toBe("- [x] crlf ✅ 2026-11-02\r");
  });
});

describe("log notes", () => {
  const place = DEFAULT_LOG_TYPES.find((t) => t.id === "place")!;
  it("builds frontmatter in a stable order", () => {
    const n = buildLogNote(place, "Pine & Plum", { kind: "Restaurant", area: "Old Town", rating: 9, why: "Handmade pasta: the best", cost: 48, people: ["Ines"], date: "2026-11-02" }, "Order the gnocchi.", { now: today, categoryProperty: "category" });
    expect(n.filename).toBe("Pine & Plum.md");
    expect(n.content).toBe(
      [
        "---", "created: 2026-11-02T09:30:00", "category:", '  - "[[Places]]"',
        "kind: Restaurant", "area: Old Town", "rating: 9", 'why: "Handmade pasta: the best"', "cost: 48",
        "people:", '  - "[[Ines]]"', "date: 2026-11-02", "---", "Order the gnocchi.", "",
      ].join("\n"),
    );
  });
  it("puts the date in front of a journal title, with the mood saved as a property", () => {
    const j = DEFAULT_LOG_TYPES.find((t) => t.id === "journal")!;
    const n = buildLogNote(j, "Quiet Sunday", { mood: "Happy", entry: "Slow morning." }, "", { now: today, categoryProperty: "category" });
    expect(n.filename).toBe("2026-11-02 - Quiet Sunday.md");
    expect(n.content).toContain("mood: Happy");
    expect(n.content).toContain("Slow morning.");
    expect(n.content).not.toContain("## ");
  });
  it("books and TV/Movies rate 1 to 5, and the Movie / TV show choice picks the category", () => {
    const book = DEFAULT_LOG_TYPES.find((t) => t.id === "book")!;
    expect(ratingMaxOf(book)).toBe(5);
    expect(formatRating(4, 5)).toBe("4/5");
    const n = buildLogNote(book, "Dune", { rating: 5, review: "Loved it." }, "", { now: today, categoryProperty: "category" });
    expect(n.content).toContain("rating: 5");
    expect(n.content).toContain("## Review");
    const screen = DEFAULT_LOG_TYPES.find((t) => t.id === "screen")!;
    expect(buildLogNote(screen, "Alien", { kind: "Movie", rating: 4 }, "", { now: today, categoryProperty: "category" }).content).toContain("Movies");
    const show = buildLogNote(screen, "Severance", { kind: "TV show", rating: 5 }, "", { now: today, categoryProperty: "category" }).content;
    expect(show).toContain("Shows");
    expect(show).not.toContain("kind:");
  });
  it("sanitises names and quotes risky yaml", () => {
    expect(buildLogNote(place, "A/B: C?", {}, "", { now: today, categoryProperty: "category" }).filename).toBe("A B C.md");
    expect(yamlString("2026")).toBe('"2026"');
    expect(yamlString("plain")).toBe("plain");
  });
  it("validates user log types", () => {
    expect(parseLogTypes(JSON.stringify(DEFAULT_LOG_TYPES)).types).toHaveLength(DEFAULT_LOG_TYPES.length);
    expect(parseLogTypes("[]").error).toBeTruthy();
    expect(parseLogTypes("nope").error).toMatch(/JSON/);
  });
});

describe("insertCaptureLine", () => {
  it("adds to the bottom", () => {
    expect(insertCaptureLine("- a\n", "- new", "bottom")).toBe("- a\n- new\n");
    expect(insertCaptureLine("", "- new", "bottom")).toBe("- new\n");
  });
  it("adds to the top of a plain note", () => {
    expect(insertCaptureLine("- a\n- b\n", "- new", "top")).toBe("- new\n- a\n- b\n");
    expect(insertCaptureLine("", "- new", "top")).toBe("- new\n");
  });
  it("goes below frontmatter and a leading title", () => {
    const data = "---\ntags: x\n---\n# Random notes\n\n- a\n";
    expect(insertCaptureLine(data, "- new", "top")).toBe("---\ntags: x\n---\n# Random notes\n\n- new\n- a\n");
    expect(insertCaptureLine("---\ntags: x\n---\n- a\n", "- new", "top")).toBe("---\ntags: x\n---\n- new\n- a\n");
  });
  it("does not treat a lower heading as the title", () => {
    expect(insertCaptureLine("## Today\n- a\n", "- new", "top")).toBe("- new\n## Today\n- a\n");
  });
});

describe("favorites", () => {
  it("reads yes-like values", () => {
    expect(isFlagged(true)).toBe(true);
    expect(isFlagged("true")).toBe(true);
    expect(isFlagged("Yes")).toBe(true);
    expect(isFlagged(false)).toBe(false);
    expect(isFlagged(undefined)).toBe(false);
    expect(isFlagged("no")).toBe(false);
  });
});

import { buildReviewNote, weekRange } from "../src/review";
describe("review", () => {
  it("finds the Monday to Sunday week", () => {
    expect(weekRange(today)).toMatchObject({ start: "2026-11-02", end: "2026-11-08", key: "2026-W45" });
    expect(weekRange(today, -1)).toMatchObject({ start: "2026-10-26", end: "2026-11-01", key: "2026-W44" });
    expect(weekRange(new Date(2027, 0, 1)).key).toBe("2026-W53");
  });
  it("builds a review note", () => {
    const r = weekRange(today, -1);
    const n = buildReviewNote(
      r,
      { tasksDone: ["call Sam"], captured: 4, notesCreated: 6, words: 0, logged: [{ name: "Pine & Plum", type: "Restaurant / bar", rating: 9 }], decisions: [], letters: 0 },
      { wentWell: "Shipped the stall sign.", didnt: "", focus: "Prices." },
      { now: today, categoryProperty: "category", category: "Reviews" },
    );
    expect(n.filename).toBe("Weekly review 2026-W44.md");
    expect(n.content).toContain('category:\n  - "[[Reviews]]"');
    expect(n.content).toContain("week: 2026-W44");
    expect(n.content).toContain("- [[Pine & Plum]] (Restaurant / bar, 9/10)");
    expect(n.content).toContain("## What went well\n\nShipped the stall sign.");
  });
});

import { addMonths } from "../src/dates";
import { buildDecisionNote, buildLetterNote, lookBackSection, tallyOutcomes } from "../src/lookback";
describe("look back", () => {
  const opts = { now: today, categoryProperty: "category", category: "Letters" };
  it("adds months safely", () => {
    expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
    expect(addMonths(today, 6)).toEqual(new Date(2027, 4, 2));
  });
  it("builds a letter", () => {
    const n = buildLetterNote("Dear future me.", "2027-05-02", opts);
    expect(n.filename).toBe("Letter to future me 2026-11-02.md");
    expect(n.content).toBe('---\ncreated: 2026-11-02T09:30:00\ncategory:\n  - "[[Letters]]"\ndeliver: 2027-05-02\n---\nDear future me.\n');
    expect(buildLetterNote("x", "2027-05-02", opts, "Letter A").content).toContain('reply-to: "[[Letter A]]"');
  });
  it("builds a decision", () => {
    const n = buildDecisionNote({ title: "Raise stall prices by 10%", decision: "Raise them.", why: "Costs went up.", expect: "", confidence: 7, lookback: "2026-12-02" }, { ...opts, category: "Decisions" });
    expect(n.filename).toBe("Raise stall prices by 10%.md");
    expect(n.content).toContain("status: open");
    expect(n.content).toContain("lookback: 2026-12-02");
    expect(n.content).toContain("confidence: 7");
    expect(n.content).toContain("## The decision\n\nRaise them.");
    expect(n.content).not.toContain("What I expect");
  });
  it("writes the look-back section and tallies", () => {
    expect(lookBackSection("2026-12-02", "Right call", "Sales held.")).toBe("\n## Looking back (2026-12-02)\n\n**Right call.** Sales held.\n");
    expect(tallyOutcomes(["Right call", "Right call", "Mixed"])).toEqual({ counts: { "Right call": 2, Mixed: 1 }, reviewed: 3, right: 2 });
  });
});

import { pickGarden } from "../src/garden";
import { choose } from "../src/choose";
describe("garden", () => {
  const cands = Array.from({ length: 20 }, (_, i) => ({ path: `n${i}.md`, mtime: Date.now() - (i < 10 ? 300 : 5) * 86400000, size: 500 }));
  const base = { nowMs: Date.now(), todayIso: "2026-11-02", days: 120, count: 5, seed: "2026-11-02", snoozed: {} };
  it("picks only old notes, the same ones all day", () => {
    const a = pickGarden(cands, base);
    expect(a).toHaveLength(5);
    expect(a.every((c) => Number(c.path.slice(1, -3)) < 10)).toBe(true);
    expect(pickGarden(cands, base).map((c) => c.path)).toEqual(a.map((c) => c.path));
    expect(pickGarden(cands, { ...base, seed: "2026-11-02#1" }).map((c) => c.path)).not.toEqual(a.map((c) => c.path));
  });
  it("respects snoozes and tiny notes", () => {
    const snoozed = { "n0.md": "never", "n1.md": "2026-12-01", "n2.md": "2026-10-01" };
    const got = pickGarden([...cands, { path: "tiny.md", mtime: 0, size: 20 }], { ...base, count: 50, snoozed }).map((c) => c.path);
    expect(got).not.toContain("n0.md");
    expect(got).not.toContain("n1.md");
    expect(got).toContain("n2.md");
    expect(got).not.toContain("tiny.md");
  });
});
describe("choose for me", () => {
  const items = [
    { name: "Pine & Plum", rating: 9, date: "2026-09-01", facets: { cuisine: ["Italian"] }, path: "a.md" },
    { name: "Pine & Plum", rating: 9, date: "2026-10-01", facets: { cuisine: ["Italian"] }, path: "a2.md" },
    { name: "Noodle Bar", rating: 6, date: "2026-08-01", facets: { cuisine: ["Chinese"] }, path: "b.md" },
    { name: "Grill House", rating: 8, date: "2026-11-01", facets: { cuisine: ["Grill"] }, path: "c.md" },
    { name: "Taco Place", rating: 8, date: "2026-06-01", facets: { cuisine: ["Mexican"] }, path: "d.md" },
  ];
  const o = { source: "favorites" as const, minRating: 8, avoidDays: 7, todayMs: new Date(2026, 10, 2).getTime(), rng: () => 0.1, count: 3 };
  it("suggests well-rated places not visited lately, grouping repeats", () => {
    const r = choose(items, o);
    expect(r.map((x) => x.name).sort()).toEqual(["Pine & Plum", "Taco Place"]);
    expect(r.find((x) => x.name === "Pine & Plum")!.reason).toContain("across 2 logs");
  });
  it("filters by a facet", () => {
    expect(choose(items, { ...o, filterKey: "cuisine", filterValue: "mexican" }).map((x) => x.name)).toEqual(["Taco Place"]);
  });
  it("finds unrated things", () => {
    const r = choose([{ name: "Dune", date: "2026-05-01", status: "Want to read", facets: {}, path: "x.md" }, { name: "Emma", rating: 7, date: "2026-01-01", facets: {}, path: "y.md" }, { name: "Ulysses", date: "2026-01-01", status: "Dropped", facets: {}, path: "z.md" }], { ...o, source: "unrated" });
    expect(r.map((x) => x.name)).toEqual(["Dune"]);
  });
});

import { explore, monthKeys } from "../src/explore";
describe("explore", () => {
  const es = [
    { date: "2026-10-03", rating: 9, cost: 40, split: ["Old Town"] },
    { date: "2026-10-20", rating: 7, cost: 20, split: ["Old Town"] },
    { date: "2026-09-05", rating: 6, cost: 30, split: ["Market Street"] },
    { date: "2025-01-05", rating: 1, split: ["Ancient"] },
  ];
  const months = monthKeys(new Date(2026, 10, 2), 3);
  it("builds month keys", () => expect(months).toEqual(["2026-09", "2026-10", "2026-11"]));
  it("aggregates by split and month, ignoring entries outside the months", () => {
    const r = explore(es, months, "rating");
    expect(r.cells["Old Town"]["2026-10"]).toBe(8);
    expect(r.cells["Old Town"]["2026-09"]).toBeNull();
    expect(r.series).not.toContain("Ancient");
    expect(explore(es, months, "spend").cells["Market Street"]["2026-09"]).toBe(30);
    expect(explore(es, months, "count").overall).toBe(3);
  });
  it("ranks by average rating", () => {
    expect(explore(es, months, "count").ranking.map((x) => x.name)).toEqual(["Old Town", "Market Street"]);
  });
});

import { buildQuickNote } from "../src/notes";
describe("quick note", () => {
  const o = { category: "Clipboard", categoryProperty: "category" };
  it("puts the date first, then a dash, then the title", () => {
    expect(buildQuickNote("Idea: pasta?", "Start.", today, o).filename).toBe("2026-11-02 - Idea pasta.md");
    expect(buildQuickNote("", "x", today, o).filename).toBe("2026-11-02 - Note.md");
  });
  it("files it under the clipboard category", () => {
    expect(buildQuickNote("Idea", "Start.", today, o).content).toBe('---\ncreated: 2026-11-02T09:30:00\ntags:\ncategory:\n  - "[[Clipboard]]"\n---\nStart.\n');
  });
});

import { clockName, clockText, timeAgo } from "../src/dates";
describe("timeAgo", () => {
  const now = new Date(2026, 10, 14, 15, 0);
  it("describes how long ago", () => {
    expect(timeAgo(now.getTime() - 20000, now)).toBe("just now");
    expect(timeAgo(now.getTime() - 5 * 60000, now)).toBe("5 min ago");
    expect(timeAgo(new Date(2026, 10, 14, 12, 0).getTime(), now)).toBe("3 hours ago");
    expect(timeAgo(new Date(2026, 10, 13, 20, 0).getTime(), now)).toBe("Yesterday");
    expect(timeAgo(new Date(2026, 10, 10, 9, 0).getTime(), now)).toBe("4 days ago");
  });
});

import { buildQuickThought, categoryChoices } from "../src/notes";
describe("quick thought", () => {
  it("is named with the date and time to the minute and filed under its category", () => {
    const n = buildQuickThought("Call the dentist.", new Date(2026, 10, 17, 14, 5), { category: "Quick Thought", categoryProperty: "category" });
    expect(n.filename).toBe("2026-11-17 2.05 PM.md");
    expect(n.content).toBe('---\ncreated: 2026-11-17T14:05:00\ntags:\ncategory:\n  - "[[Quick Thought]]"\n---\nCall the dentist.\n');
  });
});

describe("12-hour time", () => {
  it("formats file-name and text times", () => {
    expect(clockName(new Date(2026, 10, 17, 14, 5))).toBe("2.05 PM");
    expect(clockName(new Date(2026, 10, 17, 0, 7))).toBe("12.07 AM");
    expect(clockName(new Date(2026, 10, 17, 12, 0))).toBe("12.00 PM");
    expect(clockText(new Date(2026, 10, 17, 9, 30))).toBe("9:30 AM");
  });
});

import { onThisDay } from "../src/onthisday";
describe("on this day", () => {
  const t = new Date(2026, 10, 19, 9, 0);
  const at = (y: number, m: number, d: number) => new Date(y, m, d, 12, 0).getTime();
  it("finds files created or modified on this month and day in earlier years", () => {
    const hits = onThisDay(
      [
        { path: "a.md", created: at(2024, 10, 19), modified: at(2025, 10, 19) },
        { path: "b.md", created: at(2025, 10, 19), modified: at(2025, 10, 19) },
        { path: "c.md", created: at(2025, 10, 18), modified: at(2025, 10, 20) },
        { path: "today.md", created: at(2026, 10, 19), modified: at(2026, 10, 19) },
      ],
      t,
    );
    expect(hits).toEqual([
      { path: "a.md", year: 2025, kind: "modified" },
      { path: "b.md", year: 2025, kind: "both" },
      { path: "a.md", year: 2024, kind: "created" },
    ]);
  });
});

describe("new note category buttons", () => {
  it("keeps the order, drops duplicates and always includes the clipboard category", () => {
    expect(categoryChoices(["Work", "Journal", "Clipboard"], "Clipboard")).toEqual(["Work", "Journal", "Clipboard"]);
    expect(categoryChoices(["Work", "work", " Journal "], "Inbox")).toEqual(["Work", "Journal", "Inbox"]);
  });
});

import { parseQueueInput, STATUSES, applyStatus, bodyOf, buildQueueNote, hashText, inFolder, normalizeStatus, parseEffort, replaceBody, sortQueue, withoutModified, dateMs } from "../src/queue";
describe("queue", () => {
  const now = new Date(2026, 11, 2, 14, 30, 0);
  it("has the six statuses in order and reads them forgivingly", () => {
    expect(STATUSES).toEqual(["Inbox", "Today", "Upcoming", "Someday", "Anyday", "Completed"]);
    expect(normalizeStatus("today")).toBe("Today");
    expect(normalizeStatus(" COMPLETED ")).toBe("Completed");
    expect(normalizeStatus(undefined)).toBe("Inbox");
    expect(normalizeStatus("whatever")).toBe("Inbox");
  });
  it("reads effort as 1 to 5 only", () => {
    expect([parseEffort(3), parseEffort("5"), parseEffort(0), parseEffort(6), parseEffort(2.5), parseEffort(null), parseEffort("x")]).toEqual([3, 5, undefined, undefined, undefined, undefined, undefined]);
  });
  it("reads dates", () => {
    expect(dateMs("2026-12-02T14:30:00")).toBe(new Date(2026, 11, 2, 14, 30).getTime());
    expect(dateMs("")).toBeUndefined();
    expect(dateMs("nope")).toBeUndefined();
  });
  it("builds a note with the five properties and the body", () => {
    const n = buildQueueNote({ title: "Call: the dentist?", status: "Inbox", body: "Ask about the crown." }, now);
    expect(n.filename).toBe("Call the dentist.md");
    expect(n.content).toBe("---\ncreated: 2026-12-02T14:30:00\nmodified: 2026-12-02T14:30:00\nstatus: Inbox\neffort:\ncompleted:\n---\nAsk about the crown.\n");
    const done = buildQueueNote({ title: "x", status: "Completed", effort: 3 }, now).content;
    expect(done).toContain("effort: 3");
    expect(done).toContain("completed: 2026-12-02T14:30:00");
    expect(buildQueueNote({ title: "///", status: "Inbox" }, now).filename).toBe("Untitled.md");
  });
  it("sets and clears the completed date with the status", () => {
    const fm: Record<string, unknown> = { status: "Inbox", completed: null, modified: "old" };
    applyStatus(fm, "Completed", now);
    expect(fm).toMatchObject({ status: "Completed", completed: "2026-12-02T14:30:00", modified: "2026-12-02T14:30:00" });
    const later = new Date(2026, 11, 3, 9, 0, 0);
    applyStatus(fm, "Completed", later); // already completed: keeps its date
    expect(fm["completed"]).toBe("2026-12-02T14:30:00");
    applyStatus(fm, "Today", later);
    expect(fm).toMatchObject({ status: "Today", completed: null, modified: "2026-12-03T09:00:00" });
  });
  it("sorts newest first, and the Completed list by when it was completed", () => {
    const mk = (title: string, created: number, completed?: number) => ({ title, status: "Inbox" as const, created, modified: created, completed });
    const items = [mk("old", 1, 30), mk("new", 5, 10), mk("mid", 3, 20)];
    expect(sortQueue(items, "Inbox").map((i) => i.title)).toEqual(["new", "mid", "old"]);
    expect(sortQueue(items, "Completed").map((i) => i.title)).toEqual(["old", "mid", "new"]);
  });
  it("replaces the body and keeps the frontmatter byte for byte", () => {
    const data = "---\ncreated: x\nstatus: Inbox\n---\nold body\n![[Pasted image 1.png]]\n";
    expect(bodyOf(data)).toBe("old body\n![[Pasted image 1.png]]\n");
    expect(replaceBody(data, "new body\n\n")).toBe("---\ncreated: x\nstatus: Inbox\n---\nnew body\n");
    expect(replaceBody(data, "")).toBe("---\ncreated: x\nstatus: Inbox\n---\n");
    expect(replaceBody("no frontmatter", "hi")).toBe("hi\n");
  });
  it("tells a real edit from the plugin stamping the modified date", () => {
    const a = "---\ncreated: x\nmodified: 1\nstatus: Inbox\n---\nbody\n";
    const b = "---\ncreated: x\nmodified: 2\nstatus: Inbox\n---\nbody\n";
    expect(hashText(withoutModified(a))).toBe(hashText(withoutModified(b)));
    expect(hashText(withoutModified(a))).not.toBe(hashText(withoutModified(a.replace("body", "body!"))));
    expect(hashText(withoutModified(a))).not.toBe(hashText(withoutModified(a.replace("Inbox", "Today"))));
  });
  it("knows what is inside the Queue folder", () => {
    expect(inFolder("Queue/a.md", "Queue")).toBe(true);
    expect(inFolder("Queue/sub/a.md", "Queue/")).toBe(true);
    expect(inFolder("Queue2/a.md", "Queue")).toBe(false);
    expect(inFolder("a.md", "")).toBe(false);
  });
});

import { addTodaySection, buildDaySection, dayHeading, ordinal, topHeading } from "../src/dailylog";
describe("running daily log", () => {
  it("writes dates the way the log does", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24, 30, 31].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "24th", "30th", "31st"]);
    expect(dayHeading(new Date(2026, 11, 2))).toBe("Wednesday, December 2nd 2026");
    expect(dayHeading(new Date(2026, 9, 17))).toBe("Saturday, October 17th 2026");
  });

  // The two newest days in the real log, untouched, copied byte for byte.
  const REAL = [
    "", "# **Wednesday, December 2nd 2026**", "", "", "", "> [!meta]+ Notes touched this day", "> ```dataview",
    '> List FROM "" WHERE file.mday = date("2026-12-02") AND file.path != this.file.path SORT file.mtime asc', "> ```", "", "", "---", "---", "---", "", "", "",
  ].join("\n");

  it("builds a day exactly like the ones already in the log", () => {
    expect(buildDaySection(new Date(2026, 11, 2))).toBe(REAL);
  });

  it("puts the new day on top, with the same spacing between days as the log has", () => {
    const old = buildDaySection(new Date(2026, 10, 2));
    const r = addTodaySection(old, new Date(2026, 11, 2));
    expect(r.added).toBe(true);
    expect(r.text).toBe(REAL + old);
    // Three blank lines between the dividers and the next heading, as in the real file.
    expect(r.text).toContain("---\n---\n---\n\n\n\n# **Monday, November 2nd 2026**");
    expect(r.text.split("\n")[r.line]).toBe("# **Wednesday, December 2nd 2026**");
  });

  it("does nothing when the top day already is today, and never adds a second one", () => {
    const first = addTodaySection(buildDaySection(new Date(2026, 10, 2)), new Date(2026, 11, 2));
    const again = addTodaySection(first.text, new Date(2026, 11, 2));
    expect(again).toMatchObject({ added: false, text: first.text });
    expect(again.text.split("\n")[again.line]).toBe("# **Wednesday, December 2nd 2026**");
  });

  it("adds a new day when the top one is from an earlier day, even if today is further down", () => {
    const data = buildDaySection(new Date(2026, 10, 2)) + buildDaySection(new Date(2026, 11, 2));
    expect(addTodaySection(data, new Date(2026, 11, 2)).added).toBe(true);
  });

  it("reads the top day with or without the bold of the older layout", () => {
    expect(topHeading("# **Friday, January 9th 2026**\nx")?.text).toBe("Friday, January 9th 2026");
    expect(topHeading("\n\n# Friday, January 9th 2026\nx")).toEqual({ text: "Friday, January 9th 2026", line: 2 });
    expect(topHeading("# Running Daily Log\nnotes")).toBeUndefined();
    expect(topHeading("")).toBeUndefined();
  });

  it("handles an empty note, a title above the days, and frontmatter", () => {
    const day = new Date(2027, 0, 3);
    expect(addTodaySection("", day).text).toBe(buildDaySection(day));
    // Frontmatter stays first.
    const fm = "---\ntags: log\n---\n";
    const r = addTodaySection(fm, day);
    expect(r.text.startsWith(fm + "\n# **Sunday, January 3rd 2027**")).toBe(true);
    expect(r.text.split("\n")[r.line]).toBe("# **Sunday, January 3rd 2027**");
    // A day below the frontmatter is found as the top day.
    expect(addTodaySection(r.text, day).added).toBe(false);
  });
});

describe("effort in the add box", () => {
  it("takes !1 to !5 out of the title and uses it as the effort", () => {
    expect(parseQueueInput("Continue with downsizing !5")).toEqual({ title: "Continue with downsizing", effort: 5 });
    expect(parseQueueInput("!2 Call Sam")).toEqual({ title: "Call Sam", effort: 2 });
    expect(parseQueueInput("Fix the  !3  gutter")).toEqual({ title: "Fix the gutter", effort: 3 });
    expect(parseQueueInput("  Plan the trip  ")).toEqual({ title: "Plan the trip", effort: undefined });
  });
  it("leaves anything that is not a clear effort alone", () => {
    expect(parseQueueInput("Wow!5")).toEqual({ title: "Wow!5", effort: undefined });
    expect(parseQueueInput("Great job!")).toEqual({ title: "Great job!", effort: undefined });
    expect(parseQueueInput("Version !6")).toEqual({ title: "Version !6", effort: undefined });
    expect(parseQueueInput("Rate it !0")).toEqual({ title: "Rate it !0", effort: undefined });
    expect(parseQueueInput("Step !12 next")).toEqual({ title: "Step !12 next", effort: undefined });
  });
  it("only the first effort counts", () => {
    expect(parseQueueInput("Mix !2 and !4")).toEqual({ title: "Mix and !4", effort: 2 });
  });
  it("an effort with no title leaves an empty title", () => {
    expect(parseQueueInput("!5")).toEqual({ title: "", effort: 5 });
  });
});

import { continueList, indentLine, outdentLine, toggleBullets, toggleNumbered, transformSelectedLines, isListLine } from "../src/lists";
describe("lists in the recipe form", () => {
  it("makes bullets, and takes them off again", () => {
    expect(toggleBullets(["flour", "2 eggs", "", "milk"])).toEqual(["- flour", "- 2 eggs", "", "- milk"]);
    expect(toggleBullets(["- flour", "- 2 eggs"])).toEqual(["flour", "2 eggs"]);
    expect(toggleBullets(["- flour", "eggs"])).toEqual(["- flour", "- eggs"]); // mixed: finish the list
    expect(toggleBullets(["1. mix", "2. bake"])).toEqual(["- mix", "- bake"]); // numbers become bullets
    expect(toggleBullets(["\tnested"])).toEqual(["\t- nested"]); // indent kept
  });
  it("makes numbered lists, counting per level, and takes them off again", () => {
    expect(toggleNumbered(["mix", "bake", "", "cool"])).toEqual(["1. mix", "2. bake", "", "3. cool"]);
    expect(toggleNumbered(["1. mix", "2. bake"])).toEqual(["mix", "bake"]);
    expect(toggleNumbered(["- mix", "- bake"])).toEqual(["1. mix", "2. bake"]);
    expect(toggleNumbered(["mix", "\tsift", "\tfold", "bake"])).toEqual(["1. mix", "\t1. sift", "\t2. fold", "2. bake"]);
  });
  it("keeps a list going on Enter", () => {
    expect(continueList("- flour", 7, 7)).toEqual({ value: "- flour\n- ", start: 10, end: 10 });
    expect(continueList("1. mix", 6, 6)).toEqual({ value: "1. mix\n2. ", start: 10, end: 10 });
    expect(continueList("\t- sifted", 9, 9)).toEqual({ value: "\t- sifted\n\t- ", start: 13, end: 13 });
    expect(continueList("* star", 6, 6)!.value).toBe("* star\n* ");
    // In the middle of the text: the rest moves to the new item.
    expect(continueList("- flour and sugar", 7, 7)).toEqual({ value: "- flour\n-  and sugar", start: 10, end: 10 });
  });
  it("renumbers the items below when one is added in the middle", () => {
    const r = continueList("1. a\n2. b\n3. c", 4, 4)!;
    expect(r.value).toBe("1. a\n2. \n3. b\n4. c");
    expect(r.start).toBe(r.value.indexOf("2. ") + 3);
  });
  it("ends the list on an empty item, or moves out a level", () => {
    expect(continueList("- flour\n- ", 10, 10)).toEqual({ value: "- flour\n", start: 8, end: 8 });
    expect(continueList("1. a\n2. ", 8, 8)!.value).toBe("1. a\n");
    expect(continueList("- a\n\t- ", 7, 7)).toEqual({ value: "- a\n- ", start: 6, end: 6 });
  });
  it("leaves Enter alone when it is not a list, or text is selected, or the cursor is before the marker", () => {
    expect(continueList("plain line", 10, 10)).toBeNull();
    expect(continueList("- flour", 2, 5)).toBeNull();
    expect(continueList("- flour", 1, 1)).toBeNull();
  });
  it("indents and outdents", () => {
    expect(indentLine("- a")).toBe("\t- a");
    expect(outdentLine("\t- a")).toBe("- a");
    expect(outdentLine("  - a")).toBe("- a");
    expect(outdentLine("- a")).toBe("- a");
    expect(isListLine("  3) x")).toBe(true);
    expect(isListLine("not a list")).toBe(false);
  });
  it("applies a change to just the selected lines and keeps them selected", () => {
    const v = "intro\nflour\neggs\noutro";
    const r = transformSelectedLines(v, 7, 14, toggleBullets);
    expect(r.value).toBe("intro\n- flour\n- eggs\noutro");
    expect(r.value.slice(r.start, r.end)).toBe("- flour\n- eggs");
    // A cursor with no selection acts on its own line.
    expect(transformSelectedLines("a\nb\nc", 2, 2, toggleNumbered).value).toBe("a\n1. b\nc");
  });
});

describe("cookbook note", () => {
  const cookbook = DEFAULT_LOG_TYPES.find((t) => t.id === "cooked")!;
  const opts = { now: today, categoryProperty: "category" };
  it("is the Cookbook, filed under Recipes, asking for a name, a link, ingredients and instructions", () => {
    expect(cookbook).toMatchObject({ label: "Cookbook", category: "Recipes", nameLabel: "Recipe name" });
    expect(cookbook.fields.map((f) => [f.key, f.kind])).toEqual([["source", "text"], ["notes", "richtext"], ["ingredients", "richtext"], ["instructions", "richtext"]]);
  });
  it("saves the link as a property and the lists in the note body under headings", () => {
    const n = buildLogNote(cookbook, "Pasta alla Vittorio", { source: "https://www.instagram.com/p/abc123/", ingredients: "- 200g pasta\n- 2 eggs", instructions: "1. Boil the pasta\n2. Mix with eggs" }, "", opts);
    expect(n.filename).toBe("Pasta alla Vittorio.md");
    expect(n.content).toBe(
      [
        "---", "created: 2026-11-02T09:30:00", "category:", '  - "[[Recipes]]"', "source: https://www.instagram.com/p/abc123/", "---",
        "## Ingredients", "", "- 200g pasta", "- 2 eggs", "", "## Instructions", "", "1. Boil the pasta", "2. Mix with eggs", "",
      ].join("\n"),
    );
  });
  it("puts Notes above the ingredients and instructions in the note itself", () => {
    const n = buildLogNote(cookbook, "Pasta", { notes: "Best with **fresh** basil.\n\n- double the garlic", ingredients: "- pasta", instructions: "1. boil" }, "", opts);
    expect(n.content).toBe(
      ["---", "created: 2026-11-02T09:30:00", "category:", '  - "[[Recipes]]"', "---", "## Notes", "", "Best with **fresh** basil.", "", "- double the garlic", "", "## Ingredients", "", "- pasta", "", "## Instructions", "", "1. boil", ""].join("\n"),
    );
    // Just notes, nothing else: still fine.
    expect(buildLogNote(cookbook, "Only notes", { notes: "A thought." }, "", opts).content).toContain("---\n## Notes\n\nA thought.\n");
  });
  it("leaves out sections and properties that are empty", () => {
    const n = buildLogNote(cookbook, "Toast", { source: "", ingredients: "   ", instructions: "Toast the bread." }, "", opts);
    expect(n.content).toBe('---\ncreated: 2026-11-02T09:30:00\ncategory:\n  - "[[Recipes]]"\n---\n## Instructions\n\nToast the bread.\n');
    expect(buildLogNote(cookbook, "Empty", {}, "", opts).content).toBe('---\ncreated: 2026-11-02T09:30:00\ncategory:\n  - "[[Recipes]]"\n---\n');
  });
  it("a rich field can use its label as the heading, and extra body text goes after the sections", () => {
    const t = { id: "x", label: "X", icon: "x", category: "Xs", nameLabel: "N", fields: [{ key: "notes", label: "Notes", kind: "richtext" as const }] };
    expect(buildLogNote(t, "A", { notes: "hello" }, "tail", opts).content).toContain("## Notes\n\nhello\n\ntail\n");
    expect(parseLogTypes(JSON.stringify([t])).types).toHaveLength(1); // the new field kind is accepted
  });
  it("shows a link as its site", () => {
    expect(hostOf("https://www.instagram.com/p/abc/?hl=en")).toBe("instagram.com");
    expect(hostOf("http://norecipes.example.org/a#b")).toBe("norecipes.example.org");
    expect(hostOf("Nonna's notebook")).toBe("Nonna's notebook");
  });
});

describe("habits", () => {
  const today = new Date(2026, 11, 14);
  it("shows the last days ending today", () => {
    const w = windowDays(today, 3);
    expect(w).toEqual(["2026-12-12", "2026-12-13", "2026-12-14"]);
  });
  it("toggles a day on and off, sorted, no repeats", () => {
    expect(toggleDay(["2026-12-14"], "2026-12-13")).toEqual(["2026-12-13", "2026-12-14"]);
    expect(toggleDay(["2026-12-13", "2026-12-14"], "2026-12-14")).toEqual(["2026-12-13"]);
    expect(toggleDay(undefined, "2026-12-14")).toEqual(["2026-12-14"]);
  });
  it("reads days and colours leniently", () => {
    expect([...parseDone(["2026-12-14", "junk", "2026-12-13T08:00"])].sort()).toEqual(["2026-12-13", "2026-12-14"]);
    expect(cleanColor("#FF8800")).toBe("#ff8800");
    expect(cleanColor("3a7")).toBe("#3a7");
    expect(cleanColor("red")).toBe("#2ea043");
  });
  it("counts a streak, and today not done yet does not break it", () => {
    expect(streakOf(new Set(["2026-12-12", "2026-12-13"]), today)).toBe(2);
    expect(streakOf(new Set(["2026-12-12", "2026-12-13", "2026-12-14"]), today)).toBe(3);
    expect(streakOf(new Set(["2026-12-10"]), today)).toBe(0);
  });
  it("sorts by order, then name", () => {
    const mk = (name: string, order: number) => ({ data: { name, order, active: true, color: "", done: new Set<string>() } });
    expect(sortHabits([mk("b", 2), mk("a", 2), mk("c", 1)]).map((h) => h.data.name)).toEqual(["c", "a", "b"]);
  });
});
