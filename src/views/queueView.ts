import { WorkspaceLeaf, setIcon, setTooltip } from "obsidian";
import type DashboardPlugin from "../main";
import { DashView } from "./base";
import { VIEW_QUEUE } from "../constants";
import { friendlyDate, isoDate } from "../dates";
import { STATUSES, Status, sortQueue } from "../queue";
import type { QueueItem } from "../store";
import { chip } from "../ui";

const STATUS_ICONS: Record<Status, string> = { Inbox: "inbox", Today: "sun", Upcoming: "calendar-clock", Someday: "cloud", Anyday: "shuffle", Completed: "check-circle-2" };
const STATUS_TIPS: Record<Status, string> = {
  Inbox: "New items land here",
  Today: "What you plan to do today",
  Upcoming: "Planned for a later date",
  Someday: "Maybe one day",
  Anyday: "Can be done whenever there's time",
  Completed: "Finished items",
};

/** One row for a Queue item: a check circle, the title, and small details. Draggable onto a status. */
export function renderQueueRow(parent: HTMLElement, it: QueueItem, plugin: DashboardPlugin, opts: { draggable?: boolean } = {}): HTMLElement {
  const row = parent.createDiv({ cls: "pd-task pd-queue-item" });
  const done = it.status === "Completed";
  if (done) row.addClass("is-done");

  const check = row.createEl("button", { cls: "pd-check" });
  if (done) setIcon(check, "check");
  setTooltip(check, done ? "Move back to Inbox" : "Mark as completed. You can undo it", { delay: 300 });
  check.addEventListener("click", (e) => { e.stopPropagation(); void plugin.setQueueStatus(it.file, done ? "Inbox" : "Completed"); });

  const main = row.createDiv({ cls: "pd-task-main" });
  const title = main.createDiv({ text: it.title, cls: "pd-task-text" });
  setTooltip(title, "Click to edit this item", { delay: 500 });
  const meta = main.createDiv({ cls: "pd-task-meta" });
  if (it.effort) chip(meta, `Effort ${it.effort}`, "is-rating");
  const today = new Date();
  meta.createSpan({
    text: done && it.completed ? `Completed ${friendlyDate(isoDate(new Date(it.completed)), today)}` : `Created ${friendlyDate(isoDate(new Date(it.created)), today)}`,
    cls: "pd-task-note",
  });

  row.addEventListener("click", () => plugin.openQueueItem(it.file));
  if (opts.draggable) {
    row.draggable = true;
    row.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", it.file.path);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      row.addClass("is-dragging");
    });
    row.addEventListener("dragend", () => row.removeClass("is-dragging"));
  }
  return row;
}

/** What to show when no Queue folder has been chosen yet. */
export function renderQueueSetup(parent: HTMLElement, plugin: DashboardPlugin): void {
  const box = parent.createDiv({ cls: "pd-queue-setup" });
  box.createDiv({ text: "Choose where your Queue lives", cls: "pd-group-title" });
  box.createDiv({ text: "Every Queue item is its own note. Pick the folder for those notes in the plugin settings, under Queue, and this will come to life.", cls: "pd-muted" });
  const b = box.createEl("button", { text: "Open plugin settings", cls: "pd-btn mod-cta" });
  b.addEventListener("click", () => plugin.openPluginSettings());
}

export class QueueView extends DashView {
  private status: Status = "Inbox";
  private addDraft = "";
  private refocusAdd = false;
  /** The effort levels switched on in the filter. Kept while you move between statuses. */
  private efforts = new Set<number>();

  constructor(leaf: WorkspaceLeaf, plugin: DashboardPlugin) { super(leaf, plugin); }
  getViewType() { return VIEW_QUEUE; }
  getDisplayText() { return "Queue"; }
  getIcon() { return "list-todo"; }

