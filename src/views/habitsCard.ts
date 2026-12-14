import { Platform, setTooltip } from "obsidian";
import type DashboardPlugin from "../main";
import { isoDate } from "../dates";
import { streakOf, windowDays } from "../habits";
import { sectionCard } from "../ui";

const WEEKDAY = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * The habit tracker: one line per active habit, one box per day (today at the right). Click a box to check
 * that day off. Click a habit's name to open its note. The colour of a checked box is the habit's own.
 */
export function renderHabitsCard(parent: HTMLElement, plugin: DashboardPlugin, redraw: () => void): HTMLElement {
  const { card, body, head } = sectionCard(parent, "Habits", "", "pd-tone-green pd-habits", { plugin, id: "habits" });
  const today = new Date();
  const phone = Platform.isPhone || (Platform.isMobile && window.innerWidth <= 700);
  const days = windowDays(today, phone ? 14 : 28);
  const todayKey = isoDate(today);
  const habits = plugin.getHabits().filter((h) => h.data.active);
  const sub = head.querySelector(".pd-card-sub") ?? head.createSpan({ cls: "pd-card-sub" });
  sub.setText(habits.length ? `${habits.filter((h) => h.data.done.has(todayKey)).length} of ${habits.length} done today` : "");

  let reorder = false;
  const area = body.createDiv({ cls: "pd-habit-area" });

  const paint = () => {
    area.empty();
    if (!habits.length) {
      area.createDiv({ cls: "pd-empty", text: "No habits yet. Type a name below to make your first one." });
      return;
    }
    const grid = area.createDiv({ cls: "pd-habit-grid" });
    grid.style.setProperty("--pd-days", String(days.length));
    // Header: the day of the month, with the weekday on top
    grid.createDiv({ cls: "pd-habit-name" });
    const heads = grid.createDiv({ cls: "pd-habit-days" });
    for (const d of days) {
      const dt = new Date(`${d}T00:00:00`);
      const h = heads.createDiv({ cls: "pd-habit-dayhead" });
      h.toggleClass("is-today", d === todayKey);
      h.createDiv({ text: WEEKDAY[dt.getDay()], cls: "pd-habit-wd" });
      h.createDiv({ text: String(dt.getDate()) });
    }
    habits.forEach((h, i) => {
      const name = grid.createDiv({ cls: "pd-habit-name" });
      if (reorder) {
        const up = name.createEl("button", { text: "▲", cls: "pd-habit-move", attr: { "aria-label": "Move up", type: "button" } });
        const down = name.createEl("button", { text: "▼", cls: "pd-habit-move", attr: { "aria-label": "Move down", type: "button" } });
        up.disabled = i === 0;
        down.disabled = i === habits.length - 1;
        up.addEventListener("click", () => void plugin.moveHabit(h.file, -1));
        down.addEventListener("click", () => void plugin.moveHabit(h.file, 1));
      }
      const link = name.createEl("button", { text: h.data.name, cls: "pd-habit-link", attr: { type: "button" } });
      setTooltip(link, "Open this habit's note: name, colour, order and progress notes", { delay: 400 });
      link.addEventListener("click", () => void plugin.openFile(h.file));
      const streak = streakOf(h.data.done, today);
      if (streak > 1) name.createSpan({ text: `${streak}`, cls: "pd-habit-streak", attr: { title: `${streak} days in a row` } });

      const row = grid.createDiv({ cls: "pd-habit-days" });
      for (const d of days) {
        const cell = row.createEl("button", { cls: "pd-habit-cell", attr: { type: "button", "aria-label": `${h.data.name}, ${d}` } });
        const paintCell = () => {
          const on = h.data.done.has(d);
          cell.toggleClass("is-on", on);
          cell.toggleClass("is-today", d === todayKey);
          cell.style.background = on ? h.data.color : "";
          cell.setAttribute("aria-pressed", String(on));
        };
        paintCell();
        setTooltip(cell, `${h.data.name}: ${d}`, { delay: 600 });
        cell.addEventListener("click", () => {
          // Show it at once; the note is saved right behind it.
          if (h.data.done.has(d)) h.data.done.delete(d); else h.data.done.add(d);
          paintCell();
          void plugin.toggleHabitDay(h.file, d);
        });
      }
    });
  };
  paint();

  // New habit: a name and a button. Makes the note and opens it.
  const foot = body.createDiv({ cls: "pd-habit-foot" });
  const input = foot.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: "New habit name" } });
  const add = foot.createEl("button", { text: "Add habit", cls: "pd-btn mod-cta" });
  setTooltip(add, "Makes the habit's note in the Habits folder and opens it in a new tab", { delay: 300 });
  const make = async () => {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    input.value = "";
    await plugin.addHabit(name);
  };
  add.addEventListener("click", () => void make());
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); void make(); } });
  if (habits.length > 1) {
    const order = foot.createEl("button", { text: "Reorder", cls: "pd-link" });
    setTooltip(order, "Show arrows to change the order. You can also edit the order property in a habit's note", { delay: 300 });
    order.addEventListener("click", () => { reorder = !reorder; order.setText(reorder ? "Done" : "Reorder"); paint(); });
  }
  void redraw;
  return card;
}
