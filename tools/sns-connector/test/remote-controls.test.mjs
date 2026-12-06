import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteBrowser } from "../remote-browser.mjs";

test("remote keyboard controls perform native editing and confirmation; scrolling and captures preserve the page", {
  skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 90000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mj-auth-controls-"));
  let requests = 0;
  const server = createServer((request, response) => {
    if (request.url === "/") requests++;
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html lang="ko"><body style="min-height:2600px">
      <form onsubmit="event.preventDefault();window.submitted++">
        <input id="first" aria-label="첫 입력"><input id="second" aria-label="다음 입력">
        <button id="confirm" type="submit">확인</button>
      </form>
      <textarea id="multiline" aria-label="여러 줄 입력"></textarea>
      <p style="margin-top:950px">아래쪽 화면</p>
      <script>window.submitted=0;window.cancelEnter=false;
      document.addEventListener('keydown',event=>{if(window.cancelEnter&&event.key==='Enter')event.preventDefault()})</script>
    </body></html>`);
  });
  let driver;
  t.after(async () => {
    await driver?.quit();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = new RemoteBrowser(root);
  driver = await browser.buildDriver(join(root, "profile"));
  await driver.get(`http://127.0.0.1:${server.address().port}/`);
  // A local fixture only; never operate a real authentication challenge or post.
  driver.getCurrentUrl = async () => "https://nid.naver.com/fixture";
  const job = { id: "controls-fixture", status: "needs_auth" };
  browser.drivers.set(job.id, { driver, remoteJobId: job.id, headless: false });
  const send = async input => {
    const frame = await browser.screen(job);
    return browser.input(job, { frame: frame.id, ...input });
  };
  const key = key => send({ type: "key", key });
  await driver.executeScript("document.getElementById('first').focus()");
  await send({ type: "text", text: "테스트12" });
  await key("Backspace");
  assert.equal(await driver.executeScript("return document.getElementById('first').value"), "테스트1");
  await key("Tab");
  assert.equal(await driver.executeScript("return document.activeElement.id"), "second");
  await key("Enter");
  assert.equal(await driver.executeScript("return window.submitted"), 1, "Enter in an input must submit the form once");
  await key("Tab");
  assert.equal(await driver.executeScript("return document.activeElement.id"), "confirm");
  await key("Enter");
  assert.equal(await driver.executeScript("return window.submitted"), 2, "Enter must activate a focused confirmation button once");
  await driver.executeScript("window.cancelEnter=true");
  await key("Enter");
  assert.equal(await driver.executeScript("return window.submitted"), 2, "Respect the page's key cancellation");
  await driver.executeScript("window.cancelEnter=false;document.getElementById('multiline').focus()");
  await key("Enter");
  assert.equal(await driver.executeScript("return document.getElementById('multiline').value"), "\n");
  assert.equal(await driver.executeScript("return window.submitted"), 2);
  const before = await browser.screen(job);
  await send({ type: "scroll", delta: 400 });
  await driver.wait(async () => await driver.executeScript("return scrollY>0"), 3000);
  const after = await browser.screen(job);
  assert.notEqual(before.image, after.image);
  await send({ type: "scroll", delta: -400 });
  await driver.wait(async () => await driver.executeScript("return scrollY===0"), 3000);
  const refreshed = await browser.screen(job);
  assert.notEqual(refreshed.id, after.id);
  assert.equal(await driver.executeScript("return document.getElementById('first').value"), "테스트1");
  assert.equal(requests, 1, "Refreshing the screenshot must not reload authentication");
  // Security checks can use a click handler without a form or Enter handler.
  // A keyboard-only confirmation silently does nothing on this kind of page.
  await driver.executeScript(`
    document.body.innerHTML='<input id="verification"><button id="verify" type="button" style="margin-top:1000px">확인</button>';
    window.confirmations=0;
    document.getElementById('verify').onclick=()=>window.confirmations++;
    document.getElementById('verification').focus();
  `);
  await assert.rejects(send({ type: "confirm" }), /입력칸이 비어/);
  await send({ type: "text", text: "previous-fixture-input" });
  await send({ type: "text", text: "manual-fixture-input" });
  assert.equal(await driver.executeScript("return document.getElementById('verification').value"), "manual-fixture-input", "Resending replaces the old entry instead of appending");
  await key("Enter");
  assert.equal(await driver.executeScript("return window.confirmations"), 0);
  const confirmed = await send({ type: "confirm" });
  assert.equal(confirmed.confirmationClick, true);
  assert.ok(confirmed.pointerEvents.some(event => event.type === "click" && event.target === "confirm" && event.trusted));
  assert.equal(await driver.executeScript("return window.confirmations"), 1);
  assert.equal(await driver.executeScript("return document.getElementById('verification').value"), "manual-fixture-input");
  await driver.executeScript("document.getElementById('verify').disabled=true");
  await assert.rejects(send({ type: "confirm" }), /비활성화/);
  await driver.executeScript(`
    document.getElementById('verify').disabled=false;
    const duplicate=document.createElement('button'); duplicate.textContent='확인'; document.body.append(duplicate);
  `);
  await assert.rejects(send({ type: "confirm" }), /하나로 찾지/);
  assert.equal(await driver.executeScript("return window.confirmations"), 1, "Never guess between confirmation buttons");
  await driver.executeScript("document.getElementById('verification').maxLength=2;document.getElementById('verification').focus()");
  await assert.rejects(send({ type: "text", text: "long-fixture-input" }), /그대로 반영되지/);
  await driver.executeScript(`
    document.body.innerHTML='<button type="button" id="disappear">확인</button>';
    document.getElementById('disappear').onclick=event=>event.target.remove();
  `);
  assert.equal((await send({ type: "confirm" })).confirmationClick, true, "Observe the click even when the handler removes its button");
  assert.equal(await driver.executeScript("return Object.keys(window).some(key=>key.startsWith('mj-click-'))"), false, "Remove observers after each action");
});
