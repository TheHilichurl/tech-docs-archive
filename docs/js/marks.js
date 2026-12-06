import {
  ICONS,
  STORAGE_KEYS,
  cleanChapterTitle,
  els,
  escapeHtml,
  formatTimeVi,
  getManifest,
  posKey,
  showToast,
  state,
} from "./state.js";
import { lookupSelectionText } from "./glossary.js";

const MARK_PREFIX = "mark::";
let activeMarksBookFilter = "all";
let pendingSelectionInfo = null;

export function makeMarkKey(bookId, chapterId, blockId) {
  return `${MARK_PREFIX}${bookId}::${chapterId}::${blockId}`;
}

export function listAllMarks() {
  const items = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(MARK_PREFIX)) continue;
    try {
      const parsed = JSON.parse(localStorage.getItem(k) || "null");
      if (parsed && parsed.bookId && parsed.chapterId !== undefined) {
        items.push({ ...parsed, key: k });
      }
    } catch {}
  }
  return items.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

export function getMark(bookId, chapterId, blockId) {
  const k = makeMarkKey(bookId, chapterId, blockId);
  try {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setMark(entry) {
  const key = makeMarkKey(entry.bookId, entry.chapterId, entry.blockId);
  const payload = {
    ...entry,
    key,
    color: entry.color || "amber",
    updatedAt: Date.now(),
    createdAt: entry.createdAt || Date.now(),
  };
  localStorage.setItem(key, JSON.stringify(payload));
  updateMarksBadge();
  return payload;
}

export function deleteMarkByKey(key) {
  localStorage.removeItem(key);
  updateMarksBadge();
}

export function updateMarksBadge() {
  const count = listAllMarks().length;
  if (els.marksBadge) {
    els.marksBadge.textContent = String(count);
    els.marksBadge.hidden = count === 0;
  }
  window.dispatchEvent(new CustomEvent("td:marks-updated", { detail: { count } }));
}

export function migrateLegacyStorage(defaultBookId = "game-hacking-2016") {
  try {
    // 1. Migrate legacy bookmarks (v1 gh_bookmarks & v2 td_bookmarks_v2) -> mark::<book>::<ch>::<block>
    const legacySources = ["td_bookmarks_v2", "gh_bookmarks", "gh_marks"];
    for (const srcKey of legacySources) {
      const raw = localStorage.getItem(srcKey);
      if (!raw) continue;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) continue;
      for (const b of arr) {
        const bookId = b.bookId || b.docId || defaultBookId;
        const chId = String(b.chapterId ?? "00");
        const blockId = String(b.blockId ?? b.blockIdx ?? 0);
        const targetKey = makeMarkKey(bookId, chId, blockId);
        if (!localStorage.getItem(targetKey)) {
          localStorage.setItem(targetKey, JSON.stringify({
            key: targetKey,
            bookId,
            bookTitle: b.bookTitle || b.docTitle || "Game Hacking (2016)",
            chapterId: chId,
            chapterLabel: b.chapterLabel || `Ch.${chId}`,
            chapterTitle: b.chapterTitle || `Chương ${chId}`,
            blockId,
            heading: b.heading || "Đoạn đã lưu",
            snippet: b.snippet || "",
            highlightText: b.highlightText || "",
            color: b.color || "amber",
            note: b.note || "",
            createdAt: b.createdAt || Date.now(),
            updatedAt: b.updatedAt || b.createdAt || Date.now(),
          }));
        }
      }
    }

    // 2. Migrate legacy reading positions -> td_reading_positions_v3
    if (!localStorage.getItem(STORAGE_KEYS.positions)) {
      const v2 = localStorage.getItem("td_reading_positions_v2");
      const v1 = localStorage.getItem("gh_reading_positions");
      const wrapped = {};
      if (v2) {
        const parsed = JSON.parse(v2);
        for (const [k, val] of Object.entries(parsed)) {
          const bid = val.bookId || val.docId || defaultBookId;
          wrapped[k] = { ...val, bookId: bid, bookTitle: val.bookTitle || val.docTitle || bid, blockId: String(val.blockId ?? val.blockIdx ?? 0) };
        }
      } else if (v1) {
        const parsed = JSON.parse(v1);
        for (const [cid, val] of Object.entries(parsed)) {
          wrapped[posKey(defaultBookId, cid)] = { ...val, bookId: defaultBookId, bookTitle: "Game Hacking (2016)", blockId: String(val.blockIdx ?? 0) };
        }
      }
      if (Object.keys(wrapped).length) {
        localStorage.setItem(STORAGE_KEYS.positions, JSON.stringify(wrapped));
      }
    }

    // 3. Migrate read chapters -> td_read_chapters_v3
    if (!localStorage.getItem(STORAGE_KEYS.readChapters)) {
      const v2 = localStorage.getItem("td_read_chapters_v2");
      const v1 = localStorage.getItem("gh_read_chapters");
      if (v2) localStorage.setItem(STORAGE_KEYS.readChapters, v2);
      else if (v1) {
        const mapped = JSON.parse(v1).map((c) => posKey(defaultBookId, c));
        localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify(mapped));
      }
    }

    // 4. Migrate lastResume -> td_last_resume_v3
    if (!localStorage.getItem(STORAGE_KEYS.lastResume)) {
      const rawLast = localStorage.getItem("td_last_resume_v2") || localStorage.getItem("gh_last_resume");
      if (rawLast) {
        const obj = JSON.parse(rawLast);
        if (obj) {
          const bid = obj.bookId || obj.docId || defaultBookId;
          localStorage.setItem(STORAGE_KEYS.lastResume, JSON.stringify({
            ...obj,
            bookId: bid,
            bookTitle: obj.bookTitle || obj.docTitle || bid,
            blockId: String(obj.blockId ?? obj.blockIdx ?? 0),
          }));
        }
      }
    }

    localStorage.setItem(STORAGE_KEYS.migratedFlag, "1");
  } catch {}
}

