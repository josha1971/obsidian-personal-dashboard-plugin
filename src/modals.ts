import { App, Modal, Notice, setIcon, setTooltip } from "obsidian";
import type DashboardPlugin from "./main";
import { LogEntry, asList, linkTarget } from "./store";
import { LogField, LogType, LogValues, RATING_LABELS, RATING_LABELS_5, buildLogNote } from "./logs";
import { isoDate, addDays } from "./dates";
import { renderCaptureBox } from "./ui";
import { RichField, renderRichField } from "./richField";
import { buildQuickThought } from "./notes";

/** Just a text box. Saves a note named with the date and time in the Quick Thoughts folder. */
export class QuickThoughtModal extends Modal {
  private text = "";
  constructor(app: App, private plugin: DashboardPlugin) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("pd-modal");
    this.titleEl.setText("Quick thought");
    const s = this.plugin.settings;
    const area = this.contentEl.createEl("textarea", { cls: "pd-input pd-textarea pd-thought-text", attr: { placeholder: "What's on your mind?" } });
    area.rows = 7;
    const foot = this.contentEl.createDiv({ cls: "pd-newnote-foot" });
    const hint = foot.createSpan({ cls: "pd-muted pd-grow pd-newnote-hint" });
    const save = foot.createEl("button", { text: "Save", cls: "pd-btn mod-cta" });
    setTooltip(save, "Saves a new note in the Quick Thoughts folder (Ctrl/Cmd+Enter)", { delay: 300 });
    const paint = () => {
      const n = buildQuickThought(this.text, new Date(), { category: s.quickThoughtCategory, categoryProperty: s.categoryProperty });
      hint.setText(`Will be saved as ${s.quickThoughtFolder}/${n.filename}`);
    };
    const submit = async () => {
      if (!this.text.trim()) { new Notice("Write something first"); return; }
      if (await this.plugin.saveQuickThought(this.text)) this.close();
    };
    area.addEventListener("input", () => { this.text = area.value; paint(); });
    area.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); void submit(); } });
    save.addEventListener("click", () => void submit());
    paint();
    window.setTimeout(() => area.focus(), 30);
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

export class CaptureModal extends Modal {
  constructor(app: App, private plugin: DashboardPlugin) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("pd-modal");
    this.titleEl.setText("Quick capture");
    renderCaptureBox(this.contentEl, this.plugin, { autofocus: true, onSaved: () => this.close() });
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

/** Most-used earlier values for a field of a log type, for one-tap chips. */
function suggestionsFor(entries: LogEntry[], type: LogType, field: LogField, limit = 8): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (e.type.id !== type.id) continue;
    for (const v of asList(e.fm[field.key])) {
      const label = field.link ? linkTarget(v) : v;
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([v]) => v);
}

export class LogModal extends Modal {
  private type: LogType;
  private name = "";
  private body = "";
  private values: LogValues = {};
  private entries: LogEntry[];
  private previewEl!: HTMLElement;
  private formEl!: HTMLElement;
  private showIfEls: { el: HTMLElement; key: string }[] = [];
  private richFields: RichField[] = [];

  constructor(app: App, private plugin: DashboardPlugin, typeId?: string) {
    super(app);
    const types = plugin.settings.logTypes;
    this.type = types.find((t) => t.id === typeId) ?? types[0];
    this.entries = plugin.getLogs();
    this.resetValues();
  }

  private resetValues(): void {
    this.values = { date: isoDate(new Date()) };
    for (const f of this.type.fields) if (f.default) this.values[f.key] = f.default; // e.g. Movie, chosen to start with
    this.name = "";
    this.body = "";
  }

  onOpen(): void {
    this.modalEl.addClass("pd-modal", "pd-modal-wide");
    this.titleEl.setText("Log something");
    this.render();
    this.scope.register(["Mod"], "Enter", () => { void this.save(); return false; });
  }

  onClose(): void {
    for (const r of this.richFields) r.destroy();
    this.richFields = [];
    this.contentEl.empty();
  }

