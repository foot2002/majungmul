import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SeleniumBrowser, editorBlogId } from "../browser.mjs";

test("only an observed Naver editor URL identifies a blog", () => {
  assert.equal(
    editorBlogId("https://blog.naver.com/PostWriteForm.naver?blogId=my_blog"),
    "my_blog",
  );
  assert.equal(editorBlogId("https://evil.invalid/?blogId=my_blog"), null);
});

for (const mode of ["existing", "dynamic", "multiple", "upload-error", "no-photo"])
  test(
    `Selenium uploads without a PC file picker (${mode}), selects public and verifies the post`,
    { skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 120000 },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), "mj-sns-browser-"));
      const driver = await new Builder()
        .forBrowser("chrome")
        .setChromeOptions(new chrome.Options().addArguments("--headless=new", "--lang=ko-KR"))
        .build();
      t.after(async () => {
        await driver.quit();
        await rm(root, { recursive: true, force: true });
      });
      const photo = join(root, "photo.png");
      const png =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPuQAAAAASUVORK5CYII=";
      await writeFile(photo, Buffer.from(png, "base64"));
      const photo2 = join(root, "photo2.png");
      await writeFile(photo2, Buffer.from(png, "base64"));
      const paths =
        mode === "no-photo"
          ? []
          : mode === "multiple"
            ? [photo, photo2]
            : mode === "upload-error"
              ? [join(root, "missing.png")]
              : [photo];
      const fixture = `<!doctype html><meta charset="utf-8"><style>[contenteditable]{display:block;min-height:24px;min-width:200px}</style>
    <div class="se-popup-container" role="dialog" style="position:fixed;inset:0;background:white;z-index:100"><p>임시 저장된 글을 이어서 작성하시겠어요?</p><button class="se-popup-button-cancel" onclick="this.closest('.se-popup-container').remove()">취소</button></div>
    <div class="se-documentTitle"><p class="se-text-paragraph" onclick="document.getElementById('title-host').focus()"><span id="title-host" contenteditable="true" onfocus="this.querySelector('.se-placeholder')?.remove()"><span class="se-placeholder">제목</span></span></p></div><div class="se-component se-text"><p class="se-text-paragraph" onclick="document.getElementById('body-host').focus()"><span id="body-host" contenteditable="true" onfocus="this.querySelector('.se-placeholder')?.remove()"><span class="se-placeholder">본문</span></span></p></div>
  <script>
    function photoInput() {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*'; input.multiple = true; input.hidden = true;
      input.onchange = () => {
        window.uploads = (window.uploads || 0) + 1;
        for (const file of input.files) {
          const box = document.createElement('div'); box.className = 'se-component se-image';
          const img = new Image(); img.src = 'data:image/png;base64,${png}';
          box.append(img); document.body.append(box);
        }
      };
      document.body.append(input);
      return input;
    }
    if (${mode === "existing"}) photoInput();
  </script>
  <button data-name="image" onclick="window.photoClicks=(window.photoClicks||0)+1;photoInput().click()">사진</button>
  <button class="publish_btn_fixture" onclick="document.getElementById('dialog').hidden=false">발행</button>
  <div id="dialog" hidden><input type="radio" name="visibility" id="private" checked><label for="private">비공개</label><input type="radio" name="visibility" id="public"><label for="public">전체 공개</label>
  <input type="radio" name="time" id="later" checked><label for="later">예약</label><input type="radio" name="time" id="now"><label for="now">현재</label>
  <button class="confirm_btn_fixture" onclick="window.result={public:document.getElementById('public').checked,now:document.getElementById('now').checked,title:document.querySelector('.se-documentTitle').innerText,body:document.querySelector('.se-text').innerText,photos:document.querySelectorAll('.se-image img').length};window.clicks=(window.clicks||0)+1;document.body.innerHTML='<h1 class=se-title-text></h1>';document.querySelector('h1').textContent=window.result.title">발행</button></div>`;
      await driver.get("data:text/html;charset=utf-8," + encodeURIComponent(fixture));
      // Exercise real Chrome interception, including a toolbar that creates and clicks its input.
      const interceptions = [];
      const sendCommand = driver.sendDevToolsCommand.bind(driver);
      driver.sendDevToolsCommand = async (command, params) => {
        const result = await sendCommand(command, params);
        if (command === "Page.setInterceptFileChooserDialog") interceptions.push(params.enabled);
        return result;
      };
      // The local fixture represents the resulting post URL; no external write occurs.
      driver.getCurrentUrl = async () =>
        (await driver.executeScript("return Boolean(window.result)"))
          ? "https://blog.naver.com/my_blog/123456789"
          : "https://blog.naver.com/PostWriteForm.naver?blogId=my_blog";
      const browser = new SeleniumBrowser(root),
        context = { driver, blogId: "my_blog" };
      const input = {
        title: "한옥 식당 🌿",
        text: "따뜻한 한 끼예요. 🍚\n오늘도 편히 들러 주세요.",
      };
      if (mode === "upload-error") {
        await assert.rejects(
          browser.prepare(context, input, paths, () => {}),
          /[Ff]ile not found/,
        );
        // Even a failed upload restores manual file selection, and never publishes.
        assert.deepEqual(interceptions, [true, false]);
        assert.equal(await driver.executeScript("return window.clicks || 0"), 0);
        return;
      }
      await browser.prepare(context, input, paths, () => {});
      const dynamic = mode === "dynamic" || mode === "multiple";
      assert.deepEqual(interceptions, dynamic ? [true, false] : []);
      assert.equal(await driver.executeScript("return window.photoClicks || 0"), dynamic ? 1 : 0);
      assert.equal(
        await driver.executeScript(
          'return document.querySelector(".se-text-paragraph").isContentEditable',
        ),
        false,
      );
      assert.equal(
        await driver.executeScript(
          'return document.querySelectorAll(".se-popup-container").length',
        ),
        0,
      );
      // Rechecking the same paused preparation cannot append the text or photo a second time.
      await browser.prepare(context, input, paths, () => {});
      assert.equal(await driver.executeScript("return window.uploads || 0"), paths.length ? 1 : 0);
      assert.deepEqual(interceptions, dynamic ? [true, false] : []);
      assert.equal(await driver.executeScript("return window.clicks || 0"), 0);
      const result = await browser.publish(context, input);
      assert.equal(result, "https://blog.naver.com/my_blog/123456789");
      const captured = await driver.executeScript(
        "return { ...window.result, clicks: window.clicks }",
      );
      assert.equal(captured.public, true);
      assert.equal(captured.now, true);
      assert.equal(captured.clicks, 1);
      assert.equal(captured.photos, paths.length);
      assert.equal(captured.title, input.title);
      assert.equal(captured.body.replace(/\s/g, ""), input.text.replace(/\s/g, ""));
    },
  );
