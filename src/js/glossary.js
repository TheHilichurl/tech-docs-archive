import {
  ICONS,
  STATUS_META,
  STORAGE_KEYS,
  els,
  escapeHtml,
  fetchJson,
  getManifest,
  getSharedGlossary,
  showToast,
  state,
} from "./state.js";

const SKIP_ANCESTOR_SELECTOR =
  "pre, code, svg, a, button, h1, h2, h3, h4, h5, h6, .code-wrapper, .katex, .katex-display, .bm-inline-tag, .callout-header, figcaption, .glossary-term-inline, script, style";

const mobileMQ = window.matchMedia("(max-width: 768px)");

let hoverOpenTimer = null;
let hoverCloseTimer = null;
let activePopoverTermId = null;
let drawerState = {
  bookId: null,
  scope: "book",
  category: "all",
  query: "",
  highlightTermId: "",
  chapterTermIds: new Set(),
};

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isWordChar(ch) {
  if (!ch) return false;
  return /[\p{L}\p{N}_]/u.test(ch);
}

export async function loadBookGlossary(bookId) {
  if (!bookId) return null;
  if (!state.glossaryCache.has(bookId)) {
    try {
      const data = await fetchJson(`./data/books/${bookId}/glossary.json`);
      state.glossaryCache.set(bookId, data);
    } catch {
      return null;
    }
  }
  return state.glossaryCache.get(bookId);
}

function getBookMetaTitle(bookId) {
  const b = state.catalog?.books?.find((x) => x.id === bookId);
  return b?.title || bookId || "Tài liệu hiện tại";
}

function getMatchTermsForEntry(t) {
  if (Array.isArray(t.matchTerms) && t.matchTerms.length) return t.matchTerms;
  const fallback = [];
  if (t.en && t.en.length >= 3) fallback.push(t.en);
  if (t.term && t.term.length >= 4) fallback.push(t.term.replace(/\([^)]*\)/g, "").trim());
  return fallback.filter(Boolean);
}

export function clearChapterGlossaryAnnotations(bodyEl) {
  if (!bodyEl) return;
  bodyEl.querySelectorAll(".glossary-term-inline").forEach((span) => {
    const parent = span.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(span.textContent || ""), span);
    parent.normalize();
  });
  bodyEl.querySelectorAll(".glossary-code-term").forEach((codeEl) => {
    codeEl.classList.remove("glossary-code-term");
    codeEl.removeAttribute("data-term-id");
    codeEl.removeAttribute("tabindex");
    codeEl.removeAttribute("role");
    codeEl.removeAttribute("title");
  });
}

