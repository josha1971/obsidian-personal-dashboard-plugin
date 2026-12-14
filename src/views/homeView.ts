import { TFile, WorkspaceLeaf, setTooltip } from "obsidian";
import type DashboardPlugin from "../main";
import { DashView } from "./base";
import { VIEW_HOME } from "../constants";
import { friendlyDate, isoDate, isoWeek, startOfDay, timeAgo } from "../dates";
import { QueueItem, TaskItem, readInbox, taskCreatedKey } from "../store";
import { sortQueue } from "../queue";
import { renderQueueRow, renderQueueSetup } from "./queueView";
import { NewNoteDraft, chip, iconButton, renderCaptureBox, renderNewNoteBox, renderTaskRow, sectionCard, starButton } from "../ui";
import { renderHabitsCard } from "./habitsCard";
import { letterExcerpt } from "./lookbackView";

export class HomeView extends DashView {
  private draft: NewNoteDraft = { title: "", text: "", category: "" };
  private queueDraft = "";
  private wishDraft = "";
  private refocusTodo = false;

  constructor(leaf: WorkspaceLeaf, plugin: DashboardPlugin) {
    super(leaf, plugin);
  }
  getViewType() { return VIEW_HOME; }
  getDisplayText() { return "Home"; }
  getIcon() { return "layout-dashboard"; }

  private shown(id: string): boolean {
    return !this.plugin.settings.homeHidden.includes(id);
  }

  protected async render(isCurrent: () => boolean): Promise<void> {
    const s = this.plugin.settings;
    const [inbox, wishes] = await Promise.all([readInbox(this.app, s), this.shown("wishlist") ? this.plugin.getWishlistTasks() : Promise.resolve([] as TaskItem[])]);
    const today = startOfDay(new Date());
    const todayIso = isoDate(today);

    const arrived = this.plugin.getLetters().filter((l) => l.deliver <= todayIso && !l.kept);
    const letterText = arrived.length ? await letterExcerpt(this.plugin, arrived[0].file) : "";
    if (!isCurrent()) return;

    const el = this.contentEl;
    el.empty();

    // Header
    const head = el.createDiv({ cls: "pd-home-head" });
    const titles = head.createDiv();
    titles.createDiv({ cls: "pd-kicker", text: `Week ${isoWeek(today)} · ${inbox.length} ${inbox.length === 1 ? "thing" : "things"} in the inbox` });
    titles.createEl("h1", { cls: "pd-title", text: new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) });
    const capture = head.createDiv({ cls: "pd-home-capture" });
    renderCaptureBox(capture, this.plugin);

    // Shortcuts
    const bar = el.createDiv({ cls: "pd-actions" });
    iconButton(bar, "calendar-days", "Today", () => void this.plugin.openToday(), "pd-btn-today");
    iconButton(bar, "list-todo", "Queue", () => void this.plugin.navigate(this.leaf, "queue"));
    iconButton(bar, "message-square-plus", "Add Quick Thought", () => this.plugin.openQuickThoughtModal());
    iconButton(bar, "inbox", "Open Inbox", () => void this.plugin.openInbox());
    iconButton(bar, "book-marked", "Cookbook", () => void this.plugin.navigate(this.leaf, "cookbook"));
    iconButton(bar, "wine", "Drinks", () => void this.plugin.navigate(this.leaf, "drinks"));
    iconButton(bar, "pencil", "Journal", () => void this.plugin.navigate(this.leaf, "journal"));
    iconButton(bar, "tv", "TV/Movies", () => void this.plugin.navigate(this.leaf, "screen"));
    iconButton(bar, "history", "Look Back", () => void this.plugin.navigate(this.leaf, "lookback"));
    iconButton(bar, "plus", "Log", () => this.plugin.openLogModal(), "mod-cta pd-btn-right");

    // Favorites sit right under the buttons
    if (this.shown("favorites")) this.renderFavorites(el);

