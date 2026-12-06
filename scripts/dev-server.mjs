import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: {
  port: { type: "string" }, host: { type: "string" }, strictPort: { type: "boolean" },
} });
const port = Number(values.port || process.env.MAJUNGMUL_DEV_PORT || 5180);
const host = values.host || "127.0.0.1";
if (!["127.0.0.1", "localhost"].includes(host))
  throw new Error("Local server development binds to localhost or 127.0.0.1 only.");
const workerPort = Number(process.env.MAJUNGMUL_DEV_WORKER_PORT || 43128);
if (![port, workerPort].every(p => Number.isInteger(p) && p > 1023 && p < 65536) || port === workerPort)
  throw new Error("Use two distinct local ports between 1024 and 65535.");
const workerRoot = join(homedir(), ".majungmul-sns-dev-server");

// Do not silently attach to another worker or silently move Vite to another port.
for (const value of [port, workerPort]) {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(value, value === port ? host : "127.0.0.1", resolve);
  });
  await new Promise(resolve => probe.close(resolve));
}
await mkdir(workerRoot, { recursive: true, mode: 0o700 });
await chmod(workerRoot, 0o700);
// Keep owner IDs stable across local restarts, as on EC2. A rotating secret
// would orphan saved member profiles and invalidate every guest session.
const secretFile = join(workerRoot, "worker-secret");
try {
  await writeFile(secretFile, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
await chmod(secretFile, 0o600);
const secret = (await readFile(secretFile, "utf8")).trim();
if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error("Local worker secret is invalid; it was not replaced.");
const env = {
  ...process.env,
  SNS_WORKER_URL: `http://127.0.0.1:${workerPort}`,
  SNS_WORKER_PORT: String(workerPort),
  SNS_WORKER_ROOT: workerRoot,
  SNS_WORKER_SECRET: secret,
};
const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
  const forced = setTimeout(() => {
    for (const child of children) {
      if (process.platform === "win32") child.kill("SIGKILL");
      else { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
    }
  }, 12000);
  forced.unref();
}
function start(args) {
  const child = spawn(process.execPath, args, {
    cwd: root, env, stdio: "inherit", detached: process.platform !== "win32",
  });
  children.add(child);
  child.on("error", () => { console.error("Local development process could not start."); stop(1); });
  child.on("exit", (code) => {
    // A failed worker may leave Chrome descendants behind. They belong only to
    // this launcher-created process group, never to the user's existing Chrome.
    if (process.platform !== "win32") {
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
    }
    children.delete(child);
    if (!stopping) stop(code || 1);
  });
  return child;
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
start(["tools/sns-connector/remote-server.mjs"]);
let ready = false;
for (let attempt = 0; attempt < 50 && !stopping; attempt++) {
  try {
    const response = await fetch(`${env.SNS_WORKER_URL}/health`, {
      headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(1000),
    });
    if (response.ok && (await response.json()).ready) { ready = true; break; }
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 200));
}
if (!ready) {
  console.error("Local server worker is unavailable. Run npm --prefix tools/sns-connector ci first.");
  stop(1);
} else if (!stopping) {
  console.log(`Server publishing development: http://localhost:${port}/?mode=guest`);
  console.log("Uses the same remote-server/RemoteBrowser path as EC2. No Naver post is started automatically.");
  start(["node_modules/vite/bin/vite.js", "dev", "--host", host, "--port", String(port), "--strictPort"]);
}
