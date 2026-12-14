import { Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf, debounce, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, DashboardSettings, DashboardSettingTab } from "./settings";
import { NAV, PAGE_TYPES, PageId, VIEW_CHOOSE, VIEW_QUEUE, VIEW_GARDEN, VIEW_HOME, VIEW_LIBRARY, VIEW_LOGS, VIEW_LOOKBACK, VIEW_OVERVIEW, VIEW_REVIEW, VIEW_SEARCH, VIEW_TASKS, VIEW_WRITE } from "./constants";
import { HomeView } from "./views/homeView";
import { WriteView } from "./views/writeView";
import { SearchView } from "./views/searchView";
import { ReviewView } from "./views/reviewView";
import { LookbackView } from "./views/lookbackView";
import { GardenView } from "./views/gardenView";
import { ChooseView } from "./views/chooseView";
import { LibraryView, LibraryState } from "./views/libraryView";
import { OverviewView } from "./views/overviewView";
import { TasksView } from "./views/tasksView";
import { QueueView } from "./views/queueView";
import { addHistoryTo, renderHabitHistory } from "./views/habitHistory";
import { createCollectionView } from "./views/collectionView";
import { COLLECTIONS } from "./collections";
import { QueueItemModal } from "./queueModal";
import { LogsView } from "./views/logsView";
import { CaptureModal, LogModal, QuickThoughtModal } from "./modals";
import { CatNote, FavoriteItem, LogEntry, QueueItem, TaskItem, collectQueue, appendLine, appendToPath, collectFavorites, collectLogs, isExcluded, linkTarget, noteDate, notesInCategory, collectTasks, createUniqueNote, ensureFolder, inboxFile, removeLine } from "./store";
import { toggleLine } from "./tasks";
import { buildQuickNote, buildQuickThought } from "./notes";
import { LogType } from "./logs";
import { undoNotice } from "./ui";
import { isFlagged } from "./favorites";
import { DecisionModal, LetterModal, LookBackModal } from "./lookbackModals";
import { Outcome, lookBackSection } from "./lookback";
import { isoDate, isoDateTime } from "./dates";
import { addTodaySection, buildDaySection } from "./dailylog";
import { Status, applyStatus, parseQueueInput, bodyOf, buildQueueNote, dateMs, hashText, inFolder, normalizeStatus, parseEffort, replaceBody, withoutModified } from "./queue";
import { safeFileName } from "./logs";
import { HabitData, buildHabitNote, cleanColor, parseActive, parseDone, parseOrder, sortHabits, toggleDay } from "./habits";
import { DayItem, onThisDay } from "./onthisday";
import { GardenCandidate, pickGarden } from "./garden";

