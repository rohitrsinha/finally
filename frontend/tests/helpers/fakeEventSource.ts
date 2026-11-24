type Listener = (e: MessageEvent) => void;

export class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];

  url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listeners: Record<string, Listener[]> = {};
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ??= []).push(fn);
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }

  emitOpen() {
    this.readyState = 1;
    this.onopen?.();
  }

  emitError(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }

  emitPrices(obj: unknown) {
    this.emitRaw("prices", JSON.stringify(obj));
  }

  emitRaw(type: string, data: string) {
    for (const fn of this.listeners[type] ?? []) {
      fn({ data } as MessageEvent);
    }
  }

  static reset() {
    FakeEventSource.instances = [];
  }
}
