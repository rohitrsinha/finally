import { useTerminalStore, type DataSource, type Frame } from "@/lib/store";

type Factory = (url: string) => EventSource;

const MAX_BACKOFF = 10000;
const OFFLINE_AFTER_MS = 10_000;
// Browsers allow ~6 HTTP/1.1 connections per origin and every open EventSource
// pins one, so a 7th tab sat on RECONNECTING forever. Hidden tabs release
// their stream after this grace period and reopen it when shown again.
export const HIDDEN_CLOSE_MS = 3000;

let es: EventSource | null = null;
let backoff = 1000;
let timer: ReturnType<typeof setTimeout> | null = null;
let everOpened = false;
let offlineTimer: ReturnType<typeof setTimeout> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let current: { url: string; factory: Factory } | null = null;
let visibilityBound = false;

/** First failure starts the OFFLINE escalation; repeats never restart it (WR-04). */
function noteFailure(): void {
  const store = useTerminalStore.getState();
  if (!offlineTimer && store.status !== "offline") {
    offlineTimer = setTimeout(() => {
      offlineTimer = null;
      useTerminalStore.getState().setStatus("offline");
    }, OFFLINE_AFTER_MS);
  }
  if (store.status !== "offline") store.setStatus("reconnecting");
}

function clearFailure(): void {
  if (offlineTimer) clearTimeout(offlineTimer);
  offlineTimer = null;
}

function open(url: string, factory: Factory, retry = false): void {
  const store = useTerminalStore.getState();
  if (store.status !== "offline") {
    store.setStatus(retry || everOpened ? "reconnecting" : "connecting");
  }
  const source = factory(url);
  es = source;

  source.onopen = () => {
    clearFailure();
    everOpened = true;
    backoff = 1000;
    useTerminalStore.getState().markOpen();
  };

  // Named events: onmessage never fires, the listener is mandatory.
  source.addEventListener("prices", (e: MessageEvent) => {
    try {
      const frame = JSON.parse(e.data) as Frame;
      useTerminalStore.getState().ingest(frame);
    } catch (err) {
      console.error("Malformed price frame", err);
    }
  });

  source.addEventListener("source", (e: MessageEvent) => {
    try {
      const d = JSON.parse(e.data) as DataSource;
      if (d && typeof d.simulated === "boolean") {
        useTerminalStore.getState().setDataSource({
          source: String(d.source),
          simulated: d.simulated,
          reason: typeof d.reason === "string" ? d.reason : null,
        });
      }
    } catch (err) {
      console.error("Malformed source frame", err);
    }
  });

  source.onerror = () => {
    if (source.readyState === 2) {
      source.close();
      es = null;
      noteFailure();
      const wait = backoff;
      backoff = Math.min(backoff * 2, MAX_BACKOFF);
      timer = setTimeout(() => {
        timer = null;
        open(url, factory, true);
      }, wait);
    } else {
      // Native EventSource retry (server sends `retry: 1000`).
      noteFailure();
    }
  };
}

/** Close the stream (and any pending retry) without counting it as a failure. */
function pause(): void {
  hideTimer = null;
  if (!es && !timer) return;
  if (timer) clearTimeout(timer);
  timer = null;
  if (es) es.close();
  es = null;
  clearFailure();
  paused = true;
}

function onVisibilityChange(): void {
  if (document.visibilityState === "hidden") {
    if (!hideTimer && !paused) hideTimer = setTimeout(pause, HIDDEN_CLOSE_MS);
    return;
  }
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = null;
  if (paused && current) {
    paused = false;
    backoff = 1000;
    open(current.url, current.factory, true);
  }
}

export function ensureStream(
  url = "/api/stream/prices",
  factory: Factory = (u) => new EventSource(u),
): void {
  current = { url, factory };
  if (!visibilityBound && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
    visibilityBound = true;
  }
  if (es || timer || paused) return;
  // Tabs opened in the background start hidden and fire no visibilitychange
  // until shown, so they must not take a connection slot up front (WR-08).
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    paused = true;
    return;
  }
  open(url, factory);
}

export function resetStreamForTests(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (es) es.close();
  es = null;
  backoff = 1000;
  everOpened = false;
  clearFailure();
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = null;
  paused = false;
  current = null;
  if (visibilityBound && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", onVisibilityChange);
  }
  visibilityBound = false;
}
