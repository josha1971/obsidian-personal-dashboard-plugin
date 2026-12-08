import { MarkdownRenderer, Menu, Platform, TFile, WorkspaceLeaf, setIcon, setTooltip } from "obsidian";
import { ConfirmModal } from "../modals";
import type DashboardPlugin from "../main";
import { DashView } from "./base";
import { CollectionConfig } from "../collections";
import { friendlyDate } from "../dates";
import { formatRating, hostOf, ratingMaxOf, starsFor } from "../logs";
import { bodyOf } from "../queue";
import type { LogEntry } from "../store";
import { printRecipes } from "../print";
import { chip, iconButton } from "../ui";

interface Item { file: TFile; title: string; source: string; entry: LogEntry }

/** What to show about an entry beside its title: a link, a few words (mood, kind...), and a rating. */
function describe(e: LogEntry): { chips: string[]; rating?: string } {
  const chips: string[] = [];
  // A choice that picks the category (Movie / TV show) is shown from the category the note has.
  const mapped = e.type.fields.find((f) => f.categoryMap);
  const kind = mapped && Object.entries(mapped.categoryMap!).find(([, cat]) => cat.toLowerCase() === e.category.toLowerCase())?.[0];
  if (kind) chips.push(kind);
  for (const f of e.type.fields) {
    if (f.categoryMap || f.key === "source" || (f.kind !== "choice" && f.kind !== "text")) continue;
    const v = String(e.fm[f.key] ?? "").trim();
    if (v) chips.push(v);
  }
  let rating: string | undefined;
  if (e.rating !== undefined) {
    const max = ratingMaxOf(e.type);
    rating = max === 5 && e.rating <= 5 ? starsFor(e.rating, 5) : formatRating(e.rating, max);
  }
  return { chips, rating };
}

/**
 * A page for one kind of log (recipes, journal entries, books...): a list on the left (the most recently edited first),
 * and the selected entry on the right as a clean card. The Cookbook can also pick recipes and print them.
 */
abstract class CollectionView extends DashView {
  protected cfg!: CollectionConfig;
  private selected = "";
  private search = "";
  private checked = new Set<string>();
  private contents = true;
  /** On a phone the list and the entry take turns: this says the entry is showing. */
  private detail = false;
  private refocus = false;

  private items(): Item[] {
    return this.plugin
      .getLogs()
      .filter((l) => this.cfg.typeIds.includes(l.type.id))
      .map((l) => ({ file: l.file, title: l.file.basename, source: String(l.fm["source"] ?? "").trim(), entry: l }))
      // Newest edit first. Printing follows the same order.
      .sort((a, b) => b.file.stat.mtime - a.file.stat.mtime || a.title.localeCompare(b.title));
  }