export async function annotateChapterGlossary(bodyEl, bookId, chId) {
  if (!bodyEl || !bookId) return;
  clearChapterGlossaryAnnotations(bodyEl);
  drawerState.chapterTermIds = new Set();

  const glossary = await loadBookGlossary(bookId);
  if (!glossary || !Array.isArray(glossary.terms) || !glossary.terms.length) return;

  // Track which terms naturally belong to this chapter via metadata
  for (const t of glossary.terms) {
    if (Array.isArray(t.chapters) && t.chapters.includes(chId)) {
      drawerState.chapterTermIds.add(t.id);
    }
  }

  if (!state.inlineTermsEnabled) return;

  // Build ordered phrase -> term map (prioritize terms explicitly referenced in current chapter, then longest phrases)
  const phrasePairs = [];
  const seenPhrase = new Set();
  const sortedTerms = [...glossary.terms].sort((a, b) => {
    const aInCh = Array.isArray(a.chapters) && a.chapters.includes(chId) ? 1 : 0;
    const bInCh = Array.isArray(b.chapters) && b.chapters.includes(chId) ? 1 : 0;
    return bInCh - aInCh;
  });

  for (const t of sortedTerms) {
    for (const phrase of getMatchTermsForEntry(t)) {
      const clean = String(phrase || "").trim();
      if (clean.length < 3) continue;
      const key = clean.toLowerCase();
      if (seenPhrase.has(key)) continue;
      seenPhrase.add(key);
      phrasePairs.push({ phrase: clean, key, term: t });
    }
  }
  if (!phrasePairs.length) return;

  phrasePairs.sort((a, b) => b.phrase.length - a.phrase.length);
  const phraseToTerm = new Map(phrasePairs.map((p) => [p.key, p.term]));

  // Walk prose text nodes only (strictly skipping pre/code/svg/a/headings/math/already-wrapped tags)
  // and wrap ONLY the FIRST occurrence of each term per section (delimited by H2 headings).
  const regexSrc = phrasePairs.map((p) => escapeRegExp(p.phrase)).join("|");
  if (!regexSrc) return;
  const matcher = new RegExp(regexSrc, "gi");

  const getSectionKey = (node) => {
    let top = node.parentElement;
    while (top && top.parentElement !== bodyEl) {
      top = top.parentElement;
    }
    if (!top) return 0;
    let sec = 0;
    let cur = bodyEl.firstElementChild;
    while (cur) {
      if (cur.tagName === "H2") sec++;
      if (cur === top) return sec;
      cur = cur.nextElementSibling;
    }
    return sec;
  };

  const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || node.nodeValue.trim().length < 3) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(SKIP_ANCESTOR_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  const seenPerSection = new Map();
  for (const textNode of textNodes) {
    const secKey = getSectionKey(textNode);
    let seenInSec = seenPerSection.get(secKey);
    if (!seenInSec) {
      seenInSec = new Set();
      seenPerSection.set(secKey, seenInSec);
    }

    const text = textNode.nodeValue;
    matcher.lastIndex = 0;
    const matches = [];
    let m;
    while ((m = matcher.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const before = start > 0 ? text[start - 1] : "";
      const after = end < text.length ? text[end] : "";
      if (isWordChar(before) || isWordChar(after)) continue;

      const term = phraseToTerm.get(m[0].toLowerCase());
      if (!term) continue;
      // Avoid accidental lowercase match for uppercase short acronyms (e.g. DMA, AoB, TLB, ROP)
      if (m[0].length <= 4 && /^[a-z]+$/.test(m[0]) && /^[A-Z0-9]+$/.test(phrasePairs.find((p) => p.key === m[0].toLowerCase())?.phrase || "")) {
        continue;
      }

      if (seenInSec.has(term.id)) continue;
      seenInSec.add(term.id);

      matches.push({ start, end, matchedText: m[0], term });
      drawerState.chapterTermIds.add(term.id);
    }

    if (!matches.length) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const hit of matches) {
      if (hit.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, hit.start)));
      }
      const span = document.createElement("span");
      span.className = "glossary-term-inline";
      span.dataset.termId = hit.term.id;
      span.tabIndex = 0;
      span.setAttribute("role", "button");
      span.textContent = hit.matchedText;
      frag.appendChild(span);
      cursor = hit.end;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }
}

export function hideTermPopover() {
  clearTimeout(hoverOpenTimer);
  clearTimeout(hoverCloseTimer);
  activePopoverTermId = null;
  if (els.termPopover) els.termPopover.hidden = true;
}

