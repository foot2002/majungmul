import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NaverClient, ConnectorError } from "@/lib/sns/naver-client";

const health = { service: "majungmul-sns-connector", version: 3, sessionHandshake: true };
const status = { saved: false, username: "", jobs: [] };
const reply = (value: unknown, code = 200) =>
  new Response(JSON.stringify(value), {
    status: code,
    headers: { "Content-Type": "application/json" },
  });
type RequestLog = {
  path: string;
  method: string;
  token: string | null;
  body: Record<string, unknown>;
};
function network(handler: (request: RequestLog) => Response | Promise<Response>) {
  const calls: RequestLog[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const request = {
        path: new URL(url, window.location.origin).pathname,
        method: init?.method || "GET",
        token: new Headers(init?.headers).get("Authorization"),
        body: JSON.parse(String(init?.body || "{}")),
      };
      calls.push(request);
      return handler(request);
    }),
  );
  return calls;
}
beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it("checks an old stored token through the handshake before any protected request", async () => {
  sessionStorage.setItem(
    "mj-naver-guest-session",
    JSON.stringify({ token: "before-restart", expires: Date.now() + 3600000 }),
  );
  const calls = network((request) => {
    if (request.path === "/health") return reply(health);
    if (request.path === "/auth/connect") {
      expect(request.body["resumeToken"]).toBe("before-restart");
      return reply({ token: "current-session", expires: Date.now() + 7200000 });
    }
    expect(request.token).toBe("Bearer current-session");
    return reply(status);
  });
  await expect(new NaverClient(false).status()).resolves.toEqual(status);
  expect(calls.map((c) => c.path)).toEqual(["/health", "/auth/connect", "/naver/status"]);
  expect(calls.slice(0, 2).every((c) => c.token === null)).toBe(true);
  expect(JSON.parse(sessionStorage.getItem("mj-naver-guest-session")!).token).toBe(
    "current-session",
  );
});

it("concurrent initial reads share one connection handshake and keep the resumed session", async () => {
  sessionStorage.setItem(
    "mj-naver-guest-session",
    JSON.stringify({ token: "same-guest", expires: Date.now() + 3600000 }),
  );
  const calls = network((request) =>
    request.path === "/health"
      ? reply(health)
      : request.path === "/auth/connect"
        ? reply({ token: "same-guest", expires: Date.now() + 7200000 })
        : reply(request.path === "/naver/status" ? status : { id: "job-1" }),
  );
  const client = new NaverClient(false);
  await Promise.all([client.status(), client.job("job-1"), client.lookup("request-1")]);
  expect(calls.filter((c) => c.path === "/auth/connect")).toHaveLength(1);
  expect(
    calls.filter((c) => c.path.startsWith("/naver/")).every((c) => c.token === "Bearer same-guest"),
  ).toBe(true);
});

it("expires the local validation before querying with an expired token", async () => {
  let now = Date.now(),
    connects = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const calls = network((request) => {
    if (request.path === "/health") return reply(health);
    if (request.path === "/auth/connect") {
      connects++;
      return reply({ token: `session-${connects}`, expires: now + 60000 });
    }
    expect(request.token).toBe(`Bearer session-${connects}`);
    return reply(status);
  });
  const client = new NaverClient(false);
  await client.status();
  now += 60001;
  await client.status();
  expect(connects).toBe(2);
  expect(calls.map((c) => c.path)).toEqual([
    "/health",
    "/auth/connect",
    "/naver/status",
    "/health",
    "/auth/connect",
    "/naver/status",
  ]);
});

it("recovers job polling authorization once without resubmitting the post", async () => {
  let connections = 0,
    reads = 0;
  const calls = network((request) => {
    if (request.path === "/health") return reply(health);
    if (request.path === "/auth/connect") {
      connections++;
      return reply({ token: `session-${connections}`, expires: Date.now() + 7200000 });
    }
    if (request.path === "/naver/status") return reply(status);
    reads++;
    return reads === 1
      ? reply({ error: "expired" }, 401)
      : reply({ id: "job-1", status: "needs_auth" });
  });
  const client = new NaverClient(false);
  await client.status();
  await expect(client.job("job-1")).resolves.toMatchObject({ status: "needs_auth" });
  expect(connections).toBe(2);
  expect(reads).toBe(2);
  expect(calls.some((c) => c.path === "/naver/jobs" && c.method === "POST")).toBe(false);
});

it("never automatically replays a publish POST on 401", async () => {
  const calls = network((request) =>
    request.path === "/health"
      ? reply(health)
      : request.path === "/auth/connect"
        ? reply({ token: "session", expires: Date.now() + 7200000 })
        : reply({ error: "expired" }, 401),
  );
  const client = new NaverClient(false);
  await expect(
    client.publish({
      requestId: "request-123456789",
      title: "test",
      text: "body",
      photos: [],
      visibility: "public",
      remember: false,
    }),
  ).rejects.toBeInstanceOf(ConnectorError);
  expect(calls.filter((c) => c.path === "/naver/jobs")).toHaveLength(1);
});

it("member authentication never adopts a stored guest token", async () => {
  sessionStorage.setItem(
    "mj-naver-guest-session",
    JSON.stringify({ token: "guest", expires: Date.now() + 3600000 }),
  );
  const calls = network((request) => {
    if (request.path === "/health") return reply(health);
    if (request.path === "/api/sns/member-ticket") return reply({ ticket: "verified-ticket" });
    if (request.path === "/auth/connect") {
      expect(request.body).toEqual({ mode: "member", ticket: "verified-ticket" });
      return reply({ token: "member", expires: Date.now() + 7200000 });
    }
    return reply(status);
  });
  await new NaverClient(true).status();
  expect(calls.find((c) => c.path === "/naver/status")?.token).toBe("Bearer member");
  expect(JSON.parse(sessionStorage.getItem("mj-naver-guest-session")!).token).toBe("guest");
});
