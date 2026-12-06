import { createServer } from "node:http";
import { resolve } from "node:path";
import { Connector } from "./service.mjs";
import { RemoteBrowser } from "./remote-browser.mjs";
import { remoteHandler } from "./remote-http.mjs";

const secret = process.env.SNS_WORKER_SECRET || "";
if (secret.length < 32) throw new Error("SNS_WORKER_SECRET must contain at least 32 characters");
if (!process.env.SNS_WORKER_ROOT) throw new Error("SNS_WORKER_ROOT is required");
const root = resolve(process.env.SNS_WORKER_ROOT);
const browser = new RemoteBrowser(root);
const connector = new Connector(root, browser, { maxConcurrent: 1 });
let ready = false;
const handler = remoteHandler(connector, browser, secret);
const server = createServer((req, res) => {
  if (!ready) {
    res.writeHead(503);
    res.end();
    return;
  }
  void handler(req, res);
});
server.requestTimeout = 25000;
server.headersTimeout = 10000;
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(Number(process.env.SNS_WORKER_PORT || 43128), "127.0.0.1", resolve);
});
// Bind before cleaning up interrupted guest profiles: a second worker must not
// remove files being used by the already-running process.
try {
  await connector.init();
  ready = true;
} catch (error) {
  server.close();
  throw error;
}
console.log("Naver server worker ready (loopback only, concurrency 1)");
let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    ready = false;
    server.close();
    await browser.shutdown();
    await connector.writes.catch(() => {});
    process.exit(0);
  });
