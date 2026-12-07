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

const KNOWN_TERMS_KEY = "techdocs_known_terms";
const SKIP_ANCESTOR_SELECTOR =
  "pre, code, svg, math, a, button, h1, h2, h3, h4, h5, h6, .code-wrapper, .lab-trigger-card, .katex, .katex-display, .bm-inline-tag, .callout-header, figcaption, .glossary-term-inline, .glossary-term, script, style";
const CODE_SKIP_ANCESTOR_SELECTOR =
  "pre, svg, math, a, button, h1, h2, h3, h4, h5, h6, .code-wrapper, .lab-trigger-card, .katex, .katex-display, .bm-inline-tag, .callout-header, figcaption, .glossary-term-inline, script, style";
const PROSE_ANCESTOR_SELECTOR = "p, li, td, th, blockquote, dd";
const PURE_ACRONYM_RE = /^[A-Z][A-Z0-9]{1,5}$/;
const MIXED_COLLIDE_CS = new Set(["CoW", "RoPE", "OoO", "SoA", "AoS", "Smi", "L1d", "L1i", "W^X", "Drop", "Pod", "Eio", "MoE"]);

const mobileMQ = window.matchMedia("(max-width: 768px)");

let hoverOpenTimer = null;
let hoverCloseTimer = null;
let activePopoverTermId = null;
let compiledMatcherCache = null;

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

// --- Known Terms Persistence (localStorage: techdocs_known_terms) ---
export function getKnownTermIds() {
  try {
    const raw = localStorage.getItem(KNOWN_TERMS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveKnownTermIds(knownSet) {
  try {
    localStorage.setItem(KNOWN_TERMS_KEY, JSON.stringify([...knownSet].sort()));
  } catch {
    // Ignore storage quota issues
  }
}

export function isTermKnown(termId) {
  if (!termId) return false;
  return getKnownTermIds().has(String(termId));
}

function unwrapKnownTermInReader(termId) {
  const bodyEl = document.querySelector(".chapter-body");
  if (!bodyEl || !termId) return;
  const escapedId = CSS.escape(String(termId));
  bodyEl.querySelectorAll(`.glossary-term-inline[data-term-id="${escapedId}"]`).forEach((span) => {
    const parent = span.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(span.textContent || ""), span);
    parent.normalize();
  });
  bodyEl.querySelectorAll(`.glossary-code-term[data-term-id="${escapedId}"]`).forEach((codeEl) => {
    codeEl.classList.remove("glossary-term", "glossary-code-term");
    codeEl.removeAttribute("data-term-id");
    codeEl.removeAttribute("data-term-source");
    codeEl.removeAttribute("tabindex");
    codeEl.removeAttribute("role");
    codeEl.removeAttribute("title");
  });
}

export function markTermKnown(termId) {
  if (!termId) return;
  const id = String(termId);
  const set = getKnownTermIds();
  set.add(id);
  saveKnownTermIds(set);
  compiledMatcherCache = null;

  unwrapKnownTermInReader(id);
  if (activePopoverTermId === id) hideTermPopover();
  if (isGlossaryDrawerOpen()) paintGlossaryDrawerBody();

  window.dispatchEvent(new CustomEvent("td:known-terms-changed", { detail: { termId: id, known: true } }));
  showToast("Đã đánh dấu đã biết — ẩn gạch chân thuật ngữ này.", {
    label: "Hoàn tác",
    onClick: () => unmarkTermKnown(id),
  });
}

export function unmarkTermKnown(termId) {
  if (!termId) return;
  const id = String(termId);
  const set = getKnownTermIds();
  if (!set.delete(id)) return;
  saveKnownTermIds(set);
  compiledMatcherCache = null;

  const bodyEl = document.querySelector(".chapter-body");
  if (document.body.dataset.view === "chapter" && bodyEl && state.activeBookId && state.currentChapterId) {
    annotateChapterGlossary(bodyEl, state.activeBookId, state.currentChapterId);
  }
  if (isGlossaryDrawerOpen()) paintGlossaryDrawerBody();

  window.dispatchEvent(new CustomEvent("td:known-terms-changed", { detail: { termId: id, known: false } }));
  showToast("Đã bỏ đánh dấu đã biết — khôi phục tra cứu thuật ngữ.");
}

export function toggleTermKnown(termId) {
  if (isTermKnown(termId)) {
    unmarkTermKnown(termId);
    return false;
  }
  markTermKnown(termId);
  return true;
}

// --- Data Loaders ---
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
  const phrases = [];
  if (Array.isArray(t.matchTerms) && t.matchTerms.length) {
    phrases.push(...t.matchTerms);
  }
  if (Array.isArray(t.aliases) && t.aliases.length) {
    phrases.push(...t.aliases);
  }
  if (t.en && t.en.length >= 2) phrases.push(t.en);
  if (t.term) {
    const base = String(t.term).replace(/\([^)]*\)/g, "").trim();
    if (base.length >= 3) phrases.push(base);
  }
  return [...new Set(phrases.map((x) => String(x || "").trim()).filter(Boolean))];
}

