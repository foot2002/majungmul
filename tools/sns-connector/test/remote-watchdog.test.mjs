import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connector } from "../service.mjs";
import { RemoteBrowser } from "../remote-browser.mjs";
import { RemoteWatchdog, jobDeadline } from "../remote-watchdog.mjs";
import { digest } from "../protocol.mjs";

const session = { owner: digest("watchdog-user"), member: false };
const post = {
  requestId: "watchdog-request-1234567",
  title: "fixture",
  text: "fixture",
  photos: [],
  visibility: "public",
  credentials: { username: "fixture", password: "private" },
};
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const browser = (extra) => ({
  login: async () => ({ blogId: "fixture" }),
  prepare: async () => {},
  publish: async () => "https://blog.naver.com/fixture/123",
  release: async () => {},
  ...extra,
});
async function waitFor(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail("fixture timed out");
}
async function setup(t, driver) {
  const root = await mkdtemp(join(tmpdir(), "mj-watchdog-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const c = new Connector(root, driver, { maxConcurrent: 1 });
  await c.init();
  let now = Date.now(),
    recovered = 0;
  const watchdog = new RemoteWatchdog(
    c,
    driver,
    async () => {
      recovered++;
      await c.persist();
    },
    { now: () => now },
  );
  return { c, root, watchdog, advance: (n) => (now = Date.now() + n), recovered: () => recovered };
}
test("auth time limit is absolute across progress changes and old completed jobs do not abort a new job", async (t) => {
  const pending = deferred(),
    s = await setup(t, browser({ login: () => pending.promise }));
  s.c.jobs.set("old", {
    id: "old",
    owner: session.owner,
    status: "done",
    createdAt: Date.now() - 999999,
  });
  const job = await s.c.create(session, post);
  await waitFor(() => s.c.get(session, job.id).status === "logging_in");
  s.advance(10000);
  await s.watchdog.tick();
  assert.equal(s.recovered(), 0);
  const internal = s.c.jobs.get(job.id);
  await s.c.update(internal, "needs_auth", "captcha");
  internal.phaseStartedAt += 290000; // Status changes cannot extend login beyond its original budget.
  assert.equal(jobDeadline(internal).at, internal.createdAt + 300000);
  s.advance(301000);
  await s.watchdog.tick();
  assert.equal(s.c.get(session, job.id).status, "failed");
  assert.equal(s.c.get(session, job.id).errorCode, "auth_timeout");
  assert.equal(s.recovered(), 1);
  await assert.rejects(
    s.c.create(session, { ...post, requestId: "new-request-123456789" }),
    (e) => e.status === 503,
  );
  // A delayed Selenium result after recovery must not continue into publication.
  pending.resolve({ blogId: "fixture" });
  await Promise.all(s.c.operations.values());
  assert.equal(s.c.get(session, job.id).status, "failed");
  const restarted = new Connector(s.root, browser({}), { maxConcurrent: 1 });
  await restarted.init();
  assert.equal(restarted.locks.size, 0);
  const next = await restarted.create(session, { ...post, requestId: "new-request-123456789" });
  await Promise.all(restarted.operations.values());
  assert.equal(restarted.get(session, next.id).status, "done");
});
test("a stuck browser command is detected without awaiting the command", async (t) => {
  const commandAt = Date.now(),
    pending = deferred();
  const s = await setup(
    t,
    browser({ login: () => pending.promise, oldestCommandAt: () => commandAt }),
  );
  const job = await s.c.create(session, post);
  await waitFor(() => s.c.get(session, job.id).status === "logging_in");
  s.advance(46000);
  await s.watchdog.tick();
  await s.watchdog.tick();
  assert.equal(s.recovered(), 1);
  assert.equal(s.c.get(session, job.id).errorCode, "browser_timeout");
  pending.resolve({ blogId: "fixture" });
  await Promise.all(s.c.operations.values());
});
test("cancellation has a hard deadline even when Selenium never returns", async (t) => {
  const pending = deferred(), entered = deferred(),
    s = await setup(t, browser({ login: () => {
      entered.resolve();
      return pending.promise;
    } }));
  const job = await s.c.create(session, post);
  // logging_in is assigned before persistence finishes and before login starts.
  // Cancel only after the fake WebDriver is actually stuck, otherwise normal
  // cancellation can finish without requiring watchdog recovery.
  await entered.promise;
  await s.c.cancel(session, job.id);
  s.advance(11000);
  await s.watchdog.tick();
  assert.equal(s.c.get(session, job.id).status, "cancelled");
  assert.equal(s.recovered(), 1);
  pending.resolve({ blogId: "fixture" });
  await Promise.all(s.c.operations.values());
});
test("publishing timeout remains uncertain after late success and restart, without replay", async (t) => {
  const pending = deferred();
  let clicks = 0;
  const s = await setup(
    t,
    browser({
      publish: () => {
        clicks++;
        return pending.promise;
      },
    }),
  );
  const job = await s.c.create(session, post);
  await waitFor(() => s.c.get(session, job.id).status === "publishing" && clicks === 1);
  s.advance(91000);
  await s.watchdog.tick();
  assert.equal(s.c.get(session, job.id).status, "uncertain");
  pending.resolve("https://blog.naver.com/fixture/123");
  await Promise.all(s.c.operations.values());
  const restarted = new Connector(s.root, browser({}));
  await restarted.init();
  assert.equal((await restarted.create(session, post)).status, "uncertain");
  assert.equal(clicks, 1);
  assert.equal(restarted.operations.size, 0);
  assert.ok(!(await readFile(join(s.root, "naver-jobs.json"), "utf8")).includes('"password"'));
});
test("hung Chrome cleanup frees capacity by recovery while keeping a successful post done", async (t) => {
  const pending = deferred(),
    s = await setup(t, browser({ release: () => pending.promise }));
  const job = await s.c.create(session, post);
  await waitFor(() => s.c.get(session, job.id).status === "done");
  assert.equal(s.c.locks.size, 1);
  s.advance(21000);
  await s.watchdog.tick();
  assert.equal(s.recovered(), 1);
  assert.equal(s.c.get(session, job.id).status, "done");
  pending.resolve();
  await Promise.all(s.c.operations.values());
});
test("hung admission before a job exists is recovered", async (t) => {
  const pending = deferred(),
    s = await setup(t, browser({}));
  s.c.vault.read = () => pending.promise;
  const creation = s.c.create({ ...session, member: true }, post);
  const rejected = assert.rejects(creation, (e) => e.status === 503);
  await s.watchdog.tick();
  s.advance(46000);
  await s.watchdog.tick();
  assert.equal(s.recovered(), 1);
  pending.resolve(null);
  await rejected;
});
test("command monitoring tracks hung promises but retains no command text or credentials", async () => {
  const b = new RemoteBrowser("unused"),
    pending = deferred();
  const operation = b.track(() => pending.promise);
  assert.equal(typeof b.oldestCommandAt(), "number");
  assert.ok([...b.commands.values()].every((v) => typeof v === "number"));
  pending.resolve();
  await operation;
  assert.equal(b.oldestCommandAt(), null);
});
