import { escapeHtml } from "./state.js";

const LAB_MANIFEST_URL = "./labs/manifest.json";
const mobileMQ = window.matchMedia("(max-width: 768px)");

let labsManifestCache = null;
let labsManifestPromise = null;
let labsInitialized = false;
let activeLabIframe = null;
let activeThemeObserver = null;

const THEME_CSS_VAR_KEYS = [
  "--bg-base",
  "--bg-surface",
  "--bg-card",
  "--bg-elevated",
  "--border-subtle",
  "--border-strong",
  "--text-primary",
  "--text-secondary",
  "--text-muted",
  "--accent",
  "--accent-soft",
  "--accent-border",
  "--cta-bg",
  "--cta-text",
  "--code-bg",
  "--code-bar-bg",
  "--code-text",
  "--status-valid-fg",
  "--status-valid-bg",
  "--status-valid-bd",
  "--status-evolved-fg",
  "--status-evolved-bg",
  "--status-evolved-bd",
  "--status-obsolete-fg",
  "--status-obsolete-bg",
  "--status-obsolete-bd",
  "--note-fg",
  "--note-bg",
  "--note-bd",
  "--concept-fg",
  "--concept-bg",
  "--concept-bd",
  "--font-heading",
  "--font-sans",
  "--font-mono",
];

function cssVarToCamel(name) {
  return name.replace(/^--/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

export function collectThemeTokens() {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const tokens = {
    theme: root.getAttribute("data-theme") || "warm-sepia",
    colorMode: root.getAttribute("data-color-mode") || "light",
    cssVars: {},
  };

  for (const varName of THEME_CSS_VAR_KEYS) {
    const val = cs.getPropertyValue(varName).trim();
    if (val) {
      tokens.cssVars[varName] = val;
      tokens[cssVarToCamel(varName)] = val;
    }
  }
  return tokens;
}

export function postThemeToLabIframe(iframe = activeLabIframe) {
  if (!iframe?.contentWindow) return;
  const tokens = collectThemeTokens();
  try {
    // Sandboxed iframes without allow-same-origin run in an opaque origin, so targetOrigin '*' is required.
    iframe.contentWindow.postMessage(
      {
        type: "TECHDOCS_THEME",
        theme: tokens.theme,
        colorMode: tokens.colorMode,
        tokens,
      },
      "*"
    );
  } catch {
    // Ignore transient postMessage failures if frame is unloading
  }
}

export async function loadLabsManifest() {
  if (labsManifestCache) return labsManifestCache;
  if (!labsManifestPromise) {
    labsManifestPromise = fetch(LAB_MANIFEST_URL)
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => (data && typeof data === "object" ? data : {}))
      .catch(() => ({}))
      .then((data) => {
        labsManifestCache = data;
        return data;
      });
  }
  return labsManifestPromise;
}

function getLabsForChapter(manifest, bookId, chId) {
  if (!manifest || !bookId || !chId) return [];
  const compositeKey = `${bookId}/${chId}`;
  const raw =
    manifest[compositeKey] ??
    manifest.chapters?.[compositeKey] ??
    manifest[bookId]?.[chId] ??
    null;

  const collected = [];
  if (raw) {
    const arr = Array.isArray(raw) ? raw : [raw];
    collected.push(...arr);
  }

  const blockPrefix = `${compositeKey}/`;
  const collectFlatEntries = (obj) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith(blockPrefix) && v && typeof v === "object") {
        const blockId = k.slice(blockPrefix.length);
        collected.push({ id: k, blockId, ...v });
      }
    }
  };
  collectFlatEntries(manifest);
  collectFlatEntries(manifest.labs);

  const valid = collected.filter((item) => item && (item.id || item.file || item.src || item.title));
  valid.sort((a, b) => {
    const na = Number(a.blockId);
    const nb = Number(b.blockId);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a.blockId ?? a.id ?? "").localeCompare(String(b.blockId ?? b.id ?? ""), undefined, { numeric: true });
  });

  const seen = new Set();
  const deduped = [];
  for (const item of valid) {
    const uniq = `${item.id || ""}::${item.src || item.file || ""}`;
    if (seen.has(uniq)) continue;
    seen.add(uniq);
    deduped.push(item);
  }
  return deduped;
}

