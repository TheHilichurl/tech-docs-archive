(() => {
  const state = {
    manifest: null,
    glossary: null,
    landscape: null,
    searchIndex: null,
    chapterCache: new Map(),
    fontSize: Number(localStorage.getItem("gh_font_size") || 16.5),
    filterMode: localStorage.getItem("gh_filter_mode") || "all",
    focusMode: localStorage.getItem("gh_focus_mode") === "1",
    lastChapter: localStorage.getItem("gh_last_chapter") || "00",
    readChapters: new Set(JSON.parse(localStorage.getItem("gh_read_chapters") || "[]")),
    tocObserver: null,
  };

  const els = {
    main: document.getElementById("main-content"),
    sidebarLeft: document.getElementById("sidebar-left"),
    sidebarNav: document.getElementById("sidebar-nav-content"),
    tocPanel: document.getElementById("toc-panel"),
    progress: document.getElementById("reading-progress"),
    menuToggle: document.getElementById("menu-toggle"),
    drawerClose: document.getElementById("drawer-close"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    searchOpenBtn: document.getElementById("search-open-btn"),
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
    evolved: { label: "Tiến hóa lên x64 / Mới", cls: "status-evolved" },
    obsolete: { label: "Lỗi thời trước AC 2026", cls: "status-obsolete" },
  };

  const PART_DESCRIPTIONS = {
    "Mở đầu": "Bối cảnh kinh tế, lịch sử và lộ trình tiếp cận tài liệu.",
    "Phần 1: Bộ công cụ Chuyên dụng": "Quét bộ nhớ, gỡ lỗi assembly và trinh sát tiến trình Windows.",
    "Phần 2: Giải phẫu Trò chơi": "Biểu diễn dữ liệu trong RAM, hợp ngữ x86, STL và Win32 Memory API.",
    "Phần 3: Điều khiển Tiến trình": "Tiêm mã lệnh, Code Cave, DLL Injection và các kỹ thuật Hooking.",
    "Phần 4: Chế tạo Bot Tự hành": "ESP, phản xạ tự động, FSM/A* và đối đầu Anti-Cheat hiện đại.",
  };

  const ICONS = {
    book: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    cpu: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    list: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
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

  async function fetchJson(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${path}`);
    return res.json();
  }

  function setDrawerOpen(open) {
    els.sidebarLeft.classList.toggle("open", open);
    els.drawerBackdrop.hidden = !open;
    els.menuToggle.setAttribute("aria-expanded", String(open));
  }

  function applyReaderPrefs() {
    document.documentElement.style.setProperty("--reader-font-size", `${state.fontSize}px`);
    localStorage.setItem("gh_font_size", String(state.fontSize));
    localStorage.setItem("gh_filter_mode", state.filterMode);
    localStorage.setItem("gh_focus_mode", state.focusMode ? "1" : "0");
    document.body.classList.toggle("focus-mode", state.focusMode && document.body.dataset.view === "chapter");
    els.focusToggleBtn.classList.toggle("active", state.focusMode);
    els.focusToggleBtn.setAttribute("aria-pressed", String(state.focusMode));
    const body = document.querySelector(".chapter-body");
    if (body) body.setAttribute("data-filter", state.filterMode);
  }

  function markChapterRead(chId) {
    state.readChapters.add(chId);
    state.lastChapter = chId;
    localStorage.setItem("gh_read_chapters", JSON.stringify([...state.readChapters]));
    localStorage.setItem("gh_last_chapter", chId);
    renderSidebar();
  }

  function updateActiveNav(routeName, chId = null) {
    document.body.dataset.view = routeName;
    document.querySelectorAll(".nav-pill").forEach((a) => {
      a.classList.toggle("active", a.dataset.route === routeName);
    });
    document.querySelectorAll(".chapter-nav-item").forEach((a) => {
      a.classList.toggle("active", chId !== null && a.dataset.chapter === chId);
    });
    applyReaderPrefs();
  }

  function renderSidebar() {
    if (!state.manifest) return;
    const total = state.manifest.chapters.length;
    const readCount = state.readChapters.size;
    const pct = Math.round((readCount / total) * 100);

    const groups = new Map();
    for (const ch of state.manifest.chapters) {
      if (!groups.has(ch.part)) groups.set(ch.part, []);
      groups.get(ch.part).push(ch);
    }

    let html = `
      <div class="mobile-nav-links">
        <a href="#/overview" class="chapter-nav-item">${ICONS.home}<span>Tổng quan</span></a>
        <a href="#/analysis-2026" class="chapter-nav-item">${ICONS.shield}<span>Đối chiếu 2016 → 2026</span></a>
        <a href="#/glossary" class="chapter-nav-item">${ICONS.book}<span>Từ điển Kỹ thuật</span></a>
      </div>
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
        const readMark = state.readChapters.has(ch.id) ? `<span class="ch-read-dot" title="Đã đọc"></span>` : "";
        html += `
          <a href="#/chapter/${ch.id}" class="chapter-nav-item" data-chapter="${ch.id}">
            <span class="ch-num">${escapeHtml(ch.id)}</span>
            <span class="ch-title-short">${escapeHtml(cleanChapterTitle(ch.title))}</span>
            ${readMark}
          </a>
        `;
      }
      html += `</div></details>`;
    }
    els.sidebarNav.innerHTML = html;
  }

  async function renderOverview() {
    updateActiveNav("overview");
    els.tocPanel.innerHTML = "";

    const m = state.manifest;
    const totalWords = m.totalWords.toLocaleString("vi-VN");
    const lastChMeta = m.chapters.find((c) => c.id === state.lastChapter) || m.chapters[0];
    const continueLabel = state.lastChapter === "00" ? "Bắt đầu đọc từ Mở đầu" : `Tiếp tục đọc: ${lastChMeta.shortLabel}`;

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
        return `
          <a href="#/chapter/${ch.id}" class="chapter-card">
            <div>
              <div class="chapter-card-top">
                <span class="chapter-card-code">${escapeHtml(ch.shortLabel)}</span>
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
            <span>${escapeHtml(PART_DESCRIPTIONS[partName] || "")}</span>
          </div>
          <div class="roadmap-grid ${chapters.length === 1 ? "single-item" : ""}">${cardsHtml}</div>
        </section>
      `;
    }

    els.main.innerHTML = `
      <div class="view-container">
        <section class="hero-grid">
          <div class="hero-content">
            <div class="hero-badge"><span class="hero-badge-dot"></span>PHIÊN BẢN CHÚ GIẢI KỸ THUẬT · 2016 → 2026</div>
            <h1>Game Hacking: Phát triển Bot Tự hành</h1>
            <p class="hero-lead">
              Bản dịch đầy đủ tiếng Việt nguyên tác của <strong>Nick Cano</strong> (No Starch Press, 2016). Không chỉ chuyển ngữ trọn vẹn 12 chương, ấn bản này giải phẫu tường tận cơ chế hệ điều hành, ABI x86/x64 và đối chiếu khách quan mọi kỹ thuật với bối cảnh Anti-Cheat năm 2026.
            </p>
            <div class="hero-actions">
              <a href="#/chapter/${escapeHtml(lastChMeta.id)}" class="btn-primary">${escapeHtml(continueLabel)} →</a>
              <a href="#/analysis-2026" class="btn-secondary">${ICONS.shield} Báo cáo 2016 → 2026</a>
              <a href="#/glossary" class="btn-secondary">${ICONS.book} Từ điển (${m.totalConcepts}+)</a>
            </div>
          </div>

          <div class="hero-stack-card">
            <div class="stack-card-head">
              <span>Kiến trúc 4 Tầng Tài liệu</span>
              <span>307 Trang PDF</span>
            </div>
            <a href="#/chapter/01" class="stack-layer">
              <div>
                <div class="stack-layer-title">Phần 1 · Bộ công cụ Chuyên dụng</div>
                <div class="stack-layer-sub">Cheat Engine, OllyDbg → x64dbg, ProcMon</div>
              </div>
              <span class="stack-layer-tag">Ch.01–03</span>
            </a>
            <a href="#/chapter/04" class="stack-layer">
              <div>
                <div class="stack-layer-title">Phần 2 · Giải phẫu Trò chơi</div>
                <div class="stack-layer-sub">Memory Layout, x86/x64 ABI, STL, ASLR</div>
              </div>
              <span class="stack-layer-tag">Ch.04–06</span>
            </a>
            <a href="#/chapter/07" class="stack-layer">
              <div>
                <div class="stack-layer-title">Phần 3 · Điều khiển Tiến trình</div>
                <div class="stack-layer-sub">Code Caves, DLL Injection, IAT/VF/Jump Hook</div>
              </div>
              <span class="stack-layer-tag">Ch.07–08</span>
            </a>
            <a href="#/chapter/11" class="stack-layer">
              <div>
                <div class="stack-layer-title">Phần 4 · Bot Tự hành & Ẩn mình</div>
                <div class="stack-layer-sub">ESP, FSM, A*, Ring-0 AC, IOMMU & VACNet 3.0</div>
              </div>
              <span class="stack-layer-tag">Ch.09–12</span>
            </a>
          </div>
        </section>

        <section class="stats-grid">
          <div class="stat-card">
            <div class="stat-top"><span>Khối lượng dịch thuật</span><span class="stat-icon">${ICONS.book}</span></div>
            <div class="stat-value">${totalWords}</div>
            <div class="stat-label">Từ tiếng Việt · 4 Phần / 12 Chương</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Làm rõ khái niệm</span><span class="stat-icon">${ICONS.cpu}</span></div>
            <div class="stat-value">${m.totalConcepts}</div>
            <div class="stat-label">Khối giải phẫu cơ chế tầng thấp</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Kiểm định 2016 → 2026</span><span class="stat-icon">${ICONS.shield}</span></div>
            <div class="stat-value">${m.totalModern}</div>
            <div class="stat-label">Đánh giá khách quan công nghệ mới</div>
          </div>
          <div class="stat-card">
            <div class="stat-top"><span>Sơ đồ & Ảnh gốc</span><span class="stat-icon">${ICONS.list}</span></div>
            <div class="stat-value">44 Hình</div>
            <div class="stat-label">Tối ưu nền tối + Lightbox phóng to</div>
          </div>
        </section>

        ${roadmapSections}

        <footer class="site-footer">
          <span>Nguyên tác: <em>Game Hacking</em> (Nick Cano, 2016) · Biên soạn & Chú giải Kỹ thuật Tiếng Việt (2026)</span>
          <span>Phím tắt: <code>Ctrl+K</code> Tìm kiếm toàn sách · <code>F</code> Chế độ tập trung</span>
        </footer>
      </div>
    `;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function renderChapter(chId, targetHashId = null) {
    const chMeta = state.manifest.chapters.find((c) => c.id === chId);
    if (!chMeta) {
      els.main.innerHTML = `<div class="view-container"><h1>Không tìm thấy chương ${escapeHtml(chId)}</h1><p><a href="#/overview">Quay về trang tổng quan</a></p></div>`;
      return;
    }

    updateActiveNav("chapter", chId);
    els.main.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Đang nạp ${escapeHtml(chMeta.title)}...</p></div>`;

    let data = state.chapterCache.get(chId);
    if (!data) {
      data = await fetchJson(`./data/chapters/ch${chId}.json`);
      state.chapterCache.set(chId, data);
    }

    const idx = state.manifest.chapters.findIndex((c) => c.id === chId);
    const prevCh = idx > 0 ? state.manifest.chapters[idx - 1] : null;
    const nextCh = idx < state.manifest.chapters.length - 1 ? state.manifest.chapters[idx + 1] : null;
    const st = STATUS_META[chMeta.status2026] || STATUS_META.evolved;
    const mins = estimateMinutes(data.wordCount);

    const tocHtml = data.toc.map((t) =>
      `<a href="javascript:void(0)" class="toc-link level-${t.level}" data-scroll-to="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a>`
    ).join("");

    els.tocPanel.innerHTML = `
      <p class="toc-title">${ICONS.list}<span>Trên trang này</span></p>
      <nav class="toc-list">${tocHtml || '<span class="toc-link">Không có tiểu mục</span>'}</nav>
      <div class="toc-stats">
        <div class="toc-stat-row"><span>Thời lượng đọc</span><strong>~${mins} phút</strong></div>
        <div class="toc-stat-row"><span>Khái niệm kỹ thuật</span><strong>${data.conceptCount}</strong></div>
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
          <p class="chapter-subtitle-en">Nguyên tác: ${escapeHtml(chMeta.titleEn)} · ~${data.wordCount.toLocaleString("vi-VN")} từ · ~${mins} phút đọc</p>

          <div class="reader-toolbar">
            <div class="toolbar-group" role="group" aria-label="Chế độ xem nội dung">
              <button class="btn-sm filter-btn" data-filter-val="all">Đầy đủ</button>
              <button class="btn-sm filter-btn" data-filter-val="translation">Chỉ bản dịch</button>
              <button class="btn-sm filter-btn" data-filter-val="insights">Khái niệm & 2026</button>
            </div>
            <div class="toolbar-group" role="group" aria-label="Cỡ chữ đọc sách">
              <button class="btn-sm" id="font-dec" title="Giảm cỡ chữ">A-</button>
              <button class="btn-sm" id="font-reset" title="Cỡ chữ mặc định">A</button>
              <button class="btn-sm" id="font-inc" title="Tăng cỡ chữ">A+</button>
            </div>
          </div>

          <details class="mobile-toc-inline">
            <summary>Mục lục chương này (${data.toc.length} mục)</summary>
            <div style="margin-top:10px;">${tocHtml}</div>
          </details>
        </header>

        <div class="chapter-body" data-filter="${escapeHtml(state.filterMode)}">
          ${data.html}
        </div>

        <nav class="chapter-pager" aria-label="Chuyển chương">
          ${prevCh ? `<a href="#/chapter/${prevCh.id}" class="pager-card prev"><small>← Chương trước</small><strong>${escapeHtml(prevCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(prevCh.title))}</strong></a>` : `<div></div>`}
          ${nextCh ? `<a href="#/chapter/${nextCh.id}" class="pager-card next"><small>Chương tiếp theo →</small><strong>${escapeHtml(nextCh.shortLabel)}: ${escapeHtml(cleanChapterTitle(nextCh.title))}</strong></a>` : `<div></div>`}
        </nav>
      </article>
    `;

    document.querySelectorAll(".filter-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.filterVal === state.filterMode);
      b.addEventListener("click", () => {
        state.filterMode = b.dataset.filterVal;
        applyReaderPrefs();
        document.querySelectorAll(".filter-btn").forEach((x) => x.classList.toggle("active", x === b));
      });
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
    markChapterRead(chId);

    if (targetHashId) {
      const targetEl = document.getElementById(targetHashId);
      if (targetEl) {
        const y = targetEl.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
      }
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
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
      els.lightboxBgToggle.textContent = "Nền tối";
    } else {
      if (isDiagram) els.lightboxWrap.classList.add("diagram-dark");
      els.lightboxBgToggle.textContent = "Đổi nền gốc";
    }
    els.lightboxModal.hidden = false;
  }

  function bindChapterInteractions() {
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
      el.addEventListener("click", () => {
        openFigureLightbox(el.closest("figure"));
      });
    });

    document.querySelectorAll("[data-toggle-fig-bg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fig = btn.closest("figure");
        if (!fig) return;
        const isRaw = fig.classList.toggle("raw-bg");
        btn.textContent = isRaw ? "Nền tối" : "Nền gốc";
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

    const bodyEl = document.querySelector(".chapter-body");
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

  async function renderAnalysis2026() {
    updateActiveNav("analysis-2026");
    if (!state.landscape) state.landscape = await fetchJson("./data/landscape2026.json");
    const d = state.landscape;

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
              <h4>Kỹ thuật trong sách (2016)</h4>
              <p style="margin:0;">${escapeHtml(p.book2016)}</p>
            </div>
            <div class="compare-col">
              <h4>Thực tế Công nghệ & Bảo mật (2026)</h4>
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
          <td><a href="#/chapter/${row.ch}"><strong>${escapeHtml(row.ch === "00" ? "Mở đầu" : "Ch." + row.ch)}</strong></a></td>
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
          <div class="chapter-eyebrow">KIỂM ĐỊNH KỸ THUẬT · CẬP NHẬT THÁNG 12/2026</div>
          <h1>${escapeHtml(d.title)}</h1>
          <p class="chapter-subtitle-en">${escapeHtml(d.subtitle)}</p>
        </header>

        <div class="filter-bar">
          <button class="btn-sm active" data-status-filter="all">Tất cả (7 trụ cột)</button>
          <button class="btn-sm" data-status-filter="valid">Còn nguyên giá trị</button>
          <button class="btn-sm" data-status-filter="evolved">Tiến hóa lên x64 / Mới</button>
          <button class="btn-sm" data-status-filter="obsolete">Lỗi thời trước AC 2026</button>
        </div>

        <div id="pillars-list">${pillarsHtml}</div>

        <h2 style="font-family:var(--font-display);margin:34px 0 14px;color:var(--text-heading);">Ma trận Đối chiếu Toàn bộ 12 Chương</h2>
        <div class="table-scroll chapter-body">
          <table>
            <thead>
              <tr>
                <th>Chương</th>
                <th>Chủ đề</th>
                <th>Kỹ thuật gốc (2016)</th>
                <th>Mức độ hiện tại</th>
                <th>Thay thế / Thực tế (2026)</th>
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

  async function renderGlossary() {
    updateActiveNav("glossary");
    if (!state.glossary) state.glossary = await fetchJson("./data/glossary.json");
    const g = state.glossary;

    const catButtons = [`<button class="btn-sm active" data-cat="all">Tất cả (${g.terms.length})</button>`]
      .concat(g.categories.map((c) => `<button class="btn-sm" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
      .join("");

    els.main.innerHTML = `
      <div class="view-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">TỪ ĐIỂN SONG NGỮ ANH – VIỆT · ${g.terms.length} KHÁI NIỆM</div>
          <h1>Giải nghĩa Khái niệm Kỹ thuật Cốt lõi</h1>
          <p class="chapter-subtitle-en">Hệ thống hóa các thuật ngữ phần cứng, nhân Windows, biên dịch C++, đồ họa và bảo mật xuyên suốt 12 chương.</p>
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
        const chLinks = t.chapters.map((c) => `<a href="#/chapter/${c}">Ch.${c}</a>`).join(", ");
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
    if (!state.searchIndex) {
      state.searchIndex = await fetchJson("./data/search-index.json");
    }
  }

  function runSearch(q) {
    const query = q.trim().toLowerCase();
    if (query.length < 2) {
      els.searchResults.innerHTML = `<p class="search-hint">Nhập ít nhất 2 ký tự để tìm trên toàn bộ 12 chương, khối giải nghĩa kỹ thuật và báo cáo 2026.</p>`;
      return;
    }
    if (!state.searchIndex) return;

    const hits = [];
    for (const item of state.searchIndex) {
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
      const href = item.headingId ? `#/chapter/${item.chapterId}?id=${encodeURIComponent(item.headingId)}` : `#/chapter/${item.chapterId}`;
      return `
        <a href="${href}" class="search-hit" data-search-jump>
          <small>${escapeHtml(item.chapterLabel)} — ${escapeHtml(item.heading)}</small>
          <p>${highlighted}</p>
        </a>
      `;
    }).join("");

    els.searchResults.querySelectorAll("[data-search-jump]").forEach((a) => {
      a.addEventListener("click", () => {
        els.searchModal.hidden = true;
      });
    });
  }

  async function handleRoute() {
    setDrawerOpen(false);
    const raw = location.hash || "#/overview";
    const [pathPart, queryPart] = raw.replace(/^#/, "").split("?");
    const params = new URLSearchParams(queryPart || "");
    const parts = pathPart.split("/").filter(Boolean);

    try {
      if (parts[0] === "chapter" && parts[1]) {
        await renderChapter(parts[1], params.get("id"));
      } else if (parts[0] === "analysis-2026") {
        await renderAnalysis2026();
      } else if (parts[0] === "glossary") {
        await renderGlossary();
      } else {
        await renderOverview();
      }
    } catch (err) {
      els.main.innerHTML = `<div class="view-container"><h2>Đã xảy ra lỗi tải dữ liệu</h2><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  async function init() {
    state.manifest = await fetchJson("./data/manifest.json");
    renderSidebar();
    applyReaderPrefs();

    els.menuToggle.addEventListener("click", () => setDrawerOpen(true));
    els.drawerClose.addEventListener("click", () => setDrawerOpen(false));
    els.drawerBackdrop.addEventListener("click", () => setDrawerOpen(false));

    els.focusToggleBtn.addEventListener("click", () => {
      state.focusMode = !state.focusMode;
      applyReaderPrefs();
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
      els.lightboxBgToggle.textContent = isLight ? "Nền tối" : "Đổi nền gốc";
    });

    window.addEventListener("keydown", (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      } else if (!typing && e.key.toLowerCase() === "f" && document.body.dataset.view === "chapter") {
        e.preventDefault();
        state.focusMode = !state.focusMode;
        applyReaderPrefs();
      } else if (e.key === "Escape") {
        els.searchModal.hidden = true;
        els.lightboxModal.hidden = true;
        setDrawerOpen(false);
      }
    });

    window.addEventListener("scroll", () => {
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docH > 0 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
      els.progress.style.width = `${pct}%`;
      els.backToTop.hidden = window.scrollY < 450;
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
