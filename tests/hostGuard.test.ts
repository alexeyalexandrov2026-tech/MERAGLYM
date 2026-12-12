import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { installHostGuard, isAllowedHost } from "../electron/hostGuard";

test("isAllowedHost accepts only loopback names on the server's port", () => {
  assert.equal(isAllowedHost("127.0.0.1:4100", "4100"), true);
  assert.equal(isAllowedHost("localhost:4100", "4100"), true);
  assert.equal(isAllowedHost("LocalHost:4100", "4100"), true);
  assert.equal(isAllowedHost("127.0.0.1", "4100"), false);
  assert.equal(isAllowedHost("127.0.0.1:80", "4100"), false);
  assert.equal(isAllowedHost("rebind.example:4100", "4100"), false);
  assert.equal(isAllowedHost("127.0.0.1:4100.rebind.example", "4100"), false);
  assert.equal(isAllowedHost(undefined, "4100"), false);
  assert.equal(isAllowedHost("", "4100"), false);
});

let server: http.Server;
let port = "";

before(async () => {
  server = http.createServer((_req, res) => res.end("ok"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = String((server.address() as net.AddressInfo).port);
  installHostGuard(port);
});

after(() => server.close());

/** Sends a raw HTTP/1.1 request so the Host header is exactly `host`. */
function statusFor(host: string | null): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = net.connect(Number(port), "127.0.0.1", () => {
      const hostLine = host === null ? "" : `Host: ${host}\r\n`;
      sock.write(`GET / HTTP/1.1\r\n${hostLine}Connection: close\r\n\r\n`);
    });
    let data = "";
    sock.on("data", (d) => (data += d.toString()));
    sock.on("end", () => resolve(Number(data.split(" ")[1])));
    sock.on("error", reject);
  });
}

test("the guarded server answers loopback hosts and refuses others with 421", async () => {
  assert.equal(await statusFor(`127.0.0.1:${port}`), 200);
  assert.equal(await statusFor(`localhost:${port}`), 200);
  assert.equal(await statusFor(`rebind.example:${port}`), 421);
  assert.equal(await statusFor("127.0.0.1"), 421);
});
