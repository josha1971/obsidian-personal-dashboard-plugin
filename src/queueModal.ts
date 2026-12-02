import { App, Component, MarkdownRenderer, Modal, Notice, TFile, setTooltip } from "obsidian";
import type DashboardPlugin from "./main";
import { friendlyDate, isoDate, pad } from "./dates";
import { createEmbeddedEditor, EmbeddedEditor } from "./embeddedEditor";
import { EFFORT_LABELS, STATUSES, Status, bodyOf, dateMs, normalizeStatus, parseEffort } from "./queue";

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/bmp": "bmp" };

/**
 * The pop-up for one Queue item. The body is the note's own body, so images and links work as in any note.
 * Pasting or dropping an image saves it the way Obsidian does (your attachment folder setting) and
 * inserts it as an embed. Changes are saved when you press Save or close the window.
 */
export class QueueItemModal extends Modal {
  private title = "";
  private body = "";
  private status: Status = "Inbox";
  private effort: number | undefined;
  private initial = "";
  private saving = false;
  private preview = false;
  private area!: HTMLTextAreaElement;
  private previewEl!: HTMLElement;
  private renderer = new Component();
  /** Obsidian's own editor, when it could be used. Otherwise the plain text box (area) is used. */
  private editor: EmbeddedEditor | null = null;

  constructor(app: App, private plugin: DashboardPlugin, private file: TFile) {
    super(app);
  }

  private snapshot(): string {
    return JSON.stringify([this.title, this.body.replace(/\r\n/g, "\n").replace(/\s+$/, ""), this.status, this.effort ?? null]);
  }

  /** Reads the text back from the editor, so nothing typed is missed. */
  private syncBody(): void {
    if (!this.editor) return;
    try { this.body = this.editor.get(); } catch { /* the editor is gone */ }
  }

  private focusBody(): void {
    if (this.editor) this.editor.focus();
    else this.area?.focus();
  }

  async onOpen(): Promise<void> {
    this.modalEl.addClass("pd-modal", "pd-modal-wide", "pd-queue-modal");
    this.titleEl.setText("Queue item");
    const fm = (this.app.metadataCache.getFileCache(this.file)?.frontmatter ?? {}) as Record<string, unknown>;
    this.title = this.file.basename;
    this.status = normalizeStatus(fm["status"]);
    this.effort = parseEffort(fm["effort"]);
    this.body = bodyOf(await this.app.vault.read(this.file)).replace(/^\n+/, "");
    this.initial = this.snapshot();
    this.renderer.load();
    this.render(fm);
  }

  private field(parent: HTMLElement, label: string): HTMLElement {
    const w = parent.createDiv({ cls: "pd-field" });
    w.createDiv({ text: label, cls: "pd-field-label" });
    return w;
  }