export function getNearestHeadingForBlock(blockEl) {
  let cur = blockEl;
  while (cur) {
    if (cur.tagName === "H2" || cur.tagName === "H3") {
      return cur.textContent.replace(/#$/, "").trim();
    }
    cur = cur.previousElementSibling;
  }
  return "Đầu chương";
}

export function getBlockSnippet(blockEl) {
  const clone = blockEl.cloneNode(true);
  clone.querySelectorAll(".block-bm-btn, .bm-inline-tag, .heading-anchor, .copy-code-btn").forEach((n) => n.remove());
  const txt = (clone.textContent || "").replace(/\s+/g, " ").trim();
  return txt.slice(0, 140) + (txt.length > 140 ? "..." : "");
}

export function getViewportBlock() {
  const blocks = document.querySelectorAll(".chapter-body [data-block-id]");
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

export function applyBlockMarkDecorations() {
  const chId = state.currentChapterId;
  const bookId = state.activeBookId;
  if (!chId || !bookId) return;

  document.querySelectorAll(".chapter-body [data-block-id]").forEach((el) => {
    const blockId = el.dataset.blockId;
    const mark = getMark(bookId, chId, blockId);
    const existingTag = el.querySelector(":scope > .bm-inline-tag");
    el.classList.remove("is-bookmarked", "mark-color-amber", "mark-color-emerald", "mark-color-cobalt", "mark-color-crimson");

    if (mark) {
      el.classList.add("is-bookmarked", `mark-color-${mark.color || "amber"}`);
      const quotePart = mark.highlightText
        ? `<span class="bm-inline-note">“${escapeHtml(mark.highlightText.slice(0, 72))}${mark.highlightText.length > 72 ? "…" : ""}”</span>`
        : "";
      const notePart = mark.note ? `<span class="bm-inline-note">· ${escapeHtml(mark.note)}</span>` : "";
      const tagHtml = `${ICONS.bookmark}<span>Đã Mark</span>${quotePart}${notePart}`;
      if (!existingTag) {
        const tag = document.createElement("div");
        tag.className = "bm-inline-tag";
        tag.innerHTML = tagHtml;
        const codeScroll = el.classList.contains("code-wrapper") ? el.querySelector(".code-scroll") : null;
        if (codeScroll) el.insertBefore(tag, codeScroll);
        else el.insertBefore(tag, el.firstChild);
      } else {
        existingTag.innerHTML = tagHtml;
      }
    } else if (existingTag) {
      existingTag.remove();
    }
  });
}

export async function toggleOrSaveMark(blockEl, opts = {}) {
  const { askNote = false, color = "amber", highlightText = "" } = opts;
  if (!blockEl || !state.currentChapterId || !state.activeBookId) return;

  const bookId = state.activeBookId;
  const chId = state.currentChapterId;
  const blockId = String(blockEl.dataset.blockId);
  const existing = getMark(bookId, chId, blockId);

  if (existing && !askNote && !highlightText && !opts.forceSave) {
    deleteMarkByKey(makeMarkKey(bookId, chId, blockId));
    applyBlockMarkDecorations();
    navigator.vibrate?.(12);
    showToast("Đã bỏ Mark tại đoạn này.");
    return;
  }

  let note = existing?.note || "";
  if (askNote) {
    const entered = window.prompt("Nhập ghi chú ngắn cho mục Mark này (có thể để trống):", note);
    if (entered === null) return;
    note = entered.trim();
  }

  const manifest = await getManifest(bookId);
  const chMeta = manifest.chapters.find((c) => c.id === chId);

  const entry = setMark({
    bookId,
    bookTitle: manifest.title,
    chapterId: chId,
    chapterLabel: chMeta?.shortLabel || `Ch.${chId}`,
    chapterTitle: chMeta ? cleanChapterTitle(chMeta.title) : `Chương ${chId}`,
    blockId,
    heading: getNearestHeadingForBlock(blockEl),
    snippet: getBlockSnippet(blockEl),
    highlightText: highlightText || existing?.highlightText || "",
    color: color || existing?.color || "amber",
    note,
    createdAt: existing?.createdAt,
  });

  applyBlockMarkDecorations();
  navigator.vibrate?.(15);
  showToast(`Đã lưu Mark tại "${entry.heading}".`);
}

export function openMarksModal() {
  els.marksModal.hidden = false;
  renderMarksModal();
}

export function renderMarksModal() {
  const allMarks = listAllMarks();
  const booksWithMarks = new Map();
  for (const m of allMarks) {
    booksWithMarks.set(m.bookId, m.bookTitle || m.bookId);
  }

  if (activeMarksBookFilter !== "all" && !booksWithMarks.has(activeMarksBookFilter)) {
    activeMarksBookFilter = "all";
  }

  // Render book filter chips inside Marks modal
  let filterHtml = `<button type="button" class="btn-sm ${activeMarksBookFilter === "all" ? "active" : ""}" data-mark-book="all">Tất cả sách (${allMarks.length})</button>`;
  for (const [bid, btitle] of booksWithMarks.entries()) {
    const cnt = allMarks.filter((m) => m.bookId === bid).length;
    const shortTitle = btitle.length > 34 ? `${btitle.slice(0, 34)}…` : btitle;
    filterHtml += `<button type="button" class="btn-sm ${activeMarksBookFilter === bid ? "active" : ""}" data-mark-book="${escapeHtml(bid)}">${escapeHtml(shortTitle)} (${cnt})</button>`;
  }
  els.marksFilterBar.innerHTML = filterHtml;
  els.marksFilterBar.querySelectorAll("[data-mark-book]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMarksBookFilter = btn.dataset.markBook;
      renderMarksModal();
    });
  });

  let lastResume = null;
  try {
    lastResume = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null");
  } catch {}

  let html = "";
  if (lastResume && lastResume.bookId && lastResume.chapterId) {
    html += `<div class="bm-section-label">Vị trí tự động lưu gần nhất</div>
      <div class="bm-item is-auto">
        <div class="bm-item-top">
          <span class="bm-item-meta">${escapeHtml(lastResume.bookTitle || lastResume.bookId)} · ${escapeHtml(lastResume.chapterLabel)} (${lastResume.pct}%)</span>
          <span class="bm-item-time">${escapeHtml(formatTimeVi(lastResume.updatedAt))}</span>
        </div>
        <div class="bm-item-heading">${escapeHtml(lastResume.chapterTitle)} — ${escapeHtml(lastResume.heading)}</div>
        <p class="bm-item-snippet">${escapeHtml(lastResume.snippet)}</p>
        <div class="bm-item-actions">
          <span></span>
          <a href="#/book/${escapeHtml(lastResume.bookId)}/chapter/${escapeHtml(lastResume.chapterId)}?block=${escapeHtml(lastResume.blockId ?? 0)}" class="btn-sm active" data-bm-jump>Đọc tiếp từ đây →</a>
        </div>
      </div>`;
  }

  const filtered = activeMarksBookFilter === "all"
    ? allMarks
    : allMarks.filter((m) => m.bookId === activeMarksBookFilter);

  html += `<div class="bm-section-label">Danh sách Mark &amp; Highlight (${filtered.length})</div>`;
  if (!filtered.length) {
    html += `<p class="search-hint">Chưa có mục Mark nào. Khi đang đọc, bấm phím <code>B</code>, nhấn biểu tượng cờ bên lề đoạn văn, hoặc bôi đen câu văn để lưu trích dẫn.</p>`;
  } else {
    html += filtered.map((m) => `
      <div class="bm-item color-${escapeHtml(m.color || "amber")}">
        <div class="bm-item-top">
          <span class="bm-item-meta">${escapeHtml(m.bookTitle || m.bookId)} · ${escapeHtml(m.chapterLabel)} · Đoạn #${Number(m.blockId) + 1}</span>
          <span class="bm-item-time">${escapeHtml(formatTimeVi(m.updatedAt || m.createdAt))}</span>
        </div>
        <div class="bm-item-heading">${escapeHtml(m.chapterTitle)} — ${escapeHtml(m.heading)}</div>
        ${m.highlightText ? `<div class="bm-item-quote">“${escapeHtml(m.highlightText)}”</div>` : ""}
        <p class="bm-item-snippet">${escapeHtml(m.snippet)}</p>
        ${m.note ? `<div class="bm-item-note">Ghi chú: ${escapeHtml(m.note)}</div>` : ""}
        <div class="bm-item-actions">
          <button type="button" class="btn-sm" data-bm-delete="${escapeHtml(m.key)}">${ICONS.trash}<span>Xóa</span></button>
          <a href="#/book/${escapeHtml(m.bookId)}/chapter/${escapeHtml(m.chapterId)}?block=${escapeHtml(m.blockId)}" class="btn-sm active" data-bm-jump>Nhảy tới đoạn này →</a>
        </div>
      </div>
    `).join("");
  }

  els.marksList.innerHTML = html;
  els.marksList.querySelectorAll("[data-bm-jump]").forEach((a) => {
    a.addEventListener("click", () => { els.marksModal.hidden = true; });
  });
  els.marksList.querySelectorAll("[data-bm-delete]").forEach((btn) => {
    btn.addEventListener("click", () => {
      deleteMarkByKey(btn.dataset.bmDelete);
      applyBlockMarkDecorations();
      renderMarksModal();
      showToast("Đã xóa mục Mark.");
    });
  });
}