  protected async render(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    this.renderNav(el);
    const head = el.createDiv({ cls: "pd-page-head" });
    const t = head.createDiv();
    t.createDiv({ cls: "pd-kicker", text: "Your to-dos, one note each" });
    t.createEl("h1", { cls: "pd-title", text: "Queue" });

    if (!this.plugin.queueFolder()) {
      renderQueueSetup(el, this.plugin);
      return;
    }

    const items = this.plugin.getQueue();
    const counts = new Map<Status, number>(STATUSES.map((s) => [s, 0]));
    for (const i of items) counts.set(i.status, (counts.get(i.status) ?? 0) + 1);

    const layout = el.createDiv({ cls: "pd-queue" });

    // Left: the six statuses. Each one is also a place to drop an item.
    const nav = layout.createDiv({ cls: "pd-queue-nav" });
    for (const s of STATUSES) {
      const b = nav.createEl("button", { cls: "pd-queue-nav-btn" });
      b.toggleClass("is-active", s === this.status);
      setIcon(b.createSpan({ cls: "pd-btn-icon" }), STATUS_ICONS[s]);
      b.createSpan({ text: s, cls: "pd-grow" });
      const n = counts.get(s) ?? 0;
      if (n) b.createSpan({ text: String(n), cls: "pd-tab-count" });
      setTooltip(b, `${STATUS_TIPS[s]}. Drop an item here to move it`, { delay: 500 });
      b.addEventListener("click", () => { this.status = s; void this.refresh(); });
      b.addEventListener("dragover", (e) => { e.preventDefault(); b.addClass("is-over"); });
      b.addEventListener("dragleave", () => b.removeClass("is-over"));
      b.addEventListener("drop", (e) => {
        e.preventDefault();
        b.removeClass("is-over");
        const path = e.dataTransfer?.getData("text/plain");
        const hit = items.find((i) => i.file.path === path);
        if (hit && hit.status !== s) void this.plugin.setQueueStatus(hit.file, s);
      });
    }

    // Right: add box, then the items in this status
    const main = layout.createDiv({ cls: "pd-queue-main" });
    const top = main.createDiv({ cls: "pd-queue-top" });
    top.createEl("h2", { text: this.status, cls: "pd-queue-title" });
    const all = sortQueue(items.filter((i) => i.status === this.status), this.status);
    const list = this.efforts.size ? all.filter((i) => i.effort !== undefined && this.efforts.has(i.effort)) : all;
    top.createSpan({ text: this.efforts.size ? `${list.length} of ${all.length} items` : `${all.length} ${all.length === 1 ? "item" : "items"}`, cls: "pd-muted" });

    const add = main.createDiv({ cls: "pd-todo-add" });
    const input = add.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: `Add to ${this.status}` } });
    input.value = this.addDraft;
    setTooltip(input, `Adds a new item with the status ${this.status} (Enter). Add !1 to !5 for the effort, e.g. Call Sam !3`, { delay: 500 });
    const btn = add.createEl("button", { text: "Add", cls: "pd-btn mod-cta" });
    const submit = async () => {
      const text = input.value;
      if (!text.trim()) return;
      this.addDraft = "";
      this.refocusAdd = true;
      if (await this.plugin.addQueueFromText(text, this.status)) input.value = "";
      else { this.addDraft = text; this.refocusAdd = false; }
    };
    input.addEventListener("input", () => { this.addDraft = input.value; });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void submit(); } });
    btn.addEventListener("click", () => void submit());
    if (this.refocusAdd) { this.refocusAdd = false; window.setTimeout(() => input.focus(), 30); }

    // Effort filter: switch on any of 1 to 5 and the list shows only those, grouped by effort
    const filter = main.createDiv({ cls: "pd-effort-filter" });
    filter.createSpan({ text: "Effort", cls: "pd-muted" });
    for (const n of [1, 2, 3, 4, 5]) {
      const count = all.filter((i) => i.effort === n).length;
      const b = filter.createEl("button", { cls: "pd-pick pd-effort-btn" });
      b.createSpan({ text: String(n) });
      if (count) b.createSpan({ text: String(count), cls: "pd-tab-count" });
      b.toggleClass("is-active", this.efforts.has(n));
      setTooltip(b, `Effort ${n}${n === 1 ? " (easiest)" : n === 5 ? " (hardest)" : ""}. Click more than one to show several`, { delay: 400 });
      b.addEventListener("click", () => {
        if (this.efforts.has(n)) this.efforts.delete(n); else this.efforts.add(n);
        void this.refresh();
      });
    }
    if (this.efforts.size) {
      const clear = filter.createEl("button", { text: "Clear", cls: "pd-link" });
      clear.addEventListener("click", () => { this.efforts.clear(); void this.refresh(); });
    }

    const body = main.createDiv({ cls: "pd-queue-list" });
    if (!list.length && this.efforts.size) {
      body.createDiv({ cls: "pd-empty", text: `Nothing in ${this.status} with that effort.` });
      return;
    }
    if (!list.length) {
      body.createDiv({ cls: "pd-empty", text: this.status === "Inbox" ? "Your Inbox is empty. Add something above." : `Nothing in ${this.status}. Add something above, or drag an item onto ${this.status} in the list on the left.` });
      return;
    }
    if (!this.efforts.size) {
      for (const it of list) renderQueueRow(body, it, this.plugin, { draggable: true });
      return;
    }
    // Grouped by effort, easiest first
    for (const n of [...this.efforts].sort((a, b) => a - b)) {
      const group = list.filter((i) => i.effort === n);
      if (!group.length) continue;
      const g = body.createDiv({ cls: "pd-queue-group" });
      const h = g.createDiv({ cls: "pd-group-head" });
      h.createSpan({ text: `Effort ${n}`, cls: "pd-group-title" });
      h.createSpan({ text: String(group.length), cls: "pd-muted" });
      for (const it of group) renderQueueRow(g, it, this.plugin, { draggable: true });
    }
  }
}