function isCaseSensitivePhrase(str) {
  return PURE_ACRONYM_RE.test(str) || MIXED_COLLIDE_CS.has(str);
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
    codeEl.classList.remove("glossary-term", "glossary-code-term");
    codeEl.removeAttribute("data-term-id");
    codeEl.removeAttribute("data-term-source");
    codeEl.removeAttribute("tabindex");
    codeEl.removeAttribute("role");
    codeEl.removeAttribute("title");
  });
}

function getCompiledMatchers(bookId, chId, bookTerms, sharedTerms, knownSet) {
  const cacheSig = `${bookId}::${chId}::${[...knownSet].sort().join(",")}`;
  if (compiledMatcherCache && compiledMatcherCache.sig === cacheSig) {
    return compiledMatcherCache;
  }

  const csMap = new Map();
  const ciMap = new Map();

  const sharedById = new Map();
  for (const st of sharedTerms) {
    if (st?.id) sharedById.set(st.id, st);
  }
  const mergedSharedIds = new Set();

  // Prioritize per-book current chapter terms, merging shared aliases/matchTerms when IDs overlap
  const sortedBookTerms = [...bookTerms]
    .sort((a, b) => {
      const aInCh = Array.isArray(a.chapters) && a.chapters.includes(chId) ? 1 : 0;
      const bInCh = Array.isArray(b.chapters) && b.chapters.includes(chId) ? 1 : 0;
      return bInCh - aInCh;
    })
    .map((bt) => {
      const st = bt?.id ? sharedById.get(bt.id) : null;
      if (!st) return { ...bt, _source: "book" };
      mergedSharedIds.add(bt.id);
      const mergedMatchTerms = [...new Set([...(bt.matchTerms || []), ...(st.matchTerms || [])])];
      const mergedAliases = [...new Set([...(bt.aliases || []), ...(st.aliases || [])])];
      return {
        ...st,
        ...bt,
        matchTerms: mergedMatchTerms,
        aliases: mergedAliases,
        analogy: bt.analogy || st.analogy,
        seeAlso: bt.seeAlso || st.seeAlso,
        _source: "book",
      };
    });

  const taggedShared = sharedTerms
    .filter((t) => t?.id && !mergedSharedIds.has(t.id))
    .map((t) => ({ ...t, _source: "shared" }));
  const allCandidates = [...sortedBookTerms, ...taggedShared];

  for (const t of allCandidates) {
    if (!t?.id || knownSet.has(String(t.id))) continue;

    for (const phrase of getMatchTermsForEntry(t)) {
      if (phrase.length < 2) continue;
      if (phrase.length === 2 && !PURE_ACRONYM_RE.test(phrase)) continue;

      if (isCaseSensitivePhrase(phrase)) {
        if (!csMap.has(phrase)) csMap.set(phrase, t);
      } else {
        const low = phrase.toLowerCase();
        if (!ciMap.has(low)) ciMap.set(low, { phrase, term: t });
      }
    }
  }

  const csList = [...csMap.keys()].sort((a, b) => b.length - a.length);
  const ciList = [...ciMap.values()].map((v) => v.phrase).sort((a, b) => b.length - a.length);

  let reCS = null;
  let reCI = null;
  if (csList.length) {
    reCS = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${csList.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}_])`, "gu");
  }
  if (ciList.length) {
    reCI = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${ciList.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  }

  compiledMatcherCache = { sig: cacheSig, reCS, reCI, csMap, ciMap };
  return compiledMatcherCache;
}

export async function annotateChapterGlossary(bodyEl, bookId, chId) {
  if (!bodyEl || !bookId) return;
  clearChapterGlossaryAnnotations(bodyEl);
  drawerState.chapterTermIds = new Set();

  const [glossary, shared] = await Promise.all([
    loadBookGlossary(bookId),
    getSharedGlossary().catch(() => null),
  ]);

  const bookTerms = Array.isArray(glossary?.terms) ? glossary.terms : [];
  const sharedTerms = Array.isArray(shared?.terms) ? shared.terms : [];

  for (const t of bookTerms) {
    if (Array.isArray(t.chapters) && t.chapters.includes(chId)) {
      drawerState.chapterTermIds.add(t.id);
    }
  }

  if (!state.inlineTermsEnabled) return;

  const knownSet = getKnownTermIds();
  const { reCS, reCI, csMap, ciMap } = getCompiledMatchers(bookId, chId, bookTerms, sharedTerms, knownSet);
  const t0 = performance.now();
  if (!reCS && !reCI) {
    window.__tdLastAnnotateMs = Math.round((performance.now() - t0) * 100) / 100;
    return;
  }

  const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || node.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(SKIP_ANCESTOR_SELECTOR)) return NodeFilter.FILTER_REJECT;
      if (!parent.closest(PROSE_ANCESTOR_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);

  for (const textNode of textNodes) {
    const text = textNode.nodeValue;
    const rawHits = [];

    if (reCS) {
      reCS.lastIndex = 0;
      let m;
      while ((m = reCS.exec(text)) !== null) {
        const term = csMap.get(m[0]);
        if (term) rawHits.push({ start: m.index, end: m.index + m[0].length, matchedText: m[0], term, prio: 2 });
      }
    }

    if (reCI) {
      reCI.lastIndex = 0;
      let m;
      while ((m = reCI.exec(text)) !== null) {
        const found = ciMap.get(m[0].toLowerCase());
        if (found?.term) {
          rawHits.push({ start: m.index, end: m.index + m[0].length, matchedText: m[0], term: found.term, prio: 1 });
        }
      }
    }

    if (!rawHits.length) continue;

    rawHits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start) || b.prio - a.prio);
    const matches = [];
    let lastEnd = -1;
    for (const hit of rawHits) {
      if (hit.start < lastEnd) continue;
      matches.push(hit);
      lastEnd = hit.end;
      if (hit.term._source === "book") {
        drawerState.chapterTermIds.add(hit.term.id);
      }
    }

    if (!matches.length) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const hit of matches) {
      if (hit.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, hit.start)));
      }
      const span = document.createElement("span");
      span.className = "glossary-term glossary-term-inline";
      span.dataset.termId = hit.term.id;
      span.dataset.termSource = hit.term._source;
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

  bodyEl.querySelectorAll("code").forEach((codeEl) => {
    if (codeEl.children.length > 0) return;
    if (codeEl.closest(CODE_SKIP_ANCESTOR_SELECTOR)) return;
    if (!codeEl.closest(PROSE_ANCESTOR_SELECTOR)) return;
    const raw = (codeEl.textContent || "").trim();
    if (!raw || raw.length < 2 || raw.length > 54) return;
    const matched = csMap.get(raw) || ciMap.get(raw.toLowerCase())?.term || null;
    if (!matched || knownSet.has(String(matched.id))) return;
    codeEl.classList.add("glossary-term", "glossary-code-term");
    codeEl.dataset.termId = matched.id;
    codeEl.dataset.termSource = matched._source;
    codeEl.tabIndex = 0;
    codeEl.setAttribute("role", "button");
    if (matched._source === "book") {
      drawerState.chapterTermIds.add(matched.id);
    }
  });

  window.__tdLastAnnotateMs = Math.round((performance.now() - t0) * 100) / 100;
}

async function resolveTermById(termId, bookId, preferredSource = "") {
  if (!termId) return null;
  const [g, sg] = await Promise.all([
    loadBookGlossary(bookId),
    getSharedGlossary().catch(() => null),
  ]);

  const inBook = g?.terms?.find((t) => t.id === termId);
  const inShared = sg?.terms?.find((t) => t.id === termId);

  if (preferredSource === "shared" && inShared) {
    return { term: inShared, source: "shared" };
  }
  if (inBook) {
    return { term: { ...inShared, ...inBook, analogy: inBook.analogy || inShared?.analogy, seeAlso: inBook.seeAlso || inShared?.seeAlso }, source: "book" };
  }
  if (inShared) {
    return { term: inShared, source: "shared" };
  }
  return null;
}

export function hideTermPopover() {
  clearTimeout(hoverOpenTimer);
  clearTimeout(hoverCloseTimer);
  activePopoverTermId = null;
  if (els.termPopover) els.termPopover.hidden = true;
}

export function showTermPopover(termObj, anchorRectOrEl, bookId = state.activeBookId, source = "book") {
  const pop = els.termPopover;
  if (!pop || !termObj) return;

  const rect = typeof anchorRectOrEl?.getBoundingClientRect === "function"
    ? anchorRectOrEl.getBoundingClientRect()
    : anchorRectOrEl;
  if (!rect) return;

  const bookTitle = source === "shared" ? "Từ điển Khái niệm Chung" : getBookMetaTitle(bookId);
  const shortBook = bookTitle.length > 40 ? `${bookTitle.slice(0, 40)}…` : bookTitle;
  const st = STATUS_META[termObj.status2026] || STATUS_META.valid;
  const known = isTermKnown(termObj.id);

  const chLinks = source === "book"
    ? (termObj.chapters || [])
        .map((c) => `<a href="#/book/${escapeHtml(bookId)}/chapter/${escapeHtml(c)}" class="backlink-pill ${c === state.currentChapterId ? "is-current" : ""}" data-pop-ch>Ch.${escapeHtml(c)}</a>`)
        .join(" ")
    : "";

  const sa = termObj.seeAlso;
  const seeAlsoHtml = sa?.book && sa?.chapter
    ? `<a href="#/book/${escapeHtml(sa.book)}/chapter/${escapeHtml(sa.chapter)}" class="backlink-pill" data-pop-ch>Đọc sâu: ${escapeHtml(sa.label || `${sa.book} · Ch.${sa.chapter}`)} →</a>`
    : "";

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
      ${termObj.analogy ? `<div class="glossary-analogy"><strong>Hình dung:</strong> ${escapeHtml(termObj.analogy)}</div>` : ""}
      ${termObj.deepDive ? `<p class="term-pop-deep">${escapeHtml(termObj.deepDive)}</p>` : ""}
    </div>
    <div class="term-pop-foot">
      <div class="term-pop-book">
        <span>${escapeHtml(shortBook)}</span>
        ${chLinks ? `<span class="term-pop-chs">${chLinks}</span>` : ""}
        ${seeAlsoHtml}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <button type="button" class="term-known-btn ${known ? "is-known" : ""}" data-mark-known-term="${escapeHtml(termObj.id)}">${known ? "↺ Bỏ đã biết" : "✓ Đánh dấu đã biết"}</button>
        <button type="button" class="btn-sm active" data-open-term-in-drawer="${escapeHtml(termObj.id)}" data-drawer-scope="${source === "shared" ? "global" : "book"}">Mở Từ điển →</button>
      </div>
    </div>
  `;

  pop.hidden = false;
  activePopoverTermId = termObj.id;

  const popW = Math.min(430, window.innerWidth - 24);
  pop.style.width = `${popW}px`;
  const popH = pop.offsetHeight || 280;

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
  pop.querySelector("[data-mark-known-term]")?.addEventListener("click", (e) => {
    const tid = e.currentTarget.dataset.markKnownTerm;
    toggleTermKnown(tid);
  });
  pop.querySelector("[data-open-term-in-drawer]")?.addEventListener("click", (e) => {
    const tid = termObj.id;
    const targetScope = e.currentTarget.dataset.drawerScope || "book";
    hideTermPopover();
    openGlossaryDrawer({ bookId, termId: tid, scope: targetScope });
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

  const direct = bodyEl.querySelector(`[data-term-id="${CSS.escape(termObj.id)}"]`);
  if (direct) {
    const y = direct.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    direct.classList.remove("resume-flash");
    void direct.offsetWidth;
    direct.classList.add("resume-flash");
    return true;
  }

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
  const [g, sgData] = await Promise.all([
    loadBookGlossary(bookId),
    drawerState.scope === "global" || !bookId ? getSharedGlossary().catch(() => null) : Promise.resolve(null),
  ]);
  const bookTermsList = Array.isArray(g?.terms) ? g.terms : [];
  const listEl = drawer.querySelector("#gd-list");
  const catsEl = drawer.querySelector("#gd-cats");
  const scopeEl = drawer.querySelector("#gd-scopes");
  if (!listEl) return;

  const inChapterView = document.body.dataset.view === "chapter" && Boolean(state.currentChapterId);
  const chTerms = inChapterView
    ? bookTermsList.filter((t) => drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId))
    : [];

  const sharedCount = state.catalog?.sharedGlossaryCount || sgData?.terms?.length || "";

  if (scopeEl) {
    scopeEl.innerHTML = inChapterView
      ? `
        <button type="button" class="scope-pill ${drawerState.scope === "chapter" ? "active" : ""}" data-gd-scope="chapter">Chương này (${chTerms.length})</button>
        <button type="button" class="scope-pill ${drawerState.scope === "book" ? "active" : ""}" data-gd-scope="book">Cuốn này (${bookTermsList.length})</button>
        <button type="button" class="scope-pill ${drawerState.scope === "global" ? "active" : ""}" data-gd-scope="global">Toàn kho${sharedCount ? ` (${sharedCount})` : ""}</button>
      `
      : `
        <button type="button" class="scope-pill ${drawerState.scope !== "global" ? "active" : ""}" data-gd-scope="book">Cuốn này (${bookTermsList.length})</button>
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
    : ((inChapterView && drawerState.scope === "chapter") ? chTerms : bookTermsList);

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
    const hay = `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")} ${(t.aliases || []).join(" ")} ${t.category || ""} ${t.summary || ""} ${t.analogy || ""} ${t.deepDive || ""}`.toLowerCase();
    return hay.includes(q);
  });

  const knownSet = getKnownTermIds();

  let html = filtered.map((t) => {
    const st = STATUS_META[t.status2026] || STATUS_META.valid;
    const isTarget = drawerState.highlightTermId && drawerState.highlightTermId === t.id;
    const known = knownSet.has(String(t.id));
    const sa = t.seeAlso;
    const chPills = drawerState.scope === "global"
      ? (t.backlinks || []).slice(0, 4).map((b) => `<a href="#/book/${escapeHtml(b.bookId)}/chapter/${escapeHtml(b.chapters?.[0]?.id || "01")}" class="backlink-pill" data-gd-ch-jump>${escapeHtml(b.bookTitle.slice(0, 22))}</a>`).join(" ")
      : (t.chapters || [])
          .map((c) => `<a href="#/book/${escapeHtml(bookId)}/chapter/${escapeHtml(c)}" class="backlink-pill ${c === state.currentChapterId ? "is-current" : ""}" data-gd-ch-jump>Ch.${escapeHtml(c)}</a>`)
          .join(" ");
    const seeAlsoHtml = sa?.book && sa?.chapter
      ? `<a href="#/book/${escapeHtml(sa.book)}/chapter/${escapeHtml(sa.chapter)}" class="backlink-pill" data-gd-ch-jump>Đọc sâu: ${escapeHtml(sa.label || `${sa.book} Ch.${sa.chapter}`)} →</a>`
      : "";
    const inCurCh = drawerState.scope !== "global" && inChapterView && (drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId));

    return `
      <article class="gd-term-card ${isTarget ? "is-highlighted" : ""}" data-gd-term-id="${escapeHtml(t.id)}">
        <div class="gd-term-top">
          <span class="glossary-en">${escapeHtml(t.en || "")}</span>
          <span class="status-badge ${st.cls}" style="font-size:10.5px;"><span class="status-dot"></span>${escapeHtml(t.category || "Thuật ngữ")}</span>
        </div>
        <h4>${escapeHtml(t.term || "")}</h4>
        <p class="gd-term-summary"><strong>Tóm tắt:</strong> ${escapeHtml(t.summary || "")}</p>
        ${t.analogy ? `<div class="glossary-analogy"><strong>Hình dung:</strong> ${escapeHtml(t.analogy)}</div>` : ""}
        ${t.deepDive ? `<p class="gd-term-deep">${escapeHtml(t.deepDive)}</p>` : ""}
        <div class="gd-term-foot">
          <div class="gd-term-chs">${chPills}${seeAlsoHtml}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="term-known-btn ${known ? "is-known" : ""}" data-gd-known="${escapeHtml(t.id)}">${known ? "↺ Bỏ đã biết" : "✓ Đánh dấu đã biết"}</button>
            ${inCurCh ? `<button type="button" class="btn-sm" data-gd-locate="${escapeHtml(t.id)}">Tìm trên trang đọc</button>` : ""}
          </div>
        </div>
      </article>
    `;
  }).join("");

  if (!filtered.length && q.length >= 2) {
    let fallbackHtml = "";
    try {
      const sg = await getSharedGlossary();
      const extra = (sg?.terms || []).filter((t) => {
        const hay = `${t.term} ${t.en} ${(t.aliases || []).join(" ")} ${t.summary || ""} ${t.analogy || ""}`.toLowerCase();
        return hay.includes(q);
      }).slice(0, 6);
      if (extra.length) {
        fallbackHtml = `
          <div class="gd-fallback-box">
            <div class="gd-fallback-title">Gợi ý từ Từ điển Khái niệm Chung (${extra.length})</div>
            ${extra.map((t) => {
              const known = knownSet.has(String(t.id));
              return `
                <article class="gd-term-card is-fallback">
                  <div class="gd-term-top">
                    <span class="glossary-en">${escapeHtml(t.en || "")}</span>
                    <span class="mini-tag">${escapeHtml(t.category || "Nền tảng")}</span>
                  </div>
                  <h4>${escapeHtml(t.term || "")}</h4>
                  <p class="gd-term-summary">${escapeHtml(t.summary || "")}</p>
                  ${t.analogy ? `<div class="glossary-analogy"><strong>Hình dung:</strong> ${escapeHtml(t.analogy)}</div>` : ""}
                  <div class="gd-term-foot">
                    <div class="gd-term-chs">${t.seeAlso?.book ? `<a href="#/book/${escapeHtml(t.seeAlso.book)}/chapter/${escapeHtml(t.seeAlso.chapter)}" class="backlink-pill" data-gd-ch-jump>Đọc sâu: ${escapeHtml(t.seeAlso.label)} →</a>` : ""}</div>
                    <button type="button" class="term-known-btn ${known ? "is-known" : ""}" data-gd-known="${escapeHtml(t.id)}">${known ? "↺ Bỏ đã biết" : "✓ Đánh dấu đã biết"}</button>
                  </div>
                </article>
              `;
            }).join("")}
          </div>
        `;
      }
    } catch {}
    html = `
      <div class="gd-empty">
        <p>Không có mục khớp <strong>“${escapeHtml(drawerState.query)}”</strong> trong phạm vi đang chọn.</p>
        ${drawerState.scope === "chapter" ? `<button type="button" class="btn-sm active" id="gd-expand-to-book">Tìm trên toàn bộ cuốn sách này →</button>` : ""}
      </div>
      ${fallbackHtml}
    `;
  } else if (!filtered.length) {
    html = `<div class="gd-empty"><p>Chương này chưa gắn thuật ngữ riêng nào. Chuyển sang <strong>Cuốn này</strong> hoặc <strong>Toàn kho</strong> để tra cứu đầy đủ.</p></div>`;
  }

  listEl.innerHTML = html;

  listEl.querySelector("#gd-expand-to-book")?.addEventListener("click", () => {
    drawerState.scope = "book";
    paintGlossaryDrawerBody();
  });

  listEl.querySelectorAll("[data-gd-ch-jump]").forEach((a) => {
    a.addEventListener("click", closeGlossaryDrawer);
  });

  listEl.querySelectorAll("[data-gd-known]").forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleTermKnown(btn.dataset.gdKnown);
    });
  });

  listEl.querySelectorAll("[data-gd-locate]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const term = bookTermsList.find((x) => x.id === btn.dataset.gdLocate);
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
  if (!bookId && opts.scope !== "global") {
    showToast("Hãy mở một cuốn sách để tra cứu từ điển.");
    return;
  }

  const g = bookId ? await loadBookGlossary(bookId) : null;
  if (!g && opts.scope !== "global") {
    opts.scope = "global";
  }

  hideTermPopover();
  document.body.classList.remove("mobile-bars-hidden");
  window.dispatchEvent(new CustomEvent("td:hide-selection-bar"));
  const manifest = bookId ? await getManifest(bookId).catch(() => null) : null;
  const bookTitle = manifest?.title || getBookMetaTitle(bookId);
  const inChapterView = document.body.dataset.view === "chapter" && Boolean(state.currentChapterId);
  const hasChTerms = Boolean(
    inChapterView && g?.terms?.some((t) => drawerState.chapterTermIds.has(t.id) || (t.chapters || []).includes(state.currentChapterId))
  );

  drawerState.bookId = bookId;
  drawerState.query = opts.query ?? "";
  drawerState.highlightTermId = opts.termId ?? "";
  drawerState.category = "all";
  if (opts.scope && opts.scope !== "auto") {
    drawerState.scope = opts.scope;
  } else {
    drawerState.scope = (!drawerState.query && !drawerState.highlightTermId && hasChTerms) ? "chapter" : (g ? "book" : "global");
  }

  const titleEl = drawer.querySelector("#gd-book-title");
  const fullLinkEl = drawer.querySelector("#gd-full-page-link");
  const searchEl = drawer.querySelector("#gd-search-input");

  if (titleEl) titleEl.textContent = bookTitle;
  if (fullLinkEl && bookId) fullLinkEl.href = `#/book/${bookId}/glossary`;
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
  if (!q) return;

  const [g, sg] = await Promise.all([
    bookId ? loadBookGlossary(bookId) : Promise.resolve(null),
    getSharedGlossary().catch(() => null),
  ]);

  const findExactIn = (list) => {
    if (!Array.isArray(list)) return null;
    const low = q.toLowerCase();
    let hit = list.find((t) =>
      getMatchTermsForEntry(t).some((m) => m.toLowerCase() === low) ||
      (t.en || "").toLowerCase() === low ||
      (t.term || "").toLowerCase() === low
    );
    if (!hit) {
      const partial = list.filter((t) => `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")}`.toLowerCase().includes(low));
      if (partial.length === 1) hit = partial[0];
    }
    return hit;
  };

  const exactBook = findExactIn(g?.terms);
  const exactShared = exactBook ? null : findExactIn(sg?.terms);

  if ((exactBook || exactShared) && selectionRect && !mobileMQ.matches) {
    showTermPopover(exactBook || exactShared, selectionRect, bookId, exactBook ? "book" : "shared");
    return;
  }
  if (exactBook && mobileMQ.matches) {
    await openGlossaryDrawer({ bookId, termId: exactBook.id, scope: "book" });
    return;
  }
  if (exactShared && mobileMQ.matches) {
    await openGlossaryDrawer({ bookId, termId: exactShared.id, scope: "global" });
    return;
  }

  const low = q.toLowerCase();
  const hasBookMatch = Boolean(g?.terms?.some((t) =>
    `${t.term} ${t.en} ${(t.matchTerms || []).join(" ")} ${t.summary || ""}`.toLowerCase().includes(low)
  ));
  await openGlossaryDrawer({ bookId, query: q, scope: hasBookMatch ? "book" : "global" });
  if (!hasBookMatch && mobileMQ.matches) {
    showToast("Đã chuyển sang Từ điển Toàn kho");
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
  els.glossaryDrawerBtn?.addEventListener("click", () => {
    if (isGlossaryDrawerOpen()) closeGlossaryDrawer();
    else openGlossaryDrawer({ bookId: state.activeBookId, scope: "auto" });
  });

  document.querySelectorAll("[data-close-glossary-drawer]").forEach((el) => {
    el.addEventListener("click", closeGlossaryDrawer);
  });
  els.glossaryDrawer?.querySelector("#gd-full-page-link")?.addEventListener("click", closeGlossaryDrawer);
  els.glossaryDrawer?.querySelector("#gd-search-input")?.addEventListener("input", (e) => {
    drawerState.query = e.target.value;
    drawerState.highlightTermId = "";
    if (drawerState.query.trim().length > 0 && drawerState.scope === "chapter") {
      drawerState.scope = "book";
    }
    paintGlossaryDrawerBody();
  });

  els.main?.addEventListener("click", async (e) => {
    const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
    if (!hit) return;
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    e.stopPropagation();
    const tid = hit.dataset.termId;
    const srcHint = hit.dataset.termSource || "";
    if (!tid || !state.activeBookId) return;

    const resolved = await resolveTermById(tid, state.activeBookId, srcHint);
    if (!resolved) return;

    if (mobileMQ.matches) {
      await openGlossaryDrawer({
        bookId: state.activeBookId,
        termId: resolved.term.id,
        scope: resolved.source === "shared" ? "global" : "book",
      });
      return;
    }

    if (activePopoverTermId === tid && !els.termPopover.hidden) {
      hideTermPopover();
      return;
    }
    showTermPopover(resolved.term, hit, state.activeBookId, resolved.source);
  });

  els.main?.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
    if (!hit) return;
    e.preventDefault();
    const resolved = await resolveTermById(hit.dataset.termId, state.activeBookId, hit.dataset.termSource || "");
    if (resolved) showTermPopover(resolved.term, hit, state.activeBookId, resolved.source);
  });

  const isFinePointer = window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches;
  if (isFinePointer) {
    els.main?.addEventListener("mouseover", (e) => {
      const hit = e.target?.closest?.(".glossary-term-inline, .glossary-code-term");
      if (!hit) return;
      clearTimeout(hoverCloseTimer);
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = setTimeout(async () => {
        const resolved = await resolveTermById(hit.dataset.termId, state.activeBookId, hit.dataset.termSource || "");
        if (resolved) showTermPopover(resolved.term, hit, state.activeBookId, resolved.source);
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

  document.addEventListener("click", (e) => {
    if (!els.termPopover || els.termPopover.hidden) return;
    if (e.target.closest("#term-popover") || e.target.closest(".glossary-term-inline, .glossary-code-term") || e.target.closest("#selection-mark-bar")) {
      return;
    }
    hideTermPopover();
  });
}
