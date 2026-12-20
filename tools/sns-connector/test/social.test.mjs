import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { SocialConnector } from "../social-service.mjs";
import { socialInput, socialPostUrl, targetFor } from "../social-protocol.mjs";
import { MediaStore } from "../media-store.mjs";
import { digest } from "../protocol.mjs";
import { createServer } from "../server.mjs";

const owner = (name, member = false) => ({ owner: digest(name), member });
const input = (extra = {}) => ({
  requestId: "request-1234567890",
  title: "가게 소식",
  text: "따뜻한 한 끼 🌿",
  photos: [],
  visibility: "public",
  publicAccount: true,
  target: "shop",
  ...extra,
});
const driver = (extra = {}) => ({
  clicks: 0,
  released: 0,
  async login() {
    return {};
  },
  async prepare() {},
  async publish() {
    this.clicks++;
    return "https://www.threads.com/@shop/post/ABC123";
  },
  async release() {
    this.released++;
  },
  async reveal() {},
  async forget() {},
  ...extra,
});
const finish = (c) => Promise.all([...c.operations.values()]);
async function setup(t, browser = driver(), options = {}) {
  const root = await mkdtemp(join(tmpdir(), "social-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const media = new MediaStore(root);
  await media.init();
  const connector = new SocialConnector(join(root, "threads"), "threads", browser, media, options);
  await connector.init();
  return { root, connector, browser, media };
}
async function waitStatus(c, s, id, status) {
  for (let i = 0; i < 200; i++) {
    if (c.get(s, id).status === status) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(c.get(s, id).status, status);
}

test("channel input rejects missing media, oversized captions, wrong targets and missing YouTube choices", () => {
  assert.throws(() => socialInput("instagram", input()), /사진 또는 영상/);
  assert.throws(() => socialInput("threads", input({ text: "가".repeat(501) })), /500/);
  for (const platform of ["instagram", "threads"]) {
    assert.throws(
      () => socialInput(platform, input({ publicAccount: false })),
      /게시 화면의 ‘게시할 계정이 공개 계정입니다’에 체크/,
    );
  }
  assert.throws(
    () =>
      socialInput(
        "youtube",
        input({ target: "https://studio.youtube.com/channel/UC1234567890123456789012" }),
      ),
    /쇼츠 영상/,
  );
  assert.throws(() => targetFor("facebook", "https://evil.test/page"), /주소/);
  assert.throws(() => targetFor("facebook", "https://www.facebook.com/groups/123"), /주소/);
  assert.throws(() => targetFor("facebook", "https://www.facebook.com@evil.test/shop"), /주소/);
  assert.equal(
    targetFor("facebook", "https://www.facebook.com/profile.php?id=123456"),
    "https://www.facebook.com/profile.php?id=123456",
  );
  assert.equal(
    socialPostUrl(
      "facebook",
      "https://www.facebook.com/wrong/posts/123",
      "https://www.facebook.com/shop",
    ),
    null,
  );
  assert.equal(socialPostUrl("threads", "https://www.threads.com/@wrong/post/123", "shop"), null);
  assert.equal(
    socialPostUrl("youtube", "https://www.youtube.com/watch?v=abcdefghijk", ""),
    "https://www.youtube.com/shorts/abcdefghijk",
  );
});
test("guest posts once, cleans its browser and cannot read another owner receipt", async (t) => {
  const { connector: c, browser, root } = await setup(t),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "done");
  assert.equal(browser.clicks, 1);
  assert.equal(browser.released, 1);
  assert.equal((await c.create(guest, input())).id, job.id);
  assert.equal(browser.clicks, 1);
  await assert.rejects(c.create(guest, input({ text: "changed" })), /달라졌/);
  assert.throws(() => c.get(owner("other"), job.id), /찾지/);
  assert.equal((await c.status(guest)).saved, false);
  assert.deepEqual(await readdir(join(root, "threads", "uploads")), []);
});
test("member target is scoped by member and channel; changing target requires forget", async (t) => {
  const { connector: c, root, media } = await setup(t),
    member = owner("member", true);
  await c.create(member, input({ remember: true }));
  await finish(c);
  assert.equal((await c.status(member)).username, "shop");
  assert.equal((await c.status(owner("other", true))).saved, false);
  const otherChannel = new SocialConnector(join(root, "facebook"), "facebook", driver(), media);
  await otherChannel.init();
  assert.equal((await otherChannel.status(member)).saved, false);
  await assert.rejects(
    c.create(member, input({ requestId: "another-request-12345", target: "other" })),
    /연결을 해제/,
  );
  await c.forget(member);
  assert.equal((await c.status(member)).saved, false);
});
test("additional authentication waits; cancellation prevents any public click", async (t) => {
  let proceed;
  const pending = new Promise((resolve) => {
    proceed = resolve;
  });
  const browser = driver({
    async login(job, login, remember, needsAuth, check) {
      await needsAuth({ message: "추가 인증" });
      await pending;
      check();
      return {};
    },
  });
  const { connector: c } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await waitStatus(c, guest, job.id, "needs_auth");
  assert.equal(browser.clicks, 0);
  await c.cancel(guest, job.id);
  proceed();
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "cancelled");
  assert.equal(browser.clicks, 0);
  assert.equal(browser.released, 1);
});
test("failed login keeps a diagnostic phase and safe error code without exposing page details", async (t) => {
  const browser = driver({ async login() {
    throw Object.assign(new Error("private-login-page-secret"), { name: "StaleElementReferenceError" });
  } });
  const { connector: c, root } = await setup(t, browser);
  const guest = owner("diagnostic-guest");
  const job = await c.create(guest, input());
  await finish(c);
  const result = c.get(guest, job.id);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "StaleElementReferenceError");
  assert.match(result.message, /로그인 확인 단계/);
  const saved = await readFile(join(root, "threads/jobs.json"), "utf8");
  assert.equal(JSON.parse(saved)[0].failurePhase, "logging_in");
  assert.equal(saved.includes("private-login-page-secret"), false);
  assert.equal(browser.clicks, 0);
});
test("editor error can resume existing request without another login or double publish", async (t) => {
  let attempts = 0,
    logins = 0;
  const browser = driver({
    async login() {
      logins++;
      return {};
    },
    async prepare() {
      if (!attempts++) throw new Error("private page contents");
    },
  });
  const { connector: c, root } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await waitStatus(c, guest, job.id, "needs_attention");
  assert.equal(browser.clicks, 0);
  assert.ok(
    !(await readFile(join(root, "threads/jobs.json"), "utf8")).includes("private page contents"),
  );
  await c.retry(guest, job.id);
  await finish(c);
  assert.equal(logins, 1);
  assert.equal(browser.clicks, 1);
  assert.equal(c.get(guest, job.id).status, "done");
});
test("timeout after click is uncertain and is never replayed, including after restart", async (t) => {
  const browser = driver({
    async publish() {
      this.clicks++;
      throw new Error("timeout");
    },
  });
  const { connector: c, root, media } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "uncertain");
  await assert.rejects(c.retry(guest, job.id), /대기/);
  const restarted = new SocialConnector(join(root, "threads"), "threads", browser, media);
  await restarted.init();
  assert.equal((await restarted.create(guest, input())).status, "uncertain");
  assert.equal(browser.clicks, 1);
});
function request(bytes = Buffer.from("0000ftypisom00000000"), type = "video/mp4") {
  const stream = Readable.from([bytes]);
  stream.headers = { "content-type": type, "content-length": String(bytes.length) };
  return stream;
}
test("video transfer enforces type, real metadata, owner, platform, expiry and cleanup", async (t) => {
  const { root } = await setup(t),
    guest = owner("guest");
  const store = new MediaStore(join(root, "media-test"), {
    probe: async () => ({ width: 720, height: 1280, duration: 15 }),
  });
  await store.init();
  const uploaded = await store.upload(guest, "youtube", request());
  assert.equal(store.get(guest, "youtube", uploaded.id).duration, 15);
  assert.throws(() => store.get(owner("other"), "youtube", uploaded.id), /만료/);
  assert.throws(() => store.get(guest, "facebook", uploaded.id), /만료/);
  await assert.rejects(store.upload(guest, "youtube", request(Buffer.from("not a video"))), /형식/);
  await assert.rejects(store.upload(guest, "youtube", request(undefined, "text/html")), /MP4/);
  store.probe = async () => ({ width: 1280, height: 720, duration: 15 });
  await assert.rejects(store.upload(guest, "youtube", request()), /세로/);
  store.items.get(uploaded.id).expires = 0;
  await store.prune();
  assert.deepEqual(await readdir(store.root), []);
});
test("new HTTP routes require authenticated owner, supported channel and allowed origin", async (t) => {
  const { connector, media } = await setup(t);
  const server = createServer({}, { social: { threads: connector }, media });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`,
    headers = { Origin: "http://localhost:5173", "Content-Type": "application/json" };
  assert.equal((await fetch(`${base}/sns/threads/status`, { headers })).status, 401);
  const session = await (
    await fetch(`${base}/auth/connect`, {
      method: "POST",
      headers,
      body: JSON.stringify({ mode: "guest" }),
    })
  ).json();
  const auth = { ...headers, Authorization: `Bearer ${session.token}` };
  const health = await (await fetch(`${base}/health`, { headers })).json();
  assert.ok(health.channels.includes("threads"));
  assert.equal((await fetch(`${base}/sns/threads/status`, { headers: auth })).status, 200);
  assert.equal(
    (
      await fetch(`${base}/sns/threads/status`, {
        headers: { ...auth, Origin: "https://evil.test" },
      })
    ).status,
    403,
  );
  assert.equal((await fetch(`${base}/sns/facebook/status`, { headers: auth })).status, 409);
  const response = await fetch(`${base}/sns/threads/jobs`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify(input()),
  });
  assert.equal(response.status, 202);
  await finish(connector);
});


test("accepts all five selected original photos for Instagram, Threads and Facebook", () => {
  const photo = "data:image/jpeg;base64,/9j/";
  for (const platform of ["instagram", "threads", "facebook"]) {
    const target = platform === "facebook" ? "https://www.facebook.com/shop" : "shop";
    assert.equal(socialInput(platform, input({ target, photos: Array(5).fill(photo) })).photos.length, 5);
    assert.throws(() => socialInput(platform, input({ target, photos: Array(6).fill(photo) })), /최대 5장/);
  }
});
