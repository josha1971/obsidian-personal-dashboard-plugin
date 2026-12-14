# Personal Dashboard (Obsidian plugin)

A rule-based dashboard for a mostly folderless vault. No AI, no network access. Everything it decides is a simple rule you can read in the code.

Home has seven shortcut buttons (Today, Add Quick Thought, Log, Open Inbox, Queue, Logs, Look Back). Every other page has a Home button at the top. The remaining pages (Write, Search, Library, Garden, Review, Choose for me) are opened from the command palette, e.g. "Open Garden".

| Page | What it does |
| --- | --- |
| **Home** | An Add box for your Random Notes, then **Favorites**, then a compact New note box (with Work, Journal and Clipboard category buttons) beside one box with four tabs: **Recently modified** (the last 10 files edited), **Review Clipboard** (new notes waiting for a proper category), **Queue Inbox** (the 10 newest Queue items in the Inbox, with a quick-add) and **Wishlist** (only the todos in `Wishlist.md`, with its own quick-add). Wishlist checkboxes are kept out of the checkbox Tasks page and Mark all done. The lists scroll. A letter from past you appears when one arrives. Click a title bar to fold a section shut. |
| **Write** | Freewrite with a word goal, prompts drawn from your own notes, and your unfinished drafts (`status: draft`). The draft you're typing survives a restart. |
| **Queue** | Your to-dos, one note each. Pick a Queue folder in settings first. A list on the left has the six statuses (Inbox, Today, Upcoming, Someday, Anyday, Completed) with counts; click one to see its items, or drag an item onto a status to move it. A box at the top adds a new item with the status you are viewing; type `!1` to `!5` in it (e.g. `Continue with downsizing !5`) to set the effort without it ending up in the title. Below it, switch on any of the effort buttons 1 to 5 to show only those items, grouped by effort. Click an item to edit its title, status, effort (1 to 5) and its notes (the note body). The notes use Obsidian\'s own editor (Live Preview) when it can, with image paste; if that isn\'t available it falls back to a simple text box with a Write/Preview toggle, and there is a setting to turn the real editor off. Each item keeps `created`, `modified`, `status`, `effort` and `completed` properties; `modified` and `completed` are kept up to date for you. |
| **Checkbox tasks** (command palette only) | Every `- [ ]` in the vault, newest first by when each item was created, with the note title beside the date. Filter by status, due date, priority, tag, or any property of the note it lives in. Tick off with Undo, or **Mark all done** for the whole list (it asks first, and one Undo puts everything back). |
| **Search** | Notes, inbox lines and tasks together. |
| **Library** | List, board and calendar over any property. Drag a card between board columns to change that one property (with Undo). Click a note for its overview: properties, linked notes grouped by a property, activity by month, and notes sharing a property. |
| **Logs** | Everything you've logged. Filter, sort, search, favorite. **Explore** with charts: count, rating or spend by month, split by any field, plus a ranking table. |
| **Cookbook** | A recipe binder. Add a recipe from **Log** (Cookbook): a name, an optional source link (an Instagram post, a website), and notes, ingredient and instruction boxes with **Bullets** and **Numbered** buttons (Enter keeps a list going, Tab indents). Each recipe is its own note in the Cookbook folder with its text under `## Notes`, `## Ingredients` and `## Instructions`, in that order. The Cookbook page lists every note in the Recipes category (most recently edited first; right-click or use the ... button for Open, Print or Move to trash), shows the selected one as a clean card, and prints one recipe, the ones you pick, or the whole binder (one per page, with an optional contents page) through your computer's print dialog, which can also save a PDF. Open it from the Logs page (Cookbook kind) or the command palette. |
| **Journal, Books, TV/Movies, Drinks** | Pages built like the Cookbook: a list on the left (most recently edited first, with search and a right-click / ... menu) and the selected entry as a card on the right. **Journal**: a title (the note is named with today's date in front), a mood button (moods are set in the plugin settings; Happy, Sad and Mad to start) and rich text. **Books**: title, rating buttons 1 to 5, rich-text review. **TV/Movies**: title, Movie / TV show, rating 1 to 5, rich-text review (Movie and TV show go in the Movies and Shows categories). The Home buttons Cookbook, Drinks, Journal and TV/Movies open these pages; Books is in the command palette and the Logs page. |
| **Habit tracker** | On Home, beside New note: one line per active habit and one box per day (today at the right; the last 10 days). Click a box to check that day off; it is saved in the habit note's `checked` property and the box takes the habit's colour. Click a habit's name to open its note in a new tab. Each habit is a note in the `Habits` folder (setting: Habits folder) with properties `active` (true or false), `color` (a hex value such as `#2ea043`), `order` (smaller comes first on Home) and `checked`; the note body is yours for progress notes. New habit notes also show the whole year as a heat map (a `habit-history` block, with total days, this year, streak and best streak; click a day there to change it). For a habit made earlier, open its note and run the command **Add the history heat map to this habit note**. Type a name and press Add habit to make one. **Reorder** shows arrows on Home. A number beside a name is the current streak. The Recently modified / Review Clipboard box now has a full-width row of its own above. |
| **Garden** | Brings back a few notes you haven't touched for a while (same ones all day, shuffle for more). Recall mode shows only the title first. |
| **Review** | Your week in numbers and a three-question review saved as one new note. |
| **Look back** | Letters to future you (they return on Home on the date you pick), a decision log with a look-back date and outcome, and **On this day**: notes created or last edited on today's date in earlier years. |
| **Choose for me** | Dinner out, cook tonight, movie night, what to read... picked from your own ratings, or from things you saved but haven't tried. |

**Today** opens your running daily log (set in settings) in a new tab. If the top-most day is not today, it first adds a new day at the top: a bold date heading like `# **Wednesday, December 2nd 2026**`, room to write, a "Notes touched this day" Dataview callout for that date, and three dividers, laid out like the days already in the log. It is created if the note does not exist, and there is an Undo.

**The Add box** on Home adds what you type as a plain bullet at the top of your inbox note (your Random Notes), below any properties and a leading `# Title`.

**Quick Thoughts**: *Add Quick Thought* on Home (or the command) opens a box that saves a note named with the date and time to the minute (`2026-11-17 1430`) in the `Quick Thoughts` folder, filed under `[[Quick Thought]]`. *See all Quick Thoughts* opens `Quick Thoughts/All Quick Thoughts` in a new tab, a good place for a Bases table of that category. Folder and category are settings.

**Quick Log** covers books, films, TV, music, restaurants and bars, cooked food, drinks made and thoughts. Each saves a new note with `category: ["[[Books]]"]` etc. and shows the exact note first. Log types are JSON in settings, so you can add or rename types and fields.

**Favorites**: toggle from the command palette, a note's menu, or the star. Notes get `favorite: true`. Canvases and other non-note files are remembered in the plugin settings.

## Rules it follows

- It never edits existing notes in bulk. Anything it creates is a new note, after you press a button.
- Single changes (a tick, a favorite, a board move, a look-back) change one note and offer Undo.
- Everything has a hover explanation.
- No AI: anything the plugin decides is a rule.
- Letters to future you stay out of the dashboard until they arrive: Search, Library, overviews, Garden, Write prompts and Favorites all skip them. (The note itself is still an ordinary file, so Obsidian can open it.)

## Install

Needs Obsidian 1.8.7 or newer. Works on desktop and mobile.

### With BRAT (gets updates automatically)

1. Install **BRAT** from Settings → Community plugins → Browse, and enable it.
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Paste `josha1971/obsidian-personal-dashboard-plugin`, choose the latest version, and add it.
4. Enable **Personal Dashboard** under Settings → Community plugins.

BRAT checks for new releases when Obsidian starts. To check right away, run **BRAT: Check for updates to all beta plugins**. BRAT only updates when the version number goes up.

### By hand

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/josha1971/obsidian-personal-dashboard-plugin/releases/latest) into `<vault>/.obsidian/plugins/personal-dashboard/`, then enable the plugin.

## Releasing an update

1. Bump the version everywhere at once: `npm version patch --no-git-tag-version` (or `minor`). This updates `package.json`, `manifest.json` and `versions.json`.
2. `npm run build`, then commit everything (including `main.js`) and push to the default branch.
3. The **Build and release** GitHub Action builds, runs the tests, and publishes a release named after the version with `main.js`, `manifest.json` and `styles.css` attached. It does nothing if that version already has a release, so a push without a version bump just runs the checks.

The release tag must match `manifest.json` exactly (for example `0.2.1`, with no `v`), and the workflow does this for you.

## Development

`npm install`, then `npm run dev` to rebuild on every change, `npm run build` for a production build, and `npm test` for the tests (parsing, note building, and a smoke test that renders every page against a fake vault).

## Settings

Inbox note path and where new captures go (top or bottom), category property, where new notes go, folders to ignore, favorite property, Home sections, category names for reviews, decisions, letters and writing, daily word goal, garden rules, and the log types as JSON.

Review, decision, letter and writing notes are filed under category pages named in settings (`Reviews`, `Decisions`, `Letters`, `Writing` by default). Create those pages in your Categories folder if you'd like to see them there.
