import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DevelopmentSupervisor } from "./dev-supervisor.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: {
  port: { type: "string" }, host: { type: "string" }, strictPort: { type: "boolean" },
  "auth-compare": { type: "boolean" }, "auth-trace": { type: "boolean" },
} });
if (values["auth-compare"] && values["auth-trace"])
  throw new Error("Choose visible auth comparison or headless auth tracing, not both.");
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
  SNS_WORKER_AUTH_DIAGNOSTICS: values["auth-compare"] ? "headed" : values["auth-trace"] ? "headless" : "",
};
const supervisor = new DevelopmentSupervisor({
  cwd: root, env, onStop: code => { process.exitCode = code; },
});
process.once("SIGINT", () => supervisor.stop(0));
process.once("SIGTERM", () => supervisor.stop(0));
supervisor.start("worker", ["tools/sns-connector/remote-server.mjs"]);
let ready = false;
for (let attempt = 0; attempt < 50 && !supervisor.stopping; attempt++) {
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
  supervisor.stop(1);
} else if (!supervisor.stopping) {
  supervisor.enableWorkerRecovery();
  console.log(`Server publishing development: http://localhost:${port}/?mode=guest`);
  console.log("Uses the same SNS server publishing path as EC2. No post is started automatically.");
  if (values["auth-compare"]) {
    console.log("인증 비교 모드: 네이버·인스타그램·스레드·페이스북·유튜브에 같은 Chrome 창을 표시합니다. 앱과 Chrome을 동시에 조작하지 마세요.");
    console.log("로그인이 끝나면 요청한 글의 공개 발행이 자동으로 이어집니다. 비교 중에는 Chrome 창이 작업 종료까지 유지됩니다.");
  }
  supervisor.start("app", ["node_modules/vite/bin/vite.js", "dev", "--host", host, "--port", String(port), "--strictPort"]);
}