    // A letter from past you
    if (arrived.length) {
      const c = sectionCard(el, "From past you", arrived.length > 1 ? `${arrived.length} letters have arrived` : "a letter has arrived", "pd-tone-gold");
      c.body.createDiv({ cls: "pd-quote", text: letterText });
      const row = c.body.createDiv({ cls: "pd-actions" });
      const l = arrived[0];
      row.createSpan({ text: `Written ${friendlyDate(l.written, today)}`, cls: "pd-muted pd-grow" });
      iconButton(row, "arrow-right", "Read it", () => void this.plugin.openFile(l.file), "mod-cta");
      iconButton(row, "reply", "Reply to past me", () => this.plugin.openLetterModal(l.file));
      const keep = row.createEl("button", { text: "Keep", cls: "pd-link" });
      setTooltip(keep, "Hides it from Home. Sets kept: true on that one note, with Undo", { delay: 300 });
      keep.addEventListener("click", () => void this.plugin.keepLetter(l.file));
    }

    // The lists box on its own full-width row
    this.renderLists(el, today, wishes);

    // Then New note (the smaller box) beside the habit tracker
    const top = el.createDiv({ cls: "pd-toprow" });
    const nn = sectionCard(top, "New note", "opens in a new tab", "pd-newnote").body;
    renderNewNoteBox(nn, this.plugin, this.draft);
    if (this.shown("habits")) renderHabitsCard(top, this.plugin, () => void this.refresh());
    else top.addClass("is-single");
  }

  /**
   * One box with two tabs: the last 10 files edited, and the notes waiting for a proper
   * category. Clicking the title bar folds the box; the tabs do not. Returns false when both
   * lists are switched off.
   */
  private renderLists(parent: HTMLElement, today: Date, wishes: TaskItem[]): boolean {
    const s = this.plugin.settings;
    type Tab = "recent" | "clipboard" | "queue" | "wishlist";
    const tabs: { id: Tab; label: string; count?: number }[] = [];
    const clip = this.shown("clipboard") ? this.plugin.getClipboard() : [];
    const inbox = this.shown("queue") ? this.plugin.getQueue().filter((i) => i.status === "Inbox") : [];
    // Wishlist: open checkboxes, oldest first.
    const wishlist = wishes
      .filter((t) => t.info.state === "open")
      .sort((a, b) => taskCreatedKey(a).localeCompare(taskCreatedKey(b)) || a.file.path.localeCompare(b.file.path) || a.line - b.line);
    if (this.shown("recentLogs")) tabs.push({ id: "recent", label: "Recently modified" });
    if (this.shown("clipboard")) tabs.push({ id: "clipboard", label: "Review Clipboard", count: clip.length });
    if (this.shown("queue")) tabs.push({ id: "queue", label: "Queue Inbox", count: inbox.length });
    if (this.shown("wishlist")) tabs.push({ id: "wishlist", label: "Wishlist", count: wishlist.length });
    if (!tabs.length) return false;

    let active: Tab = tabs.some((t) => t.id === s.homeTab) ? s.homeTab! : tabs[0].id;
    const { head, body } = sectionCard(parent, "", "", "pd-tone-green pd-lists", { plugin: this.plugin, id: "lists" });
    head.querySelector(".pd-card-title")?.remove();
    const bar = head.createDiv({ cls: "pd-tabs" });
    const extra = body.createDiv({ cls: "pd-lists-extra" });
    const list = body.createDiv({ cls: "pd-scroll pd-recent-scroll" });
    const buttons = new Map<string, HTMLButtonElement>();

    const paint = () => {
      for (const [id, b] of buttons) b.toggleClass("is-active", id === active);
      extra.empty();
      list.empty();
      if (active === "recent") this.fillRecent(list);
      else if (active === "clipboard") this.fillClipboard(list, clip, today);
      else if (active === "queue") this.fillQueueInbox(extra, list, inbox);
      else this.fillWishlist(extra, list, wishlist, today);
    };
    const tips: Record<Tab, string> = {
      recent: "The last 10 files you edited",
      clipboard: `Notes filed under ${s.clipboardCategory}, plus notes with an empty category, newest first`,
      queue: "The 10 newest items in your Queue Inbox. Add new ones here.",
      wishlist: `Only the todos in ${s.wishlistNotePath}, oldest first. Add new ones here.`,
    };
    for (const t of tabs) {
      const b = bar.createEl("button", { text: t.label, cls: "pd-tab" });
      if (t.count) b.createSpan({ text: String(t.count), cls: "pd-tab-count" });
      setTooltip(b, tips[t.id], { delay: 400 });
      // The tabs switch lists; they do not fold the box.
      b.addEventListener("click", (e) => { e.stopPropagation(); active = t.id; this.plugin.setHomeTab(t.id); paint(); });
      b.addEventListener("keydown", (e) => e.stopPropagation());
      buttons.set(t.id, b);
    }
    paint();
    return true;
  }

  /** Queue Inbox tab: add to the Inbox, then the 10 most recent Inbox items. */
  private fillQueueInbox(extra: HTMLElement, list: HTMLElement, inbox: QueueItem[]): void {
    if (!this.plugin.queueFolder()) {
      renderQueueSetup(list, this.plugin);
      return;
    }
    const row = extra.createDiv({ cls: "pd-todo-add" });
    const input = row.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: "Add to Queue Inbox" } });
    input.value = this.queueDraft;
    setTooltip(input, "Adds a new item with the status Inbox (Enter). Add !1 to !5 for the effort, e.g. Call Sam !3", { delay: 500 });
    const add = row.createEl("button", { text: "Add", cls: "pd-btn mod-cta" });
    const submit = async () => {
      const text = input.value;
      if (!text.trim()) return;
      this.queueDraft = "";
      this.refocusTodo = true;
      if (await this.plugin.addQueueFromText(text, "Inbox")) input.value = "";
      else { this.queueDraft = text; this.refocusTodo = false; }
    };
    input.addEventListener("input", () => { this.queueDraft = input.value; });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void submit(); } });
    add.addEventListener("click", () => void submit());
    if (this.refocusTodo) { this.refocusTodo = false; window.setTimeout(() => input.focus(), 30); }

    const recent = sortQueue(inbox, "Inbox").slice(0, 10);
    if (!recent.length) {
      list.createDiv({ cls: "pd-empty", text: "Your Queue Inbox is empty. Add something above." });
      return;
    }
    for (const it of recent) renderQueueRow(list, it, this.plugin);
    const foot = list.createDiv({ cls: "pd-list-foot" });
    const more = foot.createEl("button", { text: inbox.length > recent.length ? `Showing ${recent.length} of ${inbox.length}. Open the Queue` : "Open the Queue", cls: "pd-link" });
    more.addEventListener("click", () => void this.plugin.navigate(this.leaf, "queue"));
  }

  /** Wishlist tab: a quick-add field, then the open todos in Wishlist.md, oldest first. */
  private fillWishlist(extra: HTMLElement, list: HTMLElement, todos: TaskItem[], today: Date): void {
    const notePath = this.plugin.settings.wishlistNotePath;
    const row = extra.createDiv({ cls: "pd-todo-add" });
    const input = row.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: "Add to wishlist" } });
    input.value = this.wishDraft;
    setTooltip(input, `Adds an open todo to the bottom of ${notePath} (Enter)`, { delay: 500 });
    const add = row.createEl("button", { text: "Add", cls: "pd-btn mod-cta" });
    const submit = async () => {
      const text = input.value;
      if (!text.trim()) return;
      this.wishDraft = "";
      this.refocusTodo = true;
      if (await this.plugin.addTodo(text, notePath)) input.value = "";
      else { this.wishDraft = text; this.refocusTodo = false; }
    };
    input.addEventListener("input", () => { this.wishDraft = input.value; });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); void submit(); } });
    add.addEventListener("click", () => void submit());
    if (this.refocusTodo) { this.refocusTodo = false; window.setTimeout(() => input.focus(), 30); }

    if (!todos.length) {
      list.createDiv({ cls: "pd-empty", text: "Nothing on the wishlist. Add something above." });
      return;
    }
    for (const t of todos) renderTaskRow(list, t, this.plugin, today, true);
  }

  private fillRecent(list: HTMLElement): void {
    const recent = this.plugin.getRecentlyModified(10);
    if (!recent.length) {
      list.createDiv({ cls: "pd-empty", text: "No notes yet." });
      return;
    }
    for (const f of recent) {
      const row = list.createDiv({ cls: "pd-logrow" });
      const name = row.createSpan({ text: f.basename, cls: "pd-logrow-name" });
      name.addEventListener("click", () => void this.plugin.openFile(f));
      setTooltip(name, `Open ${f.path} in a new tab`, { delay: 400 });
      const cat = this.plugin.categoryOf(f);
      if (cat) chip(row, cat, "is-type");
      else if (f.extension !== "md") chip(row, f.extension === "canvas" ? "Canvas" : "Base", "is-type");
      if (f.parent && !f.parent.isRoot()) row.createSpan({ text: f.parent.name, cls: "pd-muted pd-logrow-detail" });
      row.createSpan({ text: timeAgo(f.stat.mtime), cls: "pd-muted pd-logrow-date" });
    }
  }

  private fillClipboard(list: HTMLElement, items: { file: TFile; created: number; unassigned: boolean }[], today: Date): void {
    const name = this.plugin.settings.clipboardCategory;
    if (!items.length) {
      list.createDiv({ cls: "pd-empty", text: `Nothing to review. Notes made from New note are filed under ${name}, and notes with an empty category show up here too.` });
      return;
    }
    for (const it of items) {
      const row = list.createDiv({ cls: "pd-logrow" });
      const title = row.createSpan({ text: it.file.basename, cls: "pd-logrow-name" });
      title.addEventListener("click", () => void this.plugin.openFile(it.file));
      setTooltip(title, "Open in a new tab to set its category", { delay: 400 });
      chip(row, it.unassigned ? "No category" : name, it.unassigned ? "is-overdue" : "is-type");
      if (it.file.parent && !it.file.parent.isRoot()) row.createSpan({ text: it.file.parent.name, cls: "pd-muted pd-logrow-detail" });
      row.createSpan({ text: friendlyDate(isoDate(new Date(it.created)), today), cls: "pd-muted pd-logrow-date" });
    }
  }

  private renderFavorites(parent: HTMLElement): void {
    const favs = this.plugin.getFavorites();
    const card = sectionCard(parent, "Favorites", favs.length ? `${favs.length} ${favs.length === 1 ? "note" : "notes"}` : "", "pd-tone-gold", { plugin: this.plugin, id: "favorites" });
    if (!favs.length) {
      card.body.createDiv({ cls: "pd-empty", text: "Nothing here yet. Open a note, then use the command Toggle favorite for this note or canvas, or the note's ... menu, or the star in Logs." });
      return;
    }
    const grid = card.body.createDiv({ cls: "pd-favgrid" });
    for (const f of favs.slice(0, 40)) {
      const item = grid.createDiv({ cls: "pd-fav" });
      const name = item.createDiv({ cls: "pd-fav-main" });
      name.createDiv({ text: f.file.basename, cls: "pd-fav-name" });
      const sub = name.createDiv({ cls: "pd-fav-sub" });
      if (f.category) chip(sub, f.category, "is-type");
      if (f.file.parent && !f.file.parent.isRoot()) sub.createSpan({ text: f.file.parent.name, cls: "pd-muted" });
      name.addEventListener("click", () => void this.plugin.openFile(f.file));
      setTooltip(name, `Open ${f.file.path}`, { delay: 400 });
      starButton(item, f.file, true, this.plugin);
    }
    if (favs.length > 40) card.body.createDiv({ cls: "pd-muted pd-summary", text: `Showing 40 of ${favs.length}.` });
  }

}