  private render(): void {
    const { contentEl } = this;
    for (const r of this.richFields) r.destroy();
    this.richFields = [];
    contentEl.empty();

    const picker = contentEl.createDiv({ cls: "pd-typepicker" });
    for (const t of this.plugin.settings.logTypes) {
      const b = picker.createEl("button", { cls: "pd-typebtn" });
      setIcon(b.createSpan({ cls: "pd-btn-icon" }), t.icon);
      b.createSpan({ text: t.label });
      b.toggleClass("is-active", t.id === this.type.id);
      setTooltip(b, `Saved with category [[${t.category}]]`, { delay: 300 });
      b.addEventListener("click", () => {
        this.type = t;
        this.resetValues();
        this.render();
      });
    }

    const cols = contentEl.createDiv({ cls: "pd-logcols" });
    this.formEl = cols.createDiv({ cls: "pd-logform" });
    const side = cols.createDiv({ cls: "pd-logside" });
    side.createDiv({ text: "What will be saved", cls: "pd-card-title" });
    this.previewEl = side.createEl("pre", { cls: "pd-preview" });
    this.previewHint = side.createDiv({ cls: "pd-muted pd-preview-hint" });

    this.renderForm();
    this.updatePreview();

    const footer = contentEl.createDiv({ cls: "pd-footer" });
    const save = footer.createEl("button", { text: "Save note", cls: "pd-btn mod-cta" });
    setTooltip(save, "Creates a new note. Nothing existing is changed. Ctrl/Cmd+Enter", { delay: 300 });
    save.addEventListener("click", () => void this.save());
    footer.createSpan({ text: "Creates one new note. You can undo it right after.", cls: "pd-muted" });
  }

  private previewHint!: HTMLElement;

  private renderForm(): void {
    const t = this.type;
    this.showIfEls = [];
    const f = this.formEl;

    {
      const hint = t.titleMode === "timestamp" ? "optional, the date is added for you" : t.titleMode === "datePrefix" ? "the date is added in front of it" : "";
      const wrap = this.fieldWrap(f, t.nameLabel, hint);
      const input = wrap.createEl("input", { type: "text", cls: "pd-input" });
      input.value = this.name;
      input.addEventListener("input", () => { this.name = input.value; this.updatePreview(); });
      window.setTimeout(() => input.focus(), 30);
    }

    for (const field of t.fields) this.renderField(f, field);

    if (t.bodyLabel) {
      const wrap = this.fieldWrap(f, t.bodyLabel, t.bodyRequired ? "" : "optional");
      const ta = wrap.createEl("textarea", { cls: "pd-input pd-textarea" });
      ta.rows = t.bodyRequired ? 6 : 4;
      ta.value = this.body;
      ta.addEventListener("input", () => { this.body = ta.value; this.updatePreview(); });
    }
    this.syncShowIf();
  }

  private fieldWrap(parent: HTMLElement, label: string, hint = ""): HTMLElement {
    const wrap = parent.createDiv({ cls: "pd-field" });
    const head = wrap.createDiv({ cls: "pd-field-head" });
    head.createSpan({ text: label, cls: "pd-field-label" });
    if (hint) head.createSpan({ text: hint, cls: "pd-muted" });
    return wrap;
  }

  private set(key: string, value: string | number | string[] | undefined): void {
    this.values[key] = value;
    this.syncShowIf();
    this.updatePreview();
  }

  private syncShowIf(): void {
    for (const { el, key } of this.showIfEls) {
      const v = this.values[key];
      el.toggleClass("is-hidden", v === undefined || v === "");
    }
  }

  private chipRow(parent: HTMLElement, options: string[], isActive: (o: string) => boolean, onPick: (o: string) => void): HTMLElement {
    const row = parent.createDiv({ cls: "pd-chips" });
    for (const o of options) {
      const b = row.createEl("button", { text: o, cls: "pd-pick" });
      b.toggleClass("is-active", isActive(o));
      b.addEventListener("click", () => {
        onPick(o);
        row.querySelectorAll(".pd-pick").forEach((el) => el.toggleClass("is-active", isActive(el.textContent ?? "")));
      });
    }
    return row;
  }

