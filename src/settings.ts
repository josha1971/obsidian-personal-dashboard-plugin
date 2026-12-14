import { AbstractInputSuggest, App, PluginSettingTab, Setting, Notice } from "obsidian";
import type DashboardPlugin from "./main";
import { DEFAULT_LOG_TYPES, LogType, parseLogTypes } from "./logs";

export interface DashboardSettings {
  /** Where captures are appended. One note, so the mobile widget can open it. */
  inboxPath: string;
  /** Where new log notes are created. Empty means the vault root. */
  logsFolder: string;
  /** Frontmatter property that holds the category link, e.g. category: ["[[Books]]"]. */
  categoryProperty: string;
  /** Checkbox-style property that marks a note as a favorite (favorite: true). */
  favoriteProperty: string;
  /** Favorites that are not markdown notes (canvases, bases, PDFs...). They have no properties, so they are remembered here. */
  favoriteFiles: string[];
  /** Folders whose notes are ignored by Tasks and Logs. Comma separated. */
  excludeFolders: string;
  /** Category pages for the notes the plugin creates besides logs. */
  reviewCategory: string;
  decisionCategory: string;
  letterCategory: string;
  writeCategory: string;
  /** Recipes saved from the Cookbook form go in this folder. Created on load if it is missing. Empty means "New notes go in". */
  cookbookFolder: string;
  /** Every habit is one note in this folder. Created on load if it is missing. */
  habitsFolder: string;
  /** The running daily log the Today button opens. Each day is added at the top. */
  dailyLogPath: string;
  /** Try Obsidian's own editor (Live Preview) in the Queue pop-up. Falls back to a simple text box by itself. */
  queueLiveEditor: boolean;
  /** Where every Queue item (one note each) lives. Empty until the user picks one. */
  queueFolder: string;
  /** The Wishlist tab reads and writes only this note. Its todos are kept out of Tasks and the Todos tab. */
  wishlistNotePath: string;
  /** Notes made from Home are filed here, and Home lists them (plus notes with an empty category) for review. */
  clipboardCategory: string;
  /** The moods offered on a journal entry. Edit them in settings. */
  moods: string[];
  /** The category buttons on the New note box (the clipboard category is always among them). */
  newNoteCategories: string[];
  /** Quick thoughts are saved in this folder, filed under this category. */
  quickThoughtFolder: string;
  quickThoughtCategory: string;
  /** Daily words goal for Write. */
  writeGoal: number;
  /** Garden brings back notes not touched for this many days. */
  gardenDays: number;
  gardenCount: number;
  gardenExcludeFolders: string;
  /** Notes hidden from the Garden: path -> ISO date they come back, or "never". */
  gardenSnoozed: Record<string, string>;
  /** Home sections the user switched off. */
  homeHidden: string[];
  /** Sections the user folded shut (by id), so they stay shut. */
  collapsedSections: string[];
  /** Which list the Home box shows. */
  homeTab?: "recent" | "clipboard" | "queue" | "wishlist";
  /** The Library's last layout, category and grouping, so it opens the way you left it. */
  libraryState?: { category: string; groupKey: string; dateKey: string; layout: "list" | "board" | "calendar" };
  /** One-time changes already applied to saved settings. */
  migrations?: string[];
  logTypes: LogType[];
}

export const DEFAULT_SETTINGS: DashboardSettings = {
  inboxPath: "Inbox.md",
  logsFolder: "",
  categoryProperty: "category",
  favoriteProperty: "favorite",
  favoriteFiles: [],
  excludeFolders: "Templates, Bases, Attachments, Categories",
  reviewCategory: "Reviews",
  decisionCategory: "Decisions",
  letterCategory: "Letters",
  writeCategory: "Writing",
  clipboardCategory: "Clipboard",
  cookbookFolder: "Cookbook",
  habitsFolder: "Habits",
  dailyLogPath: "00. PRIMARY FOLDER/Running Daily Log.md",
  queueLiveEditor: true,
  queueFolder: "",
  wishlistNotePath: "00. PRIMARY FOLDER/Wishlist.md",
  moods: ["Happy", "Sad", "Mad"],
  newNoteCategories: ["Work", "Journal", "Clipboard"],
  quickThoughtFolder: "Quick Thoughts",
  quickThoughtCategory: "Quick Thought",
  writeGoal: 300,
  gardenDays: 120,
  gardenCount: 5,
  gardenExcludeFolders: "00. DAILY NOTES, 00. WEEKLY NOTES, 10. INBOX",
  gardenSnoozed: {},
  homeHidden: [],
  collapsedSections: [],
  logTypes: DEFAULT_LOG_TYPES,
};

