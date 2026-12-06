(() => {
  const state = {
    manifest: null,
    glossary: null,
    landscape: null,
    searchIndex: null,
    chapterCache: new Map(),
    fontSize: Number(localStorage.getItem("gh_font_size") || 17),
    filterMode: localStorage.getItem("gh_filter_mode") || "all",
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
    valid: { label: "Còn nguyên giá trị nền tảng", cls: "status-valid" },
    evolved: { label: "Đã tiến hóa công cụ & kiến trúc", cls: "status-evolved" },
    obsolete: { label: "Đã lỗi thời trước Anti-Cheat 2026", cls: "status-obsolete" },
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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
    const body = document.querySelector(".chapter-body");
    if (body) body.setAttribute("data-filter", state.filterMode);
  }

  function markChapterRead(chId) {
    state.readChapters.add(chId);
    localStorage.setItem("gh_read_chapters", JSON.stringify([...state.readChapters]));
    renderSidebar();
  }

  function updateActiveNav(routeName, chId = null) {
    document.querySelectorAll(".nav-pill").forEach((a) => {
      a.classList.toggle("active", a.dataset.route === routeName);
    });
    document.querySelectorAll(".chapter-nav-item").forEach((a) => {
      a.classList.toggle("active", chId !== null && a.dataset.chapter === chId);
    });
  }

  function renderSidebar() {
    if (!state.manifest) return;
    const groups = new Map();
    for (const ch of state.manifest.chapters) {
      if (!groups.has(ch.part)) groups.set(ch.part, []);
      groups.get(ch.part).push(ch);
    }

    let html = `
      <div class="mobile-nav-links">
        <a href="#/overview" class="chapter-nav-item">🏠 Tổng quan dự án</a>
        <a href="#/analysis-2026" class="chapter-nav-item">🛡️ Đối chiếu 2016 → 2026</a>
        <a href="#/glossary" class="chapter-nav-item">📘 Từ điển Kỹ thuật</a>
      </div>
    `;

    for (const [partName, chapters] of groups.entries()) {
      html += `<div class="sidebar-part-label">${escapeHtml(partName)}</div>`;
      for (const ch of chapters) {
        const readMark = state.readChapters.has(ch.id) ? `<span class="ch-read-dot" title="Đã đọc">✓</span>` : "";
        html += `
          <a href="#/chapter/${ch.id}" class="chapter-nav-item" data-chapter="${ch.id}">
            <span class="ch-num">${escapeHtml(ch.shortLabel)}</span>
            <span>${escapeHtml(ch.title)}</span>
            ${readMark}
          </a>
        `;
      }
    }
    els.sidebarNav.innerHTML = html;
  }

  async function renderOverview() {
    updateActiveNav("overview");
    els.tocPanel.innerHTML = `<p class="toc-title">Điều hướng nhanh</p>
      <div class="toc-stats">
        <div class="toc-stat-row"><span>Tác giả gốc</span><strong>Nick Cano (2016)</strong></div>
        <div class="toc-stat-row"><span>Cập nhật đối chiếu</span><strong>Tháng 12/2026</strong></div>
        <div class="toc-stat-row"><span>Số chương</span><strong>12 chương + Mở đầu</strong></div>
        <div class="toc-stat-row"><span>Hình minh họa</span><strong>44 hình gốc PDF</strong></div>
      </div>`;

    const m = state.manifest;
    const totalWords = m.totalWords.toLocaleString("vi-VN");
    const cardsHtml = m.chapters.map((ch) => {
      const st = STATUS_META[ch.status2026] || STATUS_META.evolved;
      return `
        <a href="#/chapter/${ch.id}" class="chapter-card">
          <div>
            <div class="chapter-card-meta">
              <span>${escapeHtml(ch.part)} · ${escapeHtml(ch.shortLabel)}</span>
              <span>${ch.wordCount.toLocaleString("vi-VN")} từ</span>
            </div>
            <h3 style="margin-top:8px;">${escapeHtml(ch.title)}</h3>
            <p style="margin-top:6px;">${escapeHtml(ch.titleEn)}</p>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;">
            <span class="status-badge ${st.cls}">${st.label}</span>
            <span style="font-size:12px;color:var(--text-muted);">${ch.conceptCount} khái niệm · ${ch.modernCount} phân tích</span>
          </div>
        </a>
      `;
    }).join("");

    els.main.innerHTML = `
      <div class="view-container">
        <section class="hero-card">
          <span class="hero-kicker">Bản dịch Tiếng Việt Đầy đủ · Chú giải Kỹ thuật & Đối chiếu 2026</span>
          <h1>Game Hacking: Phát triển Bot Tự hành cho Trò chơi Trực tuyến</h1>
          <p class="hero-lead">
            Chuyển ngữ trọn vẹn cuốn sách kinh điển của <strong>Nick Cano</strong> (No Starch Press, 2016) — từ quét bộ nhớ, hợp ngữ x86, tiêm mã, hook Direct3D đến máy trạng thái hữu hạn, A* và kỹ thuật ẩn mình. Mỗi chương được bổ sung giải nghĩa sâu cơ chế hệ điều hành/CPU và phân tích khách quan trước bối cảnh bảo mật game năm 2026.
          </p>
          <div class="hero-actions">
            <a href="#/chapter/00" class="btn-primary">Bắt đầu đọc từ Mở đầu →</a>
            <a href="#/analysis-2026" class="btn-secondary">Xem Báo cáo 2016 → 2026</a>
            <a href="#/glossary" class="btn-secondary">Tra cứu Từ điển Kỹ thuật</a>
          </div>
        </section>

        <section class="stats-grid">
          <div class="stat-card"><div class="stat-value">4 Phần / 12 Chương</div><div class="stat-label">Dịch đầy đủ 307 trang tài liệu gốc</div></div>
          <div class="stat-card"><div class="stat-value">${totalWords}</div><div class="stat-label">Từ nội dung tiếng Việt & phân tích</div></div>
          <div class="stat-card"><div class="stat-value">${m.totalConcepts}</div><div class="stat-label">Khối giải nghĩa kỹ thuật chuyên sâu</div></div>
          <div class="stat-card"><div class="stat-value">${m.totalModern}</div><div class="stat-label">Đánh giá khách quan 2016 → 2026</div></div>
        </section>

        <h2 class="section-heading">Lộ trình toàn bộ tài liệu</h2>
        <div class="roadmap-grid">${cardsHtml}</div>
      </div>
    `;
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

    const tocHtml = data.toc.map((t) =>
      `<a href="javascript:void(0)" class="toc-link level-${t.level}" data-scroll-to="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a>`
    ).join("");

    els.tocPanel.innerHTML = `
      <p class="toc-title">Trong chương này</p>
      <nav class="toc-list">${tocHtml || '<span class="toc-link">Không có tiểu mục</span>'}</nav>
      <div class="toc-stats">
        <div class="toc-stat-row"><span>Khái niệm kỹ thuật</span><strong>${data.conceptCount}</strong></div>
        <div class="toc-stat-row"><span>Đánh giá 2026</span><strong>${data.modernCount}</strong></div>
        <div class="toc-stat-row"><span>Số từ tiếng Việt</span><strong>${data.wordCount.toLocaleString("vi-VN")}</strong></div>
      </div>
    `;

    els.main.innerHTML = `
      <article class="reader-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">
            <span>${escapeHtml(chMeta.part)}</span>
            <span>•</span>
            <span>${escapeHtml(chMeta.shortLabel)}</span>
            <span class="status-badge ${st.cls}">${st.label}</span>
          </div>
          <h1>${escapeHtml(chMeta.title)}</h1>
          <p class="chapter-subtitle-en">Nguyên tác: ${escapeHtml(chMeta.titleEn)} · ~${data.wordCount.toLocaleString("vi-VN")} từ</p>

          <div class="reader-toolbar">
            <div class="toolbar-group" role="group" aria-label="Chế độ xem nội dung">
              <button class="btn-sm filter-btn" data-filter-val="all">Đầy đủ</button>
              <button class="btn-sm filter-btn" data-filter-val="translation">Chỉ bản dịch</button>
              <button class="btn-sm filter-btn" data-filter-val="insights">Khái niệm & Phân tích 2026</button>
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
          ${prevCh ? `<a href="#/chapter/${prevCh.id}" class="pager-card prev"><small>← Chương trước</small><strong>${escapeHtml(prevCh.shortLabel)}: ${escapeHtml(prevCh.title)}</strong></a>` : `<div></div>`}
          ${nextCh ? `<a href="#/chapter/${nextCh.id}" class="pager-card next"><small>Chương tiếp theo →</small><strong>${escapeHtml(nextCh.shortLabel)}: ${escapeHtml(nextCh.title)}</strong></a>` : `<div></div>`}
        </nav>
      </article>
    `;

    // Update active toolbar buttons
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
      state.fontSize = 17;
      applyReaderPrefs();
    });
    document.getElementById("font-inc")?.addEventListener("click", () => {
      state.fontSize = Math.min(22, state.fontSize + 1);
      applyReaderPrefs();
    });

    bindChapterInteractions();
    applyReaderPrefs();
    markChapterRead(chId);

    if (targetHashId) {
      const targetEl = document.getElementById(targetHashId);
      if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function bindChapterInteractions() {
    // TOC smooth scroll without mutating hash route
    document.querySelectorAll("[data-scroll-to]").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const el = document.getElementById(link.dataset.scrollTo);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Copy buttons
    document.querySelectorAll(".copy-code-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.closest(".code-wrapper")?.querySelector("pre")?.innerText || "";
        try {
          await navigator.clipboard.writeText(code);
          const old = btn.textContent;
          btn.textContent = "Đã chép ✓";
          setTimeout(() => { btn.textContent = old; }, 1500);
        } catch {
          btn.textContent = "Lỗi chép";
        }
      });
    });

    // Lightbox images
    document.querySelectorAll(".figure-img-frame").forEach((frame) => {
      frame.addEventListener("click", () => {
        const img = frame.querySelector("img");
        const cap = frame.closest("figure")?.querySelector("figcaption")?.textContent || "";
        if (!img) return;
        els.lightboxImg.src = img.src;
        els.lightboxImg.alt = img.alt;
        els.lightboxCaption.textContent = cap;
        els.lightboxModal.hidden = false;
      });
    });

    // Scrollspy for right TOC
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

    // Render KaTeX math formulas if present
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

    els.tocPanel.innerHTML = `<p class="toc-title">7 Trụ cột đối chiếu</p>
      <nav class="toc-list">${d.pillars.map((p) =>
        `<a href="javascript:void(0)" class="toc-link" data-scroll-to="pillar-${p.id}">${escapeHtml(p.title)}</a>`
      ).join("")}</nav>`;

    const pillarsHtml = d.pillars.map((p) => {
      const st = STATUS_META[p.status] || STATUS_META.evolved;
      return `
        <article class="pillar-card" id="pillar-${p.id}" data-status="${p.status}">
          <div class="pillar-head">
            <h2>${escapeHtml(p.title)}</h2>
            <span class="status-badge ${st.cls}">${escapeHtml(p.statusLabel)}</span>
          </div>
          <div class="pillar-compare">
            <div class="compare-col">
              <h4>Nhận định & Kỹ thuật trong sách (2016)</h4>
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
          <td><span class="status-badge ${st.cls}">${st.label}</span></td>
          <td>${escapeHtml(row.modern2026)}</td>
        </tr>
      `;
    }).join("");

    els.main.innerHTML = `
      <div class="view-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">Phân tích Khách quan · Cập nhật Tháng 12/2026</div>
          <h1>${escapeHtml(d.title)}</h1>
          <p class="chapter-subtitle-en">${escapeHtml(d.subtitle)}</p>
        </header>

        <div class="filter-bar">
          <button class="btn-sm active" data-status-filter="all">Tất cả (7 trụ cột)</button>
          <button class="btn-sm" data-status-filter="valid">Còn nguyên giá trị</button>
          <button class="btn-sm" data-status-filter="evolved">Tiến hóa kiến trúc</button>
          <button class="btn-sm" data-status-filter="obsolete">Lỗi thời trước AC 2026</button>
        </div>

        <div id="pillars-list">${pillarsHtml}</div>

        <h2 class="section-heading">Ma trận Đối chiếu Toàn bộ 12 Chương</h2>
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

    document.querySelectorAll("[data-scroll-to]").forEach((a) => {
      a.addEventListener("click", () => {
        document.getElementById(a.dataset.scrollTo)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    document.querySelectorAll("[data-status-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.statusFilter;
        document.querySelectorAll("[data-status-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll("#pillars-list .pillar-card").forEach((card) => {
          card.style.display = (val === "all" || card.dataset.status === val) ? "" : "none";
        });
      });
    });
  }

  async function renderGlossary() {
    updateActiveNav("glossary");
    if (!state.glossary) state.glossary = await fetchJson("./data/glossary.json");
    const g = state.glossary;

    els.tocPanel.innerHTML = `<p class="toc-title">Thống kê thuật ngữ</p>
      <div class="toc-stats">
        <div class="toc-stat-row"><span>Tổng thuật ngữ</span><strong>${g.terms.length}</strong></div>
        <div class="toc-stat-row"><span>Nhóm chủ đề</span><strong>${g.categories.length}</strong></div>
      </div>`;

    const catButtons = [`<button class="btn-sm active" data-cat="all">Tất cả</button>`]
      .concat(g.categories.map((c) => `<button class="btn-sm" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
      .join("");

    els.main.innerHTML = `
      <div class="view-container">
        <header class="chapter-header">
          <div class="chapter-eyebrow">Từ điển Kỹ thuật Song ngữ Anh – Việt</div>
          <h1>Giải nghĩa Khái niệm Cốt lõi</h1>
          <p class="chapter-subtitle-en">Hệ thống hóa các thuật ngữ phần cứng, hệ điều hành Windows, biên dịch C++, đồ họa và bảo mật xuyên suốt 12 chương.</p>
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
              <span class="status-badge ${st.cls}" style="font-size:10.5px;">${escapeHtml(t.category)}</span>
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
      els.searchResults.innerHTML = `<p class="search-hint">Nhập ít nhất 2 ký tự để tìm trên toàn bộ 12 chương, khối giải nghĩa kỹ thuật và cập nhật 2026.</p>`;
      return;
    }
    if (!state.searchIndex) return;

    const hits = [];
    for (const item of state.searchIndex) {
      const hay = `${item.title} ${item.heading} ${item.text}`.toLowerCase();
      const pos = hay.indexOf(query);
      if (pos !== -1) {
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

    els.searchOpenBtn.addEventListener("click", openSearch);
    els.searchInput.addEventListener("input", (e) => runSearch(e.target.value));
    document.querySelectorAll("[data-close-search]").forEach((el) => {
      el.addEventListener("click", () => { els.searchModal.hidden = true; });
    });
    document.querySelectorAll("[data-close-lightbox]").forEach((el) => {
      el.addEventListener("click", () => { els.lightboxModal.hidden = true; });
    });
    els.lightboxBgToggle.addEventListener("click", () => {
      els.lightboxWrap.classList.toggle("dimmed");
    });

    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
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
