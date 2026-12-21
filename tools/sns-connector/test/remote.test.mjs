import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { closeServer, removeFixture } from "./fixture-cleanup.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { By } from "selenium-webdriver";
import { Connector } from "../service.mjs";
import { RemoteBrowser } from "../remote-browser.mjs";
import { remoteHandler } from "../remote-http.mjs";
import { digest, UserError } from "../protocol.mjs";

const secret = "a".repeat(64),
  session = { owner: digest("remote-user"), member: false };
const post = {
  requestId: "remote-request-12345678",
  title: "fixture",
  text: "fixture",
  photos: [],
  visibility: "public",
  credentials: { username: "test_user", password: "fixture-password" },
};
async function root(t) {
  const folder = await mkdtemp(join(tmpdir(), "mj-remote-test-"));
  t.after(() => removeFixture(folder));
  return folder;
}
async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => closeServer(server));
  return `http://127.0.0.1:${server.address().port}`;
}
async function waitFor(check) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail("fixture timed out");
}
test("remote worker requires shared authentication and keeps every job, screenshot and input owner-scoped", async (t) => {
  const folder = await root(t),
    browser = {
      screen: () => assert.fail("must not read another screen"),
      input: () => assert.fail("must not input another screen"),
    };
  const connector = new Connector(folder, browser);
  await connector.init();
  connector.jobs.set("job-123", { id: "job-123", owner: session.owner, status: "needs_auth" });
  const base = await listen(t, remoteHandler(connector, browser, secret));
  assert.equal((await fetch(`${base}/health`)).status, 401);
  for (const action of ["", "/screen", "/input"]) {
    const response = await fetch(`${base}/naver/jobs/job-123${action}`, {
      method: action === "/input" ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${secret}`,
        "X-SNS-Owner": digest("other-user"),
        "X-SNS-Member": "0",
        "Content-Type": "application/json",
      },
      ...(action === "/input" ? { body: "{}" } : {}),
    });
    assert.equal(response.status, 404);
  }
});
test("authentication diagnostics retain action outcomes without input, images, or error contents", async (t) => {
  const folder = await root(t), logs = [];
  const privateValue = "private-fixture-input";
  const browser = { input: async (_job, body) => {
    if (body.type === privateValue) throw new UserError(privateValue, 409);
    return { ok: true, ...(body.type === "click" ? {
      target: "button", targetDisabled: true, clickObserved: false, buttonKind: "next",
      text: privateValue, url: privateValue,
    } : {}), ...(body.type === "confirm" ? {
      confirmationClick: true,
      pointerEvents: [
        { type: "click", target: "confirm", trusted: true, text: privateValue },
        { type: privateValue, target: privateValue, trusted: true },
      ],
    } : {}) };
  } };
  const connector = new Connector(folder, browser);
  await connector.init();
  connector.jobs.set("trace-job", { id: "trace-job", owner: session.owner, status: "needs_auth" });
  const base = await listen(t, remoteHandler(connector, browser, secret, line => logs.push(JSON.parse(line))));
  for (const type of ["text", "confirm", privateValue, "click"]) {
    const response = await fetch(`${base}/naver/jobs/trace-job/input`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "X-SNS-Owner": session.owner, "X-SNS-Member": "0", "Content-Type": "application/json" },
      body: JSON.stringify({ type, text: privateValue, image: "private-fixture-image", key: privateValue }),
    });
    assert.equal(response.status, type === privateValue ? 409 : 200);
  }
  assert.deepEqual(logs.map(({ action, phase }) => [action, phase]), [
    ["text", "received"], ["text", "completed"], ["confirm", "received"], ["confirm", "completed"], ["unknown", "received"], ["unknown", "failed"], ["click", "received"], ["click", "completed"],
  ]);
  assert.equal(logs[1].inputApplied, true);
  assert.equal(logs[3].confirmationClick, true);
  assert.deepEqual(logs[3].pointerEvents, [{ type: "click", target: "confirm", trusted: true }]);
  assert.equal(logs[5].status, 409);
  assert.equal(logs[7].target, "button");
  assert.equal(logs[7].targetDisabled, true);
  assert.equal(logs[7].clickObserved, false);
  assert.equal(logs[7].buttonKind, "next");
  assert.equal(JSON.stringify(logs).includes(privateValue), false);
  assert.equal(JSON.stringify(logs).includes("private-fixture-image"), false);
  assert.equal(JSON.stringify(logs).includes(secret), false);
});
test("single-worker admission is reserved before asynchronous credential reads", async (t) => {
  const folder = await root(t);
  let release;
  const browser = {
    login: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    prepare: async () => {},
    publish: async () => "https://blog.naver.com/fixture/123",
    close: async () => {},
  };
  const connector = new Connector(folder, browser, { maxConcurrent: 1 });
  await connector.init();
  const results = await Promise.allSettled([
    connector.create(session, post),
    connector.create(
      { owner: digest("other"), member: false },
      { ...post, requestId: "another-request-12345678" },
    ),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 429);
  await waitFor(() => release);
  release({ blogId: "fixture" });
  await Promise.all(connector.operations.values());
});
test("remote input rejects stale frames, non-Naver pages, terminal jobs and unlisted key commands", async () => {
  const browser = new RemoteBrowser("unused");
  const job = { id: "test", status: "needs_auth" };
  let url = "https://nid.naver.com/nidlogin.login";
  const driver = {
    getCurrentUrl: async () => url,
    sendAndGetDevToolsCommand: () => assert.fail("no input should reach Chrome"),
  };
  const context = {
    driver,
    remoteJobId: job.id,
    headless: false,
    remoteFrame: { id: "current", expires: Date.now() + 10000, url, width: 560, height: 900 },
  };
  browser.drivers.set(job.id, context);
  await assert.rejects(
    browser.input(job, { frame: "old", type: "click", x: 1, y: 1 }),
    /바뀌었어요/,
  );
  await assert.rejects(
    browser.input(job, { frame: "current", type: "key", key: "Control+L" }),
    /지원하지/,
  );
  await assert.rejects(
    browser.input(job, { frame: "current", type: "click", x: 9999, y: 1 }),
    /화면 안/,
  );
  url = "https://other.example";
  await assert.rejects(browser.screen(job), /이동했어요/);
  job.status = "publishing";
  await assert.rejects(browser.screen(job), /기다리는 작업/);
});
for (const visibleAuthComparison of [false, true]) test(
  `${visibleAuthComparison ? "visible comparison" : "headless server"} screenshot and user input complete a fixture 2FA then resume once, cleaning guest data`,
  { skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 90000 },
  async (t) => {
    const folder = await root(t);
    const fixture = await listen(t, (req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(
        `<input id="id"><input id="pw" type="password"><button id="loginBtn_row" onclick="document.body.innerHTML='<h1>OTP 인증</h1><input id=otp><button id=approve onclick=window.approved=true>승인</button>'">로그인</button>`,
      );
    });
    let publishes = 0;
    class FixtureBrowser extends RemoteBrowser {
      async buildDriver(profile) {
        const driver = await super.buildDriver(profile);
        // Only this fixture maps the auth hostname; no real Naver account or post is used.
        driver.getCurrentUrl = async () => "https://nid.naver.com/fixture";
        return driver;
      }
      async navigateToEditor(context) {
        await context.driver.get(fixture);
      }
      async editor(context) {
        if (await context.driver.executeScript("return !!window.approved")) {
          context.blogId = "fixture";
          return true;
        }
        return false;
      }
      async background(context) {
        await this.changeMode(context, true);
      }
      async prepare(context) {
        assert.equal(context.headless, true);
      }
      async publish() {
        publishes++;
        return "https://blog.naver.com/fixture/123";
      }
    }
    const diagnostics = [];
    const browser = new FixtureBrowser(folder, { visibleAuthComparison, authTraceLog: line => diagnostics.push(JSON.parse(line)) }),
      connector = new Connector(folder, browser, { maxConcurrent: 1 });
    t.after(() => browser.shutdown());
    await connector.init();
    const job = await connector.create(session, post);
    await waitFor(() => connector.get(session, job.id).status === "needs_auth");
    const internal = connector.jobs.get(job.id),
      context = [...browser.drivers.values()][0];
    let frame = await browser.screen(internal);
    assert.match(frame.image, /^data:image\/jpeg;base64,/);
    await context.driver.executeScript("document.activeElement.blur()");
    // Real incident: Naver has one visible verification input, with BODY focused.
    // User-provided text should reach that field without an extra screenshot tap.
    await browser.input(internal, { frame: frame.id, type: "text", text: "fixture-auto" });
    assert.equal(await context.driver.findElement(By.id("otp")).getAttribute("value"), "fixture-auto");
    await context.driver.findElement(By.id("otp")).clear();
    await context.driver.executeScript(`
      document.activeElement.blur();
      const second = document.createElement('input'); second.id = 'second'; document.body.append(second);
    `);
    await assert.rejects(
      browser.input(internal, { frame: frame.id, type: "text", text: "fixture-code" }),
      /입력칸을 눌러/,
    );
    await context.driver.executeScript("document.getElementById('second').remove()");
    await context.driver.executeScript("document.getElementById('otp').type = 'password'; document.activeElement.blur()");
    await assert.rejects(
      browser.input(internal, { frame: frame.id, type: "text", text: "fixture-code" }),
      /입력칸을 눌러/,
    );
    await context.driver.executeScript("document.getElementById('otp').type = 'text'");
    const rect = await context.driver.findElement(By.id("otp")).getRect();
    await browser.input(internal, { frame: frame.id, type: "click", x: rect.x + 5, y: rect.y + 5 });
    await browser.input(internal, { frame: frame.id, type: "text", text: "fixture-code" });
    assert.equal(
      await context.driver.findElement(By.id("otp")).getAttribute("value"),
      "fixture-code",
    );
    const button = await context.driver.findElement(By.id("approve")).getRect();
    frame = await browser.screen(internal);
    await browser.input(internal, {
      frame: frame.id,
      type: "click",
      x: button.x + 5,
      y: button.y + 5,
    });
    await Promise.all(connector.operations.values());
    assert.equal(connector.get(session, job.id).status, "done");
    assert.equal(publishes, 1);
    assert.equal(browser.drivers.size, 0);
    assert.ok(diagnostics.some(row => row.phase === "editor_ready"));
    assert.ok(diagnostics.some(row => row.phase === "job_finished" && row.status === "done"));
    const persisted = await readFile(join(folder, "naver-jobs.json"), "utf8");
    for (const value of ["fixture-password", "fixture-code", "data:image"])
      assert.equal((persisted + JSON.stringify(diagnostics)).includes(value), false);
  },
);

test("remote connection parks session cookies in memory and reopens only that guest profile", async t => {
  const folder = await root(t), browser = new RemoteBrowser(folder);
  const profiles = [], restored = [];
  let publications = 0;
  browser.buildDriver = async profile => {
    profiles.push(profile);
    return {
      wait: async check => assert.equal(await check(), true),
      sendAndGetDevToolsCommand: async () => ({ cookies: [
        { name: "sid", value: "private-fixture-cookie", domain: ".naver.com", path: "/", session: true },
      ] }),
      sendDevToolsCommand: async (cmd, data) => restored.push([cmd, data.cookies[0].value]),
      quit: async () => {},
    };
  };
  browser.navigateToEditor = async () => {};
  browser.editor = async context => { context.blogId = "fixture"; return true; };
  browser.prepare = async () => {};
  browser.publish = async () => { publications++; return "https://blog.naver.com/fixture/123"; };
  const c = new Connector(folder, browser);
  await c.init();
  const base = await listen(t, remoteHandler(c, browser, secret));
  const expires = Date.now() + 60000;
  const send = (path, body) => fetch(base + path, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`, "X-SNS-Owner": session.owner, "X-SNS-Member": "0",
      "X-SNS-Expires": String(expires), "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const res = await send("/naver/connections", { requestId: "connect-1234567890", credentials: post.credentials });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).kind, "connect");
  await Promise.all(c.operations.values());
  assert.equal(publications, 0);
  assert.equal(browser.drivers.size, 0);
  assert.equal((await c.status(session)).expiresAt, expires);
  assert.equal((await send("/naver/jobs", { ...post, credentials: undefined })).status, 202);
  await Promise.all(c.operations.values());
  assert.equal(publications, 1);
  assert.equal(profiles.length, 2);
  assert.equal(profiles[0], profiles[1]);
  assert.deepEqual(restored, [["Network.setCookies", "private-fixture-cookie"]]);
  assert.doesNotMatch(await readFile(join(folder, "naver-jobs.json"), "utf8"), /private-fixture-cookie|fixture-password|test_user/);
  await c.forget(session);
  await assert.rejects(readFile(profiles[0]), {code:"ENOENT"});
});


test("member session cookies survive connection release and remain owner scoped until forget or auth failure", async t => {
  const browser = new RemoteBrowser(await root(t));
  t.after(()=>browser.shutdown());
  const restored=[];
  browser.buildDriver = async profile => ({
    sendAndGetDevToolsCommand: async () => ({cookies:[{name:"sid",value:"private-member-fixture",domain:".naver.com",path:"/",session:true}]}),
    sendDevToolsCommand: async (cmd,data) => {if(cmd==="Network.setCookies")restored.push({profile,cookies:data.cookies});},
    quit:async()=>{},
  });
  const job={id:"connection",owner:digest("member1"),status:"logging_in"};
  const context=await browser.open(job,true); context.blogId="fixture";
  await browser.release(job,true);
  const next={...job,id:"publication"};
  await browser.open(next,true);
  assert.equal(restored.length,1);
  assert.equal(restored[0].cookies[0].value,"private-member-fixture");
  await browser.open({...job,id:"other",owner:digest("member2")},true);
  assert.equal(restored.length,1);
  await browser.release({...next,status:"failed"},true);
  await browser.open({...job,id:"retry"},true);
  assert.equal(restored.length,1);
  const current=browser.drivers.get(job.owner); current.blogId="fixture";
  await browser.release({...job,id:"retry",status:"done"},true);
  await browser.forget(job.owner);
  await browser.open({...job,id:"after-forget"},true);
  assert.equal(restored.length,1);
});
