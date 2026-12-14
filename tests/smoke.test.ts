// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { Menu, Modal, Notice, TFile, TFolder, installDomHelpers } from "./obsidian-mock";
import DashboardPlugin from "../src/main";
import { addDays, isoDate } from "../src/dates";
import { LogModal, QuickThoughtModal } from "../src/modals";
import { readInbox } from "../src/store";
import { QueueItemModal } from "../src/queueModal";
import { DashboardSettingTab } from "../src/settings";
import { buildDaySection } from "../src/dailylog";
import { DecisionModal, LetterModal } from "../src/lookbackModals";

installDomHelpers();

const day = (n: number) => isoDate(addDays(new Date(), n));
const DAY = 86400000;

interface Fx { file: TFile; content: string; fm?: Record<string, unknown> }

function makeApp() {
  const files = new Map<string, Fx>();
  const folders = new Set<string>();
  const add = (path: string, content: string, fm?: Record<string, unknown>, ageDays = 0) => {
    const f = new TFile(path);
    f.stat.mtime = Date.now() - ageDays * DAY;
    f.stat.ctime = f.stat.mtime;
    f.stat.size = content.length;
    files.set(path, { file: f, content, fm });
    return f;
  };
  const cache = (f: TFile) => {
    const fx = files.get(f.path);
    if (!fx || f.extension !== "md") return null;
    const listItems = fx.content.split("\n").flatMap((l, i) => { const m = /^\s*[-*] \[(.)\]/.exec(l); return m ? [{ task: m[1], position: { start: { line: i } } }] : []; });
    return { frontmatter: fx.fm, listItems, tags: [] as { tag: string }[] };
  };
  // A tiny reader for the properties in a note's frontmatter, so notes created by the plugin can be read back.
  const parseFm = (content: string) => {
    const m = /^---\n([\s\S]*?)\n---/.exec(content);
    const fm: Record<string, unknown> = {};
    if (!m) return fm;
    let last = "";
    for (const line of m[1].split("\n")) {
      const item = /^\s+-\s+(.*)$/.exec(line);
      if (item && last) {
        const list = Array.isArray(fm[last]) ? (fm[last] as string[]) : [];
        list.push(item[1].replace(/^"|"$/g, ""));
        fm[last] = list;
        continue;
      }
      const kv = /^([\w-]+):\s*(.*)$/.exec(line);
      if (!kv) continue;
      last = kv[1];
      const v = kv[2].trim();
      fm[kv[1]] = v === "" ? null : /^\d+$/.test(v) ? Number(v) : v;
    }
    return fm;
  };
  const app: any = {
    files,
    folders,
    opened: [] as string[],
    openedState: [] as any[],
    vault: {
      getFiles: () => [...files.values()].map((x) => x.file),
      getMarkdownFiles: () => [...files.values()].map((x) => x.file).filter((f) => f.extension === "md"),
      getAbstractFileByPath: (p: string) => files.get(p)?.file ?? (folders.has(p) ? new TFolder(p) : null),
      getFileByPath: (p: string) => files.get(p)?.file ?? null,
      cachedRead: async (f: TFile) => files.get(f.path)!.content,
      read: async (f: TFile) => files.get(f.path)!.content,
      modify: async (f: TFile, c: string) => { files.get(f.path)!.content = c; },
      process: async (f: TFile, fn: (d: string) => string) => { const fx = files.get(f.path)!; fx.content = fn(fx.content); return fx.content; },
      create: async (p: string, c: string) => add(p, c, parseFm(c)),
      createBinary: async (p: string, _b: ArrayBuffer) => add(p, "binary", undefined),
      getAllFolders: () => [],
      createFolder: async (p: string) => { folders.add(p); },
      on: () => ({}),
    },
    metadataCache: {
      getFileCache: cache, resolvedLinks: {} as Record<string, Record<string, number>>,
      getFirstLinkpathDest: (n: string) => [...files.values()].map((x) => x.file).find((f) => f.basename === n) ?? null,
      on: () => ({}),
      offref: () => {},
    },
    fileManager: {
      getAvailablePathForAttachment: async (name: string) => `Attachments/${name}`,
      generateMarkdownLink: (f: TFile) => `[[${f.name}]]`,
      renameFile: async (f: TFile, newPath: string) => {
        const fx = files.get(f.path)!;
        files.delete(f.path);
        const nf = new TFile(newPath);
        Object.assign(f, { path: nf.path, name: nf.name, basename: nf.basename, parent: nf.parent });
        files.set(newPath, fx);
      },
      processFrontMatter: async (f: TFile, fn: (fm: any) => void) => { const fx = files.get(f.path)!; fx.fm = fx.fm ?? {}; fn(fx.fm); },
      trashFile: async (f: TFile) => { files.delete(f.path); },
    },
    workspace: { onLayoutReady: (cb: () => void) => cb(), getLeavesOfType: () => [], getLeaf: () => ({ openFile: async (f: TFile, st?: any) => { app.opened.push(f.path); app.openedState.push(st); }, setViewState: async () => {} }), revealLeaf() {}, getActiveFile: () => null, on: () => ({}) },
    commands: { executeCommandById: () => true },
    loadLocalStorage: () => null,
    saveLocalStorage: () => {},
  };
  return { app, add, files };
}

async function setup() {
  const { app, add, files } = makeApp();
  add("Inbox.md", "- 2026-10-01 09:00 old thought\n- [ ] sort photos ➕ 2026-10-01\n");
  add("Plans/Autumn market stall.md", "A table at the market.\n- [ ] Stall price list 📅 " + day(-2) + " ⏫ ~30m\n- [x] Banner ✅ " + day(0) + "\n", { category: ["[[Projects]]"], status: "In progress", created: day(-60), favorite: true, topics: ["Baking"] }, 40);
  add("Pine & Plum.md", "---\n---\nOrder the gnocchi.\n", { category: ["[[Places]]"], kind: "Restaurant", area: "Old Town", cuisine: "Italian", rating: 9, cost: 48, date: day(-3), people: ["[[Ines]]"] });
  add("Taco Place.md", "tacos", { category: ["[[Places]]"], kind: "Restaurant", area: "Market Street", rating: 8, cost: 30, date: day(-90) });
  add("Dune.md", "want to read", { category: ["[[Books]]"], status: "Want to read", date: day(-100) });
  add("Thought 1.md", "What if the stall sold jam too?", { category: ["[[Journal]]"], created: day(-1) + "T10:00:00" });
  add("Letter to future me.md", "---\n---\nDear future me. Be kind about the prices.", { category: ["[[Letters]]"], deliver: day(-1), created: day(-180) + "T10:00:00" });
  add("Sealed letter.md", "secret", { category: ["[[Letters]]"], deliver: day(90), created: day(-1) + "T10:00:00" });
  add("Raise prices.md", "## The decision\nRaise them.", { category: ["[[Decisions]]"], status: "open", decided: day(-30), lookback: day(-1) });
  add("Draft essay.md", "words words", { status: "draft", created: day(-5) + "T10:00:00" });
  add("Old idea.md", "x".repeat(600) + " What did I forget?", { created: day(-400) + "T10:00:00", topics: ["Baking"] }, 400);
  add("Clip new.md", "fresh", { category: ["[[Clipboard]]"], created: day(-1) + "T09:00:00" });
  add("No category.md", "empty category", { category: null, created: day(-5) + "T09:00:00" });
  add("No category either.md", "empty list", { categories: [], created: day(-2) + "T09:00:00" });
  add("Task list notes.md", "- [ ] Older task ➕ 2025-01-01\n- [ ] Newer task ➕ 2026-11-01\n", { created: "2024-05-05T10:00:00" });
  const lastYear = new Date(new Date().getFullYear() - 1, new Date().getMonth(), new Date().getDate(), 12, 0);
  add("Anniversary note.md", "from a year ago " + "x".repeat(300), { created: isoDate(lastYear) + "T12:00:00" }, Math.round((Date.now() - lastYear.getTime()) / DAY));
  add("00. PRIMARY FOLDER/Wishlist.md", "- [ ] New lens ➕ 2026-01-05\n- [ ] Standing desk ➕ 2026-01-02\n- [x] Bought boots ✅ 2026-02-01\n");
  add("00. PRIMARY FOLDER/Running Daily Log.md", buildDaySection(new Date(2026, 10, 2)) + "# **Saturday, October 17th 2026**\n- UFCU\n\t- working on QA\n\n\n---\n---\n---\n\n\n", { tags: "log" }, 10);
  add("Whiteboard.canvas", "{}");
  add("Categories/Books.md", "category page", { tags: "categories" });
  app.metadataCache.resolvedLinks = { "Pine & Plum.md": { "Plans/Autumn market stall.md": 1 }, "Taco Place.md": { "Plans/Autumn market stall.md": 1 } };

  const plugin = new DashboardPlugin(app, {} as any);
  await plugin.onload();
  return { app, plugin, files, add };
}

const listsBox = (v: any) => v.contentEl.querySelector(".pd-lists") as HTMLElement;
const tab = (v: any, label: string) => [...listsBox(v).querySelectorAll(".pd-tab")].find((b: Element) => b.textContent!.startsWith(label)) as HTMLElement;

const render = async (plugin: any, app: any, type: string, state?: any) => {
  const view = (plugin as any).views[type]({ app, setViewState: async () => {} });
  if (state) await view.setState(state, {});
  await view.onOpen();
  return view;
};

