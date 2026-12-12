/**
 * Entry point of the desktop app's local server process.
 *
 * electron/main.ts forks this file instead of `.next/standalone/server.js`.
 * It installs a Host-header check on every HTTP server in the process and
 * then loads the Next.js standalone server unchanged.
 *
 * Why: the server listens on 127.0.0.1, but a web page in the user's normal
 * browser can still reach it through DNS rebinding (a hostname that first
 * resolves to the attacker and then to 127.0.0.1). Such requests carry the
 * attacker's hostname in `Host`. Accepting only `127.0.0.1:<port>` and
 * `localhost:<port>` closes that path; the Electron window always uses
 * `127.0.0.1:<port>`.
 */
import http from "node:http";

/** True when `host` names this machine's loopback address on `port`. */
export function isAllowedHost(host: string | undefined, port: string): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}

/**
 * Makes every `http.Server` in this process answer 421 to requests whose
 * Host header is not loopback on `port`, before the request reaches Next.js.
 */
export function installHostGuard(port: string): void {
  const originalEmit = http.Server.prototype.emit as (
    this: http.Server,
    event: string | symbol,
    ...args: unknown[]
  ) => boolean;
  http.Server.prototype.emit = function guardedEmit(
    this: http.Server,
    event: string | symbol,
    ...args: unknown[]
  ): boolean {
    if (event === "request") {
      const [req, res] = args as [http.IncomingMessage, http.ServerResponse];
      if (!isAllowedHost(req.headers.host, port)) {
        res.writeHead(421, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
        res.end("Misdirected request\n");
        return true;
      }
    }
    return originalEmit.call(this, event, ...args);
  } as typeof http.Server.prototype.emit;
}

function main(): void {
  const serverJs = process.env.MERAGLYM_SERVER_JS;
  const port = process.env.PORT;
  if (!serverJs || !port) {
    console.error("hostGuard: MERAGLYM_SERVER_JS and PORT must be set");
    process.exit(1);
  }
  installHostGuard(port);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require(serverJs);
}

if (require.main === module) main();
