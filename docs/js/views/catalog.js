import {
  ICONS,
  STORAGE_KEYS,
  TYPE_LABELS,
  els,
  escapeHtml,
  state,
  updateActiveNav,
} from "../state.js";

const PRIMARY_TAGS = [
  "#assembly",
  "#reverse-engineering",
  "#cybersecurity",
  "#exploitation",
  "#os-internals",
  "#machine-learning",
  "#ai-llm",
  "#operations",
  "#low-level",
  "#systems",
  "#web-sec",
  "#math",
  "#language-docs",
  "#native",
  "#vm-jit",
  "#scripting",
  "#concurrency",
  "#functional",
  "#gpu-hardware",
];

let showAllTags = false;

function paintCatalogCards() {
  const c = state.catalog;
  const f = state.catalogFilter;
  const q = f.query.trim().toLowerCase();

  const filtered = c.books.filter((b) => {
    if (f.type !== "all" && b.type !== f.type) return false;
    if (f.tags.size > 0) {
      const btags = new Set(b.tags || []);
      for (const t of f.tags) {
        if (!btags.has(t)) return false;
      }
    }
    if (q) {
      const hay = `${b.title} ${b.titleEn} ${b.author} ${b.summary} ${(b.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const grid = document.getElementById("catalog-shelf-grid");
  const counter = document.getElementById("catalog-match-count");
  if (counter) counter.textContent = `Hiển thị ${filtered.length}/${c.books.length} tài liệu đã biên soạn`;

  if (!grid) return;
  if (!filtered.length) {
    grid.innerHTML = `<div class="stat-card" style="grid-column:1/-1;text-align:center;padding:30px;">
      <p style="margin:0 0 10px;color:var(--text-secondary);">Không có tài liệu nào khớp đồng thời với bộ lọc hiện tại.</p>
      <button type="button" class="btn-sm active" id="reset-catalog-filters">Đặt lại bộ lọc</button>
    </div>`;
    document.getElementById("reset-catalog-filters")?.addEventListener("click", () => {
      state.catalogFilter.type = "all";
      state.catalogFilter.tags.clear();
      state.catalogFilter.query = "";
      renderCatalog();
    });
    return;
  }

  grid.innerHTML = filtered.map((book) => {
    const readCnt = [...state.readChapters].filter((k) => k.startsWith(`${book.id}::`)).length;
    const pct = book.chapterCount > 0 ? Math.round((readCnt / book.chapterCount) * 100) : 0;
    const typeLbl = TYPE_LABELS[book.type] || "Book";
    const tagsHtml = (book.tags || []).map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join("");

    return `
      <article class="doc-book-card">
        <div>
          <div class="doc-book-meta">
            <span class="doc-type-pill">${escapeHtml(typeLbl)} · ${book.publishedYear || ""}${book.analysisYear ? " → " + book.analysisYear : ""}</span>
            <span>${pct > 0 ? `Đã đọc ${pct}%` : `${book.chapterCount} chương`}</span>
          </div>
          <h2>${escapeHtml(book.title)}</h2>
          <p class="doc-book-en">${escapeHtml(book.titleEn || "")} · ${escapeHtml(book.author || "")}</p>
          <p class="doc-book-summary">${escapeHtml(book.summary || "")}</p>
          <div class="card-tags">${tagsHtml}</div>
        </div>
        <div>
          <div class="doc-book-stats">
            <span>${book.totalWords.toLocaleString("vi-VN")} từ</span>
            <span>${book.totalConcepts} giải phẫu</span>
            <span>${book.totalModern} đối chiếu 2026</span>
            ${book.glossaryCount ? `<span>${book.glossaryCount} thuật ngữ</span>` : ""}
            ${book.totalFigures ? `<span>${book.totalFigures} hình WebP</span>` : ""}
          </div>
          <div class="doc-book-actions">
            <a href="#/book/${book.id}/overview" class="btn-primary">Mở tài liệu →</a>
            <a href="#/book/${book.id}/chapter/${book.firstChapterId || "01"}" class="btn-secondary">Đọc ngay</a>
            ${book.hasGlossary ? `<a href="#/book/${book.id}/glossary" class="btn-secondary">Từ điển (${book.glossaryCount || ""})</a>` : ""}
          </div>
        </div>
      </article>
    `;
  }).join("");
}

export async function renderCatalog() {
  const c = state.catalog;
  updateActiveNav("library", null);
  els.tocPanel.innerHTML = "";

  let lastResume = null;
  try {
    lastResume = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
  } catch {}

  const dynamicTags = Object.keys(c.tagCounts || {}).filter((t) => !PRIMARY_TAGS.includes(t)).sort();
  const visibleTags = showAllTags ? [...PRIMARY_TAGS, ...dynamicTags] : PRIMARY_TAGS;
  const f = state.catalogFilter;

  const typeOrder = ["all", "book", "paper", "article", "language"];
  if (c.books.some((b) => b.type === "domain-guide")) {
    typeOrder.push("domain-guide");
  }
  const typeTabsHtml = typeOrder.map((tp) => {
    const cnt = tp === "all" ? c.books.length : c.books.filter((b) => b.type === tp).length;
    return `<button type="button" class="type-tab ${f.type === tp ? "active" : ""}" data-type-filter="${tp}">${TYPE_LABELS[tp]} (${cnt})</button>`;
  }).join("");

  const tagChipsHtml = visibleTags.map((tag) => {
    const cnt = c.tagCounts?.[tag] || 0;
    const isActive = f.tags.has(tag);
    return `<button type="button" class="tag-chip ${isActive ? "active" : ""}" data-tag-filter="${escapeHtml(tag)}">${escapeHtml(tag)} <span class="tag-cnt">${cnt}</span></button>`;
  }).join("");

  const queuedSources = (state.sources?.sources || []).filter((s) => s.status !== "done");
  const queueCardsHtml = queuedSources.map((s) => `
    <div class="queue-item">
      <div class="queue-item-top">
        <span>${escapeHtml(s.id)} · ${escapeHtml(TYPE_LABELS[s.type] || s.type || "Book")}</span>
        <span class="queue-status-pill">${s.status === "in_progress" ? "Đang biên soạn" : "Hàng đợi (queued)"}</span>
      </div>
      <strong>${escapeHtml(s.title)}</strong>
      <small>${escapeHtml(s.author || "")}</small>
      <div class="card-tags" style="margin:4px 0 0;">
        ${(s.tags || []).map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join("")}
      </div>
    </div>
  `).join("");

  els.main.innerHTML = `
    <div class="view-container">
      <section class="library-hero">
        <div class="library-kicker">${ICONS.library}<span>TECHDOCS ARCHIVE · THƯ VIỆN TRI THỨC KỸ THUẬT CÁ NHÂN</span></div>
        <h1>Kho Dịch thuật, Ngôn ngữ Lập trình &amp; Đối chiếu 2026</h1>
        <p>
          Nền tảng lưu trữ tập trung các cuốn sách chuyên khảo, bài báo khoa học kinh điển và bộ chuyên đề ngôn ngữ lập trình thực chiến bằng tiếng Việt chuẩn xác — tách biệt nguyên tác với giải phẫu cơ chế tầng thấp, phản biện kiến trúc và cập nhật năm 2026.
        </p>
        <div class="hero-actions">
          ${lastResume && lastResume.bookId ? `<a href="#/book/${escapeHtml(lastResume.bookId)}/chapter/${escapeHtml(lastResume.chapterId)}?block=${escapeHtml(lastResume.blockId ?? 0)}" class="btn-primary">Đọc tiếp: ${escapeHtml(lastResume.chapterLabel)} (${lastResume.pct}%) →</a>` : ""}
        </div>
      </section>

      <section class="stats-grid">
        <div class="stat-card">
          <div class="stat-top"><span>Tài liệu hoàn chỉnh</span><span class="stat-icon">${ICONS.library}</span></div>
          <div class="stat-value">${c.totalBooks}</div>
          <div class="stat-label">${c.totalChapters} chương trong content/books/</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Tổng từ biên soạn</span><span class="stat-icon">${ICONS.book}</span></div>
          <div class="stat-value">${c.totalWords.toLocaleString("vi-VN")}</div>
          <div class="stat-label">Dịch &amp; giải phẫu trọn vẹn chiều sâu</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Giải phẫu cơ chế</span><span class="stat-icon">${ICONS.cpu}</span></div>
          <div class="stat-value">${c.totalConcepts}</div>
          <div class="stat-label">Khối kiến thức tầng thấp &amp; runtime</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Đánh giá 2026</span><span class="stat-icon">${ICONS.shield}</span></div>
          <div class="stat-value">${c.totalModern}</div>
          <div class="stat-label">Đối chiếu chuẩn công nghệ hiện hành</div>
        </div>
      </section>

      <section class="catalog-controls" aria-label="Bộ lọc tủ sách">
        <div class="controls-row">
          <div class="type-tabs">${typeTabsHtml}</div>
          <input id="catalog-quick-search" class="catalog-quick-search" type="search" value="${escapeHtml(f.query)}" placeholder="Lọc nhanh theo tên sách, ngôn ngữ, tác giả, tag..." />
        </div>
        <div class="tag-cloud" id="catalog-tag-cloud">
          ${tagChipsHtml}
          ${dynamicTags.length ? `<button type="button" class="btn-sm" id="toggle-all-tags-btn">${showAllTags ? "Thu gọn Tag" : `+${dynamicTags.length} Tag ngôn ngữ`}</button>` : ""}
          ${f.tags.size > 0 ? `<button type="button" class="btn-sm active" id="clear-tags-btn">Xóa lọc tag</button>` : ""}
        </div>
        <div style="font-size:12px;color:var(--text-muted);font-family:var(--font-mono);" id="catalog-match-count"></div>
      </section>

      <div class="shelf-grid" id="catalog-shelf-grid"></div>

      ${queuedSources.length ? `
        <section class="queue-section">
          <div class="queue-section-head">
            <h2>Lộ trình Hàng đợi Mở rộng (sources.json)</h2>
            <span>${queuedSources.length} mục còn lại đang đợi hoàn tất</span>
          </div>
          <div class="queue-grid">${queueCardsHtml}</div>
        </section>
      ` : ""}

      <footer class="site-footer">
        <span>TechDocs Archive · 6 Theme (Warm Sepia / Swiss Clean / Tungsten / Titanium / Cobalt / Crimson)</span>
        <span>Phím tắt: <code>Ctrl+K</code> Tìm thư viện · <code>G</code> Từ điển sách đang đọc · <code>T</code> Đổi Theme · <code>B</code> Mark</span>
      </footer>
    </div>
  `;

  document.querySelectorAll("[data-type-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.catalogFilter.type = btn.dataset.typeFilter;
      document.querySelectorAll("[data-type-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      paintCatalogCards();
    });
  });

  document.querySelectorAll("[data-tag-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.tagFilter;
      if (state.catalogFilter.tags.has(t)) state.catalogFilter.tags.delete(t);
      else state.catalogFilter.tags.add(t);
      renderCatalog();
    });
  });

  document.getElementById("toggle-all-tags-btn")?.addEventListener("click", () => {
    showAllTags = !showAllTags;
    renderCatalog();
  });

  document.getElementById("clear-tags-btn")?.addEventListener("click", () => {
    state.catalogFilter.tags.clear();
    renderCatalog();
  });

  document.getElementById("catalog-quick-search")?.addEventListener("input", (e) => {
    state.catalogFilter.query = e.target.value;
    paintCatalogCards();
  });

  paintCatalogCards();
  window.scrollTo({ top: 0, behavior: "instant" });
}
