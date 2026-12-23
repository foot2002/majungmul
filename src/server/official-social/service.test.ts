// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createOfficialSocialService } from "./service";
import { officialConfig } from "./config";
import { OfficialStore, ignoreDirectorySyncError } from "./store";
import { SocialError, type Tokens } from "./shared";
import { exchangeCode } from "./providers";

const origin = "https://app.example";
const directories: string[] = [];
const pendingTasks: Array<Array<() => Promise<void>>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    pendingTasks.splice(0).flatMap((tasks) => tasks.splice(0).map((task) => task())),
  );
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function fixture(options: { pages?: number; key?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "official-social-"));
  directories.push(root);
  let now = 1_800_000_000_000;
  const config = officialConfig({
    SNS_OFFICIAL_ROOT: root,
    SNS_OAUTH_ORIGIN: origin,
    CHANNEL_CREDENTIAL_KEY: options.key === false ? "" : "test-encryption-key",
    GOOGLE_CLIENT_ID: "google-client",
    GOOGLE_CLIENT_SECRET: "google-secret",
    FACEBOOK_CLIENT_ID: "client",
    FACEBOOK_CLIENT_SECRET: "client-secret",
    THREADS_CLIENT_ID: "client",
    THREADS_CLIENT_SECRET: "client-secret",
  });
  const tasks: Array<() => Promise<void>> = [];
  pendingTasks.push(tasks);
  let published = 0;
  const tokens: Tokens = {
    accessToken: "private-access-token",
    refreshToken: "private-refresh-token",
    expiresAt: now + 86400_000,
    accounts: Array.from({ length: options.pages ?? 1 }, (_, i) => ({
      id: `page-${i + 1}`,
      name: `Page ${i + 1}`,
      accessToken: `private-page-token-${i}`,
    })),
  };
  const deps = {
    config: () => config,
    now: () => now,
    getUser: async (request: Request) =>
      request.headers.get("cookie")?.includes("mj_session=member-a") ? { id: "member-a" }
        : request.headers.get("cookie")?.includes("mj_session=member-b") ? { id: "member-b" } : null,
    providers: {
      authorizationUrl: (_platform: unknown, _config: unknown, state: string) =>
        `${origin}/oauth?state=${state}`,
      exchangeCode: async () => structuredClone(tokens),
      refreshTokens: async (_platform: unknown, _config: unknown, old: Tokens) => old,
      publishOfficial: async () => {
        published++;
        return { id: "published-1", url: "https://facebook.com/published-1" };
      },
    },
    media: {
      stageOfficialMedia: async () => ({ id: "media-1" }),
      resolveOfficialMedia: async () => [],
      removeOfficialMedia: async () => undefined,
    },
    schedule: (task: () => Promise<void>) => tasks.push(task),
  };
  let handler = createOfficialSocialService(deps);
  function request(
    action: string,
    body?: unknown,
    cookie = "",
    extra: Record<string, string> = {},
  ) {
    return handler(
      new Request(`${origin}/api/sns/official?mode=guest&platform=facebook&action=${action}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(body === undefined ? {} : { origin, "content-type": "application/json" }),
          cookie,
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }
  async function connect(cookie = "", returnPath = "/?mode=guest") {
    const response = await request("connect", { returnPath }, cookie);
    const nextCookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
    const data = await response.json();
    return {
      cookie: nextCookie,
      state: data.url ? new URL(data.url).searchParams.get("state")! : "",
      response,
    };
  }
  async function callback(state: string, cookie: string) {
    return handler(
      new Request(
        `${origin}/api/sns/official?callback=facebook&code=official-code&state=${state}`,
        { headers: { cookie } },
      ),
    );
  }
  async function connected(select = true) {
    const login = await connect();
    await callback(login.state, login.cookie);
    if (select) await request("select", { accountId: "page-1" }, login.cookie);
    return login.cookie;
  }
  return {
    root,
    config,
    request,
    connect,
    callback,
    connected,
    tasks,
    adapter: deps.providers,
    tokens,
    published: () => published,
    advance: (ms: number) => {
      now += ms;
    },
    restart: () => {
      handler = createOfficialSocialService(deps);
    },
    handle: (request: Request) => handler(request),
  };
}

describe("official OAuth session and encrypted state", () => {
  it("returns an actionable Facebook failure and logs no OAuth secrets", async () => {
    const f = await fixture();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      f.adapter.exchangeCode = () =>
        exchangeCode("facebook", f.config.providers.facebook!, "private-code", "v", (async () =>
          Response.json(
            {
              error: {
                message: "private-access-token private-code client-secret",
                code: 190,
                error_subcode: 460,
              },
            },
            { status: 400 },
          )) as typeof fetch);
      const login = await f.connect();
      const result = await f.callback(login.state, login.cookie);
      expect(result.headers.get("location")).toContain("sns_error=facebook_code_exchange_failed");
      expect(log.mock.calls).toContainEqual([
        "[official oauth]",
        {
          platform: "facebook",
          stage: "exchange",
          reason: "facebook_code_exchange_failed",
          httpStatus: 400,
          code: 190,
          subcode: 460,
        },
      ]);
      expect(JSON.stringify(log.mock.calls) + result.headers.get("location")).not.toMatch(
        /private-access-token|private-code|client-secret|official-code/,
      );
      expect(await (await f.request("status", undefined, login.cookie)).json()).toMatchObject({
        connected: false,
      });
    } finally {
      log.mockRestore();
    }
  });
  it("does not expose unexpected callback errors in the redirect or diagnostic log", async () => {
    const f = await fixture();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      f.adapter.exchangeCode = async () => {
        throw new Error("private-token private-code");
      };
      const login = await f.connect();
      const result = await f.callback(login.state, login.cookie);
      expect(result.headers.get("location")).toContain("sns_error=connection_failed");
      expect(log.mock.calls).toContainEqual([
        "[official oauth]",
        {
          platform: "facebook",
          stage: "exchange",
          reason: "connection_failed",
        },
      ]);
      expect(JSON.stringify(log.mock.calls) + result.headers.get("location")).not.toContain(
        "private-",
      );
    } finally {
      log.mockRestore();
    }
  });
  it("reports missing encryption configuration without touching disk or crashing", async () => {
    const f = await fixture({ key: false });
    const response = await f.request("status");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      configured: false,
      connected: false,
      accounts: [],
      jobs: [],
    });
  });
  it("requires same-origin POSTs and refuses arbitrary return redirects", async () => {
    const f = await fixture();
    expect(
      (await f.request("connect", { returnPath: "/" }, "", { origin: "https://evil.example" }))
        .status,
    ).toBe(403);
    expect((await f.request("connect", { returnPath: "//evil.example" })).status).toBe(400);
  });
  it("binds one-use state to the browser, persists encrypted tokens, and redacts status", async () => {
    const f = await fixture();
    const login = await f.connect();
    expect(login.response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(login.response.headers.get("set-cookie")).toContain("SameSite=Lax");
    const intruder = await f.connect();
    expect((await f.callback(login.state, intruder.cookie)).headers.get("location")).toContain(
      "sns_error=",
    );
    expect((await f.callback(login.state, login.cookie)).headers.get("location")).toContain(
      "sns_connected=facebook",
    );
    expect((await f.callback(login.state, login.cookie)).headers.get("location")).toContain(
      "sns_error=",
    );
    const status = await (await f.request("status", undefined, login.cookie)).json();
    expect(status).toMatchObject({
      configured: true,
      connected: true,
      accounts: [{ id: "page-1", name: "Page 1" }],
    });
    expect(JSON.stringify(status)).not.toContain("private-");
    expect(await readFile(join(f.root, "state.enc"), "utf8")).not.toContain("private-");
    f.restart();
    expect(await (await f.request("status", undefined, login.cookie)).json()).toMatchObject({
      connected: true,
    });
  });
  it("expires guest tokens after two hours and does not restore them using the old cookie", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    f.advance(2 * 60 * 60 * 1000 + 1);
    expect(await (await f.request("status", undefined, cookie)).json()).toMatchObject({
      connected: false,
    });
    expect(
      (
        await f.request(
          "publish",
          { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] },
          cookie,
        )
      ).status,
    ).toBe(401);
  });
  it("invalidates an outstanding callback on disconnect", async () => {
    const f = await fixture();
    const login = await f.connect();
    await f.request("disconnect", {}, login.cookie);
    expect((await f.callback(login.state, login.cookie)).headers.get("location")).toContain(
      "sns_error=",
    );
    expect(await (await f.request("status", undefined, login.cookie)).json()).toMatchObject({
      connected: false,
    });
  });
  it("binds member callbacks to the login session and ignores caller-posted user IDs", async () => {
    const f = await fixture();
    const response = await f.handle(
      new Request(`${origin}/api/sns/official?mode=member&platform=facebook&action=connect`, {
        method: "POST",
        headers: { origin, "content-type": "application/json", cookie: "mj_session=member-a" },
        body: JSON.stringify({ returnPath: "/", userId: "other-member" }),
      }),
    );
    const state = new URL((await response.json()).url).searchParams.get("state")!;
    expect((await f.callback(state, "")).headers.get("location")).toContain("sns_error=");
    expect(
      (await f.callback(state, "mj_session=member-a-other-session")).headers.get("location"),
    ).toContain("sns_error=");
    expect((await f.callback(state, "mj_session=member-a")).headers.get("location")).toContain(
      "sns_connected=facebook",
    );
    expect(await (await f.request("status")).json()).toMatchObject({ connected: false });
  });
});

describe("durable owner-scoped official publication", () => {
  it("requires explicit Facebook page selection even for a single candidate", async () => {
    const f = await fixture();
    const cookie = await f.connected(false);
    expect(await (await f.request("status", undefined, cookie)).json()).not.toHaveProperty(
      "selectedAccountId",
    );
    expect(
      (
        await f.request(
          "publish",
          { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] },
          cookie,
        )
      ).status,
    ).toBe(409);
  });
  it("requires an authorized Facebook page selection when multiple candidates exist", async () => {
    const f = await fixture({ pages: 2 });
    const cookie = await f.connected(false);
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    expect((await f.request("publish", payload, cookie)).status).toBe(409);
    expect((await f.request("select", { accountId: "unauthorized-page" }, cookie)).status).toBe(
      400,
    );
    expect(await (await f.request("select", { accountId: "page-2" }, cookie)).json()).toMatchObject(
      { selectedAccountId: "page-2" },
    );
    expect((await f.request("publish", payload, cookie)).status).toBe(202);
  });
  it("deduplicates simultaneous submissions, rejects changed content, and returns a real receipt", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    const responses = await Promise.all([
      f.request("publish", payload, cookie),
      f.request("publish", payload, cookie),
    ]);
    const jobs = await Promise.all(responses.map((response) => response.json()));
    expect(jobs[0].id).toBe(jobs[1].id);
    expect(jobs[0].status).toBe("queued");
    expect((await f.request("publish", { ...payload, text: "different" }, cookie)).status).toBe(
      409,
    );
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(f.published()).toBe(1);
    const receipt = await f.handle(
      new Request(
        `${origin}/api/sns/official?mode=guest&platform=facebook&action=job&requestId=${payload.requestId}`,
        { headers: { cookie } },
      ),
    );
    expect(await receipt.json()).toMatchObject({
      status: "done",
      url: "https://facebook.com/published-1",
    });
    const stranger = await f.connected();
    expect(
      (
        await f.handle(
          new Request(
            `${origin}/api/sns/official?mode=guest&platform=facebook&action=job&id=${jobs[0].id}`,
            { headers: { cookie: stranger } },
          ),
        )
      ).status,
    ).toBe(404);
  });
  it("preserves uncertain jobs on restart instead of replaying a publication", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    await f.request("publish", payload, cookie);
    f.restart();
    const response = await f.request("publish", payload, cookie);
    expect(await response.json()).toMatchObject({ status: "uncertain" });
    expect(f.published()).toBe(0);
  });
  it("cancels a queued publication when the connection is removed", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    await f.request("publish", payload, cookie);
    await f.request("disconnect", {}, cookie);
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(f.published()).toBe(0);
    expect(await (await f.request("status", undefined, cookie)).json()).toMatchObject({
      connected: false,
      jobs: [expect.objectContaining({ status: "failed" })],
    });
  });
});

describe("configuration and journal safety", () => {
  it("ignores a directory fsync refusal only on Windows", () => {
    const refused = Object.assign(new Error("fsync"), { code: "EPERM" });
    expect(ignoreDirectorySyncError(refused, "win32")).toBe(true);
    expect(ignoreDirectorySyncError(refused, "linux")).toBe(false);
    expect(ignoreDirectorySyncError(Object.assign(new Error("io"), { code: "EIO" }), "win32")).toBe(false);
  });
  it("uses the configured exact callback URI and rejects insecure public origins", () => {
    const config = officialConfig({
      SNS_OAUTH_ORIGIN: origin,
      CHANNEL_CREDENTIAL_KEY: "key",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    });
    expect(config.providers.youtube?.redirectUri).toBe(
      "https://app.example/api/sns/official?callback=youtube",
    );
    expect(
      officialConfig({
        SNS_OAUTH_ORIGIN: "http://app.example",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
      }).providers.youtube,
    ).toBeUndefined();
    expect(
      officialConfig({
        SNS_OAUTH_ORIGIN: "https://app.example/other",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
      }).providers.youtube,
    ).toBeUndefined();
  });
  it("configures Unified Login only with a valid Instagram configuration ID", () => {
    const env = {
      SNS_OAUTH_ORIGIN: origin,
      CHANNEL_CREDENTIAL_KEY: "key",
      INSTAGRAM_CLIENT_ID: "meta-app",
      INSTAGRAM_CLIENT_SECRET: "meta-secret",
    };
    expect(
      officialConfig({ ...env, INSTAGRAM_CONFIG_ID: " 123456789 " }).providers.instagram,
    ).toMatchObject({ clientId: "meta-app", instagramConfigId: "123456789" });
    expect(
      officialConfig({ ...env, INSTAGRAM_CONFIG_ID: "invalid" }).providers.instagram,
    ).toBeUndefined();
    expect(officialConfig(env).providers.instagram).not.toHaveProperty("instagramConfigId");
  });
  it("does not erase an encrypted journal when a transaction fails or the key changes", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    const before = await readFile(join(f.root, "state.enc"), "utf8");
    const store = new OfficialStore(f.root, f.config.key!);
    await expect(
      store.transaction((state) => {
        state.owners = {};
        throw new Error("transaction aborted");
      }),
    ).rejects.toThrow("transaction aborted");
    expect(await readFile(join(f.root, "state.enc"), "utf8")).toBe(before);
    await expect(
      new OfficialStore(f.root, Buffer.alloc(32, 1)).transaction((state) =>
        Object.keys(state.owners),
      ),
    ).rejects.toThrow();
    expect(await readFile(join(f.root, "state.enc"), "utf8")).toBe(before);
    expect(await (await f.request("status", undefined, cookie)).json()).toMatchObject({
      connected: true,
    });
  });
  it("rejects oversized JSON before creating an OAuth state", async () => {
    const f = await fixture();
    const response = await f.request("connect", {
      returnPath: "/?mode=guest",
      padding: "x".repeat(70_000),
    });
    expect(response.status).toBe(413);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("publication scheduling and deployment guard", () => {
  it("serializes publication work across service instances to bound media memory", async () => {
    const first = await fixture();
    const second = await fixture();
    const a = await first.connected();
    const b = await second.connected();
    const calls: string[] = [];
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    first.adapter.publishOfficial = async () => {
      calls.push("first");
      started();
      await gate;
      return { id: "one", url: "https://facebook.com/one" };
    };
    second.adapter.publishOfficial = async () => {
      calls.push("second");
      return { id: "two", url: "https://facebook.com/two" };
    };
    await first.request(
      "publish",
      { requestId: crypto.randomUUID(), title: "", text: "one", mediaIds: [] },
      a,
    );
    await second.request(
      "publish",
      { requestId: crypto.randomUUID(), title: "", text: "two", mediaIds: [] },
      b,
    );
    const one = first.tasks.shift()!();
    await entered;
    const two = second.tasks.shift()!();
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(calls).toEqual(["first"]);
    } finally {
      release();
      await Promise.all([one, two]);
    }
    expect(calls).toEqual(["first", "second"]);
  });
  it("requires the worker bearer secret for deployment health and counts queued tasks", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    vi.stubEnv("SNS_WORKER_SECRET", "deployment-secret-with-at-least-32-characters");
    const health = (authorization?: string) =>
      f.handle(
        new Request(`${origin}/api/sns/official?action=health`, {
          headers: authorization ? { authorization } : {},
        }),
      );
    expect((await health()).status).toBe(401);
    expect(
      (await health("Bearer " + "é".repeat("deployment-secret-with-at-least-32-characters".length)))
        .status,
    ).toBe(401);
    await f.request(
      "publish",
      { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] },
      cookie,
    );
    expect(
      await (await health("Bearer deployment-secret-with-at-least-32-characters")).json(),
    ).toMatchObject({ ready: true, active: 1 });
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(
      await (await health("Bearer deployment-secret-with-at-least-32-characters")).json(),
    ).toEqual({ ready: true, active: 0 });
    vi.stubEnv("SNS_WORKER_SECRET", "");
    expect((await health()).status).toBe(503);
  });
  it("refreshes Threads tokens before the final day and persists the refreshed private token", async () => {
    const f = await fixture();
    f.tokens.expiresAt += 3 * 86400_000;
    const loginResponse = await f.handle(
      new Request(`${origin}/api/sns/official?mode=guest&platform=threads&action=connect`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ returnPath: "/?mode=guest" }),
      }),
    );
    const cookie = loginResponse.headers.get("set-cookie")!.split(";")[0]!;
    const state = new URL((await loginResponse.json()).url).searchParams.get("state");
    await f.handle(
      new Request(`${origin}/api/sns/official?callback=threads&code=code&state=${state}`, {
        headers: { cookie },
      }),
    );
    f.adapter.refreshTokens = async (_platform, _config, old) => ({
      ...old,
      accessToken: "refreshed-private-token",
      expiresAt: old.expiresAt + 60 * 86400_000,
    });
    let usedToken = "";
    f.adapter.publishOfficial = async (...args: unknown[]) => {
      usedToken = (args[2] as Tokens).accessToken;
      return { id: "one", url: "https://threads.com/one" };
    };
    await f.handle(
      new Request(`${origin}/api/sns/official?mode=guest&platform=threads&action=publish`, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          title: "",
          text: "post",
          mediaIds: [],
        }),
      }),
    );
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(usedToken).toBe("refreshed-private-token");
    expect(await readFile(join(f.root, "state.enc"), "utf8")).not.toContain(
      "refreshed-private-token",
    );
  });
});

describe("late authorization and ambiguous final writes", () => {
  it("does not restore an old connection when its exchange finishes after reconnection", async () => {
    const f = await fixture();
    const login = await f.connect();
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    f.adapter.exchangeCode = async () => {
      started();
      await gate;
      return structuredClone(f.tokens);
    };
    const oldCallback = f.callback(login.state, login.cookie);
    await entered;
    try {
      await f.request("disconnect", {}, login.cookie);
      const next = await f.connect(login.cookie);
      f.adapter.exchangeCode = async () => ({
        ...f.tokens,
        accounts: [{ id: "new-page", name: "New Page", accessToken: "private-new-token" }],
      });
      expect((await f.callback(next.state, next.cookie)).headers.get("location")).toContain(
        "sns_connected=facebook",
      );
    } finally {
      release();
    }
    expect((await oldCallback).headers.get("location")).toContain("sns_error=connection_changed");
    expect(await (await f.request("status", undefined, login.cookie)).json()).toMatchObject({
      accounts: [{ id: "new-page", name: "New Page" }],
    });
  });
  it("never replays a final write whose result is uncertain", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    let writes = 0;
    f.adapter.publishOfficial = async () => {
      writes++;
      throw new SocialError("upstream final write failed", 502, true);
    };
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    await f.request("publish", payload, cookie);
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(await (await f.request("publish", payload, cookie)).json()).toMatchObject({
      status: "uncertain",
    });
    f.restart();
    expect(await (await f.request("publish", payload, cookie)).json()).toMatchObject({
      status: "uncertain",
    });
    expect(writes).toBe(1);
  });
  it("does not call an absent publication ID a completed post", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    f.adapter.publishOfficial = async () => ({ id: "", url: "https://facebook.com/unknown" });
    const payload = { requestId: crypto.randomUUID(), title: "", text: "post", mediaIds: [] };
    await f.request("publish", payload, cookie);
    await Promise.all(f.tasks.splice(0).map((task) => task()));
    expect(await (await f.request("publish", payload, cookie)).json()).toMatchObject({
      status: "uncertain",
    });
  });
  it("rejects expired OAuth state without exchanging credentials", async () => {
    const f = await fixture();
    const login = await f.connect();
    f.advance(11 * 60_000);
    expect((await f.callback(login.state, login.cookie)).headers.get("location")).toContain(
      "sns_error=invalid_state",
    );
    expect(await (await f.request("status", undefined, login.cookie)).json()).toMatchObject({
      connected: false,
    });
  });
  it("rejects media URL injection, unsupported upload types, and oversized declared uploads", async () => {
    const f = await fixture();
    const cookie = await f.connected();
    expect(
      (
        await f.request(
          "publish",
          {
            requestId: crypto.randomUUID(),
            title: "",
            text: "post",
            mediaIds: ["https://internal.invalid/secret"],
          },
          cookie,
        )
      ).status,
    ).toBe(400);
    const upload = (type: string, length: string) =>
      f.handle(
        new Request(`${origin}/api/sns/official?mode=guest&platform=facebook&action=media`, {
          method: "POST",
          headers: { origin, cookie, "content-type": type, "content-length": length },
          body: "x",
        }),
      );
    expect((await upload("text/html", "1")).status).toBe(415);
    expect((await upload("video/mp4", String(100 * 1024 * 1024 + 1))).status).toBe(413);
  });
});

it("keeps two members' YouTube channels, refresh tokens, uploads and disconnects separate", async () => {
  const f = await fixture();
  const call = (member: string, action: string, body?: object, extra = '') => f.handle(new Request(
    `${origin}/api/sns/official?mode=member&platform=youtube&action=${action}${extra}`, {
      method: body ? 'POST' : 'GET', headers: {cookie:`mj_session=${member}`, origin, 'content-type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {}),
    }));
  const callback = (member: string, state: string, error = false) => f.handle(new Request(
    `${origin}/api/sns/official?callback=youtube&state=${state}&${error?'error=access_denied':'code=google-code'}`,
    {headers:{cookie:`mj_session=${member}`}}));
  const start = async (member: string) => {
    const value = await (await call(member, 'connect', {returnPath:'/'})).json();
    return new URL(value.url).searchParams.get('state')!;
  };
  for (const suffix of ['a','b']) {
    const member = `member-${suffix}`;
    const state = await start(member);
    Object.assign(f.tokens, {accessToken:`access-${suffix}`,refreshToken:`refresh-${suffix}`,accounts:[{id:`channel-${suffix}`,name:`채널 ${suffix}`}]});
    expect((await callback(member, state)).headers.get('location')).toContain('sns_connected=youtube');
  }
  f.restart();
  const a = await (await call('member-a','status')).json();
  const b = await (await call('member-b','status')).json();
  expect(a).toMatchObject({connected:true,selectedAccountId:'channel-a',accounts:[{id:'channel-a',name:'채널 a'}]});
  expect(b).toMatchObject({connected:true,selectedAccountId:'channel-b',accounts:[{id:'channel-b',name:'채널 b'}]});
  expect(JSON.stringify([a,b])).not.toMatch(/access-[ab]|refresh-[ab]/);
  const canceled = await start('member-a');
  expect((await callback('member-a', canceled, true)).headers.get('location')).toContain('access_denied');
  expect(await (await call('member-a','status')).json()).toMatchObject({connected:true,selectedAccountId:'channel-a'});
  f.advance(86400_000);
  const refreshed: string[] = [], uploaded: string[] = [];
  f.adapter.refreshTokens = async (_platform, _config, old) => {
    refreshed.push(old.refreshToken!);
    return {...old,accessToken:`renewed-${old.selectedAccountId}`,expiresAt:Date.now()+3600_000};
  };
  f.adapter.publishOfficial = async (...args: unknown[]) => {
    const tokens = args[2] as Tokens;
    uploaded.push(`${tokens.selectedAccountId}:${tokens.accessToken}`);
    return {id:`video-${uploaded.length}`,url:`https://www.youtube.com/watch?v=video-${uploaded.length}`};
  };
  const post = {title:'직접 만든 쇼츠',text:'내 가게 소개',mediaIds:['own-video'],madeForKids:false,alteredContent:true};
  const first = await (await call('member-a','publish',{...post,requestId:'92f68bed-c127-4eac-a4ef-76fb211f2758',userId:'member-b',accountId:'channel-b'})).json();
  await f.tasks.shift()!();
  const second = await (await call('member-b','publish',{...post,requestId:'13e97027-bebe-4fd5-95c4-d29947f071ae'})).json();
  await f.tasks.shift()!();
  expect(refreshed).toEqual(['refresh-a','refresh-b']);
  expect(uploaded).toEqual(['channel-a:renewed-channel-a','channel-b:renewed-channel-b']);
  expect(await (await call('member-a','job',undefined,`&id=${first.id}`)).json()).toMatchObject({status:'done',url:'https://www.youtube.com/watch?v=video-1'});
  expect((await call('member-b','job',undefined,`&id=${first.id}`)).status).toBe(404);
  expect((await call('member-a','job',undefined,`&id=${second.id}`)).status).toBe(404);
  await call('member-a','disconnect',{});
  expect(await (await call('member-a','status')).json()).toMatchObject({connected:false});
  expect(await (await call('member-b','status')).json()).toMatchObject({connected:true,selectedAccountId:'channel-b'});
});

