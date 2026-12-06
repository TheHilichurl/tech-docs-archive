import { cleanChapterTitle, showToast, state } from "./state.js";
import { getNearestHeadingForBlock, hideSelectionMarkBar, listAllMarks, toggleOrSaveMark } from "./marks.js";
import { closeGlossaryDrawer, lookupSelectionText, openGlossaryDrawer } from "./glossary.js";
import { openMarksModal } from "./marks.js";
import { openSearch } from "./search.js";
import { setDrawerOpen } from "./state.js";

const LAST_READ_KEY = "techdocs_last_read";
const mobileMQ = window.matchMedia("(max-width: 768px)");

let activeReadObserver = null;
let saveBlockTimer = null;
let ignoreObserverUntil = 0;
let lastScrollY = window.scrollY;
let scrollAnchorY = window.scrollY;
let isBarsHidden = false;
let mobileUxInitialized = false;
let mobilePendingSelection = null;
let mobileSelChangeTimer = null;
let mobileSelTouchTimer = null;

export function isMobileViewport() {
  return mobileMQ.matches;
}

export function getLastReadMap() {
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getLastReadForBook(bookId) {
  if (!bookId) return null;
  return getLastReadMap()[bookId] || null;
}

function saveLastReadForBook(bookId, entry) {
  if (!bookId || !entry) return;
  try {
    const map = getLastReadMap();
    map[bookId] = entry;
    localStorage.setItem(LAST_READ_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function updateLiveBlockStatus(chId, blockId, suffix = "Tự lưu") {
  const txtEl = document.getElementById("mobile-live-block");
  const dotEl = document.getElementById("mobile-live-dot");
  if (txtEl && chId !== null && blockId !== null) {
    txtEl.textContent = `Ch.${chId} · Đoạn #${Number(blockId) + 1} · ${suffix}`;
  }
  if (dotEl) {
    dotEl.classList.add("pulse");
    setTimeout(() => dotEl.classList.remove("pulse"), 260);
  }
}

export function updateMobileDockMarksBadge() {
  const badge = document.getElementById("dock-marks-badge");
  if (!badge) return;
  const count = listAllMarks().length;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

export function syncMobileDockState() {
  const view = document.body.dataset.view;
  const inBookView = ["overview", "chapter", "updates", "glossary"].includes(view);
  const showDock = isMobileViewport() && inBookView;
  document.body.classList.toggle("mobile-has-dock", showDock);
  if (!showDock) {
    isBarsHidden = false;
    document.body.classList.remove("mobile-bars-hidden");
    document.body.classList.remove("mobile-selection-active");
  }
}

function anyOverlayOpen() {
  const sidebarOpen = document.getElementById("sidebar-left")?.classList.contains("open");
  const glossaryOpen = document.getElementById("book-glossary-drawer")?.hidden === false;
  const labOpen = document.getElementById("lab-viewer-modal")?.hidden === false;
  const marksOpen = document.getElementById("marks-modal")?.hidden === false;
  const searchOpen = document.getElementById("search-modal")?.hidden === false;
  const themeOpen = document.getElementById("theme-popover")?.hidden === false;
  return Boolean(sidebarOpen || glossaryOpen || labOpen || marksOpen || searchOpen || themeOpen);
}

function handleScrollAutoHide() {
  if (!isMobileViewport() || !document.body.classList.contains("mobile-has-dock")) {
    if (isBarsHidden) {
      isBarsHidden = false;
      document.body.classList.remove("mobile-bars-hidden");
    }
    return;
  }

  if (anyOverlayOpen() || document.body.classList.contains("mobile-selection-active")) {
    if (isBarsHidden) {
      isBarsHidden = false;
      document.body.classList.remove("mobile-bars-hidden");
    }
    scrollAnchorY = window.scrollY;
    lastScrollY = window.scrollY;
    return;
  }

  const currentY = window.scrollY;
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  const movingDown = currentY > lastScrollY;
  const movingUp = currentY < lastScrollY;

  if (currentY < 45 || (maxScroll > 100 && currentY >= maxScroll - 35)) {
    isBarsHidden = false;
    document.body.classList.remove("mobile-bars-hidden");
    scrollAnchorY = currentY;
    lastScrollY = currentY;
    return;
  }

  if (movingDown) {
    if (!isBarsHidden && currentY - scrollAnchorY > 40) {
      isBarsHidden = true;
      document.body.classList.add("mobile-bars-hidden");
      scrollAnchorY = currentY;
    } else if (isBarsHidden) {
      scrollAnchorY = currentY;
    }
  } else if (movingUp) {
    if (isBarsHidden && scrollAnchorY - currentY >= 32) {
      isBarsHidden = false;
      document.body.classList.remove("mobile-bars-hidden");
      scrollAnchorY = currentY;
    } else if (!isBarsHidden) {
      scrollAnchorY = currentY;
    }
  }

  lastScrollY = currentY;
}

function attachSheetDragDismiss({ dragZone, sheetPanel, backdrop, onClose }) {
  if (!dragZone || !sheetPanel || dragZone.dataset.mobileDragBound === "1") return;
  dragZone.dataset.mobileDragBound = "1";

  let drag = { active: false, startY: 0, deltaY: 0, startTime: 0 };

  dragZone.addEventListener("pointerdown", (e) => {
    if (!isMobileViewport()) return;
    if (e.target.closest("button, a, input, label")) return;
    drag = { active: true, startY: e.clientY, deltaY: 0, startTime: Date.now() };
    dragZone.setPointerCapture?.(e.pointerId);
    sheetPanel.classList.add("sheet-dragging");
  });

  dragZone.addEventListener("pointermove", (e) => {
    if (!drag.active || !isMobileViewport()) return;
    const dy = Math.max(0, e.clientY - drag.startY);
    drag.deltaY = dy;
    sheetPanel.style.transform = `translateY(${dy}px)`;
    if (backdrop) {
      backdrop.style.opacity = String(Math.max(0.1, 1 - dy / 300));
    }
    if (dy > 4) e.preventDefault();
  });

  const finishDrag = () => {
    if (!drag.active) return;
    drag.active = false;
    sheetPanel.classList.remove("sheet-dragging");
    const elapsed = Math.max(1, Date.now() - drag.startTime);
    const velocity = drag.deltaY / elapsed;

    sheetPanel.style.transform = "";
    if (backdrop) backdrop.style.opacity = "";

    if (drag.deltaY > 75 || (drag.deltaY > 30 && velocity > 0.45)) {
      onClose();
    }
  };

  dragZone.addEventListener("pointerup", finishDrag);
  dragZone.addEventListener("pointercancel", finishDrag);
}

function bindBottomSheetGestures() {
  // 1. Mục lục (#sidebar-left)
  attachSheetDragDismiss({
    dragZone: document.querySelector("#sidebar-left .sidebar-header"),
    sheetPanel: document.getElementById("sidebar-left"),
    backdrop: document.getElementById("drawer-backdrop"),
    onClose: () => setDrawerOpen(false),
  });

  // 2. Ngăn Từ điển tài liệu (#book-glossary-drawer)
  attachSheetDragDismiss({
    dragZone: document.querySelector("#book-glossary-drawer .gd-head"),
    sheetPanel: document.querySelector("#book-glossary-drawer .glossary-drawer-panel"),
    backdrop: document.querySelector("#book-glossary-drawer .glossary-drawer-backdrop"),
    onClose: () => closeGlossaryDrawer(),
  });

  // 3. Ngăn Mark (#marks-modal)
  attachSheetDragDismiss({
    dragZone: document.querySelector("#marks-modal .bookmarks-modal-head"),
    sheetPanel: document.querySelector("#marks-modal .bookmarks-card"),
    backdrop: document.querySelector("#marks-modal .modal-backdrop"),
    onClose: () => {
      const m = document.getElementById("marks-modal");
      if (m) m.hidden = true;
    },
  });
}

function enhanceCodeBlocksMobile(bodyEl) {
  if (!bodyEl) return;
  bodyEl.querySelectorAll(".code-wrapper").forEach((wrapper) => {
    const actions = wrapper.querySelector(".code-bar-actions");
    if (!actions || actions.querySelector(".code-wrap-btn")) return;

    const wrapBtn = document.createElement("button");
    wrapBtn.type = "button";
    wrapBtn.className = "code-wrap-btn";
    wrapBtn.textContent = "Wrap";
    wrapBtn.title = "Bật/tắt tự xuống dòng đọc theo chiều dọc";
    wrapBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const wrapped = wrapper.classList.toggle("is-wrapped");
      wrapBtn.classList.toggle("active", wrapped);
      wrapBtn.textContent = wrapped ? "Wrap: Bật" : "Wrap";
      showToast(wrapped ? "Đã bật tự xuống dòng khối code" : "Đã tắt Wrap (vuốt ngang)");
    });

    const copyBtn = actions.querySelector(".copy-code-btn");
    if (copyBtn) actions.insertBefore(wrapBtn, copyBtn);
    else actions.appendChild(wrapBtn);
  });
}

function bindDoubleTapQuickBookmark(bodyEl) {
  if (!bodyEl || bodyEl.dataset.mobileDblTapBound === "1") return;
  bodyEl.dataset.mobileDblTapBound = "1";

  let lastTap = { time: 0, blockId: null, x: 0, y: 0 };

  bodyEl.addEventListener("click", (e) => {
    if (!isMobileViewport()) return;
    if (e.target.closest(".glossary-term-inline, .glossary-code-term, button, a, input, .code-wrapper, .table-scroll, .katex, .block-bm-btn, .fig-actions")) {
      return;
    }

    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    const blockEl = e.target.closest(".chapter-body > [data-block-id]");
    if (!blockEl) return;

    const now = Date.now();
    const blockId = String(blockEl.dataset.blockId);
    const dist = Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y);

    if (lastTap.blockId === blockId && now - lastTap.time < 320 && dist < 34) {
      lastTap = { time: 0, blockId: null, x: 0, y: 0 };
      window.getSelection()?.removeAllRanges();
      hideSelectionMarkBar();
      navigator.vibrate?.(15);
      toggleOrSaveMark(blockEl, { askNote: false });
    } else {
      lastTap = { time: now, blockId, x: e.clientX, y: e.clientY };
    }
  });
}

function startChapterReadObserver(bodyEl, bookId, chId) {
  cleanupChapterMobileState();
  if (!bodyEl || !("IntersectionObserver" in window)) return;

  const blocks = bodyEl.querySelectorAll(":scope > [data-block-id]");
  if (!blocks.length) return;

  activeReadObserver = new IntersectionObserver(
    (entries) => {
      if (!isMobileViewport() || Date.now() < ignoreObserverUntil) return;
      if (document.body.dataset.view !== "chapter" || state.activeBookId !== bookId || state.currentChapterId !== chId) {
        return;
      }

      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (!visible.length) return;

      const blockEl = visible[0].target;
      const blockId = String(blockEl.dataset.blockId);

      clearTimeout(saveBlockTimer);
      saveBlockTimer = setTimeout(() => {
        if (document.body.dataset.view !== "chapter" || state.currentChapterId !== chId) return;
        const docH = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docH > 0 ? Math.min(100, Math.max(0, Math.round((window.scrollY / docH) * 100))) : 0;
        const heading = getNearestHeadingForBlock(blockEl);
        saveLastReadForBook(bookId, {
          bookId,
          chapterId: chId,
          blockId,
          pct,
          heading: cleanChapterTitle(heading),
          updatedAt: Date.now(),
        });
        updateLiveBlockStatus(chId, blockId, "Tự lưu");
      }, 500);
    },
    {
      rootMargin: "-15% 0px -62% 0px",
      threshold: 0.05,
    }
  );

  blocks.forEach((b) => activeReadObserver.observe(b));
}

function resolveSelectionBlock(sel, range) {
  const candidates = [sel.anchorNode, sel.focusNode, range.startContainer, range.endContainer];
  for (const node of candidates) {
    const el = node?.nodeType === 3 ? node.parentElement : node;
    const block = el?.closest?.(".chapter-body > [data-block-id]");
    if (block) return block;
  }

  const common = range.commonAncestorContainer?.nodeType === 3
    ? range.commonAncestorContainer.parentElement
    : range.commonAncestorContainer;
  const chapterBody = common?.closest?.(".chapter-body") || document.querySelector(".chapter-body");
  if (!chapterBody || typeof range.intersectsNode !== "function") return null;

  for (const child of chapterBody.children) {
    if (child.hasAttribute("data-block-id") && range.intersectsNode(child)) {
      return child;
    }
  }
  return null;
}

function evaluateMobileSelectionBar() {
  if (!isMobileViewport()) return;

  const bar = document.getElementById("selection-mark-bar");
  if (!bar) return;

  const glossaryOpen = document.getElementById("book-glossary-drawer")?.hidden === false;
  const labOpen = document.getElementById("lab-viewer-modal")?.hidden === false;
  const marksOpen = document.getElementById("marks-modal")?.hidden === false;
  const searchOpen = document.getElementById("search-modal")?.hidden === false;

  if (document.body.dataset.view !== "chapter" || glossaryOpen || labOpen || marksOpen || searchOpen) {
    mobilePendingSelection = null;
    return;
  }

  const sel = window.getSelection();
  const txt = (sel?.toString() || "").trim();
  if (txt.length === 0 || !sel.rangeCount) {
    mobilePendingSelection = null;
    if (!bar.hidden) hideSelectionMarkBar();
    return;
  }

  const range = sel.getRangeAt(0);
  const blockEl = resolveSelectionBlock(sel, range);
  if (!blockEl) {
    mobilePendingSelection = null;
    return;
  }

  let rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    const rects = range.getClientRects?.();
    if (rects && rects.length > 0) {
      rect = rects[0];
    } else {
      const blockRect = blockEl.getBoundingClientRect();
      rect = {
        top: Math.max(80, blockRect.top),
        left: Math.max(16, blockRect.left),
        width: 24,
        height: 20,
      };
    }
  }

  mobilePendingSelection = { blockEl, text: txt.slice(0, 260), rect };
  bar.style.top = "";
  bar.style.left = "";
  bar.hidden = false;
  document.body.classList.add("mobile-selection-active");
}

function scheduleMobileSelectionEval(delayMs = 150) {
  if (!isMobileViewport()) return;
  clearTimeout(mobileSelTouchTimer);
  mobileSelTouchTimer = setTimeout(evaluateMobileSelectionBar, delayMs);
}

function bindMobileSelectionBar() {
  document.addEventListener("selectionchange", () => {
    if (!isMobileViewport()) return;
    clearTimeout(mobileSelChangeTimer);
    mobileSelChangeTimer = setTimeout(evaluateMobileSelectionBar, 150);
  });

  document.addEventListener("touchend", (e) => {
    if (!isMobileViewport()) return;
    if (e.target?.closest?.("#selection-mark-bar, #term-popover, #book-glossary-drawer")) return;
    scheduleMobileSelectionEval(150);
  }, { passive: true });

  document.addEventListener("touchcancel", (e) => {
    if (!isMobileViewport()) return;
    if (e.target?.closest?.("#selection-mark-bar, #term-popover, #book-glossary-drawer")) return;
    scheduleMobileSelectionEval(150);
  }, { passive: true });

  const bar = document.getElementById("selection-mark-bar");
  if (bar) {
    // Fallback if Chrome Android timing / single-char selection skipped marks.js pendingSelectionInfo
    bar.addEventListener("click", (e) => {
      if (!isMobileViewport() || bar.hidden || !mobilePendingSelection) return;
      const { blockEl, text, rect } = mobilePendingSelection;

      if (e.target.closest("#sel-lookup-trigger")) {
        window.getSelection()?.removeAllRanges();
        hideSelectionMarkBar();
        mobilePendingSelection = null;
        lookupSelectionText(text, rect);
        return;
      }

      const colorBtn = e.target.closest("[data-sel-color]");
      if (colorBtn) {
        toggleOrSaveMark(blockEl, {
          color: colorBtn.dataset.selColor,
          highlightText: text,
          forceSave: true,
        });
        window.getSelection()?.removeAllRanges();
        hideSelectionMarkBar();
        mobilePendingSelection = null;
        return;
      }

      if (e.target.closest("#sel-note-trigger")) {
        toggleOrSaveMark(blockEl, {
          color: "amber",
          highlightText: text,
          askNote: true,
          forceSave: true,
        });
        window.getSelection()?.removeAllRanges();
        hideSelectionMarkBar();
        mobilePendingSelection = null;
      }
    });
  }

  window.addEventListener("td:hide-selection-bar", () => {
    mobilePendingSelection = null;
  });
}

export function cleanupChapterMobileState() {
  if (activeReadObserver) {
    activeReadObserver.disconnect();
    activeReadObserver = null;
  }
  clearTimeout(saveBlockTimer);
}

export function onRouteWillChange() {
  cleanupChapterMobileState();
  clearTimeout(mobileSelChangeTimer);
  clearTimeout(mobileSelTouchTimer);
  mobilePendingSelection = null;
  document.body.classList.remove("mobile-selection-active");
  syncMobileDockState();
}

export function onChapterRendered({ bookId, chapterId, bodyEl, targetHashId, targetBlockId }) {
  syncMobileDockState();
  enhanceCodeBlocksMobile(bodyEl);
  bindDoubleTapQuickBookmark(bodyEl);

  let initialBlock = targetBlockId ?? "0";
  let statusSuffix = "Tự lưu";

  // Auto-restore silent reading position when reopening chapter without explicit ?block= or ?id=
  if (isMobileViewport() && targetBlockId === null && targetHashId === null) {
    const saved = getLastReadForBook(bookId);
    if (saved && saved.chapterId === chapterId && Number(saved.blockId) > 0) {
      const targetEl = bodyEl?.querySelector(`:scope > [data-block-id="${CSS.escape(String(saved.blockId))}"]`);
      if (targetEl) {
        ignoreObserverUntil = Date.now() + 950;
        const y = targetEl.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
        targetEl.classList.remove("resume-flash");
        void targetEl.offsetWidth;
        targetEl.classList.add("resume-flash");
        initialBlock = String(saved.blockId);
        statusSuffix = "Khôi phục";
        showToast(`Tiếp tục đoạn #${Number(saved.blockId) + 1}`);
      }
    }
  }

  updateLiveBlockStatus(chapterId, initialBlock, statusSuffix);
  startChapterReadObserver(bodyEl, bookId, chapterId);
}

export function initMobileUx() {
  if (mobileUxInitialized) return;
  mobileUxInitialized = true;

  const dock = document.getElementById("mobile-bottom-dock");
  if (dock) {
    dock.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-dock-action]");
      if (!btn) return;
      const action = btn.dataset.dockAction;
      if (action === "toc") {
        setDrawerOpen(true);
      } else if (action === "glossary") {
        openGlossaryDrawer({ bookId: state.activeBookId, scope: "auto" });
      } else if (action === "marks") {
        openMarksModal();
      } else if (action === "search") {
        openSearch();
      }
    });
  }

  bindBottomSheetGestures();
  bindMobileSelectionBar();
  updateMobileDockMarksBadge();
  syncMobileDockState();

  window.addEventListener("scroll", handleScrollAutoHide, { passive: true });
  window.addEventListener("td:marks-updated", updateMobileDockMarksBadge);
  mobileMQ.addEventListener?.("change", () => {
    syncMobileDockState();
  });
}
