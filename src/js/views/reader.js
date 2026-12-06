import {
  ICONS,
  STATUS_META,
  STORAGE_KEYS,
  applyReaderPrefs,
  cleanChapterTitle,
  els,
  escapeHtml,
  estimateMinutes,
  fetchJson,
  getManifest,
  posKey,
  showToast,
  state,
  updateActiveNav,
} from "../state.js";
import {
  applyBlockMarkDecorations,
  getBlockSnippet,
  getNearestHeadingForBlock,
  getViewportBlock,
  toggleOrSaveMark,
} from "../marks.js";
import {
  annotateChapterGlossary,
  openGlossaryDrawer,
  toggleInlineTermsHighlighting,
} from "../glossary.js";
import { renderChapterLabs } from "../labs-engine.js";
import { onChapterRendered } from "../mobile-ux.js";
import { renderSidebar } from "./book.js";

export function updateSidebarProgressLabels() {
  const bookId = state.activeBookId;
  if (!bookId) return;
  document.querySelectorAll(".chapter-nav-item[data-chapter]").forEach((link) => {
    const cid = link.dataset.chapter;
    const statusEl = link.querySelector("[data-ch-status]");
    if (!statusEl) return;
    const key = posKey(bookId, cid);
    const pos = state.readingPositions[key];
    if (state.readChapters.has(key)) {
      statusEl.className = "ch-read-dot";
      statusEl.textContent = "";
    } else if (pos && pos.pct > 2) {
      statusEl.className = "ch-pct-pill";
      statusEl.textContent = `${pos.pct}%`;
    } else {
      statusEl.className = "";
      statusEl.textContent = "";
    }
  });
}

export async function persistCurrentScrollPosition() {
  if (document.body.dataset.view !== "chapter" || !state.currentChapterId || !state.activeBookId) return;
  const block = getViewportBlock();
  if (!block) return;

  const bookId = state.activeBookId;
  const chId = state.currentChapterId;
  const docH = document.documentElement.scrollHeight - window.innerHeight;
  const pct = docH > 0 ? Math.min(100, Math.max(0, Math.round((window.scrollY / docH) * 100))) : 0;
  const manifest = await getManifest(bookId);
  const chMeta = manifest.chapters.find((c) => c.id === chId);

  const posData = {
    bookId,
    bookTitle: manifest.title,
    chapterId: chId,
    chapterLabel: chMeta?.shortLabel || `Ch.${chId}`,
    chapterTitle: chMeta ? cleanChapterTitle(chMeta.title) : `Chương ${chId}`,
    blockId: String(block.dataset.blockId),
    pct,
    heading: getNearestHeadingForBlock(block),
    snippet: getBlockSnippet(block),
    updatedAt: Date.now(),
  };
  const key = posKey(bookId, chId);
  state.readingPositions[key] = posData;
  localStorage.setItem(STORAGE_KEYS.positions, JSON.stringify(state.readingPositions));
  localStorage.setItem(STORAGE_KEYS.lastResume, JSON.stringify(posData));

  if (pct >= 90 && !state.readChapters.has(key)) {
    state.readChapters.add(key);
    localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify([...state.readChapters]));
  }
  updateSidebarProgressLabels();
}

export function jumpToBlockId(blockId, smooth = true) {
  const el = document.querySelector(`.chapter-body [data-block-id="${blockId}"]`);
  if (!el) return;
  const y = el.getBoundingClientRect().top + window.scrollY - 84;
  window.scrollTo({ top: Math.max(0, y), behavior: smooth ? "smooth" : "instant" });
  el.classList.remove("resume-flash");
  void el.offsetWidth;
  el.classList.add("resume-flash");
}

function openFigureLightbox(figEl) {
  const img = figEl?.querySelector("img");
  const cap = figEl?.querySelector(".fig-caption-text")?.textContent || "";
  if (!img) return;
  els.lightboxImg.src = img.src;
  els.lightboxImg.alt = img.alt;
  els.lightboxCaption.textContent = cap;
  const isDiagram = figEl.classList.contains("is-diagram");
  const isRaw = figEl.classList.contains("raw-bg");
  els.lightboxWrap.className = "lightbox-img-wrap";
  if (isRaw) {
    els.lightboxWrap.classList.add("light-bg");
    els.lightboxBgToggle.textContent = "Theo giao diện";
  } else {
    if (isDiagram) els.lightboxWrap.classList.add("diagram-dark");
    els.lightboxBgToggle.textContent = "Đổi nền trắng gốc";
  }
  els.lightboxModal.hidden = false;
}

