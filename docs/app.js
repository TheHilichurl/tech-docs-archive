(() => {
  const STORAGE_KEYS = {
    theme: "td_theme",
    fontSize: "td_font_size",
    filterMode: "td_filter_mode",
    focusMode: "td_focus_mode",
    activeDoc: "td_active_doc",
    readChapters: "td_read_chapters_v2",
    positions: "td_reading_positions_v2",
    lastResume: "td_last_resume_v2",
    bookmarks: "td_bookmarks_v2",
  };

  function migrateLegacyStorage(defaultDocId) {
    try {
      if (!localStorage.getItem(STORAGE_KEYS.bookmarks) && localStorage.getItem("gh_bookmarks")) {
        const oldBms = JSON.parse(localStorage.getItem("gh_bookmarks") || "[]").map((b) => ({
          ...b,
          docId: b.docId || defaultDocId,
          id: `${b.docId || defaultDocId}::${b.chapterId}-${b.blockIdx}`,
        }));
        localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(oldBms));
      }
      if (!localStorage.getItem(STORAGE_KEYS.positions) && localStorage.getItem("gh_reading_positions")) {
        const oldPos = JSON.parse(localStorage.getItem("gh_reading_positions") || "{}");
        const wrapped = {};
        for (const [cid, val] of Object.entries(oldPos)) {
          wrapped[`${defaultDocId}::${cid}`] = { ...val, docId: defaultDocId };
        }
        localStorage.setItem(STORAGE_KEYS.positions, JSON.stringify(wrapped));
      }
      if (!localStorage.getItem(STORAGE_KEYS.readChapters) && localStorage.getItem("gh_read_chapters")) {
        const oldRead = JSON.parse(localStorage.getItem("gh_read_chapters") || "[]").map((c) => `${defaultDocId}::${c}`);
        localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify(oldRead));
      }
      if (!localStorage.getItem(STORAGE_KEYS.lastResume) && localStorage.getItem("gh_last_resume")) {
        const oldLast = JSON.parse(localStorage.getItem("gh_last_resume") || "null");
        if (oldLast) {
          localStorage.setItem(STORAGE_KEYS.lastResume, JSON.stringify({ ...oldLast, docId: defaultDocId }));
        }
      }
    } catch {}
  }

  const state = {
    catalog: null,
    activeDocId: null,
    manifestCache: new Map(),
    chapterCache: new Map(),
    searchCache: new Map(),
    glossaryCache: new Map(),
    landscapeCache: new Map(),
    theme: localStorage.getItem(STORAGE_KEYS.theme) || "light",
    fontSize: Number(localStorage.getItem(STORAGE_KEYS.fontSize) || 16.5),
    filterMode: localStorage.getItem(STORAGE_KEYS.filterMode) || "all",
    focusMode: localStorage.getItem(STORAGE_KEYS.focusMode) === "1",
    readChapters: new Set(),
    readingPositions: {},
    bookmarks: [],
    currentChapterId: null,
    tocObserver: null,
    scrollSaveTimer: null,
    toastTimer: null,
  };

  const els = {
    main: document.getElementById("main-content"),
    brandDocLabel: document.getElementById("brand-doc-label"),
    navOverview: document.getElementById("nav-overview-link"),
    navRead: document.getElementById("nav-read-link"),
    navAnalysis: document.getElementById("nav-analysis-link"),
    navGlossary: document.getElementById("nav-glossary-link"),
    sidebarLeft: document.getElementById("sidebar-left"),
    sidebarNav: document.getElementById("sidebar-nav-content"),
    tocPanel: document.getElementById("toc-panel"),
    progress: document.getElementById("reading-progress"),
    menuToggle: document.getElementById("menu-toggle"),
    drawerClose: document.getElementById("drawer-close"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    searchOpenBtn: document.getElementById("search-open-btn"),
    bookmarksOpenBtn: document.getElementById("bookmarks-open-btn"),
    bookmarksBadge: document.getElementById("bookmarks-badge"),
    bookmarksModal: document.getElementById("bookmarks-modal"),
    bookmarksList: document.getElementById("bookmarks-list"),
    themeToggleBtn: document.getElementById("theme-toggle-btn"),
    quickBookmarkFab: document.getElementById("quick-bookmark-fab"),
    toastNotice: document.getElementById("toast-notice"),
    focusToggleBtn: document.getElementById("focus-toggle-btn"),
    searchModal: document.getElementById("search-modal"),
    searchInput: document.getElementById("search-input"),
    searchResults: document.getElementById("search-results"),
    lightboxModal: document.getElementById("lightbox-modal"),
    lightboxImg: document.getElementById("lightbox-img"),
    lightboxCaption: document.getElementById("lightbox-caption"),
    lightboxWrap: document.getElementById("lightbox-img-wrap"),
    lightboxBgToggle: document.getElementById("lightbox-bg-toggle"),
    backToTop: document.getElementById("back-to-top"),
  };

  const STATUS_META = {
    valid: { label: "Còn nguyên giá trị", cls: "status-valid" },
    evolved: { label: "Tiến hóa / Cập nhật mới", cls: "status-evolved" },
    obsolete: { label: "Lỗi thời trước chuẩn mới", cls: "status-obsolete" },
  };

  const ICONS = {
    book: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    cpu: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>',
    library: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h6v18H3z"/><path d="M9 6h6v15H9z"/><path d="M15 4l6 2v15h-6z"/></svg>',
    list: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanChapterTitle(title) {
    return title.replace(/^Chương\s+\d+\s*:\s*/i, "").trim();
  }

  function estimateMinutes(words) {
    return Math.max(5, Math.ceil(words / 220));
  }

  function posKey(docId, chId) {
    return `${docId}::${chId}`;
  }

  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    state.theme = next;
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
  }

  function showToast(msg) {
    if (!els.toastNotice) return;
    els.toastNotice.textContent = msg;
    els.toastNotice.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.toastNotice.hidden = true;
    }, 2600);
  }

  function saveBookmarks() {
    localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(state.bookmarks));
    updateBookmarkBadge();
  }

  function updateBookmarkBadge() {
    const count = state.bookmarks.length;
    els.bookmarksBadge.textContent = String(count);
    els.bookmarksBadge.hidden = count === 0;
  }

  function formatTimeVi(ts) {
    try {
      return new Date(ts).toLocaleString("vi-VN", {
        day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  async function fetchJson(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${path}`);
    return res.json();
  }

  async function getManifest(docId) {
    if (!state.manifestCache.has(docId)) {
      state.manifestCache.set(docId, await fetchJson(`./data/${docId}/manifest.json`));
    }
    return state.manifestCache.get(docId);
  }

  function updateTopbarForDoc(docId) {
    const docMeta = state.catalog?.documents.find((d) => d.id === docId) || state.catalog?.documents[0];
    if (!docMeta) return;
    state.activeDocId = docMeta.id;
    localStorage.setItem(STORAGE_KEYS.activeDoc, docMeta.id);

    els.brandDocLabel.textContent = docMeta.title;
    els.navOverview.href = `#/doc/${docMeta.id}/overview`;
    const firstCh = "00";
    const lastPos = Object.values(state.readingPositions).find((p) => p.docId === docMeta.id);
    const readTarget = lastPos?.chapterId || firstCh;
    els.navRead.href = `#/doc/${docMeta.id}/chapter/${readTarget}`;
    els.navAnalysis.href = `#/doc/${docMeta.id}/analysis`;
    els.navGlossary.href = `#/doc/${docMeta.id}/glossary`;
    els.navAnalysis.hidden = !docMeta.hasLandscape;
    els.navGlossary.hidden = !docMeta.hasGlossary;
  }

  function setDrawerOpen(open) {
    els.sidebarLeft.classList.toggle("open", open);
    els.drawerBackdrop.hidden = !open;
    els.menuToggle.setAttribute("aria-expanded", String(open));
  }

  function applyReaderPrefs() {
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

  function updateActiveNav(routeName, docId = null, chId = null) {
    document.body.dataset.view = routeName;
    if (routeName !== "chapter") state.currentChapterId = null;
    if (docId) updateTopbarForDoc(docId);

    document.querySelectorAll(".nav-pill").forEach((a) => {
      a.classList.toggle("active", a.dataset.route === routeName);
    });
    document.querySelectorAll(".chapter-nav-item").forEach((a) => {
      a.classList.toggle("active", chId !== null && a.dataset.chapter === chId);
    });
    applyReaderPrefs();
  }

  async function renderSidebar(docId) {
    const manifest = await getManifest(docId);
    const total = manifest.chapters.length;
    const readCount = manifest.chapters.filter((c) => state.readChapters.has(posKey(docId, c.id))).length;
    const pct = total > 0 ? Math.round((readCount / total) * 100) : 0;

    const groups = new Map();
    for (const ch of manifest.chapters) {
      if (!groups.has(ch.part)) groups.set(ch.part, []);
      groups.get(ch.part).push(ch);
    }

    let html = `
      <div class="mobile-nav-links">
        <a href="#/library" class="chapter-nav-item">${ICONS.library}<span>Thư viện tài liệu</span></a>
        <a href="#/doc/${docId}/overview" class="chapter-nav-item">${ICONS.book}<span>Tổng quan tài liệu</span></a>
        ${manifest.hasLandscape ? `<a href="#/doc/${docId}/analysis" class="chapter-nav-item">${ICONS.shield}<span>Đối chiếu hiện đại</span></a>` : ""}
        ${manifest.hasGlossary ? `<a href="#/doc/${docId}/glossary" class="chapter-nav-item">${ICONS.cpu}<span>Từ điển Kỹ thuật</span></a>` : ""}
      </div>
      <a href="#/library" class="sidebar-doc-switcher">
        <span>← Kệ Thư viện</span>
        <span style="font-family:var(--font-mono);font-size:11px;color:var(--accent);">${state.catalog.totalDocuments} tài liệu</span>
      </a>
      <div class="sidebar-progress-box">
        <div class="sidebar-progress-head">
          <span>Hoàn thành</span>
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
        const key = posKey(docId, ch.id);
        const pos = state.readingPositions[key];
        let statusTag = `<span data-ch-status></span>`;
        if (state.readChapters.has(key)) {
          statusTag = `<span data-ch-status class="ch-read-dot" title="Đã hoàn thành"></span>`;
        } else if (pos && pos.pct > 2) {
          statusTag = `<span data-ch-status class="ch-pct-pill" title="Đang đọc dở">${pos.pct}%</span>`;
        }
        html += `
          <a href="#/doc/${docId}/chapter/${ch.id}" class="chapter-nav-item" data-chapter="${ch.id}">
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

  function updateSidebarProgressLabels() {
    const docId = state.activeDocId;
    if (!docId) return;
    document.querySelectorAll(".chapter-nav-item[data-chapter]").forEach((link) => {
      const cid = link.dataset.chapter;
      const statusEl = link.querySelector("[data-ch-status]");
      if (!statusEl) return;
      const key = posKey(docId, cid);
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

  function getNearestHeadingForBlock(blockEl) {
    let cur = blockEl;
    while (cur) {
      if (cur.tagName === "H2" || cur.tagName === "H3") {
        return cur.textContent.replace(/#$/, "").trim();
      }
      cur = cur.previousElementSibling;
    }
    return "Đầu chương";
  }

  function getBlockSnippet(blockEl) {
    const clone = blockEl.cloneNode(true);
    clone.querySelectorAll(".block-bm-btn, .bm-inline-tag, .heading-anchor, .copy-code-btn").forEach((n) => n.remove());
    const txt = (clone.textContent || "").replace(/\s+/g, " ").trim();
    return txt.slice(0, 120) + (txt.length > 120 ? "..." : "");
  }

  function getViewportBlock() {
    const blocks = document.querySelectorAll(".chapter-body [data-block-idx]");
    if (!blocks.length) return null;
    const anchorY = 140;
    let best = blocks[0];
    let bestDist = Infinity;
    for (const el of blocks) {
      if (el.offsetParent === null) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= anchorY && rect.bottom >= 90) return el;
      const dist = Math.abs(rect.top - anchorY);
      if (dist < bestDist) {
        bestDist = dist;
        best = el;
      }
    }
    return best;
  }

  async function persistCurrentScrollPosition() {
    if (document.body.dataset.view !== "chapter" || !state.currentChapterId || !state.activeDocId) return;
    const block = getViewportBlock();
    if (!block) return;
    const docId = state.activeDocId;
    const chId = state.currentChapterId;
    const docH = document.documentElement.scrollHeight - window.innerHeight;
    const pct = docH > 0 ? Math.min(100, Math.max(0, Math.round((window.scrollY / docH) * 100))) : 0;
    const manifest = await getManifest(docId);
    const chMeta = manifest.chapters.find((c) => c.id === chId);

    const posData = {
      docId,
      docTitle: manifest.title,
      chapterId: chId,
      chapterLabel: chMeta?.shortLabel || `Ch.${chId}`,
      chapterTitle: chMeta ? cleanChapterTitle(chMeta.title) : `Chương ${chId}`,
      blockIdx: Number(block.dataset.blockIdx),
      pct,
      heading: getNearestHeadingForBlock(block),
      snippet: getBlockSnippet(block),
      updatedAt: Date.now(),
    };
    const key = posKey(docId, chId);
    state.readingPositions[key] = posData;
    localStorage.setItem(STORAGE_KEYS.positions, JSON.stringify(state.readingPositions));
    localStorage.setItem(STORAGE_KEYS.lastResume, JSON.stringify(posData));

    if (pct >= 90 && !state.readChapters.has(key)) {
      state.readChapters.add(key);
      localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify([...state.readChapters]));
    }
    updateSidebarProgressLabels();
  }

  function applyBlockBookmarkDecorations() {
    const chId = state.currentChapterId;
    const docId = state.activeDocId;
    if (!chId || !docId) return;
    const chapterBms = new Map(
      state.bookmarks
        .filter((b) => b.docId === docId && b.chapterId === chId)
        .map((b) => [Number(b.blockIdx), b])
    );

    document.querySelectorAll(".chapter-body [data-block-idx]").forEach((el) => {
      const idx = Number(el.dataset.blockIdx);
      const bm = chapterBms.get(idx);
      const existingTag = el.querySelector(":scope > .bm-inline-tag");
      if (bm) {
        el.classList.add("is-bookmarked");
        const tagHtml = `${ICONS.bookmark}<span>Đánh dấu đọc đến đây</span>${bm.note ? `<span class="bm-inline-note">· ${escapeHtml(bm.note)}</span>` : ""}`;
        if (!existingTag) {
          const tag = document.createElement("div");
          tag.className = "bm-inline-tag";
          tag.innerHTML = tagHtml;
          el.insertBefore(tag, el.firstChild);
        } else {
          existingTag.innerHTML = tagHtml;
        }
      } else {
        el.classList.remove("is-bookmarked");
        if (existingTag) existingTag.remove();
      }
    });
  }

  async function toggleBookmarkOnBlock(blockEl, askNote = false) {
    if (!blockEl || !state.currentChapterId || !state.activeDocId) return;
    const docId = state.activeDocId;
    const chId = state.currentChapterId;
    const blockIdx = Number(blockEl.dataset.blockIdx);
    const existingIdx = state.bookmarks.findIndex(
      (b) => b.docId === docId && b.chapterId === chId && Number(b.blockIdx) === blockIdx
    );

    if (existingIdx !== -1 && !askNote) {
      state.bookmarks.splice(existingIdx, 1);
      saveBookmarks();
      applyBlockBookmarkDecorations();
      showToast("Đã bỏ dấu trang tại đoạn này.");
      return;
    }

    let note = "";
    if (askNote) {
      const prev = existingIdx !== -1 ? state.bookmarks[existingIdx].note || "" : "";
      const entered = window.prompt("Nhập ghi chú ngắn cho dấu trang này (có thể để trống):", prev);
      if (entered === null) return;
      note = entered.trim();
    }

    const manifest = await getManifest(docId);
    const chMeta = manifest.chapters.find((c) => c.id === chId);
    const entry = {
      id: `${docId}::${chId}-${blockIdx}`,
      docId,
      docTitle: manifest.title,
      chapterId: chId,
      chapterLabel: chMeta?.shortLabel || `Ch.${chId}`,
      chapterTitle: chMeta ? cleanChapterTitle(chMeta.title) : `Chương ${chId}`,
      blockIdx,
      heading: getNearestHeadingForBlock(blockEl),
      snippet: getBlockSnippet(blockEl),
      note,
      createdAt: Date.now(),
    };

    if (existingIdx !== -1) state.bookmarks[existingIdx] = entry;
    else state.bookmarks.unshift(entry);
    saveBookmarks();
    applyBlockBookmarkDecorations();
    showToast(`Đã đánh dấu tại "${entry.heading}".`);
  }

  function openBookmarksModal() {
    els.bookmarksModal.hidden = false;
    renderBookmarksModal();
  }

  function renderBookmarksModal() {
    let lastResume = null;
    try {
      lastResume = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
    } catch {
      lastResume = null;
    }

    let html = "";
    if (lastResume && lastResume.chapterId && lastResume.docId) {
      html += `<div class="bm-section-label">Vị trí tự động lưu gần nhất</div>
        <div class="bm-item is-auto">
          <div class="bm-item-top">
            <span class="bm-item-meta">${escapeHtml(lastResume.docTitle || lastResume.docId)} · ${escapeHtml(lastResume.chapterLabel)} (${lastResume.pct}%)</span>
            <span class="bm-item-time">${escapeHtml(formatTimeVi(lastResume.updatedAt))}</span>
          </div>
          <div class="bm-item-heading">${escapeHtml(lastResume.chapterTitle)} — ${escapeHtml(lastResume.heading)}</div>
          <p class="bm-item-snippet">${escapeHtml(lastResume.snippet)}</p>
          <div class="bm-item-actions">
            <span></span>
            <a href="#/doc/${escapeHtml(lastResume.docId)}/chapter/${escapeHtml(lastResume.chapterId)}?block=${lastResume.blockIdx}" class="btn-sm active" data-bm-jump>Đọc tiếp từ đây →</a>
          </div>
        </div>`;
    }

    html += `<div class="bm-section-label">Các đoạn bạn đã đánh dấu (${state.bookmarks.length})</div>`;
    if (!state.bookmarks.length) {
      html += `<p class="search-hint">Chưa có dấu trang nào. Khi đang đọc tài liệu, bấm <strong>"Đánh dấu chỗ này"</strong> (phím <code>B</code>) hoặc biểu tượng cờ bên lề đoạn văn.</p>`;
    } else {
      html += state.bookmarks.map((b) => `
        <div class="bm-item">
          <div class="bm-item-top">
            <span class="bm-item-meta">${escapeHtml(b.docTitle || b.docId)} · ${escapeHtml(b.chapterLabel)} · Đoạn #${b.blockIdx + 1}</span>
            <span class="bm-item-time">${escapeHtml(formatTimeVi(b.createdAt))}</span>
          </div>
          <div class="bm-item-heading">${escapeHtml(b.chapterTitle)} — ${escapeHtml(b.heading)}</div>
          <p class="bm-item-snippet">${escapeHtml(b.snippet)}</p>
          ${b.note ? `<div class="bm-item-note">Ghi chú: ${escapeHtml(b.note)}</div>` : ""}
          <div class="bm-item-actions">
            <button type="button" class="btn-sm" data-bm-delete="${escapeHtml(b.id)}">${ICONS.trash}<span>Xóa</span></button>
            <a href="#/doc/${escapeHtml(b.docId)}/chapter/${escapeHtml(b.chapterId)}?block=${b.blockIdx}" class="btn-sm active" data-bm-jump>Nhảy tới đoạn này →</a>
          </div>
        </div>
      `).join("");
    }

    els.bookmarksList.innerHTML = html;
    els.bookmarksList.querySelectorAll("[data-bm-jump]").forEach((a) => {
      a.addEventListener("click", () => { els.bookmarksModal.hidden = true; });
    });
    els.bookmarksList.querySelectorAll("[data-bm-delete]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.bmDelete;
        state.bookmarks = state.bookmarks.filter((b) => b.id !== id);
        saveBookmarks();
        applyBlockBookmarkDecorations();
        renderBookmarksModal();
      });
    });
  }

  async function renderLibrary() {
    const c = state.catalog;
    const defaultDocId = c.documents[0]?.id;
    updateActiveNav("library", defaultDocId);
    els.tocPanel.innerHTML = "";
    els.brandDocLabel.textContent = c.siteSubtitle;

    let lastResume = null;
    try {
      lastResume = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
    } catch {
      lastResume = null;
    }

    const cardsHtml = c.documents.map((doc) => {
      const doneCount = Object.keys(state.readChapters) // Wait, Set
      const readCnt = [...state.readChapters].filter((k) => k.startsWith(`${doc.id}::`)).length;
      const pct = doc.chapterCount > 0 ? Math.round((readCnt / doc.chapterCount) * 100) : 0;
      const firstCh = doc.id === "game-hacking-2016" ? "00" : "01";
      return `
        <article class="doc-book-card">
          <div>
            <div class="doc-book-meta">
              <span>${escapeHtml(doc.category)} · ${doc.publishedYear || ""}${doc.analysisYear ? " → " + doc.analysisYear : ""}</span>
              <span>${pct > 0 ? `Đã xong ${pct}%` : "Chưa đọc"}</span>
            </div>
            <h2>${escapeHtml(doc.title)}</h2>
            <p class="doc-book-en">${escapeHtml(doc.titleEn)} · ${escapeHtml(doc.author)}</p>
            <p class="doc-book-summary">${escapeHtml(doc.summary)}</p>
          </div>
          <div>
            <div class="doc-book-stats" style="margin-bottom:12px;">
              <span>${doc.chapterCount} chương</span>
              <span>${doc.totalWords.toLocaleString("vi-VN")} từ</span>
              <span>${doc.totalConcepts} giải nghĩa</span>
              <span>${doc.totalModern} đối chiếu</span>
            </div>
            <div class="doc-book-actions">
              <a href="#/doc/${doc.id}/overview" class="btn-primary">Mở tài liệu →</a>
              <a href="#/doc/${doc.id}/chapter/${firstCh}" class="btn-secondary">Đọc từ đầu</a>
              ${doc.hasLandscape ? `<a href="#/doc/${doc.id}/analysis" class="btn-secondary">Đối chiếu ${doc.analysisYear || "mới"}</a>` : ""}
            </div>
          </div>
        </article>
      `;
    }).join("");

    els.main.innerHTML = `
      <div class="view-container">
        <section class="library-hero">
          <div class="library-kicker">${ICONS.library}<span>TECHDOCS ARCHIVE · THƯ VIỆN TÀI LIỆU KỸ THUẬT</span></div>
          <h1>Kho Dịch thuật &amp; Phân tích Chuyên sâu</h1>
          <p>
            Nơi lưu trữ các tài liệu và sách kỹ thuật tiếng Anh được chuyển ngữ trọn vẹn sang tiếng Việt, đi kèm hệ thống giải phẫu khái niệm nền tảng và đánh giá khách quan so với công nghệ hiện đại.
          </p>
          <div class="hero-actions">
            ${lastResume ? `<a href="#/doc/${escapeHtml(lastResume.docId)}/chapter/${escapeHtml(lastResume.chapterId)}?block=${lastResume.blockIdx}" class="btn-primary">Đọc tiếp: ${escapeHtml(lastResume.chapterLabel)} (${lastResume.pct}%) →</a>` : ""}
            <a href="#/doc/${escapeHtml(defaultDocId)}/overview" class="btn-secondary">Xem tài liệu nổi bật</a>
          </div>
        </section>

        <section class="stats-grid">
          <div class="stat-card">
            <div class="stat-top"><span>Tài liệu lưu trữ</span><span class="stat-icon">${ICONS.library}</span></div>
            <div class="stat-value">${c.totalDocuments}</div>
            <div class="stat-label">Đóng gói độc lập trong library/</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Tổng từ biên dịch</span><span class="stat-icon">${ICONS.book}</span></div>
            <div class="stat-value">${c.totalWords.toLocaleString("vi-VN")}</div>
            <div class="stat-label">Dịch đầy đủ, không tóm tắt</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Khái niệm làm rõ</span><span class="stat-icon">${ICONS.cpu}</span></div>
            <div class="stat-value">${c.totalConcepts}</div>
            <div class="stat-label">Giải nghĩa cơ chế chuyên sâu</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Đánh giá đối chiếu</span><span class="stat-icon">${ICONS.shield}</span></div>
            <div class="stat-value">${c.totalModern}</div>
            <div class="stat-label">Cập nhật chuẩn kỹ thuật mới</div>
          </div>
        </section>

        <div class="shelf-grid ${c.documents.length === 1 ? "single-doc" : ""}">${cardsHtml}</div>

        <section class="add-doc-guide">
          <h3>Mở rộng thư viện với tài liệu mới</h3>
          <p>Kiến trúc được thiết kế tách biệt hoàn toàn giữa giao diện và dữ liệu. Để thêm sách hoặc PDF kỹ thuật mới trong tương lai, chỉ cần nhân bản thư mục mẫu <code>library/_template/</code> thành <code>library/&lt;ten-tai-lieu&gt;/</code>, bỏ các tệp Markdown vào <code>chapters/</code> và chạy <code>python scripts/build_site.py</code> — trang web tự động nhận diện và tạo mục lục mới.</p>
        </section>

        <footer class="site-footer">
          <span>TechDocs Archive · Giao diện giấy Sepia ấm &amp; Nocturne Dark</span>
          <span>Phím tắt: <code>T</code> Đổi Sáng/Tối · <code>Ctrl+K</code> Tìm kiếm</span>
        </footer>
      </div>
    `;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function renderOverview(docId) {
    const m = await getManifest(docId);
    updateActiveNav("overview", docId);
    els.tocPanel.innerHTML = "";

    const totalWords = m.totalWords.toLocaleString("vi-VN");
    let lastResume = null;
    try {
      const r = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
      if (r && r.docId === docId) lastResume = r;
    } catch {
      lastResume = null;
    }

    const firstCh = m.chapters[0]?.id || "00";
    let continueHref = `#/doc/${docId}/chapter/${firstCh}`;
    let continueLabel = `Bắt đầu đọc: ${m.chapters[0]?.shortLabel || "Ch.01"}`;
    if (lastResume) {
      continueHref = `#/doc/${docId}/chapter/${lastResume.chapterId}?block=${lastResume.blockIdx}`;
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
        const key = posKey(docId, ch.id);
        const pos = state.readingPositions[key];
        const progInfo = state.readChapters.has(key)
          ? " · Đã xong"
          : (pos && pos.pct > 2 ? ` · Dừng ở ${pos.pct}%` : "");
        return `
          <a href="#/doc/${docId}/chapter/${ch.id}" class="chapter-card">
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
              <span class="chapter-card-counts">${ch.conceptCount} khái niệm · ${ch.modernCount} phân tích</span>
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
        <a href="#/doc/${docId}/chapter/${chs[0].id}" class="stack-layer">
          <div>
            <div class="stack-layer-title">${escapeHtml(pName)}</div>
            <div class="stack-layer-sub">${escapeHtml(m.partDescriptions?.[pName] || `${chs.length} chương`)}</div>
          </div>
          <span class="stack-layer-tag">${escapeHtml(range)}</span>
        </a>
      `;
    }).join("");

    els.main.innerHTML = `
      <div class="view-container">
        <section class="hero-grid">
          <div class="hero-content">
            <div class="hero-badge"><span class="hero-badge-dot"></span>${escapeHtml(m.author)} · ${m.publishedYear || ""}${m.analysisYear ? " → ĐỐI CHIẾU " + m.analysisYear : ""}</div>
            <h1>${escapeHtml(m.title)}</h1>
            <p class="hero-lead">${escapeHtml(m.summary)}</p>
            <div class="hero-actions">
              <a href="${escapeHtml(continueHref)}" class="btn-primary">${escapeHtml(continueLabel)} →</a>
              ${m.hasLandscape ? `<a href="#/doc/${docId}/analysis" class="btn-secondary">${ICONS.shield} Báo cáo ${m.analysisYear || "mới"}</a>` : ""}
              ${m.hasGlossary ? `<a href="#/doc/${docId}/glossary" class="btn-secondary">${ICONS.book} Từ điển</a>` : ""}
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
            <div class="stat-top"><span>Khối lượng dịch thuật</span><span class="stat-icon">${ICONS.book}</span></div>
            <div class="stat-value">${totalWords}</div>
            <div class="stat-label">Từ tiếng Việt · ${m.chapters.length} mục/chương</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Làm rõ khái niệm</span><span class="stat-icon">${ICONS.cpu}</span></div>
            <div class="stat-value">${m.totalConcepts}</div>
            <div class="stat-label">Khối giải nghĩa kỹ thuật</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Kiểm định hiện đại</span><span class="stat-icon">${ICONS.shield}</span></div>
            <div class="stat-value">${m.totalModern}</div>
            <div class="stat-label">Đánh giá khách quan công nghệ mới</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Hình minh họa</span><span class="stat-icon">${ICONS.list}</span></div>
            <div class="stat-value">${m.totalFigures} Hình</div>
            <div class="stat-label">Tối ưu Sepia &amp; Nocturne Dark</div>
          </div>
        </section>

        ${roadmapSections}

        <footer class="site-footer">
          <span><a href="#/library">← Quay về Kệ Thư viện</a> · Nguyên tác: <em>${escapeHtml(m.titleEn || m.title)}</em></span>
          <span>Phím tắt: <code>T</code> Sáng/Tối · <code>B</code> Đánh dấu · <code>Ctrl+K</code> Tìm kiếm</span>
        </footer>
      </div>
    `;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function renderChapter(docId, chId, targetHashId = null, targetBlockIdx = null) {
    const manifest = await getManifest(docId);
    const chMeta = manifest.chapters.find((c) => c.id === chId);
    if (!chMeta) {
      els.main.innerHTML = `<div class="view-container"><h1>Không tìm thấy chương ${escapeHtml(chId)}</h1><p><a href="#/doc/${escapeHtml(docId)}/overview">Quay về tổng quan tài liệu</a></p></div>`;
      return;
    }

    updateActiveNav("chapter", docId, chId);
    await renderSidebar(docId);
    updateActiveNav("chapter", docId, chId);

    els.main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Đang nạp ${escapeHtml(chMeta.title)}...</p></div>`;

    const cacheKey = posKey(docId, chId);
    let data = state.chapterCache.get(cacheKey);
    if (!data) {
      data = await fetchJson(`./data/${docId}/chapters/ch${chId}.json`);
      state.chapterCache.set(cacheKey, data);
    }

    const idx = manifest.chapters.findIndex((c) => c.id === chId);
    const prevCh = idx > 0 ? manifest.chapters[idx - 1] : null;
    const nextCh = idx < manifest.chapters.length - 1 ? manifest.chapters[idx + 1] : null;
    const st = STATUS_META[chMeta.status2026] || STATUS_META.evolved;
    const mins = estimateMinutes(data.wordCount);

    const savedPos = state.readingPositions[cacheKey];
    const showResumeBanner = targetBlockIdx === null && targetHashId === null && savedPos && savedPos.pct >= 4 && savedPos.pct < 96;
    const isCompleted = state.readChapters.has(cacheKey);

    const tocHtml = data.toc.map((t) =>
      `<a href="javascript:void(0)" class="toc-link level-${t.level}" data-scroll-to="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a>`
    ).join("");

    els.tocPanel.innerHTML = `
      <p class="toc-title">${ICONS.list}<span>Trên trang này</span></p>
      <nav class="toc-list">${tocHtml || '<span class="toc-link">Không có tiểu mục</span>'}</nav>
      <div class="toc-stats">
        <div class="toc-stat-row"><span>Thời lượng đọc</span><strong>~${mins} phút</strong></div>
        <div class="toc-stat-row"><span>Khái niệm kỹ thuật</span><strong>${data.conceptCount}</strong></div>
        <div class="toc-stat-row"><span>Đối chiếu mới</span><strong>${data.modernCount}</strong></div>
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
              <button class="btn-sm filter-btn" data-filter-val="translation">Chỉ bản dịch</button>
              <button class="btn-sm filter-btn" data-filter-val="insights">Khái niệm &amp; Đối chiếu</button>
            </div>
            <div class="toolbar-group" role="group" aria-label="Cỡ chữ và đánh dấu">
              <button class="btn-sm" id="toolbar-bm-btn" title="Đánh dấu vị trí đang đọc (Phím B)">${ICONS.bookmark}<span>Đánh dấu</span></button>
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
          ${prevCh ? `<a href="#/doc/${docId}/chapter/${prevCh.id}" class="pager-card prev"><small>← Chương trước</small><strong>${escapeHtml(prevCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(prevCh.title))}</strong></a>` : `<div></div>`}
          ${nextCh ? `<a href="#/doc/${docId}/chapter/${nextCh.id}" class="pager-card next"><small>Chương tiếp theo →</small><strong>${escapeHtml(nextCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(nextCh.title))}</strong></a>` : `<div></div>`}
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

    document.getElementById("toolbar-bm-btn")?.addEventListener("click", () => {
      toggleBookmarkOnBlock(getViewportBlock(), true);
    });
    document.getElementById("resume-jump-btn")?.addEventListener("click", () => {
      jumpToBlockIndex(savedPos.blockIdx, true);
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
      renderSidebar(docId).then(() => updateActiveNav("chapter", docId, chId));
    });

    document.getElementById("font-dec")?.addEventListener("click", () => {
      state.fontSize = Math.max(14, state.fontSize - 1);
      applyReaderPrefs();
    });
    document.getElementById("font-reset")?.addEventListener("click", () => {
      state.fontSize = 16.5;
      applyReaderPrefs();
    });
    document.getElementById("font-inc")?.addEventListener("click", () => {
      state.fontSize = Math.min(21, state.fontSize + 1);
      applyReaderPrefs();
    });

    bindChapterInteractions();
    applyReaderPrefs();

    if (targetBlockIdx !== null && !Number.isNaN(Number(targetBlockIdx))) {
      jumpToBlockIndex(Number(targetBlockIdx), false);
    } else if (targetHashId) {
      const targetEl = document.getElementById(targetHashId);
      if (targetEl) {
        const y = targetEl.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
      }
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function jumpToBlockIndex(blockIdx, smooth = true) {
    const el = document.querySelector(`.chapter-body [data-block-idx="${blockIdx}"]`);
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
        child.dataset.blockIdx = String(bIdx++);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "block-bm-btn";
        btn.title = "Đánh dấu / Bỏ đánh dấu đọc đến đoạn này";
        btn.setAttribute("aria-label", "Đánh dấu đoạn này");
        btn.innerHTML = ICONS.bookmark;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleBookmarkOnBlock(child, false);
        });
        child.insertBefore(btn, child.firstChild);
      }
      applyBlockBookmarkDecorations();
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
      el.addEventListener("click", () => { openFigureLightbox(el.closest("figure")); });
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
  }

  async function renderAnalysis(docId) {
    updateActiveNav("analysis", docId);
    await renderSidebar(docId);
    updateActiveNav("analysis", docId);

    if (!state.landscapeCache.has(docId)) {
      state.landscapeCache.set(docId, await fetchJson(`./data/${docId}/landscape.json`));
    }
    const d = state.landscapeCache.get(docId);

    const pillarsHtml = d.pillars.map((p) => {
      const st = STATUS_META[p.status] || STATUS_META.evolved;
      return `
        <article class="pillar-card" id="pillar-${p.id}" data-status="${p.status}">
          <div class="pillar-head">
            <h2>${escapeHtml(p.title)}</h2>
            <span class="status-badge ${st.cls}"><span class="status-dot"></span>${escapeHtml(p.statusLabel)}</span>
          </div>
          <div class="pillar-compare">
            <div class="compare-col">
              <h4>Kỹ thuật trong sách</h4>
              <p style="margin:0;">${escapeHtml(p.book2016)}</p>
            </div>
            <div class="compare-col">
              <h4>Thực tế Công nghệ &amp; Bảo mật</h4>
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
        <tr data-status="${row.status2026}">
          <td><a href="#/doc/${docId}/chapter/${row.ch}"><strong>${escapeHtml(row.ch === "00" ? "Mở đầu" : "Ch." + row.ch)}</strong></a></td>
          <td>${escapeHtml(row.title)}</td>
          <td>${escapeHtml(row.topic2016)}</td>
          <td><span class="status-badge ${st.cls}"><span class="status-dot"></span>${st.label}</span></td>
          <td>${escapeHtml(row.modern2026)}</td>
        </tr>
      `;
    }).join("");

    els.main.innerHTML = `
      <div class="view-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">KIỂM ĐỊNH KỸ THUẬT · PHÂN TÍCH ĐỐI CHIẾU</div>
          <h1>${escapeHtml(d.title)}</h1>
          <p class="chapter-subtitle-en">${escapeHtml(d.subtitle)}</p>
        </header>

        <div class="filter-bar">
          <button class="btn-sm active" data-status-filter="all">Tất cả (${d.pillars.length} trụ cột)</button>
          <button class="btn-sm" data-status-filter="valid">Còn nguyên giá trị</button>
          <button class="btn-sm" data-status-filter="evolved">Tiến hóa / Cập nhật mới</button>
          <button class="btn-sm" data-status-filter="obsolete">Lỗi thời trước chuẩn mới</button>
        </div>

        <div id="pillars-list">${pillarsHtml}</div>

        <h2 style="font-family:var(--font-heading);margin:34px 0 14px;color:var(--text-primary);">Ma trận Đối chiếu Toàn bộ Chương</h2>
        <div class="table-scroll chapter-body">
          <table>
            <thead>
              <tr>
                <th>Chương</th>
                <th>Chủ đề</th>
                <th>Kỹ thuật gốc</th>
                <th>Mức độ hiện tại</th>
                <th>Thay thế / Thực tế hiện đại</th>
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

  async function renderGlossary(docId) {
    updateActiveNav("glossary", docId);
    await renderSidebar(docId);
    updateActiveNav("glossary", docId);

    if (!state.glossaryCache.has(docId)) {
      state.glossaryCache.set(docId, await fetchJson(`./data/${docId}/glossary.json`));
    }
    const g = state.glossaryCache.get(docId);

    const catButtons = [`<button class="btn-sm active" data-cat="all">Tất cả (${g.terms.length})</button>`]
      .concat(g.categories.map((c) => `<button class="btn-sm" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
      .join("");

    els.main.innerHTML = `
      <div class="view-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">TỪ ĐIỂN SONG NGỮ ANH – VIỆT · ${g.terms.length} KHÁI NIỆM</div>
          <h1>Giải nghĩa Khái niệm Kỹ thuật Cốt lõi</h1>
          <p class="chapter-subtitle-en">Hệ thống hóa các thuật ngữ phần cứng, nhân hệ điều hành, biên dịch, đồ họa và bảo mật.</p>
        </header>

        <input id="glossary-filter-input" class="glossary-search" type="search" placeholder="Lọc thuật ngữ theo tên tiếng Việt, tiếng Anh hoặc nội dung..." />
        <div class="filter-bar" id="glossary-cats">${catButtons}</div>
        <div class="glossary-grid" id="glossary-grid"></div>
      </div>
    `;

    let activeCat = "all";
    let query = "";
    const grid = document.getElementById("glossary-grid");

    function paintTerms() {
      const q = query.trim().toLowerCase();
      const filtered = g.terms.filter((t) => {
        const matchCat = activeCat === "all" || t.category === activeCat;
        const matchQ = !q || `${t.term} ${t.en} ${t.summary} ${t.deepDive}`.toLowerCase().includes(q);
        return matchCat && matchQ;
      });
      grid.innerHTML = filtered.map((t) => {
        const st = STATUS_META[t.status2026] || STATUS_META.valid;
        const chLinks = t.chapters.map((c) => `<a href="#/doc/${docId}/chapter/${c}">Ch.${c}</a>`).join(", ");
        return `
          <article class="glossary-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <span class="glossary-en">${escapeHtml(t.en)}</span>
              <span class="status-badge ${st.cls}" style="font-size:10.5px;"><span class="status-dot"></span>${escapeHtml(t.category)}</span>
            </div>
            <h3>${escapeHtml(t.term)}</h3>
            <p><strong>Tóm tắt:</strong> ${escapeHtml(t.summary)}</p>
            <p>${escapeHtml(t.deepDive)}</p>
            <div style="margin-top:auto;padding-top:8px;font-size:12px;color:var(--text-muted);">
              Xuất hiện: ${chLinks}
            </div>
          </article>
        `;
      }).join("") || `<p style="color:var(--text-secondary);">Không tìm thấy thuật ngữ phù hợp.</p>`;
    }

    document.getElementById("glossary-filter-input").addEventListener("input", (e) => {
      query = e.target.value;
      paintTerms();
    });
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

  async function openSearch() {
    els.searchModal.hidden = false;
    els.searchInput.focus();
    const docId = state.activeDocId || state.catalog.documents[0].id;
    if (!state.searchCache.has(docId)) {
      state.searchCache.set(docId, await fetchJson(`./data/${docId}/search-index.json`));
    }
    if (els.searchInput.value.trim().length >= 2) {
      runSearch(els.searchInput.value);
    }
  }

  function runSearch(q) {
    const query = q.trim().toLowerCase();
    const docId = state.activeDocId || state.catalog.documents[0].id;
    const index = state.searchCache.get(docId);
    if (query.length < 2) {
      els.searchResults.innerHTML = `<p class="search-hint">Nhập ít nhất 2 ký tự để tìm kiếm trên toàn bộ nội dung tài liệu đang mở.</p>`;
      return;
    }
    if (!index) return;

    const hits = [];
    for (const item of index) {
      const hay = `${item.title} ${item.heading} ${item.text}`.toLowerCase();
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
      if (hits.length >= 30) break;
    }

    if (!hits.length) {
      els.searchResults.innerHTML = `<p class="search-hint">Không tìm thấy kết quả cho "${escapeHtml(q)}".</p>`;
      return;
    }

    const safeRe = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
    els.searchResults.innerHTML = hits.map(({ item, snippet }) => {
      const highlighted = escapeHtml(snippet).replace(safeRe, "<mark>$1</mark>");
      const href = item.headingId
        ? `#/doc/${docId}/chapter/${item.chapterId}?id=${encodeURIComponent(item.headingId)}`
        : `#/doc/${docId}/chapter/${item.chapterId}`;
      return `
        <a href="${href}" class="search-hit" data-search-jump>
          <small>${escapeHtml(item.chapterLabel)} — ${escapeHtml(item.heading)}</small>
          <p>${highlighted}</p>
        </a>
      `;
    }).join("");

    els.searchResults.querySelectorAll("[data-search-jump]").forEach((a) => {
      a.addEventListener("click", () => { els.searchModal.hidden = true; });
    });
  }

  async function handleRoute() {
    setDrawerOpen(false);
    const defaultDocId = state.activeDocId || state.catalog.documents[0]?.id;
    const raw = location.hash || "#/library";
    const [pathPart, queryPart] = raw.replace(/^#/, "").split("?");
    const params = new URLSearchParams(queryPart || "");
    const parts = pathPart.split("/").filter(Boolean);

    try {
      // Multi-document routes: #/doc/<docId>/...
      if (parts[0] === "doc" && parts[1]) {
        const docId = parts[1];
        const sub = parts[2] || "overview";
        if (sub === "chapter" && parts[3]) {
          const blk = params.get("block");
          await renderChapter(docId, parts[3], params.get("id"), blk !== null ? Number(blk) : null);
        } else if (sub === "analysis") {
          await renderAnalysis(docId);
        } else if (sub === "glossary") {
          await renderGlossary(docId);
        } else {
          await renderOverview(docId);
        }
        return;
      }

      // Legacy single-book routes compatibility
      if (parts[0] === "chapter" && parts[1]) {
        const blk = params.get("block");
        await renderChapter(defaultDocId, parts[1], params.get("id"), blk !== null ? Number(blk) : null);
      } else if (parts[0] === "analysis-2026" || parts[0] === "analysis") {
        await renderAnalysis(defaultDocId);
      } else if (parts[0] === "glossary") {
        await renderGlossary(defaultDocId);
      } else if (parts[0] === "overview") {
        await renderOverview(defaultDocId);
      } else {
        await renderLibrary();
      }
    } catch (err) {
      els.main.innerHTML = `<div class="view-container"><h2>Đã xảy ra lỗi tải dữ liệu</h2><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function init() {
    applyTheme(state.theme);
    state.catalog = await fetchJson("./data/catalog.json");
    const firstDocId = state.catalog.documents[0]?.id || "game-hacking-2016";
    migrateLegacyStorage(firstDocId);

    state.readChapters = new Set(JSON.parse(localStorage.getItem(STORAGE_KEYS.readChapters) || "[]"));
    state.readingPositions = JSON.parse(localStorage.getItem(STORAGE_KEYS.positions) || "{}");
    state.bookmarks = JSON.parse(localStorage.getItem(STORAGE_KEYS.bookmarks) || "[]");

    const savedDoc = localStorage.getItem(STORAGE_KEYS.activeDoc);
    state.activeDocId = state.catalog.documents.some((d) => d.id === savedDoc) ? savedDoc : firstDocId;

    updateTopbarForDoc(state.activeDocId);
    updateBookmarkBadge();
    applyReaderPrefs();

    els.menuToggle.addEventListener("click", () => setDrawerOpen(true));
    els.drawerClose.addEventListener("click", () => setDrawerOpen(false));
    els.drawerBackdrop.addEventListener("click", () => setDrawerOpen(false));

    els.themeToggleBtn.addEventListener("click", () => {
      const next = state.theme === "light" ? "dark" : "light";
      applyTheme(next);
      showToast(next === "light" ? "Đã chuyển sang nền giấy Warm Sepia" : "Đã chuyển sang nền tối Nocturne");
    });

    els.focusToggleBtn.addEventListener("click", () => {
      state.focusMode = !state.focusMode;
      applyReaderPrefs();
    });

    els.bookmarksOpenBtn.addEventListener("click", openBookmarksModal);
    els.quickBookmarkFab.addEventListener("click", () => {
      toggleBookmarkOnBlock(getViewportBlock(), true);
    });
    document.querySelectorAll("[data-close-bookmarks]").forEach((el) => {
      el.addEventListener("click", () => { els.bookmarksModal.hidden = true; });
    });

    els.searchOpenBtn.addEventListener("click", openSearch);
    els.searchInput.addEventListener("input", (e) => runSearch(e.target.value));
    document.querySelectorAll("[data-close-search]").forEach((el) => {
      el.addEventListener("click", () => { els.searchModal.hidden = true; });
    });
    document.querySelectorAll("[data-close-lightbox]").forEach((el) => {
      el.addEventListener("click", () => { els.lightboxModal.hidden = true; });
    });
    els.lightboxBgToggle.addEventListener("click", () => {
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
        const next = state.theme === "light" ? "dark" : "light";
        applyTheme(next);
        showToast(next === "light" ? "Chế độ Sáng (Warm Sepia)" : "Chế độ Tối (Nocturne)");
      } else if (!typing && e.key.toLowerCase() === "f" && document.body.dataset.view === "chapter") {
        e.preventDefault();
        state.focusMode = !state.focusMode;
        applyReaderPrefs();
      } else if (!typing && e.key.toLowerCase() === "b" && document.body.dataset.view === "chapter") {
        e.preventDefault();
        toggleBookmarkOnBlock(getViewportBlock(), true);
      } else if (e.key === "Escape") {
        els.searchModal.hidden = true;
        els.lightboxModal.hidden = true;
        els.bookmarksModal.hidden = true;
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

    els.backToTop.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    window.addEventListener("hashchange", handleRoute);
    await handleRoute();
  }

  init().catch((err) => {
    els.main.innerHTML = `<div class="view-container"><h2>Không thể khởi động ứng dụng</h2><p>${escapeHtml(err.message)}</p></div>`;
  });
})();