  private renderField(parent: HTMLElement, field: LogField): void {
    const wrap = this.fieldWrap(parent, field.label, field.kind === "multi" ? "tap to add" : field.hint ?? "");
    if (field.showIf) this.showIfEls.push({ el: wrap, key: field.showIf });
    const v = this.values;

    switch (field.kind) {
      case "text": {
        const input = wrap.createEl("input", { type: "text", cls: "pd-input", attr: field.placeholder ? { placeholder: field.placeholder } : {} });
        input.value = String(v[field.key] ?? "");
        input.addEventListener("input", () => this.set(field.key, input.value));
        if (field.suggest) {
          const sugg = suggestionsFor(this.entries, this.type, field);
          if (sugg.length) this.chipRow(wrap, sugg, (o) => input.value === o, (o) => { input.value = o; this.set(field.key, o); });
        }
        break;
      }
      case "richtext": {
        const rf = renderRichField(wrap, this.plugin, {
          value: String(v[field.key] ?? ""),
          placeholder: field.placeholder,
          onChange: (text) => this.set(field.key, text),
        });
        this.richFields.push(rf);
        break;
      }
      case "longtext": {
        const ta = wrap.createEl("textarea", { cls: "pd-input pd-textarea" });
        ta.rows = 3;
        ta.value = String(v[field.key] ?? "");
        ta.addEventListener("input", () => this.set(field.key, ta.value));
        break;
      }
      case "number": {
        const input = wrap.createEl("input", { type: "number", cls: "pd-input pd-narrow" });
        input.step = "any";
        input.value = v[field.key] === undefined ? "" : String(v[field.key]);
        input.addEventListener("input", () => {
          const n = parseFloat(input.value);
          this.set(field.key, isNaN(n) ? undefined : n);
        });
        break;
      }
      case "rating": {
        const max = field.max ?? 10;
        const row = wrap.createDiv({ cls: "pd-chips pd-rating" });
        const label = row.createSpan({ cls: "pd-muted pd-rating-label" });
        const paint = () => {
          const cur = v[field.key] as number | undefined;
          row.querySelectorAll<HTMLElement>(".pd-num").forEach((el) => el.toggleClass("is-active", Number(el.textContent) === cur));
          const labels = max === 5 ? RATING_LABELS_5 : RATING_LABELS;
          label.setText(cur ? `${cur} of ${max} · ${labels[cur] ?? ""}` : "");
        };
        for (let i = 1; i <= max; i++) {
          const b = row.createEl("button", { text: String(i), cls: "pd-num" });
          row.insertBefore(b, label);
          b.addEventListener("click", () => {
            this.set(field.key, v[field.key] === i ? undefined : i);
            paint();
          });
        }
        paint();
        break;
      }
      case "date": {
        const row = wrap.createDiv({ cls: "pd-chips" });
        const today = new Date();
        const input = row.createEl("input", { type: "date", cls: "pd-input pd-date" });
        input.value = String(v[field.key] ?? "");
        const quick: [string, string][] = [["Today", isoDate(today)], ["Yesterday", isoDate(addDays(today, -1))]];
        const paint = () => row.querySelectorAll<HTMLElement>(".pd-pick").forEach((el, i) => el.toggleClass("is-active", v[field.key] === quick[i][1]));
        quick.forEach(([label, iso]) => {
          const b = row.createEl("button", { text: label, cls: "pd-pick" });
          row.insertBefore(b, input);
          b.addEventListener("click", () => { input.value = iso; this.set(field.key, iso); paint(); });
        });
        input.addEventListener("input", () => { this.set(field.key, input.value || undefined); paint(); });
        paint();
        break;
      }
      case "choice": {
        const opts = field.optionsFrom ? [...this.plugin.settings[field.optionsFrom]] : [...(field.options ?? [])];
        if (field.suggest) for (const s of suggestionsFor(this.entries, this.type, field)) if (!opts.includes(s)) opts.push(s);
        if (!opts.length) wrap.createDiv({ text: "Add some in the plugin settings.", cls: "pd-muted" });
        // A field with a default always has one chosen, so clicking the chosen one keeps it.
        const sticky = !!field.default;
        this.chipRow(wrap, opts, (o) => v[field.key] === o, (o) => this.set(field.key, v[field.key] === o && !sticky ? undefined : o));
        break;
      }
      case "multi": {
        const chosen = new Set<string>(asList(v[field.key]));
        const sugg = field.suggest ? suggestionsFor(this.entries, this.type, field, 12) : [];
        const row = wrap.createDiv({ cls: "pd-chips" });
        const commit = () => this.set(field.key, [...chosen]);
        const addChip = (o: string) => {
          const b = row.createEl("button", { text: o, cls: "pd-pick is-active" });
          row.insertBefore(b, input);
          b.addEventListener("click", () => {
            if (chosen.has(o)) chosen.delete(o); else chosen.add(o);
            b.toggleClass("is-active", chosen.has(o));
            commit();
          });
        };
        const input = row.createEl("input", { type: "text", cls: "pd-input pd-chip-input", attr: { placeholder: "Add another" } });
        for (const s of sugg) { addChip(s); row.querySelectorAll(".pd-pick").forEach((el) => { if (el.textContent === s) el.removeClass("is-active"); }); }
        input.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" || e.isComposing) return;
          e.preventDefault();
          e.stopPropagation();
          const val = input.value.trim();
          if (!val) return;
          if (!sugg.includes(val) && !chosen.has(val)) addChip(val);
          chosen.add(val);
          row.querySelectorAll(".pd-pick").forEach((el) => { if (el.textContent === val) el.addClass("is-active"); });
          input.value = "";
          commit();
        });
        break;
      }
    }
  }

  private built() {
    return buildLogNote(this.type, this.name, this.values, this.body, { now: new Date(), categoryProperty: this.plugin.settings.categoryProperty });
  }

  private updatePreview(): void {
    const b = this.built();
    this.previewEl.setText(b.content);
    const folder = this.plugin.logFolder(this.type);
    this.previewHint.setText(`Will be saved as ${folder ? folder + "/" : ""}${b.filename}. This is the note exactly as it will appear. Nothing is hidden.`);
  }

  private async save(): Promise<void> {
    const t = this.type;
    const optionalName = t.titleMode === "timestamp" || t.titleMode === "datePrefix";
    if (!optionalName && !this.name.trim()) {
      new Notice(`Add a ${t.nameLabel.toLowerCase()} first`);
      return;
    }
    // A journal entry needs a title or some writing, since its title is only a date otherwise.
    const wrote = t.fields.some((f) => f.kind === "richtext" && String(this.values[f.key] ?? "").trim());
    if (t.titleMode === "datePrefix" && !this.name.trim() && !wrote && !this.body.trim()) {
      new Notice("Add a title or write something first");
      return;
    }
    if (t.bodyRequired && !this.body.trim()) {
      new Notice("Write something first");
      return;
    }
    const b = this.built();
    try {
      await this.plugin.saveLog(b.filename, b.content, t);
      this.close();
    } catch (e) {
      new Notice(`Could not save: ${(e as Error).message}`);
    }
  }
}

/** A yes/no question before something that changes many notes. Nothing happens until you confirm. */
export class ConfirmModal extends Modal {
  constructor(app: App, private opts: { title: string; lines: string[]; confirm: string; onConfirm: () => Promise<void> | void }) {
    super(app);
  }
  onOpen(): void {
    this.modalEl.addClass("pd-modal");
    this.titleEl.setText(this.opts.title);
    for (const l of this.opts.lines) this.contentEl.createDiv({ text: l, cls: "pd-confirm-line" });
    const foot = this.contentEl.createDiv({ cls: "pd-footer" });
    const go = foot.createEl("button", { text: this.opts.confirm, cls: "pd-btn mod-warning" });
    const cancel = foot.createEl("button", { text: "Cancel", cls: "pd-btn" });
    cancel.addEventListener("click", () => this.close());
    go.addEventListener("click", async () => {
      go.disabled = true;
      this.close();
      await this.opts.onConfirm();
    });
    window.setTimeout(() => cancel.focus(), 30);
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