export function showTermPopover(termObj, anchorRectOrEl, bookId = state.activeBookId) {
  const pop = els.termPopover;
  if (!pop || !termObj) return;

  const rect = typeof anchorRectOrEl?.getBoundingClientRect === "function"
    ? anchorRectOrEl.getBoundingClientRect()
    : anchorRectOrEl;
  if (!rect) return;

  const bookTitle = getBookMetaTitle(bookId);
  const shortBook = bookTitle.length > 42 ? `${bookTitle.slice(0, 42)}…` : bookTitle;
  const st = STATUS_META[termObj.status2026] || STATUS_META.valid;
  const chLinks = (termObj.chapters || [])
    .map((c) => {
      const isCur = c === state.currentChapterId;
      return `<a href="#/book/${escapeHtml(bookId)}/chapter/${escapeHtml(c)}" class="backlink-pill ${isCur ? "is-current" : ""}" data-pop-ch>Ch.${escapeHtml(c)}</a>`;
    })
    .join(" ");

  pop.innerHTML = `
    <div class="term-pop-head">
      <div class="term-pop-badges">
        <span class="status-badge ${st.cls}" style="font-size:10.5px;"><span class="status-dot"></span>${escapeHtml(termObj.category || "Thuật ngữ")}</span>
      </div>
      <button type="button" class="term-pop-close" data-close-term-pop aria-label="Đóng khung giải nghĩa">&times;</button>
    </div>
    <div class="term-pop-body">
      <div class="term-pop-en">${escapeHtml(termObj.en || "")}</div>
      <h4 class="term-pop-title">${escapeHtml(termObj.term || "")}</h4>
      <p class="term-pop-summary">${escapeHtml(termObj.summary || "")}</p>
      ${termObj.deepDive ? `<p class="term-pop-deep">${escapeHtml(termObj.deepDive)}</p>` : ""}
    </div>
    <div class="term-pop-foot">
      <div class="term-pop-book">
        <span>Từ điển: <strong>${escapeHtml(shortBook)}</strong></span>
        ${chLinks ? `<span class="term-pop-chs">${chLinks}</span>` : ""}
      </div>
      <button type="button" class="btn-sm active" data-open-term-in-drawer="${escapeHtml(termObj.id)}">Mở ngăn Từ điển sách →</button>
    </div>
  `;

  pop.hidden = false;
  activePopoverTermId = termObj.id;

  // Position cleanly within viewport bounds (mobile & desktop safe)
  const popW = Math.min(410, window.innerWidth - 24);
  pop.style.width = `${popW}px`;
  const popH = pop.offsetHeight || 260;

  let left = rect.left + rect.width / 2 - popW / 2;
  left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));

  let top = rect.bottom + 10;
  if (top + popH > window.innerHeight - 14 && rect.top - popH - 10 > 62) {
    top = rect.top - popH - 10;
  } else if (top + popH > window.innerHeight - 14) {
    top = Math.max(66, window.innerHeight - popH - 14);
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  pop.querySelector("[data-close-term-pop]")?.addEventListener("click", hideTermPopover);
  pop.querySelectorAll("[data-pop-ch]").forEach((a) => {
    a.addEventListener("click", hideTermPopover);
  });
  pop.querySelector("[data-open-term-in-drawer]")?.addEventListener("click", () => {
    const tid = termObj.id;
    hideTermPopover();
    openGlossaryDrawer({ bookId, termId: tid, scope: "book" });
  });
}

export function isGlossaryDrawerOpen() {
  return Boolean(els.glossaryDrawer && !els.glossaryDrawer.hidden);
}

export function closeGlossaryDrawer() {
  if (!els.glossaryDrawer) return;
  els.glossaryDrawer.hidden = true;
  document.body.classList.remove("glossary-drawer-open");
}

function scrollToTermInCurrentChapter(termObj) {
  const bodyEl = document.querySelector(".chapter-body");
  if (!bodyEl || !termObj) return false;

  // 1. Direct match on annotated inline term or code term
  const direct = bodyEl.querySelector(`[data-term-id="${CSS.escape(termObj.id)}"]`);
  if (direct) {
    const y = direct.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    direct.classList.remove("resume-flash");
    void direct.offsetWidth;
    direct.classList.add("resume-flash");
    return true;
  }

  // 2. Fallback: find first block containing any matchTerm or en/term text
  const needles = getMatchTermsForEntry(termObj).map((x) => x.toLowerCase());
  for (const blk of bodyEl.children) {
    const txt = (blk.textContent || "").toLowerCase();
    if (needles.some((nd) => nd.length >= 3 && txt.includes(nd))) {
      const y = blk.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      blk.classList.remove("resume-flash");
      void blk.offsetWidth;
      blk.classList.add("resume-flash");
      return true;
    }
  }
  return false;
}

