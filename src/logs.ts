import { clockName, isoDate, isoDateTime } from "./dates";

/**
 * "richtext" is a box for lists and longer writing (bullets, numbered steps). It is saved in the
 * note body under a heading, not as a property.
 */
export type FieldKind = "text" | "longtext" | "richtext" | "number" | "rating" | "date" | "choice" | "multi";

export interface LogField {
  key: string;
  label: string;
  kind: FieldKind;
  /** Fixed choices for "choice" fields. */
  options?: string[];
  /** Offer values already used in earlier logs of this type as one-tap chips. */
  suggest?: boolean;
  hint?: string;
  /** Save values as [[links]] (for "multi" and "text"). */
  link?: boolean;
  /** Only show this field once the named field has a value (used for "why"). */
  showIf?: string;
  /** For "richtext": the heading the text is saved under in the note, e.g. "Ingredients". Defaults to the label. An empty heading saves the text with no heading at all. */
  heading?: string;
  placeholder?: string;
  /** For "rating": the top of the scale (the buttons run 1 to this). Defaults to 10. */
  max?: number;
  /** For "choice": take the choices from a list in the plugin settings (e.g. the moods), so they can be changed there. */
  optionsFrom?: "moods";
  /** For "choice": the choice that is selected to start with. A field with a default always has one chosen. */
  default?: string;
  /** For "choice": picking a choice also picks the note's category. The choice itself is not saved as a property. */
  categoryMap?: Record<string, string>;
}

export interface LogType {
  id: string;
  label: string;
  /** Lucide icon name. */
  icon: string;
  /** Name of the category note this log belongs to, e.g. "Books" saves category: [[Books]]. */
  category: string;
  /** Other categories whose notes also count as this type (e.g. Shows for TV/Movies). */
  categories?: string[];
  nameLabel: string;
  /**
   * "timestamp" adds the date and time after the title you type ("Idea 2026-11-02 2.32 PM"). The title is optional.
   * "datePrefix" puts the date in front ("2026-11-02 - Idea"). The title is optional.
   */
  titleMode?: "name" | "timestamp" | "datePrefix";
  titlePrefix?: string;
  tags?: string[];
  fields: LogField[];
  bodyLabel?: string;
  bodyRequired?: boolean;
}

export type LogValue = string | number | string[] | undefined;
export type LogValues = Record<string, LogValue>;

export interface BuiltNote {
  filename: string;
  content: string;
}

const WHEN: LogField = { key: "date", label: "When", kind: "date" };
const RATING: LogField = { key: "rating", label: "Rating", kind: "rating" };
const WHY: LogField = { key: "why", label: "Why", kind: "text", showIf: "rating", hint: "One line on the score" };
const WITH: LogField = { key: "people", label: "With", kind: "multi", suggest: true, link: true };

