import { els, escapeHtml, fetchJson, getSharedGlossary, state } from "./state.js";
import { getKnownTermIds, openGlossaryDrawer, toggleTermKnown } from "./glossary.js";

let searchTab = "docs"; // "docs" | "glossary"
let searchScope = "all";
let glossaryCat = "all"; // category name | "all" | "known"

function updateSearchTabsUi() {
  const isDocs = searchTab === "docs";
  document.querySelectorAll("[data-search-tab]").forEach((btn) => {
    const active = btn.dataset.searchTab === searchTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  const scopeBar = document.getElementById("search-scope-bar");
  const glossaryBar = document.getElementById("search-glossary-controls");
  if (scopeBar) scopeBar.hidden = !isDocs;
  if (glossaryBar) glossaryBar.hidden = isDocs;

  if (els.searchInput) {
    els.searchInput.placeholder = isDocs
      ? "Tìm thuật ngữ, thanh ghi, thuật toán, chương trên toàn thư viện..."
      : "Tra cứu từ điển khái niệm (VD: Heap, Mutex, B-Tree, KV-Cache)...";
  }
}

export async function openSearch(initialTab = null) {
  if (initialTab === "docs" || initialTab === "glossary") {
    searchTab = initialTab;
  }
  els.searchModal.hidden = false;
  const hasActiveBook = Boolean(state.activeBookId) && ["overview", "chapter", "updates", "glossary"].includes(document.body.dataset.view);
  els.searchScopeCurrent.hidden = !hasActiveBook;
  if (!hasActiveBook && searchScope === "current") {
    searchScope = "all";
    syncScopePills();
  }

  updateSearchTabsUi();
  els.searchInput.focus();

  const tasks = [];
  if (!state.globalSearch) {
    tasks.push(
      fetchJson("./data/global-search.json").then((data) => {
        state.globalSearch = data;
      })
    );
  }
  if (!state.sharedGlossary) {
    tasks.push(getSharedGlossary().catch(() => null));
  }
  if (tasks.length) {
    els.searchResults.innerHTML = `<p class="search-hint">Đang nạp chỉ mục tìm kiếm &amp; từ điển...</p>`;
    await Promise.all(tasks);
  }

  const countBadge = document.getElementById("search-glossary-count");
  if (countBadge && state.sharedGlossary?.terms) {
    countBadge.textContent = String(state.sharedGlossary.terms.length);
  }

  if (searchTab === "glossary") {
    renderGlossaryTab(els.searchInput.value);
  } else {
    runSearch(els.searchInput.value);
  }
}

function syncScopePills() {
  document.querySelectorAll("[data-search-scope]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.searchScope === searchScope);
  });
}

function renderGlossaryTab(rawQuery) {
  const glossaryBar = document.getElementById("search-glossary-controls");
  const sg = state.sharedGlossary;
  if (!sg || !Array.isArray(sg.terms)) {
    els.searchResults.innerHTML = `<p class="search-hint">Không thể nạp Từ điển Khái niệm Chung.</p>`;
    return;
  }

  const terms = sg.terms;
  const knownSet = getKnownTermIds();
  const knownInDict = terms.filter((t) => knownSet.has(String(t.id))).length;
  const categories = sg.categories?.length
    ? sg.categories
    : [...new Set(terms.map((t) => t.category).filter(Boolean))];

  if (glossaryBar) {
    glossaryBar.innerHTML = [
      `<button type="button" class="scope-pill ${glossaryCat === "all" ? "active" : ""}" data-sg-cat="all">Tất cả (${terms.length})</button>`,
      `<button type="button" class="scope-pill ${glossaryCat === "known" ? "active" : ""}" data-sg-cat="known">Đã biết (${knownInDict})</button>`,
      ...categories.map(
        (cat) => `<button type="button" class="scope-pill ${glossaryCat === cat ? "active" : ""}" data-sg-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
      ),
    ].join("");

    glossaryBar.querySelectorAll("[data-sg-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        glossaryCat = btn.dataset.sgCat;
        renderGlossaryTab(els.searchInput.value);
      });
    });
  }

  const q = rawQuery.trim().toLowerCase();
  const filtered = terms.filter((t) => {
    const isKnown = knownSet.has(String(t.id));
    if (glossaryCat === "known" && !isKnown) return false;
    if (glossaryCat !== "all" && glossaryCat !== "known" && t.category !== glossaryCat) return false;
    if (!q) return true;
    const hay = `${t.term} ${t.en || ""} ${(t.aliases || []).join(" ")} ${t.category || ""} ${t.summary || ""} ${t.analogy || ""}`.toLowerCase();
    return hay.includes(q);
  });

  if (!filtered.length) {
    els.searchResults.innerHTML = glossaryCat === "known"
      ? `<p class="search-hint">Bạn chưa đánh dấu khái niệm nào là đã biết. Nhấn <strong>✓ Đánh dấu đã biết</strong> khi đọc để ẩn gạch chân.</p>`
      : `<p class="search-hint">Không tìm thấy khái niệm khớp “${escapeHtml(rawQuery)}”.</p>`;
    return;
  }

  const visible = filtered.slice(0, 60);
  els.searchResults.innerHTML = visible
    .map((t) => {
      const isKnown = knownSet.has(String(t.id));
      const sa = t.seeAlso;
      const saHtml = sa?.book && sa?.chapter
        ? `<a href="#/book/${escapeHtml(sa.book)}/chapter/${escapeHtml(sa.chapter)}" class="backlink-pill" data-sg-jump>Đọc sâu: ${escapeHtml(sa.label || `${sa.book} Ch.${sa.chapter}`)} →</a>`
        : "";
      const backlinks = (t.backlinks || []).slice(0, 3)
        .map((b) => `<a href="#/book/${escapeHtml(b.bookId)}/chapter/${escapeHtml(b.chapters?.[0]?.id || "01")}" class="backlink-pill" data-sg-jump>${escapeHtml(b.bookTitle.slice(0, 24))}</a>`)
        .join(" ");

      return `
        <article class="gd-term-card" data-sg-term-id="${escapeHtml(t.id)}">
          <div class="sg-card-head">
            <span class="glossary-en">${escapeHtml(t.en || "")}</span>
            <span class="mini-tag">${escapeHtml(t.category || "Khái niệm")}</span>
          </div>
          <h4>${escapeHtml(t.term || "")}</h4>
          <p class="gd-term-summary">${escapeHtml(t.summary || "")}</p>
          ${t.analogy ? `<div class="glossary-analogy"><strong>Hình dung:</strong> ${escapeHtml(t.analogy)}</div>` : ""}
          <div class="sg-card-actions">
            <div class="gd-term-chs">${saHtml}${backlinks}</div>
            <button type="button" class="term-known-btn ${isKnown ? "is-known" : ""}" data-sg-known-toggle="${escapeHtml(t.id)}">
              ${isKnown ? "↺ Bỏ đã biết" : "✓ Đánh dấu đã biết"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  els.searchResults.querySelectorAll("[data-sg-jump]").forEach((a) => {
    a.addEventListener("click", () => {
      els.searchModal.hidden = true;
    });
  });

  els.searchResults.querySelectorAll("[data-sg-known-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleTermKnown(btn.dataset.sgKnownToggle);
      renderGlossaryTab(els.searchInput.value);
    });
  });
}

export function runSearch(rawQuery) {
  if (searchTab === "glossary") {
    renderGlossaryTab(rawQuery);
    return;
  }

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
      if (gBook && document.body.dataset.view === "chapter" && gBook === state.activeBookId) {
        e.preventDefault();
        openGlossaryDrawer({ bookId: gBook, termId: gTerm, scope: "book" });
      }
    });
  });
}

export function initSearchUi() {
  els.searchOpenBtn?.addEventListener("click", () => openSearch());
  els.searchInput?.addEventListener("input", (e) => runSearch(e.target.value));
  document.querySelectorAll("[data-close-search]").forEach((el) => {
    el.addEventListener("click", () => { els.searchModal.hidden = true; });
  });
  document.querySelectorAll("[data-search-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      searchTab = btn.dataset.searchTab;
      updateSearchTabsUi();
      runSearch(els.searchInput.value);
    });
  });
  document.querySelectorAll("[data-search-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      searchScope = btn.dataset.searchScope;
      syncScopePills();
      runSearch(els.searchInput.value);
    });
  });
  window.addEventListener("td:known-terms-changed", () => {
    if (!els.searchModal?.hidden && searchTab === "glossary") {
      renderGlossaryTab(els.searchInput.value);
    }
  });
}