  protected async render(isCurrent: () => boolean): Promise<void> {
    const all = this.items();
    const q = this.search.trim().toLowerCase();
    const shown = all.filter((r) => !q || r.title.toLowerCase().includes(q));
    if (!all.some((r) => r.file.path === this.selected)) this.selected = shown[0]?.file.path ?? all[0]?.file.path ?? "";
    for (const p of [...this.checked]) if (!all.some((r) => r.file.path === p)) this.checked.delete(p);
    const current = all.find((r) => r.file.path === this.selected);
    const body = current ? bodyOf(await this.app.vault.cachedRead(current.file)).trim() : "";
    if (!isCurrent()) return;

    const el = this.contentEl;
    el.empty();
    this.renderNav(el);
    const head = el.createDiv({ cls: "pd-page-head" });
    const t = head.createDiv();
    t.createDiv({ cls: "pd-kicker", text: `${all.length} ${all.length === 1 ? this.cfg.noun[0] : this.cfg.noun[1]}, ${this.cfg.kicker}` });
    t.createEl("h1", { cls: "pd-title", text: this.cfg.title });
    const act = head.createDiv({ cls: "pd-actions" });
    iconButton(act, "plus", this.cfg.addLabel, () => this.plugin.openLogModal(this.cfg.typeIds[0]), "mod-cta");

    if (!all.length) {
      el.createDiv({ cls: "pd-empty", text: this.cfg.emptyText });
      return;
    }

    // A phone has no room for both: it shows the list, and tapping an entry shows the card with a Back button.
    const phone = Platform.isPhone || (Platform.isMobile && window.innerWidth <= 700);
    const showList = !phone || !this.detail;
    const showCard = !phone || this.detail;
    const layout = el.createDiv({ cls: "pd-cookbook" });
    layout.toggleClass("is-phone", phone);

    // Left: find a recipe, pick some to print
    const side = showList ? layout.createDiv({ cls: "pd-cookbook-side" }) : createDiv();
    const search = side.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: `Search ${this.cfg.noun[1]}` } });
    search.value = this.search;
    search.addEventListener("input", () => {
      this.search = search.value;
      this.refocus = true;
      window.clearTimeout(this.typing);
      this.typing = window.setTimeout(() => void this.refresh(), 200);
    });
    const printable = this.cfg.printable;
    const canPrint = printable && !Platform.isMobile;
    let printPicked: HTMLElement | null = null;
    if (this.refocus) { this.refocus = false; search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
    const tools = printable ? side.createDiv({ cls: "pd-cookbook-tools" }) : null;
    if (tools) {
      tools.createSpan({ text: `${this.checked.size} picked`, cls: "pd-muted" });
      const allBtn = tools.createEl("button", { text: "Pick all", cls: "pd-link" });
      allBtn.addEventListener("click", () => { for (const r of shown) this.checked.add(r.file.path); void this.refresh(); });
      const noneBtn = tools.createEl("button", { text: "None", cls: "pd-link" });
      noneBtn.addEventListener("click", () => { this.checked.clear(); void this.refresh(); });
    }

    const today = new Date();
    const list = side.createDiv({ cls: "pd-cookbook-list" });
    if (!shown.length) list.createDiv({ cls: "pd-empty", text: `No ${this.cfg.noun[0]} matches.` });
    for (const r of shown) {
      const row = list.createDiv({ cls: "pd-cookbook-row" });
      row.toggleClass("is-active", r.file.path === this.selected);
      if (tools) {
        const box = row.createEl("input", { type: "checkbox", cls: "pd-cookbook-check" });
        box.checked = this.checked.has(r.file.path);
        setTooltip(box, "Pick this recipe to print with others", { delay: 400 });
        box.addEventListener("click", (e) => e.stopPropagation());
        box.addEventListener("change", () => {
          if (box.checked) this.checked.add(r.file.path); else this.checked.delete(r.file.path);
          tools.firstElementChild?.setText(`${this.checked.size} picked`);
          printPicked?.toggleClass("is-disabled", this.checked.size === 0);
        });
      }
      const name = row.createDiv({ cls: "pd-cookbook-name" });
      name.createDiv({ text: r.title, cls: "pd-cookbook-title" });
      const bits = describe(r.entry);
      const sub = [r.source ? hostOf(r.source) : "", ...bits.chips, bits.rating ?? "", this.cfg.showDate ? friendlyDate(r.entry.date, today) : ""].filter(Boolean);
      if (sub.length) name.createDiv({ text: sub.join(" \u00b7 "), cls: "pd-muted pd-cookbook-host" });
      row.addEventListener("click", () => { this.selected = r.file.path; this.detail = true; void this.refresh(); });
      // Right-click (or the ... button, which is also how a phone gets the menu)
      row.addEventListener("contextmenu", (e) => this.openMenu(e, r));
      const more = row.createEl("button", { text: "\u22ef", cls: "pd-cookbook-more", attr: { "aria-label": "More options", type: "button" } });
      setTooltip(more, canPrint ? "More options: open, print, move to trash" : "More options: open, move to trash", { delay: 400 });
      more.addEventListener("click", (e) => { e.stopPropagation(); this.openMenu(e, r); });
    }

    // Print controls (Cookbook only; printing is a computer thing, so a phone does not get them)
    if (canPrint) {
      const printBar = side.createDiv({ cls: "pd-cookbook-print" });
      printPicked = printBar.createEl("button", { text: "Print picked", cls: "pd-btn" });
      printPicked.toggleClass("is-disabled", this.checked.size === 0);
      setTooltip(printPicked, "Prints the recipes you ticked, one per page", { delay: 300 });
      printPicked.addEventListener("click", () => void printRecipes(this.plugin, all.filter((r) => this.checked.has(r.file.path)).map((r) => r.file), { contents: this.contents }));
      const printAll = printBar.createEl("button", { text: `Print all ${all.length}`, cls: "pd-btn" });
      setTooltip(printAll, "Prints the whole binder, one recipe per page", { delay: 300 });
      printAll.addEventListener("click", () => void printRecipes(this.plugin, all.map((r) => r.file), { contents: this.contents }));
      const toc = printBar.createEl("label", { cls: "pd-cookbook-toc" });
      const tocBox = toc.createEl("input", { type: "checkbox" });
      tocBox.checked = this.contents;
      tocBox.addEventListener("change", () => { this.contents = tocBox.checked; });
      toc.createSpan({ text: "Add a contents page" });
    }

    // Right: the entry, as a clean card
    if (!showCard) return;
    const card = layout.createDiv({ cls: "pd-cookbook-main" });
    if (!current) return;
    const bar = card.createDiv({ cls: "pd-actions pd-recipe-actions" });
    if (phone) iconButton(bar, "arrow-left", `All ${this.cfg.noun[1]}`, () => { this.detail = false; void this.refresh(); });
    if (canPrint) iconButton(bar, "printer", "Print this recipe", () => void printRecipes(this.plugin, [current.file], { contents: false }));
    iconButton(bar, "arrow-up-right", "Open note", () => void this.plugin.openFile(current.file));
    const paper = card.createDiv({ cls: "pd-recipe-card" });
    paper.createEl("h2", { text: current.title, cls: "pd-recipe-title" });
    if (current.source) {
      const src = paper.createDiv({ cls: "pd-recipe-source" });
      if (/^https?:\/\//i.test(current.source)) {
        setIcon(src.createSpan({ cls: "pd-btn-icon" }), "link");
        src.createEl("a", { text: hostOf(current.source), href: current.source, attr: { target: "_blank", rel: "noopener" } });
      } else src.createSpan({ text: current.source });
    }
    const cb = describe(current.entry);
    if (cb.chips.length || cb.rating || this.cfg.showDate) {
      const meta = paper.createDiv({ cls: "pd-recipe-meta" });
      for (const c of cb.chips) chip(meta, c, "is-type");
      if (cb.rating) meta.createSpan({ text: cb.rating, cls: "pd-recipe-rating" });
      if (this.cfg.showDate) meta.createSpan({ text: friendlyDate(current.entry.date, today), cls: "pd-muted" });
    }
    const text = paper.createDiv({ cls: "pd-recipe-body" });
    await MarkdownRenderer.render(this.app, body || "*Nothing written yet. Open the note to add something.*", text, current.file.path, this);
  }

  private openMenu(e: MouseEvent, r: Item): void {
    e.preventDefault();
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Open note").setIcon("arrow-up-right").onClick(() => void this.plugin.openFile(r.file)));
    if (this.cfg.printable && !Platform.isMobile) {
      menu.addItem((i) => i.setTitle("Print this recipe").setIcon("printer").onClick(() => void printRecipes(this.plugin, [r.file], { contents: false })));
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("Move to trash").setIcon("trash-2").setWarning(true).onClick(() => this.confirmTrash(r)));
    menu.showAtMouseEvent(e);
  }

  /** Asks first. The note goes to the trash, and there is an Undo right after. */
  private confirmTrash(r: Item): void {
    new ConfirmModal(this.app, {
      title: `Move "${r.title}" to the trash?`,
      lines: [
        "The note goes to your trash, the same as deleting it in Obsidian's file list. You can undo it right after.",
      ],
      confirm: "Move to trash",
      onConfirm: () => this.plugin.trashNote(r.file),
    }).open();
  }

  private typing = 0;
}

/** A page class for one kind of log. Each page is its own view so it can have its own tab and command. */
export function createCollectionView(cfg: CollectionConfig) {
  return class extends CollectionView {
    protected cfg = cfg;
    constructor(leaf: WorkspaceLeaf, plugin: DashboardPlugin) { super(leaf, plugin); }
    // From the closure, not this.cfg: Obsidian may ask before the fields are set.
    getViewType() { return cfg.viewType; }
    getDisplayText() { return cfg.title; }
    getIcon() { return cfg.icon; }
  };
}
