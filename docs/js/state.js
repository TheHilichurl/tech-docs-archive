export const STORAGE_KEYS = {
  theme: "td_theme",
  fontSize: "td_font_size",
  filterMode: "td_filter_mode",
  focusMode: "td_focus_mode",
  inlineTerms: "td_inline_terms",
  activeBook: "td_active_book",
  readChapters: "td_read_chapters_v3",
  positions: "td_reading_positions_v3",
  lastResume: "td_last_resume_v3",
  migratedFlag: "td_marks_migrated_v3",
};

export const STATUS_META = {
  valid: { label: "Còn nguyên giá trị", cls: "status-valid" },
  evolved: { label: "Tiến hóa / Cập nhật 2026", cls: "status-evolved" },
  obsolete: { label: "Lỗi thời trước chuẩn 2026", cls: "status-obsolete" },
};

export const TYPE_LABELS = {
  all: "Tất cả",
  book: "Book",
  paper: "Paper",
  article: "Classic Article",
  language: "Language Docs",
  "domain-guide": "Domain Guide",
};

export const LEVEL_LABELS = {
  beginner: "Cơ bản",
  intermediate: "Trung cấp",
  advanced: "Nâng cao",
};

export const ICONS = {
  book: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  cpu: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>',
  library: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h6v18H3z"/><path d="M9 6h6v15H9z"/><path d="M15 4l6 2v15h-6z"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  glossary: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
};

export const state = {
  catalog: null,
  sources: null,
  sharedGlossary: null,
  globalSearch: null,
  activeBookId: null,
  currentChapterId: null,
  manifestCache: new Map(),
  chapterCache: new Map(),
  glossaryCache: new Map(),
  updatesCache: new Map(),
  theme: localStorage.getItem(STORAGE_KEYS.theme) || "warm-sepia",
  fontSize: Number(localStorage.getItem(STORAGE_KEYS.fontSize) || 16.5),
  filterMode: localStorage.getItem(STORAGE_KEYS.filterMode) || "all",
  focusMode: localStorage.getItem(STORAGE_KEYS.focusMode) === "1",
  inlineTermsEnabled: localStorage.getItem(STORAGE_KEYS.inlineTerms) !== "0",
  readChapters: new Set(),
  readingPositions: {},
  tocObserver: null,
  scrollSaveTimer: null,
  toastTimer: null,
  catalogFilter: {
    type: "all",
    tags: new Set(),
    query: "",
  },
};

export const els = {
  main: document.getElementById("main-content"),
  brandDocLabel: document.getElementById("brand-doc-label"),
  navBookSep: document.getElementById("nav-book-sep"),
  navOverview: document.getElementById("nav-overview-link"),
  navRead: document.getElementById("nav-read-link"),
  navUpdates: document.getElementById("nav-updates-link"),
  navGlossary: document.getElementById("nav-glossary-link"),
  sidebarLeft: document.getElementById("sidebar-left"),
  sidebarNav: document.getElementById("sidebar-nav-content"),
  tocPanel: document.getElementById("toc-panel"),
  progress: document.getElementById("reading-progress"),
  menuToggle: document.getElementById("menu-toggle"),
  drawerClose: document.getElementById("drawer-close"),
  drawerBackdrop: document.getElementById("drawer-backdrop"),
  searchOpenBtn: document.getElementById("search-open-btn"),
  searchModal: document.getElementById("search-modal"),
  searchInput: document.getElementById("search-input"),
  searchScopeCurrent: document.getElementById("search-scope-current"),
  searchResults: document.getElementById("search-results"),
  marksOpenBtn: document.getElementById("marks-open-btn"),
  marksBadge: document.getElementById("marks-badge"),
  marksModal: document.getElementById("marks-modal"),
  marksFilterBar: document.getElementById("marks-filter-bar"),
  marksList: document.getElementById("marks-list"),
  marksExportBtn: document.getElementById("marks-export-btn"),
  marksImportInput: document.getElementById("marks-import-input"),
  glossaryDrawerBtn: document.getElementById("glossary-drawer-btn"),
  glossaryDrawer: document.getElementById("book-glossary-drawer"),
  termPopover: document.getElementById("term-popover"),
  selectionMarkBar: document.getElementById("selection-mark-bar"),
  selLookupTrigger: document.getElementById("sel-lookup-trigger"),
  selNoteTrigger: document.getElementById("sel-note-trigger"),
  themeMenuBtn: document.getElementById("theme-menu-btn"),
  themePopover: document.getElementById("theme-popover"),
  quickBookmarkFab: document.getElementById("quick-bookmark-fab"),
  toastNotice: document.getElementById("toast-notice"),
  focusToggleBtn: document.getElementById("focus-toggle-btn"),
  lightboxModal: document.getElementById("lightbox-modal"),
  lightboxImg: document.getElementById("lightbox-img"),
  lightboxCaption: document.getElementById("lightbox-caption"),
  lightboxWrap: document.getElementById("lightbox-img-wrap"),
  lightboxBgToggle: document.getElementById("lightbox-bg-toggle"),
  backToTop: document.getElementById("back-to-top"),
};

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function cleanChapterTitle(title) {
  return String(title || "").replace(/^(Chương|Phần)\s+\d+\s*:\s*/i, "").trim();
}

export function estimateMinutes(words) {
  return Math.max(4, Math.ceil((words || 0) / 220));
}

