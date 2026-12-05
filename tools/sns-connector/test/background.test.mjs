import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { By } from "selenium-webdriver";
import { SeleniumBrowser } from "../browser.mjs";
import { UserError } from "../protocol.mjs";

test("visible authentication browsers cannot enter or publish content", async () => {
  const browser = new SeleniumBrowser("/unused");
  const context = { headless: false }; // No driver: neither operation may touch the editor.
  await assert.rejects(
    browser.prepare(context, {}, [], () => {}),
    /백그라운드 전환/,
  );
  await assert.rejects(browser.publish(context, {}), /백그라운드 전환/);
});

// All pages and cookies belong to this loopback fixture. Nothing is posted to Naver.
const editor = `<div class="se-documentTitle"><p class="se-text-paragraph" contenteditable="true"></p></div>
<div class="se-component se-text"><p class="se-text-paragraph" contenteditable="true"></p></div>
<button class="publish_btn_fixture" onclick="document.getElementById('settings').hidden=false">발행</button>
<div id="settings" hidden><input type="radio" id="public"><label for="public">전체공개</label>
<button class="confirm_btn_fixture" onclick="fetch('/publish');window.published=true;const title=document.querySelector('.se-documentTitle').innerText;document.body.innerHTML='<h1 class=se-title-text></h1>';document.querySelector('h1').textContent=title">발행</button></div>`;
const login = `<form onsubmit="return false"><input id="id"><input id="pw" type="password">
<button id="loginBtn_row" onclick="fetch('/login-click');document.body.innerHTML='<h1>2단계 인증</h1><p>휴대전화에서 승인해 주세요.</p><a id=approve href=/approve>인증 완료 모의 동작</a>'">로그인</button></form>`;

for (const scenario of ["success", "cancel-auth", "cancel-member-auth", "expired-session"])
  test(
    `background publishing lifecycle: ${scenario}`,
    { skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 90000 },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), "mj-sns-background-"));
      let submissions = 0,
        publications = 0,
        rejectSession = false;
      const server = http.createServer((req, res) => {
        if (req.url === "/login-click") submissions++;
        if (req.url === "/publish") publications++;
        if (req.url === "/approve") {
          res.writeHead(302, {
            // HttpOnly session cookie must survive visible -> headless restart.
            "Set-Cookie": "fixture_session=approved; Path=/; HttpOnly; SameSite=Lax",
            Location: "/write",
          });
          return res.end();
        }
        if (
          req.url === "/write" &&
          (rejectSession || !req.headers.cookie?.includes("fixture_session=approved"))
        ) {
          res.writeHead(302, { Location: "/login" });
          return res.end();
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          `<!doctype html><meta charset="utf-8"><style>[contenteditable]{min-height:30px;min-width:200px}</style>${req.url === "/login" ? login : req.url === "/write" ? editor : "ok"}`,
        );
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const origin = `http://127.0.0.1:${server.address().port}`;
      const browser = new SeleniumBrowser(root, { authTimeout: 15000 });
      t.after(async () => {
        await browser.shutdown();
        await new Promise((resolve) => server.close(resolve));
        await rm(root, { recursive: true, force: true });
      });
      const modes = [],
        profiles = [];
      const build = browser.buildDriver.bind(browser);
      browser.buildDriver = async (profile, headless) => {
        // Use production Chrome options, including an actual visible authentication window.
        const driver = await build(profile, headless);
        const { arguments: args } = await driver.sendAndGetDevToolsCommand(
          "Browser.getBrowserCommandLine",
          {},
        );
        assert.equal(args.includes("--headless=new"), headless);
        modes.push(headless);
        profiles.push(profile);
        if (scenario === "expired-session" && modes.length === 3) rejectSession = true;
        const url = driver.getCurrentUrl.bind(driver);
        driver.getCurrentUrl = async () => {
          const current = new URL(await url());
          if (current.origin !== origin) return current.href;
          if (current.pathname === "/login") return "https://nid.naver.com/nidlogin.login";
          if (current.pathname === "/write")
            return (await driver.executeScript("return Boolean(window.published)"))
              ? "https://blog.naver.com/fixture_blog/1234567"
              : "https://blog.naver.com/PostWriteForm.naver?blogId=fixture_blog";
          return current.href;
        };
        return driver;
      };
      browser.navigateToEditor = (context) => context.driver.get(`${origin}/write`);
      const member = scenario === "success" || scenario === "cancel-member-auth";
      const cancelled = scenario === "cancel-auth" || scenario === "cancel-member-auth";
      const job = { id: "fixture_job", owner: "fixture_member" };
      const events = [];
      const authenticate = async (progress) => {
        events.push(progress.step);
        if (progress.step !== "two_factor") return;
        const context = browser.drivers.get(member ? job.owner : job.id);
        assert.equal(context.headless, false);
        assert.equal(submissions, 1);
        if (cancelled) throw new UserError("발행을 취소했어요.");
        await (await context.driver.findElement(By.id("approve"))).click();
      };
      const operation = browser.login(
        job,
        { username: "fixture", password: "fixture-only" },
        member,
        authenticate,
        () => {},
      );
      if (scenario !== "success") {
        await assert.rejects(operation, cancelled ? /취소/ : /다시 인증/);
        assert.equal(publications, 0);
        assert.equal(submissions, 1);
        assert.deepEqual(modes, cancelled ? [true, false] : [true, false, true]);
        const profile = profiles[0];
        await browser.release(job, member);
        assert.equal(browser.drivers.size, 0);
        if (member) await access(profile);
        else await assert.rejects(access(profile), { code: "ENOENT" });
        return;
      }
      const context = await operation;
      assert.equal(context.headless, true);
      assert.deepEqual(modes, [true, false, true]);
      assert.equal(new Set(profiles).size, 1);
      assert.ok(events.includes("background"));
      assert.equal(
        (await context.driver.manage().getCookies()).find((c) => c.name === "fixture_session")
          ?.httpOnly,
        true,
      );
      const input = { title: "백그라운드 발행 테스트", text: "인증 후 창 없이 글을 입력합니다." };
      await browser.prepare(context, input, [], () => {});
      assert.equal(publications, 0);
      assert.equal(
        await browser.publish(context, input),
        "https://blog.naver.com/fixture_blog/1234567",
      );
      assert.equal(publications, 1);
      await browser.release(job, member);
      // A second member job with a valid session never opens an authentication window.
      const reused = await browser.login(
        { ...job, id: "next_job" },
        { username: "fixture", password: "unused" },
        true,
        () => {},
        () => {},
      );
      assert.equal(reused, context);
      assert.deepEqual(modes, [true, false, true]);
      assert.equal(submissions, 1);
    },
  );
