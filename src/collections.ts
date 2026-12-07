import { VIEW_BOOKS, VIEW_COOKBOOK, VIEW_DRINKS, VIEW_JOURNAL, VIEW_SCREEN, PageId } from "./constants";

/** One of the pages that lists a kind of log (recipes, journal entries...) with a list on the left and the entry on the right. */
export interface CollectionConfig {
  pageId: PageId;
  viewType: string;
  title: string;
  icon: string;
  /** The log types whose notes appear here. */
  typeIds: string[];
  noun: [string, string];
  /** Goes after the count: "12 recipes, ready to read and print". */
  kicker: string;
  addLabel: string;
  emptyText: string;
  /** Only the Cookbook prints: it is a binder. */
  printable: boolean;
  /** Show how long ago each entry was written (for the Journal). */
  showDate?: boolean;
}

export const COLLECTIONS: CollectionConfig[] = [
  {
    pageId: "cookbook", viewType: VIEW_COOKBOOK, title: "Cookbook", icon: "book-marked", typeIds: ["cooked"], noun: ["recipe", "recipes"],
    kicker: "ready to read and print", addLabel: "Add a recipe", printable: true,
    emptyText: "No recipes yet. Add one, or give an existing note the category Recipes and it will show up here.",
  },
  {
    pageId: "drinks", viewType: VIEW_DRINKS, title: "Drinks", icon: "wine", typeIds: ["drink"], noun: ["drink", "drinks"],
    kicker: "you've made", addLabel: "Add a drink", printable: false,
    emptyText: "No drinks yet. Add one, or give an existing note the category Drinks and it will show up here.",
  },
  {
    pageId: "journal", viewType: VIEW_JOURNAL, title: "Journal", icon: "pencil", typeIds: ["journal"], noun: ["entry", "entries"],
    kicker: "so far", addLabel: "Add an entry", printable: false, showDate: true,
    emptyText: "No journal entries yet. Add one, or give an existing note the category Journal and it will show up here.",
  },
  {
    pageId: "books", viewType: VIEW_BOOKS, title: "Books", icon: "book-open", typeIds: ["book"], noun: ["book", "books"],
    kicker: "on your shelf", addLabel: "Add a book", printable: false,
    emptyText: "No books yet. Add one, or give an existing note the category Books and it will show up here.",
  },
  {
    pageId: "screen", viewType: VIEW_SCREEN, title: "TV/Movies", icon: "tv", typeIds: ["screen"], noun: ["title", "titles"],
    kicker: "watched", addLabel: "Add a movie or show", printable: false,
    emptyText: "Nothing here yet. Add a movie or show, or give an existing note the category Movies or Shows and it will show up here.",
  },
];
