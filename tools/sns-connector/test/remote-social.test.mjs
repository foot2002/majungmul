import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { By } from "selenium-webdriver";
import { Connector } from "../service.mjs";
import { SocialConnector } from "../social-service.mjs";
import { RemoteSocialBrowser } from "../remote-social-browser.mjs";
import { MediaStore } from "../media-store.mjs";
import { remoteHandler } from "../remote-http.mjs";
import { digest } from "../protocol.mjs";

const secret = "a".repeat(64),
  owner = digest("fixture-user");
const headers = {
  Authorization: `Bearer ${secret}`,
  "X-SNS-Owner": owner,
  "X-SNS-Member": "0",
  "Content-Type": "application/json",
};
const photo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=";
const platforms = ["instagram", "threads", "facebook", "youtube"];
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "remote-social-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
}
async function until(check) {
  for (let i = 0; i < 250; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("fixture timed out");
}
test("remote channels enforce ownership, channel separation, shared Naver admission, and video ownership", async (t) => {
  const root = await setup(t),
    media = new MediaStore(root, {
      probe: async () => ({ width: 720, height: 1280, duration: 15 }),
    });
  await media.init();
  const naver = new Connector(root, {}),
    social = {};
  await naver.init();
  for (const platform of platforms) {
    const browser = { screen: async () => ({ id: "frame" }), input: async () => ({ ok: true }) };
    social[platform] = new SocialConnector(join(root, platform), platform, browser, media);
    await social[platform].init();
    social[platform].jobs.set("owned-job", {
      id: "owned-job",
      owner,
      status: "needs_auth",
      createdAt: Date.now(),
    });
  }
  const base = await listen(
    t,
    remoteHandler(naver, {}, secret, () => {}, { social, media }),
  );
  const health = await (await fetch(`${base}/health`, { headers })).json();
  assert.deepEqual(health.channels, ["naver", ...platforms]);
  for (const platform of platforms) {
    for (const suffix of ["", "/screen", "/input"]) {
      const url = `${base}/sns/${platform}/jobs/owned-job${suffix}`;
      const options = { headers, ...(suffix === "/input" ? { method: "POST", body: "{}" } : {}) };
      assert.equal((await fetch(url, options)).status, 200);
      assert.equal(
        (await fetch(url, { ...options, headers: { ...headers, "X-SNS-Owner": digest("other") } }))
          .status,
        404,
      );
    }
  }
  naver.locks.add("naver-busy");
  assert.equal(
    (
      await fetch(`${base}/sns/threads/jobs`, {
        method: "POST",
        headers,
        body: JSON.stringify({ requestId: "new-request" }),
      })
    ).status,
    429,
  );
  naver.locks.clear();
  social.threads.locks.add("social-busy");
  assert.equal(
    (await fetch(`${base}/naver/jobs`, { method: "POST", headers, body: "{}" })).status,
    429,
  );
  social.threads.locks.clear();
  const upload = await fetch(`${base}/sns/youtube/media`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "video/mp4" },
    body: Buffer.from("0000ftypisom00000000"),
  });
  assert.equal(upload.status, 201);
  const item = await upload.json();
  assert.equal(
    (await fetch(`${base}/sns/instagram/media/${item.id}`, { method: "DELETE", headers })).status,
    404,
  );
  assert.equal(
    (
      await fetch(`${base}/sns/youtube/media/${item.id}`, {
        method: "DELETE",
        headers: { ...headers, "X-SNS-Owner": digest("other") },
      })
    ).status,
    404,
  );
  assert.equal(
    (await fetch(`${base}/sns/youtube/media/${item.id}`, { method: "DELETE", headers })).status,
    200,
  );
});
test("social remote input permits only the channel login hosts and live owner job", async () => {
  for (const platform of platforms) {
    const browser = new RemoteSocialBrowser("unused", platform),
      job = { id: "job", status: "needs_auth" };
    let url =
      platform === "youtube"
        ? "https://accounts.google.com/signin"
        : platform === "facebook"
          ? "https://www.facebook.com/login"
          : platform === "threads"
            ? "https://www.threads.com/login"
            : "https://www.instagram.com/accounts/login/";
    browser.drivers.set(job.id, {
      remoteJobId: job.id,
      headless: false,
      driver: { getCurrentUrl: async () => url },
    });
    await browser.authContext(job);
    for (const invalid of [
      "https://evil.test",
      "https://www.instagram.com.evil.test",
      "http://www.facebook.com",
      "https://www.instagram.com:444/",
    ]) {
      url = invalid;
      await assert.rejects(browser.authContext(job));
    }
    job.status = "publishing";
    await assert.rejects(browser.screen(job), /대기 중/);
  }
});
for (const { platform, visibleAuthComparison } of [
  ...platforms.map(platform => ({ platform, visibleAuthComparison: false })),
  { platform: "instagram", visibleAuthComparison: true },
])
  test(
    `remote ${platform} ${visibleAuthComparison ? "headed comparison" : "headless"}: fixture login and OTP via HTTP, one mocked publication, guest browser cleanup`,
    { skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 90000 },
    async (t) => {
      const root = await setup(t);
      const fixture = await listen(t, (_req, res) => {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(
          `<input id="user"><input id="password" type="password"><button id="login" onclick="document.body.innerHTML='<input id=otp><button id=approve onclick=window.approved=true>확인</button>'">로그인</button>`,
        );
      });
      const target =
        platform === "youtube"
          ? "https://studio.youtube.com/channel/UC1234567890123456789012"
          : platform === "facebook"
            ? "https://www.facebook.com/shop"
            : "shop";
      const url =
        platform === "youtube"
          ? "https://www.youtube.com/shorts/abcdefghijk"
          : platform === "facebook"
            ? "https://www.facebook.com/shop/posts/12345"
            : platform === "threads"
              ? "https://www.threads.com/@shop/post/ABC123"
              : "https://www.instagram.com/p/ABC123/";
      let publishes = 0,
        builds = 0;
      class FixtureBrowser extends RemoteSocialBrowser {
        async buildDriver(profile) {
          builds++;
          const d = await super.buildDriver(profile);
          await d.get(fixture);
          d.get = async () => {};
          d.getCurrentUrl = async () =>
            platform === "youtube" ? "https://accounts.google.com/signin" : this.config.home;
          return d;
        }
        async identity(context) {
          return context.driver.executeScript("return !!window.approved");
        }
        async wait(context, fn, check, timeout) {
          return super.wait(context, fn, check, timeout === 8000 ? 20 : timeout);
        }
        async prepare(context, _input, paths) {
          assert.equal(context.headless, true);
          assert.equal(await this.identity(context), true);
          assert.equal(paths.length, 1);
        }
        async publish() {
          publishes++;
          return url;
        }
      }
      const browser = new FixtureBrowser(root, platform, { visibleAuthComparison });
      t.after(() => browser.shutdown());
      const media = new MediaStore(root, {
        probe: async () => ({ width: 720, height: 1280, duration: 15 }),
      });
      await media.init();
      const social = new SocialConnector(root, platform, browser, media),
        naver = new Connector(join(root, "naver"), {});
      await social.init();
      await naver.init();
      const base = await listen(
        t,
        remoteHandler(naver, {}, secret, () => {}, { social: { [platform]: social }, media }),
      );
      const endpoint = `${base}/sns/${platform}`;
      const input = {
        requestId: "fixture-request-123456789",
        title: "가게 소식",
        text: "fixture caption",
        photos: [photo],
        target,
        publicAccount: true,
        visibility: "public",
        remember: false,
      };
      if (platform === "youtube") {
        const uploaded = await (
          await fetch(`${endpoint}/media`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "video/mp4" },
            body: Buffer.from("0000ftypisom00000000"),
          })
        ).json();
        Object.assign(input, {
          mediaId: uploaded.id,
          photos: [],
          madeForKids: false,
          alteredContent: true,
        });
      }
      const created = await fetch(`${endpoint}/jobs`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      });
      assert.equal(created.status, 202);
      const job = await created.json();
      await until(() => social.jobs.get(job.id).status === "needs_auth");
      const context = [...browser.drivers.values()][0];
      if (visibleAuthComparison)
        assert.match(social.jobs.get(job.id).message, /Chrome 창에서 직접/);
      const initialSession = (await context.driver.getSession()).getId();
      async function send(action) {
        const frame = await (await fetch(`${endpoint}/jobs/${job.id}/screen`, { headers })).json();
        assert.match(frame.image, /^data:image\/jpeg/);
        const response = await fetch(`${endpoint}/jobs/${job.id}/input`, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...action, frame: frame.id }),
        });
        assert.equal(response.status, 200);
      }
      async function tap(id) {
        const rect = await context.driver.findElement(By.id(id)).getRect();
        await send({ type: "click", x: rect.x + 5, y: rect.y + 5 });
      }
      await tap("user");
      await send({ type: "text", text: "fixture-user" });
      await tap("password");
      await send({ type: "text", text: "fixture-password" });
      await tap("login");
      await send({ type: "text", text: "fixture-user-provided-code" });
      assert.equal((await context.driver.getSession()).getId(), initialSession);
      if (visibleAuthComparison) {
        // An ordinary fixture button outside the app forwarding path stands in
        // for the user's physical click. Never interact with a real challenge.
        await context.driver.findElement(By.id("approve")).click();
      } else await tap("approve");
      await Promise.all(social.operations.values());
      assert.equal(social.jobs.get(job.id).status, "done");
      assert.equal(publishes, 1);
      assert.equal(builds, 1);
      assert.equal(browser.drivers.size, 0);
      assert.deepEqual(await readdir(join(root, "guest-profiles")), []);
      assert.equal((await fetch(`${endpoint}/jobs/${job.id}/screen`, { headers })).status, 409);
      const saved = await readFile(join(root, "jobs.json"), "utf8");
      for (const value of ["fixture-password", "fixture-user-provided-code", "data:image"])
        assert.equal(saved.includes(value), false);
    },
  );
