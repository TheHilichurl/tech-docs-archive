import { STORAGE_KEYS, els, state, showToast } from "./state.js";

export const THEMES = [
  {
    id: "warm-sepia",
    name: "Warm Sepia",
    mode: "light",
    desc: "Giấy cổ điển dịu mắt (#F4EFE6)",
    bg: "#F4EFE6",
    accent: "#9A4D2A",
  },
  {
    id: "swiss-clean",
    name: "Swiss Clean",
    mode: "light",
    desc: "Sáng sạch tối giản chuẩn tài liệu",
    bg: "#F8FAFC",
    accent: "#0F62FE",
  },
  {
    id: "tungsten-amber",
    name: "Tungsten Amber",
    mode: "dark",
    desc: "Dark Mode ấm sâu bảo vệ mắt đêm",
    bg: "#12100E",
    accent: "#E58E26",
  },
  {
    id: "titanium-mono",
    name: "Titanium Mono",
    mode: "dark",
    desc: "Graphite tối giản sắc nét cho mã nguồn",
    bg: "#0E1012",
    accent: "#38BDF8",
  },
  {
    id: "deep-cobalt",
    name: "Deep Cobalt",
    mode: "dark",
    desc: "Xanh đêm tương phản cao phân tích kỹ thuật",
    bg: "#070D19",
    accent: "#38BDF8",
  },
  {
    id: "stealth-crimson",
    name: "Stealth Crimson",
    mode: "dark",
    desc: "Đỏ thẫm tương phản cao chuyên bảo mật",
    bg: "#0B090B",
    accent: "#F43F5E",
  },
];

export function normalizeThemeId(raw) {
  if (raw === "light") return "warm-sepia";
  if (raw === "dark") return "tungsten-amber";
  return THEMES.some((t) => t.id === raw) ? raw : "warm-sepia";
}

export function applyTheme(themeId, announce = false) {
  const id = normalizeThemeId(themeId);
  const meta = THEMES.find((t) => t.id === id) || THEMES[0];
  state.theme = id;
  document.documentElement.setAttribute("data-theme", id);
  document.documentElement.setAttribute("data-color-mode", meta.mode);
  localStorage.setItem(STORAGE_KEYS.theme, id);
  renderThemePopover();
  window.dispatchEvent(new CustomEvent("td:theme-changed", { detail: { theme: id, mode: meta.mode } }));
  if (announce) {
    showToast(`Giao diện: ${meta.name} (${meta.mode === "light" ? "Sáng" : "Tối"})`);
  }
}

export function cycleTheme() {
  const idx = THEMES.findIndex((t) => t.id === state.theme);
  const next = THEMES[(idx + 1) % THEMES.length];
  applyTheme(next.id, true);
}

export function renderThemePopover() {
  if (!els.themePopover) return;
  els.themePopover.innerHTML = `
    <div class="theme-popover-title">Chọn bảng màu (Phím T xoay vòng)</div>
    ${THEMES.map((t) => `
      <button type="button" class="theme-option ${t.id === state.theme ? "active" : ""}" data-select-theme="${t.id}" role="menuitemradio" aria-checked="${t.id === state.theme}">
        <span class="theme-swatch" style="background:${t.bg};">
          <span class="theme-swatch-accent" style="background:${t.accent};"></span>
        </span>
        <span class="theme-option-meta">
          <strong>${t.name}</strong>
          <small>${t.desc}</small>
        </span>
      </button>
    `).join("")}
  `;

  els.themePopover.querySelectorAll("[data-select-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyTheme(btn.dataset.selectTheme, true);
      closeThemePopover();
    });
  });
}

export function closeThemePopover() {
  if (!els.themePopover) return;
  els.themePopover.hidden = true;
  els.themeMenuBtn?.setAttribute("aria-expanded", "false");
}

export function initThemes() {
  applyTheme(state.theme, false);

  els.themeMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = els.themePopover.hidden;
    els.themePopover.hidden = !willOpen;
    els.themeMenuBtn.setAttribute("aria-expanded", String(willOpen));
  });

  document.addEventListener("click", (e) => {
    if (!els.themePopover.hidden && !e.target.closest(".theme-picker-wrap")) {
      closeThemePopover();
    }
  });
}
