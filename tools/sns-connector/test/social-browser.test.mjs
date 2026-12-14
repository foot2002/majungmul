import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SocialBrowser, labelled } from "../social-browser.mjs";
import { quitDriver } from "../browser.mjs";
import { removeFixture } from "./fixture-cleanup.mjs";

const chromeArgs = ["--headless=new", "--disable-breakpad", "--disable-crash-reporter"];

const enabled = process.env.SNS_BROWSER_TEST === "1";
const text = "따뜻한 한 끼 🌿\n오늘도 편히 들러 주세요.";
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=";
test("Instagram recognizes the signed-in avatar in the sidebar, not a requested account in the feed", { skip: !enabled, timeout: 60000 }, async (t) => {
  const d = await new Builder().forBrowser("chrome")
    .setChromeOptions(new chrome.Options().addArguments(...chromeArgs)).build();
  t.after(() => quitDriver(d));
  const browser = new SocialBrowser("unused-fixture", "instagram");
  const context = { driver: d, target: "shop" };
  const avatar = (name, label, host = "www.instagram.com") =>
    `<a href="https://${host}/${name}/"><img src="${image}" width="30" height="30" alt="${label}"></a>`;
  const sidebar = (content) => `<div><a href="https://www.instagram.com/">Home</a><a href="https://www.instagram.com/explore/">Explore</a>${content}</div>`;
  const cases = [
    [sidebar(avatar("shop", "shop님의 프로필 사진")), true],
    [sidebar(avatar("shop", "shop's profile picture")), true],
    ['<nav><a href="https://www.instagram.com/shop/" aria-label="Profile">Profile</a></nav>', true],
    [sidebar(avatar("other", "other님의 프로필 사진")) + `<main><article>${avatar("shop", "shop님의 프로필 사진")}</article></main>`, false],
    [sidebar(avatar("shop", "other님의 프로필 사진")), false],
    [sidebar(avatar("shop", "shop님의 프로필 사진", "evil.test")), false],
    [`<div style="display:none">${sidebar(avatar("shop", "shop님의 프로필 사진"))}</div><article>${avatar("shop", "shop님의 프로필 사진")}</article>`, false],
  ];
  for (const [html, expected] of cases) {
    await d.get("data:text/html;charset=utf-8," + encodeURIComponent(html));
    d.getCurrentUrl = async () => "https://www.instagram.com/";
    assert.equal(await browser.identity(context), expected);
  }
});
test("social observations recover from replaced login elements and still honor cancellation", async () => {
  const browser = new SocialBrowser("unused-fixture", "instagram");
  let attempts = 0, checks = 0;
  const context = { driver: { wait: async (fn) => {
    for (let i = 0; i < 3; i++) if (await fn()) return true;
    return false;
  } } };
  assert.equal(await browser.wait(context, () => {
    if (!attempts++) throw Object.assign(new Error("private page detail"), { name: "StaleElementReferenceError" });
    return true;
  }, () => { checks++; }), true);
  assert.equal(attempts, 2);
  assert.equal(checks, 2);
  await assert.rejects(browser.wait(context, () => true, () => { throw new Error("cancelled"); }), /cancelled/);
});
for (const replaceDialog of [false, true])
  test(`Instagram waits for delayed crop/filter/caption transitions (${replaceDialog ? "replaced" : "reused"} dialog) and clicks 공유하기 once`,
    { skip: !enabled, timeout: 60000 }, async (t) => {
      const d = await new Builder().forBrowser("chrome")
        .setChromeOptions(new chrome.Options().addArguments(...chromeArgs, "--lang=ko-KR")).build();
      t.after(() => quitDriver(d));
      const fixture = `<!doctype html><meta charset="utf-8">
        <nav><a href="https://www.instagram.com/shop/" aria-label="Profile">Profile</a></nav>
        <section role="dialog"><h1>자르기</h1><button id="next">다음</button><div id="stage"></div><img src="${image}" width="30" height="30"></section>
        <script>
          window.nextClicks=0;window.duplicateClicks=0;window.settingsClicks=0;window.commits=0;
          let changing=false;
          function next(){
            if(changing){window.duplicateClicks++;return;}
            changing=true;window.nextClicks++;
            // Keep the old active Next button during crop -> filter, then remove
            // it before the final caption appears. Both patterns occur in React.
            if(window.nextClicks===2) document.getElementById('next').remove();
            if(${replaceDialog} && window.nextClicks===1) setTimeout(()=>{
              // A React re-render of the old step must not count as advancing.
              const old=document.querySelector('[role=dialog]');old.replaceWith(old.cloneNode(true));
              document.getElementById('next').onclick=next;
            },100);
            setTimeout(()=>{
              let dialog=document.querySelector('[role=dialog]');
              if(${replaceDialog}){const replacement=dialog.cloneNode(true);dialog.replaceWith(replacement);dialog=replacement;}
              dialog.querySelector('h1').textContent=window.nextClicks===1?'편집':'새 게시물 만들기';
              if(window.nextClicks===1) document.getElementById('next').onclick=next;
              else {
                document.getElementById('stage').innerHTML='<div role="textbox" contenteditable="true" aria-label="캡션 추가..." style="min-height:50px;border:1px solid"></div><input aria-label="위치 추가"><div role="button" tabindex="0" id="settings">공유</div><div role="button" tabindex="0" id="commit">공유하기</div>';
                document.getElementById('settings').onclick=()=>window.settingsClicks++;
                document.getElementById('commit').onclick=()=>{
                  window.commits++;
                  window.caption=document.querySelector('[role=textbox]').innerText;
                  dialog.remove();
                  const article=document.createElement('article');
                  article.innerHTML='<a href="https://www.instagram.com/p/ABC123/">View post</a>';
                  article.append(document.createTextNode(window.caption));document.body.append(article);
                };
              }
              changing=false;
            },750);
          }
          document.getElementById('next').onclick=next;
        </script>`;
      await d.get("data:text/html;charset=utf-8," + encodeURIComponent(fixture));
      d.getCurrentUrl = async () => "https://www.instagram.com/shop/";
      d.get = async () => {};
      const browser = new SocialBrowser("unused-fixture", "instagram");
      const context = { driver: d, target: "shop", started: true, attached: true, headless: true, beforeUrls: new Set() };
      const input = { text, target: "shop" };
      await browser.prepare(context, input, ["already-attached.png"], () => {});
      assert.deepEqual(await d.executeScript("return [window.nextClicks,window.duplicateClicks,window.settingsClicks,window.commits]"), [2, 0, 0, 0]);
      assert.equal(await browser.publish(context, input), "https://www.instagram.com/p/ABC123/");
      assert.equal((await d.executeScript("return window.caption")).replace(/\s+/g, " ").trim(), text.replace(/\s+/g, " ").trim());
      assert.deepEqual(await d.executeScript("return [window.settingsClicks,window.commits]"), [0, 1]);
    });