async function paintGlossaryDrawerBody() {
  const drawer = els.glossaryDrawer;
  if (!drawer) return;
  const bookId = drawerState.bookId || state.activeBookId;
  const g = await loadBookGlossary(bookId);
  const listEl = drawer.querySelector("#gd-list");
  const catsEl = drawer.querySelector("#gd-cats");
  const scopeEl = drawer.querySelector("#gd-scopes");
  if (!listEl || !g) return;

  const inChapterView = document.body.dataset.view === "chapter" && Boolean(state.currentChapterId);
  const chTerms = inChapterView
    ? g.terms.filter((t) => drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId))
    : [];

  let sgData = null;
  if (drawerState.scope === "global") {
    sgData = await getSharedGlossary().catch(() => null);
  }
  const sharedCount = state.catalog?.sharedGlossaryCount || sgData?.terms?.length || "";

  if (scopeEl) {
    scopeEl.innerHTML = inChapterView
      ? `
        <button type="button" class="scope-pill ${drawerState.scope === "chapter" ? "active" : ""}" data-gd-scope="chapter">Chương này (${chTerms.length})</button>
        <button type="button" class="scope-pill ${drawerState.scope === "book" ? "active" : ""}" data-gd-scope="book">Cuốn này (${g.terms.length})</button>
        <button type="button" class="scope-pill ${drawerState.scope === "global" ? "active" : ""}" data-gd-scope="global">Toàn kho${sharedCount ? ` (${sharedCount})` : ""}</button>
      `
      : `
        <button type="button" class="scope-pill ${drawerState.scope !== "global" ? "active" : ""}" data-gd-scope="book">Cuốn này (${g.terms.length})</button>
        <button type="button" class="scope-pill ${drawerState.scope === "global" ? "active" : ""}" data-gd-scope="global">Toàn kho${sharedCount ? ` (${sharedCount})` : ""}</button>
      `;

    scopeEl.querySelectorAll("[data-gd-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        drawerState.scope = btn.dataset.gdScope;
        drawerState.category = "all";
        drawerState.highlightTermId = "";
        paintGlossaryDrawerBody();
      });
    });
  }

  const baseTerms = drawerState.scope === "global"
    ? (sgData?.terms || [])
    : ((inChapterView && drawerState.scope === "chapter") ? chTerms : g.terms);

  if (catsEl) {
    const cats = [...new Set(baseTerms.map((t) => t.category).filter(Boolean))];
    if (drawerState.category !== "all" && !cats.includes(drawerState.category)) {
      drawerState.category = "all";
    }
    catsEl.innerHTML = [`<button type="button" class="btn-sm ${drawerState.category === "all" ? "active" : ""}" data-gd-cat="all">Tất cả (${baseTerms.length})</button>`]
      .concat(cats.map((c) => `<button type="button" class="btn-sm ${drawerState.category === c ? "active" : ""}" data-gd-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`))
      .join("");
    catsEl.querySelectorAll("[data-gd-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        drawerState.category = btn.dataset.gdCat;
        paintGlossaryDrawerBody();
      });
    });
  }

  const q = drawerState.query.trim().toLowerCase();
  const filtered = baseTerms.filter((t) => {
    const matchCat = drawerState.category === "all" || t.category === drawerState.category;
    if (!matchCat) return false;
    if (!q) return true;
    const hay = `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")} ${t.category || ""} ${t.summary || ""} ${t.deepDive || ""}`.toLowerCase();
    return hay.includes(q);
  });

  let html = filtered.map((t) => {
    const st = STATUS_META[t.status2026] || STATUS_META.valid;
    const isTarget = drawerState.highlightTermId && drawerState.highlightTermId === t.id;
    const chPills = drawerState.scope === "global"
      ? (t.backlinks || []).slice(0, 4).map((b) => `<a href="#/book/${escapeHtml(b.bookId)}/chapter/${escapeHtml(b.chapters?.[0]?.id || "01")}" class="backlink-pill" data-gd-ch-jump>${escapeHtml(b.bookTitle.slice(0, 22))}</a>`).join(" ")
      : (t.chapters || [])
          .map((c) => `<a href="#/book/${escapeHtml(bookId)}/chapter/${escapeHtml(c)}" class="backlink-pill ${c === state.currentChapterId ? "is-current" : ""}" data-gd-ch-jump>Ch.${escapeHtml(c)}</a>`)
          .join(" ");
    const inCurCh = drawerState.scope !== "global" && inChapterView && (drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId));

    return `
      <article class="gd-term-card ${isTarget ? "is-highlighted" : ""}" data-gd-term-id="${escapeHtml(t.id)}">
        <div class="gd-term-top">
          <span class="glossary-en">${escapeHtml(t.en || "")}</span>
          <span class="status-badge ${st.cls}" style="font-size:10.5px;"><span class="status-dot"></span>${escapeHtml(t.category || "Thuật ngữ")}</span>
        </div>
        <h4>${escapeHtml(t.term || "")}</h4>
        <p class="gd-term-summary"><strong>Tóm tắt:</strong> ${escapeHtml(t.summary || "")}</p>
        ${t.deepDive ? `<p class="gd-term-deep">${escapeHtml(t.deepDive)}</p>` : ""}
        <div class="gd-term-foot">
          <div class="gd-term-chs">${chPills}</div>
          ${inCurCh ? `<button type="button" class="btn-sm" data-gd-locate="${escapeHtml(t.id)}">Tìm trên trang đọc</button>` : ""}
        </div>
      </article>
    `;
  }).join("");

  // Zero-dead-end helper: if user typed/selected a general CS term not in this book's glossary, show clearly-separated foundational fallback
  if (!filtered.length && q.length >= 2) {
    let fallbackHtml = "";
    try {
      const sg = await getSharedGlossary();
      const extra = (sg?.terms || []).filter((t) => {
        const hay = `${t.term} ${t.en} ${(t.aliases || []).join(" ")} ${t.summary || ""}`.toLowerCase();
        return hay.includes(q);
      }).slice(0, 5);
      if (extra.length) {
        fallbackHtml = `
          <div class="gd-fallback-box">
            <div class="gd-fallback-title">Gợi ý bổ trợ ngoài từ điển riêng của cuốn sách này (${extra.length})</div>
            ${extra.map((t) => `
              <article class="gd-term-card is-fallback">
                <div class="gd-term-top">
                  <span class="glossary-en">${escapeHtml(t.en || "")}</span>
                  <span class="mini-tag">${escapeHtml(t.category || "Nền tảng")}</span>
                </div>
                <h4>${escapeHtml(t.term || "")}</h4>
                <p class="gd-term-summary">${escapeHtml(t.summary || "")}</p>
                ${t.deepDive ? `<p class="gd-term-deep">${escapeHtml(t.deepDive)}</p>` : ""}
              </article>
            `).join("")}
          </div>
        `;
      }
    } catch {}
    html = `
      <div class="gd-empty">
        <p>Không có mục khớp <strong>“${escapeHtml(drawerState.query)}”</strong> trong từ điển riêng của cuốn sách này.</p>
        ${drawerState.scope === "chapter" ? `<button type="button" class="btn-sm active" id="gd-expand-to-book">Tìm trên toàn bộ cuốn sách này →</button>` : ""}
      </div>
      ${fallbackHtml}
    `;
  } else if (!filtered.length) {
    html = `<div class="gd-empty"><p>Chương này chưa gắn thuật ngữ riêng nào. Chuyển sang <strong>Toàn bộ sách này</strong> để xem đầy đủ.</p></div>`;
  }

  listEl.innerHTML = html;

  listEl.querySelector("#gd-expand-to-book")?.addEventListener("click", () => {
    drawerState.scope = "book";
    paintGlossaryDrawerBody();
  });

  listEl.querySelectorAll("[data-gd-ch-jump]").forEach((a) => {
    a.addEventListener("click", closeGlossaryDrawer);
  });

  listEl.querySelectorAll("[data-gd-locate]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const term = g.terms.find((x) => x.id === btn.dataset.gdLocate);
      closeGlossaryDrawer();
      if (!scrollToTermInCurrentChapter(term)) {
        showToast("Thuật ngữ này được đề cập gián tiếp trong chương.");
      }
    });
  });

  if (drawerState.highlightTermId) {
    const targetCard = listEl.querySelector(`[data-gd-term-id="${CSS.escape(drawerState.highlightTermId)}"]`);
    if (targetCard) {
      targetCard.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
}

export async function openGlossaryDrawer(opts = {}) {
  const drawer = els.glossaryDrawer;
  if (!drawer) return;

  const bookId = opts.bookId || state.activeBookId;
  if (!bookId) {
    showToast("Hãy mở một cuốn sách để tra cứu từ điển riêng của cuốn đó.");
    return;
  }

  const g = await loadBookGlossary(bookId);
  if (!g) {
    showToast("Tài liệu này chưa có tệp từ điển riêng.");
    return;
  }

  hideTermPopover();
  document.body.classList.remove("mobile-bars-hidden");
  window.dispatchEvent(new CustomEvent("td:hide-selection-bar"));
  const manifest = await getManifest(bookId).catch(() => null);
  const bookTitle = manifest?.title || getBookMetaTitle(bookId);
  const inChapterView = document.body.dataset.view === "chapter" && Boolean(state.currentChapterId);
  const hasChTerms = inChapterView && g.terms.some((t) => drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId));

  drawerState.bookId = bookId;
  drawerState.query = opts.query ?? "";
  drawerState.highlightTermId = opts.termId ?? "";
  drawerState.category = "all";
  if (opts.scope && opts.scope !== "auto") {
    drawerState.scope = opts.scope;
  } else {
    drawerState.scope = (!drawerState.query && !drawerState.highlightTermId && hasChTerms) ? "chapter" : "book";
  }

  const titleEl = drawer.querySelector("#gd-book-title");
  const fullLinkEl = drawer.querySelector("#gd-full-page-link");
  const searchEl = drawer.querySelector("#gd-search-input");

  if (titleEl) titleEl.textContent = bookTitle;
  if (fullLinkEl) fullLinkEl.href = `#/book/${bookId}/glossary`;
  if (searchEl) searchEl.value = drawerState.query;

  drawer.hidden = false;
  document.body.classList.add("glossary-drawer-open");

  await paintGlossaryDrawerBody();
  if (searchEl && !opts.termId) {
    setTimeout(() => searchEl.focus(), 40);
  }
}