it("issues a popup result bound to the initiating browser and permits status verification only for that attempt", async () => {
  const f = await fixture();
  const start = await f.request("connect", { returnPath: "/?mode=guest", popup: true });
  const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
  const { url, attempt } = await start.json();
  expect(attempt).toMatch(/^[a-f0-9]{64}$/);
  const state = new URL(url).searchParams.get("state")!;
  const response = await f.callback(state, cookie);
  expect(response.headers.get("Content-Type")).toContain("text/html");
  expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  const html = await response.text();
  expect(html).toContain(attempt);
  expect(html).toContain("sns_connected=facebook");
  expect(html).not.toContain(state);
  expect(html).not.toContain("private-access-token");
  const verify = (who: string, verification: string) =>
    f.handle(
      new Request(
        origin +
          "/api/sns/official?mode=guest&platform=facebook&action=status&attempt=" +
          verification,
        { headers: { cookie: who } },
      ),
    );
  expect((await verify("", attempt)).ok).toBe(false);
  expect((await verify(cookie, "b".repeat(64))).ok).toBe(false);
  expect(await (await verify(cookie, attempt)).json()).toMatchObject({ connected: true });
});

it("rejects an editor whose expected member no longer matches the session", async () => {
  const f = await fixture();
  const response = await f.handle(
    new Request(
      origin +
        "/api/sns/official?mode=member&platform=facebook&action=connect&expectedUserId=member-a",
      {
        method: "POST",
        headers: { origin, cookie: "mj_session=member-b", "content-type": "application/json" },
        body: JSON.stringify({ returnPath: "/", popup: true }),
      },
    ),
  );
  expect(response.status).toBe(409);
  expect(await response.json()).not.toHaveProperty("url");
});

