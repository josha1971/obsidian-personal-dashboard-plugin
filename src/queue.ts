import { isoDateTime } from "./dates";
import { safeFileName } from "./logs";
import { buildNoteText, raw } from "./notes";

/** The six places a Queue item can be. */
export const STATUSES = ["Inbox", "Today", "Upcoming", "Someday", "Anyday", "Completed"] as const;
export type Status = (typeof STATUSES)[number];

export const EFFORT_LABELS: Record<number, string> = { 1: "1 - easiest", 2: "2", 3: "3", 4: "4", 5: "5 - hardest" };

/** Reads a status property. Anything missing or unknown counts as Inbox. */
export function normalizeStatus(v: unknown): Status {
  const s = String(v ?? "").trim().toLowerCase();
  return STATUSES.find((x) => x.toLowerCase() === s) ?? "Inbox";
}

/** 1 to 5, or undefined. */
export function parseEffort(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : undefined;
}

/** A frontmatter date or date-time as milliseconds, or undefined. */
export function dateMs(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const ms = Date.parse(String(v));
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * Reads what was typed in an "Add to Queue" box. A standalone `!1` to `!5` is taken out of the
 * title and becomes the effort: "Continue with downsizing !5" is the title "Continue with
 * downsizing" with effort 5. Only the first one counts. Anything else with a ! is left alone
 * (Wow!5, !6, Great job!).
 */
export function parseQueueInput(text: string): { title: string; effort?: number } {
  let effort: number | undefined;
  const title = text
    .replace(/(^|\s)!([1-5])(?=\s|$)/, (_m, lead: string, n: string) => {
      effort = Number(n);
      return lead;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { title, effort };
}

export interface QueueBits {
  title: string;
  status: Status;
  effort?: number;
  /** ms */
  created: number;
  modified: number;
  completed?: number;
}

/**
 * Sorting for a status list: newest first. The Completed list goes by when they were
 * completed, so the latest finished item is on top.
 */
export function sortQueue<T extends QueueBits>(items: T[], status: Status): T[] {
  const key = (i: T) => (status === "Completed" ? i.completed ?? i.modified : i.created);
  return [...items].sort((a, b) => key(b) - key(a) || a.title.localeCompare(b.title));
}

export interface NewItem {
  title: string;
  body?: string;
  status: Status;
  effort?: number;
}

/**
 * A new Queue item as a note. The properties are created, modified, status, effort and
 * completed (the last two stay empty until they are used). The body is the note's body.
 */
export function buildQueueNote(item: NewItem, now: Date): { filename: string; content: string } {
  const stamp = isoDateTime(now);
  const content = buildNoteText(
    [
      ["created", raw(stamp)],
      ["modified", raw(stamp)],
      ["status", item.status],
      ["effort", item.effort === undefined ? raw("") : item.effort],
      ["completed", item.status === "Completed" ? raw(stamp) : raw("")],
    ],
    item.body ?? "",
  );
  return { filename: `${safeFileName(item.title) || "Untitled"}.md`, content };
}

/** Sets the status on a frontmatter object. Completed always gets a completed date; leaving Completed clears it. */
export function applyStatus(fm: Record<string, unknown>, status: Status, now: Date): void {
  const wasCompleted = normalizeStatus(fm["status"]) === "Completed" && fm["status"] !== undefined;
  fm["status"] = status;
  if (status === "Completed") {
    if (!wasCompleted || !fm["completed"]) fm["completed"] = isoDateTime(now);
  } else {
    fm["completed"] = null;
  }
  fm["modified"] = isoDateTime(now);
}

const FM = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** The text after the frontmatter. */
export function bodyOf(data: string): string {
  const m = FM.exec(data);
  return m ? data.slice(m[0].length) : data;
}

/** The same note with a new body. The frontmatter is left exactly as it was. */
export function replaceBody(data: string, body: string): string {
  const m = FM.exec(data);
  const head = m ? m[0] : "";
  const clean = body.replace(/\s+$/, "");
  return head + (clean ? clean + "\n" : "");
}

/**
 * The note's text with the `modified` line removed from its frontmatter. Two versions of a note
 * that differ only in `modified` compare equal, which is how a real edit is told from the plugin
 * stamping the date itself.
 */
export function withoutModified(data: string): string {
  const m = FM.exec(data);
  if (!m) return data;
  const head = m[0].replace(/^modified:.*\r?\n/m, "");
  return head + data.slice(m[0].length);
}

export function hashText(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

/** True when this path is inside the Queue folder (and not the folder itself). */
export function inFolder(path: string, folder: string): boolean {
  const f = folder.replace(/^\/+|\/+$/g, "");
  return !!f && path.startsWith(f + "/");
}
