import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connector } from "../service.mjs";
import { digest, postInput, postUrl } from "../protocol.mjs";
import { createServer, allowedOrigins } from "../server.mjs";
import { atomicJson } from "../storage.mjs";

const owner = (name, member = false) => ({ owner: digest(name), member });
const input = (extra = {}) => ({
  requestId: "request-1234567890",
  title: "우리 가게",
  text: "따뜻한 한 끼를 소개해요.",
  visibility: "public",
  photos: [],
  credentials: { username: "naver_test", password: "secret-test-password" },
  ...extra,
});
function driver(overrides = {}) {
  const calls = { login: 0, prepare: 0, publish: 0, close: 0 };
  return {
    calls,
    async login() {
      calls.login++;
      return { blogId: "my_blog" };
    },
    async prepare() {
      calls.prepare++;
    },
    async publish() {
      calls.publish++;
      return "https://blog.naver.com/my_blog/1234567";
    },
    async close() {
      calls.close++;
    },
    async forget() {},
    ...overrides,
  };
}
async function setup(t, browser = driver()) {
  const root = await mkdtemp(join(tmpdir(), "mj-sns-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const connector = new Connector(root, browser);
  await connector.init();
  return { connector, root, browser };
}
const finish = async (c) => {
  await Promise.all([...c.operations.values()]);
};
async function waitStatus(c, session, id, status) {
  for (let i = 0; i < 200; i++) {
    if (c.get(session, id).status === status) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(c.get(session, id).status, status);
}

test("editor failure keeps the authenticated guest browser open; retry prepares without logging in again", async (t) => {
  const browser = driver({
    async prepare(context) {
      this.calls.prepare++;
      context.phase = "title";
      if (this.calls.prepare === 1) {
        const error = new Error("raw error with secret-test-password");
        error.name = "ElementNotInteractableError";
        throw error;
      }
    },
    async diagnostics() {
      return { title: [{ tag: "P", editable: false }] };
    },
  });
  const { connector: c, root } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await waitStatus(c, guest, job.id, "needs_attention");
  assert.equal(browser.calls.close, 0);
  assert.equal(browser.calls.publish, 0);
  assert.equal(c.get(guest, job.id).failureStage, "title");
  assert.equal(c.get(guest, job.id).errorCode, "ElementNotInteractableError");
  assert.ok(
    !(await readFile(join(root, "naver-jobs.json"), "utf8")).includes("secret-test-password"),
  );
  await assert.rejects(c.retry(owner("another"), job.id), /찾지 못/);
  await c.retry(guest, job.id);
  await finish(c);
  assert.equal(browser.calls.login, 1);
  assert.equal(browser.calls.prepare, 2);
  assert.equal(browser.calls.publish, 1);
  assert.equal(browser.calls.close, 1);
  assert.equal(c.get(guest, job.id).status, "done");
  await assert.rejects(c.retry(guest, job.id), /기다리는 작업/);
});

test("cancel during editor correction closes the guest browser without publishing", async (t) => {
  const browser = driver({
    async prepare(context) {
      context.phase = "dialogs";
      throw new Error("popup");
    },
  });
  const { connector: c } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await waitStatus(c, guest, job.id, "needs_attention");
  await c.cancel(guest, job.id);
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "cancelled");
  assert.equal(browser.calls.publish, 0);
  assert.equal(browser.calls.close, 1);
});

test("editor correction expires and cleans up; it never retries on its own", async (t) => {
  const browser = driver({
    async prepare(context) {
      this.calls.prepare++;
      context.phase = "body";
      throw new Error("blocked");
    },
  });
  const { connector: c } = await setup(t, browser),
    guest = owner("guest");
  c.attentionTimeout = 20;
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "failed");
  assert.match(c.get(guest, job.id).message, /대기 시간이/);
  assert.equal(browser.calls.prepare, 1);
  assert.equal(browser.calls.publish, 0);
  assert.equal(browser.calls.close, 1);
});

test("guest publishes once, keeps no credentials and cleans its browser", async (t) => {
  const { connector: c, root, browser } = await setup(t),
    guest = owner("guest");
  const first = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, first.id).status, "done");
  await c.create(guest, input());
  assert.equal(browser.calls.publish, 1);
  assert.equal(browser.calls.close, 1);
  assert.equal((await c.status(guest)).saved, false);
  const disk = await readFile(join(root, "naver-jobs.json"), "utf8");
  assert.ok(
    !disk.includes("secret-test-password") &&
      !disk.includes("naver_test") &&
      !disk.includes("따뜻한"),
  );
  assert.deepEqual(await readdir(join(root, "uploads")), []);
  await assert.rejects(c.create(guest, input({ text: "다른 글" })), /내용이 달라/);
  assert.throws(() => c.get(owner("other"), first.id), /찾지 못/);
  assert.throws(() => c.byRequest(owner("other"), first.requestId), /찾지 못/);
});

