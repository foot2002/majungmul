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
  await expect(new NaverClient(false, false).status()).resolves.toEqual(status);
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
  const client = new NaverClient(false, false);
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
  const client = new NaverClient(false, false);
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
  const client = new NaverClient(false, false);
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
  const client = new NaverClient(false, false);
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
  await new NaverClient(true, false).status();
  expect(calls.find((c) => c.path === "/naver/status")?.token).toBe("Bearer member");
  expect(JSON.parse(sessionStorage.getItem("mj-naver-guest-session")!).token).toBe("guest");
});

it("server transport uses same-origin cookies and never contacts the PC connector", async () => {
  const calls: { url: URL; init: RequestInit | undefined }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (raw: string, init?: RequestInit) => {
      const url = new URL(raw, window.location.origin);
      calls.push({ url, init });
      if (url.searchParams.get("op") === "config") return reply({ enabled: true });
      if (url.searchParams.get("op") === "connect")
        return reply({ ok: true, expires: Date.now() + 7200000 });
      return reply(status);
    }),
  );
  const client = new NaverClient(false);
  await client.status();
  expect(client.isRemote).toBe(true);
  expect(
    calls.every(
      (c) => c.url.pathname === "/api/sns/naver" && c.init?.credentials === "same-origin",
    ),
  ).toBe(true);
  expect(calls.every((c) => !new Headers(c.init?.headers).has("Authorization"))).toBe(true);
  expect(calls.at(-1)!.url.searchParams.get("path")).toBe("/naver/status");
  expect(calls.every((c) => c.url.searchParams.get("mode") === "guest")).toBe(true);
});

it("server publish network failure is never replayed or switched to the PC", async () => {
  let posts = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (raw: string) => {
      const url = new URL(raw, window.location.origin);
      expect(url.pathname).toBe("/api/sns/naver");
      if (url.searchParams.get("op") === "config") return reply({ enabled: true });
      if (url.searchParams.get("op") === "connect") return reply({ expires: Date.now() + 7200000 });
      posts++;
      throw new Error("connection lost");
    }),
  );
  await expect(
    new NaverClient(true).publish({
      requestId: "request-123456789",
      title: "title",
      text: "text",
      photos: [],
      visibility: "public",
      remember: true,
    }),
  ).rejects.toThrow("서버의 네이버");
  expect(posts).toBe(1);
});

it("submits credentials only to the account connection and never replays a lost response", async () => {
  const input = {
    requestId: "connect-1234567890",
    credentials: { username: "tester", password: "fixture-password" },
  };
  const calls = network(({ path }) => {
    if (path === "/health") return reply(health);
    if (path === "/auth/connect") return reply({ token: "guest", expires: Date.now() + 7200000 });
    if (path === "/naver/connections") throw new Error("lost");
    return reply({ kind: "connect", requestId: input.requestId, status: "done" });
  });
  const client = new NaverClient(false, false);
  await expect(client.connectAccount(input)).rejects.toBeInstanceOf(ConnectorError);
  await expect(client.lookup(input.requestId)).resolves.toMatchObject({ kind: "connect" });
  expect(calls.filter((c) => c.method === "POST" && c.path.startsWith("/naver/"))).toEqual([
    { path: "/naver/connections", method: "POST", token: "Bearer guest", body: input },
  ]);
  expect(JSON.stringify(sessionStorage)).not.toContain(input.credentials.password);
});


it("binds every scoped member request to the initiating member even after transport setup", async () => {
  const requests: URL[]=[];
  vi.stubGlobal("fetch",vi.fn(async (url:string)=>{
    const parsed=new URL(url,location.origin); requests.push(parsed);
    return reply(parsed.searchParams.get("op")==="config"?{enabled:true}:parsed.searchParams.get("op")==="connect"?{expires:Date.now()+7200000}:status);
  }));
  const client=new NaverClient(true,true,"/api/sns/naver",true,"initiating-member");
  await client.status(); await client.connectAccount({requestId:"manual-connect-12345"}); await client.forget();
  expect(requests.length).toBeGreaterThanOrEqual(5);
  for(const url of requests) expect(url.searchParams.get("expectedUserId")).toBe("initiating-member");
});

it("shares remote ticket preparation between simultaneous list and panel reads scoped to the initiating member", async () => {
  const connected: (string | null)[] = [];
  let statuses = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    const params = new URL(path, location.origin).searchParams;
    if (params.get("op") === "config") return reply({ enabled: true });
    if (params.get("op") === "connect") {
      connected.push(params.get("expectedUserId"));
      await new Promise((resolve) => setTimeout(resolve, 10));
      return reply({ expires: Date.now() + 7200000 });
    }
    statuses++;
    return reply(status);
  });
  const client = (id: string) => new NaverClient(true, true, "/api/sns/naver", true, id);
  await Promise.all([client("a").status(), client("a").status(), client("b").status()]);
  expect(connected.sort()).toEqual(["a", "b"]);
  expect(statuses).toBe(3);
});

it("coalesces the entire remote handshake when the list and panel would receive their config responses at different times", async () => {
  let configs = 0,
    tickets = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    const params = new URL(path, location.origin).searchParams;
    if (params.get("op") === "config") {
      if (++configs === 2) await new Promise((resolve) => setTimeout(resolve, 15));
      return reply({ enabled: true });
    }
    if (params.get("op") === "connect") {
      tickets++;
      return reply({ expires: Date.now() + 7200000 });
    }
    return reply(status);
  });
  const create = () => new NaverClient(false, true, "/api/sns/naver", true);
  await Promise.all([create().status(), create().status()]);
  expect(tickets).toBe(1);
});
