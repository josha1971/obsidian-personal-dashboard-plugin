import { setIcon, setTooltip } from "obsidian";
import type DashboardPlugin from "./main";
import { createEmbeddedEditor, EmbeddedEditor } from "./embeddedEditor";
import { continueList, indentLine, isListLine, outdentLine, toggleBullets, toggleNumbered, transformSelectedLines } from "./lists";

export interface RichField {
  getValue(): string;
  focus(): void;
  destroy(): void;
}

/**
 * A box for lists and longer writing, with Bullets and Numbered buttons. It uses Obsidian's own editor
 * (so bullets and numbers format as you type) when that works here, and otherwise a plain text box
 * that keeps lists going on Enter and indents with Tab. The buttons work in both.
 */
export function renderRichField(parent: HTMLElement, plugin: DashboardPlugin, opts: { value: string; placeholder?: string; onChange: (value: string) => void }): RichField {
  const wrap = parent.createDiv({ cls: "pd-rich" });
  const bar = wrap.createDiv({ cls: "pd-rich-bar" });
  let editor: EmbeddedEditor | null = null;
  let area: HTMLTextAreaElement | null = null;

  if (plugin.settings.queueLiveEditor) {
    const host = wrap.createDiv({ cls: "pd-queue-editor pd-rich-editor" });
    editor = createEmbeddedEditor(plugin.app, host, opts.value, () => opts.onChange(editor?.get() ?? ""));
    if (!editor) host.remove();
  }
  if (!editor) {
    area = wrap.createEl("textarea", { cls: "pd-input pd-textarea pd-rich-text", attr: { placeholder: opts.placeholder ?? "" } });
    area.rows = 6;
    area.value = opts.value;
    wireTextarea(area, opts.onChange);
  }

  const apply = (fn: (lines: string[]) => string[], marker: string) => {
    if (editor) {
      if (!editor.transformLines(fn)) editor.insertAtCursor(marker); // this editor cannot change lines: just start the list
      opts.onChange(editor.get());
      editor.focus();
      return;
    }
    if (!area) return;
    const edit = transformSelectedLines(area.value, area.selectionStart, area.selectionEnd, fn);
    area.value = edit.value;
    area.setSelectionRange(edit.start, edit.end);
    area.focus();
    opts.onChange(area.value);
  };
  const button = (icon: string, label: string, tip: string, fn: (lines: string[]) => string[], marker: string) => {
    const b = bar.createEl("button", { cls: "pd-rich-btn", attr: { type: "button" } });
    setIcon(b.createSpan({ cls: "pd-btn-icon" }), icon);
    b.createSpan({ text: label });
    setTooltip(b, tip, { delay: 300 });
    // mousedown, so the box keeps its selection while the button is used
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => apply(fn, marker));
    return b;
  };
  button("list", "Bullets", "Make the selected lines a bulleted list, or take the bullets off", toggleBullets, "- ");
  button("list-ordered", "Numbered", "Make the selected lines a numbered list, or take the numbers off", toggleNumbered, "1. ");

  return {
    getValue: () => (editor ? editor.get() : area?.value ?? ""),
    focus: () => (editor ? editor.focus() : area?.focus()),
    destroy: () => { editor?.destroy(); editor = null; },
  };
}

/** Enter keeps a list going, Tab and Shift+Tab move a list item in or out. */
function wireTextarea(area: HTMLTextAreaElement, onChange: (value: string) => void): void {
  area.addEventListener("input", () => onChange(area.value));
  area.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const edit = continueList(area.value, area.selectionStart, area.selectionEnd);
      if (!edit) return;
      e.preventDefault();
      area.value = edit.value;
      area.setSelectionRange(edit.start, edit.end);
      onChange(area.value);
    } else if (e.key === "Tab") {
      const edit = transformSelectedLines(area.value, area.selectionStart, area.selectionEnd, (lines) => lines);
      const lines = edit.value.slice(edit.start, edit.end).split("\n");
      if (!lines.every(isListLine)) return; // not on a list: Tab keeps its normal job of moving on
      e.preventDefault();
      const moved = transformSelectedLines(area.value, area.selectionStart, area.selectionEnd, (ls) => ls.map(e.shiftKey ? outdentLine : indentLine));
      area.value = moved.value;
      area.setSelectionRange(moved.start, moved.end);
      onChange(area.value);
    }
  });
}
