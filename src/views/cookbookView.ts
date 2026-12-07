import { Menu, Platform, TFile, WorkspaceLeaf, setIcon, setTooltip } from "obsidian";
import { ConfirmModal } from "../modals";
import type DashboardPlugin from "../main";
import { DashView } from "./base";
import { VIEW_COOKBOOK } from "../constants";
import { hostOf } from "../logs";
import { bodyOf } from "../queue";
import { printRecipes } from "../print";
import { iconButton } from "../ui";
import { MarkdownRenderer } from "obsidian";

interface Recipe { file: TFile; title: string; source: string }

/** A binder for the recipes (the most recently edited first): read through them, pick some, and print them in a clean layout. */
export class CookbookView extends DashView {
  private selected = "";
  private search = "";
  private checked = new Set<string>();
  private contents = true;

  constructor(leaf: WorkspaceLeaf, plugin: DashboardPlugin) { super(leaf, plugin); }
  getViewType() { return VIEW_COOKBOOK; }
  getDisplayText() { return "Cookbook"; }
  getIcon() { return "book-marked"; }

  private recipes(): Recipe[] {
    return this.plugin
      .getLogs()
      .filter((l) => l.type.id === "cooked")
      .map((l) => ({ file: l.file, title: l.file.basename, source: String(l.fm["source"] ?? "").trim() }))
      // Newest edit first. Printing follows the same order.
      .sort((a, b) => b.file.stat.mtime - a.file.stat.mtime || a.title.localeCompare(b.title));
  }

  protected async render(isCurrent: () => boolean): Promise<void> {
    const all = this.recipes();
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
    t.createDiv({ cls: "pd-kicker", text: `${all.length} ${all.length === 1 ? "recipe" : "recipes"}, ready to read and print` });
    t.createEl("h1", { cls: "pd-title", text: "Cookbook" });
    const act = head.createDiv({ cls: "pd-actions" });
    iconButton(act, "plus", "Add a recipe", () => this.plugin.openLogModal("cooked"), "mod-cta");

    if (!all.length) {
      el.createDiv({ cls: "pd-empty", text: "No recipes yet. Add one, or give an existing note the category Recipes and it will show up here." });
      return;
    }

    const layout = el.createDiv({ cls: "pd-cookbook" });

    // Left: find a recipe, pick some to print
    const side = layout.createDiv({ cls: "pd-cookbook-side" });
    const search = side.createEl("input", { type: "text", cls: "pd-input", attr: { placeholder: "Search recipes" } });
    search.value = this.search;
    search.addEventListener("input", () => {
      this.search = search.value;
      window.clearTimeout(this.typing);
      this.typing = window.setTimeout(() => void this.refresh(), 200);
    });
    const tools = side.createDiv({ cls: "pd-cookbook-tools" });
    tools.createSpan({ text: `${this.checked.size} picked`, cls: "pd-muted" });
    const allBtn = tools.createEl("button", { text: "Pick all", cls: "pd-link" });
    allBtn.addEventListener("click", () => { for (const r of shown) this.checked.add(r.file.path); void this.refresh(); });
    const noneBtn = tools.createEl("button", { text: "None", cls: "pd-link" });
    noneBtn.addEventListener("click", () => { this.checked.clear(); void this.refresh(); });

    const list = side.createDiv({ cls: "pd-cookbook-list" });
    if (!shown.length) list.createDiv({ cls: "pd-empty", text: "No recipe matches." });
    for (const r of shown) {
      const row = list.createDiv({ cls: "pd-cookbook-row" });
      row.toggleClass("is-active", r.file.path === this.selected);
      const box = row.createEl("input", { type: "checkbox", cls: "pd-cookbook-check" });
      box.checked = this.checked.has(r.file.path);
      setTooltip(box, "Pick this recipe to print with others", { delay: 400 });
      box.addEventListener("click", (e) => e.stopPropagation());
      box.addEventListener("change", () => {
        if (box.checked) this.checked.add(r.file.path); else this.checked.delete(r.file.path);
        tools.firstElementChild?.setText(`${this.checked.size} picked`);
        printPicked.toggleClass("is-disabled", this.checked.size === 0);
      });
      const name = row.createDiv({ cls: "pd-cookbook-name" });
      name.createDiv({ text: r.title, cls: "pd-cookbook-title" });
      if (r.source) name.createDiv({ text: hostOf(r.source), cls: "pd-muted pd-cookbook-host" });
      row.addEventListener("click", () => { this.selected = r.file.path; void this.refresh(); });
      // Right-click (or the ... button, which is also how a phone gets the menu)
      row.addEventListener("contextmenu", (e) => this.openMenu(e, r));
      const more = row.createEl("button", { text: "\u22ef", cls: "pd-cookbook-more", attr: { "aria-label": "More options", type: "button" } });
      setTooltip(more, "More options: open, print, move to trash", { delay: 400 });
      more.addEventListener("click", (e) => { e.stopPropagation(); this.openMenu(e, r); });
    }

    // Print controls (printing is a computer thing, so a phone does not get them)
    const canPrint = !Platform.isMobile;
    const printBar = canPrint ? side.createDiv({ cls: "pd-cookbook-print" }) : createDiv();
    const printPicked = printBar.createEl("button", { text: "Print picked", cls: "pd-btn" });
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

    // Right: the recipe, as a clean card
    const card = layout.createDiv({ cls: "pd-cookbook-main" });
    if (!current) return;
    const bar = card.createDiv({ cls: "pd-actions pd-recipe-actions" });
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
    const text = paper.createDiv({ cls: "pd-recipe-body" });
    await MarkdownRenderer.render(this.app, body || "*No ingredients or instructions yet. Open the note to add them.*", text, current.file.path, this);
  }

  private openMenu(e: MouseEvent, r: Recipe): void {
    e.preventDefault();
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Open note").setIcon("arrow-up-right").onClick(() => void this.plugin.openFile(r.file)));
    if (!Platform.isMobile) {
      menu.addItem((i) => i.setTitle("Print this recipe").setIcon("printer").onClick(() => void printRecipes(this.plugin, [r.file], { contents: false })));
    }
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("Move to trash").setIcon("trash-2").setWarning(true).onClick(() => this.confirmTrash(r)));
    menu.showAtMouseEvent(e);
  }

  /** Asks first. The note goes to the trash, and there is an Undo right after. */
  private confirmTrash(r: Recipe): void {
    new ConfirmModal(this.app, {
      title: `Move "${r.title}" to the trash?`,
      lines: [
        "The recipe's note goes to your trash, the same as deleting it in Obsidian's file list. You can undo it right after.",
      ],
      confirm: "Move to trash",
      onConfirm: () => this.plugin.trashNote(r.file),
    }).open();
  }

  private typing = 0;
}
