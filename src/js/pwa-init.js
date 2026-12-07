const DEFAULT_THEME_COLOR = "#F4EFE6";

function normalizeCssColor(raw) {
  if (!raw) return DEFAULT_THEME_COLOR;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;

  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const hex = [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, "0"))
      .join("");
    return `#${hex}`;
  }
  return trimmed;
}

export function syncThemeColorMeta() {
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }

  const rootStyle = getComputedStyle(document.documentElement);
  const tokenBg = rootStyle.getPropertyValue("--bg-base").trim();
  const bodyBg = document.body ? getComputedStyle(document.body).backgroundColor : "";
  const resolved = normalizeCssColor(tokenBg || bodyBg || DEFAULT_THEME_COLOR);

  if (meta.getAttribute("content") !== resolved) {
    meta.setAttribute("content", resolved);
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isSecureContextForSw =
    location.protocol === "https:" ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1";
  if (!isSecureContextForSw) return;

  navigator.serviceWorker
    .register("./sw.js", { scope: "./" })
    .catch(() => {
      // Ignore transient registration errors in restricted browser environments
    });
}

function initPwa() {
  syncThemeColorMeta();

  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(() => {
      syncThemeColorMeta();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-color-mode", "class"],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }
  }

  window.addEventListener("td:theme-changed", syncThemeColorMeta);
  if (document.readyState === "complete") {
    syncThemeColorMeta();
    registerServiceWorker();
  } else {
    window.addEventListener("load", () => {
      syncThemeColorMeta();
      registerServiceWorker();
    }, { once: true });
  }
}

initPwa();
