import { addDays, isoDate, isoDateTime } from "./dates";
import { safeFileName, yamlString } from "./logs";

export const DEFAULT_HABIT_COLOR = "#2ea043";

/** A habit is one note. These are its properties, read from the note. */
export interface HabitData {
  name: string;
  active: boolean;
  color: string;
  order: number;
  /** The days it was done, as YYYY-MM-DD. */
  done: Set<string>;
}

/** A hex colour such as #2ea043 or #3a7. Anything else falls back to the default green. */
export function cleanColor(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  const withHash = /^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(s) ? `#${s}` : s;
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(withHash) ? withHash.toLowerCase() : DEFAULT_HABIT_COLOR;
}

/** Reads the days from a note property (a list of YYYY-MM-DD, or one date). Junk is ignored. */
export function parseDone(v: unknown): Set<string> {
  const out = new Set<string>();
  const items = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  for (const x of items) {
    const s = x instanceof Date ? isoDate(x) : String(x ?? "").trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) out.add(s);
  }
  return out;
}

/** Active unless the note says active: false (or no / off / 0). */
export function parseActive(v: unknown): boolean {
  if (typeof v === "string") return !/^(false|no|off|0)$/i.test(v.trim());
  return v === undefined || v === null ? true : Boolean(v);
}

export function parseOrder(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

/** The last n days ending today, oldest first. */
export function windowDays(today: Date, n: number): string[] {
  return Array.from({ length: n }, (_, i) => isoDate(addDays(today, i - (n - 1))));
}

/** The list with the day added, or removed if it was there. Sorted, no repeats. */
export function toggleDay(list: unknown, day: string): string[] {
  const set = parseDone(list);
  if (set.has(day)) set.delete(day); else set.add(day);
  return [...set].sort();
}

/** Days in a row up to today. Not having done it yet today does not break the run. */
export function streakOf(done: Set<string>, today: Date): number {
  let d = today;
  if (!done.has(isoDate(d))) d = addDays(d, -1);
  let n = 0;
  while (done.has(isoDate(d))) { n += 1; d = addDays(d, -1); }
  return n;
}

/** Order by the order property, then by name. */
export function sortHabits<T extends { data: HabitData }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.data.order - b.data.order || a.data.name.localeCompare(b.data.name));
}

/** The text of a new habit note. */
export function buildHabitNote(name: string, order: number, now: Date): { filename: string; content: string } {
  const clean = name.trim().replace(/\s+/g, " ");
  const content = [
    "---",
    `created: ${isoDateTime(now)}`,
    "active: true",
    `color: ${yamlString(DEFAULT_HABIT_COLOR)}`,
    `order: ${order}`,
    "checked: []",
    "---",
    "",
    "## History",
    "",
    HISTORY_BLOCK,
    "",
    "## Progress notes",
    "",
    "",
  ].join("\n");
  return { filename: `${safeFileName(clean) || "Habit"}.md`, content };
}

/** The longest run of days in a row, ever. */
export function bestStreak(done: Set<string>): number {
  const days = [...done].sort();
  let best = 0, run = 0, prev = "";
  for (const d of days) {
    run = prev && isoDate(addDays(new Date(`${prev}T00:00:00`), 1)) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

/** Columns of weeks (Sunday to Saturday), ending with the week of today. A day after today is null. */
export function weekGrid(today: Date, weeks: number): (string | null)[][] {
  const start = addDays(today, -today.getDay() - (weeks - 1) * 7);
  const todayKey = isoDate(today);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const key = isoDate(addDays(start, w * 7 + d));
      return key > todayKey ? null : key;
    }));
}

/** The text that makes a habit note show its whole history. */
export const HISTORY_BLOCK = "```habit-history\n```";
