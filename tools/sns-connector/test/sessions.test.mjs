import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConnectorSessions } from "../sessions.mjs";
import { createServer } from "../server.mjs";
import { digest } from "../protocol.mjs";

const origin = "http://localhost:5180";
async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), "mj-sns-sessions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test("connector restart preserves the guest owner and stores only token hashes", async (t) => {
  const root = await folder(t),
    first = new ConnectorSessions(root);
  await first.init();
  const auth = await first.connect(origin, false, null);
  const owner = first.get(auth.token, origin).owner;
  const contents = await readFile(join(root, "sessions.json"), "utf8");
  assert.ok(!contents.includes(auth.token));
  if (process.platform !== "win32")
    assert.equal((await stat(join(root, "sessions.json"))).mode & 0o777, 0o600);
  const second = new ConnectorSessions(root);
  await second.init();
  const resumed = await second.connect(origin, false, null, auth.token);
  assert.equal(resumed.resumed, true);
  assert.equal(second.get(resumed.token, origin).owner, owner);
});
test("origin, member identity, expired or unknown token cannot take over an owner", async () => {
  let now = 1000;
  const sessions = new ConnectorSessions(null, () => now);
  const guest = await sessions.connect(origin, false, null);
  const guestOwner = sessions.get(guest.token, origin).owner;
  assert.equal(sessions.get(guest.token, "http://localhost:5173"), null);
  const foreign = await sessions.connect("http://localhost:5173", false, null, guest.token);
  assert.equal(foreign.resumed, false);
  const memberA = await sessions.connect(origin, true, digest("member-a"), guest.token);
  assert.equal(memberA.resumed, false);
  const memberB = await sessions.connect(origin, true, digest("member-b"), memberA.token);
  assert.equal(memberB.resumed, false);
  assert.equal(sessions.get(memberB.token, origin).owner, digest("member-b"));
  now += 2 * 60 * 60_000 + 1;
  assert.equal(sessions.get(guest.token, origin), null);
  const expired = await sessions.connect(origin, false, null, guest.token);
  assert.equal(expired.resumed, false);
  assert.notEqual(sessions.get(expired.token, origin).owner, guestOwner);
});
test("HTTP handshake replaces an unknown token without 401 and recovers scoped job reads after restart", async (t) => {
  const root = await folder(t);
  const sessions1 = new ConnectorSessions(root);
  await sessions1.init();
  let expectedOwner;
  const connector = {
    async status(session) {
      return { jobs: session.owner === expectedOwner ? [{ id: "existing-job" }] : [] };
    },
  };
  const start = async (sessions) => {
    const server = createServer(connector, { sessions });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(
      () =>
        new Promise((r) => {
          server.closeAllConnections();
          server.close(r);
        }),
    );
    return `http://127.0.0.1:${server.address().port}`;
  };
  const connect = (base, token) =>
    fetch(base + "/auth/connect", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "guest", resumeToken: token }),
    });
  const first = await start(sessions1);
  const response = await connect(first, "old-before-upgrade");
  assert.equal(response.status, 200);
  const auth = await response.json();
  expectedOwner = sessions1.get(auth.token, origin).owner;
  const sessions2 = new ConnectorSessions(root);
  await sessions2.init();
  const second = await start(sessions2);
  const resumed = await (await connect(second, auth.token)).json();
  assert.equal(resumed.resumed, true);
  const result = await fetch(second + "/naver/status", {
    headers: { Origin: origin, Authorization: `Bearer ${resumed.token}` },
  });
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).jobs, [{ id: "existing-job" }]);
  const unauthorized = await fetch(second + "/naver/status", {
    headers: { Origin: origin, Authorization: "Bearer forged" },
  });
  assert.equal(unauthorized.status, 401);
});
