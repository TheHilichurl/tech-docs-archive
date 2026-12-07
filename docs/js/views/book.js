import {
  ICONS,
  LEVEL_LABELS,
  STATUS_META,
  STORAGE_KEYS,
  TYPE_LABELS,
  cleanChapterTitle,
  els,
  escapeHtml,
  estimateMinutes,
  fetchJson,
  getManifest,
  getSharedGlossary,
  posKey,
  state,
  updateActiveNav,
} from "../state.js";

function isPrerequisiteCompleted(prereq) {
  if (!prereq?.book) return false;
  const readSet = new Set(state.readChapters);
  let posMap = { ...state.readingPositions };
  let lastReadMap = {};
  try {
    const rawRead = JSON.parse(localStorage.getItem(STORAGE_KEYS.readChapters) || "[]");
    if (Array.isArray(rawRead)) rawRead.forEach((k) => readSet.add(String(k)));
  } catch {}
  try {
    const rawPos = JSON.parse(localStorage.getItem(STORAGE_KEYS.positions) || "{}");
    if (rawPos && typeof rawPos === "object") posMap = { ...posMap, ...rawPos };
  } catch {}
  try {
    const rawLast = JSON.parse(localStorage.getItem("techdocs_last_read") || "{}");
    if (rawLast && typeof rawLast === "object") lastReadMap = rawLast;
  } catch {}

  const chs = Array.isArray(prereq.chapters) && prereq.chapters.length ? prereq.chapters : ["01"];
  return chs.every((cid) => {
    const cStr = String(cid);
    const k = posKey(prereq.book, cStr);
    if (readSet.has(k)) return true;
    if ((posMap[k]?.pct || 0) >= 80) return true;
    const lastBook = lastReadMap[prereq.book];
    return Boolean(lastBook && String(lastBook.chapterId) === cStr && (lastBook.pct || 0) >= 80);
  });
}

export async function renderSidebar(bookId) {
  const manifest = await getManifest(bookId);
  const total = manifest.chapters.length;
  const readCount = manifest.chapters.filter((c) => state.readChapters.has(posKey(bookId, c.id))).length;
  const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;

  const groups = new Map();
  for (const ch of manifest.chapters) {
    if (!groups.has(ch.part)) groups.set(ch.part, []);
    groups.get(ch.part).push(ch);
  }

  let html = `
    <div class="mobile-nav-links">
      <a href="#/library" class="chapter-nav-item">${ICONS.library}<span>Tủ sách Thư viện</span></a>
      <a href="#/book/${bookId}/overview" class="chapter-nav-item">${ICONS.book}<span>Tổng quan tài liệu</span></a>
      ${manifest.hasUpdates ? `<a href="#/book/${bookId}/updates" class="chapter-nav-item">${ICONS.shield}<span>Đối chiếu 2026</span></a>` : ""}
      ${manifest.hasGlossary ? `<a href="#/book/${bookId}/glossary" class="chapter-nav-item">${ICONS.glossary}<span>Từ điển sách (${manifest.glossaryCount || ""})</span></a>` : ""}
    </div>
    <a href="#/library" class="sidebar-doc-switcher">
      <span>← Tủ sách (${state.catalog.totalBooks})</span>
      <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent);">${TYPE_LABELS[manifest.type] || "Book"}</span>
    </a>
    <div class="sidebar-progress-box">
      <div class="sidebar-progress-head">
        <span>Tiến độ đọc</span>
        <strong>${readCount}/${total} (${pct}%)</strong>
      </div>
      <div class="sidebar-progress-track">
        <div class="sidebar-progress-fill" style="width:${pct}%"></div>
      </div>
    </div>
  `;

  for (const [partName, chapters] of groups.entries()) {
    const shortPart = partName.replace(/^Phần\s+(\d+)\s*:\s*/i, "P$1 · ");
    html += `<details class="sidebar-group" open><summary>${escapeHtml(shortPart)}</summary><div class="sidebar-group-list">`;
    for (const ch of chapters) {
      const key = posKey(bookId, ch.id);
      const pos = state.readingPositions[key];
      let statusTag = `<span data-ch-status></span>`;
      if (state.readChapters.has(key)) {
        statusTag = `<span data-ch-status class="ch-read-dot" title="Đã hoàn thành"></span>`;
      } else if (pos && pos.pct > 2) {
        statusTag = `<span data-ch-status class="ch-pct-pill" title="Đang đọc dở">${pos.pct}%</span>`;
      }
      html += `
        <a href="#/book/${bookId}/chapter/${ch.id}" class="chapter-nav-item" data-chapter="${ch.id}">
          <span class="ch-num">${escapeHtml(ch.id)}</span>
          <span class="ch-title-short">${escapeHtml(cleanChapterTitle(ch.title))}</span>
          ${statusTag}
        </a>
      `;
    }
    html += `</div></details>`;
  }
  els.sidebarNav.innerHTML = html;
}

