import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getUserFromRequest } from "./auth";
import { handleRemoteNaver } from "./sns-remote";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getUserFromRequest: vi.fn(),
}));
const origin = "https://16.208.56.91:8443";
function request(query: Record<string, string>, method = "GET", cookie = "", headers = {}) {
  return new Request(
    `http://16.208.56.91:8443/api/sns/naver?${new URLSearchParams({ mode: "guest", ...query })}`,
    {
      method,
      headers: {
        Origin: origin,
        "X-Forwarded-Proto": "https",
        Cookie: cookie,
        "Content-Type": "application/json",
        ...headers,
      },
      ...(method === "POST" ? { body: "{}" } : {}),
    },
  );
}
async function connect() {
  const response = await handleRemoteNaver(request({ op: "connect" }, "POST"));
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!;
}
beforeEach(() => {
  vi.stubEnv("SNS_WORKER_SECRET", "a".repeat(64));
  vi.stubEnv("SNS_WORKER_URL", "http://127.0.0.1:43128");
  vi.mocked(getUserFromRequest).mockResolvedValue({
    id: "member-id",
    email: "member@example.com",
    name: "member",
    grade: "member",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ saved: false, jobs: [] }))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("uses a secure signed guest cookie and never adopts an existing member login in guest mode", async () => {
  const cookie = await connect();
  expect(cookie).toContain("HttpOnly; SameSite=Strict");
  expect(cookie).toContain("Secure");
  expect((await handleRemoteNaver(request({ path: "/naver/status" }, "GET", cookie))).status).toBe(
    200,
  );
  expect(getUserFromRequest).not.toHaveBeenCalled();
  const [target, options] = vi.mocked(fetch).mock.calls[0]!;
  expect(target).toBe("http://127.0.0.1:43128/naver/status");
  expect(new Headers(options!.headers).get("X-SNS-Member")).toBe("0");
  expect(new Headers(options!.headers).get("X-SNS-Owner")).toMatch(/^[a-f0-9]{64}$/);
});
it("rejects missing, forged and expired guest capabilities before contacting the worker", async () => {
  const cookie = await connect();
  for (const value of ["", cookie.replace(/mj_sns_guest=./, "mj_sns_guest=z")])
    expect((await handleRemoteNaver(request({ path: "/naver/status" }, "GET", value))).status).toBe(
      401,
    );
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3 * 3600000);
  expect((await handleRemoteNaver(request({ path: "/naver/status" }, "GET", cookie))).status).toBe(
    401,
  );
  expect(fetch).not.toHaveBeenCalled();
});
it("rejects cross-origin writes and SSRF/path injection", async () => {
  const cookie = await connect();
  expect(
    (
      await handleRemoteNaver(
        request({ op: "connect" }, "POST", cookie, { Origin: "https://evil.example" }),
      )
    ).status,
  ).toBe(403);
  for (const path of [
    "http://169.254.169.254/",
    "/health",
    "/naver/jobs/../../health",
    "/naver/status?owner=other",
  ])
    expect((await handleRemoteNaver(request({ path }, "GET", cookie))).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
it("isolates guests and verifies the member on every request", async () => {
  const a = await connect(),
    b = await connect();
  await handleRemoteNaver(request({ path: "/naver/status" }, "GET", a));
  await handleRemoteNaver(request({ path: "/naver/status" }, "GET", b));
  await handleRemoteNaver(request({ path: "/naver/status", mode: "member" }, "GET", a));
  const owners = vi
    .mocked(fetch)
    .mock.calls.map(([, init]) => new Headers(init!.headers).get("X-SNS-Owner"));
  expect(new Set(owners).size).toBe(3);
  vi.mocked(getUserFromRequest).mockResolvedValue(null);
  expect(
    (await handleRemoteNaver(request({ path: "/naver/status", mode: "member" }, "GET", a))).status,
  ).toBe(401);
});
it("does not expose secret worker errors or accept a non-loopback configured worker", async () => {
  const cookie = await connect();
  vi.mocked(fetch).mockRejectedValue(new Error("secret password"));
  const response = await handleRemoteNaver(request({ path: "/naver/status" }, "GET", cookie));
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("secret password");
  vi.stubEnv("SNS_WORKER_URL", "http://external.example");
  expect(await (await handleRemoteNaver(request({ op: "config" }))).json()).toEqual({
    enabled: false,
  });
});

it("social guest cookie scopes all four channel paths and does not authorize unrelated worker routes", async () => {
  const { handleRemoteSocial } = await import("./sns-remote");
  const response = await handleRemoteSocial(request({ op: "connect" }, "POST"));
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toContain("mj_sns_social_guest=");
  expect(cookie).toContain("Path=/api/sns/social;");
  for (const platform of ["instagram", "threads", "facebook", "youtube"]) {
    expect(
      (await handleRemoteSocial(request({ path: `/sns/${platform}/status` }, "GET", cookie)))
        .status,
    ).toBe(200);
    expect(
      (
        await handleRemoteSocial(
          request({ path: `/sns/${platform}/jobs/job-1/input` }, "POST", cookie),
        )
      ).status,
    ).toBe(200);
  }
  for (const path of [
    "/naver/status",
    "/sns/daangn/status",
    "/sns/instagram/../../health",
    "https://evil.test",
    "/sns/instagram/jobs/id/screen?owner=other",
  ]) {
    expect((await handleRemoteSocial(request({ path }, "GET", cookie))).status).toBe(404);
  }
  expect(
    (await handleRemoteSocial(request({ path: "/sns/instagram/status" }, "GET", await connect())))
      .status,
  ).toBe(401);
});
it("social uploads stream video with ownership, reject unsupported types and oversize before forwarding", async () => {
  const { handleRemoteSocial } = await import("./sns-remote");
  const cookie = (await handleRemoteSocial(request({ op: "connect" }, "POST"))).headers.get(
    "set-cookie",
  )!;
  const video = new Uint8Array([0, 1, 2, 3]);
  vi.mocked(fetch).mockImplementationOnce(async (_url, init) => {
    expect(init?.body).toBeInstanceOf(ReadableStream);
    expect(new Headers(init?.headers).get("X-SNS-Owner")).toMatch(/^[a-f0-9]{64}$/);
    expect(new Uint8Array(await new Response(init?.body).arrayBuffer())).toEqual(video);
    return new Response(JSON.stringify({ id: "media" }), { status: 201 });
  });
  const upload = (headers = {}) =>
    new Request(`${origin}/api/sns/social?mode=guest&path=%2Fsns%2Fyoutube%2Fmedia`, {
      method: "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "video/mp4", ...headers },
      body: video,
    });
  expect((await handleRemoteSocial(upload())).status).toBe(201);
  expect(
    (await handleRemoteSocial(upload({ "Content-Length": String(101 * 1024 * 1024) }))).status,
  ).toBe(413);
  expect((await handleRemoteSocial(upload({ "Content-Type": "text/html" }))).status).toBe(415);
  expect((await handleRemoteSocial(upload({ Origin: "https://evil.test" }))).status).toBe(403);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("forwards only authenticated POSTs for Naver connections with the signed session expiry", async () => {
  const cookie = await connect();
  const path = "/naver/connections";
  expect((await handleRemoteNaver(request({ path }, "GET", cookie))).status).toBe(404);
  expect((await handleRemoteNaver(request({ path }, "POST"))).status).toBe(401);
  expect((await handleRemoteNaver(request({ path }, "POST", cookie))).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [target, init] = vi.mocked(fetch).mock.calls[0]!;
  expect(target).toBe("http://127.0.0.1:43128/naver/connections");
  expect(new Headers(init!.headers).get("X-SNS-Expires")).toBe(cookie.split(".")[1]);
});


it("rejects a stale member tab before accessing another member's worker profile", async () => {
  for(const [method,path] of [["GET","/naver/status"],["POST","/naver/connections"],["POST","/naver/jobs"],["DELETE","/naver/account"]]) {
    const response=await handleRemoteNaver(request({mode:"member",path:path!,expectedUserId:"previous-member"},method!));
    expect(response.status).toBe(409);
  }
  expect(fetch).not.toHaveBeenCalled();
});