test("member account is encrypted and reusable only by that authenticated owner", async (t) => {
  const { connector: c, root, browser } = await setup(t),
    member = owner("member1", true);
  await c.create(member, input({ remember: true }));
  await finish(c);
  const status = await c.status(member);
  assert.equal(status.saved, true);
  assert.equal(status.username, "naver_test");
  const file = join(root, "accounts", `${member.owner}.json`);
  assert.ok(!(await readFile(file, "utf8")).includes("secret-test-password"));
  if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal((await c.status(owner("member2", true))).saved, false);
  await c.create(member, input({ requestId: "request-1234567891", credentials: undefined }));
  await finish(c);
  assert.equal(browser.calls.publish, 2);
  await c.forget(member);
  assert.equal((await c.status(member)).saved, false);
});

test("member can opt out of saving and failed login never saves a password", async (t) => {
  const { connector: c, browser } = await setup(t),
    member = owner("member", true);
  await c.create(member, input({ remember: false }));
  await finish(c);
  assert.equal((await c.status(member)).saved, false);
  assert.equal(browser.calls.close, 1);
  browser.login = async () => {
    throw new Error("driver contained secret-test-password");
  };
  const failed = await c.create(member, input({ requestId: "request-1234567899", remember: true }));
  await finish(c);
  assert.equal((await c.status(member)).saved, false);
  assert.ok(!c.get(member, failed.id).message.includes("secret-test-password"));
});

test("additional authentication resumes automatically; cancel prevents publication", async (t) => {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const browser = driver({
    async login(_job, _login, _remember, needsAuth, check) {
      await needsAuth();
      await gate;
      check();
      return { blogId: "my_blog" };
    },
  });
  const { connector: c } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  for (let i = 0; i < 100 && c.get(guest, job.id).status !== "needs_auth"; i++)
    await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.get(guest, job.id).status, "needs_auth");
  await c.cancel(guest, job.id);
  release();
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "cancelled");
  assert.equal(browser.calls.publish, 0);
});

test("uncertain publication cannot be retried with the same request, including after restart", async (t) => {
  const browser = driver({
    async publish() {
      this.calls.publish++;
      throw new Error("connection lost");
    },
  });
  const { connector: c, root } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "uncertain");
  const restarted = new Connector(root, browser);
  await restarted.init();
  const result = await restarted.create(guest, input());
  assert.equal(result.status, "uncertain");
  assert.equal(browser.calls.publish, 1);
});

test("restart marks in-flight public clicks uncertain; other work is interrupted", async (t) => {
  const { root, browser } = await setup(t);
  await atomicJson(join(root, "naver-jobs.json"), [
    { id: "a", status: "publishing" },
    { id: "b", status: "preparing" },
  ]);
  const c = new Connector(root, browser);
  await c.init();
  assert.equal(c.jobs.get("a").status, "uncertain");
  assert.equal(c.jobs.get("b").status, "interrupted");
  assert.equal(browser.calls.publish, 0);
});