export async function renderBookOverview(bookId) {
  const m = await getManifest(bookId);
  await renderSidebar(bookId);
  updateActiveNav("overview", bookId);
  els.tocPanel.innerHTML = "";

  let lastResume = null;
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
    if (r && r.bookId === bookId) lastResume = r;
  } catch {}

  const firstCh = m.chapters[0]?.id || "01";
  let continueHref = `#/book/${bookId}/chapter/${firstCh}`;
  let continueLabel = `Bắt đầu đọc: ${m.chapters[0]?.shortLabel || "Ch.01"}`;
  if (lastResume) {
    continueHref = `#/book/${bookId}/chapter/${lastResume.chapterId}?block=${escapeHtml(lastResume.blockId ?? 0)}`;
    continueLabel = `Đọc tiếp ${lastResume.chapterLabel} (${lastResume.pct}%)`;
  }

  const groups = new Map();
  for (const ch of m.chapters) {
    if (!groups.has(ch.part)) groups.set(ch.part, []);
    groups.get(ch.part).push(ch);
  }

  let roadmapSections = "";
  for (const [partName, chapters] of groups.entries()) {
    const cardsHtml = chapters.map((ch) => {
      const st = STATUS_META[ch.status2026] || STATUS_META.evolved;
      const mins = estimateMinutes(ch.wordCount);
      const key = posKey(bookId, ch.id);
      const pos = state.readingPositions[key];
      const progInfo = state.readChapters.has(key)
        ? " · Đã xong"
        : (pos && pos.pct > 2 ? ` · Dừng ở ${pos.pct}%` : "");
      return `
        <a href="#/book/${bookId}/chapter/${ch.id}" class="chapter-card">
          <div>
            <div class="chapter-card-top">
              <span class="chapter-card-code">${escapeHtml(ch.shortLabel)}${progInfo}</span>
              <span class="chapter-card-time">~${mins} phút đọc</span>
            </div>
            <h3>${escapeHtml(cleanChapterTitle(ch.title))}</h3>
            <p class="chapter-card-en">${escapeHtml(ch.titleEn)}</p>
          </div>
          <div class="chapter-card-foot">
            <span class="status-badge ${st.cls}"><span class="status-dot"></span>${st.label}</span>
            <span class="chapter-card-counts">${ch.conceptCount} giải phẫu · ${ch.modernCount} phân tích 2026</span>
          </div>
        </a>
      `;
    }).join("");

    roadmapSections += `
      <section class="part-section">
        <div class="part-section-header">
          <h2>${escapeHtml(partName)}</h2>
          <span>${escapeHtml(m.partDescriptions?.[partName] || "")}</span>
        </div>
        <div class="roadmap-grid ${chapters.length === 1 ? "single-item" : ""}">${cardsHtml}</div>
      </section>
    `;
  }

  const partSummaries = [...groups.entries()].map(([pName, chs]) => {
    const first = chs[0]?.shortLabel || "";
    const last = chs[chs.length - 1]?.shortLabel || "";
    const range = first === last ? first : `${first}–${last}`;
    return `
      <a href="#/book/${bookId}/chapter/${chs[0].id}" class="stack-layer">
        <div>
          <div class="stack-layer-title">${escapeHtml(pName)}</div>
          <div class="stack-layer-sub">${escapeHtml(m.partDescriptions?.[pName] || `${chs.length} chương`)}</div>
        </div>
        <span class="stack-layer-tag">${escapeHtml(range)}</span>
      </a>
    `;
  }).join("");

  const prereqs = Array.isArray(m.prerequisites) ? m.prerequisites : [];
  let prereqBoxHtml = "";
  if (prereqs.length > 0) {
    const cardsHtml = prereqs.map((p) => {
      const isReq = p.priority === "required";
      const priorityLabel = isReq ? "Bắt buộc" : "Nên biết";
      const chList = Array.isArray(p.chapters) && p.chapters.length ? p.chapters : ["00"];
      const chHint = chList.length === 1 ? `Ch.${chList[0]}` : `Ch.${chList.join(", ")}`;
      if (p.book) {
        const done = isPrerequisiteCompleted(p);
        const statusHtml = done
          ? `<span class="prereq-status is-done">✓ Đã qua</span>`
          : `<span class="prereq-ch-hint">${escapeHtml(chHint)} →</span>`;
        return `
          <a href="#/book/${escapeHtml(p.book)}/chapter/${escapeHtml(chList[0])}" class="prereq-card is-linked ${done ? "is-done" : ""}" data-prereq-book="${escapeHtml(p.book)}">
            <div class="prereq-card-top">
              <span class="prereq-priority ${isReq ? "is-required" : "is-recommended"}">${priorityLabel}</span>
              ${statusHtml}
            </div>
            <strong class="prereq-label">${escapeHtml(p.label || p.book)}</strong>
            <p class="prereq-reason">${escapeHtml(p.reason || "")}</p>
          </a>
        `;
      }
      return `
        <div class="prereq-card is-pending" data-prereq-pending="${escapeHtml(p.pendingBook || "")}">
          <div class="prereq-card-top">
            <span class="prereq-priority ${isReq ? "is-required" : "is-recommended"}">${priorityLabel}</span>
            <span class="prereq-status is-pending">Sắp bổ sung</span>
          </div>
          <strong class="prereq-label">${escapeHtml(p.label || p.pendingBook || "")}</strong>
          <p class="prereq-reason">${escapeHtml(p.reason || "")}</p>
        </div>
      `;
    }).join("");

    prereqBoxHtml = `
      <div class="prereq-box" id="book-prereq-box">
        <div class="prereq-head">
          <span class="prereq-title">Trước khi đọc cuốn này</span>
          <span class="prereq-sub">${prereqs.length} kiến thức tiền đề</span>
        </div>
        <div class="prereq-list">${cardsHtml}</div>
      </div>
    `;
  }

  const levelBadge = m.level && LEVEL_LABELS[m.level] ? ` · Cấp độ: ${LEVEL_LABELS[m.level]}` : "";

  els.main.innerHTML = `
    <div class="view-container">
      <section class="hero-grid">
        <div class="hero-content">
          <div class="hero-badge"><span class="hero-badge-dot"></span>${escapeHtml(m.author)} · ${m.publishedYear || ""} → ĐỐI CHIẾU 2026${escapeHtml(levelBadge)}</div>
          <h1>${escapeHtml(m.title)}</h1>
          <p class="hero-lead">${escapeHtml(m.summary)}</p>
          <div class="card-tags">${(m.tags || []).map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join("")}</div>
          ${prereqBoxHtml}
          <div class="hero-actions">
            <a href="${escapeHtml(continueHref)}" class="btn-primary">${escapeHtml(continueLabel)} →</a>
            ${m.hasUpdates ? `<a href="#/book/${bookId}/updates" class="btn-secondary">${ICONS.shield} Báo cáo 2026</a>` : ""}
            ${m.hasGlossary ? `<a href="#/book/${bookId}/glossary" class="btn-secondary">${ICONS.glossary} Từ điển sách (${m.glossaryCount || ""})</a>` : ""}
          </div>
        </div>

        <div class="hero-stack-card">
          <div class="stack-card-head">
            <span>Cấu trúc Tài liệu</span>
            <span>${m.pages ? m.pages + " Trang" : m.chapters.length + " Chương"}</span>
          </div>
          ${partSummaries}
        </div>
      </section>

      <section class="stats-grid">
        <div class="stat-card">
          <div class="stat-top"><span>Khối lượng biên soạn</span><span class="stat-icon">${ICONS.book}</span></div>
          <div class="stat-value">${m.totalWords.toLocaleString("vi-VN")}</div>
          <div class="stat-label">Từ tiếng Việt · ${m.chapters.length} chương</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Giải phẫu cơ chế</span><span class="stat-icon">${ICONS.cpu}</span></div>
          <div class="stat-value">${m.totalConcepts}</div>
          <div class="stat-label">Khối làm rõ khái niệm tầng thấp</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Đối chiếu 2026</span><span class="stat-icon">${ICONS.shield}</span></div>
          <div class="stat-value">${m.totalModern}</div>
          <div class="stat-label">Đánh giá tách biệt nguyên tác</div>
        </div>
        <div class="stat-card">
          <div class="stat-top"><span>Hình minh họa WebP</span><span class="stat-icon">${ICONS.list}</span></div>
          <div class="stat-value">${m.totalFigures}</div>
          <div class="stat-label">Tối ưu nhẹ cho 6 theme</div>
        </div>
      </section>

      ${roadmapSections}

      <footer class="site-footer">
        <span><a href="#/library">← Quay về Tủ sách</a> · Nguyên tác: <em>${escapeHtml(m.titleEn || m.title)}</em></span>
        <span>${m.sourceUrl ? `<a href="${escapeHtml(m.sourceUrl)}" target="_blank" rel="noopener">Nguồn gốc tài liệu ↗</a>` : ""}</span>
      </footer>
    </div>
  `;
  window.scrollTo({ top: 0, behavior: "instant" });
}

