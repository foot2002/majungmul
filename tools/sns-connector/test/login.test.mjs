import test from "node:test";
import assert from "node:assert/strict";
import { Builder, By, error } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { SeleniumBrowser, loginButton, loginChallenge } from "../browser.mjs";

// Uses real WebDriver interactions against local HTML. No credentials are sent to Naver.
function fixture(layout = "row", next = "two_factor") {
  return `<!doctype html><meta charset="utf-8"><script>
    window.stage='login';window.submissions=0;window.passkeyClicks=0;
    window.approve=()=>{window.stage='editor';document.body.innerHTML='<div class="se-documentTitle"><p class="se-text-paragraph" contenteditable="true"></p></div>';};
    window.submitLogin=()=>{
      window.submissions++;
      window.correctInput=document.getElementById('id').value==='fixture_user' && document.getElementById('pw').value==='fixture_password';
      const next=${JSON.stringify(next)};
      if(next==='two_factor'){window.stage='two_factor';document.body.innerHTML='<h1>2단계 인증</h1><p>휴대전화 네이버 앱의 인증 요청을 허락해 주세요.</p><button id="approve" onclick="window.approve()">휴대폰 승인 완료 모의 동작</button>';}
      if(next==='captcha'){document.body.insertAdjacentHTML('beforeend','<div id="captcha"><label>보안문자<input name="captcha_value"></label></div>');}
      if(next==='rejected'){document.body.insertAdjacentHTML('beforeend','<p class="error_text" role="alert">아이디 또는 비밀번호를 확인하세요.</p>');}
    };
  </script><form onsubmit="return false"><input id="id"><input id="pw" type="password">
    <button type="button" class="btn_done" id="passkeyBtn_row" onclick="window.passkeyClicks++">패스키 로그인</button>
    <button type="button" class="btn_done" id="loginBtn_column" style="display:${layout === "column" ? "block" : "none"}" onclick="window.submitLogin()">로그인</button>
    <button type="button" class="btn_done" id="loginBtn_row" style="display:${layout === "row" ? "block" : "none"}" onclick="window.submitLogin()">로그인</button>
    ${layout === "legacy" ? '<button type="button" id="log.login" onclick="window.submitLogin()">로그인</button>' : ""}
    ${layout === "fallback" ? '<button type="button" id="future_login" onclick="window.submitLogin()">로그인</button>' : ""}
    </form>`;
}

test(
  "Naver login layouts and authentication states",
  { skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000 },
  async (t) => {
    const driver = await new Builder()
      .forBrowser("chrome")
      .setChromeOptions(new chrome.Options().addArguments("--headless=new", "--lang=ko-KR"))
      .build();
    t.after(() => driver.quit());
    const navigate = driver.get.bind(driver);
    const run = (html, timeout = 5000) => {
      driver.get = async () => navigate("data:text/html;charset=utf-8," + encodeURIComponent(html));
      driver.getCurrentUrl = async () =>
        (await driver.executeScript("return window.stage")) === "editor"
          ? "https://blog.naver.com/PostWriteForm.naver?blogId=fixture_blog"
          : "https://nid.naver.com/nidlogin.login";
      const browser = new SeleniumBrowser("/unused", { authTimeout: timeout });
      browser.open = async () => ({ driver, blogId: null });
      return browser;
    };
    for (const layout of ["row", "column", "legacy", "fallback"]) {
      await t.test(
        `${layout}: one password login click triggers 2FA; manual approval resumes`,
        async () => {
          const browser = run(fixture(layout)),
            events = [];
          const editor = browser.editor.bind(browser);
          let transient = layout === "row";
          browser.editor = async (context) => {
            if (transient) {
              transient = false;
              throw new error.StaleElementReferenceError("navigation");
            }
            return editor(context);
          };
          const context = await browser.login(
            {},
            { username: "fixture_user", password: "fixture_password" },
            false,
            async (progress) => {
              events.push(progress.step);
              if (progress.step === "two_factor")
                await (await driver.findElement(By.id("approve"))).click();
            },
            () => {},
          );
          assert.equal(context.blogId, "fixture_blog");
          assert.ok(events.includes("submitting"));
          assert.ok(events.includes("two_factor"));
          const result = await driver.executeScript(
            "return {submissions:window.submissions,passkeys:window.passkeyClicks,correct:window.correctInput}",
          );
          assert.deepEqual(result, { submissions: 1, passkeys: 0, correct: true });
        },
      );
    }
    await t.test("empty credentials wait for user login instead of failing or submitting", async () => {
      const browser = run(fixture("row")), events = [];
      const context = await browser.login({kind: "connect"}, {}, false, async (p) => {
        events.push(p.step);
        if (p.step === "manual_login") {
          assert.equal(await driver.executeScript("return window.submissions + window.passkeyClicks"), 0);
          // Fixture-only user action: no provider login or security challenge is touched.
          await driver.executeScript("window.approve()");
        }
      }, () => {});
      assert.equal(context.blogId, "fixture_blog");
      assert.ok(events.includes("manual_login"));
      assert.ok(!events.includes("submitting"));
    });
    for (const [next, expected] of [
      ["captcha", "captcha"],
      ["rejected", "login_rejected"],
    ]) {
      await t.test(`${next}: do not report or repeatedly request 2FA`, async () => {
        const browser = run(fixture("row", next), 1600),
          events = [];
        await assert.rejects(
          browser.login(
            {},
            { username: "fixture_user", password: "fixture_password" },
            false,
            async (p) => {
              events.push(p.step);
            },
            () => {},
          ),
          next === "captcha" ? /보안문자 확인 시간/ : /로그인이 완료되지/,
        );
        assert.ok(events.includes(expected));
        assert.ok(!events.includes("two_factor"));
        assert.equal(await driver.executeScript("return window.submissions"), 1);
      });
    }
    await t.test(
      "missing login button keeps the browser available for manual login, never selects passkey",
      async () => {
        const browser = run(fixture("missing"), 1600),
          events = [];
        await assert.rejects(
          browser.login(
            {},
            { username: "fixture_user", password: "fixture_password" },
            false,
            async (p) => {
              events.push(p.step);
            },
            () => {},
          ),
          /로그인이 완료되지/,
        );
        assert.ok(events.includes("manual_login"));
        assert.ok(!events.includes("two_factor"));
        assert.equal(
          await driver.executeScript("return window.passkeyClicks + window.submissions"),
          0,
        );
      },
    );
  },
);

test(
  "current Naver page exposes the supported password login button (read-only)",
  { skip: process.env.SNS_NAVER_LIVE_TEST !== "1", timeout: 60000 },
  async (t) => {
    const driver = await new Builder()
      .forBrowser("chrome")
      .setChromeOptions(new chrome.Options().addArguments("--headless=new", "--lang=ko-KR"))
      .build();
    t.after(() => driver.quit());
    await driver.get("https://blog.naver.com/GoBlogWrite.naver");
    const button = await loginButton(driver);
    assert.ok(button);
    assert.equal((await button.getText()).trim(), "로그인");
    assert.equal(await loginChallenge(driver), "form");
    assert.ok(await button.isEnabled());
  },
);
