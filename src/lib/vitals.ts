/**
 * Jersey Valley — Lightweight Core Web Vitals / RUM module.
 * ---------------------------------------------------------------------------
 * Measures LCP, CLS, INP, FCP and TTFB using the native PerformanceObserver
 * API (zero external dependencies). Reports each metric once via
 * `navigator.sendBeacon` when available, falling back to fetch.
 *
 * All functions are safe no-ops in SSR / when the browser APIs are missing.
 * Designed to be imported from Client Components only.
 */

export type WebVitalMetric = {
  name: "LCP" | "CLS" | "INP" | "FCP" | "TTFB";
  value: number;
  rating: "good" | "needs-improvement" | "poor";
  delta: number;
  id: string;
  navigationType: string;
};

type RatingThresholds = { good: number; needsImprovement: number };

const THRESHOLDS: Record<string, RatingThresholds> = {
  LCP: { good: 2500, needsImprovement: 4000 },
  CLS: { good: 0.1, needsImprovement: 0.25 },
  INP: { good: 200, needsImprovement: 500 },
  FCP: { good: 1800, needsImprovement: 3000 },
  TTFB: { good: 800, needsImprovement: 1800 },
};

function rateMetric(name: string, value: number): WebVitalMetric["rating"] {
  const t = THRESHOLDS[name];
  if (!t) return "poor";
  if (value <= t.good) return "good";
  if (value <= t.needsImprovement) return "needs-improvement";
  return "poor";
}

function generateId(): string {
  return (
    Math.random().toString(36).substring(2, 10) +
    Date.now().toString(36)
  );
}

function getNavigationType(): string {
  if (typeof performance === "undefined") return "unknown";
  const entries = performance.getEntriesByType("navigation");
  if (entries.length > 0) {
    const nav = entries[0] as PerformanceNavigationTiming;
    return nav.type ?? "unknown";
  }
  return "unknown";
}

/**
 * Reports a single web vital metric. Uses `navigator.sendBeacon` when
 * available (best for unload / pagehide), falls back to fetch with
 * `keepalive: true`, then swallows errors silently so RUM never breaks the
 * page.
 */
export function reportWebVital(
  metric: WebVitalMetric,
  endpoint = "/api/vitals",
): void {
  const body = JSON.stringify(metric);
  const send = () => {
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, body);
      return;
    }
    if (typeof fetch !== "undefined") {
      fetch(endpoint, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      }).catch(() => {
        /* swallow — RUM must never throw */
      });
    }
  };

  if (typeof document !== "undefined") {
    const schedule = (fn: () => void) => {
      if (typeof requestIdleCallback !== "undefined") {
        requestIdleCallback(fn, { timeout: 1000 });
      } else {
        setTimeout(fn, 100);
      }
    };
    schedule(send);
  } else {
    send();
  }
}

const OBSERVER_OPTIONS = { buffered: true };

/**
 * Measure Largest Contentful Paint (LCP). Reports the final LCP candidate.
 */
function observeLCP(
  onMetric: (m: WebVitalMetric) => void,
): PerformanceObserver | null {
  if (typeof PerformanceObserver === "undefined") return null;
  try {
    const po = new PerformanceObserver((entryList) => {
      const entries = entryList.getEntries();
      const last = entries[entries.length - 1] as PerformanceEntry & {
        renderTime?: number;
        loadTime?: number;
      };
      const value = Math.round(
        (last.renderTime ?? last.loadTime ?? last.startTime) * 10,
      ) / 10;
      onMetric({
        name: "LCP",
        value,
        rating: rateMetric("LCP", value),
        delta: value,
        id: generateId(),
        navigationType: getNavigationType(),
      });
    });
    po.observe({
      entryTypes: ["largest-contentful-paint"],
      ...OBSERVER_OPTIONS,
    });
    return po;
  } catch {
    return null;
  }
}

/**
 * Measure Cumulative Layout Shift (CLS). Reports the running total.
 */