function bindChapterInteractions() {
  const bodyEl = document.querySelector(".chapter-body");
  if (bodyEl) {
    let bIdx = 0;
    for (const child of bodyEl.children) {
      // Sequential 0-based index guarantees 100% parity with migrated game-hacking-2016 bookmarks
      child.dataset.blockId = String(bIdx++);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "block-bm-btn";
      btn.title = "Mark / Bỏ Mark đoạn này";
      btn.setAttribute("aria-label", "Mark đoạn này");
      btn.innerHTML = ICONS.bookmark;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleOrSaveMark(child, { askNote: false });
      });
      if (child.classList.contains("code-wrapper")) {
        btn.classList.add("in-code-bar");
        let actions = child.querySelector(".code-bar-actions");
        if (!actions) {
          const bar = child.querySelector(".code-bar");
          const copyBtn = bar?.querySelector(".copy-code-btn");
          if (bar) {
            actions = document.createElement("div");
            actions.className = "code-bar-actions";
            if (copyBtn) {
              bar.replaceChild(actions, copyBtn);
              actions.appendChild(copyBtn);
            } else {
              bar.appendChild(actions);
            }
          }
        }
        if (actions) actions.insertBefore(btn, actions.firstChild);
        else child.insertBefore(btn, child.firstChild);
      } else {
        child.insertBefore(btn, child.firstChild);
      }
    }
    applyBlockMarkDecorations();
  }

  document.querySelectorAll("[data-scroll-to]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const el = document.getElementById(link.dataset.scrollTo);
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      }
    });
  });

  document.querySelectorAll(".copy-code-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const code = btn.closest(".code-wrapper")?.querySelector("pre")?.innerText || "";
      try {
        await navigator.clipboard.writeText(code);
        btn.classList.add("copied");
        btn.innerHTML = `${ICONS.check}<span>Đã chép</span>`;
        setTimeout(() => {
          btn.classList.remove("copied");
          btn.innerHTML = `${ICONS.copy}<span>Sao chép</span>`;
        }, 1500);
      } catch {
        btn.textContent = "Lỗi chép";
      }
    });
  });

  document.querySelectorAll(".figure-img-frame, [data-zoom-fig]").forEach((el) => {
    el.addEventListener("click", () => openFigureLightbox(el.closest("figure")));
  });

  document.querySelectorAll("[data-toggle-fig-bg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const fig = btn.closest("figure");
      if (!fig) return;
      const isRaw = fig.classList.toggle("raw-bg");
      btn.textContent = isRaw ? "Theo giao diện" : "Nền gốc";
    });
  });

  if (state.tocObserver) state.tocObserver.disconnect();
  const headings = document.querySelectorAll(".chapter-body h2[id], .chapter-body h3[id]");
  if (headings.length) {
    state.tocObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          document.querySelectorAll(".toc-panel .toc-link").forEach((a) => {
            a.classList.toggle("active", a.dataset.scrollTo === entry.target.id);
          });
        }
      }
    }, { rootMargin: "-80px 0px -70% 0px" });
    headings.forEach((h) => state.tocObserver.observe(h));
  }

  if (bodyEl && window.renderMathInElement) {
    window.renderMathInElement(bodyEl, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
      ],
      throwOnError: false,
    });
  }

  // Highlight per-book glossary terms inline AFTER KaTeX finishes so math spans stay untouched
  if (bodyEl && state.activeBookId && state.currentChapterId) {
    annotateChapterGlossary(bodyEl, state.activeBookId, state.currentChapterId);
  }
}