test("a result persistence failure remains uncertain after the public click", async (t) => {
  const { connector: c, browser } = await setup(t),
    guest = owner("guest");
  const originalPersist = c.persist.bind(c);
  let failOnce = true;
  c.persist = async () => {
    if (failOnce && [...c.jobs.values()].some((job) => job.status === "done")) {
      failOnce = false;
      throw new Error("disk failed");
    }
    await originalPersist();
  };
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(c.get(guest, job.id).status, "uncertain");
  await c.create(guest, input());
  assert.equal(browser.calls.publish, 1);
});

test("successful manual authentication automatically continues to publication", async (t) => {
  let sawAuth = false;
  const browser = driver({
    async login(_job, _login, _remember, needsAuth) {
      await needsAuth();
      sawAuth = true;
      return { blogId: "my_blog" };
    },
  });
  const { connector: c } = await setup(t, browser),
    guest = owner("guest");
  const job = await c.create(guest, input());
  await finish(c);
  assert.equal(sawAuth, true);
  assert.equal(c.get(guest, job.id).status, "done");
  assert.equal(browser.calls.publish, 1);
});

test("validation rejects non-public publishing, invalid photos and unrelated result URLs", () => {
  assert.throws(() => postInput(input({ visibility: "private" })), /전체 공개/);
  assert.throws(() => postInput(input({ photos: ["https://attacker.invalid/image.jpg"] })), /JPG/);
  assert.throws(
    () => postInput(input({ photos: ["data:image/png;base64,bm90YW5pbWFnZQ=="] })),
    /형식/,
  );
  assert.equal(postUrl("https://blog.naver.com/other/123", "my_blog"), null);
  assert.equal(postUrl("https://blog.naver.com/my_blog?Redirect=Write", "my_blog"), null);
  assert.equal(
    postUrl("https://blog.naver.com/PostView.naver?blogId=my_blog&logNo=123", "my_blog"),
    "https://blog.naver.com/my_blog/123",
  );
  assert.throws(() => allowedOrigins("http://16.208.56.91:8080"), /HTTPS/);
});

