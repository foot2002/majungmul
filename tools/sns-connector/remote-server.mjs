import { createServer } from "node:http";
import { resolve } from "node:path";
import { Connector } from "./service.mjs";
import { RemoteBrowser } from "./remote-browser.mjs";
import { remoteHandler } from "./remote-http.mjs";
import { MediaStore } from "./media-store.mjs";
import { SocialConnector } from "./social-service.mjs";
import { RemoteSocialBrowser } from "./remote-social-browser.mjs";
import { PLATFORMS } from "./social-protocol.mjs";
import { RemoteWatchdog } from "./remote-watchdog.mjs";
import { execFile } from "node:child_process";
import { appendFileSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";

const secret = process.env.SNS_WORKER_SECRET || "";
if (secret.length < 32) throw new Error("SNS_WORKER_SECRET must contain at least 32 characters");
if (!process.env.SNS_WORKER_ROOT) throw new Error("SNS_WORKER_ROOT is required");
const root = resolve(process.env.SNS_WORKER_ROOT);
const diagnostics = process.env.SNS_WORKER_AUTH_DIAGNOSTICS || "";
if (!["", "headless", "headed"].includes(diagnostics))
  throw new Error("SNS_WORKER_AUTH_DIAGNOSTICS must be headless or headed when enabled");
if (diagnostics === "headed" && process.platform === "linux" && !process.env.DISPLAY)
  throw new Error("Visible authentication comparison requires a local graphical display");
let diagnosticFile;
const browser = new RemoteBrowser(root, {
  visibleAuthComparison: diagnostics === "headed",
  ...(diagnostics ? { authTraceLog: line => {
    if (diagnosticFile !== undefined) appendFileSync(diagnosticFile, line + "\n");
    console.info(line);
  } } : {}),
});
const connector = new Connector(root, browser, { maxConcurrent: 1 });
const media = new MediaStore(root);
const social = Object.fromEntries(Object.keys(PLATFORMS).map(platform => {
  const directory = join(root, "channels", platform);
  return [platform, new SocialConnector(directory, platform,
    new RemoteSocialBrowser(directory, platform, {
      visibleAuthComparison: diagnostics === "headed",
    }), media, { maxConcurrent: 1 })];
}));
const services = [connector, ...Object.values(social)];
let ready = false;
const handler = remoteHandler(connector, browser, secret, console.info, { social, media });
const server = createServer((req, res) => {
  if (!ready) {
    res.writeHead(503);
    res.end();
    return;
  }
  void handler(req, res);
});
server.requestTimeout = 150000; // Stream up to 100 MB videos; browser commands remain bounded.
server.headersTimeout = 10000;
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(Number(process.env.SNS_WORKER_PORT || 43128), "127.0.0.1", resolve);
});
// Bind before cleaning up interrupted guest profiles: a second worker must not
// remove files being used by the already-running process.
try {
  for (const service of services) await service.init();
  await media.init();
  if (diagnostics) {
    const file = join(root, `auth-comparison-${Date.now()}.jsonl`);
    diagnosticFile = openSync(file, "wx", 0o600);
    console.log(`Authentication diagnostics (${diagnostics}): ${file}`);
  }
  ready = true;
} catch (error) {
  server.close();
  throw error;
}
console.log("SNS server worker ready: naver, instagram, threads, facebook, youtube (loopback only, shared concurrency 1)");
let stopping = false;
async function recover(reason) {
  if (stopping) return;
  stopping = true;
  ready = false;
  for (const service of services) service.stopping = true;
  console.warn(`SNS worker recovery: ${reason}`); // Static reason only; no account/input/page data.
  // Do not await Chrome quit: the stuck WebDriver is the reason for recovery.
  // systemd kills every child in this cgroup before starting a new worker.
  const forced = setTimeout(() => process.exit(1), 2000);
  try {
    await Promise.all(services.map(service => service.persist()));
  } finally {
    clearTimeout(forced);
    process.exit(1);
  }
}
const watchdogs = services.map(service => new RemoteWatchdog(service, service.browser, recover));
const monitor = setInterval(() => {
  for (const watchdog of watchdogs) void watchdog.tick().catch(() => recover("watchdog_error"));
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
    for (const service of services) service.stopping = true;
    clearInterval(monitor);
    clearInterval(heartbeatTimer);
    server.close();
    setTimeout(() => process.exit(0), 10000).unref();
    await Promise.allSettled(services.map(service => service.browser.shutdown()));
    if (diagnosticFile !== undefined) closeSync(diagnosticFile);
    await Promise.allSettled(services.map(service => service.writes));
    process.exit(0);
  });
