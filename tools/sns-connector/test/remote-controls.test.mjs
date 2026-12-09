import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteBrowser } from "../remote-browser.mjs";
import { closeClickObserver } from "../remote-click-observer.mjs";

test("manual click observations distinguish enabled, disabled and removed buttons in a cross-process frame", {
  skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mj-click-observation-"));
  const browser = new RemoteBrowser(root);
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(request.url === "/child"
      ? `<!doctype html><button id="action" style="position:absolute;left:100px;top:100px;width:200px;height:80px">다음</button>
        <script>window.clicks=0;document.getElementById('action').onclick=()=>window.clicks++;</script>`
      : `<!doctype html><body style="margin:0;min-height:1500px"><iframe style="position:absolute;left:30px;top:120px;width:600px;height:400px;border:3px solid" src="http://localhost:${server.address().port}/child"></iframe></body>`);
  });
  await new Promise(resolve => server.listen(0, resolve));
  t.after(async () => {
    await browser.shutdown(); server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const job = { id: "cross-process-observation", status: "needs_auth" };
  const context = await browser.open(job, false), driver = context.driver;
  await browser.changeMode(context, false);
  await driver.get(`http://127.0.0.1:${server.address().port}`);
  driver.getCurrentUrl = async () => "https://nid.naver.com/fixture";
  const targets = await driver.sendAndGetDevToolsCommand("Target.getTargets", {});
  assert.ok(targets.targetInfos.some(target => target.type === "iframe"), "Fixture must use a separate iframe process");
  const click = async (y = 250) => {
    const frame = await browser.screen(job);
    return browser.input(job, { frame: frame.id, type: "click", x: 210, y });
  };
  const first = await click();
  assert.equal(first.target, "button");
  assert.equal(first.buttonKind, "next");
  assert.equal(first.targetDisabled, false);
  assert.equal(first.clickObserved, true);
  // The observer must not switch the frame used by concurrent login polling.
  assert.equal(await driver.executeScript("return window===top"), true);
  await driver.switchTo().frame(0);
  assert.equal(await driver.executeScript("return window.clicks"), 1);
  await driver.executeScript("document.getElementById('action').disabled=true");
  await driver.switchTo().defaultContent();
  const disabled = await click();
  assert.equal(disabled.targetDisabled, true);
  assert.equal(disabled.buttonKind, "next");
  assert.equal(disabled.clickObserved, false);
  await driver.switchTo().frame(0);
  assert.equal(await driver.executeScript("return window.clicks"), 1, "A disabled button is never forced or retried");
  await driver.executeScript("document.getElementById('action').disabled=false;document.getElementById('action').textContent='확인';document.getElementById('action').onclick=event=>{window.clicks++;event.target.remove();}");
  await driver.switchTo().defaultContent();
  await driver.executeScript("scrollTo(0,100)");
  const removed = await click(150);
  assert.equal(removed.clickObserved, true, "Retain the native click observation if its handler removes the button");
  assert.equal(removed.buttonKind, "confirm");
  await driver.switchTo().frame(0);
  assert.equal(await driver.executeScript("return window.clicks"), 2);
  await driver.executeScript(`
    const button = document.createElement('button');
    button.style = 'position:absolute;left:100px;top:100px;width:200px;height:80px';
    button.textContent = '일반 테스트 버튼';
    button.onclick = () => window.clicks++;
    document.body.append(button);
  `);
  await driver.switchTo().defaultContent();
  closeClickObserver(context);
  const originalCapabilities = driver.getCapabilities;
  driver.getCapabilities = async () => { throw new Error("fixture observer unavailable"); };
  try {
    const unavailable = await click(150);
    assert.equal(unavailable.clickObserved, null, "Missing observation is unknown, not failure or success");
    await driver.switchTo().frame(0);
    assert.equal(await driver.executeScript("return window.clicks"), 3, "Observation failure neither blocks nor repeats the user's click");
  } finally { driver.getCapabilities = originalCapabilities; }
});

test("embedded manual controls preserve screenshot coordinates and native clicks before and after scrolling", {
  skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mj-embedded-controls-"));
  const child = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><button id="option" style="position:absolute;left:320px;top:180px;width:140px;height:80px">선택 항목</button>
      <script>window.presses=[];document.getElementById('option').addEventListener('pointerdown',event=>{
        window.presses.push({buttons:event.buttons,trusted:event.isTrusted});
      });</script>`);
  });
  await new Promise(resolve => child.listen(0, "127.0.0.1", resolve));
  const parent = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(`<!doctype html><body style="margin:0;min-height:1400px"><iframe style="position:absolute;left:24px;top:40px;width:800px;height:450px;border:0" src="http://127.0.0.1:${child.address().port}"></iframe></body>`);
  });
  await new Promise(resolve => parent.listen(0, "127.0.0.1", resolve));
  const browser = new RemoteBrowser(root);
  t.after(async () => {
    await browser.shutdown();
    for (const server of [parent, child]) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    await rm(root, { recursive: true, force: true });
  });
  const job = { id: "embedded-controls", status: "needs_auth" };
  const context = await browser.open(job, false), driver = context.driver;
  await browser.changeMode(context, false);
  await driver.get(`http://127.0.0.1:${parent.address().port}`);
  driver.getCurrentUrl = async () => "https://nid.naver.com/fixture";
  const frame = await browser.screen(job);
  await browser.input(job, { frame: frame.id, type: "click", x: 414, y: 260 });
  await driver.switchTo().frame(0);
  assert.deepEqual(await driver.executeScript("return window.presses"), [{ buttons: 1, trusted: true }]);
  await driver.switchTo().defaultContent();
  const dimensions = await driver.executeAsyncScript(`
    const done = arguments[1], image = new Image();
    image.onload = () => done({width:image.naturalWidth,height:image.naturalHeight});
    image.src = arguments[0];
  `, frame.image);
  assert.ok(Math.abs(dimensions.width / dimensions.height - frame.width / frame.height) < 0.002,
    `Screenshot and click aspect ratios differ: ${JSON.stringify({ dimensions, width: frame.width, height: frame.height })}`);
  await driver.executeScript("scrollTo(0,200)");
  const scrolled = await browser.screen(job);
  assert.notEqual(scrolled.image, frame.image);
  await browser.input(job, { frame: scrolled.id, type: "click", x: 414, y: 60 });
  await driver.switchTo().frame(0);
  assert.deepEqual(await driver.executeScript("return window.presses"), [
    { buttons: 1, trusted: true }, { buttons: 1, trusted: true },
  ]);
});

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