test("HTTP enforces origin, member verification and owner isolation", async (t) => {
  const { connector: c } = await setup(t);
  let verifies = 0;
  const server = createServer(c, {
    verify: async (_origin, ticket) => {
      verifies++;
      if (ticket !== "valid-ticket") throw new Error("bad ticket");
      return "user-1";
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { token, body, origin = "http://localhost:5180" } = {}) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal((await call("/health", { origin: "https://evil.invalid" })).status, 403);
  assert.equal((await call("/naver/status")).status, 401);
  assert.equal(
    (await call("/auth/connect", { body: { mode: "member", userId: "user-1" } })).status,
    500,
  );
  const member = await (
    await call("/auth/connect", { body: { mode: "member", ticket: "valid-ticket" } })
  ).json();
  assert.equal(verifies, 2);
  const guest = await (
    await call("/auth/connect", { body: { mode: "guest", userId: "user-1" } })
  ).json();
  const linked = await call("/naver/connections", { token: guest.token, body: connection() });
  assert.equal(linked.status, 202);
  assert.equal((await linked.json()).kind, "connect");
  await finish(c);
  assert.equal(
    (await (await call("/naver/status", { token: guest.token })).json()).connected,
    true,
  );
  const post = await (
    await call("/naver/jobs", { token: member.token, body: input({ remember: true }) })
  ).json();
  await finish(c);
  assert.equal((await call(`/naver/jobs/${post.id}`, { token: guest.token })).status, 404);
  assert.equal(
    (await call("/naver/status", { token: member.token, origin: "http://localhost:5173" })).status,
    401,
  );
  assert.equal((await (await call("/naver/status", { token: member.token })).json()).saved, true);
  assert.equal((await (await call("/naver/status", { token: guest.token })).json()).saved, false);
});

test("accepts five selected original photos and rejects a sixth before browser work", () => {
  const photo = "data:image/jpeg;base64,/9j/";
  assert.equal(postInput(input({ photos: Array(5).fill(photo) })).photos.length, 5);
  assert.throws(() => postInput(input({ photos: Array(6).fill(photo) })), /최대 5장/);
});

const connection = () => ({ requestId: "connect-1234567890", credentials: input().credentials });
test("connection only verifies the editor, is owner scoped, and never replays as publication", async (t) => {
  const { connector: c, browser, root } = await setup(t);
  const guest = owner("guest"),
    other = owner("stranger");
  const job = await c.connect(guest, connection());
  await finish(c);
  assert.equal(c.get(guest, job.id).kind, "connect");
  assert.equal(c.byRequest(guest, job.requestId).status, "done");
  assert.equal(c.get(guest, job.id).url, undefined);
  assert.equal((await c.connect(guest, connection())).id, job.id);
  assert.equal(browser.calls.login, 1);
  assert.equal(browser.calls.prepare + browser.calls.publish, 0);
  assert.throws(() => c.get(other, job.id), { status: 404 });
  await assert.rejects(c.create(guest, input({ requestId: job.requestId })), { status: 409 });
  await assert.rejects(
    c.connect(guest, {
      ...connection(),
      credentials: { ...input().credentials, username: "other_user" },
    }),
    { status: 409 },
  );
  await assert.rejects(c.create(other, input({ credentials: undefined })), /비밀번호/);
  assert.equal((await c.status(other)).connected, false);
  assert.doesNotMatch(
    await readFile(join(root, "naver-jobs.json"), "utf8"),
    /naver_test|secret-test-password/,
  );
  const status = await c.status(guest);
  assert.equal(status.connected, true);
  assert.equal(status.saved, false);
  assert.equal(status.blogUrl, "https://blog.naver.com/my_blog");
  assert.ok(status.expiresAt > Date.now() && status.expiresAt <= Date.now() + 7200000);
  browser.login = async (work, login) => {
    assert.equal(login.password, undefined);
    assert.equal(work.guestProfile.id, job.id);
    return { blogId: "my_blog" };
  };
  const post = await c.create(guest, input({ credentials: undefined }));
  await finish(c);
  assert.equal(post.kind, "publish");
  assert.equal(browser.calls.publish, 1);
  assert.equal((await c.status(guest)).expiresAt, status.expiresAt);
  await assert.rejects(c.connect(guest, { ...connection(), requestId: post.requestId }), {
    status: 409,
  });
  await c.forget(guest);
  assert.equal((await c.status(guest)).connected, false);
  await assert.rejects(
    c.create(guest, input({ credentials: undefined, requestId: "new-request-123456" })),
    /비밀번호/,
  );
});

test("guest connection cannot outlive the transport session or worker restart", async (t) => {
  const { connector: c, root, browser } = await setup(t);
  const guest = owner("guest");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const expires = now + 60000;
  await c.connect({ ...guest, expires }, connection());
  await finish(c);
  assert.equal((await c.status(guest)).expiresAt, expires);
  now = expires;
  assert.equal((await c.status(guest)).connected, false);
  await assert.rejects(c.create(guest, input({ credentials: undefined })), /비밀번호/);
  await c.connect(guest, { ...connection(), requestId: "connect-1234567891" });
  await finish(c);
  const fresh = new Connector(root, browser);
  await fresh.init();
  assert.equal((await fresh.status(guest)).connected, false);
  await assert.rejects(fresh.create(guest, input({ credentials: undefined })), /비밀번호/);
});

test("cancelled and failed connections clean up without retaining authentication", async (t) => {
  for (const cancel of [true, false]) {
    let resume;
    const gate = new Promise((resolve) => {
      resume = resolve;
    });
    const { connector: c, browser } = await setup(
      t,
      driver({
        async login(_job, _login, _remember, needsAuth) {
          await needsAuth();
          if (!cancel) throw new Error("secret-test-password");
          await gate;
          return { blogId: "my_blog" };
        },
      }),
    );
    const guest = owner("guest");
    const job = await c.connect(guest, connection());
    if (cancel) {
      await waitStatus(c, guest, job.id, "needs_auth");
      await assert.rejects(c.forget(guest), { status: 409 });
      await c.cancel(guest, job.id);
      resume();
    }
    await finish(c);
    assert.equal(c.get(guest, job.id).status, cancel ? "cancelled" : "failed");
    assert.equal(browser.calls.close, 1);
    assert.equal((await c.status(guest)).connected, false);
    assert.equal(browser.calls.publish, 0);
  }
});

test("member connection survives restart and refuses a different blog on publish", async (t) => {
  const { connector: c, root, browser } = await setup(t);
  const member = owner("member", true);
  await c.connect(member, connection());
  await finish(c);
  const fresh = new Connector(root, browser);
  await fresh.init();
  assert.equal((await fresh.status(member)).connected, true);
  browser.login = async () => ({ blogId: "wrong_blog" });
  const job = await fresh.create(member, input({ credentials: undefined }));
  await finish(fresh);
  assert.equal(fresh.get(member, job.id).status, "failed");
  assert.equal(browser.calls.prepare + browser.calls.publish, 0);
  assert.equal((await fresh.status(member)).connected, false);
});

test("expiry blocks new work immediately and defers profile deletion until the active browser releases", async (t) => {
  const { connector: c, browser } = await setup(t);
  const guest = owner("active");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const expires = now + 60000;
  await c.connect({ ...guest, expires }, connection());
  await finish(c);
  let resume;
  const gate = new Promise((resolve) => {
    resume = resolve;
  });
  browser.prepare = async () => {
    await gate;
  };
  const job = await c.create(guest, input({ credentials: undefined }));
  await waitStatus(c, guest, job.id, "preparing");
  now = expires;
  assert.equal((await c.status(guest)).connected, false);
  assert.ok(c.guests.has(guest.owner));
  await assert.rejects(c.forget(guest), { status: 409 });
  resume();
  await finish(c);
  assert.equal(c.guests.has(guest.owner), false);
  assert.equal(c.get(guest, job.id).status, "failed");
  assert.equal(browser.calls.publish, 0);
});

test("a failed member connection cannot leave a profile authenticated for a future account", async (t) => {
  let forgotten = 0;
  const { connector: c } = await setup(
    t,
    driver({
      async login() {
        throw new Error("failed");
      },
      async forget() {
        forgotten++;
      },
    }),
  );
  const member = owner("member", true);
  await c.connect(member, connection());
  await finish(c);
  assert.equal((await c.status(member)).saved, false);
  assert.equal(forgotten, 2); // Stale profile after an earlier crash, then the failed attempt.
});

for (const member of [false, true]) {
  test(`one-click ${member ? "member" : "guest"} connection waits for manual login and publishes only on a later request`, async (t) => {
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    const browser = driver({
      async login(_job, login, _remember, needsAuth) {
        assert.ok(!login.password);
        await needsAuth({step: "manual_login", waiting: true, message: "네이버 화면에서 로그인해 주세요."});
        await gate;
        return {blogId: "my_blog"};
      },
    });
    const {connector: c, root} = await setup(t, browser);
    const session = owner("manual-owner", member);
    const request = {requestId: "connect-manual-123456"};
    const work = await c.connect(session, request);
    await waitStatus(c, session, work.id, "needs_auth");
    assert.equal((await c.status(session)).connected, false);
    assert.equal((await c.connect(session, request)).id, work.id);
    assert.equal(browser.calls.prepare + browser.calls.publish, 0);
    assert.throws(() => c.get(owner("other", member), work.id), {status: 404});
    resume();
    await finish(c);
    const status = await c.status(session);
    assert.equal(status.connected, true);
    assert.equal(status.username, "my_blog");
    assert.equal(status.saved, member);
    if (member) {
      const saved = await c.vault.read(session.owner);
      assert.ok(!saved.password);
      const fresh = new Connector(root, browser);
      await fresh.init();
      assert.equal((await fresh.status(session)).connected, true);
    }
    assert.equal(browser.calls.publish, 0);
    await c.create(session, input({credentials: undefined}));
    await finish(c);
    assert.equal(browser.calls.publish, 1);
    await assert.rejects(c.connect(session, {requestId: "connect-invalid-123", credentials: {username: "x"}}));
    await c.forget(session);
  });
}
