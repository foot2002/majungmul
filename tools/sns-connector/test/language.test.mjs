import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { koreanLoginUrl } from "../browser.mjs";
import { RemoteBrowser } from "../remote-browser.mjs";

test("Naver login language is selected before credentials while retaining the editor destination", () => {
  const source = "https://nid.naver.com/nidlogin.login?mode=form&locale=en_US&url=https%3A%2F%2Fblog.naver.com%2FGoBlogWrite.naver";
  const result = new URL(koreanLoginUrl(source));
  assert.equal(result.searchParams.get("locale"), "ko_KR");
  assert.equal(result.searchParams.get("mode"), "form");
  assert.equal(result.searchParams.get("url"), "https://blog.naver.com/GoBlogWrite.naver");
  for (const url of [result.href, "https://blog.naver.com/GoBlogWrite.naver", "https://nid.naver.com/other", "https://other.example/nidlogin.login", "http://nid.naver.com/nidlogin.login", "about:blank"])
    assert.equal(koreanLoginUrl(url), null);
});

test("headless Korean locale and request language override an existing English profile", {
  skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mj-korean-browser-"));
  const profile = join(root, "profile");
  await mkdir(join(profile, "Default"), { recursive: true });
  await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({ intl: { accept_languages: "en-US,en", selected_languages: "en-US,en" } }));
  let language = "";
  const server = createServer((request, response) => {
    language = request.headers["accept-language"] || "";
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(language.startsWith("ko-KR") ? '<html lang="ko"><body>한국어 인증 화면</body></html>' : '<html lang="en"><body>Verification</body></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let driver;
  t.after(async () => {
    await driver?.quit();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const browser = new RemoteBrowser(root);
  for (let attempt = 0; attempt < 2; attempt++) {
    driver = await browser.buildDriver(profile);
    await driver.get(`http://127.0.0.1:${server.address().port}/`);
    const locale = await driver.executeScript("return {language:navigator.language, languages:navigator.languages, locale:Intl.DateTimeFormat().resolvedOptions().locale, html:document.documentElement.lang}");
    assert.equal(locale.language, "ko-KR");
    assert.equal(locale.languages[0], "ko-KR");
    assert.equal(locale.locale, "ko-KR");
    assert.equal(locale.html, "ko");
    assert.match(language, /^ko-KR(?:,|$)/);
    await driver.quit();
    driver = null;
  }
});
