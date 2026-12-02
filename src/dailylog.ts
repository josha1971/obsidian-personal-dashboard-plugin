import { isoDate } from "./dates";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st, 22nd, 23rd. */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/** "Wednesday, December 2nd 2026" */
export function dayHeading(d: Date): string {
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${ordinal(d.getDate())} ${d.getFullYear()}`;
}

/**
 * One new day for the running daily log, laid out the same way as the days already in it:
 * a bold date heading, three blank lines to write in, a "Notes touched this day" callout,
 * and three dividers. It starts with a blank line and ends with two, so the day above it
 * (which starts with its own blank line) ends up three blank lines below the dividers.
 */
export function buildDaySection(d: Date): string {
  return [
    "",
    `# **${dayHeading(d)}**`,
    "",
    "",
    "",
    "> [!meta]+ Notes touched this day",
    "> ```dataview",
    `> List FROM "" WHERE file.mday = date("${isoDate(d)}") AND file.path != this.file.path SORT file.mtime asc`,
    "> ```",
    "",
    "",
    "---",
    "---",
    "---",
    "",
    "",
    "",
  ].join("\n");
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
// A day heading, with the bold of the newer layout or without it like the older days.
const DAY_HEADING = /^#[ \t]+\**((?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Za-z]+ \d{1,2}(?:st|nd|rd|th) \d{4})\**[ \t]*$/m;

/** The text of the first (top-most) day heading in the note, after any frontmatter. */
export function topHeading(data: string): { text: string; line: number } | undefined {
  const fm = FRONTMATTER.exec(data);
  const offset = fm ? fm[0].length : 0;
  const m = DAY_HEADING.exec(data.slice(offset));
  if (!m) return undefined;
  const before = data.slice(0, offset + m.index);
  return { text: m[1], line: before.split("\n").length - 1 };
}

export interface TodayResult {
  /** The note's new text (unchanged when nothing was added). */
  text: string;
  added: boolean;
  /** 0-based line of today's heading, to open the note there. */
  line: number;
  /** What was inserted, so it can be taken out again. */
  section: string;
}

/** Adds a section for `today` at the very top, unless the top-most day already is today. */
export function addTodaySection(data: string, today: Date): TodayResult {
  const want = dayHeading(today);
  const top = topHeading(data);
  if (top && top.text.toLowerCase() === want.toLowerCase()) return { text: data, added: false, line: top.line, section: "" };

  const section = buildDaySection(today);
  const fm = FRONTMATTER.exec(data);
  const head = fm ? fm[0] : "";
  const text = head + section + data.slice(head.length);
  const line = head.split("\n").length - 1 + 1; // the section starts with a blank line, then the heading
  return { text, added: true, line, section };
}