export function posKey(bookId, chId) {
  return `${bookId}::${chId}`;
}

export function formatTimeVi(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("vi-VN", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function showToast(msg, action = null) {
  if (!els.toastNotice) return;
  clearTimeout(state.toastTimer);
  if (action?.label && typeof action.onClick === "function") {
    els.toastNotice.classList.add("has-action");
    els.toastNotice.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="toast-undo-btn" data-toast-action>${escapeHtml(action.label)}</button>`;
    els.toastNotice.querySelector("[data-toast-action]")?.addEventListener("click", () => {
      clearTimeout(state.toastTimer);
      els.toastNotice.hidden = true;
      els.toastNotice.classList.remove("has-action");
      action.onClick();
    }, { once: true });
    els.toastNotice.hidden = false;
    state.toastTimer = setTimeout(() => {
      els.toastNotice.hidden = true;
      els.toastNotice.classList.remove("has-action");
    }, action.durationMs || 4500);
    return;
  }
  els.toastNotice.classList.remove("has-action");
  els.toastNotice.textContent = msg;
  els.toastNotice.hidden = false;
  state.toastTimer = setTimeout(() => {
    els.toastNotice.hidden = true;
  }, 2800);
}

export async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${path}`);
  return res.json();
}

export async function getManifest(bookId) {
  if (!state.manifestCache.has(bookId)) {
    state.manifestCache.set(bookId, await fetchJson(`./data/books/${bookId}/manifest.json`));
  }
  return state.manifestCache.get(bookId);
}

export async function getSharedGlossary() {
  if (!state.sharedGlossary) {
    state.sharedGlossary = await fetchJson("./data/shared-glossary.json");
  }
  return state.sharedGlossary;
}

export function setDrawerOpen(open) {
  els.sidebarLeft.classList.toggle("open", open);
  els.drawerBackdrop.hidden = !open;
  els.menuToggle.setAttribute("aria-expanded", String(open));
}

export function applyReaderPrefs() {
  document.documentElement.style.setProperty("--reader-font-size", `${state.fontSize}px`);
  localStorage.setItem(STORAGE_KEYS.fontSize, String(state.fontSize));
  localStorage.setItem(STORAGE_KEYS.filterMode, state.filterMode);
  localStorage.setItem(STORAGE_KEYS.focusMode, state.focusMode ? "1" : "0");
  document.body.classList.toggle("focus-mode", state.focusMode && document.body.dataset.view === "chapter");
  els.focusToggleBtn.classList.toggle("active", state.focusMode);
  els.focusToggleBtn.setAttribute("aria-pressed", String(state.focusMode));
  const body = document.querySelector(".chapter-body");
  if (body) body.setAttribute("data-filter", state.filterMode);
}

export function updateTopbarForBook(bookId, showBookTabs = true) {
  const bookMeta = state.catalog?.books.find((b) => b.id === bookId);
  if (bookMeta) {
    state.activeBookId = bookMeta.id;
    localStorage.setItem(STORAGE_KEYS.activeBook, bookMeta.id);
    els.brandDocLabel.textContent = showBookTabs ? bookMeta.title : state.catalog.siteSubtitle;

    const lastPos = Object.values(state.readingPositions)
      .filter((p) => p.bookId === bookMeta.id)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    const readTarget = lastPos?.chapterId || bookMeta.firstChapterId || "01";

    els.navOverview.href = `#/book/${bookMeta.id}/overview`;
    els.navRead.href = `#/book/${bookMeta.id}/chapter/${readTarget}`;
    els.navUpdates.href = `#/book/${bookMeta.id}/updates`;
    els.navGlossary.href = `#/book/${bookMeta.id}/glossary`;
    els.navGlossary.textContent = bookMeta.glossaryCount ? `Từ điển (${bookMeta.glossaryCount})` : "Từ điển sách";

    els.navBookSep.hidden = !showBookTabs;
    els.navOverview.hidden = !showBookTabs;
    els.navRead.hidden = !showBookTabs;
    els.navUpdates.hidden = !showBookTabs || !bookMeta.hasUpdates;
    els.navGlossary.hidden = !showBookTabs || !bookMeta.hasGlossary;
    if (els.glossaryDrawerBtn) els.glossaryDrawerBtn.hidden = !showBookTabs || !bookMeta.hasGlossary;
  } else {
    els.brandDocLabel.textContent = state.catalog?.siteSubtitle || "TechDocs Archive";
    els.navBookSep.hidden = true;
    els.navOverview.hidden = true;
    els.navRead.hidden = true;
    els.navUpdates.hidden = true;
    els.navGlossary.hidden = true;
    if (els.glossaryDrawerBtn) els.glossaryDrawerBtn.hidden = true;
  }
}

export function updateActiveNav(routeName, bookId = null, chId = null) {
  document.body.dataset.view = routeName;
  if (routeName !== "chapter") state.currentChapterId = null;

  const insideBook = ["overview", "chapter", "updates", "glossary"].includes(routeName);
  updateTopbarForBook(bookId || state.activeBookId, insideBook);

  document.querySelectorAll(".nav-pill").forEach((a) => {
    a.classList.toggle("active", a.dataset.route === routeName);
  });
  document.querySelectorAll(".chapter-nav-item").forEach((a) => {
    a.classList.toggle("active", chId !== null && a.dataset.chapter === chId);
  });
  applyReaderPrefs();
}
