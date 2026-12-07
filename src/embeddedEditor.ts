import type { App } from "obsidian";

/** What the Queue pop-up needs from an editor. */
export interface EmbeddedEditor {
  get(): string;
  focus(): void;
  insertAtCursor(text: string): void;
  /** Changes every line the selection touches. Returns false if this editor cannot do it. */
  transformLines(fn: (lines: string[]) => string[]): boolean;
  destroy(): void;
}

const norm = (s: string) => s.replace(/\r\n/g, "\n").replace(/\s+$/, "");

/**
 * The class behind Obsidian's own note editor. Obsidian does not publish it, so it is found the way
 * other plugins find it: ask the embed registry for a markdown embed, switch it to editing, and take
 * the editor's parent class.
 */
function findEditorClass(app: App, makeEmbed: (...args: unknown[]) => any): any {
  const widget = makeEmbed({ app, containerEl: document.createElement("div") }, null, "");
  try {
    widget.load?.();
    widget.editable = true;
    widget.showEditor();
    return Object.getPrototypeOf(Object.getPrototypeOf(widget.editMode))?.constructor;
  } finally {
    try { widget.unload?.(); } catch { /* the temporary embed is gone either way */ }
  }
}

/**
 * Tries to put Obsidian's real editor (Live Preview, with the rendered markdown as you type) into
 * `container`. This leans on internal, undocumented parts of Obsidian, so it checks every step and
 * returns null on any doubt: the caller then uses a plain text box. It returns null when
 *   - the internals are not there (a different Obsidian version),
 *   - building the editor throws,
 *   - the editor does not have the methods used here, or
 *   - the text read back is not the text put in.
 */
export function createEmbeddedEditor(app: App, container: HTMLElement, value: string, onChange: () => void): EmbeddedEditor | null {
  let instance: any = null;
  try {
    const makeEmbed = (app as any).embedRegistry?.embedByExtension?.md;
    if (typeof makeEmbed !== "function") return null;
    const Base = findEditorClass(app, makeEmbed);
    if (typeof Base !== "function") return null;

    class Embedded extends (Base as new (...args: any[]) => any) {
      onUpdate(update: unknown, changed: boolean): void {
        try { Base.prototype.onUpdate?.call(this, update, changed); } catch { /* keep going */ }
        if (changed) { try { onChange(); } catch { /* ignore */ } }
      }
    }

    container.addClass("markdown-source-view", "mod-cm6", "is-live-preview");
    const owner: any = { app, onMarkdownScroll: () => {}, getMode: () => "source" };
    instance = new Embedded(app, container, owner);
    try { owner.editMode = instance; owner.editor = instance.editor; } catch { /* optional */ }

    if (typeof instance.get !== "function" || typeof instance.set !== "function") throw new Error("the editor has no get/set");
    instance.set(value);
    if (norm(String(instance.get())) !== norm(value)) throw new Error("the editor did not keep the text");

    const editor = instance;
    return {
      get: () => String(editor.get()),
      focus: () => { try { (editor.editor?.focus ?? editor.focus)?.call(editor.editor ?? editor); } catch { /* ignore */ } },
      insertAtCursor: (text: string) => {
        if (typeof editor.editor?.replaceSelection === "function") editor.editor.replaceSelection(text);
        else editor.set(String(editor.get()) + text);
      },
      transformLines: (fn: (lines: string[]) => string[]) => {
        const ed = editor.editor;
        if (!ed || typeof ed.getCursor !== "function" || typeof ed.getLine !== "function" || typeof ed.setLine !== "function") return false;
        try {
          const from = ed.getCursor("from").line;
          const to = ed.getCursor("to").line;
          const lines: string[] = [];
          for (let n = from; n <= to; n++) lines.push(ed.getLine(n));
          const next = fn(lines);
          if (next.length !== lines.length) return false;
          next.forEach((text, i) => ed.setLine(from + i, text));
          return true;
        } catch {
          return false;
        }
      },
      destroy: () => {
        try { editor.destroy?.(); } catch { /* ignore */ }
        try { editor.unload?.(); } catch { /* ignore */ }
      },
    };
  } catch (e) {
    console.warn("Personal Dashboard: Obsidian's editor could not be used in the Queue pop-up, using the simple text box instead.", e);
    try { instance?.destroy?.(); } catch { /* ignore */ }
    container.empty();
    return null;
  }
}