describe("plugin smoke test", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { ctx = await setup(); });

  it("renders every page without errors", async () => {
    const types = Object.keys((ctx.plugin as any).views);
    expect(types.length).toBe(17);
    for (const t of types) {
      const state = t.endsWith("overview") ? { path: "Plans/Autumn market stall.md" } : undefined;
      const v = await render(ctx.plugin, ctx.app, t, state);
      expect(v.contentEl.textContent!.length, t).toBeGreaterThan(20);
    }
  });

  it("Home shows Favorites under the buttons, then New note beside one two-tab box, and no garden", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const titles = [...v.contentEl.querySelectorAll(".pd-card-title")].map((e: Element) => e.textContent);
    expect(titles).toEqual(["Favorites", "From past you", "New note", "Habits"]);
    const kids = [...v.contentEl.children] as HTMLElement[];
    const at = (pred: (e: HTMLElement) => boolean) => kids.findIndex(pred);
    const bar = at((e) => e.classList.contains("pd-actions"));
    const favs = at((e) => e.textContent!.startsWith("Favorites"));
    const top = at((e) => e.classList.contains("pd-toprow"));
    expect(bar).toBeGreaterThanOrEqual(0);
    expect(favs).toBe(bar + 1);
    expect(top).toBeGreaterThan(favs);
    // The lists box is a full-width row of its own, before the row with New note and Habits
    const listsRow = at((e) => e.classList.contains("pd-lists"));
    expect(listsRow).toBeGreaterThan(favs);
    expect(listsRow).toBeLessThan(top);
    expect([...kids[top].children].map((c) => c.querySelector(".pd-card-title")?.textContent)).toEqual(["New note", "Habits"]);
    const tabs = [...listsBox(v).querySelectorAll(".pd-tab")].map((b: Element) => b.textContent);
    expect(tabs[0]).toBe("Recently modified");
    expect(tabs[1]).toMatch(/^Review Clipboard\d+$/);
    expect(tabs[2]).toMatch(/^Queue Inbox\d*$/);
    expect(tabs[3]).toMatch(/^Wishlist\d+$/);
    const text = v.contentEl.textContent!;
    expect(text).not.toContain("From the garden");
    expect(text).not.toContain("Today's rhythm");
    expect(text).not.toContain("Next steps");
    expect(text).not.toContain("Capture a thought");
    expect(text).toContain("Dear future me");
    expect(text).toContain("Autumn market stall");
  });

  it("New note has Work, Journal and Clipboard buttons, Clipboard chosen to start, and files under the one chosen", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const card = [...v.contentEl.querySelectorAll(".pd-card")].find((c: Element) => c.querySelector(".pd-card-title")?.textContent === "New note") as HTMLElement;
    const btns = [...card.querySelectorAll(".pd-newnote-cats .pd-pick")] as HTMLElement[];
    expect(btns.map((b) => b.textContent)).toEqual(["Work", "Journal", "Clipboard"]);
    expect(btns.filter((b) => b.classList.contains("is-active")).map((b) => b.textContent)).toEqual(["Clipboard"]);
    btns[0].click();
    expect(btns.filter((b) => b.classList.contains("is-active")).map((b) => b.textContent)).toEqual(["Work"]);
    const [title] = card.querySelectorAll("input") as any;
    title.value = "Quarterly goals"; title.dispatchEvent(new Event("input"));
    (card.querySelector(".mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const key = [...ctx.files.keys()].find((k) => /^\d{4}-\d{2}-\d{2} - Quarterly goals\.md$/.test(k))!;
    expect(ctx.files.get(key)!.content).toContain('category:\n  - "[[Work]]"');
    // After creating, it goes back to Clipboard.
    expect(btns.filter((b) => b.classList.contains("is-active")).map((b) => b.textContent)).toEqual(["Clipboard"]);
  });

  it("Home has a New note box that creates the note and opens it in a new tab", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect(v.contentEl.textContent).not.toContain("Next best step");
    const card = [...v.contentEl.querySelectorAll(".pd-card")].find((c: Element) => c.textContent!.includes("New note")) as HTMLElement;
    const [title] = card.querySelectorAll("input") as any;
    const area = card.querySelector("textarea") as HTMLTextAreaElement;
    title.value = "Market sign ideas"; title.dispatchEvent(new Event("input"));
    area.value = "Chalkboard, or wood?"; area.dispatchEvent(new Event("input"));
    expect(card.querySelector(".pd-newnote-hint")!.textContent).toMatch(/\d{4}-\d{2}-\d{2} - Market sign ideas\.md/);
    (card.querySelector(".mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const key = [...ctx.files.keys()].find((k) => /^\d{4}-\d{2}-\d{2} - Market sign ideas\.md$/.test(k))!;
    expect(key).toBeTruthy();
    expect(ctx.files.get(key)!.content).toContain("Chalkboard, or wood?");
    expect(ctx.files.get(key)!.content).toMatch(/^---\ncreated: .*\ntags:\ncategory:\n  - "\[\[Clipboard\]\]"\n---\n/);
    expect(ctx.app.opened).toContain(key);
    expect(title.value).toBe("");
  });

  it("Recently modified is the first tab: the last 10 files edited, newest first, in a scrollable list", async () => {
    ctx.files.get("Dune.md")!.file.stat.mtime = Date.now() + 5000;
    ctx.plugin.settings.homeTab = undefined;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect(tab(v, "Recently modified").classList.contains("is-active")).toBe(true);
    const names = [...listsBox(v).querySelectorAll(".pd-logrow-name")].map((e) => e.textContent);
    expect(names).toHaveLength(10);
    expect(names[0]).toBe("Dune");
    expect(listsBox(v).querySelector(".pd-scroll.pd-recent-scroll")).toBeTruthy();
    expect(names).not.toContain("Sealed letter");
    expect(names).not.toContain("Old idea");
  });

  it("the Review Clipboard tab swaps the list in the same box, and the choice is remembered", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const box = listsBox(v);
    tab(v, "Review Clipboard").click();
    expect(tab(v, "Review Clipboard").classList.contains("is-active")).toBe(true);
    expect(tab(v, "Recently modified").classList.contains("is-active")).toBe(false);
    const names = [...box.querySelectorAll(".pd-logrow-name")].map((e) => e.textContent);
    expect(names.filter((n) => ["Clip new", "No category either", "No category"].includes(n!))).toEqual(["Clip new", "No category either", "No category"]);
    expect(names.some((n) => / - Market sign ideas$/.test(n!))).toBe(true); // made from the New note box earlier: really in Clipboard
    expect(names).not.toContain("Pine & Plum");
    expect(names).not.toContain("Books");
    expect(box.textContent).toContain("No category");
    expect(box.classList.contains("is-collapsed")).toBe(false);
    expect(ctx.plugin.settings.homeTab).toBe("clipboard");
    const again = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect(tab(again, "Review Clipboard").classList.contains("is-active")).toBe(true);
    tab(again, "Recently modified").click();
    expect(ctx.plugin.settings.homeTab).toBe("recent");
  });

  it("Wishlist todos are kept out of the checkbox Tasks page and shown on the Wishlist tab", async () => {
    const tasksPage = await render(ctx.plugin, ctx.app, "personal-dashboard-tasks");
    tasksPage.status = "all";
    expect(tasksPage.contentEl.textContent).not.toContain("New lens");
    expect(tasksPage.contentEl.textContent).not.toContain("Standing desk");

    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    tab(v, "Wishlist").click();
    const box = listsBox(v);
    const texts = [...box.querySelectorAll(".pd-task-text")].map((e) => e.textContent);
    expect(texts).toEqual(["Standing desk", "New lens"]); // oldest first, open only
    expect(box.querySelector(".pd-todo-add input")!.getAttribute("placeholder")).toBe("Add to wishlist");
    expect(tab(v, "Wishlist").querySelector(".pd-tab-count")!.textContent).toBe("2");

    // Adding goes only to Wishlist.md, at the bottom.
    expect(await ctx.plugin.addTodo("Fuji lens cap", ctx.plugin.settings.wishlistNotePath)).toBe(true);
    const wish = ctx.files.get("00. PRIMARY FOLDER/Wishlist.md")!.content.split("\n");
    expect(wish.filter(Boolean).pop()).toMatch(/^- \[ \] Fuji lens cap ➕ \d{4}/);

    // Search and Review still see everything.
    expect((await ctx.plugin.getAllTasks()).some((t) => t.info.text === "New lens")).toBe(true);
    expect((await ctx.plugin.getTasks()).some((t) => t.info.text === "New lens")).toBe(false);
    ctx.plugin.settings.homeTab = "recent";
  });

  // ---------------------------------------------------------------- Queue

  const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
  const dt = (store: Record<string, string> = {}) => ({ setData: (k: string, v: string) => { store[k] = v; }, getData: (k: string) => store[k], effectAllowed: "" });
  const fire = (el: Element, type: string, extra: Record<string, unknown> = {}) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    for (const [k, v] of Object.entries(extra)) Object.defineProperty(ev, k, { value: v });
    el.dispatchEvent(ev);
    return ev;
  };
  const navBtn = (v: any, status: string) => [...v.contentEl.querySelectorAll(".pd-queue-nav-btn")].find((b: Element) => b.textContent!.startsWith(status)) as HTMLElement;
  const queueRows = (v: any) => [...v.contentEl.querySelectorAll(".pd-queue-list .pd-queue-item")] as HTMLElement[];
  const qFile = (name: string) => ctx.files.get(`Queue/${name}.md`)!;

  it("the settings page renders, with a Queue folder setting", async () => {
    const tab = new DashboardSettingTab(ctx.app, ctx.plugin);
    expect(() => tab.display()).not.toThrow();
  });

  it("Queue asks you to choose a folder first, on its page and on Home", async () => {
    expect(ctx.plugin.queueFolder()).toBeNull();
    const q = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    expect(q.contentEl.textContent).toContain("Choose where your Queue lives");
    expect(q.contentEl.querySelector(".pd-queue-nav")).toBeNull();
    const h = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    tab(h, "Queue Inbox").click();
    expect(listsBox(h).textContent).toContain("Choose where your Queue lives");
    expect(await ctx.plugin.createQueueItem("Nope", "Inbox")).toBeNull();
    expect([...ctx.files.keys()].some((k) => k.includes("Nope"))).toBe(false);
    ctx.plugin.settings.homeTab = "recent";
  });

  it("a new Queue item is its own note, with the five properties and the chosen status", async () => {
    ctx.plugin.settings.queueFolder = "Queue";
    const f = await ctx.plugin.createQueueItem("Call the dentist", "Inbox");
    expect(f!.path).toBe("Queue/Call the dentist.md");
    expect(qFile("Call the dentist").content).toMatch(/^---\ncreated: \d{4}-\d{2}-\d{2}T[\d:]+\nmodified: \d{4}-\d{2}-\d{2}T[\d:]+\nstatus: Inbox\neffort:\ncompleted:\n---\n$/);
    // Same title again: never overwrites.
    expect((await ctx.plugin.createQueueItem("Call the dentist", "Inbox"))!.path).toBe("Queue/Call the dentist 2.md");
    const items = ctx.plugin.getQueue();
    expect(items.map((i) => i.title).sort()).toEqual(["Call the dentist", "Call the dentist 2"]);
    expect(items.every((i) => i.status === "Inbox")).toBe(true);
  });

  it("the Queue page opens on Inbox with the six statuses on the left and counts", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    const names = [...v.contentEl.querySelectorAll(".pd-queue-nav-btn")].map((b: Element) => b.textContent!.replace(/\d+$/, ""));
    expect(names).toEqual(["Inbox", "Today", "Upcoming", "Someday", "Anyday", "Completed"]);
    expect(navBtn(v, "Inbox").classList.contains("is-active")).toBe(true);
    expect(navBtn(v, "Inbox").textContent).toBe("Inbox2");
    expect(v.contentEl.querySelector(".pd-queue-title")!.textContent).toBe("Inbox");
    expect(queueRows(v).map((r) => r.querySelector(".pd-task-text")!.textContent)).toHaveLength(2);
    expect((v.contentEl.querySelector(".pd-queue-main .pd-todo-add input") as HTMLInputElement).placeholder).toBe("Add to Inbox");
  });

  it("adding from the Queue page gives the item the status you are viewing", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    navBtn(v, "Today").click();
    await wait();
    const input = v.contentEl.querySelector(".pd-queue-main .pd-todo-add input") as HTMLInputElement;
    expect(input.placeholder).toBe("Add to Today");
    input.value = "Write the report";
    fire(input, "keydown", { key: "Enter" });
    await wait();
    expect(qFile("Write the report").content).toContain("status: Today");
    expect(ctx.plugin.getQueue().find((i) => i.title === "Write the report")!.status).toBe("Today");
    const again = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    navBtn(again, "Today").click();
    await wait();
    expect(again.contentEl.textContent).toContain("Write the report");
  });

  it("dragging an item onto a status on the left changes its status", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    const row = queueRows(v).find((r) => r.querySelector(".pd-task-text")!.textContent === "Call the dentist")!;
    expect(row.draggable).toBe(true);
    const store: Record<string, string> = {};
    fire(row, "dragstart", { dataTransfer: dt(store) });
    expect(store["text/plain"]).toBe("Queue/Call the dentist.md");
    const target = navBtn(v, "Upcoming");
    fire(target, "dragover", { dataTransfer: dt(store) });
    expect(target.classList.contains("is-over")).toBe(true);
    fire(target, "drop", { dataTransfer: dt(store) });
    await wait();
    expect(target.classList.contains("is-over")).toBe(false);
    expect(qFile("Call the dentist").fm!.status).toBe("Upcoming");
    expect(String(qFile("Call the dentist").fm!.modified)).toMatch(/^\d{4}-/);
    expect(qFile("Call the dentist").fm!.completed).toBeNull();
  });

  it("completing sets the completed date, and moving it out clears it", async () => {
    const f = qFile("Write the report").file as any;
    await ctx.plugin.setQueueStatus(f, "Completed");
    expect(qFile("Write the report").fm).toMatchObject({ status: "Completed" });
    expect(String(qFile("Write the report").fm!.completed)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Dropping it on Completed from the page does the same; the check circle on a completed row moves it back to Inbox.
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    navBtn(v, "Completed").click();
    await wait();
    const row = queueRows(v).find((r) => r.querySelector(".pd-task-text")!.textContent === "Write the report")!;
    expect(row.classList.contains("is-done")).toBe(true);
    expect(row.textContent).toContain("Completed");
    (row.querySelector(".pd-check") as HTMLElement).click();
    await wait();
    expect(qFile("Write the report").fm).toMatchObject({ status: "Inbox", completed: null });
  });

  it("Home's Queue Inbox tab shows the 10 newest Inbox items and adds new ones to the Inbox", async () => {
    for (let i = 1; i <= 12; i++) ctx.add(`Queue/Item ${String(i).padStart(2, "0")}.md`, "", { status: "Inbox", created: `2026-11-${String(i).padStart(2, "0")}T09:00:00`, modified: `2026-11-${String(i).padStart(2, "0")}T09:00:00` }, 30);
    ctx.plugin.invalidate();
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    tab(v, "Queue Inbox").click();
    const box = listsBox(v);
    const names = [...box.querySelectorAll(".pd-queue-item .pd-task-text")].map((e) => e.textContent);
    expect(names).toHaveLength(10);
    expect(names[0]).toMatch(/^(Call the dentist 2|Write the report)$/); // created today: newest
    expect(names).toContain("Item 12");
    expect(names).not.toContain("Item 01");
    expect(box.textContent).toMatch(/Showing 10 of \d+/);
    expect(Number(tab(v, "Queue Inbox").querySelector(".pd-tab-count")!.textContent)).toBeGreaterThan(10);
    const input = box.querySelector(".pd-todo-add input") as HTMLInputElement;
    expect(input.placeholder).toBe("Add to Queue Inbox");
    input.value = "Book flights";
    fire(input, "keydown", { key: "Enter" });
    await wait();
    expect(qFile("Book flights").content).toContain("status: Inbox");
    ctx.plugin.settings.homeTab = "recent";
  });

  it("clicking an item opens the pop-up; saving changes the note body, status, effort, title and modified date", async () => {
    const file = qFile("Item 05").file as any;
    qFile("Item 05").content = "---\ncreated: 2026-11-05T09:00:00\nmodified: 2026-11-05T09:00:00\nstatus: Inbox\n---\nold notes\n![[Pasted image 1.png]]\n";
    const m = new QueueItemModal(ctx.app, ctx.plugin, file);
    m.open();
    await wait();
    const c = m.contentEl;
    const [title] = c.querySelectorAll("input") as any;
    const [status, effort] = c.querySelectorAll("select") as any;
    const area = c.querySelector("textarea") as HTMLTextAreaElement;
    expect(title.value).toBe("Item 05");
    expect(status.value).toBe("Inbox");
    expect([...status.options].map((o: any) => o.value)).toEqual(["Inbox", "Today", "Upcoming", "Someday", "Anyday", "Completed"]);
    expect([...effort.options].map((o: any) => o.value)).toEqual(["", "1", "2", "3", "4", "5"]);
    expect(area.value).toBe("old notes\n![[Pasted image 1.png]]\n"); // the note's own body

    title.value = "Item five"; fire(title, "input");
    status.value = "Today"; fire(status, "change");
    effort.value = "4"; fire(effort, "change");
    area.value = "new notes with **bold**\n![[Pasted image 1.png]]"; fire(area, "input");
    (c.querySelector(".mod-cta") as HTMLElement).click();
    await wait(50);

    const saved = ctx.files.get("Queue/Item five.md")!;
    expect(ctx.files.has("Queue/Item 05.md")).toBe(false);
    expect(saved.content).toBe("---\ncreated: 2026-11-05T09:00:00\nmodified: 2026-11-05T09:00:00\nstatus: Inbox\n---\nnew notes with **bold**\n![[Pasted image 1.png]]\n");
    expect(saved.fm).toMatchObject({ status: "Today", effort: 4 });
    expect(String(saved.fm!.modified)).not.toBe("2026-11-05T09:00:00");
  });

  it("closing the pop-up with nothing changed writes nothing; closing after a change saves it", async () => {
    const f = ctx.files.get("Queue/Item five.md")!;
    const file = f.file as any;
    const before = JSON.stringify([f.content, f.fm]);
    const m = new QueueItemModal(ctx.app, ctx.plugin, file);
    m.open();
    await wait();
    m.close();
    await wait();
    expect(JSON.stringify([f.content, f.fm])).toBe(before);

    const m2 = new QueueItemModal(ctx.app, ctx.plugin, file);
    m2.open();
    await wait();
    const area = m2.contentEl.querySelector("textarea") as HTMLTextAreaElement;
    area.value = "typed, then closed with the X"; fire(area, "input");
    m2.close();
    await wait(50);
    expect(f.content).toContain("typed, then closed with the X");
  });

  it("pasting an image saves it as an attachment and embeds it in the body", async () => {
    const file = ctx.files.get("Queue/Item five.md")!.file as any;
    const m = new QueueItemModal(ctx.app, ctx.plugin, file);
    m.open();
    await wait();
    const area = m.contentEl.querySelector("textarea") as HTMLTextAreaElement;
    area.value = "before after"; fire(area, "input");
    area.selectionStart = area.selectionEnd = 7;
    const png = { kind: "file", type: "image/png", getAsFile: () => ({ arrayBuffer: async () => new ArrayBuffer(8) }) };
    const ev = fire(area, "paste", { clipboardData: { items: [png], getData: () => "" } });
    await wait(50);
    expect(ev.defaultPrevented).toBe(true);
    expect(area.value).toMatch(/^before !\[\[Pasted image \d{14}\.png\]\]after$/);
    expect([...ctx.files.keys()].some((k) => /^Attachments\/Pasted image \d{14}\.png$/.test(k))).toBe(true);
    // Pasting text (even if an image rides along) stays a normal paste.
    const ev2 = fire(area, "paste", { clipboardData: { items: [png], getData: () => "some text" } });
    expect(ev2.defaultPrevented).toBe(false);
    (m.contentEl.querySelector(".mod-cta") as HTMLElement).click();
    await wait(50);
    expect(ctx.files.get("Queue/Item five.md")!.content).toMatch(/!\[\[Pasted image \d{14}\.png\]\]after\n$/);
  });

  it("modified is stamped only after a real edit, and completed follows the status however it was changed", async () => {
    const fx = ctx.files.get("Queue/Item 12.md")!;
    const file = fx.file as any;
    fx.content = "---\ncreated: 2026-11-12T09:00:00\nmodified: 2026-11-12T09:00:00\nstatus: Inbox\n---\nbody\n";
    fx.fm = { status: "Inbox", created: "2026-11-12T09:00:00", modified: "2026-11-12T09:00:00" };
    await ctx.plugin.rememberQueueNote(file);

    // Nothing changed: no stamp.
    await ctx.plugin.reconcileQueueNote(file);
    expect(fx.fm!.modified).toBe("2026-11-12T09:00:00");
    // The plugin's own stamp is not an edit.
    fx.content = fx.content.replace("modified: 2026-11-12T09:00:00", "modified: 2030-01-01T00:00:00");
    await ctx.plugin.reconcileQueueNote(file);
    expect(fx.fm!.modified).toBe("2026-11-12T09:00:00");
    // A real edit is stamped.
    fx.content = fx.content.replace("body", "body, edited");
    await ctx.plugin.reconcileQueueNote(file);
    expect(String(fx.fm!.modified)).not.toBe("2026-11-12T09:00:00");
    const stamped = fx.fm!.modified;
    await ctx.plugin.reconcileQueueNote(file); // and not again
    expect(fx.fm!.modified).toBe(stamped);

    // Status set to Completed by hand in the note: the completed date appears.
    fx.fm!.status = "Completed";
    await ctx.plugin.reconcileQueueNote(file);
    expect(String(fx.fm!.completed)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // And leaving Completed by hand clears it.
    fx.fm!.status = "Someday";
    await ctx.plugin.reconcileQueueNote(file);
    expect(fx.fm!.completed).toBeNull();
    // Notes outside the Queue folder are never touched.
    const outside = ctx.files.get("Dune.md")!;
    const copy = JSON.stringify(outside.fm);
    outside.fm!.status = "Completed";
    await ctx.plugin.reconcileQueueNote(outside.file as any);
    expect(outside.fm!.completed).toBeUndefined();
    outside.fm = JSON.parse(copy);
  });

  // ---------------------------------------------------------------- Today (running daily log)

  const LOG = "00. PRIMARY FOLDER/Running Daily Log.md";
  const headingNow = () => {
    const d = new Date();
    const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${({ 1: "st", 2: "nd", 3: "rd" } as any)[n % 10] ?? "th"}`);
    const W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return `# **${W[d.getDay()]}, ${M[d.getMonth()]} ${ord(d.getDate())} ${d.getFullYear()}**`;
  };
  const todayBtn = (v: any) => [...v.contentEl.querySelectorAll(".pd-actions .pd-btn")].find((b: Element) => b.textContent === "Today") as HTMLElement;

  it("Today adds a new day at the top of the running log when the top day is older, and opens it there in a new tab", async () => {
    const fx = ctx.files.get(LOG)!;
    const before = fx.content;
    expect(before).not.toContain(headingNow());
    ctx.app.opened.length = 0; ctx.app.openedState.length = 0;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    todayBtn(v).click();
    await wait(50);
    const lines = fx.content.split("\n");
    expect(lines[0]).toBe("");
    expect(lines[1]).toBe(headingNow());
    expect(fx.content.endsWith(before)).toBe(true); // everything that was there is still there, below
    expect(fx.content.slice(0, fx.content.length - before.length)).toBe(buildDaySection(new Date()));
    expect(ctx.app.opened).toEqual([LOG]);
    expect(ctx.app.openedState[0]).toEqual({ eState: { line: 1 } });
  });

  it("Today does not add a second day when today is already on top, and still opens the log", async () => {
    const fx = ctx.files.get(LOG)!;
    const once = fx.content;
    ctx.app.opened.length = 0;
    await ctx.plugin.openToday();
    await ctx.plugin.openToday();
    expect(fx.content).toBe(once);
    expect(fx.content.split(headingNow()).length - 1).toBe(1);
    expect(ctx.app.opened).toEqual([LOG, LOG]);
  });

  it("Undo takes the added day out again and leaves the rest untouched", async () => {
    const fx = ctx.files.get(LOG)!;
    const withToday = fx.content;
    const original = withToday.slice(buildDaySection(new Date()).length);
    fx.content = original; // pretend it is a new day again
    Notice.lastFragment = null;
    await ctx.plugin.openToday();
    expect(fx.content).toBe(withToday);
    (Notice.lastFragment!.querySelector(".pd-undo") as HTMLElement).click();
    await wait(30);
    expect(fx.content).toBe(original);
  });

  it("Today uses whichever note is chosen in settings, and creates it if it is missing", async () => {
    const was = ctx.plugin.settings.dailyLogPath;
    const oldLogBefore = ctx.files.get(LOG)!.content;
    ctx.plugin.settings.dailyLogPath = "Logs 2027/Running Daily Log 2027.md";
    ctx.app.opened.length = 0;
    await ctx.plugin.openToday();
    const fx = ctx.files.get("Logs 2027/Running Daily Log 2027.md")!;
    expect(fx.content).toBe(buildDaySection(new Date()));
    expect(ctx.app.opened).toEqual(["Logs 2027/Running Daily Log 2027.md"]);
    expect(ctx.files.get(LOG)!.content).toBe(oldLogBefore); // the old log is left alone
    ctx.plugin.settings.dailyLogPath = was;
  });

  it("a log with frontmatter keeps it on top", async () => {
    const was = ctx.plugin.settings.dailyLogPath;
    ctx.add("Logs 2027/With properties.md", "---\ntags: log\n---\n" + buildDaySection(new Date(2026, 10, 2)), { tags: "log" });
    ctx.plugin.settings.dailyLogPath = "Logs 2027/With properties.md";
    await ctx.plugin.openToday();
    const c = ctx.files.get("Logs 2027/With properties.md")!.content;
    expect(c.startsWith("---\ntags: log\n---\n\n" + headingNow())).toBe(true);
    ctx.plugin.settings.dailyLogPath = was;
  });

  it("typing !1 to !5 in any Queue add box sets the effort and keeps it out of the title", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    const input = v.contentEl.querySelector(".pd-queue-main .pd-todo-add input") as HTMLInputElement;
    input.value = "Continue with downsizing !5";
    fire(input, "keydown", { key: "Enter" });
    await wait();
    expect(ctx.files.has("Queue/Continue with downsizing.md")).toBe(true);
    expect(qFile("Continue with downsizing").content).toContain("effort: 5");
    expect(qFile("Continue with downsizing").content).not.toContain("!5");
    expect(ctx.plugin.getQueue().find((i) => i.title === "Continue with downsizing")).toMatchObject({ effort: 5, status: "Inbox" });

    // The Home quick add understands it too.
    ctx.plugin.settings.homeTab = "queue";
    const h2 = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const hin = listsBox(h2).querySelector(".pd-todo-add input") as HTMLInputElement;
    hin.value = "!2 Water the plants";
    fire(hin, "keydown", { key: "Enter" });
    await wait();
    expect(ctx.plugin.getQueue().find((i) => i.title === "Water the plants")).toMatchObject({ effort: 2, status: "Inbox" });
    ctx.plugin.settings.homeTab = "recent";

    // Not an effort: left in the title. Effort alone: nothing is added.
    expect((await ctx.plugin.addQueueFromText("Wow!5 that was close", "Inbox"))!.basename).toBe("Wow!5 that was close");
    const count = ctx.plugin.getQueue().length;
    Notice.messages.length = 0;
    expect(await ctx.plugin.addQueueFromText("!4", "Inbox")).toBeNull();
    expect(ctx.plugin.getQueue().length).toBe(count);
    expect(Notice.messages.join(" ")).toContain("Add a title");
  });

  it("the effort filter shows only the chosen efforts, grouped, and several can be on at once", async () => {
    const mk = (name: string, effort: number | undefined, day: number) =>
      ctx.add(`Queue/${name}.md`, "", { status: "Anyday", ...(effort ? { effort } : {}), created: `2026-10-${String(day).padStart(2, "0")}T09:00:00`, modified: `2026-10-${String(day).padStart(2, "0")}T09:00:00` }, 40);
    mk("E1 older", 1, 1); mk("E1 newer", 1, 2); mk("E2 only", 2, 3); mk("E4 only", 4, 4); mk("E5 only", 5, 5); mk("No effort", undefined, 6);
    ctx.plugin.invalidate();

    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-queue");
    navBtn(v, "Anyday").click();
    await wait();
    const filterBtns = () => [...v.contentEl.querySelectorAll(".pd-effort-btn")] as HTMLElement[];
    const names = () => queueRows(v).map((r) => r.querySelector(".pd-task-text")!.textContent);
    const groups = () => [...v.contentEl.querySelectorAll(".pd-queue-group .pd-group-title")].map((e) => e.textContent);

    // The five buttons sit between the add box and the list, with counts.
    expect(filterBtns().map((b) => b.firstChild!.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    expect(filterBtns().map((b) => b.querySelector(".pd-tab-count")?.textContent ?? "")).toEqual(["2", "1", "", "1", "1"]);
    const order = [...v.contentEl.querySelector(".pd-queue-main")!.children].map((c) => c.className.split(" ")[0]);
    expect(order.indexOf("pd-todo-add")).toBeLessThan(order.indexOf("pd-effort-filter"));
    expect(order.indexOf("pd-effort-filter")).toBeLessThan(order.indexOf("pd-queue-list"));

    // Nothing on: everything, ungrouped.
    expect(names()).toHaveLength(6);
    expect(groups()).toEqual([]);

    // Turn on 4 and 1 (in that order): the list is grouped easiest first, newest first within a group.
    filterBtns()[3].click(); await wait();
    filterBtns()[0].click(); await wait();
    expect(groups()).toEqual(["Effort 1", "Effort 4"]);
    expect(names()).toEqual(["E1 newer", "E1 older", "E4 only"]);
    expect(v.contentEl.querySelector(".pd-queue-top")!.textContent).toContain("3 of 6 items");
    expect(filterBtns()[0].classList.contains("is-active")).toBe(true);
    expect(filterBtns()[1].classList.contains("is-active")).toBe(false);

    // Turn one off, and add a third.
    filterBtns()[0].click(); await wait();
    filterBtns()[4].click(); await wait();
    expect(groups()).toEqual(["Effort 4", "Effort 5"]);
    expect(names()).toEqual(["E4 only", "E5 only"]);

    // The filter stays on when you change status, and says so when nothing matches.
    navBtn(v, "Completed").click(); await wait();
    expect(v.contentEl.textContent).toContain("Nothing in Completed with that effort");

    // Clear brings everything back.
    ([...v.contentEl.querySelectorAll(".pd-effort-filter .pd-link")].find((b) => b.textContent === "Clear") as HTMLElement).click(); await wait();
    expect(v.contentEl.querySelector(".pd-effort-filter .pd-link")).toBeNull();
    navBtn(v, "Anyday").click(); await wait();
    expect(names()).toHaveLength(6);
  });

  // ------------------------------------------------ Obsidian's own editor in the Queue pop-up

  // A stand-in for Obsidian's internal editor classes, shaped the way the plugin finds them.
  const fakeEditorRegistry = (mode: "ok" | "throw" | "noget" | "mismatch") => {
    const made: any[] = [];
    let tempUnloads = 0;
    class Scrollable {
      value = ""; destroyed = false; focused = false; editor: any; containerEl: any;
      constructor(public app?: any, container?: any, public owner?: any) {
        if (mode === "throw" && owner) throw new Error("boom");
        this.containerEl = container;
        this.editor = {
          replaceSelection: (t: string) => { this.value += t; this.onUpdate({}, true); },
          focus: () => { this.focused = true; },
          getCursor: (w: string) => ({ line: w === "from" ? 0 : this.value.split("\n").length - 1 }),
          getLine: (n: number) => this.value.split("\n")[n],
          setLine: (n: number, t: string) => { const l = this.value.split("\n"); l[n] = t; this.value = l.join("\n"); this.onUpdate({}, true); },
        };
        if (owner) made.push(this);
      }
      get() { return mode === "mismatch" ? this.value + "!" : this.value; }
      set(v: string) { this.value = v; }
      onUpdate(_u: unknown, _changed: boolean) {}
      destroy() { this.destroyed = true; }
      type(t: string) { this.value += t; this.onUpdate({}, true); }
    }
    if (mode === "noget") delete (Scrollable.prototype as any).get;
    class WidgetEdit extends Scrollable {}
    const md = () => ({ editable: false, editMode: null as any, load() {}, showEditor() { this.editMode = new WidgetEdit(); }, unload() { tempUnloads++; } });
    return { registry: { embedByExtension: { md } }, made, tempUnloads: () => tempUnloads };
  };
  const openItem = async (title: string, body: string) => {
    const f = (await ctx.plugin.createQueueItem(title, "Inbox", body))!;
    const m = new QueueItemModal(ctx.app, ctx.plugin, f as any);
    m.open();
    await wait();
    return { f, m, fx: ctx.files.get(f.path)! };
  };
  const usingTextBox = (m: any) => !!m.contentEl.querySelector("textarea.pd-queue-body") && !m.contentEl.querySelector(".pd-queue-editor");

  it("uses Obsidian's own editor when it is available: no text box, no preview tabs, the note body is in it", async () => {
    const fake = fakeEditorRegistry("ok");
    ctx.app.embedRegistry = fake.registry;
    const { m, fx } = await openItem("Live editor item", "hello **world**");
    expect(m.contentEl.querySelector(".pd-queue-editor")).toBeTruthy();
    expect(m.contentEl.querySelector("textarea")).toBeNull();
    expect(m.contentEl.querySelector(".pd-queue-tabs")).toBeNull();
    expect(fake.made).toHaveLength(1);
    expect(fake.made[0].value.trim()).toBe("hello **world**"); // the note's own body
    expect(fake.tempUnloads()).toBe(1); // the temporary embed used to find the editor is cleaned up

    fake.made[0].type(" and more"); // typing in the editor
    m.close(); // closing saves
    await wait(50);
    expect(fx.content).toMatch(/hello \*\*world\*\*\n and more\n$/);
    expect(fake.made[0].destroyed).toBe(true);
    delete ctx.app.embedRegistry;
  });

  it("image paste and drop go to the right place with the real editor, and Ctrl/Cmd+Enter saves", async () => {
    const fake = fakeEditorRegistry("ok");
    ctx.app.embedRegistry = fake.registry;
    const { m, fx } = await openItem("Live editor images", "note");
    const host = m.contentEl.querySelector(".pd-queue-editor") as HTMLElement;
    const png = { kind: "file", type: "image/png", getAsFile: () => ({ arrayBuffer: async () => new ArrayBuffer(8) }) };
    const ev = fire(host, "paste", { clipboardData: { items: [png], getData: () => "" } });
    await wait(50);
    expect(ev.defaultPrevented).toBe(true); // the editor never sees it
    expect(fake.made[0].value).toMatch(/!\[\[Pasted image \d{14}\.png\]\]$/);
    // Pasted text is left to the editor.
    expect(fire(host, "paste", { clipboardData: { items: [png], getData: () => "text" } }).defaultPrevented).toBe(false);

    const key = new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true });
    host.dispatchEvent(key);
    await wait(50);
    expect(key.defaultPrevented).toBe(true);
    expect(fx.content).toMatch(/!\[\[Pasted image \d{14}\.png\]\]\n$/);
    expect(fake.made[0].destroyed).toBe(true);
    delete ctx.app.embedRegistry;
  });

  it("falls back to the text box, with everything working, if anything about the editor is wrong", async () => {
    const warn = console.warn; console.warn = () => {};
    try {
      for (const mode of ["throw", "noget", "mismatch"] as const) {
        const fake = fakeEditorRegistry(mode);
        ctx.app.embedRegistry = fake.registry;
        const { m, fx } = await openItem(`Fallback ${mode}`, "plain");
        expect(usingTextBox(m), mode).toBe(true);
        expect(m.contentEl.querySelector(".pd-queue-tabs"), mode).toBeTruthy(); // the Write / Preview toggle is back
        expect(m.contentEl.querySelector(".pd-queue-fallback")!.textContent, mode).toContain("couldn't be used"); // and it says why
        const area = m.contentEl.querySelector("textarea") as HTMLTextAreaElement;
        expect(area.value.trim()).toBe("plain");
        area.value = `typed in the ${mode} fallback`; fire(area, "input");
        m.close();
        await wait(50);
        expect(fx.content, mode).toContain(`typed in the ${mode} fallback`);
        // The half-built editor was cleaned up.
        if (mode !== "noget") expect(fake.made.every((e: any) => e.destroyed), mode).toBe(true);
        delete ctx.app.embedRegistry;
      }
      // No internals at all (a different Obsidian): the text box.
      const none = await openItem("Fallback none", "plain");
      expect(usingTextBox(none.m)).toBe(true);
      none.m.close(); await wait(20);
      // Switched off in settings: the text box even when the editor is available.
      ctx.app.embedRegistry = fakeEditorRegistry("ok").registry;
      ctx.plugin.settings.queueLiveEditor = false;
      const off = await openItem("Fallback off", "plain");
      expect(usingTextBox(off.m)).toBe(true);
      expect(off.m.contentEl.querySelector(".pd-queue-fallback")).toBeNull(); // switched off on purpose: no apology
      off.m.close(); await wait(20);
    } finally {
      console.warn = warn;
      ctx.plugin.settings.queueLiveEditor = true;
      delete ctx.app.embedRegistry;
    }
  });

  it("Home has no top button bar, and exactly the eleven shortcut buttons under the date, in order", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect(v.contentEl.querySelector(".pd-nav")).toBeNull();
    const bar = v.contentEl.querySelector(".pd-actions") as HTMLElement;
    const btns = [...bar.querySelectorAll(".pd-btn")] as HTMLElement[];
    expect(btns[0].classList.contains("pd-btn-today")).toBe(true); // the yellow one
    expect(btns[btns.length - 1].classList.contains("pd-btn-right")).toBe(true); // + Log, far right
    expect(btns.filter((b) => b.classList.contains("pd-btn-today") || b.classList.contains("pd-btn-right"))).toHaveLength(2);
    expect(btns.map((b) => b.textContent)).toEqual(["Today", "Queue", "Add Quick Thought", "Open Inbox", "Cookbook", "Drinks", "Journal", "TV/Movies", "Look Back", "Log"]);
  });

  it("other pages have just a Home button at the top", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-tasks");
    const nav = v.contentEl.querySelector(".pd-nav") as HTMLElement;
    expect([...nav.querySelectorAll("button")].map((b: Element) => b.textContent)).toEqual(["Home"]);
  });

  it("the Add box has only the text box and the Add button, and adds a plain bullet at the top", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const box = v.contentEl.querySelector(".pd-home-capture") as HTMLElement;
    expect(box.querySelectorAll("input")).toHaveLength(1);
    expect((box.querySelector("input") as HTMLInputElement).placeholder).toBe("Add to Random Notes");
    expect([...box.querySelectorAll("button")].map((b: Element) => b.textContent)).toEqual(["Add"]);
    (box.querySelector("input") as HTMLInputElement).value = "call Sam ~15m !low @fri";
    (box.querySelector("button") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(ctx.files.get("Inbox.md")!.content.split("\n")[0]).toBe("- call Sam ~15m !low @fri");
  });

  it("section cards fold shut when you click the title bar, and stay that way", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const card = () => [...v.contentEl.querySelectorAll(".pd-card")].find((c: Element) => c.querySelector(".pd-card-title")?.textContent === "Favorites") as HTMLElement;
    expect(card().classList.contains("is-collapsed")).toBe(false);
    (card().querySelector(".pd-card-head") as HTMLElement).click();
    expect(card().classList.contains("is-collapsed")).toBe(true);
    expect(ctx.plugin.settings.collapsedSections).toContain("favorites");
    const again = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const c2 = [...again.contentEl.querySelectorAll(".pd-card")].find((c: Element) => c.querySelector(".pd-card-title")?.textContent === "Favorites") as HTMLElement;
    expect(c2.classList.contains("is-collapsed")).toBe(true);
    (c2.querySelector(".pd-card-head") as HTMLElement).click();
    expect(ctx.plugin.settings.collapsedSections).not.toContain("favorites");
    // The two-tab box folds from its title bar, but clicking a tab does not fold it.
    const box = listsBox(again);
    expect(box.querySelector(".pd-card-head")!.classList.contains("is-collapsible")).toBe(true);
    tab(again, "Review Clipboard").click();
    expect(box.classList.contains("is-collapsed")).toBe(false);
    (box.querySelector(".pd-card-head") as HTMLElement).click();
    expect(box.classList.contains("is-collapsed")).toBe(true);
    (box.querySelector(".pd-card-head") as HTMLElement).click();
    expect(ctx.plugin.settings.collapsedSections).not.toContain("lists");
  });

  it("Tasks lists newest first, with the created date and note title next to each other", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-tasks");
    const rows = [...v.contentEl.querySelectorAll(".pd-task")] as HTMLElement[];
    const texts = rows.map((r) => r.querySelector(".pd-task-text")!.textContent);
    expect(texts.indexOf("Newer task")).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf("Newer task")).toBeLessThan(texts.indexOf("Older task"));
    const row = rows[texts.indexOf("Newer task")];
    const meta = row.querySelector(".pd-task-meta")!.textContent!;
    expect(meta).toMatch(/Created .* - Task list notes$/);
    expect(v.contentEl.querySelector(".pd-group-head")).toBeNull();
  });

  it("Look Back shows notes created or last edited on this day in earlier years", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-lookback");
    const card = [...v.contentEl.querySelectorAll(".pd-card")].find((c: Element) => c.querySelector(".pd-card-title")?.textContent === "On this day") as HTMLElement;
    expect(card).toBeTruthy();
    const names = [...card.querySelectorAll(".pd-logrow-name")].map((e) => e.textContent);
    expect(names).toContain("Anniversary note");
    expect(names).not.toContain("Pine & Plum");
    expect(card.textContent).toContain(String(new Date().getFullYear() - 1));
    expect(card.textContent).toContain("created");
  });

  it("Add Quick Thought saves a minute-stamped note in the Quick Thoughts folder", async () => {
    const m = new QuickThoughtModal(ctx.app, ctx.plugin);
    m.open();
    const area = m.contentEl.querySelector("textarea") as HTMLTextAreaElement;
    area.value = "Ask Sam about the stall permit."; area.dispatchEvent(new Event("input"));
    expect(m.contentEl.textContent).toMatch(/Quick Thoughts\/\d{4}-\d{2}-\d{2} \d{1,2}\.\d{2} [AP]M\.md/);
    (m.contentEl.querySelector(".mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const key = [...ctx.files.keys()].find((k) => /^Quick Thoughts\/\d{4}-\d{2}-\d{2} \d{1,2}\.\d{2} [AP]M\.md$/.test(k))!;
    expect(key).toBeTruthy();
    expect(ctx.files.get(key)!.content).toMatch(/^---\ncreated: .*\ntags:\ncategory:\n  - "\[\[Quick Thought\]\]"\n---\nAsk Sam/);
    expect(ctx.app.opened).not.toContain(key);
  });

  it("See all Quick Thoughts opens the note, or says it is missing", async () => {
    Notice.messages.length = 0;
    await ctx.plugin.openAllQuickThoughts();
    expect(Notice.messages.join(" ")).toContain("Quick Thoughts/All Quick Thoughts.md");
    ctx.add("Quick Thoughts/All Quick Thoughts.md", "base here", { });
    await ctx.plugin.openAllQuickThoughts();
    expect(ctx.app.opened).toContain("Quick Thoughts/All Quick Thoughts.md");
  });

  it("Library groups by category to start with and remembers the choice", async () => {
    await render(ctx.plugin, ctx.app, "personal-dashboard-library");
    expect(ctx.plugin.libraryState.groupKey).toBe("category");
    ctx.plugin.libraryState.groupKey = "status";
    ctx.plugin.persistLibrary();
    expect(ctx.plugin.settings.libraryState!.groupKey).toBe("status");
    ctx.plugin.libraryState.groupKey = "category";
    ctx.plugin.persistLibrary();
  });

  it("Library works in every layout", async () => {
    for (const layout of ["list", "board", "calendar"] as const) {
      ctx.plugin.libraryState.layout = layout;
      const v = await render(ctx.plugin, ctx.app, "personal-dashboard-library");
      expect(v.contentEl.querySelector(".pd-library")!.textContent!.length, layout).toBeGreaterThan(5);
    }
  });

  it("Search finds notes, tasks and inbox lines", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-search");
    const input = v.contentEl.querySelector("input") as HTMLInputElement;
    input.value = "stall";
    input.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 600));
    expect(v.contentEl.textContent).toContain("Stall price list");
    expect(v.contentEl.textContent).toContain("Autumn market stall");
  });

  it("never shows the text of a sealed letter", async () => {
    expect(ctx.plugin.sealedPaths().has("Sealed letter.md")).toBe(true);
    const search = await render(ctx.plugin, ctx.app, "personal-dashboard-search");
    const input = search.contentEl.querySelector("input") as HTMLInputElement;
    input.value = "secret";
    input.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 600));
    expect(search.contentEl.textContent).not.toContain("Sealed letter");
    ctx.plugin.libraryState.layout = "list"; ctx.plugin.libraryState.category = ""; ctx.plugin.libraryState.search = "";
    const lib = await render(ctx.plugin, ctx.app, "personal-dashboard-library");
    expect(lib.contentEl.textContent).not.toContain("Sealed letter");
    const ov = await render(ctx.plugin, ctx.app, "personal-dashboard-overview", { path: "Sealed letter.md" });
    expect(ov.contentEl.textContent).toContain("sealed letter");
    expect(ov.contentEl.textContent).not.toContain("secret");
    expect(ctx.plugin.gardenToday(50).picks.map((f) => f.basename)).not.toContain("Sealed letter");
    // The arrived letter is not sealed.
    expect(ctx.plugin.sealedPaths().has("Letter to future me.md")).toBe(false);
  });

  it("reads inbox lines with old 24-hour stamps and new 12-hour ones", async () => {
    ctx.files.get("Inbox.md")!.content += "- 2026-11-10 2:32 PM new style\n- 2026-11-11 11:05 am lower case\n";
    const items = await readInbox(ctx.app, ctx.plugin.settings);
    const byText = Object.fromEntries(items.map((i) => [i.text, i.added]));
    expect(byText["old thought"]).toBe("2026-10-01");
    expect(byText["new style"]).toBe("2026-11-10");
    expect(byText["lower case"]).toBe("2026-11-11");
  });

  it("captures a plain bullet to the top of the inbox", async () => {
    expect(await ctx.plugin.capture("buy stamps")).toBe(true);
    expect(ctx.files.get("Inbox.md")!.content.split("\n")[0]).toBe("- buy stamps");
  });

  it("toggles a task and its done date", async () => {
    const tasks = await ctx.plugin.getTasks();
    const t = tasks.find((x) => x.info.text === "Stall price list")!;
    await ctx.plugin.toggleTask(t);
    expect(ctx.files.get("Plans/Autumn market stall.md")!.content).toMatch(/- \[x\] Stall price list .* ✅ \d{4}/);
  });

  it("favorites toggle for notes and canvases", async () => {
    const note = ctx.files.get("Pine & Plum.md")!.file as any;
    await ctx.plugin.toggleFavorite(note);
    expect(ctx.files.get("Pine & Plum.md")!.fm!.favorite).toBe(true);
    const canvas = ctx.files.get("Whiteboard.canvas")!.file as any;
    await ctx.plugin.toggleFavorite(canvas);
    expect(ctx.plugin.settings.favoriteFiles).toContain("Whiteboard.canvas");
    ctx.plugin.invalidate();
    expect(ctx.plugin.getFavorites().map((f) => f.file.basename)).toContain("Whiteboard");
  });

  it("logs a journal entry with a title, a mood button and the date in front", async () => {
    ctx.plugin.settings.moods = ["Happy", "Sad", "Mad", "Calm"];
    const m = new LogModal(ctx.app, ctx.plugin, "journal");
    m.open();
    const title = m.contentEl.querySelector("input") as HTMLInputElement;
    title.value = "Quiet Sunday"; title.dispatchEvent(new Event("input"));
    const moods = [...m.contentEl.querySelectorAll(".pd-pick")].map((b) => b.textContent);
    expect(moods).toEqual(expect.arrayContaining(["Happy", "Sad", "Mad", "Calm"]));
    [...m.contentEl.querySelectorAll(".pd-pick")].find((b) => b.textContent === "Calm")!.dispatchEvent(new Event("click"));
    const ta = m.contentEl.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "Slow morning."; ta.dispatchEvent(new Event("input"));
    (m.contentEl.querySelector(".pd-footer .mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const key = [...ctx.files.keys()].find((k) => /^\d{4}-\d{2}-\d{2} - Quiet Sunday\.md$/.test(k));
    expect(key).toBeTruthy();
    expect(ctx.files.get(key!)!.content).toContain("mood: Calm");
    ctx.plugin.settings.moods = ["Happy", "Sad", "Mad"];
  });

  it("books and movies offer rating buttons 1 to 5", async () => {
    for (const id of ["book", "screen"]) {
      const m = new LogModal(ctx.app, ctx.plugin, id);
      m.open();
      expect([...m.contentEl.querySelectorAll(".pd-num")].map((b) => b.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    }
  });

  it("Home buttons open the Cookbook, Drinks, Journal and TV/Movies pages", async () => {
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const nav: string[] = [];
    (ctx.plugin as any).navigate = async (_l: unknown, id: string) => { nav.push(id); };
    const btns = [...v.contentEl.querySelectorAll(".pd-actions .pd-btn")] as HTMLElement[];
    for (const label of ["Cookbook", "Drinks", "Journal", "TV/Movies"]) btns.find((b) => b.textContent === label)!.click();
    expect(nav).toEqual(["cookbook", "drinks", "journal", "screen"]);
    delete (ctx.plugin as any).navigate;
  });

  it("logs a restaurant with a rating through the modal", async () => {
    const m = new LogModal(ctx.app, ctx.plugin, "place");
    m.open();
    const name = m.contentEl.querySelector("input") as HTMLInputElement;
    name.value = "Noodle Bar"; name.dispatchEvent(new Event("input"));
    [...m.contentEl.querySelectorAll(".pd-num")].find((b) => b.textContent === "8")!.dispatchEvent(new Event("click"));
    expect(m.contentEl.querySelector(".pd-preview")!.textContent).toContain("rating: 8");
    (m.contentEl.querySelector(".pd-footer .mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(ctx.files.has("Noodle Bar.md")).toBe(true);
  });

  it("saves a letter and a decision", async () => {
    const l = new LetterModal(ctx.app, ctx.plugin);
    l.open();
    const ta = l.contentEl.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "Hello"; ta.dispatchEvent(new Event("input"));
    (l.contentEl.querySelector(".pd-footer .mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect([...ctx.files.keys()].some((k) => k.startsWith("Letter to future me 20"))).toBe(true);

    const d = new DecisionModal(ctx.app, ctx.plugin);
    d.open();
    const title = d.contentEl.querySelector("input") as HTMLInputElement;
    title.value = "Move the stall"; title.dispatchEvent(new Event("input"));
    (d.contentEl.querySelector(".pd-footer .mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(ctx.files.get("Move the stall.md")!.content).toContain("status: open");
  });

  it("looks back on a decision, keeps a letter, and snoozes a garden note", async () => {
    const dec = ctx.files.get("Raise prices.md")!.file as any;
    await ctx.plugin.applyLookBack(dec, "Right call", "Sales held.");
    expect(ctx.files.get("Raise prices.md")!.fm).toMatchObject({ status: "reviewed", outcome: "Right call" });
    expect(ctx.files.get("Raise prices.md")!.content).toContain("**Right call.** Sales held.");
    await ctx.plugin.keepLetter(ctx.files.get("Letter to future me.md")!.file as any);
    expect(ctx.files.get("Letter to future me.md")!.fm!.kept).toBe(true);
    const old = ctx.files.get("Old idea.md")!.file as any;
    await ctx.plugin.snoozeGarden(old, "never");
    expect(ctx.plugin.gardenToday(10).picks.map((f) => f.basename)).not.toContain("Old idea");
  });

  it("stops suggesting earlier recipe sources, once, for already-saved settings", async () => {
    const { app } = makeApp();
    const plugin = new DashboardPlugin(app, {} as any);
    const old = JSON.parse(JSON.stringify(ctx.plugin.settings.logTypes));
    old.find((t: any) => t.id === "cooked").fields.find((f: any) => f.key === "source").suggest = true;
    (plugin as any).store = { logTypes: old };
    await plugin.onload();
    const src = () => plugin.settings.logTypes.find((t) => t.id === "cooked")!.fields.find((f) => f.key === "source")!;
    expect(src().suggest).toBeFalsy();
    expect(plugin.settings.migrations).toContain("cooked-source-no-suggest");
    // Turning it back on sticks: the change does not run again.
    src().suggest = true;
    await plugin.saveSettings();
    const again = new DashboardPlugin(app, {} as any);
    (again as any).store = JSON.parse(JSON.stringify(plugin.settings));
    await again.onload();
    expect(again.settings.logTypes.find((t) => t.id === "cooked")!.fields.find((f) => f.key === "source")!.suggest).toBe(true);
    // Other fields keep their suggestions.
    expect(plugin.settings.logTypes.find((t) => t.id === "place")!.fields.find((f) => f.key === "area")!.suggest).toBe(true);
  });

  it("Mark all done: completes a set of todos and one Undo restores every line exactly, duplicates included", async () => {
    ctx.add("Bulk A.md", "intro\n- [ ] same thing\n- [ ] same thing\n- [/] in progress\n- [x] already done ✅ 2026-01-01\n- [ ] last one\r\n");
    ctx.add("Bulk B.md", "- [ ] b one\n");
    const original = { a: ctx.files.get("Bulk A.md")!.content, b: ctx.files.get("Bulk B.md")!.content };
    ctx.plugin.invalidate();
    const items = (await ctx.plugin.getTasks()).filter((t) => t.file.basename.startsWith("Bulk "));
    const res = await ctx.plugin.completeTasks(items);
    expect(res).toMatchObject({ count: 5, notes: 2 });
    const a = ctx.files.get("Bulk A.md")!.content;
    expect(a.match(/\[x\] same thing ✅ \d{4}-\d{2}-\d{2}/g)).toHaveLength(2);
    expect(a).toMatch(/\[x\] in progress ✅/);
    expect(a).toContain("- [x] already done ✅ 2026-01-01\n"); // untouched
    expect(a).toMatch(/- \[x\] last one ✅ \d{4}-\d{2}-\d{2}\r\n/); // line ending kept
    expect(a).not.toMatch(/\[ \]/);
    await res.undo();
    expect(ctx.files.get("Bulk A.md")!.content).toBe(original.a);
    expect(ctx.files.get("Bulk B.md")!.content).toBe(original.b);
  });

  it("Mark all done skips a todo whose line changed since the list loaded", async () => {
    ctx.plugin.invalidate();
    const items = (await ctx.plugin.getTasks()).filter((t) => t.file.basename === "Bulk B");
    ctx.files.get("Bulk B.md")!.content = "- [ ] b one, edited\n";
    const res = await ctx.plugin.completeTasks(items);
    expect(res.count).toBe(0);
    expect(ctx.files.get("Bulk B.md")!.content).toBe("- [ ] b one, edited\n");
  });

  it("the Tasks page button asks first, Cancel changes nothing, and confirming completes what is listed", async () => {
    ctx.files.get("Bulk B.md")!.content = "- [ ] b one\n";
    ctx.plugin.invalidate();
    const snapshot = () => JSON.stringify([...ctx.files.entries()].map(([k, v]) => [k, v.content]));
    const before = snapshot();
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-tasks");
    const btn = [...v.contentEl.querySelectorAll(".pd-page-head button")].find((b: Element) => b.textContent === "Mark all done") as HTMLElement;
    expect(btn).toBeTruthy();
    btn.click();
    const modal = Modal.last as any;
    expect(modal.titleEl.textContent).toMatch(/^Mark \d+ todos as done\?$/);
    expect(snapshot()).toBe(before); // nothing yet
    ([...modal.contentEl.querySelectorAll("button")].find((b: Element) => b.textContent === "Cancel") as HTMLElement).click();
    expect(snapshot()).toBe(before);

    btn.click();
    ([...(Modal.last as any).contentEl.querySelectorAll("button")].find((b: Element) => b.classList.contains("mod-warning")) as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 50));
    for (const [path, fx] of ctx.files) {
      if (path.startsWith("Categories/") || path === "00. PRIMARY FOLDER/Wishlist.md") continue;
      expect(fx.content, path).not.toMatch(/^\s*[-*] \[ \]/m);
    }
    expect(ctx.files.get("Bulk B.md")!.content).toMatch(/^- \[x\] b one ✅ \d{4}/);
    // The wishlist is not part of "all todos", so it is left exactly as it was.
    expect(ctx.files.get("00. PRIMARY FOLDER/Wishlist.md")!.content).toMatch(/- \[ \] New lens/);
    expect(ctx.files.get("00. PRIMARY FOLDER/Wishlist.md")!.content).toMatch(/- \[ \] Standing desk/);
  });

  // ---------------------------------------------------------------- Cookbook

  const cookbookType = () => ctx.plugin.settings.logTypes.find((t) => t.id === "cooked")!;
  const richBoxes = (m: any) => [...m.contentEl.querySelectorAll(".pd-rich")] as HTMLElement[];
  const barBtn = (box: HTMLElement, label: string) => [...box.querySelectorAll(".pd-rich-btn")].find((b) => b.textContent === label) as HTMLElement;
  const selectAll = (ta: HTMLTextAreaElement) => { ta.selectionStart = 0; ta.selectionEnd = ta.value.length; };
  const typeInto = (ta: HTMLTextAreaElement, v: string) => { ta.value = v; ta.selectionStart = ta.selectionEnd = v.length; fire(ta, "input"); };
  const pressEnter = (ta: HTMLTextAreaElement) => fire(ta, "keydown", { key: "Enter" });
  const pressTab = (ta: HTMLTextAreaElement, shift = false) => fire(ta, "keydown", { key: "Tab", shiftKey: shift });

  it("a Cookbook folder is made when the plugin loads, and the folder is a setting", async () => {
    expect(ctx.plugin.settings.cookbookFolder).toBe("Cookbook");
    expect(ctx.app.folders.has("Cookbook")).toBe(true);
    ctx.plugin.settings.cookbookFolder = "Kitchen/Recipes";
    await ctx.plugin.ensureCookbookFolder();
    expect(ctx.app.folders.has("Kitchen/Recipes")).toBe(true);
    expect(ctx.app.folders.has("Kitchen")).toBe(true); // parents too
    ctx.plugin.settings.cookbookFolder = "";
    const before = ctx.app.folders.size;
    await ctx.plugin.ensureCookbookFolder(); // empty means: no folder of its own
    expect(ctx.app.folders.size).toBe(before);
    expect(ctx.plugin.logFolder(cookbookType())).toBe(ctx.plugin.settings.logsFolder);
    ctx.plugin.settings.cookbookFolder = "Cookbook";
  });

  it("the old 'Cooked' form in saved settings becomes the Cookbook, once", async () => {
    const { app } = makeApp();
    const oldCooked = { id: "cooked", label: "Cooked", icon: "cooking-pot", category: "Recipes", nameLabel: "Dish", fields: [{ key: "rating", label: "Rating", kind: "rating" }], bodyLabel: "What I did" };
    const types = JSON.parse(JSON.stringify(ctx.plugin.settings.logTypes));
    types[types.findIndex((t: any) => t.id === "cooked")] = oldCooked;
    types.find((t: any) => t.id === "place").label = "My places"; // another type the user changed
    const first = new DashboardPlugin(app, {} as any);
    (first as any).store = { logTypes: types };
    await first.onload();
    const cooked = first.settings.logTypes.find((t) => t.id === "cooked")!;
    expect(cooked).toMatchObject({ label: "Cookbook", nameLabel: "Recipe name" });
    expect(cooked.fields.map((f) => f.key)).toEqual(["source", "notes", "ingredients", "instructions"]);
    expect(first.settings.logTypes.find((t) => t.id === "place")!.label).toBe("My places"); // untouched
    expect(first.settings.migrations).toContain("cookbook-v1");
    // Edited later in settings: kept, not replaced again.
    first.settings.logTypes.find((t) => t.id === "cooked")!.label = "Recipe box";
    await first.saveSettings();
    const again = new DashboardPlugin(app, {} as any);
    (again as any).store = JSON.parse(JSON.stringify(first.settings));
    await again.onload();
    expect(again.settings.logTypes.find((t) => t.id === "cooked")!.label).toBe("Recipe box");
  });

  it("a saved Cookbook form from before the Notes box gets it, above the ingredients, once and without losing edits", async () => {
    const { app } = makeApp();
    const types = JSON.parse(JSON.stringify(ctx.plugin.settings.logTypes));
    const cooked = types.find((t: any) => t.id === "cooked");
    cooked.fields = cooked.fields.filter((f: any) => f.key !== "notes"); // the earlier Cookbook form
    cooked.fields.find((f: any) => f.key === "ingredients").label = "What you need"; // a change the user made
    cooked.label = "Recipe box";
    const first = new DashboardPlugin(app, {} as any);
    (first as any).store = { logTypes: types, migrations: ["cookbook-v1"] };
    await first.onload();
    const got = first.settings.logTypes.find((t) => t.id === "cooked")!;
    expect(got.fields.map((f) => f.key)).toEqual(["source", "notes", "ingredients", "instructions"]);
    expect(got.fields.find((f) => f.key === "ingredients")!.label).toBe("What you need"); // kept
    expect(got.label).toBe("Recipe box"); // kept
    expect(first.settings.migrations).toContain("cookbook-notes-v1");
    // Taken out on purpose later: it stays out.
    got.fields = got.fields.filter((f) => f.key !== "notes");
    await first.saveSettings();
    const again = new DashboardPlugin(app, {} as any);
    (again as any).store = JSON.parse(JSON.stringify(first.settings));
    await again.onload();
    expect(again.settings.logTypes.find((t) => t.id === "cooked")!.fields.map((f) => f.key)).toEqual(["source", "ingredients", "instructions"]);
  });

  it("the Cookbook form is a name, a source link, and three rich boxes (notes, ingredients, instructions), with no rating or date", async () => {
    const m = new LogModal(ctx.app, ctx.plugin, "cooked");
    m.open();
    const labels = [...m.contentEl.querySelectorAll(".pd-field-label")].map((e) => e.textContent);
    expect(labels).toEqual(["Recipe name", "Source link", "Notes", "Ingredients", "Instructions"]);
    expect(m.contentEl.querySelector(".pd-num")).toBeNull(); // no rating buttons
    expect(m.contentEl.querySelector("input[type=date]")).toBeNull();
    expect((m.contentEl.querySelectorAll("input[type=text]")[1] as HTMLInputElement).placeholder).toBe("https://...");
    expect(richBoxes(m)).toHaveLength(3);
    for (const box of richBoxes(m)) expect([...box.querySelectorAll(".pd-rich-btn")].map((b) => b.textContent)).toEqual(["Bullets", "Numbered"]);
    expect(m.contentEl.querySelector(".pd-type-label, .pd-typebtn.is-active")!.textContent).toBe("Cookbook");
    m.close();
  });

  it("bullets and numbers: buttons, Enter keeps the list going, Tab indents, and it saves as a recipe note in the Cookbook folder", async () => {
    const m = new LogModal(ctx.app, ctx.plugin, "cooked");
    m.open();
    const [name, source] = m.contentEl.querySelectorAll("input[type=text]") as any;
    name.value = "Nonna's Sunday Sauce"; fire(name, "input");
    source.value = "https://www.instagram.com/p/DemoPost1/"; fire(source, "input");
    const [notesBox, ingBox, insBox] = richBoxes(m);
    const notesTa = notesBox.querySelector("textarea") as HTMLTextAreaElement;
    const ing = ingBox.querySelector("textarea") as HTMLTextAreaElement;
    const ins = insBox.querySelector("textarea") as HTMLTextAreaElement;

    // The Notes box takes the same formatting, and lands above the ingredients in the note.
    typeInto(notesTa, "Use San Marzano tomatoes\ncook low and slow");
    selectAll(notesTa);
    barBtn(notesBox, "Bullets").click();
    expect(notesTa.value).toBe("- Use San Marzano tomatoes\n- cook low and slow");
    // Type three ingredients as plain lines, then press Bullets.
    typeInto(ing, "2 cans tomatoes\n1 onion\nsalt");
    selectAll(ing);
    barBtn(ingBox, "Bullets").dispatchEvent(new Event("mousedown", { cancelable: true }));
    barBtn(ingBox, "Bullets").click();
    expect(ing.value).toBe("- 2 cans tomatoes\n- 1 onion\n- salt");
    // Enter at the end of the last item starts a new bullet; typing fills it.
    ing.selectionStart = ing.selectionEnd = ing.value.length;
    const enter = pressEnter(ing);
    expect(enter.defaultPrevented).toBe(true);
    expect(ing.value.endsWith("- salt\n- ")).toBe(true);
    typeInto(ing, ing.value + "basil");
    // Tab on a list line indents it; Shift+Tab undoes it.
    ing.selectionStart = ing.selectionEnd = ing.value.length;
    pressTab(ing);
    expect(ing.value.endsWith("\n\t- basil")).toBe(true);
    pressTab(ing, true);
    expect(ing.value.endsWith("\n- basil")).toBe(true);

    // Steps as a numbered list.
    typeInto(ins, "Simmer the tomatoes\nAdd the onion\nServe");
    selectAll(ins);
    barBtn(insBox, "Numbered").click();
    expect(ins.value).toBe("1. Simmer the tomatoes\n2. Add the onion\n3. Serve");
    ins.selectionStart = ins.selectionEnd = ins.value.length;
    pressEnter(ins);
    expect(ins.value.endsWith("3. Serve\n4. ")).toBe(true);
    // Enter on the empty item ends the list.
    const end = pressEnter(ins);
    expect(end.defaultPrevented).toBe(true);
    expect(ins.value.endsWith("3. Serve\n")).toBe(true);
    // Not a list: Enter and Tab behave normally.
    typeInto(ins, "A plain line");
    expect(pressEnter(ins).defaultPrevented).toBe(false);
    expect(pressTab(ins).defaultPrevented).toBe(false);
    typeInto(ins, "1. Simmer the tomatoes\n2. Add the onion\n3. Serve");

    // The preview is the note as it will be saved, in the Cookbook folder.
    const preview = m.contentEl.querySelector(".pd-preview")!.textContent!;
    expect(preview).toContain("source: https://www.instagram.com/p/DemoPost1/");
    expect(preview).toContain("## Notes\n\n- Use San Marzano tomatoes\n- cook low and slow\n\n## Ingredients\n\n- 2 cans tomatoes\n- 1 onion\n- salt\n- basil");
    expect(preview.indexOf("## Notes")).toBeLessThan(preview.indexOf("## Ingredients"));
    expect(preview.indexOf("## Ingredients")).toBeLessThan(preview.indexOf("## Instructions"));
    expect(preview).toContain("## Instructions\n\n1. Simmer the tomatoes");
    expect(m.contentEl.querySelector(".pd-preview-hint")!.textContent).toContain("Cookbook/Nonna's Sunday Sauce.md");
    (m.contentEl.querySelector(".pd-footer .mod-cta") as HTMLElement).click();
    await wait(30);

    const saved = ctx.files.get("Cookbook/Nonna's Sunday Sauce.md")!;
    expect(saved).toBeTruthy();
    expect(saved.content).toContain('category:\n  - "[[Recipes]]"');
    expect(saved.content).toContain("## Notes\n\n- Use San Marzano tomatoes");
    expect(saved.content.indexOf("## Notes")).toBeLessThan(saved.content.indexOf("## Ingredients"));
    expect(saved.content).toContain("## Ingredients\n\n- 2 cans tomatoes");
    expect(saved.content).toContain("## Instructions\n\n1. Simmer the tomatoes\n2. Add the onion\n3. Serve\n");
    // It is a Cookbook entry: the Logs page finds it by its Recipes category.
    ctx.plugin.invalidate();
    expect(ctx.plugin.getLogs().find((l) => l.file.path === "Cookbook/Nonna's Sunday Sauce.md")!.type.label).toBe("Cookbook");
  });

  it("with Obsidian's own editor available, the list boxes use it, and the buttons change its lines", async () => {
    const fake = fakeEditorRegistry("ok");
    ctx.app.embedRegistry = fake.registry;
    const m = new LogModal(ctx.app, ctx.plugin, "cooked");
    m.open();
    const [notesBox, ingBox, insBox] = richBoxes(m);
    expect(ingBox.querySelector("textarea")).toBeNull();
    expect(notesBox.querySelector(".pd-rich-editor")).toBeTruthy();
    expect(ingBox.querySelector(".pd-rich-editor")).toBeTruthy();
    expect(fake.made).toHaveLength(3);
    const [notesEd, ingEd, insEd] = fake.made;
    notesEd.type("tip one\ntip two");
    barBtn(notesBox, "Bullets").click();
    expect(notesEd.value).toBe("- tip one\n- tip two");
    ingEd.type("flour\nsugar");
    barBtn(ingBox, "Bullets").click();
    expect(ingEd.value).toBe("- flour\n- sugar");
    barBtn(ingBox, "Bullets").click(); // again: off
    expect(ingEd.value).toBe("flour\nsugar");
    insEd.type("mix\nbake");
    barBtn(insBox, "Numbered").click();
    expect(insEd.value).toBe("1. mix\n2. bake");
    expect(m.contentEl.querySelector(".pd-preview")!.textContent).toContain("## Instructions\n\n1. mix\n2. bake");
    m.close(); // closing cleans the editors up
    expect(fake.made.every((e: any) => e.destroyed)).toBe(true);
    delete ctx.app.embedRegistry;

    // An editor that cannot change lines still gets a list started.
    const fake2 = fakeEditorRegistry("ok");
    const proto = Object.getPrototypeOf(Object.getPrototypeOf(fake2.registry.embedByExtension.md().editMode ?? {}) ?? {});
    void proto;
    ctx.app.embedRegistry = fake2.registry;
    const m2 = new LogModal(ctx.app, ctx.plugin, "cooked");
    m2.open();
    const [, box2] = richBoxes(m2);
    delete fake2.made[1].editor.getLine; // this editor cannot do lines
    barBtn(box2, "Bullets").click();
    expect(fake2.made[1].value).toBe("- ");
    m2.close();
    delete ctx.app.embedRegistry;
  });

  const addRecipe = (title: string, source: string, body: string, ageDays = 30) =>
    ctx.add(`Cookbook/${title}.md`, `---\ncategory:\n  - "[[Recipes]]"\nsource: ${source}\n---\n${body}`, { category: ["[[Recipes]]"], ...(source ? { source } : {}) }, ageDays);
  const bindRows = (v: any) => [...v.contentEl.querySelectorAll(".pd-cookbook-row")] as HTMLElement[];
  const rowTitles = (v: any) => bindRows(v).map((r) => r.querySelector(".pd-cookbook-title")!.textContent);

  it("the Cookbook page lists the recipes, shows the selected one as a clean card, and filters", async () => {
    addRecipe("Zucchini Fritters", "https://www.instagram.com/p/Zuc1/", "## Ingredients\n\n- 2 zucchini\n\n## Instructions\n\n1. Grate and fry\n", 1);
    addRecipe("Apple Crumble", "Grandma's cookbook", "## Ingredients\n\n- apples\n- oats\n", 5);
    addRecipe("Old note without sections", "", "Just some text from long ago.", 10);
    ctx.plugin.invalidate();
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    expect(v.contentEl.querySelector(".pd-nav")).toBeTruthy(); // the Home button
    expect(v.contentEl.querySelector(".pd-title")!.textContent).toBe("Cookbook");
    // Most recently edited first.
    expect(rowTitles(v).filter((t: string) => ["Apple Crumble", "Old note without sections", "Zucchini Fritters"].includes(t))).toEqual(["Zucchini Fritters", "Apple Crumble", "Old note without sections"]);
    const names = bindRows(v)[0].querySelector(".pd-cookbook-title")!.textContent;
    expect(v.contentEl.querySelector(".pd-recipe-title")!.textContent).toBe(names); // the first one is open
    // Click Zucchini: its card has the site as a link, and the note text.
    bindRows(v).find((r) => r.textContent!.includes("Zucchini"))!.click();
    await wait(30);
    expect(v.contentEl.querySelector(".pd-recipe-title")!.textContent).toBe("Zucchini Fritters");
    const link = v.contentEl.querySelector(".pd-recipe-source a") as HTMLAnchorElement;
    expect(link.textContent).toBe("instagram.com");
    expect(link.getAttribute("href")).toBe("https://www.instagram.com/p/Zuc1/");
    expect(v.contentEl.querySelector(".pd-recipe-body")!.textContent).toContain("## Ingredients\n\n- 2 zucchini");
    // A source that is not a link is shown as text. A note with no sections still shows its text.
    bindRows(v).find((r) => r.textContent!.includes("Apple"))!.click(); await wait(30);
    expect(v.contentEl.querySelector(".pd-recipe-source")!.textContent).toBe("Grandma's cookbook");
    expect(v.contentEl.querySelector(".pd-recipe-source a")).toBeNull();
    bindRows(v).find((r) => r.textContent!.includes("Old note"))!.click(); await wait(30);
    expect(v.contentEl.querySelector(".pd-recipe-source")).toBeNull();
    expect(v.contentEl.querySelector(".pd-recipe-body")!.textContent).toContain("Just some text from long ago.");
    // Search.
    const search = v.contentEl.querySelector(".pd-cookbook-side input[type=text]") as HTMLInputElement;
    search.value = "crumb"; fire(search, "input");
    await wait(400);
    expect(rowTitles(v)).toEqual(["Apple Crumble"]);
  });

  it("the Cookbook list is newest edit first, and a recipe you edit moves to the top", async () => {
    const order = async () => rowTitles(await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook")).filter((t: string) => ["Apple Crumble", "Old note without sections", "Zucchini Fritters"].includes(t));
    expect(await order()).toEqual(["Zucchini Fritters", "Apple Crumble", "Old note without sections"]);
    ctx.files.get("Cookbook/Old note without sections.md")!.file.stat.mtime = Date.now() + 60_000; // edited just now
    expect(await order()).toEqual(["Old note without sections", "Zucchini Fritters", "Apple Crumble"]);
    // The newest one is the one open to start with.
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    expect(v.contentEl.querySelector(".pd-recipe-title")!.textContent).toBe("Old note without sections");
    ctx.files.get("Cookbook/Old note without sections.md")!.file.stat.mtime = Date.now() - 10 * 86400000; // put it back for the tests below
  });

  it("Logs has a Cookbook kind, and a way into the binder only while it is chosen", async () => {
    ctx.plugin.invalidate();
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-logs");
    const chips = [...v.contentEl.querySelectorAll(".pd-typefilter .pd-pick")].map((b: Element) => b.textContent);
    expect(chips).toContain("Cookbook");
    expect(chips).not.toContain("Cooked");
    const binder = [...v.contentEl.querySelectorAll(".pd-page-head .pd-btn")].find((b: Element) => b.textContent !== "Log something") as HTMLElement;
    expect(binder.classList.contains("is-hidden")).toBe(true);
    ([...v.contentEl.querySelectorAll(".pd-typefilter .pd-pick")].find((b: Element) => b.textContent === "Cookbook") as HTMLElement).click();
    expect(binder.classList.contains("is-hidden")).toBe(false);
    ([...v.contentEl.querySelectorAll(".pd-typefilter .pd-pick")].find((b: Element) => b.textContent === "All kinds") as HTMLElement).click();
    expect(binder.classList.contains("is-hidden")).toBe(true);
  });

  it("printing: one recipe per page, an optional contents page, the page is put back afterwards", async () => {
    const printed: { classes: string; pages: string[]; titles: string[] }[] = [];
    (window as any).print = () => {
      const root = document.body.querySelector(".pd-print-root")!;
      printed.push({
        classes: document.body.className,
        pages: [...root.querySelectorAll(".pd-print-page")].map((p) => p.className.replace("pd-print-page ", "")),
        titles: [...root.querySelectorAll("h1")].map((h) => h.textContent!),
      });
    };
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    const printBtn = (label: RegExp) => [...v.contentEl.querySelectorAll(".pd-cookbook-print button")].find((b: Element) => label.test(b.textContent!)) as HTMLElement;
    const toc = v.contentEl.querySelector(".pd-cookbook-toc input") as HTMLInputElement;
    expect(toc.checked).toBe(true);

    // Nothing picked: a message, no print.
    Notice.messages.length = 0;
    printBtn(/Print picked/).click(); await wait(30);
    expect(printed).toHaveLength(0);
    expect(Notice.messages.join(" ")).toContain("Pick at least one");
    expect(printBtn(/Print picked/).classList.contains("is-disabled")).toBe(true);

    // Pick two: a contents page, then one page each, in the order of the list.
    const rows = bindRows(v);
    for (const r of rows.filter((x) => /Apple|Zucchini/.test(x.textContent!))) {
      const box = r.querySelector("input[type=checkbox]") as HTMLInputElement;
      box.checked = true; fire(box, "change");
    }
    expect(v.contentEl.querySelector(".pd-cookbook-tools")!.textContent).toContain("2 picked");
    expect(printBtn(/Print picked/).classList.contains("is-disabled")).toBe(false);
    printBtn(/Print picked/).click(); await wait(50);
    expect(printed).toHaveLength(1);
    expect(printed[0].classes).toContain("pd-printing");
    expect(printed[0].pages).toEqual(["pd-print-contents", "pd-print-recipe", "pd-print-recipe"]);
    expect(printed[0].titles).toEqual(["Cookbook", "Zucchini Fritters", "Apple Crumble"]);
    // The recipe pages hold the title, the source as plain text, and the note's own text.
    const root = document.body.querySelector(".pd-print-root")!;
    const zuc = [...root.querySelectorAll("article")].find((a) => a.querySelector("h1")!.textContent === "Zucchini Fritters")!;
    expect(zuc.querySelector(".pd-print-source")!.textContent).toBe("https://www.instagram.com/p/Zuc1/");
    expect(zuc.querySelector(".pd-print-body")!.textContent).toContain("1. Grate and fry");
    // When the print dialog closes, the screen comes back.
    window.dispatchEvent(new Event("afterprint"));
    expect(document.body.querySelector(".pd-print-root")).toBeNull();
    expect(document.body.className).not.toContain("pd-printing");

    // The contents page can be switched off, and one recipe never gets one.
    toc.checked = false; fire(toc, "change");
    printBtn(/Print picked/).click(); await wait(50);
    expect(printed[1].pages).toEqual(["pd-print-recipe", "pd-print-recipe"]);
    window.dispatchEvent(new Event("afterprint"));
    (v.contentEl.querySelector(".pd-recipe-actions .pd-btn") as HTMLElement).click(); await wait(50);
    expect(printed[2].pages).toEqual(["pd-print-recipe"]);
    window.dispatchEvent(new Event("afterprint"));

    // Print all: every recipe in the binder.
    toc.checked = true; fire(toc, "change");
    printBtn(/Print all/).click(); await wait(50);
    expect(printed[3].titles.slice(1)).toEqual(rowTitles(v));
    window.dispatchEvent(new Event("afterprint"));
    expect(document.body.querySelector(".pd-print-root")).toBeNull();
  });

  it("a phone does not get print buttons in the Cookbook, but can still read the recipes", async () => {
    const { Platform } = await import("./obsidian-mock");
    Platform.isMobile = true;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    expect(v.contentEl.querySelector(".pd-cookbook-print")).toBeNull();
    expect([...v.contentEl.querySelectorAll(".pd-recipe-actions .pd-btn")].map((b: Element) => b.textContent)).toEqual(["Open note"]);
    expect(bindRows(v).length).toBeGreaterThan(0);
    expect(v.contentEl.querySelector(".pd-recipe-card")).toBeTruthy();
    Platform.isMobile = false;
  });

  it("printing says so, and does nothing, on a phone", async () => {
    const { Platform } = await import("./obsidian-mock");
    Platform.isMobile = true;
    let called = false;
    (window as any).print = () => { called = true; };
    Notice.messages.length = 0;
    const ok = await (await import("../src/print")).printRecipes(ctx.plugin, [ctx.files.get("Cookbook/Apple Crumble.md")!.file as any], { contents: false });
    expect(ok).toBe(false);
    expect(called).toBe(false);
    expect(Notice.messages.join(" ")).toContain("on a computer");
    expect(document.body.querySelector(".pd-print-root")).toBeNull();
    Platform.isMobile = false;
  });

  const PIE = "Cookbook/Disposable Pie.md";
  const pieRow = (v: any) => bindRows(v).find((r) => r.textContent!.includes("Disposable Pie"))!;
  const menuTitles = () => Menu.last!.entries.map((i) => i.title);

  it("right-clicking a recipe offers Open, Print and Move to trash; trash asks first; Undo puts it back", async () => {
    addRecipe("Disposable Pie", "https://example.com/pie", "## Ingredients\n\n- 1 pie\n", 2);
    ctx.plugin.invalidate();
    const original = ctx.files.get(PIE)!.content;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");

    const ev = fire(pieRow(v), "contextmenu");
    expect(ev.defaultPrevented).toBe(true); // Obsidian's own menu replaces the browser's
    expect(menuTitles()).toEqual(["Open note", "Print this recipe", "Move to trash"]);
    expect(Menu.last!.items[2]).toBe("separator"); // set apart from the safe choices
    expect(Menu.last!.entries[2].warning).toBe(true);
    expect(Menu.last!.entries[2].icon).toBe("trash-2");

    ctx.app.opened.length = 0;
    Menu.last!.entries[0].handler!(); await wait();
    expect(ctx.app.opened).toEqual([PIE]);

    // Asks first, and Cancel changes nothing.
    Menu.last!.entries[2].handler!();
    const ask = Modal.last as any;
    expect(ask.titleEl.textContent).toBe('Move "Disposable Pie" to the trash?');
    ([...ask.contentEl.querySelectorAll("button")].find((b: Element) => b.textContent === "Cancel") as HTMLElement).click();
    await wait();
    expect(ctx.files.has(PIE)).toBe(true);

    // Confirming moves the note to the trash.
    Menu.last!.entries[2].handler!();
    ([...(Modal.last as any).contentEl.querySelectorAll("button")].find((b: Element) => b.classList.contains("mod-warning")) as HTMLElement).click();
    await wait(30);
    expect(ctx.files.has(PIE)).toBe(false);
    expect(Notice.messages[Notice.messages.length - 1]).toContain('Moved "Disposable Pie" to the trash');

    // It is gone from the list after a refresh, and the page still works.
    ctx.plugin.invalidate();
    const after = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    expect(rowTitles(after)).not.toContain("Disposable Pie");
    expect(after.contentEl.querySelector(".pd-recipe-title")).toBeTruthy();

    // Undo puts the note back exactly as it was.
    (Notice.lastFragment!.querySelector(".pd-undo") as HTMLElement).click();
    await wait(30);
    expect(ctx.files.get(PIE)!.content).toBe(original);
    ctx.plugin.invalidate();
    expect(rowTitles(await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook"))).toContain("Disposable Pie");
  });

  it("the ... button on a row opens the same menu without selecting the row", async () => {
    ctx.files.get(PIE)!.file.stat.mtime = Date.now() - 20 * 86400000; // restored just now, so make it older: it must not be the one open
    ctx.plugin.invalidate();
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    const shownBefore = v.contentEl.querySelector(".pd-recipe-title")!.textContent;
    const row = pieRow(v);
    expect(shownBefore).not.toBe("Disposable Pie");
    Menu.last = null;
    (row.querySelector(".pd-cookbook-more") as HTMLElement).click();
    await wait();
    expect(menuTitles()).toEqual(["Open note", "Print this recipe", "Move to trash"]);
    expect(v.contentEl.querySelector(".pd-recipe-title")!.textContent).toBe(shownBefore); // clicking ... did not open the recipe
  });

  it("on a phone the menu has no Print, and Undo refuses to overwrite something that is now in the way", async () => {
    const { Platform } = await import("./obsidian-mock");
    Platform.isMobile = true;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-cookbook");
    fire(pieRow(v), "contextmenu");
    expect(menuTitles()).toEqual(["Open note", "Move to trash"]);
    Platform.isMobile = false;

    await ctx.plugin.trashNote(ctx.files.get(PIE)!.file as any);
    expect(ctx.files.has(PIE)).toBe(false);
    ctx.add(PIE, "a different note that took its place");
    Notice.messages.length = 0;
    (Notice.lastFragment!.querySelector(".pd-undo") as HTMLElement).click();
    await wait(30);
    expect(Notice.messages.join(" ")).toContain("something else is at that place now");
    expect(ctx.files.get(PIE)!.content).toBe("a different note that took its place"); // not overwritten
    ctx.files.delete(PIE);
    Notice.messages.length = 0; // that refusal was expected, so it should not count as an unexpected error below
  });

  it("no unexpected error notices were shown", () => {
    const bad = Notice.messages.filter((m) => /could not|error/i.test(m));
    expect(bad).toEqual([]);
  });
  it("on a phone a collection page shows the list, then the entry with a way back", async () => {
    const { Platform } = await import("./obsidian-mock");
    Platform.isMobile = true; Platform.isPhone = true;
    const v = await render(ctx.plugin, ctx.app, "personal-dashboard-journal");
    expect(v.contentEl.querySelector(".pd-cookbook-row")).not.toBeNull();
    expect(v.contentEl.querySelector(".pd-recipe-card")).toBeNull();
    (v.contentEl.querySelector(".pd-cookbook-row") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(v.contentEl.querySelector(".pd-cookbook-row")).toBeNull();
    expect(v.contentEl.querySelector(".pd-recipe-card")).not.toBeNull();
    ([...v.contentEl.querySelectorAll(".pd-recipe-actions .pd-btn")].find((b) => b.textContent === "All entries") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    expect(v.contentEl.querySelector(".pd-cookbook-row")).not.toBeNull();
    Platform.isMobile = false; Platform.isPhone = false;
  });

  it("habit tracker: add a habit, check days off, order, inactive ones are hidden", async () => {
    const card = () => [...(document.body.querySelectorAll(".pd-habits"))].pop() as HTMLElement;
    let v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect(v.contentEl.querySelector(".pd-habits .pd-empty")).not.toBeNull();
    const input = v.contentEl.querySelector(".pd-habit-foot input") as HTMLInputElement;
    input.value = "Walk"; input.dispatchEvent(new Event("input"));
    (v.contentEl.querySelector(".pd-habit-foot .mod-cta") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 30));
    const walk = ctx.files.get("Habits/Walk.md")!;
    expect(walk.content).toContain("active: true");
    expect(walk.content).toContain("order: 1");
    expect(ctx.app.opened).toContain("Habits/Walk.md");
    await ctx.plugin.addHabit("Read");
    ctx.plugin.invalidate();
    v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    const names = [...v.contentEl.querySelectorAll(".pd-habit-link")].map((b) => b.textContent);
    expect(names).toEqual(["Walk", "Read"]);
    // today is the last box; clicking checks it off and saves it in the note
    const first = v.contentEl.querySelectorAll(".pd-habit-days")[1].querySelectorAll(".pd-habit-cell");
    expect(first.length).toBe(10);
    (first[9] as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect((first[9] as HTMLElement).classList.contains("is-on")).toBe(true);
    expect((walk.fm!["checked"] as string[])).toEqual([isoDate(new Date())]);
    (first[9] as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect(walk.fm!["checked"]).toEqual([]);
    // order: Read before Walk after moving it up
    await ctx.plugin.moveHabit(ctx.files.get("Habits/Read.md")!.file as any, -1);
    expect(ctx.plugin.getHabits().map((h) => h.data.name)).toEqual(["Read", "Walk"]);
    // inactive habits are left off Home
    ctx.files.get("Habits/Read.md")!.fm!["active"] = false;
    ctx.plugin.invalidate();
    v = await render(ctx.plugin, ctx.app, "personal-dashboard-home");
    expect([...v.contentEl.querySelectorAll(".pd-habit-link")].map((b) => b.textContent)).toEqual(["Walk"]);
    void card;
  });

  it("a habit note shows its whole history, and the command adds it to older habit notes", async () => {
    await ctx.plugin.addHabit("Stretch");
    const note = ctx.files.get("Habits/Stretch.md")!;
    expect(note.content).toContain("```habit-history");
    note.fm!["checked"] = [isoDate(new Date()), isoDate(addDays(new Date(), -1)), isoDate(addDays(new Date(), -40))];
    ctx.plugin.invalidate();
    const el = document.createElement("div");
    let child: any = null;
    (ctx.plugin as any).blockProcessors["habit-history"]("", el, { sourcePath: "Habits/Stretch.md", addChild: (c: any) => { child = c; } });
    child.onload();
    const nums = [...el.querySelectorAll(".pd-history-num")].map((n) => n.textContent);
    expect([nums[0], nums[2], nums[3]]).toEqual(["3", "2", "2"]); // the "this year" count depends on the date
    expect(el.querySelectorAll(".pd-history-cell.is-on").length).toBe(3);
    (el.querySelector(".pd-history-cell.is-on") as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 20));
    expect((note.fm!["checked"] as string[]).length).toBe(2);
    child.onunload();
    // an older habit note without the block gets it once
    const { addHistoryTo } = await import("../src/views/habitHistory");
    const old = ctx.files.get("Habits/Walk.md")!;
    old.content = "---\nactive: true\n---\nOld notes";
    expect(await addHistoryTo(ctx.plugin, old.file as any)).toBe(true);
    expect(old.content).toContain("```habit-history");
    expect(old.content).toContain("Old notes");
    expect(await addHistoryTo(ctx.plugin, old.file as any)).toBe(false);
  });

});