export const DEFAULT_LOG_TYPES: LogType[] = [
  {
    id: "book", label: "Book", icon: "book-open", category: "Books", nameLabel: "Book title",
    fields: [
      { key: "rating", label: "Rating", kind: "rating", max: 5 },
      { key: "review", label: "Review", kind: "richtext", heading: "Review", placeholder: "What did you think?" },
    ],
  },
  {
    id: "screen", label: "TV/Movies", icon: "tv", category: "Movies", categories: ["Shows"], nameLabel: "Title",
    fields: [
      { key: "kind", label: "Kind", kind: "choice", options: ["Movie", "TV show"], default: "Movie", categoryMap: { Movie: "Movies", "TV show": "Shows" } },
      { key: "rating", label: "Rating", kind: "rating", max: 5 },
      { key: "review", label: "Review", kind: "richtext", heading: "Review", placeholder: "What did you think?" },
    ],
  },
  {
    id: "music", label: "Music", icon: "music", category: "Albums", nameLabel: "Title",
    fields: [
      { key: "artist", label: "Artist", kind: "text", suggest: true },
      { key: "kind", label: "Kind", kind: "choice", options: ["Album", "Song", "Playlist", "Live"] },
      RATING, WHY, WHEN,
    ],
    bodyLabel: "Thoughts",
  },
  {
    id: "place", label: "Restaurant / bar", icon: "utensils", category: "Places", nameLabel: "Name",
    fields: [
      { key: "kind", label: "Kind", kind: "choice", options: ["Restaurant", "Bar", "Cafe", "Takeaway"], suggest: true },
      { key: "area", label: "Area", kind: "text", suggest: true },
      { key: "cuisine", label: "Cuisine", kind: "text", suggest: true },
      RATING, WHY,
      { key: "cost", label: "Cost", kind: "number" },
      WITH, WHEN,
    ],
    bodyLabel: "What to order next time",
  },
  {
    id: "cooked", label: "Cookbook", icon: "book-marked", category: "Recipes", nameLabel: "Recipe name",
    fields: [
      { key: "source", label: "Source link", kind: "text", placeholder: "https://...", hint: "Optional. Paste a link, like an Instagram post or a website" },
      { key: "notes", label: "Notes", kind: "richtext", heading: "Notes", placeholder: "Anything worth remembering: tips, where it came from, what to change next time." },
      { key: "ingredients", label: "Ingredients", kind: "richtext", heading: "Ingredients", placeholder: "One per line. Use the Bullets button for a list." },
      { key: "instructions", label: "Instructions", kind: "richtext", heading: "Instructions", placeholder: "One step per line. Use the Numbered button for steps." },
    ],
  },
  {
    id: "drink", label: "Drink made", icon: "wine", category: "Drinks", nameLabel: "Drink",
    fields: [
      { key: "kind", label: "Kind", kind: "choice", options: ["Coffee", "Cocktail", "Tea", "Other"], suggest: true },
      { key: "method", label: "Method", kind: "text", suggest: true, hint: "Hario V60, shaken, ..." },
      RATING, WHY, WHEN,
    ],
    bodyLabel: "Recipe and notes",
  },
  {
    id: "journal", label: "Journal", icon: "pencil", category: "Journal", nameLabel: "Title",
    titleMode: "datePrefix", titlePrefix: "Journal",
    fields: [
      { key: "mood", label: "Mood", kind: "choice", optionsFrom: "moods" },
      { key: "entry", label: "Entry", kind: "richtext", heading: "", placeholder: "Write about your day, what's on your mind..." },
    ],
  },
];

export const RATING_LABELS_5: Record<number, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Great", 5: "Excellent" };

/** The top of a type's rating scale: 5 for the new Books and TV/Movies, 10 for the rest. */
export function ratingMaxOf(type: LogType): number {
  return type.fields.find((f) => f.kind === "rating")?.max ?? 10;
}

/** "4/5". An older rating above the scale (a book rated 8 before the 5-point scale) is shown out of 10. */
export function formatRating(rating: number, max: number): string {
  return `${rating}/${rating > max ? 10 : max}`;
}

/** "★★★★☆" for a rating out of 5. */
export function starsFor(rating: number, max = 5): string {
  const n = Math.max(0, Math.min(max, Math.round(rating)));
  return "★".repeat(n) + "☆".repeat(max - n);
}

export const RATING_LABELS: Record<number, string> = {
  1: "Awful", 2: "Poor", 3: "Weak", 4: "Meh", 5: "Okay", 6: "Decent", 7: "Good", 8: "Great", 9: "Excellent", 10: "Perfect",
};

/** Characters Obsidian does not allow in a file name or that would break links. */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