it("rejects popup status verification from a replacement login session for the same member", async () => {
  const f = await fixture();
  const endpoint = origin + "/api/sns/official?mode=member&platform=facebook";
  const cookie = "mj_session=member-a";
  const start = await f.handle(
    new Request(endpoint + "&action=connect", {
      method: "POST",
      headers: { origin, cookie, "content-type": "application/json" },
      body: JSON.stringify({ returnPath: "/", popup: true }),
    }),
  );
  const { url, attempt } = await start.json();
  const state = new URL(url).searchParams.get("state")!;
  await f.callback(state, cookie);
  const response = await f.handle(
    new Request(endpoint + "&action=status&attempt=" + attempt, {
      headers: { cookie: "mj_session=member-a-second-session" },
    }),
  );
  expect(response.status).toBe(409);
});

it("does not verify a previous connected page as the outcome of a still-pending or denied replacement login", async () => {
  const f = await fixture();
  const cookie = await f.connected();
  const start = await f.request("connect", { returnPath: "/?mode=guest", popup: true }, cookie);
  const { url, attempt } = await start.json();
  const verify = () =>
    f.handle(
      new Request(
        origin + "/api/sns/official?mode=guest&platform=facebook&action=status&attempt=" + attempt,
        { headers: { cookie } },
      ),
    );
  expect((await verify()).ok).toBe(false);
  const state = new URL(url).searchParams.get("state")!;
  const denied = await f.handle(
    new Request(origin + "/api/sns/official?callback=facebook&error=access_denied&state=" + state, {
      headers: { cookie },
    }),
  );
  expect(await denied.text()).toContain("access_denied");
  expect((await verify()).ok).toBe(false);
  expect(await (await f.request("status", undefined, cookie)).json()).toMatchObject({
    connected: true,
  });
});

it("withholds the popup result identifier from a callback whose initiating browser session does not match", async () => {
  const f = await fixture();
  const start = await f.request("connect", { returnPath: "/?mode=guest", popup: true });
  const { url, attempt } = await start.json();
  const state = new URL(url).searchParams.get("state")!;
  const wrong = await f.callback(state, "");
  expect(await wrong.text()).not.toContain(attempt);
  expect(wrong.headers.get("location")).toContain("sns_error=session_mismatch");
});
