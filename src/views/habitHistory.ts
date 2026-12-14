import { MarkdownRenderChild, TFile, setTooltip } from "obsidian";
import type DashboardPlugin from "../main";
import { isoDate } from "../dates";
import { bestStreak, streakOf, weekGrid } from "../habits";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Turns a ```habit-history block inside a habit note into the full year heat map, with a few numbers. */
export function renderHabitHistory(plugin: DashboardPlugin, el: HTMLElement, sourcePath: string, ctx: { addChild(c: MarkdownRenderChild): void }): void {
  const child = new MarkdownRenderChild(el);
  let off: (() => void) | null = null;
  child.onload = () => { off = plugin.onDataChanged(() => paint()); };
  child.onunload = () => off?.();
  ctx.addChild(child);

  const paint = () => {
    el.empty();
    const habit = plugin.getHabits().find((h) => h.file.path === sourcePath);
    const box = el.createDiv({ cls: "pd-history" });
    if (!habit) {
      box.createDiv({ cls: "pd-muted", text: "This note is not in the Habits folder, so there is no history to show." });
      return;
    }
    const today = new Date();
    const todayKey = isoDate(today);
    const weeks = 53;
    const grid = weekGrid(today, weeks);
    const done = habit.data.done;

    const stats = box.createDiv({ cls: "pd-history-stats" });
    const year = [...done].filter((d) => d.startsWith(String(today.getFullYear()))).length;
    for (const [n, label] of [[done.size, "days in all"], [year, `this year`], [streakOf(done, today), "day streak"], [bestStreak(done), "best streak"]] as [number, string][]) {
      const s = stats.createDiv({ cls: "pd-history-stat" });
      s.createDiv({ text: String(n), cls: "pd-history-num" });
      s.createDiv({ text: label, cls: "pd-muted" });
    }

    const scroll = box.createDiv({ cls: "pd-history-scroll" });
    const months = scroll.createDiv({ cls: "pd-history-months" });
    months.style.setProperty("--pd-weeks", String(weeks));
    let lastMonth = -1;
    grid.forEach((col, w) => {
      const first = col.find((d) => d);
      const m = first ? new Date(`${first}T00:00:00`).getMonth() : -1;
      const label = months.createDiv({ cls: "pd-history-month" });
      if (m !== lastMonth && m >= 0 && first && first.slice(8) <= "07") label.setText(MONTHS[m]);
      if (m !== lastMonth && m >= 0) lastMonth = m;
      void w;
    });
    const cells = scroll.createDiv({ cls: "pd-history-grid" });
    cells.style.setProperty("--pd-weeks", String(weeks));
    for (const col of grid) {
      const c = cells.createDiv({ cls: "pd-history-col" });
      for (const day of col) {
        const cell = c.createEl("button", { cls: "pd-history-cell", attr: { type: "button" } });
        if (!day) { cell.addClass("is-future"); cell.disabled = true; continue; }
        const paintCell = () => {
          const on = done.has(day);
          cell.toggleClass("is-on", on);
          cell.style.background = on ? habit.data.color : "";
          cell.setAttribute("aria-label", `${day}${on ? ", done" : ""}`);
        };
        paintCell();
        cell.toggleClass("is-today", day === todayKey);
        setTooltip(cell, day, { delay: 300 });
        cell.addEventListener("click", () => {
          if (done.has(day)) done.delete(day); else done.add(day);
          paintCell();
          void plugin.toggleHabitDay(habit.file, day);
        });
      }
    }
    box.createDiv({ cls: "pd-muted pd-history-hint", text: "Click a day to check it off or take the check away." });
  };
  paint();
}

/** Adds the history block to a habit note that does not have one yet. */
export async function addHistoryTo(plugin: DashboardPlugin, file: TFile): Promise<boolean> {
  let added = false;
  await plugin.app.vault.process(file, (text) => {
    if (/```habit-history/.test(text)) return text;
    added = true;
    const m = /^---\n[\s\S]*?\n---\n?/.exec(text);
    const at = m ? m[0].length : 0;
    return `${text.slice(0, at)}\n## History\n\n\`\`\`habit-history\n\`\`\`\n${text.slice(at)}`;
  });
  return added;
}