function resolveLabAnchor(bodyEl, lab) {
  if (lab.blockId !== undefined && lab.blockId !== null) {
    const byBlock = bodyEl.querySelector(`:scope > [data-block-id="${CSS.escape(String(lab.blockId))}"]`);
    if (byBlock) return byBlock;
  }
  if (lab.headingId) {
    const cleanId = String(lab.headingId).replace(/^#/, "");
    const byHeading = bodyEl.querySelector(`#${CSS.escape(cleanId)}`);
    if (byHeading) return byHeading;
  }
  if (lab.afterSelector) {
    try {
      const bySel = bodyEl.querySelector(lab.afterSelector);
      if (bySel) return bySel;
    } catch {
      // Ignore malformed custom selectors
    }
  }
  return null;
}

function buildLabTriggerCard(lab) {
  const labId = String(lab.id || lab.src || lab.file || "lab");
  const title = lab.title || "Phòng thí nghiệm Tương tác";
  const kicker = lab.kicker || "INTERACTIVE LAB";
  const desc = lab.description || lab.subtitle || "";
  const btnLabel = lab.buttonLabel || "Mở Lab Tương tác";

  const card = document.createElement("section");
  card.className = "lab-trigger-card";
  card.dataset.labTriggerId = labId;
  card.innerHTML = `
    <div class="lab-trigger-meta">
      <div class="lab-trigger-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="5 3 19 12 5 21 5 3"/>
        </svg>
      </div>
      <div class="lab-trigger-text">
        <span class="lab-trigger-kicker">${escapeHtml(kicker)}</span>
        <h4 class="lab-trigger-title">${escapeHtml(title)}</h4>
        ${desc ? `<p class="lab-trigger-desc">${escapeHtml(desc)}</p>` : ""}
      </div>
    </div>
    <button type="button" class="lab-launch-btn">
      <span>${escapeHtml(btnLabel)}</span>
      <span aria-hidden="true">→</span>
    </button>
  `;

  card.querySelector(".lab-launch-btn")?.addEventListener("click", () => {
    openLabViewer(lab);
  });
  return card;
}

export async function renderChapterLabs({ bookId, chapterId, bodyEl }) {
  if (!bodyEl) return;

  // Idempotency: clean out any previously injected lab trigger cards before inserting
  bodyEl.querySelectorAll(".lab-trigger-card[data-lab-trigger-id]").forEach((el) => el.remove());

  const manifest = await loadLabsManifest();
  const labs = getLabsForChapter(manifest, bookId, chapterId);
  if (!labs.length) return;

  // Verify user hasn't navigated to a different chapter while manifest fetched
  if (!document.body.contains(bodyEl)) return;

  for (const lab of labs) {
    const card = buildLabTriggerCard(lab);
    const anchor = resolveLabAnchor(bodyEl, lab);
    if (anchor) {
      anchor.insertAdjacentElement("afterend", card);
    } else {
      bodyEl.appendChild(card);
    }
  }
}

function getViewerEls() {
  return {
    modal: document.getElementById("lab-viewer-modal"),
    backdrop: document.getElementById("lab-viewer-backdrop"),
    panel: document.getElementById("lab-viewer-panel"),
    header: document.getElementById("lab-viewer-header"),
    kicker: document.getElementById("lab-viewer-kicker"),
    title: document.getElementById("lab-viewer-title"),
    stage: document.getElementById("lab-viewer-stage"),
    closeBtn: document.getElementById("lab-viewer-close"),
  };
}

function teardownLabIframe(stageEl) {
  const stage = stageEl || getViewerEls().stage;
  if (activeLabIframe) {
    try {
      activeLabIframe.src = "about:blank";
    } catch {
      // Ignore cross-origin edge cases
    }
    activeLabIframe.remove();
    activeLabIframe = null;
  }
  if (stage) {
    stage.querySelectorAll("iframe").forEach((el) => {
      try {
        el.src = "about:blank";
      } catch {}
      el.remove();
    });
  }
}

export function openLabViewer(lab) {
  initLabsEngine();
  const { modal, panel, kicker, title, stage } = getViewerEls();
  if (!modal || !panel || !stage || !lab) return;

  teardownLabIframe(stage);
  panel.style.transform = "";
  const backdrop = getViewerEls().backdrop;
  if (backdrop) backdrop.style.opacity = "";

  if (kicker) kicker.textContent = lab.kicker || "INTERACTIVE LAB";
  if (title) title.textContent = lab.title || "Phòng thí nghiệm Tương tác";

  let src =
    lab.src ||
    (lab.file ? `./labs/${String(lab.file).replace(/^\.?\//, "")}` : `./labs/${encodeURIComponent(String(lab.id || "lab"))}.html`);
  if (typeof src === "string" && src.startsWith("labs/")) {
    src = `./${src}`;
  }

  const iframe = document.createElement("iframe");
  iframe.className = "lab-viewer-iframe";
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("loading", "lazy");
  iframe.title = lab.title || "Interactive Technical Lab";

  iframe.addEventListener("load", () => {
    postThemeToLabIframe(iframe);
  });

  iframe.src = src;
  activeLabIframe = iframe;
  stage.appendChild(iframe);

  document.body.classList.remove("mobile-bars-hidden");
  window.dispatchEvent(new CustomEvent("td:hide-selection-bar"));
  modal.hidden = false;
}

export function closeLabViewer() {
  const { modal, panel, backdrop, stage } = getViewerEls();
  if (panel) {
    panel.classList.remove("sheet-dragging");
    panel.style.transform = "";
  }
  if (backdrop) backdrop.style.opacity = "";
  if (modal) modal.hidden = true;
  teardownLabIframe(stage);
}

export function isLabViewerOpen() {
  return getViewerEls().modal?.hidden === false;
}

function bindLabViewerHeaderDrag() {
  const { header, panel, backdrop } = getViewerEls();
  if (!header || !panel || header.dataset.labDragBound === "1") return;
  header.dataset.labDragBound = "1";

  let drag = { active: false, startY: 0, deltaY: 0, startTime: 0 };

  // Bind touch/pointer drag strictly on the header/handle — never over iframe stage
  header.addEventListener("pointerdown", (e) => {
    if (!mobileMQ.matches) return;
    if (e.target.closest("button, a, input, label")) return;
    drag = { active: true, startY: e.clientY, deltaY: 0, startTime: Date.now() };
    header.setPointerCapture?.(e.pointerId);
    panel.classList.add("sheet-dragging");
  });

  header.addEventListener("pointermove", (e) => {
    if (!drag.active || !mobileMQ.matches) return;
    const dy = Math.max(0, e.clientY - drag.startY);
    drag.deltaY = dy;
    panel.style.transform = `translateY(${dy}px)`;
    if (backdrop) {
      backdrop.style.opacity = String(Math.max(0.1, 1 - dy / 320));
    }
    if (dy > 4) e.preventDefault();
  });

  const finishDrag = () => {
    if (!drag.active) return;
    drag.active = false;
    panel.classList.remove("sheet-dragging");
    const elapsed = Math.max(1, Date.now() - drag.startTime);
    const velocity = drag.deltaY / elapsed;

    panel.style.transform = "";
    if (backdrop) backdrop.style.opacity = "";

    if (drag.deltaY > 80 || (drag.deltaY > 32 && velocity > 0.45)) {
      closeLabViewer();
    }
  };

  header.addEventListener("pointerup", finishDrag);
  header.addEventListener("pointercancel", finishDrag);
}

export function initLabsEngine() {
  if (labsInitialized) return;
  labsInitialized = true;

  document.querySelectorAll("[data-close-lab]").forEach((el) => {
    el.addEventListener("click", closeLabViewer);
  });

  bindLabViewerHeaderDrag();

  window.addEventListener("td:theme-changed", () => {
    if (isLabViewerOpen()) {
      postThemeToLabIframe(activeLabIframe);
    }
  });

  if (!activeThemeObserver && typeof MutationObserver !== "undefined") {
    activeThemeObserver = new MutationObserver(() => {
      if (isLabViewerOpen()) {
        postThemeToLabIframe(activeLabIframe);
      }
    });
    activeThemeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-color-mode"],
    });
  }

  window.addEventListener("message", (e) => {
    if (!activeLabIframe?.contentWindow || e.source !== activeLabIframe.contentWindow) return;
    if (e.data && e.data.type === "TECHDOCS_LAB_READY") {
      postThemeToLabIframe(activeLabIframe);
    }
  });
}
