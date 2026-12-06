declare global {
  interface Window {
    _paq?: Array<unknown[]>;
  }
}

const DEFAULT_MATOMO_URL = "https://matomo.patriktrejtnar.cz/";
const DEFAULT_MATOMO_SITE_ID = "5";

const RAW_MATOMO_URL = (import.meta.env.VITE_MATOMO_URL ?? DEFAULT_MATOMO_URL).trim();
const RAW_MATOMO_SITE_ID = (
  import.meta.env.VITE_MATOMO_SITE_ID ?? DEFAULT_MATOMO_SITE_ID
).trim();
const ENABLE_LOCAL_TRACKING =
  String(import.meta.env.VITE_MATOMO_ENABLE_LOCAL ?? "").trim().toLowerCase() === "true";

let initialized = false;
let lastTrackedUrl: string | null = null;

function isLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === "" ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".localhost")
  );
}

function normalizeBaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (
    !trimmed.startsWith("https://") &&
    !trimmed.startsWith("http://") &&
    !trimmed.startsWith("//")
  ) {
    return null;
  }
  return `${trimmed.replace(/\/+$/, "")}/`;
}

function sanitizeTrackingUrl(href: string): string {
  try {
    const parsed = new URL(href);
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
}

export function initMatomo(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const baseUrl = normalizeBaseUrl(RAW_MATOMO_URL);
  if (!baseUrl || !RAW_MATOMO_SITE_ID) {
    return false;
  }

  if (!ENABLE_LOCAL_TRACKING && isLocalHost(window.location.hostname)) {
    return false;
  }

  if (initialized) {
    return true;
  }

  window._paq = window._paq || [];
  window._paq.push(["disableCookies"]);
  window._paq.push(["enableHeartBeatTimer", 15]);
  window._paq.push(["setTrackerUrl", `${baseUrl}matomo.php`]);
  window._paq.push(["setSiteId", RAW_MATOMO_SITE_ID]);

  if (!document.querySelector('script[data-matomo-loader="true"]')) {
    const script = document.createElement("script");
    script.async = true;
    script.defer = true;
    script.src = `${baseUrl}matomo.js`;
    script.setAttribute("data-matomo-loader", "true");

    const firstScript = document.getElementsByTagName("script")[0];
    if (firstScript?.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }
  }

  initialized = true;
  return true;
}

export function trackPageView(url?: string, title?: string): void {
  if (!initMatomo() || typeof window === "undefined" || !window._paq) {
    return;
  }

  const targetUrl = sanitizeTrackingUrl(url ?? window.location.href);
  if (lastTrackedUrl === targetUrl) {
    return;
  }

  if (lastTrackedUrl !== null) {
    window._paq.push(["setReferrerUrl", lastTrackedUrl]);
  }
  window._paq.push(["setCustomUrl", targetUrl]);
  window._paq.push(["setDocumentTitle", title ?? document.title]);
  window._paq.push(["trackPageView"]);
  window._paq.push(["enableLinkTracking"]);

  lastTrackedUrl = targetUrl;
}