export function exportMarksJson() {
  const marksMap = {};
  for (const m of listAllMarks()) {
    marksMap[m.key] = m;
  }
  const payload = {
    schema: "techdocs-archive-marks-v3",
    exportedAt: new Date().toISOString(),
    theme: state.theme,
    marks: marksMap,
    readingPositions: state.readingPositions,
    readChapters: [...state.readChapters],
    lastResume: JSON.parse(localStorage.getItem(STORAGE_KEYS.lastResume) || "null"),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `techdocs-marks-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Đã xuất ${Object.keys(marksMap).length} mục Mark sang tệp JSON.`);
}

export async function importMarksJson(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    let importedMarks = 0;

    if (data.marks && typeof data.marks === "object") {
      for (const [k, v] of Object.entries(data.marks)) {
        if (!v || !v.bookId || v.chapterId === undefined) continue;
        const key = k.startsWith(MARK_PREFIX) ? k : makeMarkKey(v.bookId, v.chapterId, v.blockId ?? 0);
        localStorage.setItem(key, JSON.stringify({ ...v, key }));
        importedMarks++;
      }
    }

    if (data.readingPositions && typeof data.readingPositions === "object") {
      state.readingPositions = { ...state.readingPositions, ...data.readingPositions };
      localStorage.setItem(STORAGE_KEYS.positions, JSON.stringify(state.readingPositions));
    }

    if (Array.isArray(data.readChapters)) {
      for (const k of data.readChapters) state.readChapters.add(k);
      localStorage.setItem(STORAGE_KEYS.readChapters, JSON.stringify([...state.readChapters]));
    }

    if (data.lastResume && data.lastResume.bookId) {
      localStorage.setItem(STORAGE_KEYS.lastResume, JSON.stringify(data.lastResume));
    }

    updateMarksBadge();
    applyBlockMarkDecorations();
    renderMarksModal();
    showToast(`Đã nhập & đồng bộ thành công ${importedMarks} mục Mark!`);
  } catch (err) {
    showToast(`Lỗi đọc tệp JSON: ${err.message}`);
  }
}