export async function lookupSelectionText(rawText, selectionRect) {
  const q = String(rawText || "").trim();
  const bookId = state.activeBookId;
  if (!q || !bookId) return;

  const g = await loadBookGlossary(bookId);
  if (g && Array.isArray(g.terms)) {
    const low = q.toLowerCase();
    // 1. Exact match against precomputed matchTerms, en, or base Vietnamese title
    let exact = g.terms.find((t) =>
      getMatchTermsForEntry(t).some((m) => m.toLowerCase() === low) ||
      (t.en || "").toLowerCase() === low ||
      (t.term || "").toLowerCase() === low
    );
    // 2. Single strong substring match in title/en/matchTerms
    if (!exact) {
      const partial = g.terms.filter((t) => {
        const hay = `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")}`.toLowerCase();
        return hay.includes(low);
      });
      if (partial.length === 1) exact = partial[0];
    }

    if (exact && selectionRect && !mobileMQ.matches) {
      showTermPopover(exact, selectionRect, bookId);
      return;
    }
    if (exact && mobileMQ.matches) {
      await openGlossaryDrawer({ bookId, termId: exact.id, scope: "book" });
      return;
    }
  }

  // On mobile, auto-switch to global tab if book has zero partial matches for this query
  const low = q.toLowerCase();
  const hasBookMatch = Boolean(g?.terms?.some((t) =>
    `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")} ${t.summary || ""}`.toLowerCase().includes(low)
  ));
  await openGlossaryDrawer({ bookId, query: q, scope: hasBookMatch ? "book" : "global" });
  if (!hasBookMatch && mobileMQ.matches) {
    showToast("Không có trong sách này · Đã chuyển sang Toàn kho");
  }
}

