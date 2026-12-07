/**
 * List helpers for the Cookbook form's ingredient and instruction boxes: bullets, numbered
 * lists, keeping a list going when you press Enter, and indenting. Pure text in, text out.
 */

const BULLET = /^(\s*)([-*+])\s+/;
const NUMBER = /^(\s*)(\d+)[.)]\s+/;

export const isBullet = (line: string): boolean => BULLET.test(line);
export const isNumbered = (line: string): boolean => NUMBER.test(line);
export const isListLine = (line: string): boolean => isBullet(line) || isNumbered(line);

const indentOf = (line: string): string => /^\s*/.exec(line)![0];
const stripMarker = (line: string): string => line.replace(BULLET, "$1").replace(NUMBER, "$1");

/**
 * Turns the lines into a bullet list. If they all are bullets already, takes the bullets off
 * instead. Numbered lines become bullets. Blank lines are left alone.
 */
export function toggleBullets(lines: string[]): string[] {
  const content = lines.filter((l) => l.trim());
  if (content.length && content.every(isBullet)) return lines.map((l) => (l.trim() ? stripMarker(l) : l));
  return lines.map((l) => (l.trim() ? `${indentOf(l)}- ${stripMarker(l).trimStart()}` : l));
}

/**
 * Turns the lines into a numbered list (1. 2. 3.), counting at each indent level. If they all are
 * numbered already, takes the numbers off instead. Bullets become numbers.
 */
export function toggleNumbered(lines: string[]): string[] {
  const content = lines.filter((l) => l.trim());
  if (content.length && content.every(isNumbered)) return lines.map((l) => (l.trim() ? stripMarker(l) : l));
  const counters = new Map<string, number>();
  return lines.map((l) => {
    if (!l.trim()) return l;
    const indent = indentOf(l);
    for (const k of [...counters.keys()]) if (k.length > indent.length) counters.delete(k);
    const n = (counters.get(indent) ?? 0) + 1;
    counters.set(indent, n);
    return `${indent}${n}. ${stripMarker(l).trimStart()}`;
  });
}

export interface Edit {
  value: string;
  /** Where the cursor goes (or the start of the selection). */
  start: number;
  end: number;
}

function lineBounds(value: string, pos: number): { from: number; to: number } {
  const from = value.lastIndexOf("\n", pos - 1) + 1;
  const nl = value.indexOf("\n", pos);
  return { from, to: nl === -1 ? value.length : nl };
}

/**
 * What Enter should do in a list. On a list line it starts the next item (the next number for a
 * numbered list). On an empty item it ends the list, or steps back one level if indented. Returns
 * null when it is not a list line, so the normal Enter happens.
 */
export function continueList(value: string, start: number, end: number): Edit | null {
  if (start !== end) return null;
  const { from, to } = lineBounds(value, start);
  const line = value.slice(from, to);
  const m = BULLET.exec(line) ?? NUMBER.exec(line);
  if (!m || start < from + m[0].length) return null;

  const rest = line.slice(m[0].length);
  const before = value.slice(from + m[0].length, start);
  const indent = m[1];

  // An empty item: end the list, or move out a level.
  if (!before.trim() && !rest.trim()) {
    const outdented = outdentLine(line);
    const next = outdented !== line ? outdented : "";
    const v = value.slice(0, from) + next + value.slice(to);
    const pos = from + next.length;
    return { value: v, start: pos, end: pos };
  }

  const isNum = NUMBER.test(line);
  const marker = isNum ? `${Number(m[2]) + 1}. ` : `${m[2]} `;
  const insert = `\n${indent}${marker}`;
  // Anything after the cursor on this line moves down into the new item.
  const v = value.slice(0, start) + insert + value.slice(start);
  const pos = start + insert.length;
  return { value: renumberFollowing(v, pos), start: pos, end: pos };
}

/** After inserting a numbered item in the middle of a list, the numbers below it go up by one. */
function renumberFollowing(value: string, pos: number): string {
  const { from, to } = lineBounds(value, pos);
  const line = value.slice(from, to);
  const m = NUMBER.exec(line);
  if (!m) return value;
  const indent = m[1];
  let n = Number(m[2]);
  const lines = value.slice(to).split("\n");
  // lines[0] is "" (the rest of the current line was already counted); walk the next lines.
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    const lm = NUMBER.exec(l);
    if (!lm) {
      if (!l.trim() || indentOf(l).length > indent.length) continue; // blank or a deeper line: keep looking
      break;
    }
    if (lm[1] === indent) {
      n += 1;
      lines[i] = l.replace(NUMBER, `${indent}${n}. `);
    } else if (lm[1].length < indent.length) break;
  }
  return value.slice(0, to) + lines.join("\n");
}

export function outdentLine(line: string): string {
  if (line.startsWith("\t")) return line.slice(1);
  const m = /^ {1,2}/.exec(line);
  return m ? line.slice(m[0].length) : line;
}

export function indentLine(line: string): string {
  return `\t${line}`;
}

/** Applies a change to every line the selection touches, and keeps the selection on them. */
export function transformSelectedLines(value: string, start: number, end: number, fn: (lines: string[]) => string[]): Edit {
  const from = lineBounds(value, start).from;
  const to = lineBounds(value, end > start && value[end - 1] === "\n" ? end - 1 : end).to;
  const next = fn(value.slice(from, to).split("\n")).join("\n");
  return { value: value.slice(0, from) + next + value.slice(to), start: from, end: from + next.length };
}
