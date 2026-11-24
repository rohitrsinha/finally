import { useTerminalStore, type Frame } from "@/lib/store";

type Factory = (url: string) => EventSource;

const MAX_BACKOFF = 10000;
const OFFLINE_AFTER_MS = 10_000;

let es: EventSource | null = null;
let backoff = 1000;
let timer: ReturnType<typeof setTimeout> | null = null;
let everOpened = false;
let offlineTimer: ReturnType<typeof setTimeout> | null = null;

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

export function ensureStream(
  url = "/api/stream/prices",
  factory: Factory = (u) => new EventSource(u),
): void {
  if (es || timer) return;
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
}