test("Instagram does not mistake 공유 settings for a missing publish button", { skip: !enabled, timeout: 60000 }, async (t) => {
  const d = await new Builder().forBrowser("chrome")
    .setChromeOptions(new chrome.Options().addArguments(...chromeArgs)).build();
  t.after(() => quitDriver(d));
  await d.get("data:text/html;charset=utf-8," + encodeURIComponent('<section role="dialog"><div role="textbox" contenteditable="true" style="min-height:50px"></div><div role="button" onclick="window.clicked=true">공유</div></section>'));
  const browser = new SocialBrowser("unused-fixture", "instagram");
  await assert.rejects(browser.prepare({ driver: d, target: "shop", started: true }, { text }, [], () => {}), /게시 준비가 완료된 버튼/);
  assert.equal(await d.executeScript("return Boolean(window.clicked)"), false);
});
for (const platform of ["instagram", "threads", "facebook", "youtube"])
  test(
    `Selenium ${platform}: native Korean/emoji text, file-input upload, checked destination and single commit`,
    { skip: !enabled, timeout: 90000 },
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), "social-browser-"));
      const d = await new Builder()
        .forBrowser("chrome")
        .setChromeOptions(new chrome.Options().addArguments(...chromeArgs, "--lang=ko-KR"))
        .build();
      t.after(async () => {
        await quitDriver(d);
        await removeFixture(root);
      });
      const target =
        platform === "facebook"
          ? "https://www.facebook.com/shop"
          : platform === "youtube"
            ? "https://studio.youtube.com/channel/UC1234567890123456789012"
            : "shop";
      const profile =
        platform === "instagram"
          ? "https://www.instagram.com/shop/"
          : platform === "threads"
            ? "https://www.threads.com/@shop"
            : target;
      const resultUrl =
        platform === "instagram"
          ? "https://www.instagram.com/p/ABC123/"
          : platform === "threads"
            ? "https://www.threads.com/@shop/post/ABC123"
            : platform === "facebook"
              ? "https://www.facebook.com/shop/posts/12345"
              : "https://www.youtube.com/watch?v=abcdefghijk";
      const nav =
        platform === "youtube"
          ? "<ytcp-app><ytcp-header>Studio</ytcp-header></ytcp-app>"
          : platform === "facebook"
            ? '<a href="/dashboard">Professional dashboard</a>'
            : `<nav><a href="${profile}" aria-label="Profile">Profile</a></nav>${platform === "instagram" ? `<a href="#" role="button" onclick="const dialog=document.querySelector('[role=dialog]');dialog.style.display='block';const input=dialog.querySelector('input[type=file]');input.remove();setTimeout(()=>dialog.prepend(input),100)"><svg aria-label="새로운 게시물" width="30" height="30"></svg></a><input type="file" accept="image/jpeg" onchange="window.wrongInput=true"><input type="file" accept="image/jpeg,image/png" onchange="window.wrongInput=true">` : ""}`;
      const details =
        platform === "youtube"
          ? `<div id="title-textarea"><div id="textbox" contenteditable="true" role="textbox"></div></div><div id="description-textarea"><div id="textbox" contenteditable="true" role="textbox"></div></div><tp-yt-paper-radio-button name="VIDEO_MADE_FOR_KIDS_NOT_MFK" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">Not made for kids</tp-yt-paper-radio-button><ytcp-video-metadata-altered-content><tp-yt-paper-radio-button name="VIDEO_HAS_ALTERED_CONTENT_YES" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">AI generated</tp-yt-paper-radio-button></ytcp-video-metadata-altered-content><tp-yt-paper-radio-button name="PUBLIC" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">Public</tp-yt-paper-radio-button>`
          : `<div role="textbox" contenteditable="true" style="min-height:40px;border:1px solid"></div>${platform === "threads" ? "<button>Anyone can reply &amp; quote</button>" : ""}${platform === "facebook" ? `<a href="${target}">Shop Page</a>` : ""}`;
      const tag = platform === "youtube" ? "ytcp-uploads-dialog" : "section";
      const fixture = `<!doctype html><meta charset="utf-8"><style>ytcp-app,ytcp-header,ytcp-uploads-dialog,ytcp-video-share-dialog,ytcp-video-metadata-altered-content,tp-yt-paper-radio-button{display:block;padding:8px}</style>${nav}<${tag} role="dialog" ${platform === "instagram" ? 'style="display:none"' : ""}><input type="file" accept="${platform === "youtube" ? "video/*" : "image/*"}" multiple onchange="window.files=this.files.length; for(const f of this.files){let i=document.createElement('img');i.src='${image}';i.width=30;i.height=30;this.parentElement.appendChild(i)}">${details}<button id="commit">${platform === "instagram" ? "Share" : "Publish"}</button></${tag}><script>
    window.clicks=0;window.picker=false;
    const originalClick=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){window.picker=true;return originalClick.call(this)};
    document.getElementById('commit').onclick=()=>{
      window.clicks++;
      window.result={text:document.querySelector('${platform === "youtube" ? "#description-textarea #textbox" : '[role="textbox"]'}').innerText,files:window.files,kids:document.querySelector('[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]')?.getAttribute('aria-checked'),altered:document.querySelector('[name="VIDEO_HAS_ALTERED_CONTENT_YES"]')?.getAttribute('aria-checked'),public:document.querySelector('[name="PUBLIC"]')?.getAttribute('aria-checked')};
      document.querySelector('[role="dialog"]').remove();
      const article=document.createElement('${platform === "youtube" ? "ytcp-video-share-dialog" : "article"}');const a=document.createElement('a');a.href=${JSON.stringify(resultUrl)};a.textContent='View post';article.append(a,document.createTextNode(window.result.text));document.body.appendChild(article);
    };
  </script>`;
      await d.get("data:text/html;charset=utf-8," + encodeURIComponent(fixture));
      // Isolated DOM fixture: all navigation remains here. No request ever reaches an SNS account.
      d.getCurrentUrl = async () => profile;
      d.get = async () => {};
      const browser = new SocialBrowser(root, platform),
        context = {
          driver: d,
          headless: true,
          target,
          started: platform !== "instagram",
          attached: false,
          beforeUrls: new Set(),
        };
      const path = join(root, platform === "youtube" ? "short.mp4" : "image.png");
      await writeFile(path, Buffer.from(image.split(",")[1], "base64"));
      const input = {
        title: "한옥 식당 🌿",
        text,
        target,
        mediaId: platform === "youtube" ? "video" : null,
        madeForKids: false,
        alteredContent: true,
      };
      await browser.prepare(context, input, [path], () => {});
      assert.equal(await d.executeScript("return window.clicks"), 0);
      const url = await browser.publish(context, input);
      assert.ok(
        url.includes(
          platform === "youtube"
            ? "/shorts/abcdefghijk"
            : platform === "instagram"
              ? "/p/ABC123"
              : platform === "facebook"
                ? "/posts/12345"
                : "/post/ABC123",
        ),
      );
      const result = await d.executeScript("return window.result");
      assert.equal(result.text.replace(/\s+/g, " ").trim(), text.replace(/\s+/g, " ").trim());
      assert.equal(result.files, 1);
      assert.equal(await d.executeScript("return window.clicks"), 1);
      assert.equal(await d.executeScript("return window.picker"), false);
      assert.equal(await d.executeScript("return Boolean(window.wrongInput)"), false);
      if (platform === "youtube") {
        assert.equal(result.kids, "true");
        assert.equal(result.altered, "true");
        assert.equal(result.public, "true");
      }
    },
  );