/** Quotes a YAML string only when it needs it. */
export function yamlString(s: string): string {
  if (s === "") return '""';
  const risky =
    /^[[{!&*|>%@`'"#?:,-]/.test(s) ||
    /(^\s|\s$)/.test(s) ||
    /:(\s|$)/.test(s) ||
    /\s#/.test(s) ||
    /^(true|false|null|yes|no|on|off|~)$/i.test(s) ||
    /^[\d.+-][\d.:+-]*$/.test(s);
  return risky ? JSON.stringify(s) : s;
}

function asLink(v: string): string {
  return `[[${v.replace(/^\[\[|\]\]$/g, "")}]]`;
}

function isEmpty(v: LogValue): boolean {
  return v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
}

/** "https://www.instagram.com/p/abc/" -> "instagram.com". Anything that is not a web link comes back unchanged. */
export function hostOf(value: string): string {
  const m = /^https?:\/\/(?:www\.)?([^/?#\s]+)/i.exec(value.trim());
  return m ? m[1] : value;
}

function scalar(field: LogField, v: string | number): string {
  if (typeof v === "number") return String(v);
  if (field.kind === "date") return v;
  return yamlString(field.link ? asLink(v) : v);
}

export function titleFor(type: LogType, name: string, now: Date): string {
  const base = safeFileName(name);
  if (type.titleMode === "timestamp") {
    // Whatever you type, with the date and time added: "Pour-over ratio 2026-11-02 1432".
    return `${base || type.titlePrefix || type.label} ${isoDate(now)} ${clockName(now)}`;
  }
  if (type.titleMode === "datePrefix") {
    // The date in front of whatever you type: "2026-11-02 - A good day".
    return `${isoDate(now)} - ${base || type.titlePrefix || type.label}`;
  }
  return base || `${type.label} ${isoDate(now)}`;
}

/**
 * Builds the note exactly as it will be saved. The same function drives the live
 * preview and the real save, so what you see is what you get.
 */
export function buildLogNote(
  type: LogType,
  name: string,
  values: LogValues,
  body: string,
  opts: { now: Date; categoryProperty: string },
): BuiltNote {
  const lines: string[] = ["---", `created: ${isoDateTime(opts.now)}`];
  if (type.tags?.length) {
    lines.push("tags:");
    for (const t of type.tags) lines.push(`  - ${yamlString(t)}`);
  }
  // A choice with a category map (Movie / TV show) picks the category.
  let category = type.category;
  for (const f of type.fields) {
    if (!f.categoryMap) continue;
    const picked = String(values[f.key] ?? f.default ?? "");
    if (f.categoryMap[picked]) category = f.categoryMap[picked];
  }
  lines.push(`${opts.categoryProperty}:`, `  - ${JSON.stringify(asLink(category))}`);

  const sections: string[] = [];
  for (const f of type.fields) {
    if (f.categoryMap) continue; // already used for the category
    const v = values[f.key];
    if (isEmpty(v)) continue;
    if (f.kind === "richtext") {
      const heading = f.heading ?? f.label;
      sections.push(heading ? `## ${heading}\n\n${String(v).trim()}` : String(v).trim());
      continue;
    }
    if (Array.isArray(v)) {
      lines.push(`${f.key}:`);
      for (const item of v) lines.push(`  - ${JSON.stringify(f.link ? asLink(item) : item)}`);
    } else {
      lines.push(`${f.key}: ${scalar(f, v as string | number)}`);
    }
  }
  lines.push("---");
  const trimmed = body.trim();
  const text = [...sections, ...(trimmed ? [trimmed] : [])].join("\n\n");
  const content = lines.join("\n") + "\n" + (text ? `${text}\n` : "");
  return { filename: `${titleFor(type, name, opts.now)}.md`, content };
}

export function parseLogTypes(json: string): { types?: LogType[]; error?: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { error: `Not valid JSON: ${(e as Error).message}` };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { error: "Expected a non-empty list of log types." };
  const ids = new Set<string>();
  for (const [i, t] of raw.entries()) {
    const where = `Log type ${i + 1}`;
    if (!t || typeof t !== "object") return { error: `${where} is not an object.` };
    for (const k of ["id", "label", "category", "nameLabel"]) {
      if (typeof t[k] !== "string" || !t[k]) return { error: `${where} needs a "${k}".` };
    }
    if (ids.has(t.id)) return { error: `Two log types share the id "${t.id}".` };
    ids.add(t.id);
    if (!Array.isArray(t.fields)) return { error: `${where} (${t.id}) needs a "fields" list.` };
    for (const f of t.fields) {
      if (!f || typeof f.key !== "string" || typeof f.label !== "string" || typeof f.kind !== "string") {
        return { error: `A field in "${t.id}" needs key, label and kind.` };
      }
      if (!["text", "longtext", "richtext", "number", "rating", "date", "choice", "multi"].includes(f.kind)) {
        return { error: `Field "${f.key}" in "${t.id}" has an unknown kind "${f.kind}".` };
      }
    }
  }
  return { types: raw as LogType[] };
}
