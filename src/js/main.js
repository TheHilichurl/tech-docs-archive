import {
  STORAGE_KEYS,
  applyReaderPrefs,
  els,
  escapeHtml,
  fetchJson,
  setDrawerOpen,
  state,
} from "./state.js";
import { closeThemePopover, cycleTheme, initThemes } from "./themes.js";
import { getViewportBlock, hideSelectionMarkBar, initMarksUi, migrateLegacyStorage, toggleOrSaveMark } from "./marks.js";
import { closeGlossaryDrawer, hideTermPopover, initGlossaryUi, isGlossaryDrawerOpen, openGlossaryDrawer } from "./glossary.js";
import { closeLabViewer, initLabsEngine } from "./labs-engine.js";
import { initMobileUx } from "./mobile-ux.js";
import { initSearchUi, openSearch } from "./search.js";
import { persistCurrentScrollPosition } from "./views/reader.js";
import { handleRoute } from "./router.js";

async function init() {
  initThemes();

  const [catalog, sources] = await Promise.all([
    fetchJson("./data/catalog.json"),
    fetchJson("./data/sources.json").catch(() => ({ sources: [] })),
  ]);
  state.catalog = catalog;
  state.sources = sources;

  const defaultBookId = catalog.books.find((b) => b.id === "game-hacking-2016")?.id || catalog.books[0]?.id || "game-hacking-2016";
  migrateLegacyStorage(defaultBookId);

  state.readChapters = new Set(JSON.parse(localStorage.getItem(STORAGE_KEYS.readChapters) || "[]"));
  state.readingPositions = JSON.parse(localStorage.getItem(STORAGE_KEYS.positions) || "{}");

  const savedBook = localStorage.getItem(STORAGE_KEYS.activeBook);
  state.activeBookId = catalog.books.some((b) => b.id === savedBook) ? savedBook : defaultBookId;

  initMarksUi();
  initGlossaryUi();
  initLabsEngine();
  initMobileUx();
  initSearchUi();
  applyReaderPrefs();

  els.menuToggle?.addEventListener("click", () => setDrawerOpen(true));
  els.drawerClose?.addEventListener("click", () => setDrawerOpen(false));
  els.drawerBackdrop?.addEventListener("click", () => setDrawerOpen(false));

  els.focusToggleBtn?.addEventListener("click", () => {
    state.focusMode = !state.focusMode;
    applyReaderPrefs();
  });

  document.querySelectorAll("[data-close-lightbox]").forEach((el) => {
    el.addEventListener("click", () => { els.lightboxModal.hidden = true; });
  });
  els.lightboxBgToggle?.addEventListener("click", () => {
    const isLight = els.lightboxWrap.classList.toggle("light-bg");
    els.lightboxBgToggle.textContent = isLight ? "Theo giao diện" : "Đổi nền trắng gốc";
  });

  window.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea";
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    } else if (!typing && e.key.toLowerCase() === "t") {
      e.preventDefault();
      cycleTheme();
    } else if (!typing && e.key.toLowerCase() === "f" && document.body.dataset.view === "chapter") {
      e.preventDefault();
      state.focusMode = !state.focusMode;
      applyReaderPrefs();
    } else if (!typing && e.key.toLowerCase() === "b" && document.body.dataset.view === "chapter") {
      e.preventDefault();
      toggleOrSaveMark(getViewportBlock(), { askNote: true, forceSave: true });
    } else if (!typing && e.key.toLowerCase() === "g" && ["overview", "chapter", "updates", "glossary"].includes(document.body.dataset.view)) {
      e.preventDefault();
      if (isGlossaryDrawerOpen()) closeGlossaryDrawer();
      else openGlossaryDrawer({ bookId: state.activeBookId, scope: "auto" });
    } else if (e.key === "Escape") {
      els.searchModal.hidden = true;
      els.lightboxModal.hidden = true;
      els.marksModal.hidden = true;
      closeLabViewer();
      closeGlossaryDrawer();
      hideTermPopover();
      closeThemePopover();
      hideSelectionMarkBar();
      setDrawerOpen(false);
    }
  });

  window.addEventListener("scroll", () => {
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    const pct = docH > 0 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
    els.progress.style.width = `${pct}%`;
    els.backToTop.hidden = window.scrollY < 450;

    if (document.body.dataset.view === "chapter" && state.currentChapterId) {
      clearTimeout(state.scrollSaveTimer);
      state.scrollSaveTimer = setTimeout(persistCurrentScrollPosition, 250);
    }
  }, { passive: true });

  els.backToTop?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  window.addEventListener("hashchange", handleRoute);
  await handleRoute();
}

init().catch((err) => {
  els.main.innerHTML = `<div class="view-container"><h2>Không thể khởi động ứng dụng</h2><p>${escapeHtml(err.message)}</p></div>`;
});