function observeCLS(
  onMetric: (m: WebVitalMetric) => void,
): PerformanceObserver | null {
  if (typeof PerformanceObserver === "undefined") return null;
  let clsValue = 0;
  const sessionId = generateId();
  try {
    const po = new PerformanceObserver((entryList) => {
      for (const entry of entryList.getEntries()) {
        const ls = entry as PerformanceEntry & {
          hadRecentInput?: boolean;
          value?: number;
        };
        if (ls.hadRecentInput) continue;
        clsValue += ls.value ?? 0;
      }
      onMetric({
        name: "CLS",
        value: Math.round(clsValue * 1000) / 1000,
        rating: rateMetric("CLS", clsValue),
        delta: clsValue,
        id: sessionId,
        navigationType: getNavigationType(),
      });
    });
    po.observe({ entryTypes: ["layout-shift"], ...OBSERVER_OPTIONS });
    return po;
  } catch {
    return null;
  }
}

/**
 * Measure Interaction to Next Paint (INP). Reports the max observed value.
 */
function observeINP(
  onMetric: (m: WebVitalMetric) => void,
): PerformanceObserver | null {
  if (typeof PerformanceObserver === "undefined") return null;
  let inpValue = 0;
  try {
    const po = new PerformanceObserver((entryList) => {
      for (const entry of entryList.getEntries()) {
        const e = entry as PerformanceEntry & {
          duration?: number;
          processingStart?: number;
        };
        const value = Math.round((e.duration ?? 0) * 10) / 10;
        if (value > inpValue) inpValue = value;
      }
      onMetric({
        name: "INP",
        value: inpValue,
        rating: rateMetric("INP", inpValue),
        delta: inpValue,
        id: generateId(),
        navigationType: getNavigationType(),
      });
    });
    po.observe({ entryTypes: ["event"], ...OBSERVER_OPTIONS });
    return po;
  } catch {
    return null;
  }
}

/**
 * Measure First Contentful Paint (FCP) and Time to First Byte (TTFB).
 */
function observePaintAndTTFB(
  onMetric: (m: WebVitalMetric) => void,
): PerformanceObserver[] {
  const observers: PerformanceObserver[] = [];

  if (typeof performance === "undefined") return observers;

  try {
    const navEntries = performance.getEntriesByType("navigation");
    if (navEntries.length > 0) {
      const nav = navEntries[0] as PerformanceNavigationTiming;
      const ttfb = Math.round(
        (nav.responseStart - nav.startTime) * 10,
      ) / 10;
      onMetric({
        name: "TTFB",
        value: ttfb,
        rating: rateMetric("TTFB", ttfb),
        delta: ttfb,
        id: generateId(),
        navigationType: getNavigationType(),
      });
    }
  } catch {
    /* skip */
  }

  try {
    const po = new PerformanceObserver((entryList) => {
      for (const entry of entryList.getEntries()) {
        if (entry.name === "first-contentful-paint") {
          const value = Math.round(entry.startTime * 10) / 10;
          onMetric({
            name: "FCP",
            value,
            rating: rateMetric("FCP", value),
            delta: value,
            id: generateId(),
            navigationType: getNavigationType(),
          });
        }
      }
    });
    po.observe({ entryTypes: ["paint"], ...OBSERVER_OPTIONS });
    observers.push(po);
  } catch {
    /* observer unsupported — skip */
  }

  return observers;
}

/**
 * Start measuring all Core Web Vitals and report each via `reportWebVital`.
 * Safe to call multiple times; each metric is reported per observer lifetime.
 * Call from a Client Component's `useEffect`.
 */
export function startWebVitalsMonitoring(
  endpoint = "/api/vitals",
): { stop: () => void } {
  const observers: PerformanceObserver[] = [];
  const stopObservers = () => {
    for (const po of observers) {
      try { po.disconnect(); } catch {}
    }
  };

  const onMetric = (m: WebVitalMetric) => {
    reportWebVital(m, endpoint);
  };

  const lcp = observeLCP(onMetric);
  const cls = observeCLS(onMetric);
  const inp = observeINP(onMetric);
  const paint = observePaintAndTTFB(onMetric);

  if (lcp) observers.push(lcp);
  if (cls) observers.push(cls);
  if (inp) observers.push(inp);
  for (const po of paint) observers.push(po);

  return { stop: stopObservers };
}