export async function renderBookUpdates(bookId) {
  await renderSidebar(bookId);
  updateActiveNav("updates", bookId);
  els.tocPanel.innerHTML = "";

  if (!state.updatesCache.has(bookId)) {
    state.updatesCache.set(bookId, await fetchJson(`./data/books/${bookId}/updates.json`));
  }
  const d = state.updatesCache.get(bookId);

  const pillarsHtml = d.pillars.map((p) => {
    const st = STATUS_META[p.status] || STATUS_META.evolved;
    return `
      <article class="pillar-card" id="pillar-${escapeHtml(p.id)}" data-status="${escapeHtml(p.status)}">
        <div class="pillar-head">
          <h2>${escapeHtml(p.title)}</h2>
          <span class="status-badge ${st.cls}"><span class="status-dot"></span>${escapeHtml(p.statusLabel || st.label)}</span>
        </div>
        <div class="pillar-compare">
          <div class="compare-col">
            <h4>Nội dung trong nguyên tác</h4>
            <p style="margin:0;">${escapeHtml(p.originalText)}</p>
          </div>
          <div class="compare-col">
            <h4>Thực tế Kỹ thuật năm 2026</h4>
            <p style="margin:0;">${escapeHtml(p.reality2026)}</p>
          </div>
        </div>
        <div class="pillar-verdict">
          <strong>Đánh giá khách quan:</strong> ${escapeHtml(p.verdict)}
        </div>
      </article>
    `;
  }).join("");

  const matrixRows = d.chapterMatrix.map((row) => {
    const st = STATUS_META[row.status2026] || STATUS_META.evolved;
    return `
      <tr data-status="${escapeHtml(row.status2026)}">
        <td><a href="#/book/${bookId}/chapter/${escapeHtml(row.ch)}"><strong>${escapeHtml(row.ch === "00" ? "Mở đầu" : "Ch." + row.ch)}</strong></a></td>
        <td>${escapeHtml(row.title)}</td>
        <td>${escapeHtml(row.originalTopic)}</td>
        <td><span class="status-badge ${st.cls}"><span class="status-dot"></span>${st.label}</span></td>
        <td>${escapeHtml(row.modern2026)}</td>
      </tr>
    `;
  }).join("");

  els.main.innerHTML = `
    <div class="view-container">
      <header class="chapter-header">
        <div class="chapter-eyebrow">KIỂM ĐỊNH KỸ THUẬT · PHÂN TÍCH ĐỐI CHIẾU 2026</div>
        <h1>${escapeHtml(d.title)}</h1>
        <p class="chapter-subtitle-en">${escapeHtml(d.subtitle)}</p>
      </header>

      <div class="filter-bar">
        <button class="btn-sm active" data-status-filter="all">Tất cả (${d.pillars.length} trụ cột)</button>
        <button class="btn-sm" data-status-filter="valid">Còn nguyên giá trị</button>
        <button class="btn-sm" data-status-filter="evolved">Tiến hóa / Cập nhật 2026</button>
        <button class="btn-sm" data-status-filter="obsolete">Lỗi thời trước chuẩn 2026</button>
      </div>

      <div id="pillars-list">${pillarsHtml}</div>

      <h2 style="font-family:var(--font-heading);margin:32px 0 14px;">Ma trận Đối chiếu Toàn bộ Chương</h2>
      <div class="table-scroll chapter-body">
        <table>
          <thead>
            <tr>
              <th>Chương</th>
              <th>Chủ đề</th>
              <th>Nguyên tác</th>
              <th>Mức độ 2026</th>
              <th>Thực tế &amp; Thay thế 2026</th>
            </tr>
          </thead>
          <tbody>${matrixRows}</tbody>
        </table>
      </div>
    </div>
  `;

  document.querySelectorAll("[data-status-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.statusFilter;
      document.querySelectorAll("[data-status-filter]").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#pillars-list .pillar-card").forEach((card) => {
        card.style.display = (val === "all" || card.dataset.status === val) ? "" : "none";
      });
    });
  });
  window.scrollTo({ top: 0, behavior: "instant" });
}