export function toggleInlineTermsHighlighting() {
  state.inlineTermsEnabled = !state.inlineTermsEnabled;
  localStorage.setItem(STORAGE_KEYS.inlineTerms, state.inlineTermsEnabled ? "1" : "0");
  hideTermPopover();
  const bodyEl = document.querySelector(".chapter-body");
  if (bodyEl && state.activeBookId && state.currentChapterId) {
    annotateChapterGlossary(bodyEl, state.activeBookId, state.currentChapterId);
  }
  const btn = document.getElementById("toolbar-inline-terms-btn");
  if (btn) btn.classList.toggle("active", state.inlineTermsEnabled);
  showToast(state.inlineTermsEnabled ? "Đã bật gạch chân tra nhanh thuật ngữ trong bài đọc." : "Đã tắt gạch chân thuật ngữ (vẫn có thể bôi đen → Tra từ hoặc bấm G).");
}

export function initGlossaryUi() {
  // Topbar quick book-glossary drawer toggle
  els.glossaryDrawerBtn?.addEventListener("click", () => {
    if (isGlossaryDrawerOpen()) closeGlossaryDrawer();
    else openGlossaryDrawer({ bookId: state.activeBookId, scope: "auto" });
  });

  // Drawer controls
  document.querySelectorAll("[data-close-glossary-drawer]").forEach((el) => {
    el.addEventListener("click", closeGlossaryDrawer);
  });
  els.glossaryDrawer?.querySelector("#gd-full-page-link")?.addEventListener("click", closeGlossaryDrawer);
  els.glossaryDrawer?.querySelector("#gd-search-input")?.addEventListener("input", (e) => {
    drawerState.query = e.target.value;
    drawerState.highlightTermId = "";
    if (drawerState.query.trim().length > 0 && drawerState.scope === "chapter") {
      // Automatically search whole book when typing a query for broader recall
      drawerState.scope = "book";
    }
    paintGlossaryDrawerBody();
  });

  // Event delegation for inline terms & inline code terms inside reader
  els.main?.addEventListener("click", async (e) => {
    const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
    if (!hit) return;
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    e.stopPropagation();
    const tid = hit.dataset.termId;
    if (!tid || !state.activeBookId) return;

    // On Mobile (<= 768px), 1 tap opens the 58dvh Bottom Sheet highlighted at the term
    if (mobileMQ.matches) {
      await openGlossaryDrawer({ bookId: state.activeBookId, termId: tid, scope: "book" });
      return;
    }

    if (activePopoverTermId === tid && !els.termPopover.hidden) {
      hideTermPopover();
      return;
    }
    const g = await loadBookGlossary(state.activeBookId);
    const term = g?.terms?.find((t) => t.id === tid);
    if (term) showTermPopover(term, hit, state.activeBookId);
  });

  els.main?.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
    if (!hit) return;
    e.preventDefault();
    const g = await loadBookGlossary(state.activeBookId);
    const term = g?.terms?.find((t) => t.id === hit.dataset.termId);
    if (term) showTermPopover(term, hit, state.activeBookId);
  });

  // Desktop hover preview (only on fine pointers to avoid sticky hover on touchscreens)
  const isFinePointer = window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches;
  if (isFinePointer) {
    els.main?.addEventListener("mouseover", (e) => {
      const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
      if (!hit) return;
      clearTimeout(hoverCloseTimer);
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = setTimeout(async () => {
        const g = await loadBookGlossary(state.activeBookId);
        const term = g?.terms?.find((t) => t.id === hit.dataset.termId);
        if (term) showTermPopover(term, hit, state.activeBookId);
      }, 280);
    });

    els.main?.addEventListener("mouseout", (e) => {
      const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
      if (!hit) return;
      clearTimeout(hoverOpenTimer);
      hoverCloseTimer = setTimeout(() => {
        if (!els.termPopover?.matches(":hover")) hideTermPopover();
      }, 260);
    });

    els.termPopover?.addEventListener("mouseenter", () => clearTimeout(hoverCloseTimer));
    els.termPopover?.addEventListener("mouseleave", () => {
      hoverCloseTimer = setTimeout(hideTermPopover, 220);
    });
  }

  // Click outside popover closes it
  document.addEventListener("click", (e) => {
    if (!els.termPopover || els.termPopover.hidden) return;
    if (e.target.closest("#term-popover") || e.target.closest(".glossary-term-inline, .glossary-code-term") || e.target.closest("#selection-mark-bar")) {
      return;
    }
    hideTermPopover();
  });
}