export async function renderChapter(bookId, chId, targetHashId = null, targetBlockId = null) {
  const manifest = await getManifest(bookId);
  const chMeta = manifest.chapters.find((c) => c.id === chId);
  if (!chMeta) {
    els.main.innerHTML = `<div class="view-container"><h1>Không tìm thấy chương ${escapeHtml(chId)}</h1><p><a href="#/book/${escapeHtml(bookId)}/overview">Quay về tổng quan tài liệu</a></p></div>`;
    return;
  }

  await renderSidebar(bookId);
  updateActiveNav("chapter", bookId, chId);

  els.main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Đang nạp ${escapeHtml(chMeta.title)}...</p></div>`;

  const cacheKey = posKey(bookId, chId);
  let data = state.chapterCache.get(cacheKey);
  if (!data) {
    data = await fetchJson(`./data/books/${bookId}/chapters/ch${chId}.json`);
    state.chapterCache.set(cacheKey, data);
  }

  const idx = manifest.chapters.findIndex((c) => c.id === chId);
  const prevCh = idx > 0 ? manifest.chapters[idx - 1] : null;
  const nextCh = idx < manifest.chapters.length - 1 ? manifest.chapters[idx + 1] : null;
  const st = STATUS_META[chMeta.status2026] || STATUS_META.evolved;
  const mins = estimateMinutes(data.wordCount);

  const savedPos = state.readingPositions[cacheKey];
  const showResumeBanner = targetBlockId === null && targetHashId === null && savedPos && savedPos.pct >= 4 && savedPos.pct < 96;
  const isCompleted = state.readChapters.has(cacheKey);

  const tocHtml = data.toc.map((t) =>
    `<a href="javascript:void(0)" class="toc-link level-${t.level}" data-scroll-to="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a>`
  ).join("");

  els.tocPanel.innerHTML = `
    <p class="toc-title">${ICONS.list}<span>Trên trang này</span></p>
    <nav class="toc-list">${tocHtml || '<span class="toc-link">Không có tiểu mục</span>'}</nav>
    <div class="toc-stats">
      <div class="toc-stat-row"><span>Thời lượng đọc</span><strong>~${mins} phút</strong></div>
      <div class="toc-stat-row"><span>Giải phẫu cơ chế</span><strong>${data.conceptCount}</strong></div>
      <div class="toc-stat-row"><span>Đối chiếu 2026</span><strong>${data.modernCount}</strong></div>
      <div class="toc-stat-row"><span>Số từ</span><strong>${data.wordCount.toLocaleString("vi-VN")}</strong></div>
    </div>
  `;

  els.main.innerHTML = `
    <article class="reader-container">
      <header class="chapter-header">
        <div class="chapter-eyebrow">
          <span>${escapeHtml(chMeta.part)}</span>
          <span>/</span>
          <span>${escapeHtml(chMeta.shortLabel)}</span>
          <span class="status-badge ${st.cls}"><span class="status-dot"></span>${st.label}</span>
        </div>
        <h1>${escapeHtml(chMeta.title)}</h1>
        <p class="chapter-subtitle-en">${chMeta.titleEn ? `Nguyên tác: ${escapeHtml(chMeta.titleEn)} · ` : ""}~${data.wordCount.toLocaleString("vi-VN")} từ · ~${mins} phút đọc</p>

        <div class="reader-toolbar">
          <div class="toolbar-group" role="group" aria-label="Chế độ xem nội dung">
            <button class="btn-sm filter-btn" data-filter-val="all">Đầy đủ</button>
            <button class="btn-sm filter-btn" data-filter-val="translation">Chỉ nguyên tác</button>
            <button class="btn-sm filter-btn" data-filter-val="insights">Giải phẫu &amp; 2026</button>
          </div>
          <div class="toolbar-group" role="group" aria-label="Từ điển sách, cỡ chữ và đánh dấu">
            ${manifest.hasGlossary ? `<button class="btn-sm" id="toolbar-glossary-btn" title="Mở ngăn Từ điển riêng của sách ngay bên cạnh bài đọc (Phím G)">${ICONS.glossary}<span>Từ điển (${manifest.glossaryCount || ""})</span></button>` : ""}
            ${manifest.hasGlossary ? `<button class="btn-sm ${state.inlineTermsEnabled ? "active" : ""}" id="toolbar-inline-terms-btn" title="Bật/tắt gạch chân tra nhanh thuật ngữ ngay trong văn bản">Gạch chân thuật ngữ</button>` : ""}
            <button class="btn-sm" id="toolbar-bm-btn" title="Đánh dấu vị trí đang đọc (Phím B)">${ICONS.bookmark}<span>Mark</span></button>
            <button class="btn-sm" id="font-dec" title="Giảm cỡ chữ">A-</button>
            <button class="btn-sm" id="font-reset" title="Cỡ chữ mặc định">A</button>
            <button class="btn-sm" id="font-inc" title="Tăng cỡ chữ">A+</button>
          </div>
        </div>

        ${showResumeBanner ? `
          <div class="resume-banner" id="resume-banner">
            <div class="resume-banner-info">
              ${ICONS.bookmark}
              <span>Lần trước bạn dừng ở <strong>${savedPos.pct}%</strong> chương này (<em>${escapeHtml(savedPos.heading)}</em>)</span>
            </div>
            <div class="resume-banner-actions">
              <button type="button" class="btn-sm active" id="resume-jump-btn">Cuộn tới chỗ cũ →</button>
              <button type="button" class="btn-sm" id="resume-dismiss-btn">Đóng</button>
            </div>
          </div>
        ` : ""}

        <details class="mobile-toc-inline">
          <summary>Mục lục chương này (${data.toc.length} mục)</summary>
          <div style="margin-top:10px;">${tocHtml}</div>
        </details>
      </header>

      <div class="chapter-body" data-filter="${escapeHtml(state.filterMode)}">
        ${data.html}
      </div>

      <div class="chapter-finish-bar">
        <span style="font-size:13.5px;color:var(--text-secondary);">Đã đọc xong nội dung chương này?</span>
        <button type="button" id="toggle-complete-btn" class="btn-sm ${isCompleted ? "active" : ""}">
          ${ICONS.check}<span>${isCompleted ? "Đã đánh dấu hoàn thành ✓" : "Đánh dấu hoàn thành chương"}</span>
        </button>
      </div>

      <nav class="chapter-pager" aria-label="Chuyển chương">
        ${prevCh ? `<a href="#/book/${bookId}/chapter/${prevCh.id}" class="pager-card prev"><small>← Chương trước</small><strong>${escapeHtml(prevCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(prevCh.title))}</strong></a>` : `<div></div>`}
        ${nextCh ? `<a href="#/book/${bookId}/chapter/${nextCh.id}" class="pager-card next"><small>Chương tiếp theo →</small><strong>${escapeHtml(nextCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(nextCh.title))}</strong></a>` : `<div></div>`}
      </nav>
    </article>
  `;

  state.currentChapterId = chId;

  document.querySelectorAll(".filter-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.filterVal === state.filterMode);
    b.addEventListener("click", () => {
      state.filterMode = b.dataset.filterVal;
      applyReaderPrefs();
      document.querySelectorAll(".filter-btn").forEach((x) => x.classList.toggle("active", x === b));
    });
  });

  document.getElementById("toolbar-glossary-btn")?.addEventListener("click", () => {
    openGlossaryDrawer({ bookId, scope: "auto" });
  });
  document.getElementById("toolbar-inline-terms-btn")?.addEventListener("click", () => {
    toggleInlineTermsHighlighting();
  });
  document.getElementById("toolbar-bm-btn")?.addEventListener("click", () => {
    toggleOrSaveMark(getViewportBlock(), { askNote: true, forceSave: true });
  });
  document.getElementById("resume-jump-btn")?.addEventListener("click", () => {
    jumpToBlockId(savedPos.blockId ?? 0, true);
    document.getElementById("resume-banner")?.remove();
  });
  document.getElementById("resume-dismiss-btn")?.addEventListener("click", () => {
    document.getElementById("resume-banner")?.remove();
  });

  document.getElementById("toggle-complete-btn")?.addEventListener("click", (e) => {
    const btn = e.currentTarget;
    if (state.readChapters.has(cacheKey)) {
      state.readChapters.delete(cacheKey);
      btn.classList.remove("active");
      btn.innerHTML = `${ICONS.check}<span>Đánh dấu hoàn thành chương</span>`;
      showToast("Đã bỏ đánh dấu hoàn thành chương.");
    } else {
      state.readChapters.add(cacheKey);
      btn.classList.add("active");
      btn.innerHTML = `${ICONS.check}<span>Đã đánh dấu hoàn thành ✓</span>`;
      showToast("Đã đánh dấu hoàn thành chương!");
    }
    localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify([...state.readChapters]));
    renderSidebar(bookId).then(() => updateActiveNav("chapter", bookId, chId));
  });

  document.getElementById("font-dec")?.addEventListener("click", () => { state.fontSize = Math.max(14, state.fontSize - 1); applyReaderPrefs(); });
  document.getElementById("font-reset")?.addEventListener("click", () => { state.fontSize = 16.5; applyReaderPrefs(); });
  document.getElementById("font-inc")?.addEventListener("click", () => { state.fontSize = Math.min(21, state.fontSize + 1); applyReaderPrefs(); });

  bindChapterInteractions();
  applyReaderPrefs();

  if (targetBlockId !== null) {
    jumpToBlockId(targetBlockId, false);
  } else if (targetHashId) {
    const targetEl = document.getElementById(targetHashId);
    if (targetEl) {
      const y = targetEl.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
    }
  } else {
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  const renderedBodyEl = document.querySelector(".chapter-body");
  onChapterRendered({
    bookId,
    chapterId: chId,
    bodyEl: renderedBodyEl,
    targetHashId,
    targetBlockId,
  });
  renderChapterLabs({
    bookId,
    chapterId: chId,
    bodyEl: renderedBodyEl,
  });
}
