import { createServer } from "node:http";
import { resolve } from "node:path";
import { Connector } from "./service.mjs";
import { RemoteBrowser } from "./remote-browser.mjs";
import { remoteHandler } from "./remote-http.mjs";
import { RemoteWatchdog } from "./remote-watchdog.mjs";
import { execFile } from "node:child_process";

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
async function recover(reason) {
  if (stopping) return;
  stopping = true;
  ready = false;
  connector.stopping = true;
  console.warn(`Naver worker recovery: ${reason}`); // Static reason only; no account/input/page data.
  // Do not await Chrome quit: the stuck WebDriver is the reason for recovery.
  // systemd kills every child in this cgroup before starting a new worker.
  const forced = setTimeout(() => process.exit(1), 2000);
  try {
    await connector.persist();
  } finally {
    clearTimeout(forced);
    process.exit(1);
  }
}
const watchdog = new RemoteWatchdog(connector, browser, recover);
const monitor = setInterval(() => {
  void watchdog.tick().catch(() => recover("watchdog_error"));
}, 1000);
monitor.unref();
let heartbeatBusy = false;
function heartbeat() {
  if (!process.env.NOTIFY_SOCKET || !process.env.WATCHDOG_USEC || stopping || heartbeatBusy) return;
  heartbeatBusy = true;
  execFile("/usr/bin/systemd-notify", ["WATCHDOG=1"], { timeout: 3000 }, (error) => {
    heartbeatBusy = false;
    if (error && !stopping) console.warn("Naver worker watchdog notification failed");
  });
}
heartbeat();
const heartbeatTimer = setInterval(heartbeat, 10000);
heartbeatTimer.unref();
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    ready = false;
    connector.stopping = true;
    clearInterval(monitor);
    clearInterval(heartbeatTimer);
    server.close();
    setTimeout(() => process.exit(0), 10000).unref();
    await browser.shutdown();
    await connector.writes.catch(() => {});
    process.exit(0);
  });
