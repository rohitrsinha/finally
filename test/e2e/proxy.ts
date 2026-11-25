import net from "node:net";

export interface Proxy {
  url: string;
  sever(): void;
  restore(): void;
  close(): Promise<void>;
}

/** Local TCP proxy that can cut open connections (page.route/setOffline cannot cut an open EventSource). */
export async function startProxy(
  listenPort: number,
  targetHost: string,
  targetPort: number,
): Promise<Proxy> {
  let blocked = false;
  const sockets = new Set<net.Socket>();

  const track = (s: net.Socket): void => {
    sockets.add(s);
    s.on("error", () => {});
    s.on("close", () => sockets.delete(s));
  };

  const server = net.createServer((client) => {
    track(client);
    if (blocked) {
      client.destroy();
      return;
    }
    const upstream = net.connect(targetPort, targetHost);
    track(upstream);
    client.pipe(upstream);
    upstream.pipe(client);
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => resolve());
  });

  return {
    url: `http://127.0.0.1:${listenPort}`,
    sever() {
      blocked = true;
      for (const s of sockets) s.destroy();
    },
    restore() {
      blocked = false;
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
