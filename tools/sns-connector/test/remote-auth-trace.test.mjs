import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { By } from "selenium-webdriver";
import { RemoteBrowser } from "../remote-browser.mjs";
import { RemoteAuthTrace, safeAuthObservation } from "../remote-auth-trace.mjs";

test("diagnostic records discard page contents, credentials and unrecognized protocol fields", () => {
  const secret = "fixture-private-value";
  const pointer = safeAuthObservation("Runtime.bindingCalled", {
    name: "binding", payload: JSON.stringify({ type: "click", source: "browser", target: "confirm", trusted: true, text: secret, x: 123 }),
  }, "binding");
  assert.deepEqual(pointer, { phase: "pointer", type: "click", source: "browser", target: "confirm", trusted: true });
  for (const payload of ["not-json", "null", JSON.stringify({ type: "input", text: secret })])
    assert.equal(safeAuthObservation("Runtime.bindingCalled", { name: "binding", payload }, "binding"), null);
  assert.equal(safeAuthObservation("Runtime.consoleAPICalled", { text: secret }, "binding"), null);
  const request = { url: `https://nid.naver.com/private?token=${secret}`, method: "POST", postData: secret, headers: { Cookie: secret } };
  assert.deepEqual(safeAuthObservation("Network.requestWillBeSent", { type: "XHR", request }, "binding"), { phase: "request", resource: "XHR", method: "POST" });
  assert.deepEqual(safeAuthObservation("Network.responseReceived", { type: "Fetch", response: { ...request, status: 403, body: secret } }, "binding"), { phase: "response", resource: "Fetch", status: 403 });
  assert.equal(safeAuthObservation("Network.requestWillBeSent", { type: "Image", request }, "binding"), null);
  assert.equal(safeAuthObservation("Network.requestWillBeSent", { type: "XHR", request: { ...request, url: "https://example.com/" } }, "binding"), null);
  assert.deepEqual(safeAuthObservation("Page.frameNavigated", { frame: { url: `https://blog.naver.com/private?token=${secret}` } }, "binding"), { phase: "navigation", destination: "blog" });
  assert.equal(safeAuthObservation("Page.frameNavigated", { frame: { parentId: "parent", url: request.url } }, "binding"), null);
});

test("headless is the default; visible comparison is explicit and logical mode changes never rebuild the driver", async () => {
  for (const visibleAuthComparison of [false, true]) {
    const starts = [], sizes = [];
    const driver = {
      manage: () => ({ setTimeouts: async () => {}, window: () => ({ setRect: async rect => sizes.push(rect) }) }),
      sendDevToolsCommand: async () => {}, getExecutor: () => ({ execute: async () => {} }),
    };
    const browser = new RemoteBrowser("unused", { visibleAuthComparison, factory: async (_profile, options) => { starts.push(options); return driver; } });
    const actual = await browser.buildDriver("fixture-profile");
    const context = { driver: actual, headless: true };
    await browser.changeMode(context, false);
    await browser.changeMode(context, true);
    assert.deepEqual(starts, [{ headless: !visibleAuthComparison }]);
    assert.equal(context.driver, actual);
    assert.deepEqual(sizes.map(rect => rect.width), [560, 1280]);
  }
});

for (const visibleAuthComparison of [false, true]) {
  const mode = visibleAuthComparison ? "headed" : "headless";
  test(`${mode}: app and direct fixture clicks stay distinguishable across navigation without replacing Chrome`, {
    skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000,
  }, async t => {
    const root = await mkdtemp(join(tmpdir(), "mj-auth-compare-"));
    let confirmations = 0;
    const server = createServer((req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (req.url === "/confirm") { confirmations++; res.end("ok"); return; }
      res.end(`<!doctype html><html lang="ko"><body><input id="answer">
        <button id="confirm" type="button">확인</button>
        <script>document.getElementById('confirm').onclick=async()=>{
          await fetch('/confirm',{method:'POST',body:document.getElementById('answer').value});
          if(location.pathname==='/')location.href='/next';
        }</script></body></html>`);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const browser = new RemoteBrowser(root, { visibleAuthComparison });
    let trace;
    t.after(async () => {
      trace?.stop();
      await browser.shutdown();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      await rm(root, { recursive: true, force: true });
    });
    const job = { id: `fixture-${mode}`, status: "needs_auth" };
    const context = await browser.open(job, false), driver = context.driver;
    const sessionId = (await driver.getSession()).getId();
    const logs = [];
    trace = context.authTrace = new RemoteAuthTrace(driver, {
      jobId: job.id, mode, origin, active: () => context.headless === false,
      log: line => logs.push(JSON.parse(line)),
    });
    await trace.start();
    await browser.changeMode(context, false);
    await driver.get(origin);
    const currentUrl = driver.getCurrentUrl.bind(driver);
    // Only the fixture maps the auth origin. No real Naver login or post occurs.
    driver.getCurrentUrl = async () => "https://nid.naver.com/fixture";
    const send = async input => browser.input(job, { ...input, frame: (await browser.screen(job)).id });
    const privateValue = "private-fixture-value";
    await send({ type: "text", text: privateValue });
    await send({ type: "confirm" });
    await driver.wait(async () => (await currentUrl()).endsWith("/next"), 5000);
    await driver.findElement(By.id("answer")).sendKeys(privateValue);
    // A browser-side fixture control outside the app forwarding interval stands
    // in for a physical click. Live comparison still requires the user to click.
    await driver.findElement(By.id("confirm")).click();
    await driver.wait(async () => confirmations === 2 && logs.some(row => row.phase === "pointer" && row.source === "browser" && row.target === "confirm" && row.type === "click"), 5000);
    for (const source of ["app", "browser"])
      assert.ok(logs.some(row => row.phase === "pointer" && row.source === source && row.target === "confirm" && row.type === "click" && row.trusted), source);
    assert.ok(logs.some(row => row.phase === "request" && row.resource === "Fetch" && row.method === "POST"));
    assert.ok(logs.some(row => row.phase === "response" && row.status === 200));
    assert.ok(logs.filter(row => row.phase === "navigation").length >= 2);
    assert.equal(JSON.stringify(logs).includes(privateValue), false);
    assert.equal(JSON.stringify(logs).includes(origin), false);
    await browser.changeMode(context, true);
    assert.equal((await context.driver.getSession()).getId(), sessionId);
    assert.equal(confirmations, 2, "No automatic confirmation replay");
    // Observations cease after authentication; unrelated page data cannot enter the log.
    const before = logs.length;
    await driver.findElement(By.id("confirm")).click();
    await driver.wait(async () => confirmations === 3, 3000);
    assert.equal(logs.length, before);
    trace.stop();
    assert.equal(trace.socket.listeners("message").includes(trace.listener), false);
  });
}