  private render(fm: Record<string, unknown>): void {
    const c = this.contentEl;
    c.empty();

    const title = this.field(c, "Title").createEl("input", { type: "text", cls: "pd-input" });
    title.value = this.title;
    title.addEventListener("input", () => { this.title = title.value; });

    const row = c.createDiv({ cls: "pd-queue-fields" });
    const st = this.field(row, "Status").createEl("select", { cls: "dropdown" });
    for (const s of STATUSES) st.createEl("option", { value: s, text: s });
    st.value = this.status;
    st.addEventListener("change", () => { this.status = st.value as Status; });

    const ef = this.field(row, "Effort").createEl("select", { cls: "dropdown" });
    ef.createEl("option", { value: "", text: "Not set" });
    for (const n of [1, 2, 3, 4, 5]) ef.createEl("option", { value: String(n), text: EFFORT_LABELS[n] });
    ef.value = this.effort === undefined ? "" : String(this.effort);
    ef.addEventListener("change", () => { this.effort = ef.value ? Number(ef.value) : undefined; });

    // Body: Obsidian's own editor if it works here, otherwise a text box with a preview
    const bodyField = this.field(c, "Notes");
    if (this.plugin.settings.queueLiveEditor) {
      const host = bodyField.createDiv({ cls: "pd-queue-editor" });
      this.editor = createEmbeddedEditor(this.app, host, this.body, () => this.syncBody());
      if (this.editor) this.hookEditor(host);
      else host.remove();
    }
    if (!this.editor) {
      this.renderSimpleEditor(bodyField);
      if (this.plugin.settings.queueLiveEditor) {
        bodyField.createDiv({ text: "Using the simple text box: Obsidian's own editor couldn't be used here.", cls: "pd-muted pd-queue-fallback" });
      }
    }
    title.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); this.focusBody(); } });

    // Dates the plugin keeps for you
    const info = c.createDiv({ cls: "pd-muted pd-queue-info" });
    const today = new Date();
    const when = (v: unknown, label: string) => { const ms = dateMs(v); if (ms !== undefined) info.createSpan({ text: `${label} ${friendlyDate(isoDate(new Date(ms)), today)}` }); };
    when(fm["created"], "Created");
    when(fm["modified"], "Modified");
    when(fm["completed"], "Completed");

    const foot = c.createDiv({ cls: "pd-footer" });
    const save = foot.createEl("button", { text: "Save", cls: "pd-btn mod-cta" });
    setTooltip(save, "Saves and closes (Ctrl/Cmd+Enter). Closing the window also saves", { delay: 300 });
    save.addEventListener("click", () => void this.saveAndClose());
    const open = foot.createEl("button", { text: "Open note", cls: "pd-btn" });
    setTooltip(open, "Save, then open this item's note in a new tab", { delay: 300 });
    open.addEventListener("click", async () => { await this.save(); this.close(); void this.plugin.openFile(this.file); });
    foot.createSpan({ text: "Changes are saved when you close this window.", cls: "pd-muted pd-grow" });
    window.setTimeout(() => title.focus(), 30);
  }

  /** The plain text box with a Write/Preview toggle. Used when Obsidian's editor is off or could not be used. */
  private renderSimpleEditor(bodyField: HTMLElement): void {
    const tabs = bodyField.createDiv({ cls: "pd-seg pd-queue-tabs" });
    const write = tabs.createEl("button", { text: "Write", cls: "pd-seg-btn" });
    const prev = tabs.createEl("button", { text: "Preview", cls: "pd-seg-btn" });
    setTooltip(write, "Edit the note body. Paste or drop images in here", { delay: 300 });
    setTooltip(prev, "See it rendered, with images", { delay: 300 });
    this.area = bodyField.createEl("textarea", { cls: "pd-input pd-textarea pd-queue-body", attr: { placeholder: "Add details. Paste an image to embed it." } });
    this.area.value = this.body;
    this.area.rows = 10;
    this.previewEl = bodyField.createDiv({ cls: "pd-queue-preview pd-note-md" });
    const paint = () => {
      write.toggleClass("is-active", !this.preview);
      prev.toggleClass("is-active", this.preview);
      this.area.toggleClass("is-hidden", this.preview);
      this.previewEl.toggleClass("is-hidden", !this.preview);
    };
    write.addEventListener("click", () => { this.preview = false; paint(); this.area.focus(); });
    prev.addEventListener("click", async () => {
      this.preview = true;
      paint();
      this.previewEl.empty();
      await MarkdownRenderer.render(this.app, this.body || "*Nothing here yet*", this.previewEl, this.file.path, this.renderer);
    });
    paint();

    this.area.addEventListener("input", () => { this.body = this.area.value; });
    this.area.addEventListener("paste", (e) => void this.onPaste(e));
    this.area.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
    this.area.addEventListener("drop", (e) => void this.onDrop(e));
    this.area.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); void this.saveAndClose(); } });
  }

  /**
   * Obsidian's editor does not know where to save a pasted image for this note, so image paste and
   * drop are handled here first (capture phase, before the editor sees them), as in the text box.
   */
  private hookEditor(host: HTMLElement): void {
    host.addEventListener("paste", (e) => void this.onPaste(e as ClipboardEvent), true);
    host.addEventListener("drop", (e) => void this.onDrop(e as DragEvent), true);
    host.addEventListener("dragover", (e) => { if ((e as DragEvent).dataTransfer?.types?.includes("Files")) e.preventDefault(); }, true);
    host.addEventListener("keydown", (e) => {
      const k = e as KeyboardEvent;
      if (k.key === "Enter" && (k.metaKey || k.ctrlKey) && !k.isComposing) { k.preventDefault(); k.stopPropagation(); void this.saveAndClose(); }
    }, true);
  }

  // ---- images ---------------------------------------------------------------

  private async onPaste(e: ClipboardEvent): Promise<void> {
    const items = [...(e.clipboardData?.items ?? [])];
    const hasText = !!e.clipboardData?.getData("text/plain");
    const images = items.filter((i) => i.kind === "file" && i.type.startsWith("image/"));
    // A screenshot or copied image has no text with it; copied text that happens to carry an image is pasted as text.
    if (!images.length || hasText) return;
    e.preventDefault();
    e.stopPropagation();
    for (const img of images) {
      const f = img.getAsFile();
      if (f) await this.insertImage(f, img.type);
    }
  }

  private async onDrop(e: DragEvent): Promise<void> {
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    for (const f of files) await this.insertImage(f, f.type);
  }

  private async insertImage(file: Blob, type: string): Promise<void> {
    try {
      const now = new Date();
      const ext = IMAGE_EXT[type] ?? type.split("/")[1] ?? "png";
      const name = `Pasted image ${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.${ext}`;
      const path = await this.app.fileManager.getAvailablePathForAttachment(name, this.file.path);
      const saved = await this.app.vault.createBinary(path, await file.arrayBuffer());
      let link = this.app.fileManager.generateMarkdownLink(saved, this.file.path);
      if (!link.startsWith("!")) link = "!" + link;
      if (this.editor) {
        this.editor.insertAtCursor(link);
        this.syncBody();
        return;
      }
      const a = this.area;
      const start = a.selectionStart ?? a.value.length;
      const end = a.selectionEnd ?? start;
      a.value = a.value.slice(0, start) + link + a.value.slice(end);
      a.selectionStart = a.selectionEnd = start + link.length;
      this.body = a.value;
    } catch (err) {
      new Notice(`Could not paste the image: ${(err as Error).message}`);
    }
  }

  // ---- saving -----------------------------------------------------------------

  private async save(): Promise<void> {
    this.syncBody();
    if (this.snapshot() === this.initial || this.saving) return;
    this.saving = true;
    try {
      await this.plugin.saveQueueItem(this.file, { title: this.title, body: this.body, status: this.status, effort: this.effort });
      this.initial = this.snapshot();
    } catch (e) {
      new Notice(`Could not save: ${(e as Error).message}`);
    } finally {
      this.saving = false;
    }
  }

  private async saveAndClose(): Promise<void> {
    await this.save();
    this.close();
  }

  onClose(): void {
    // Closing with the X or Escape saves too, so nothing typed is lost.
    void this.save();
    this.editor?.destroy();
    this.editor = null;
    this.renderer.unload();
    this.contentEl.empty();
  }
}