export default class DashboardPlugin extends Plugin {
  settings!: DashboardSettings;
  private listeners = new Set<() => void>();
  private taskCache: TaskItem[] | null = null;
  private logCache: LogEntry[] | null = null;
  private favCache: FavoriteItem[] | null = null;
  /** Library filters, kept while you move between pages. */
  libraryState: LibraryState = { category: "", groupKey: "", dateKey: "", layout: "list", search: "", monthOffset: 0 };

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_HOME, (leaf) => new HomeView(leaf, this));
    this.registerView(VIEW_TASKS, (leaf) => new TasksView(leaf, this));
    this.registerView(VIEW_LOGS, (leaf) => new LogsView(leaf, this));
    this.registerView(VIEW_QUEUE, (leaf) => new QueueView(leaf, this));
    for (const cfg of COLLECTIONS) {
      const View = createCollectionView(cfg);
      this.registerView(cfg.viewType, (leaf) => new View(leaf, this));
    }
    this.registerView(VIEW_WRITE, (leaf) => new WriteView(leaf, this));
    this.registerView(VIEW_SEARCH, (leaf) => new SearchView(leaf, this));
    this.registerView(VIEW_REVIEW, (leaf) => new ReviewView(leaf, this));
    this.registerView(VIEW_LOOKBACK, (leaf) => new LookbackView(leaf, this));
    this.registerView(VIEW_GARDEN, (leaf) => new GardenView(leaf, this));
    this.registerView(VIEW_CHOOSE, (leaf) => new ChooseView(leaf, this));
    this.registerView(VIEW_LIBRARY, (leaf) => new LibraryView(leaf, this));
    this.registerView(VIEW_OVERVIEW, (leaf) => new OverviewView(leaf, this));

    // The full year of a habit, shown inside the habit's own note
    this.registerMarkdownCodeBlockProcessor("habit-history", (_src, el, ctx) => renderHabitHistory(this, el, ctx.sourcePath, ctx));
    this.addCommand({
      id: "add-habit-history",
      name: "Add the history heat map to this habit note",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        const folder = normalizePath(this.settings.habitsFolder.trim() || "Habits");
        if (!f || f.extension !== "md" || !f.path.startsWith(`${folder}/`)) return false;
        if (!checking) void addHistoryTo(this, f).then((added) => new Notice(added ? "History added to this note." : "This note already shows its history."));
        return true;
      },
    });

    this.addRibbonIcon("layout-dashboard", "Open Home dashboard", () => void this.activateView("home"));
    this.addRibbonIcon("zap", "Quick capture", () => this.openCaptureModal());

    for (const n of NAV) this.addCommand({ id: `open-${n.id}`, name: `Open ${n.label}`, callback: () => void this.activateView(n.id) });
    this.addCommand({
      id: "show-overview",
      name: "Show overview of this note",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "md") return false;
        if (!checking) {
          const leaf = this.app.workspace.getLeaf("tab");
          void leaf.setViewState({ type: VIEW_OVERVIEW, active: true, state: { path: f.path } });
        }
        return true;
      },
    });
    this.addCommand({ id: "open-today", name: "Today (open the running daily log)", callback: () => void this.openToday() });
    this.addCommand({ id: "add-quick-thought", name: "Add Quick Thought", callback: () => this.openQuickThoughtModal() });
    this.addCommand({ id: "see-quick-thoughts", name: "See all Quick Thoughts", callback: () => void this.openAllQuickThoughts() });
    this.addCommand({ id: "quick-capture", name: "Quick capture", callback: () => this.openCaptureModal() });
    this.addCommand({ id: "log-something", name: "Log something", callback: () => this.openLogModal() });
    this.addCommand({ id: "log-journal", name: "Log a journal entry", callback: () => this.openLogModal("journal") });
    this.addCommand({
      id: "toggle-favorite",
      name: "Toggle favorite for this note or canvas",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f) return false;
        if (!checking) void this.toggleFavorite(f);
        return true;
      },
    });
    this.addCommand({ id: "write-letter", name: "Write to future me", callback: () => this.openLetterModal() });
    this.addCommand({ id: "log-decision", name: "Log a decision", callback: () => this.openDecisionModal() });
    this.addCommand({ id: "open-inbox", name: "Open inbox note", callback: () => void this.openInbox() });
    // One command per log type, so each can have its own hotkey.
    for (const t of this.settings.logTypes) {
      this.addCommand({ id: `log-${t.id}`, name: `Log: ${t.label}`, callback: () => this.openLogModal(t.id) });
    }

    this.addSettingTab(new DashboardSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        const on = this.isFavorite(file);
        menu.addItem((item) =>
          item.setTitle(on ? "Remove from favorites" : "Add to favorites").setIcon("star").onClick(() => void this.toggleFavorite(file)),
        );
      }),
    );

    // Keep non-note favorites (canvases etc.) pointing at the right file.
    this.registerEvent(
      this.app.vault.on("rename", (f, oldPath) => {
        const i = this.settings.favoriteFiles.indexOf(oldPath);
        if (i >= 0) {
          this.settings.favoriteFiles[i] = f.path;
          void this.saveSettings();
        }
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (f) => {
        if (this.settings.favoriteFiles.includes(f.path)) {
          this.settings.favoriteFiles = this.settings.favoriteFiles.filter((p) => p !== f.path);
          void this.saveSettings();
        }
      }),
    );

    const changed = debounce(() => this.invalidate(), 400, true);
    const onFile = (f: TAbstractFile) => { if (f instanceof TFile && f.extension === "md") changed(); };
    this.registerEvent(this.app.metadataCache.on("changed", onFile));
    this.registerEvent(this.app.vault.on("delete", onFile));
    this.registerEvent(this.app.vault.on("rename", onFile));
    this.registerEvent(this.app.vault.on("create", onFile));

    // Keep each Queue item's "modified" and "completed" properties honest.
    this.registerEvent(this.app.vault.on("modify", (f) => { if (f instanceof TFile) this.onQueueModify(f); }));
    this.registerEvent(
      this.app.vault.on("create", (f) => {
        if (f instanceof TFile && this.isQueueNote(f)) window.setTimeout(() => void this.rememberQueueNote(f), 1500);
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, oldPath) => {
        const h = this.queueHashes.get(oldPath);
        if (h !== undefined) { this.queueHashes.delete(oldPath); this.queueHashes.set(f.path, h); }
      }),
    );
    this.registerEvent(this.app.vault.on("delete", (f) => { this.queueHashes.delete(f.path); }));
    this.app.workspace.onLayoutReady(() => {
      void this.rememberAllQueue();
      void this.ensureCookbookFolder();
      void this.ensureHabitsFolder();
    });
  }

  onunload(): void {
    this.listeners.clear();
    for (const t of this.queueTimers.values()) window.clearTimeout(t);
    this.queueTimers.clear();
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<DashboardSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
    if (!Array.isArray(this.settings.logTypes) || !this.settings.logTypes.length) {
      this.settings.logTypes = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.logTypes));
    }
    // One-time: stop suggesting earlier "Recipe from" values (they are long links). Runs once, so you can turn it back on in the log types.
    if (!this.settings.migrations?.includes("cooked-source-no-suggest")) {
      const src = this.settings.logTypes.find((t) => t.id === "cooked")?.fields.find((f) => f.key === "source");
      if (src) delete src.suggest;
      this.settings.migrations = [...(this.settings.migrations ?? []), "cooked-source-no-suggest"];
      if (saved) await this.saveData(this.settings);
    }
    // One-time: "Cooked" becomes the "Cookbook" form (name, source link, ingredients, instructions). The saved copy of the log types would
    // otherwise keep the old form. Runs once, so a later edit to the Cookbook type in settings is kept.
    if (!this.settings.migrations?.includes("cookbook-v1")) {
      const fresh = DEFAULT_SETTINGS.logTypes.find((t) => t.id === "cooked");
      const at = this.settings.logTypes.findIndex((t) => t.id === "cooked");
      if (fresh && at >= 0) this.settings.logTypes[at] = JSON.parse(JSON.stringify(fresh));
      this.settings.migrations = [...(this.settings.migrations ?? []), "cookbook-v1"];
      if (saved) await this.saveData(this.settings);
    }
    // One-time: Thought becomes Journal, Book gets the 1-5 rating and a review, and Film and TV become one TV/Movies type. The saved copy of
    // the log types would otherwise keep the old forms. Runs once, so later edits to these types in settings are kept.
    if (!this.settings.migrations?.includes("collections-v1")) {
      const defaults = DEFAULT_SETTINGS.logTypes;
      const types = this.settings.logTypes;
      const fresh = (id: string) => JSON.parse(JSON.stringify(defaults.find((t) => t.id === id)));
      for (const [oldId, newId] of [["thought", "journal"], ["book", "book"], ["film", "screen"]]) {
        const at = types.findIndex((t) => t.id === oldId);
        if (at >= 0 && (oldId === newId || !types.some((t) => t.id === newId))) types[at] = fresh(newId);
      }
      this.settings.logTypes = types.filter((t) => !(t.id === "tv" && types.some((x) => x.id === "screen")));
      for (const id of ["journal", "book", "screen"]) if (!this.settings.logTypes.some((t) => t.id === id)) this.settings.logTypes.push(fresh(id));
      this.settings.migrations = [...(this.settings.migrations ?? []), "collections-v1"];
      if (saved) await this.saveData(this.settings);
    }
    // One-time: the Cookbook form gets a Notes box above Ingredients. Only added when it is not there, and only once, so taking it out later sticks.
    if (!this.settings.migrations?.includes("cookbook-notes-v1")) {
      const cooked = this.settings.logTypes.find((t) => t.id === "cooked");
      const notes = DEFAULT_SETTINGS.logTypes.find((t) => t.id === "cooked")?.fields.find((f) => f.key === "notes");
      if (cooked && notes && !cooked.fields.some((f) => f.key === "notes")) {
        const at = cooked.fields.findIndex((f) => f.key === "ingredients");
        cooked.fields.splice(at >= 0 ? at : cooked.fields.length, 0, JSON.parse(JSON.stringify(notes)));
      }
      this.settings.migrations = [...(this.settings.migrations ?? []), "cookbook-notes-v1"];
      if (saved) await this.saveData(this.settings);
    }
    if (this.settings.libraryState) Object.assign(this.libraryState, this.settings.libraryState);
  }

  /** Remembers that a Home section was folded shut or opened. Does not refresh anything. */
  setCollapsed(id: string, collapsed: boolean): void {
    const rest = this.settings.collapsedSections.filter((x) => x !== id);
    this.settings.collapsedSections = collapsed ? [...rest, id] : rest;
    void this.saveData(this.settings);
  }

  /** Remembers which Home list was last shown. Does not refresh anything. */
  setHomeTab(tab: "recent" | "clipboard" | "queue" | "wishlist"): void {
    this.settings.homeTab = tab;
    void this.saveData(this.settings);
  }

  /** Notes created or last edited on today's month and day in earlier years. */
  getOnThisDay(): { file: TFile; year: number; kind: "created" | "modified" | "both" }[] {
    const sealed = this.sealedPaths();
    const byPath = new Map<string, TFile>();
    const items: DayItem[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (!["md", "canvas", "base"].includes(f.extension) || sealed.has(f.path) || f.path === this.settings.inboxPath || isExcluded(f, this.settings)) continue;
      const fm = f.extension === "md" ? (this.app.metadataCache.getFileCache(f)?.frontmatter as Record<string, unknown> | undefined) : undefined;
      const made = Date.parse(String(fm?.["created"] ?? ""));
      byPath.set(f.path, f);
      items.push({ path: f.path, created: Number.isFinite(made) ? made : f.stat.ctime, modified: f.stat.mtime });
    }
    return onThisDay(items, new Date()).map((h) => ({ file: byPath.get(h.path)!, year: h.year, kind: h.kind }));
  }

  /** Remembers how the Library was set up. Does not refresh anything. */
  persistLibrary(): void {
    const { category, groupKey, dateKey, layout } = this.libraryState;
    this.settings.libraryState = { category, groupKey, dateKey, layout };
    void this.saveData(this.settings);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.invalidate();
  }

  // ---- data access -------------------------------------------------------

  onDataChanged(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  invalidate(): void {
    this.taskCache = null;
    this.logCache = null;
    this.favCache = null;
    for (const fn of this.listeners) fn();
  }

  getLogs(): LogEntry[] {
    return (this.logCache ??= collectLogs(this.app, this.settings));
  }

  /**
   * Notes to review: everything filed under the clipboard category, plus notes that have a
   * category property but nothing in it. Newest created first.
   */
  getClipboard(): { file: TFile; created: number; unassigned: boolean }[] {
    const s = this.settings;
    const want = s.clipboardCategory.toLowerCase();
    const sealed = this.sealedPaths();
    const keys = [s.categoryProperty, "categories"];
    const out: { file: TFile; created: number; unassigned: boolean }[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (isExcluded(file, s) || file.path === s.inboxPath || sealed.has(file.path)) continue;
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
      if (!fm) continue;
      const cats = keys.flatMap((k) => (Array.isArray(fm[k]) ? (fm[k] as unknown[]) : fm[k] == null ? [] : [fm[k]])).map((v) => linkTarget(v).toLowerCase()).filter(Boolean);
      const hasKey = keys.some((k) => Object.prototype.hasOwnProperty.call(fm, k));
      const inClipboard = cats.includes(want);
      if (!inClipboard && !(hasKey && cats.length === 0)) continue;
      const made = Date.parse(String(fm["created"] ?? ""));
      out.push({ file, created: Number.isFinite(made) ? made : file.stat.ctime, unassigned: !inClipboard });
    }
    return out.sort((a, b) => b.created - a.created);
  }

  /** A note's first category, e.g. "Books", or undefined. */
  categoryOf(file: TFile): string | undefined {
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
    if (!fm) return undefined;
    return [fm[this.settings.categoryProperty], fm["categories"]].flatMap((v) => (Array.isArray(v) ? v : v == null ? [] : [v])).map(linkTarget).find(Boolean);
  }

  /** The files edited most recently: notes, canvases and bases. Sealed letters are left out. */
  getRecentlyModified(limit: number): TFile[] {
    const sealed = this.sealedPaths();
    return this.app.vault
      .getFiles()
      .filter((f) => ["md", "canvas", "base"].includes(f.extension) && !sealed.has(f.path))
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .slice(0, limit);
  }

  /** Words saved from Write on a given day (YYYY-MM-DD). */
  getWordsOn(date: string): number {
    return notesInCategory(this.app, this.settings, this.settings.writeCategory)
      .filter((n) => n.date === date)
      .reduce((sum, n) => sum + (typeof n.fm["words"] === "number" ? (n.fm["words"] as number) : 0), 0);
  }

  /** Notes marked status: draft (or draft: true), newest first. */
  getDrafts(): CatNote[] {
    const out: CatNote[] = [];
    const sealed = this.sealedPaths();
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (isExcluded(file, this.settings) || sealed.has(file.path)) continue;
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
      if (!fm) continue;
      if (String(fm["status"] ?? "").toLowerCase() === "draft" || isFlagged(fm["draft"])) out.push({ file, fm, date: noteDate(fm, file) });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }

  getFavorites(): FavoriteItem[] {
    const sealed = this.sealedPaths();
    return (this.favCache ??= collectFavorites(this.app, this.settings)).filter((f) => !sealed.has(f.file.path));
  }

  /** Every checkbox in the vault, wishlist included. Used by Search and Review. */
  async getAllTasks(): Promise<TaskItem[]> {
    if (!this.taskCache) this.taskCache = await collectTasks(this.app, this.settings);
    const sealed = this.sealedPaths();
    return sealed.size ? this.taskCache.filter((t) => !sealed.has(t.file.path)) : this.taskCache;
  }

  private isWishlist(file: TFile): boolean {
    return file.path === normalizePath(this.settings.wishlistNotePath);
  }

  /** The todos for the Tasks page and the Todos tab: everything except what is in the Wishlist note. */
  async getTasks(): Promise<TaskItem[]> {
    return (await this.getAllTasks()).filter((t) => !this.isWishlist(t.file));
  }

  /** Only the todos that live in the Wishlist note. */
  async getWishlistTasks(): Promise<TaskItem[]> {
    return (await this.getAllTasks()).filter((t) => this.isWishlist(t.file));
  }

  /** Letters to future you that have not arrived yet. The dashboard never shows their text. */
  sealedPaths(): Set<string> {
    const today = isoDate(new Date());
    return new Set(this.getLetters().filter((l) => l.deliver > today).map((l) => l.file.path));
  }

  // ---- navigation --------------------------------------------------------

  async activateView(which: PageId): Promise<void> {
    const type = PAGE_TYPES[which];
    const existing = this.app.workspace.getLeavesOfType(type)[0];
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  /** Switches a dashboard tab to another page, in the same tab. */
  async navigate(leaf: WorkspaceLeaf, which: PageId, state?: Record<string, unknown>): Promise<void> {
    await leaf.setViewState({ type: PAGE_TYPES[which], active: true, state });
  }

  async openFile(file: TFile, line?: number): Promise<void> {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file, line === undefined ? undefined : { eState: { line } });
  }

  async openInbox(): Promise<void> {
    const f = inboxFile(this.app, this.settings);
    if (!f) {
      new Notice(`There is no inbox yet. Capture something and ${this.settings.inboxPath} will be created.`);
      return;
    }
    await this.openFile(f);
  }

  openCaptureModal(): void {
    new CaptureModal(this.app, this).open();
  }

  openQuickThoughtModal(): void {
    new QuickThoughtModal(this.app, this).open();
  }

  /** Saves a quick thought in the Quick Thoughts folder. Returns true if it was saved. */
  async saveQuickThought(text: string): Promise<boolean> {
    if (!text.trim()) return false;
    const n = buildQuickThought(text, new Date(), { category: this.settings.quickThoughtCategory, categoryProperty: this.settings.categoryProperty });
    try {
      await this.createNote(n.filename, n.content, this.settings.quickThoughtFolder);
      return true;
    } catch (e) {
      new Notice(`Could not save the thought: ${(e as Error).message}`);
      return false;
    }
  }

  /** Opens "All Quick Thoughts" (the note you keep a Bases table in) in a new tab. */
  async openAllQuickThoughts(): Promise<void> {
    const path = normalizePath(`${this.settings.quickThoughtFolder}/All Quick Thoughts.md`);
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) await this.openFile(f);
    else new Notice(`Couldn't find "${path}". Create a note with that name and it will open from here.`);
  }

  openLogModal(typeId?: string): void {
    new LogModal(this.app, this, typeId).open();
  }

  openLetterModal(replyTo?: TFile): void {
    new LetterModal(this.app, this, replyTo).open();
  }

  openDecisionModal(): void {
    new DecisionModal(this.app, this).open();
  }

  async openLookBack(file: TFile): Promise<void> {
    const text = (await this.app.vault.cachedRead(file)).replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/\s+/g, " ").trim();
    new LookBackModal(this.app, this, file, text.length > 260 ? text.slice(0, 260) + "..." : text).open();
  }

  // ---- garden --------------------------------------------------------------

  private gardenSkipped(file: TFile): boolean {
    const skip = [this.settings.excludeFolders, this.settings.gardenExcludeFolders]
      .join(",")
      .split(",")
      .map((x) => x.trim().replace(/^\/+|\/+$/g, ""))
      .filter(Boolean);
    return file.path === this.settings.inboxPath || skip.some((f) => file.path.startsWith(f + "/"));
  }

  /** How many notes could be brought back, and which ones are shown today. */
  gardenToday(count: number, shuffle = 0): { picks: TFile[]; waiting: number } {
    const sealed = this.sealedPaths();
    const files = this.app.vault.getMarkdownFiles().filter((f) => !this.gardenSkipped(f) && !sealed.has(f.path));
    const byPath = new Map(files.map((f) => [f.path, f]));
    const cands: GardenCandidate[] = files.map((f) => ({ path: f.path, mtime: f.stat.mtime, size: f.stat.size }));
    const base = { nowMs: Date.now(), todayIso: isoDate(new Date()), days: this.settings.gardenDays, snoozed: this.settings.gardenSnoozed };
    const waiting = pickGarden(cands, { ...base, count: cands.length, seed: "all" }).length;
    const picks = pickGarden(cands, { ...base, count, seed: `${base.todayIso}#${shuffle}` }).map((c) => byPath.get(c.path)!);
    return { picks, waiting };
  }

  /** Hides a note from the Garden until a date, or for good. Only this plugin's settings change. */
  async snoozeGarden(file: TFile, until: string): Promise<void> {
    const prev = this.settings.gardenSnoozed[file.path];
    this.settings.gardenSnoozed = { ...this.settings.gardenSnoozed, [file.path]: until };
    await this.saveSettings();
    undoNotice(until === "never" ? `${file.basename} won't come back.` : `${file.basename} will come back later.`, async () => {
      const next = { ...this.settings.gardenSnoozed };
      if (prev) next[file.path] = prev; else delete next[file.path];
      this.settings.gardenSnoozed = next;
      await this.saveSettings();
    });
  }

  // ---- letters and decisions ----------------------------------------------

  /** Letters written to future you. `deliver` is the date they come back. */
  getLetters(): { file: TFile; deliver: string; written: string; kept: boolean }[] {
    return notesInCategory(this.app, this.settings, this.settings.letterCategory)
      .map((n) => ({ file: n.file, deliver: String(n.fm["deliver"] ?? "").slice(0, 10), written: n.date, kept: isFlagged(n.fm["kept"]) }))
      .filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.deliver))
      .sort((a, b) => a.deliver.localeCompare(b.deliver));
  }

  getDecisions(): { file: TFile; status: string; lookback: string; decided: string; outcome?: string }[] {
    return notesInCategory(this.app, this.settings, this.settings.decisionCategory)
      .map((n) => ({
        file: n.file,
        status: String(n.fm["status"] ?? "open").toLowerCase(),
        lookback: String(n.fm["lookback"] ?? "").slice(0, 10),
        decided: String(n.fm["decided"] ?? n.date).slice(0, 10),
        outcome: n.fm["outcome"] ? String(n.fm["outcome"]) : undefined,
      }))
      .sort((a, b) => a.lookback.localeCompare(b.lookback));
  }

  /** Hides an arrived letter from Home. Sets kept: true on that one note. */
  async keepLetter(file: TFile): Promise<void> {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm["kept"] = true; });
    undoNotice(`Kept ${file.basename}.`, async () => {
      await this.app.fileManager.processFrontMatter(file, (fm) => { delete fm["kept"]; });
    });
  }

  /** Records how a decision turned out. One note changes, and Undo puts it back exactly. */
  async applyLookBack(file: TFile, outcome: Outcome, text: string, askAgain?: string): Promise<void> {
    const before = await this.app.vault.read(file);
    const today = isoDate(new Date());
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (askAgain) fm["lookback"] = askAgain;
      else { fm["status"] = "reviewed"; fm["outcome"] = outcome; fm["reviewed"] = today; }
    });
    if (text.trim() || !askAgain) await this.app.vault.process(file, (d) => d.replace(/\n*$/, "\n") + lookBackSection(today, outcome, text));
    const after = await this.app.vault.read(file);
    undoNotice(askAgain ? "Will ask again later." : `Saved: ${outcome}.`, async () => {
      if ((await this.app.vault.read(file)) !== after) throw new Error("the note has changed since");
      await this.app.vault.modify(file, before);
    });
  }

  // ---- actions that write -----------------------------------------------

  /** Adds a plain bullet to the top of the inbox note (your Random Notes). Returns true if it was saved. */
  async capture(input: string): Promise<boolean> {
    const text = input.trim();
    if (!text) return false;
    const line = `- ${text}`;
    try {
      const file = await appendLine(this.app, this.settings, line);
      undoNotice(`Added to ${file.basename}.`, async () => {
        if (!(await removeLine(this.app, file, line))) throw new Error("the line has changed since");
      });
      return true;
    } catch (e) {
      new Notice(`Could not add it: ${(e as Error).message}`);
      return false;
    }
  }

  // ---- Running daily log -------------------------------------------------------

  /**
   * Opens the running daily log in a new tab, at today's day. If the top-most day is not today, a
   * new day is added at the top first (with Undo). If the note does not exist yet it is created.
   */
  async openToday(): Promise<void> {
    const path = normalizePath(this.settings.dailyLogPath);
    const now = new Date();
    try {
      const found = this.app.vault.getAbstractFileByPath(path);
      if (!(found instanceof TFile)) {
        const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        await ensureFolder(this.app, folder);
        const created = await this.app.vault.create(path, buildDaySection(now));
        new Notice(`Created ${path} with today's day.`);
        await this.openFile(created, 1);
        return;
      }
      const file: TFile = found;
      let result = addTodaySection("", now);
      await this.app.vault.process(file, (data) => {
        result = addTodaySection(data, now);
        return result.text;
      });
      if (result.added) {
        const note = file;
        const inserted = result.section;
        undoNotice(`Added today to ${note.basename}.`, async () => {
          let removed = false;
          await this.app.vault.process(note, (data) => {
            const at = data.indexOf(inserted);
            if (at < 0) return data;
            removed = true;
            return data.slice(0, at) + data.slice(at + inserted.length);
          });
          if (!removed) throw new Error("the note has changed since");
        });
      }
      await this.openFile(file, result.line);
    } catch (e) {
      new Notice(`Could not open the daily log: ${(e as Error).message}`);
    }
  }

  // ---- Queue: one note per item ---------------------------------------------

  private queueHashes = new Map<string, number>();
  private queueTimers = new Map<string, number>();
  /** How long after the last edit before "modified" is stamped, so typing does not rewrite the note again and again. */
  queueSettleMs = 6000;

  /** The Queue folder, or null until one is chosen in settings. */
  queueFolder(): string | null {
    const f = normalizePath(this.settings.queueFolder.trim());
    return f && f !== "/" ? f : null;
  }

  isQueueNote(file: TFile): boolean {
    const f = this.queueFolder();
    return !!f && file.extension === "md" && inFolder(file.path, f);
  }

  getQueue(): QueueItem[] {
    const f = this.queueFolder();
    return f ? collectQueue(this.app, f) : [];
  }

  openQueueItem(file: TFile): void {
    new QueueItemModal(this.app, this, file).open();
  }

  /** Opens the plugin's settings page, if Obsidian lets us. */
  openPluginSettings(): void {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    try {
      setting?.open();
      setting?.openTabById(this.manifest.id);
    } catch {
      new Notice("Open Settings, then Personal Dashboard, to choose the Queue folder.");
    }
  }

  /**
   * Adds an item from what was typed in an "Add to Queue" box, understanding `!1` to `!5` as the
   * effort ("Continue with downsizing !5"). Returns the new note, or null if nothing was added.
   */
  async addQueueFromText(text: string, status: Status): Promise<TFile | null> {
    const { title, effort } = parseQueueInput(text);
    if (!title) {
      if (text.trim()) new Notice("Add a title as well as the effort, for example: Call Sam !3");
      return null;
    }
    return this.createQueueItem(title, status, "", effort);
  }

  /** Adds a new item (a new note) to the Queue with the given status. */
  async createQueueItem(title: string, status: Status, body = "", effort?: number): Promise<TFile | null> {
    const folder = this.queueFolder();
    if (!folder) {
      new Notice("Choose a Queue folder in the plugin settings first.");
      return null;
    }
    if (!title.trim()) return null;
    try {
      const n = buildQueueNote({ title: title.trim().replace(/\s+/g, " "), status, body, effort }, new Date());
      const file = await createUniqueNote(this.app, folder, n.filename, n.content);
      await this.rememberQueueNote(file);
      await this.waitForProperties(file);
      undoNotice(`Added "${file.basename}" to ${status}${effort ? ` (effort ${effort})` : ""}.`, async () => { await this.app.fileManager.trashFile(file); });
      return file;
    } catch (e) {
      new Notice(`Could not add the item: ${(e as Error).message}`);
      return null;
    }
  }

  /** Waits (briefly) until Obsidian has read a new note's properties, so the lists show it under the right status straight away. */
  private waitForProperties(file: TFile, ms = 1500): Promise<void> {
    const ready = () => this.app.metadataCache.getFileCache(file)?.frontmatter?.["status"] !== undefined;
    if (ready()) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { window.clearTimeout(timer); this.app.metadataCache.offref(ref); resolve(); };
      const ref = this.app.metadataCache.on("changed", (f) => { if (f.path === file.path) done(); });
      const timer = window.setTimeout(done, ms);
    });
  }

  /** Moves an item to another status. Sets the completed date when it goes to Completed and clears it when it leaves. Undo puts it back. */
  async setQueueStatus(file: TFile, status: Status): Promise<void> {
    let before: Record<string, unknown> = {};
    let same = false;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (normalizeStatus(fm["status"]) === status && fm["status"] !== undefined) { same = true; return; }
      before = { status: fm["status"], completed: fm["completed"], modified: fm["modified"] };
      applyStatus(fm, status, new Date());
    });
    if (same) return;
    await this.rememberQueueNote(file);
    undoNotice(`Moved "${file.basename}" to ${status}.`, async () => {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        for (const [k, v] of Object.entries(before)) { if (v === undefined) delete fm[k]; else fm[k] = v; }
      });
      await this.rememberQueueNote(file);
    });
  }

  /**
   * Saves the edit popup: renames the note if the title changed, replaces its body (the note body
   * is the item's body), and updates status and effort. Nothing is written when nothing changed.
   */
  async saveQueueItem(file: TFile, edits: { title: string; body: string; status: Status; effort?: number }): Promise<void> {
    const now = new Date();
    let changed = false;

    const wanted = safeFileName(edits.title) || "Untitled";
    if (wanted !== file.basename) {
      const dir = file.parent && !file.parent.isRoot() ? file.parent.path + "/" : "";
      let path = normalizePath(`${dir}${wanted}.md`);
      for (let n = 2; this.app.vault.getAbstractFileByPath(path) && path !== file.path; n++) path = normalizePath(`${dir}${wanted} ${n}.md`);
      if (path !== file.path) {
        await this.app.fileManager.renameFile(file, path);
        changed = true;
      }
    }

    const data = await this.app.vault.read(file);
    if (bodyOf(data).replace(/\s+$/, "") !== edits.body.replace(/\s+$/, "")) {
      await this.app.vault.process(file, (d) => replaceBody(d, edits.body));
      changed = true;
    }

    const cache = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
    const statusChanged = normalizeStatus(cache?.["status"]) !== edits.status || cache?.["status"] === undefined;
    const effortChanged = parseEffort(cache?.["effort"]) !== edits.effort;
    if (statusChanged || effortChanged || changed) {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        if (statusChanged) applyStatus(fm, edits.status, now);
        else fm["modified"] = isoDateTime(now);
        fm["effort"] = edits.effort ?? null;
      });
    }
    await this.rememberQueueNote(file);
  }

  /** Remembers what a Queue note looked like (ignoring "modified"), so a later change can be called a real edit. */
  async rememberQueueNote(file: TFile): Promise<void> {
    if (!this.isQueueNote(file)) return;
    try {
      this.queueHashes.set(file.path, hashText(withoutModified(await this.app.vault.read(file))));
    } catch { /* the note was removed */ }
  }

  private async rememberAllQueue(): Promise<void> {
    const folder = this.queueFolder();
    if (!folder) return;
    for (const f of this.app.vault.getMarkdownFiles()) if (inFolder(f.path, folder) && !this.queueHashes.has(f.path)) await this.rememberQueueNote(f);
  }

  private onQueueModify(file: TFile): void {
    if (!this.isQueueNote(file)) return;
    window.clearTimeout(this.queueTimers.get(file.path));
    this.queueTimers.set(file.path, window.setTimeout(() => { this.queueTimers.delete(file.path); void this.reconcileQueueNote(file); }, this.queueSettleMs));
  }

  /**
   * After a Queue note has settled: if its text or properties really changed, stamp "modified";
   * and keep "completed" in step with the status, even when the status was edited by hand.
   * Stamping "modified" itself does not count as an edit.
   */
  async reconcileQueueNote(file: TFile): Promise<void> {
    if (!this.isQueueNote(file) || !this.app.vault.getAbstractFileByPath(file.path)) return;
    const data = await this.app.vault.read(file);
    const hash = hashText(withoutModified(data));
    const prev = this.queueHashes.get(file.path);
    this.queueHashes.set(file.path, hash);
    const edited = prev !== undefined && prev !== hash;

    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
    const hasStatus = fm?.["status"] !== undefined && fm?.["status"] !== null;
    const status = normalizeStatus(fm?.["status"]);
    const needDone = hasStatus && status === "Completed" && !dateMs(fm?.["completed"]);
    const needClear = hasStatus && status !== "Completed" && !!fm?.["completed"];
    if (!edited && !needDone && !needClear) return;

    await this.app.fileManager.processFrontMatter(file, (f) => {
      const stamp = isoDateTime(new Date());
      if (needDone) f["completed"] = stamp;
      if (needClear) f["completed"] = null;
      if (edited) f["modified"] = stamp;
    });
    await this.rememberQueueNote(file);
  }

  /** Adds an open checkbox todo to a note (at the bottom), dated today. Used by the Wishlist tab. Returns true if it was added. */
  async addTodo(input: string, notePath: string): Promise<boolean> {
    const text = input.trim().replace(/\s+/g, " ");
    if (!text) return false;
    const line = `- [ ] ${text} ➕ ${isoDate(new Date())}`;
    try {
      const file = await appendToPath(this.app, notePath, line, "bottom");
      undoNotice(`Added to ${file.basename}.`, async () => {
        if (!(await removeLine(this.app, file, line))) throw new Error("the line has changed since");
      });
      return true;
    } catch (e) {
      new Notice(`Could not add the todo: ${(e as Error).message}`);
      return false;
    }
  }

  /** Creates a new note from Home and opens it in a new tab so you can keep writing. */
  async createQuickNote(title: string, body: string, category: string = this.settings.clipboardCategory): Promise<boolean> {
    if (!title.trim() && !body.trim()) return false;
    const n = buildQuickNote(title, body, new Date(), { category, categoryProperty: this.settings.categoryProperty });
    try {
      const file = await this.createNote(n.filename, n.content);
      await this.app.workspace.getLeaf("tab").openFile(file);
      return true;
    } catch (e) {
      new Notice(`Could not create the note: ${(e as Error).message}`);
      return false;
    }
  }

  /** Creates a new note in the notes folder, with Undo. Never touches an existing note. */
  async createNote(filename: string, content: string, folder: string = this.settings.logsFolder): Promise<TFile> {
    const file = await createUniqueNote(this.app, folder, filename, content);
    undoNotice(`Saved ${file.basename}.`, async () => {
      await this.app.fileManager.trashFile(file);
    });
    return file;
  }

  /**
   * Moves a note to the trash the way Obsidian's own delete does (following your "Deleted files" setting),
   * then offers Undo, which puts the note's text back at the same place.
   */
  async trashNote(file: TFile): Promise<void> {
    const path = file.path;
    const name = file.basename;
    let text: string | null = null;
    try {
      text = file.extension === "md" ? await this.app.vault.read(file) : null;
    } catch { /* it cannot be read; it can still be trashed */ }
    try {
      await this.app.fileManager.trashFile(file);
    } catch (e) {
      new Notice(`Could not move "${name}" to the trash: ${(e as Error).message}`);
      return;
    }
    undoNotice(`Moved "${name}" to the trash.`, async () => {
      if (text === null) throw new Error("this kind of file can't be put back from here, so look in your trash");
      if (this.app.vault.getAbstractFileByPath(path)) throw new Error("something else is at that place now");
      await this.app.vault.create(path, text);
    }, 15000);
  }

  /** Where a new log of this type is saved. Recipes have their own folder. */
  logFolder(type: LogType): string {
    return type.id === "cooked" && this.settings.cookbookFolder.trim() ? this.settings.cookbookFolder.trim() : this.settings.logsFolder;
  }

  async saveLog(filename: string, content: string, type: LogType): Promise<TFile> {
    return this.createNote(filename, content, this.logFolder(type));
  }

  // ---- habits --------------------------------------------------------------

  /** Makes the Habits folder if it is missing. */
  async ensureHabitsFolder(): Promise<void> {
    const folder = normalizePath(this.settings.habitsFolder.trim());
    if (!folder || folder === "/") return;
    try {
      await ensureFolder(this.app, folder);
    } catch (e) {
      new Notice(`Could not create the Habits folder "${folder}": ${(e as Error).message}`);
    }
  }

  /** Every habit note (active or not), in the order set by each note's order property. */
  getHabits(): { file: TFile; data: HabitData }[] {
    const folder = normalizePath(this.settings.habitsFolder.trim() || "Habits");
    const out: { file: TFile; data: HabitData }[] = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(`${folder}/`)) continue;
      const fm = (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
      out.push({
        file: f,
        data: { name: f.basename, active: parseActive(fm["active"]), color: cleanColor(fm["color"]), order: parseOrder(fm["order"]), done: parseDone(fm["checked"]) },
      });
    }
    return sortHabits(out);
  }

  /** Makes the note for a new habit (last in the order) and opens it in a new tab. */
  async addHabit(name: string): Promise<TFile | null> {
    const clean = name.trim();
    if (!clean) return null;
    const habits = this.getHabits();
    const next = habits.reduce((m, h) => (h.data.order < Number.MAX_SAFE_INTEGER ? Math.max(m, h.data.order) : m), 0) + 1;
    const note = buildHabitNote(clean, next, new Date());
    const file = await createUniqueNote(this.app, normalizePath(this.settings.habitsFolder.trim() || "Habits"), note.filename, note.content);
    this.invalidate();
    await this.openFile(file);
    return file;
  }

  /** Checks a day off for a habit, or takes the check away if it was there. */
  async toggleHabitDay(file: TFile, day: string): Promise<void> {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm["checked"] = toggleDay(fm["checked"], day); });
  }

  /** Moves a habit up or down on Home by swapping places with its neighbour. */
  async moveHabit(file: TFile, dir: -1 | 1): Promise<void> {
    const all = this.getHabits();
    const at = all.findIndex((h) => h.file.path === file.path);
    const to = at + dir;
    if (at < 0 || to < 0 || to >= all.length) return;
    [all[at], all[to]] = [all[to], all[at]];
    // Number them all 1..n so ties and missing numbers get sorted out too.
    for (let i = 0; i < all.length; i++) {
      if (all[i].data.order === i + 1) continue;
      await this.app.fileManager.processFrontMatter(all[i].file, (fm) => { fm["order"] = i + 1; });
    }
    this.invalidate();
  }

  /** Makes the Cookbook folder if it is missing. Runs when the plugin loads and when the setting changes. */
  async ensureCookbookFolder(): Promise<void> {
    const folder = normalizePath(this.settings.cookbookFolder.trim());
    if (!folder || folder === "/") return;
    try {
      await ensureFolder(this.app, folder);
    } catch (e) {
      new Notice(`Could not create the Cookbook folder "${folder}": ${(e as Error).message}`);
    }
  }

  /**
   * Marks the given open tasks done, with today's done date. Lines are checked before they are
   * changed; a task whose line has moved or changed is skipped. Returns how many were changed
   * and a function that puts every one of them back.
   */
  async completeTasks(items: TaskItem[]): Promise<{ count: number; notes: number; undo: () => Promise<void> }> {
    const now = new Date();
    const norm = (x: string) => x.replace(/\r$/, "");
    const byFile = new Map<TFile, TaskItem[]>();
    for (const t of items) {
      if (t.info.state !== "open") continue;
      if (!byFile.has(t.file)) byFile.set(t.file, []);
      byFile.get(t.file)!.push(t);
    }
    const changes: { file: TFile; before: string; after: string }[] = [];
    for (const [file, tasks] of byFile) {
      tasks.sort((a, b) => a.line - b.line);
      await this.app.vault.process(file, (data) => {
        const lines = data.split("\n");
        const used = new Set<number>();
        for (const t of tasks) {
          let idx = !used.has(t.line) && norm(lines[t.line] ?? "") === t.raw ? t.line : lines.findIndex((l, i) => !used.has(i) && norm(l) === t.raw);
          if (idx < 0) continue;
          const before = lines[idx];
          const after = toggleLine(before, now);
          if (after === before) continue;
          lines[idx] = after;
          used.add(idx);
          changes.push({ file, before, after });
        }
        return lines.join("\n");
      });
    }
    const undo = async () => {
      const back = new Map<TFile, { before: string; after: string }[]>();
      for (const c of changes) {
        if (!back.has(c.file)) back.set(c.file, []);
        back.get(c.file)!.push(c);
      }
      for (const [file, list] of back) {
        await this.app.vault.process(file, (data) => {
          const lines = data.split("\n");
          const used = new Set<number>();
          for (const c of list) {
            const idx = lines.findIndex((l, i) => !used.has(i) && l === c.after);
            if (idx >= 0) { lines[idx] = c.before; used.add(idx); }
          }
          return lines.join("\n");
        });
      }
    };
    return { count: changes.length, notes: new Set(changes.map((c) => c.file)).size, undo };
  }

  /** Ticks or unticks one task line, checking that the line is still where we expect. */
  async toggleTask(t: TaskItem): Promise<void> {
    const now = new Date();
    let before = "";
    let after = "";
    let found = false;
    await this.app.vault.process(t.file, (data) => {
      const lines = data.split("\n");
      const norm = (s: string) => s.replace(/\r$/, "");
      let idx = norm(lines[t.line] ?? "") === t.raw ? t.line : lines.findIndex((l) => norm(l) === t.raw);
      if (idx < 0) return data;
      before = lines[idx];
      after = toggleLine(before, now);
      lines[idx] = after;
      found = true;
      return lines.join("\n");
    });
    if (!found) {
      new Notice("That note changed. Refreshing the list.");
      this.invalidate();
      return;
    }
    const wasOpen = !/\[[xX]\]/.test(before);
    undoNotice(wasOpen ? "Marked as done." : "Marked as not done.", async () => {
      let ok = false;
      await this.app.vault.process(t.file, (data) => {
        const lines = data.split("\n");
        const idx = lines.findIndex((l) => l.replace(/\r$/, "") === after.replace(/\r$/, ""));
        if (idx < 0) return data;
        lines[idx] = before;
        ok = true;
        return lines.join("\n");
      });
      if (!ok) throw new Error("the task has changed since");
    });
  }

  isFavorite(file: TFile): boolean {
    if (file.extension !== "md") return this.settings.favoriteFiles.includes(file.path);
    return isFlagged(this.app.metadataCache.getFileCache(file)?.frontmatter?.[this.settings.favoriteProperty]);
  }

  /** Canvases and other non-note files have no properties, so their favorites are remembered in the plugin's settings. */
  private async toggleFavoriteFile(file: TFile): Promise<void> {
    const had = this.settings.favoriteFiles.includes(file.path);
    const set = async (on: boolean) => {
      const rest = this.settings.favoriteFiles.filter((p) => p !== file.path);
      this.settings.favoriteFiles = on ? [...rest, file.path] : rest;
      await this.saveSettings();
    };
    await set(!had);
    undoNotice(had ? `Removed ${file.basename} from favorites.` : `Added ${file.basename} to favorites.`, () => set(had));
  }

  /** Flags or unflags one note by changing only its favorite property. Undo restores it. */
  async toggleFavorite(file: TFile): Promise<void> {
    if (file.extension !== "md") return this.toggleFavoriteFile(file);
    const prop = this.settings.favoriteProperty;
    let nowOn = false;
    try {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        if (isFlagged(fm[prop])) {
          delete fm[prop];
          nowOn = false;
        } else {
          fm[prop] = true;
          nowOn = true;
        }
      });
    } catch (e) {
      new Notice(`Could not change favorite: ${(e as Error).message}`);
      return;
    }
    undoNotice(nowOn ? `Added ${file.basename} to favorites.` : `Removed ${file.basename} from favorites.`, async () => {
      await this.app.fileManager.processFrontMatter(file, (fm) => {
        if (nowOn) delete fm[prop];
        else fm[prop] = true;
      });
    });
  }
}
