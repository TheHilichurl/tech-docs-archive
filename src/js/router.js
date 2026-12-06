import { els, escapeHtml, setDrawerOpen, state } from "./state.js";
import { hideSelectionMarkBar } from "./marks.js";
import { closeGlossaryDrawer, hideTermPopover } from "./glossary.js";
import { closeLabViewer } from "./labs-engine.js";
import { onRouteWillChange, syncMobileDockState } from "./mobile-ux.js";
import { renderCatalog } from "./views/catalog.js";
import { renderBookGlossary, renderBookOverview, renderBookUpdates } from "./views/book.js";
import { renderChapter } from "./views/reader.js";

const LEGACY_DEFAULT_BOOK = "game-hacking-2016";
const SLUG_ALIASES = {
  "agner-fog-asm": "agner-optimizing-assembly",
  "llm-foundations": "llm-foundations-and-optimization",
  "phrack-49-stack": "phrack-49-stack-smashing",
};

function resolveRedirect(rawHash) {
  const clean = (rawHash || "#/library").replace(/^#/, "");
  const [pathPart, queryPart] = clean.split("?");
  const qs = queryPart ? `?${queryPart}` : "";
  const parts = pathPart.split("/").filter(Boolean);

  // Shorthand alias slugs -> canonical book IDs
  if (parts[0] === "book" && parts[1] && SLUG_ALIASES[parts[1]]) {
    const rest = parts.slice(2).join("/");
    return `#/book/${SLUG_ALIASES[parts[1]]}${rest ? "/" + rest : "/overview"}${qs}`;
  }

  // Legacy single-book routes -> #/book/game-hacking-2016/...
  if (parts[0] === "overview") {
    return `#/book/${LEGACY_DEFAULT_BOOK}/overview${qs}`;
  }
  if (parts[0] === "chapter" && parts[1]) {
    return `#/book/${LEGACY_DEFAULT_BOOK}/chapter/${parts[1]}${qs}`;
  }
  if (parts[0] === "analysis" || parts[0] === "analysis-2026" || parts[0] === "updates") {
    return `#/book/${LEGACY_DEFAULT_BOOK}/updates${qs}`;
  }
  if (parts[0] === "glossary") {
    return `#/book/${LEGACY_DEFAULT_BOOK}/glossary${qs}`;
  }

  // Legacy v2 multi-doc routes (#/doc/<slug>/...) -> #/book/<slug>/...
  if (parts[0] === "doc" && parts[1]) {
    const slug = parts[1];
    const sub = parts[2] || "overview";
    const mappedSub = sub === "analysis" ? "updates" : sub;
    const rest = parts.slice(3).join("/");
    return `#/book/${slug}/${mappedSub}${rest ? "/" + rest : ""}${qs}`;
  }

  // Legacy global terms route -> active book's own dedicated glossary
  if (parts[0] === "terms" || parts[0] === "shared-glossary") {
    const targetBook = state.activeBookId || LEGACY_DEFAULT_BOOK;
    return `#/book/${targetBook}/glossary${qs}`;
  }

  return null;
}

export async function handleRoute() {
  onRouteWillChange();
  setDrawerOpen(false);
  hideSelectionMarkBar();
  hideTermPopover();
  closeGlossaryDrawer();
  closeLabViewer();

  const redirected = resolveRedirect(location.hash);
  if (redirected) {
    history.replaceState(null, "", redirected);
  }

  const raw = location.hash || "#/library";
  const [pathPart, queryPart] = raw.replace(/^#/, "").split("?");
  const params = new URLSearchParams(queryPart || "");
  const parts = pathPart.split("/").filter(Boolean);

  try {
    if (parts[0] === "book" && parts[1]) {
      const bookId = parts[1];
      const sub = parts[2] || "overview";
      if (sub === "chapter" && parts[3]) {
        await renderChapter(bookId, parts[3], params.get("id"), params.get("block"));
      } else if (sub === "updates" || sub === "analysis") {
        await renderBookUpdates(bookId);
      } else if (sub === "glossary") {
        await renderBookGlossary(bookId, params.get("q") || "");
      } else {
        await renderBookOverview(bookId);
      }
      return;
    }

    await renderCatalog();
  } catch (err) {
    els.main.innerHTML = `<div class="view-container"><h2>Đã xảy ra lỗi tải dữ liệu</h2><p>${escapeHtml(err.message)}</p><p><a href="#/library">← Quay về Tủ sách</a></p></div>`;
  } finally {
    syncMobileDockState();
  }
}