export const HOME_SECTIONS: [string, string][] = [
  ["favorites", "Favorites"],
  ["clipboard", "Review Clipboard tab"],
  ["recentLogs", "Recently modified tab"],
  ["queue", "Queue Inbox tab"],
  ["wishlist", "Wishlist tab"],
  ["habits", "Habit tracker"],
];

/** Type-ahead for folder or note paths. */
class PathSuggest extends AbstractInputSuggest<string> {
  constructor(app: App, private input: HTMLInputElement, private kind: "folder" | "note", private onPick: (path: string) => void) {
    super(app, input);
  }
  getSuggestions(query: string): string[] {
    const q = query.toLowerCase();
    const all = this.kind === "folder" ? this.app.vault.getAllFolders(false).map((f) => f.path) : this.app.vault.getMarkdownFiles().map((f) => f.path);
    return all.filter((p) => p.toLowerCase().includes(q)).sort().slice(0, 50);
  }
  renderSuggestion(path: string, el: HTMLElement): void {
    el.setText(path);
  }
  selectSuggestion(path: string): void {
    this.input.value = path;
    this.onPick(path);
    this.close();
  }
}

export class DashboardSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: DashboardPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
    };

    new Setting(containerEl).setName("Journal").setHeading();
    new Setting(containerEl)
      .setName("Moods")
      .setDesc("The moods you can pick on a journal entry, separated by commas. Anything works, for example: Happy, Calm, Tired, Anxious, Grateful.")
      .addText((t) => t.setPlaceholder("Happy, Sad, Mad").setValue(s.moods.join(", ")).onChange(async (v) => { s.moods = v.split(",").map((x) => x.trim()).filter(Boolean); await save(); }));

    new Setting(containerEl).setName("Cookbook").setHeading();
    new Setting(containerEl)
      .setName("Cookbook folder")
      .setDesc("Recipes saved from the Cookbook form go in this folder. It is created when the plugin loads if it does not exist. Recipes already elsewhere stay where they are and still show up, because the Cookbook finds them by their Recipes category. Leave empty to use the \"New notes go in\" folder.")
      .addText((t) => {
        const make = () => void this.plugin.ensureCookbookFolder();
        t.setPlaceholder("Cookbook").setValue(s.cookbookFolder).onChange(async (v) => { s.cookbookFolder = v.trim().replace(/^\/+|\/+$/g, ""); await save(); });
        // Make the folder when you finish typing or pick one, not on every keystroke.
        t.inputEl.addEventListener("blur", make);
        new PathSuggest(this.app, t.inputEl, "folder", async (path) => { s.cookbookFolder = path; await save(); make(); });
      });

    new Setting(containerEl).setName("Habits").setHeading();
    new Setting(containerEl)
      .setName("Habits folder")
      .setDesc("Each habit is one note in this folder. It is created when the plugin loads if it does not exist. In a habit note you can change its name, whether it is active, the heat map colour (a hex value like #2ea043) and its order on Home (a smaller number comes first). The days you checked off are saved in the note's checked property.")
      .addText((t) => {
        const make = () => void this.plugin.ensureHabitsFolder();
        t.setPlaceholder("Habits").setValue(s.habitsFolder).onChange(async (v) => { s.habitsFolder = v.trim().replace(/^\/+|\/+$/g, ""); await save(); });
        t.inputEl.addEventListener("blur", make);
        new PathSuggest(this.app, t.inputEl, "folder", async (path) => { s.habitsFolder = path; await save(); make(); });
      });

    new Setting(containerEl).setName("Daily log").setHeading();
    new Setting(containerEl)
      .setName("Running daily log note")
      .setDesc("The Today button on Home opens this note in a new tab. If its top-most day is not today, a new day is added at the top, laid out like the days already in it. Change this when you start a new log. It is created if it does not exist.")
      .addText((t) => {
        t.setPlaceholder("Pick a note").setValue(s.dailyLogPath).onChange(async (v) => { s.dailyLogPath = v.trim() || DEFAULT_SETTINGS.dailyLogPath; await save(); });
        new PathSuggest(this.app, t.inputEl, "note", async (path) => { s.dailyLogPath = path; await save(); });
      });

    new Setting(containerEl).setName("Queue").setHeading();
    new Setting(containerEl)
      .setName("Queue folder")
      .setDesc("Required to use the Queue. Every Queue item is its own note in this folder, with created, modified, status, effort and completed properties. The folder is created for you if it doesn't exist yet.")
      .addText((t) => {
        t.setPlaceholder("Pick a folder").setValue(s.queueFolder).onChange(async (v) => { s.queueFolder = v.trim().replace(/^\/+|\/+$/g, ""); await save(); });
        new PathSuggest(this.app, t.inputEl, "folder", async (path) => { s.queueFolder = path; await save(); });
      });

    new Setting(containerEl)
      .setName("Use Obsidian's own editor in pop-ups")
      .setDesc("Shows the Queue item notes and the Cookbook ingredient and instruction boxes in the real editor, with the rendered markdown as you type. This relies on parts of Obsidian that are not officially documented. If it does not work in your version it falls back to a simple text box by itself. Turn this off to always use the simple text box.")
      .addToggle((t) => t.setValue(s.queueLiveEditor).onChange(async (on) => { s.queueLiveEditor = on; await save(); }));

    new Setting(containerEl).setName("Capture").setHeading();
    new Setting(containerEl)
      .setName("Inbox note")
      .setDesc("Quick captures are added to this note (top or bottom, see below). Point your phone widget at it to capture on mobile.")
      .addText((t) => t.setPlaceholder("Inbox.md").setValue(s.inboxPath).onChange(async (v) => { s.inboxPath = v.trim() || "Inbox.md"; await save(); }));
    new Setting(containerEl).setName("Vault").setHeading();
    new Setting(containerEl)
      .setName("Category property")
      .setDesc("The property that links a note to its category note. Logs write it and the Logs page reads it.")
      .addText((t) => t.setValue(s.categoryProperty).onChange(async (v) => { s.categoryProperty = v.trim() || "category"; await save(); }));
    new Setting(containerEl)
      .setName("Favorite property")
      .setDesc("A note with this property set to true appears under Favorites on Home. Toggle it from the note's menu or the command palette.")
      .addText((t) => t.setValue(s.favoriteProperty).onChange(async (v) => { s.favoriteProperty = v.trim() || "favorite"; await save(); }));
    new Setting(containerEl)
      .setName("New notes go in")
      .setDesc("Where logs, reviews, letters, decisions and freewrites are created. Leave empty for the vault root.")
      .addText((t) => t.setPlaceholder("(vault root)").setValue(s.logsFolder).onChange(async (v) => { s.logsFolder = v.trim().replace(/^\/+|\/+$/g, ""); await save(); }));
    new Setting(containerEl)
      .setName("Ignore these folders")
      .setDesc("Comma separated. Tasks and Logs skip notes inside them (templates, bases, category pages...).")
      .addText((t) => t.setValue(s.excludeFolders).onChange(async (v) => { s.excludeFolders = v; await save(); }));

    new Setting(containerEl).setName("Home page").setHeading();
    for (const [id, label] of HOME_SECTIONS) {
      new Setting(containerEl)
        .setName(label)
        .setDesc(id === "recentLogs" ? "The two lists share one box beside New note. Switch both off to hide it." : "")
        .addToggle((t) => t.setValue(!s.homeHidden.includes(id)).onChange(async (on) => {
          s.homeHidden = on ? s.homeHidden.filter((x) => x !== id) : [...s.homeHidden, id];
          await save();
        }));
    }

    new Setting(containerEl).setName("Other pages").setHeading();
    const text = (name: string, desc: string, key: "reviewCategory" | "decisionCategory" | "letterCategory" | "writeCategory" | "clipboardCategory") =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setValue(s[key]).onChange(async (v) => { s[key] = v.trim() || DEFAULT_SETTINGS[key]; await save(); }));
    text("Review category", "Weekly review notes are filed under this category page, e.g. [[Reviews]].", "reviewCategory");
    text("Decision category", "Decision log notes use this category.", "decisionCategory");
    text("Letter category", "Letters to future you use this category.", "letterCategory");
    text("Writing category", "Freewrite notes from the Write page use this category.", "writeCategory");
    text("Clipboard category", "Notes made from the New note box on Home are filed here. Review Clipboard also lists notes with an empty category.", "clipboardCategory");
    new Setting(containerEl)
      .setName("New note category buttons")
      .setDesc("Comma separated. These are the buttons on the New note box. The Clipboard category is always included and is the one chosen to start with.")
      .addText((t) => t.setValue(s.newNoteCategories.join(", ")).onChange(async (v) => { s.newNoteCategories = v.split(",").map((x) => x.trim()).filter(Boolean); await save(); }));
    new Setting(containerEl)
      .setName("Wishlist note")
      .setDesc("The Wishlist tab on Home reads and writes only this note. Its checkboxes are left out of the old checkbox Tasks page and Mark all done.")
      .addText((t) => t.setValue(s.wishlistNotePath).onChange(async (v) => { s.wishlistNotePath = v.trim() || DEFAULT_SETTINGS.wishlistNotePath; await save(); }));
    new Setting(containerEl)
      .setName("Quick Thoughts folder")
      .setDesc("Add Quick Thought saves notes here. See all Quick Thoughts opens the note called All Quick Thoughts inside it.")
      .addText((t) => t.setValue(s.quickThoughtFolder).onChange(async (v) => { s.quickThoughtFolder = v.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_SETTINGS.quickThoughtFolder; await save(); }));
    new Setting(containerEl)
      .setName("Quick Thought category")
      .setDesc("The category written on each quick thought, e.g. [[Quick Thought]].")
      .addText((t) => t.setValue(s.quickThoughtCategory).onChange(async (v) => { s.quickThoughtCategory = v.trim() || DEFAULT_SETTINGS.quickThoughtCategory; await save(); }));
    const num = (name: string, desc: string, key: "writeGoal" | "gardenDays" | "gardenCount", min: number) =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setValue(String(s[key])).onChange(async (v) => { s[key] = Math.max(min, parseInt(v) || DEFAULT_SETTINGS[key]); await save(); }));
    num("Daily word goal", "Shown on Write and Home.", "writeGoal", 1);
    num("Garden: untouched for (days)", "A note is a candidate once it has not been edited for this long.", "gardenDays", 7);
    num("Garden: notes at a time", "", "gardenCount", 1);
    new Setting(containerEl)
      .setName("Garden: ignore these folders")
      .setDesc("Comma separated. Daily and weekly notes and your inbox are skipped by default.")
      .addText((t) => t.setValue(s.gardenExcludeFolders).onChange(async (v) => { s.gardenExcludeFolders = v; await save(); }));

    new Setting(containerEl).setName("Log types").setHeading();
    const info = containerEl.createEl("p", {
      text: "Each log type is a short definition: the category it files under and the fields it asks for. Edit the JSON to add, remove or rename types and fields. Field kinds: text, longtext, number, rating, date, choice, multi.",
      cls: "setting-item-description",
    });
    info.addClass("pd-setting-note");
    const area = containerEl.createEl("textarea", { cls: "pd-json" });
    area.value = JSON.stringify(s.logTypes, null, 2);
    area.rows = 16;
    area.spellcheck = false;
    const status = containerEl.createDiv({ cls: "pd-json-status" });
    const buttons = new Setting(containerEl);
    buttons.addButton((b) =>
      b.setButtonText("Apply").setCta().onClick(async () => {
        const res = parseLogTypes(area.value);
        if (res.error || !res.types) {
          status.setText(res.error ?? "Could not read that.");
          status.addClass("is-error");
          return;
        }
        s.logTypes = res.types;
        await save();
        status.removeClass("is-error");
        status.setText(`Saved ${res.types.length} log types.`);
        new Notice("Log types saved");
      }),
    );
    buttons.addButton((b) =>
      b.setButtonText("Reset to defaults").onClick(async () => {
        s.logTypes = JSON.parse(JSON.stringify(DEFAULT_LOG_TYPES));
        await save();
        area.value = JSON.stringify(s.logTypes, null, 2);
        status.removeClass("is-error");
        status.setText("Reset to the built-in log types.");
      }),
    );
  }
}