export async function renderBookGlossary(bookId, initialQuery = "") {
  const m = await getManifest(bookId);
  await renderSidebar(bookId);
  updateActiveNav("glossary", bookId);
  els.tocPanel.innerHTML = "";

  if (!state.glossaryCache.has(bookId)) {
    state.glossaryCache.set(bookId, await fetchJson(`./data/books/${bookId}/glossary.json`));
  }
  const g = state.glossaryCache.get(bookId);

  const catButtons = [`<button class="btn-sm active" data-cat="all">Tất cả (${g.terms.length})</button>`]
    .concat((g.categories || []).map((c) => `<button class="btn-sm" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
    .join("");

  els.main.innerHTML = `
    <div class="view-container">
      <header class="chapter-header">
        <div class="chapter-eyebrow">TỪ ĐIỂN RIÊNG THEO TÀI LIỆU · ${g.terms.length} KHÁI NIỆM CHUYÊN BIỆT</div>
        <h1>Từ điển Thuật ngữ: ${escapeHtml(m.title)}</h1>
        <p class="chapter-subtitle-en">Các khái niệm, thanh ghi, cơ chế và thuật ngữ kỹ thuật bám sát đúng ngữ cảnh của cuốn tài liệu này — khi đang đọc chương bất kỳ, bạn cũng có thể nhấn vào thuật ngữ gạch chân, bôi đen → <strong>Tra từ</strong> hoặc nhấn phím <strong>G</strong> để tra ngay tại chỗ.</p>
      </header>

      <input id="glossary-filter-input" class="glossary-search" type="search" value="${escapeHtml(initialQuery)}" placeholder="Lọc thuật ngữ theo tên tiếng Việt, tiếng Anh, viết tắt hoặc giải thích..." />
      <div class="filter-bar" id="glossary-cats">${catButtons}</div>
      <div class="glossary-grid" id="glossary-grid"></div>
    </div>
  `;

  let activeCat = "all";
  let query = initialQuery;
  const grid = document.getElementById("glossary-grid");

  function paintTerms() {
    const q = query.trim().toLowerCase();
    const filtered = g.terms.filter((t) => {
      const matchCat = activeCat === "all" || t.category === activeCat;
      const matchQ = !q || `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")} ${t.summary} ${t.deepDive}`.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
    grid.innerHTML = filtered.map((t) => {
      const st = STATUS_META[t.status2026] || STATUS_META.valid;
      const chLinks = (t.chapters || []).map((c) => `<a href="#/book/${bookId}/chapter/${c}" class="backlink-pill">Ch.${c}</a>`).join(" ");
      return `
        <article class="glossary-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <span class="glossary-en">${escapeHtml(t.en)}</span>
            <span class="status-badge ${st.cls}" style="font-size:10.5px;"><span class="status-dot"></span>${escapeHtml(t.category)}</span>
          </div>
          <h3>${escapeHtml(t.term)}</h3>
          <p><strong>Tóm tắt:</strong> ${escapeHtml(t.summary)}</p>
          <p>${escapeHtml(t.deepDive)}</p>
          <div class="backlinks-box">
            <div class="backlink-book-row"><span class="backlinks-label">Xuất hiện:</span> ${chLinks}</div>
          </div>
        </article>
      `;
    }).join("") || `<p style="color:var(--text-secondary);">Không tìm thấy thuật ngữ phù hợp.</p>`;
  }

  document.getElementById("glossary-filter-input").addEventListener("input", (e) => { query = e.target.value; paintTerms(); });
  document.querySelectorAll("#glossary-cats .btn-sm").forEach((b) => {
    b.addEventListener("click", () => {
      activeCat = b.dataset.cat;
      document.querySelectorAll("#glossary-cats .btn-sm").forEach((x) => x.classList.toggle("active", x === b));
      paintTerms();
    });
  });

  paintTerms();
  window.scrollTo({ top: 0, behavior: "instant" });
}

export async function renderSharedGlossary(initialQuery = "") {
  updateActiveNav("terms", null);
  els.tocPanel.innerHTML = "";
  const sg = await getSharedGlossary();

  const catButtons = [`<button class="btn-sm active" data-sg-cat="all">Tất cả (${sg.terms.length})</button>`]
    .concat((sg.categories || []).map((c) => `<button class="btn-sm" data-sg-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
    .join("");

  els.main.innerHTML = `
    <div class="view-container">
      <header class="chapter-header">
        <div class="chapter-eyebrow">SHARED GLOSSARY · ${sg.terms.length} KHÁI NIỆM LIÊN NGÀNH · TỰ ĐỘNG GẮN BACKLINKS</div>
        <h1>${escapeHtml(sg.title)}</h1>
        <p class="chapter-subtitle-en">${escapeHtml(sg.subtitle)}</p>
      </header>

      <input id="sg-filter-input" class="glossary-search" type="search" value="${escapeHtml(initialQuery)}" placeholder="Tìm thuật ngữ (x86-64 ABI, FlashAttention, LoRA, ASLR, SIGTERM, OpenTelemetry...)" />
      <div class="filter-bar" id="sg-cats">${catButtons}</div>
      <div class="glossary-grid" id="sg-grid"></div>
    </div>
  `;

  let activeCat = "all";
  let query = initialQuery;
  const grid = document.getElementById("sg-grid");

  function paint() {
    const q = query.trim().toLowerCase();
    const filtered = sg.terms.filter((t) => {
      const matchCat = activeCat === "all" || t.category === activeCat;
      const matchQ = !q || `${t.term} ${t.en} ${(t.aliases || []).join(" ")} ${(t.tags || []).join(" ")} ${t.summary} ${t.deepDive}`.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    grid.innerHTML = filtered.map((t) => {
      const bl = t.backlinks || [];
      const backlinksHtml = bl.length
        ? bl.map((b) => `
            <div class="backlink-book-row">
              <span class="backlink-book-name">${escapeHtml(b.bookTitle.length > 38 ? b.bookTitle.slice(0, 38) + "…" : b.bookTitle)}:</span>
              ${b.chapters.slice(0, 5).map((ch) => `<a href="#/book/${escapeHtml(b.bookId)}/chapter/${escapeHtml(ch.id)}" class="backlink-pill" title="${escapeHtml(ch.title)}">${escapeHtml(ch.shortLabel)}</a>`).join("")}
              ${b.chapters.length > 5 ? `<span style="font-size:11px;color:var(--text-muted);">+${b.chapters.length - 5}</span>` : ""}
            </div>
          `).join("")
        : `<span style="font-size:12px;color:var(--text-muted);">Chưa có liên kết trực tiếp trong chương hiện tại.</span>`;

      return `
        <article class="glossary-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
            <span class="glossary-en">${escapeHtml(t.en)}</span>
            <span class="mini-tag">${escapeHtml(t.category)}</span>
          </div>
          <h3>${escapeHtml(t.term)}</h3>
          <p><strong>Khái niệm:</strong> ${escapeHtml(t.summary)}</p>
          <p>${escapeHtml(t.deepDive)}</p>
          <div class="card-tags" style="margin:2px 0 0;">${(t.tags || []).map((tg) => `<span class="mini-tag">${escapeHtml(tg)}</span>`).join("")}</div>
          <div class="backlinks-box">
            <span class="backlinks-label">Liên kết ngược trong thư viện (${bl.length} tài liệu)</span>
            ${backlinksHtml}
          </div>
        </article>
      `;
    }).join("") || `<p style="color:var(--text-secondary);">Không tìm thấy thuật ngữ phù hợp.</p>`;
  }

  document.getElementById("sg-filter-input").addEventListener("input", (e) => { query = e.target.value; paint(); });
  document.querySelectorAll("#sg-cats .btn-sm").forEach((b) => {
    b.addEventListener("click", () => {
      activeCat = b.dataset.sgCat;
      document.querySelectorAll("#sg-cats .btn-sm").forEach((x) => x.classList.toggle("active", x === b));
      paint();
    });
  });

  paint();
  window.scrollTo({ top: 0, behavior: "instant" });
}
