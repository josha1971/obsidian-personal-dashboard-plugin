import { Component, MarkdownRenderer, Notice, Platform, TFile } from "obsidian";
import type DashboardPlugin from "./main";
import { bodyOf } from "./queue";

export interface PrintOptions {
  /** A contents page first, listing the recipes. Only used when printing more than one. */
  contents: boolean;
}

/** Waits for the pictures in `root` to load (or a few seconds), so they are on the page when it prints. */
function imagesReady(root: HTMLElement): Promise<unknown> {
  const pending = [...root.querySelectorAll("img")].filter((img) => !img.complete).map(
    (img) => new Promise<void>((resolve) => {
      img.addEventListener("load", () => resolve(), { once: true });
      img.addEventListener("error", () => resolve(), { once: true });
      window.setTimeout(resolve, 3000);
    }),
  );
  return Promise.all(pending);
}

/**
 * Builds the print layout for some recipes: one recipe per page, a title, the source, and the note's
 * own text. Nothing is shown on screen; it exists only while the print dialog is open.
 * Returns the element, and what to call to clean up.
 */
export async function buildPrintRoot(plugin: DashboardPlugin, files: TFile[], opts: PrintOptions): Promise<{ root: HTMLElement; cleanup: () => void }> {
  const root = document.body.createDiv({ cls: "pd-print-root" });
  const renderer = new Component();
  renderer.load();

  if (opts.contents && files.length > 1) {
    const page = root.createDiv({ cls: "pd-print-page pd-print-contents" });
    page.createEl("h1", { text: "Cookbook" });
    const list = page.createEl("ol");
    for (const f of files) list.createEl("li", { text: f.basename });
  }

  for (const f of files) {
    const page = root.createEl("article", { cls: "pd-print-page pd-print-recipe" });
    page.createEl("h1", { text: f.basename });
    const source = String(plugin.app.metadataCache.getFileCache(f)?.frontmatter?.["source"] ?? "").trim();
    if (source) page.createDiv({ cls: "pd-print-source", text: source });
    const body = page.createDiv({ cls: "pd-print-body" });
    const text = bodyOf(await plugin.app.vault.cachedRead(f)).trim();
    await MarkdownRenderer.render(plugin.app, text || "*No ingredients or instructions yet.*", body, f.path, renderer);
  }

  await imagesReady(root);
  return {
    root,
    cleanup: () => {
      document.body.removeClass("pd-printing");
      renderer.unload();
      root.remove();
    },
  };
}

/**
 * Prints recipes with the computer's print dialog (which can also save a PDF). The page is swapped for
 * the clean print layout while the dialog is open and put back afterwards.
 */
export async function printRecipes(plugin: DashboardPlugin, files: TFile[], opts: PrintOptions): Promise<boolean> {
  if (!files.length) {
    new Notice("Pick at least one recipe to print.");
    return false;
  }
  if (Platform.isMobile) {
    new Notice("Printing is available in Obsidian on a computer.");
    return false;
  }
  try {
    const { cleanup } = await buildPrintRoot(plugin, files, opts);
    const done = () => {
      window.removeEventListener("afterprint", done);
      cleanup();
    };
    window.addEventListener("afterprint", done);
    // If the browser never says it is finished, tidy up anyway after a while.
    window.setTimeout(done, 10 * 60 * 1000);
    document.body.addClass("pd-printing");
    window.print();
    return true;
  } catch (e) {
    document.body.removeClass("pd-printing");
    document.body.querySelectorAll(".pd-print-root").forEach((el) => el.remove());
    new Notice(`Could not print: ${(e as Error).message}`);
    return false;
  }
}