export function hideSelectionMarkBar() {
  if (els.selectionMarkBar) els.selectionMarkBar.hidden = true;
  document.body.classList.remove("mobile-selection-active");
  pendingSelectionInfo = null;
}

export function initMarksUi() {
  updateMarksBadge();
  els.marksOpenBtn?.addEventListener("click", openMarksModal);
  els.quickBookmarkFab?.addEventListener("click", () => {
    toggleOrSaveMark(getViewportBlock(), { askNote: true, forceSave: true });
  });
  document.querySelectorAll("[data-close-marks]").forEach((el) => {
    el.addEventListener("click", () => { els.marksModal.hidden = true; });
  });

  els.marksExportBtn?.addEventListener("click", exportMarksJson);
  els.marksImportInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) importMarksJson(file);
    e.target.value = "";
  });

  // Text selection quick-lookup & highlight bar inside reader (Desktop mouse + Mobile touch / selectionchange)
  let selTouchTimer = null;
  let selChangeTimer = null;
  const selMobileMQ = window.matchMedia("(max-width: 768px)");

  function evaluateSelectionBar() {
    if (document.body.dataset.view !== "chapter") {
      hideSelectionMarkBar();
      return;
    }
    if (els.glossaryDrawer && !els.glossaryDrawer.hidden) {
      hideSelectionMarkBar();
      return;
    }
    const sel = window.getSelection();
    const txt = (sel?.toString() || "").trim();
    if (txt.length < 2 || !sel.rangeCount) {
      hideSelectionMarkBar();
      return;
    }
    const anchorNode = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    const blockEl = anchorNode?.closest?.(".chapter-body > [data-block-id]");
    if (!blockEl) {
      hideSelectionMarkBar();
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideSelectionMarkBar();
      return;
    }
    pendingSelectionInfo = { blockEl, text: txt.slice(0, 260), rect };
    els.selectionMarkBar.hidden = false;

    if (selMobileMQ.matches) {
      // On Mobile: anchor cleanly at bottom thumb zone (CSS handles fixed bottom positioning)
      els.selectionMarkBar.style.top = "";
      els.selectionMarkBar.style.left = "";
      document.body.classList.add("mobile-selection-active");
    } else {
      document.body.classList.remove("mobile-selection-active");
      const barW = els.selectionMarkBar.offsetWidth || 276;
      const top = Math.max(66, rect.top - 48);
      const left = Math.min(window.innerWidth - barW - 10, Math.max(10, rect.left + rect.width / 2 - barW / 2));
      els.selectionMarkBar.style.top = `${Math.round(top)}px`;
      els.selectionMarkBar.style.left = `${Math.round(left)}px`;
    }
  }

  document.addEventListener("selectionchange", () => {
    clearTimeout(selChangeTimer);
    selChangeTimer = setTimeout(evaluateSelectionBar, 140);
  });

  document.addEventListener("mouseup", (e) => {
    if (e.target?.closest?.("#selection-mark-bar, #term-popover, #book-glossary-drawer")) return;
    evaluateSelectionBar();
  });

  document.addEventListener("touchend", (e) => {
    if (e.target?.closest?.("#selection-mark-bar, #term-popover, #book-glossary-drawer")) return;
    clearTimeout(selTouchTimer);
    selTouchTimer = setTimeout(evaluateSelectionBar, 90);
  });

  els.selectionMarkBar?.addEventListener("pointerdown", (e) => e.preventDefault());
  els.selLookupTrigger?.addEventListener("mousedown", (e) => e.preventDefault());
  els.selLookupTrigger?.addEventListener("click", () => {
    if (!pendingSelectionInfo) return;
    const { text, rect } = pendingSelectionInfo;
    window.getSelection()?.removeAllRanges();
    hideSelectionMarkBar();
    lookupSelectionText(text, rect);
  });

  els.selectionMarkBar?.querySelectorAll("[data-sel-color]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      if (!pendingSelectionInfo) return;
      toggleOrSaveMark(pendingSelectionInfo.blockEl, {
        color: btn.dataset.selColor,
        highlightText: pendingSelectionInfo.text,
        forceSave: true,
      });
      window.getSelection()?.removeAllRanges();
      hideSelectionMarkBar();
    });
  });

  els.selNoteTrigger?.addEventListener("mousedown", (e) => e.preventDefault());
  els.selNoteTrigger?.addEventListener("click", () => {
    if (!pendingSelectionInfo) return;
    toggleOrSaveMark(pendingSelectionInfo.blockEl, {
      color: "amber",
      highlightText: pendingSelectionInfo.text,
      askNote: true,
      forceSave: true,
    });
    window.getSelection()?.removeAllRanges();
    hideSelectionMarkBar();
  });

  window.addEventListener("td:hide-selection-bar", hideSelectionMarkBar);
}
