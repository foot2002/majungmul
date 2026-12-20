import test from "node:test";
import assert from "node:assert/strict";
import { DevelopmentSupervisor } from "../dev-supervisor.mjs";

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!(await predicate())) {
    if (Date.now() >= deadline) throw new Error("Process supervision condition timed out.");
    await delay(20);
  }
}
function ready(child) {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => reject(new Error("Fixture readiness timed out.")), 4000);
    child.stdout.on("data", chunk => {
      text += chunk;
      if (text.includes("\n")) {
        clearTimeout(timer);
        resolve(JSON.parse(text.split("\n")[0]));
      }
    });
    child.once("error", error => { clearTimeout(timer); reject(error); });
  });
}
const appArgs = ["-e", `
  const http = require('node:http');
  const server = http.createServer((req,res) => res.end('app available'));
  server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
`];
const workerArgs = ["-e", `
  const {spawn} = require('node:child_process');
  const descendant = spawn(process.execPath,['-e',
    "const s=require('node:http').createServer((q,r)=>r.end('old browser'));s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"
  ],{stdio:['ignore','pipe','ignore']});
  descendant.stdout.once('data',data=>console.log(JSON.stringify({descendantPort:Number(String(data).trim())})));
  setInterval(()=>{},1000);
`];
function setup(t, restartDelay = 80) {
  const stopped = [], messages = [];
  const supervisor = new DevelopmentSupervisor({
    cwd: process.cwd(), env: process.env, stdio: "pipe", restartDelay, maxRestartDelay: 200,
    onStop: code => stopped.push(code), log: message => messages.push(message),
  });
  t.after(async () => { supervisor.stop(); await waitFor(() => supervisor.children.size === 0); });
  return { supervisor, stopped, messages };
}
const options = { skip: process.platform === "win32", timeout: 10000 };

test("worker recovery keeps the same web server available and kills old browser descendants before restarting", options, async t => {
  const { supervisor, stopped } = setup(t);
  const worker = supervisor.start("worker", workerArgs);
  const { descendantPort } = await ready(worker);
  supervisor.enableWorkerRecovery();
  const app = supervisor.start("app", appArgs);
  const { port } = await ready(app);
  assert.equal(await (await fetch(`http://127.0.0.1:${descendantPort}`)).text(), "old browser");
  worker.kill("SIGKILL");
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}`);
    assert.equal(await response.text(), "app available");
    assert.equal(supervisor.children.get("app")?.pid, app.pid);
    const replacement = supervisor.children.get("worker");
    return replacement && replacement.pid !== worker.pid;
  });
  await ready(supervisor.children.get("worker"));
  await assert.rejects(fetch(`http://127.0.0.1:${descendantPort}`, { signal: AbortSignal.timeout(500) }));
  assert.deepEqual(stopped, []);
});

test("manual shutdown cancels pending worker recovery and leaves no child processes", options, async t => {
  const { supervisor, stopped, messages } = setup(t, 200);
  const worker = supervisor.start("worker", workerArgs);
  await ready(worker);
  supervisor.enableWorkerRecovery();
  const app = supervisor.start("app", appArgs);
  await ready(app);
  worker.kill("SIGKILL");
  await waitFor(() => messages.some(message => message.includes("restarting")));
  supervisor.stop(0);
  await waitFor(() => supervisor.children.size === 0);
  await delay(300);
  assert.equal(supervisor.children.size, 0);
  assert.deepEqual(stopped, [0]);
});

test("an unexpected web server exit still shuts down its worker", options, async t => {
  const { supervisor, stopped } = setup(t);
  await ready(supervisor.start("worker", workerArgs));
  supervisor.enableWorkerRecovery();
  const app = supervisor.start("app", appArgs);
  await ready(app);
  app.kill("SIGKILL");
  await waitFor(() => supervisor.children.size === 0);
  assert.deepEqual(stopped, [1]);
});

test("initial worker startup failure fails clearly instead of restarting endlessly", options, async t => {
  const { supervisor, stopped } = setup(t);
  supervisor.start("worker", ["-e", "process.exit(1)"]);
  await waitFor(() => stopped.length > 0);
  await delay(150);
  assert.equal(supervisor.children.size, 0);
  assert.deepEqual(stopped, [1]);
});
