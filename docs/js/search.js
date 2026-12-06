import { els, escapeHtml, fetchJson, state } from "./state.js";
import { openGlossaryDrawer } from "./glossary.js";

let searchScope = "all";

export async function openSearch() {
  els.searchModal.hidden = false;
  const hasActiveBook = Boolean(state.activeBookId) && ["overview", "chapter", "updates", "glossary"].includes(document.body.dataset.view);
  els.searchScopeCurrent.hidden = !hasActiveBook;
  if (!hasActiveBook && searchScope === "current") {
    searchScope = "all";
    syncScopePills();
  }

  els.searchInput.focus();
  if (!state.globalSearch) {
    els.searchResults.innerHTML = `<p class="search-hint">Đang nạp chỉ mục tìm kiếm toàn thư viện...</p>`;
    state.globalSearch = await fetchJson("./data/global-search.json");
  }
  runSearch(els.searchInput.value);
}

function syncScopePills() {
  document.querySelectorAll("[data-search-scope]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.searchScope === searchScope);
  });
}

export function runSearch(rawQuery) {
  const query = rawQuery.trim().toLowerCase();
  if (query.length < 2) {
    els.searchResults.innerHTML = `<p class="search-hint">Nhập ít nhất 2 ký tự để tìm xuyên suốt toàn bộ sách, bài báo và từ điển từng cuốn.</p>`;
    return;
  }
  if (!state.globalSearch) return;

  const hits = [];
  for (const item of state.globalSearch) {
    if (searchScope === "current" && item.bookId !== state.activeBookId) continue;
    if (searchScope === "glossary" && item.kind !== "glossary" && item.kind !== "book-glossary") continue;

    const hay = `${item.bookTitle} ${item.title} ${item.heading} ${(item.tags || []).join(" ")} ${item.text}`.toLowerCase();
    if (hay.includes(query)) {
      const textPos = item.text.toLowerCase().indexOf(query);
      let snippet = item.text.slice(0, 170);
      if (textPos !== -1) {
        const start = Math.max(0, textPos - 55);
        const end = Math.min(item.text.length, textPos + 125);
        snippet = (start > 0 ? "..." : "") + item.text.slice(start, end) + (end < item.text.length ? "..." : "");
      }
      hits.push({ item, snippet });
    }
    if (hits.length >= 36) break;
  }

  if (!hits.length) {
    els.searchResults.innerHTML = `<p class="search-hint">Không tìm thấy kết quả cho "${escapeHtml(rawQuery)}".</p>`;
    return;
  }

  const safeRe = new RegExp(`(${rawQuery.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  els.searchResults.innerHTML = hits.map(({ item, snippet }) => {
    const highlighted = escapeHtml(snippet).replace(safeRe, "<mark>$1</mark>");
    const isGlossaryHit = item.kind === "book-glossary" || item.kind === "glossary";
    const href = isGlossaryHit
      ? `#/book/${item.bookId === "_shared" ? (state.activeBookId || "game-hacking-2016") : item.bookId}/glossary?q=${encodeURIComponent(item.title)}`
      : (item.headingId
        ? `#/book/${item.bookId}/chapter/${item.chapterId}?id=${encodeURIComponent(item.headingId)}`
        : `#/book/${item.bookId}/chapter/${item.chapterId}`);
    return `
      <a href="${href}" class="search-hit" data-search-jump ${isGlossaryHit ? `data-glossary-book="${escapeHtml(item.bookId)}" data-glossary-term="${escapeHtml(item.termId || "")}"` : ""}>
        <div class="search-hit-top">
          <small>${escapeHtml(item.chapterLabel)} — ${escapeHtml(item.heading)}</small>
          <span class="search-hit-book">${escapeHtml(item.bookTitle)}</span>
        </div>
        <p>${highlighted}</p>
      </a>
    `;
  }).join("");

  els.searchResults.querySelectorAll("[data-search-jump]").forEach((a) => {
    a.addEventListener("click", (e) => {
      const gBook = a.dataset.glossaryBook;
      const gTerm = a.dataset.glossaryTerm;
      els.searchModal.hidden = true;
      // When reading a chapter of the same book, open term directly in slide-over drawer without leaving reading position!
      if (gBook && document.body.dataset.view === "chapter" && gBook === state.activeBookId) {
        e.preventDefault();
        openGlossaryDrawer({ bookId: gBook, termId: gTerm, scope: "book" });
      }
    });
  });
}

export function initSearchUi() {
  els.searchOpenBtn?.addEventListener("click", openSearch);
  els.searchInput?.addEventListener("input", (e) => runSearch(e.target.value));
  document.querySelectorAll("[data-close-search]").forEach((el) => {
    el.addEventListener("click", () => { els.searchModal.hidden = true; });
  });
  document.querySelectorAll("[data-search-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      searchScope = btn.dataset.searchScope;
      syncScopePills();
      runSearch(els.searchInput.value);
    });
  });
}