test(
  "Selenium refuses ambiguous publish controls and a Facebook personal/wrong-page composer",
  { skip: !enabled, timeout: 60000 },
  async (t) => {
    const d = await new Builder()
      .forBrowser("chrome")
      .setChromeOptions(new chrome.Options().addArguments(...chromeArgs))
      .build();
    t.after(() => quitDriver(d));
    await d.get(
      "data:text/html," +
        encodeURIComponent(
          '<a href="/dashboard">Professional dashboard</a><button>Post</button><button>Post</button><section role="dialog"><a href="https://www.facebook.com/personal">Personal profile</a><div role="textbox" contenteditable="true"></div></section>',
        ),
    );
    assert.equal(await labelled(d, ["Post"]), null);
    await d.executeScript(
      'document.querySelectorAll("button")[1].outerHTML = \'<div role="button">Post</div>\'',
    );
    assert.equal(await labelled(d, ["Post"]), null);
    const browser = new SocialBrowser("/tmp/unused-fixture", "facebook");
    d.getCurrentUrl = async () => "https://www.facebook.com/shop";
    const context = {
      driver: d,
      target: "https://www.facebook.com/shop",
      headless: true,
      started: true,
    };
    await assert.rejects(
      browser.prepare(context, { text, target: context.target }, [], () => {}),
      /작성자가 지정한 가게 페이지/,
    );
  },
);
