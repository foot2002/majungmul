// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { authorizationUrl, exchangeCode, refreshTokens, publishOfficial } from "./providers";
import {
  SocialError,
  type Platform,
  type ProviderConfig,
  type Tokens,
  type PublishInput,
} from "./shared";

const config: ProviderConfig = {
  clientId: "app-id",
  clientSecret: "app-secret",
  redirectUri: "https://example.com/callback",
  graphVersion: "v27.0",
};
const scopes = {
  instagram: ["instagram_business_basic", "instagram_business_content_publish"],
  threads: ["threads_basic", "threads_content_publish"],
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  youtube: [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
  ],
};
type Call = { url: URL; init: RequestInit; body: URLSearchParams };
function fixture(...responses: (unknown | Response | Error)[]) {
  const calls: Call[] = [];
  const fetcher = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({
      url: new URL(String(url)),
      init,
      body: new URLSearchParams(
        typeof init.body === "string"
          ? init.body
          : init.body instanceof URLSearchParams
            ? init.body
            : "",
      ),
    });
    if (!responses.length) throw new Error("Unexpected provider request");
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response instanceof Response ? response : Response.json(response);
  }) as typeof fetch;
  return { fetcher, calls };
}
const tokens = (extras: Partial<Tokens> = {}): Tokens => ({
  accessToken: "user-token",
  expiresAt: Date.now() + 3_600_000,
  accounts: [{ id: "account", name: "Cafe" }],
  selectedAccountId: "account",
  ...extras,
});
const image = (n = 1) => ({
  url: `https://private.s3.ap-northeast-2.amazonaws.com/image${n}?X-Amz-Signature=opaque`,
  mimeType: "image/jpeg",
});
const video = {
  url: "https://private.s3.ap-northeast-2.amazonaws.com/video?X-Amz-Signature=opaque",
  mimeType: "video/mp4",
  bytes: new Uint8Array([0, 1, 2, 3]),
};
const input = (media: PublishInput["media"] = []): PublishInput => ({
  title: "Cafe news",
  text: "Fresh coffee",
  media,
});
afterEach(() => vi.useRealTimers());

describe("Instagram Unified Login", () => {
  const unified = { ...config, instagramConfigId: "123456789" };
  const debug = (extra = {}) => ({
    data: {
      app_id: config.clientId,
      is_valid: true,
      expires_at: 0,
      scopes: ["instagram_basic", "instagram_content_publish"],
      ...extra,
    },
  });
  const business = { client_business_id: "client-business", id: "system-user" };
  const accounts = { data: [{ id: "ig-account", username: "my-shop" }] };

  it("uses the Meta app configuration and session-bound state, without legacy scopes", () => {
    const target = new URL(authorizationUrl("instagram", unified, "state", "verifier"));
    expect(target.origin + target.pathname).toBe("https://www.facebook.com/dialog/oauth");
    expect(target.searchParams.get("client_id")).toBe(config.clientId);
    expect(target.searchParams.get("config_id")).toBe(unified.instagramConfigId);
    expect(target.searchParams.get("state")).toBe("state");
    expect(target.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(target.searchParams.get("response_type")).toBe("code");
    expect(target.searchParams.get("prompt")).toBe("login");
    expect(target.searchParams.has("scope")).toBe(false);
    expect(target.searchParams.has("force_reauth")).toBe(false);
    expect(target.href).not.toContain(config.clientSecret);
  });

  it("exchanges a BISU token and resolves the assigned Instagram account, not /me", async () => {
    const f = fixture({ access_token: "bisu-token" }, debug(), business, accounts);
    const result = await exchangeCode("instagram", unified, "code", "v", f.fetcher);
    expect(result).toMatchObject({
      accessToken: "bisu-token",
      instagramLogin: "unified",
      clientBusinessId: "client-business",
      selectedAccountId: "ig-account",
      accounts: [{ id: "ig-account", name: "my-shop" }],
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    expect(f.calls.every((call) => call.url.hostname === "graph.facebook.com")).toBe(true);
    expect(f.calls[0]?.url.pathname).toBe("/v27.0/oauth/access_token");
    expect(f.calls[0]?.url.searchParams.get("code")).toBe("code");
    expect(f.calls[0]?.url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(new Headers(f.calls[1]?.init.headers).get("Authorization")).toBe(
      "Bearer app-id|app-secret",
    );
    expect(f.calls[3]?.url.pathname).toBe("/v27.0/me/assigned_instagram_accounts");
  });

  it("requires selection for multiple accounts and follows only trusted cursor requests", async () => {
    const f = fixture(
      { access_token: "bisu" },
      debug(),
      business,
      { ...accounts, paging: { next: "https://untrusted.example", cursors: { after: "cursor" } } },
      { data: [{ id: "second", username: "second-shop" }] },
    );
    const result = await exchangeCode("instagram", unified, "code", "v", f.fetcher);
    expect(result.accounts).toHaveLength(2);
    expect(result.selectedAccountId).toBeUndefined();
    expect(f.calls[4]?.url.hostname).toBe("graph.facebook.com");
    expect(f.calls[4]?.url.searchParams.get("after")).toBe("cursor");
  });

  it.each([
    { is_valid: false },
    { app_id: "different-app" },
    { scopes: ["instagram_basic"] },
    { expires_at: undefined },
    { expires_at: null },
    { expires_at: -1 },
    { expires_at: 1 },
  ])("rejects invalid or unauthorized token metadata: %j", async (metadata) => {
    const f = fixture({ access_token: "bisu" }, debug(metadata));
    await expect(exchangeCode("instagram", unified, "code", "v", f.fetcher)).rejects.toBeInstanceOf(
      SocialError,
    );
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1]?.url.pathname).toBe("/v27.0/debug_token");
  });

  it("uses the earliest token or data access expiry", async () => {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const f = fixture(
      { access_token: "bisu" },
      debug({ expires_at: expiry + 3600, data_access_expires_at: expiry }),
      business,
      accounts,
    );
    expect((await exchangeCode("instagram", unified, "code", "v", f.fetcher)).expiresAt).toBe(
      expiry * 1000,
    );
  });

  it("rejects a connection with no assigned Instagram accounts", async () => {
    const f = fixture({ access_token: "bisu" }, debug(), business, { data: [] });
    await expect(exchangeCode("instagram", unified, "code", "v", f.fetcher)).rejects.toMatchObject({
      status: 403,
    });
    expect(f.calls).toHaveLength(4);
  });

  it("does not send BISU tokens to the legacy token refresh endpoint", async () => {
    const f = fixture();
    const connected = tokens({ instagramLogin: "unified" });
    expect(await refreshTokens("instagram", unified, connected, f.fetcher)).toEqual(connected);
    expect(f.calls).toHaveLength(0);
    await expect(
      refreshTokens("instagram", unified, { ...connected, expiresAt: 1 }, f.fetcher),
    ).rejects.toMatchObject({ status: 401 });
  });

  it.each([true, false])(
    "requires reconnection when the configured Instagram login mode changes: %s",
    async (wasUnified) => {
      const f = fixture();
      const connected = tokens(wasUnified ? { instagramLogin: "unified" } : {});
      const settings = wasUnified ? config : unified;
      await expect(
        refreshTokens("instagram", settings, connected, f.fetcher),
      ).rejects.toMatchObject({ status: 401 });
      await expect(
        publishOfficial("instagram", settings, connected, input([image()]), f.fetcher),
      ).rejects.toMatchObject({ status: 401 });
      expect(f.calls).toHaveLength(0);
    },
  );

  it("publishes to the selected Instagram account on Facebook Graph", async () => {
    const f = fixture(
      { id: "container" },
      { status_code: "FINISHED" },
      { id: "media" },
      { permalink: "https://www.instagram.com/p/media/" },
    );
    const result = await publishOfficial(
      "instagram",
      unified,
      tokens({ instagramLogin: "unified" }),
      input([image()]),
      f.fetcher,
    );
    expect(result.url).toBe("https://www.instagram.com/p/media/");
    expect(f.calls.every((call) => call.url.hostname === "graph.facebook.com")).toBe(true);
    expect(f.calls[0]?.url.pathname).toBe("/v27.0/account/media");
  });
});

describe("official authorization", () => {
  it.each(["instagram", "threads", "facebook", "youtube"] as const)(
    "requests required %s scopes with state and callback",
    (platform) => {
      const url = new URL(authorizationUrl(platform, config, "single-use-state", "verifier"));
      expect(url.searchParams.get("state")).toBe("single-use-state");
      expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
      expect(url.searchParams.get("client_id")).toBe(config.clientId);
      expect(url.searchParams.get("scope")?.split(/[ ,]+/)).toEqual(scopes[platform]);
      expect(url.href).not.toContain(config.clientSecret);
    },
  );
  it("uses current Threads host and Google PKCE with offline consent", () => {
    expect(new URL(authorizationUrl("threads", config, "s", "v")).host).toBe("threads.com");
    const url = new URL(authorizationUrl("youtube", config, "s", "verifier"));
    expect(url.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update("verifier").digest("base64url"),
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toContain("consent");
  });
  it("requests Instagram reauthentication with the documented business-login parameter", () => {
    const url = new URL(authorizationUrl("instagram", config, "state", "verifier"));
    expect(url.searchParams.get("force_reauth")).toBe("true");
  });
  it("exchanges wrapped Instagram business login and uses the professional user_id", async () => {
    const f = fixture(
      {
        data: [
          { access_token: "short", user_id: "app-scoped", permissions: scopes.instagram.join(",") },
        ],
      },
      { access_token: "long", expires_in: 5_184_000 },
      { user_id: "professional-id", username: "cafe", account_type: "BUSINESS" },
    );
    const result = await exchangeCode("instagram", config, "code", "v", f.fetcher);
    expect(result.accessToken).toBe("long");
    expect(result.accounts).toEqual([{ id: "professional-id", name: "cafe" }]);
    expect(result.selectedAccountId).toBe("professional-id");
    expect(f.calls[0]?.url.href).toBe("https://api.instagram.com/oauth/access_token");
    expect(f.calls[0]?.body.get("code")).toBe("code");
    expect(f.calls[1]?.url.searchParams.get("grant_type")).toBe("ig_exchange_token");
  });
  it("rejects missing publish permission before accepting an Instagram connection", async () => {
    const f = fixture({ access_token: "short", permissions: "instagram_business_basic" });
    await expect(exchangeCode("instagram", config, "code", "v", f.fetcher)).rejects.toMatchObject({
      status: 403,
    });
    expect(f.calls).toHaveLength(1);
  });
  it("checks Threads scopes through app-token debug and validates the account", async () => {
    const f = fixture(
      { access_token: "short", user_id: "account" },
      { access_token: "long", expires_in: 5_184_000 },
      { data: { is_valid: true, user_id: "account", scopes: scopes.threads } },
      { id: "account", username: "cafe" },
    );
    expect((await exchangeCode("threads", config, "code", "v", f.fetcher)).selectedAccountId).toBe(
      "account",
    );
    expect(f.calls[2]?.url.pathname).toBe("/v1.0/debug_token");
    expect(new Headers(f.calls[2]?.init.headers).get("authorization")).toBe(
      "Bearer TH|app-id|app-secret",
    );
  });
  it("keeps Facebook pages unselected and excludes pages without CREATE_CONTENT", async () => {
    const f = fixture(
      { access_token: "short", expires_in: 3600 },
      { access_token: "long", expires_in: 5_184_000 },
      { data: scopes.facebook.map((permission) => ({ permission, status: "granted" })) },
      {
        data: [
          { id: "a", name: "Cafe", access_token: "page-a", tasks: ["CREATE_CONTENT"] },
          { id: "b", name: "Read only", access_token: "page-b", tasks: ["ANALYZE"] },
        ],
      },
    );
    const result = await exchangeCode("facebook", config, "code", "v", f.fetcher);
    expect(result.selectedAccountId).toBeUndefined();
    expect(result.accounts).toEqual([{ id: "a", name: "Cafe", accessToken: "page-a" }]);
    expect(f.calls[3]?.url.pathname).toBe("/v27.0/me/accounts");
  });
  it.each([
    {
      reason: "facebook_permissions_missing",
      permissions: [{ permission: "pages_show_list", status: "granted" }],
      pages: [],
    },
    {
      reason: "facebook_no_pages",
      permissions: scopes.facebook.map((permission) => ({ permission, status: "granted" })),
      pages: [{ id: "a", name: "Read only", access_token: "private-page", tasks: ["ANALYZE"] }],
    },
  ])("distinguishes $reason after Facebook approval", async ({ reason, permissions, pages }) => {
    const f = fixture(
      { access_token: "private-short", expires_in: 3600 },
      { access_token: "private-long", expires_in: 5_184_000 },
      { data: permissions },
      { data: pages },
    );
    await expect(
      exchangeCode("facebook", config, "private-code", "v", f.fetcher),
    ).rejects.toMatchObject({ reason });
  });
  it("retains only numeric provider diagnostics when Facebook rejects an authorization code", async () => {
    const f = fixture(
      Response.json(
        {
          error: {
            message: "secret-token secret-code secret-app-key",
            type: "OAuthException",
            code: 190,
            error_subcode: 460,
            fbtrace_id: "private-trace",
          },
        },
        { status: 400 },
      ),
    );
    const error = await exchangeCode("facebook", config, "private-code", "v", f.fetcher).catch(
      (e) => e,
    );
    expect(error).toMatchObject({
      reason: "facebook_code_exchange_failed",
      providerFailure: { httpStatus: 400, code: 190, subcode: 460 },
    });
    expect(JSON.stringify(error) + String(error)).not.toMatch(/secret-|private-trace|private-code/);
  });
  it("attributes a missing short token to code exchange before attempting extension", async () => {
    const f = fixture({ expires_in: 3600 });
    await expect(exchangeCode("facebook", config, "code", "v", f.fetcher)).rejects.toMatchObject({
      reason: "facebook_code_exchange_failed",
    });
    expect(f.calls).toHaveLength(1);
  });
  it("reports a failed page lookup separately from an empty authorized page list", async () => {
    const f = fixture(
      { access_token: "short" },
      { access_token: "long", expires_in: 5_184_000 },
      { data: scopes.facebook.map((permission) => ({ permission, status: "granted" })) },
      Response.json({ error: { code: 10, message: "private provider body" } }, { status: 403 }),
    );
    await expect(exchangeCode("facebook", config, "code", "v", f.fetcher)).rejects.toMatchObject({
      reason: "facebook_pages_check_failed",
      providerFailure: { httpStatus: 403, code: 10 },
    });
  });
  it("validates YouTube scopes and resolves the token-bound channel", async () => {
    const f = fixture(
      {
        access_token: "google",
        refresh_token: "refresh",
        expires_in: 3600,
        scope: scopes.youtube.join(" "),
      },
      { items: [{ id: "channel", snippet: { title: "Cafe channel" } }] },
    );
    const result = await exchangeCode("youtube", config, "code", "pkce-verifier", f.fetcher);
    expect(result.refreshToken).toBe("refresh");
    expect(result.selectedAccountId).toBe("channel");
    expect(f.calls[0]?.body.get("code_verifier")).toBe("pkce-verifier");
    expect(f.calls[1]?.url.searchParams.get("mine")).toBe("true");
  });
  it.each(["instagram", "threads"] as const)("refreshes %s long-lived tokens", async (platform) => {
    const f = fixture({ access_token: "renewed", expires_in: 5_184_000 });
    const result = await refreshTokens(platform, config, tokens(), f.fetcher);
    expect(result.accessToken).toBe("renewed");
    expect(result.selectedAccountId).toBe("account");
    expect(f.calls[0]?.url.searchParams.get("grant_type")).toBe(
      platform === "instagram" ? "ig_refresh_token" : "th_refresh_token",
    );
  });
  it("retains Google refresh token if the refresh response does not rotate it", async () => {
    const f = fixture({ access_token: "renewed", expires_in: 3600 });
    const result = await refreshTokens(
      "youtube",
      config,
      tokens({ refreshToken: "refresh", expiresAt: 1 }),
      f.fetcher,
    );
    expect(result.refreshToken).toBe("refresh");
    expect(f.calls[0]?.body.get("grant_type")).toBe("refresh_token");
  });
  it.each(["facebook", "instagram", "threads"] as const)(
    "requires reconnection for expired %s tokens",
    async (platform) => {
      const f = fixture();
      await expect(
        refreshTokens(platform, config, tokens({ expiresAt: 1 }), f.fetcher),
      ).rejects.toMatchObject({ status: 401 });
      expect(f.calls).toHaveLength(0);
    },
  );
});

describe("official publication", () => {
  it.each([
    ["threads", "a".repeat(501)],
    ["threads", "😀".repeat(126)],
    ["instagram", "a".repeat(2201)],
  ] as const)("rejects oversized %s text before creating containers", async (platform, text) => {
    const f = fixture();
    await expect(
      publishOfficial(platform, config, tokens(), { ...input([image()]), text }, f.fetcher),
    ).rejects.toMatchObject({ status: 400, uncertain: false });
    expect(f.calls).toHaveLength(0);
  });
  it("rejects non-JPEG Instagram images before provider requests", async () => {
    const f = fixture();
    await expect(
      publishOfficial(
        "instagram",
        config,
        tokens(),
        input([{ ...image(), mimeType: "image/png" }]),
        f.fetcher,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.calls).toHaveLength(0);
  });
  it("publishes an Instagram image only after its container is ready", async () => {
    const f = fixture(
      { id: "container" },
      { status_code: "FINISHED" },
      { id: "post" },
      { permalink: "https://www.instagram.com/p/shortcode/" },
    );
    expect(
      await publishOfficial("instagram", config, tokens(), input([image()]), f.fetcher),
    ).toEqual({ id: "post", url: "https://www.instagram.com/p/shortcode/" });
    expect(f.calls[0]?.body.get("image_url")).toBe(image().url);
    expect(f.calls[1]?.url.searchParams.get("fields")).toBe("status_code");
    expect(f.calls[2]?.url.pathname).toBe("/v27.0/account/media_publish");
    expect(f.calls[2]?.body.get("creation_id")).toBe("container");
    expect(f.calls.every((call) => call.url.hostname === "graph.instagram.com")).toBe(true);
  });
  it("creates Instagram carousel children, then publishes the parent container", async () => {
    const f = fixture(
      { id: "child1" },
      { status_code: "FINISHED" },
      { id: "child2" },
      { status_code: "FINISHED" },
      { id: "parent" },
      { status_code: "FINISHED" },
      { id: "post" },
      { permalink: "https://www.instagram.com/p/carousel/" },
    );
    await publishOfficial("instagram", config, tokens(), input([image(1), image(2)]), f.fetcher);
    expect(f.calls[0]?.body.get("is_carousel_item")).toBe("true");
    expect(f.calls[4]?.body.get("media_type")).toBe("CAROUSEL");
    expect(f.calls[4]?.body.get("children")).toBe("child1,child2");
    expect(f.calls[4]?.body.get("caption")).toBe("Fresh coffee");
  });
  it("waits for a reel to finish processing without republishing", async () => {
    vi.useFakeTimers();
    const f = fixture(
      { id: "reel" },
      { status_code: "IN_PROGRESS" },
      { status_code: "FINISHED" },
      { id: "post" },
      { permalink: "https://www.instagram.com/reel/abc/" },
    );
    const pending = publishOfficial("instagram", config, tokens(), input([video]), f.fetcher);
    const [result] = await Promise.all([pending, vi.runAllTimersAsync()]);
    expect(result.id).toBe("post");
    expect(f.calls[0]?.body.get("media_type")).toBe("REELS");
    expect(f.calls.filter((call) => call.url.pathname.endsWith("/media_publish"))).toHaveLength(1);
  });
  it.each(["TEXT", "IMAGE", "VIDEO"] as const)(
    "publishes a Threads %s through the two-step endpoint",
    async (type) => {
      const f = fixture(
        { id: "container" },
        { status: "FINISHED" },
        { id: "post" },
        { permalink: "https://www.threads.com/@cafe/post/shortcode" },
      );
      const media = type === "TEXT" ? [] : type === "IMAGE" ? [image()] : [video];
      expect((await publishOfficial("threads", config, tokens(), input(media), f.fetcher)).id).toBe(
        "post",
      );
      expect(f.calls[0]?.body.get("media_type")).toBe(type);
      expect(f.calls[1]?.url.searchParams.get("fields")).toBe("status");
      expect(f.calls[2]?.url.pathname).toBe("/v1.0/account/threads_publish");
    },
  );
  it("supports mixed-image/video Threads carousels", async () => {
    const f = fixture(
      { id: "image" },
      { status: "FINISHED" },
      { id: "video" },
      { status: "FINISHED" },
      { id: "parent" },
      { status: "FINISHED" },
      { id: "post" },
      { permalink: "https://www.threads.com/@cafe/post/abc" },
    );
    await publishOfficial("threads", config, tokens(), input([image(), video]), f.fetcher);
    expect(f.calls[2]?.body.get("media_type")).toBe("VIDEO");
    expect(f.calls[4]?.body.get("media_type")).toBe("CAROUSEL");
    expect(f.calls[4]?.body.get("children")).toBe("image,video");
  });
  it("does not select the first Facebook page implicitly", async () => {
    const f = fixture();
    const connection = tokens({
      selectedAccountId: "not-authorized",
      accounts: [{ id: "page", name: "Cafe", accessToken: "page-token" }],
    });
    await expect(
      publishOfficial("facebook", config, connection, input(), f.fetcher),
    ).rejects.toMatchObject({ status: 400, uncertain: false });
    expect(f.calls).toHaveLength(0);
  });
  it("posts Facebook text with the selected page token", async () => {
    const f = fixture({ id: "page2_post" });
    const connection = tokens({
      selectedAccountId: "page2",
      accounts: [
        { id: "page1", name: "One", accessToken: "one" },
        { id: "page2", name: "Two", accessToken: "two" },
      ],
    });
    expect(await publishOfficial("facebook", config, connection, input(), f.fetcher)).toEqual({
      id: "page2_post",
      url: "https://www.facebook.com/page2_post",
    });
    expect(f.calls[0]?.url.pathname).toBe("/v27.0/page2/feed");
    expect(new Headers(f.calls[0]?.init.headers).get("authorization")).toBe("Bearer two");
  });
  it("uploads unpublished Facebook photos before one feed write", async () => {
    const f = fixture({ id: "photo1" }, { id: "photo2" }, { id: "page_post" });
    await publishOfficial(
      "facebook",
      config,
      tokens({ accounts: [{ id: "account", name: "Cafe", accessToken: "page-token" }] }),
      input([image(1), image(2)]),
      f.fetcher,
    );
    expect(f.calls[0]?.body.get("published")).toBe("false");
    expect(f.calls[1]?.body.get("temporary")).toBe("true");
    expect(JSON.parse(f.calls[2]!.body.get("attached_media")!)).toEqual([
      { media_fbid: "photo1" },
      { media_fbid: "photo2" },
    ]);
  });
  it("uploads Facebook video bytes with user token then publishes the handle with page token", async () => {
    const f = fixture(
      { id: "upload:session" },
      { h: "file-handle" },
      { id: "video-post" },
      { status: { video_status: "ready" } },
    );
    const connection = tokens({
      accounts: [{ id: "account", name: "Cafe", accessToken: "page-token" }],
    });
    expect(
      (await publishOfficial("facebook", config, connection, input([video]), f.fetcher)).id,
    ).toBe("video-post");
    expect(f.calls[0]?.url.pathname).toBe("/v27.0/app-id/uploads");
    expect(new Headers(f.calls[1]?.init.headers).get("authorization")).toBe("OAuth user-token");
    expect(f.calls[1]?.init.body).toEqual(video.bytes);
    expect(f.calls[2]?.url.hostname).toBe("graph-video.facebook.com");
    expect(f.calls[2]?.body.get("fbuploader_video_file_chunk")).toBe("file-handle");
    expect(new Headers(f.calls[2]?.init.headers).get("authorization")).toBe("Bearer page-token");
  });
  it("requires explicit YouTube audience and synthetic-content decisions before uploading", async () => {
    const f = fixture();
    await expect(
      publishOfficial("youtube", config, tokens(), input([video]), f.fetcher),
    ).rejects.toMatchObject({ status: 400, uncertain: false });
    expect(f.calls).toHaveLength(0);
  });
  it("uses YouTube resumable bytes upload and verifies public processing success", async () => {
    const f = fixture(
      new Response(null, {
        status: 200,
        headers: {
          location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fixture",
        },
      }),
      { id: "yt-post" },
      {
        items: [
          {
            id: "yt-post",
            status: { uploadStatus: "processed", privacyStatus: "public" },
            processingDetails: { processingStatus: "succeeded" },
          },
        ],
      },
    );
    const result = await publishOfficial(
      "youtube",
      config,
      tokens(),
      { ...input([video]), madeForKids: false, alteredContent: true },
      f.fetcher,
    );
    expect(result).toEqual({ id: "yt-post", url: "https://www.youtube.com/watch?v=yt-post" });
    const metadata = JSON.parse(String(f.calls[0]?.init.body));
    expect(metadata.status).toEqual({
      privacyStatus: "public",
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true,
    });
    expect(f.calls[0]?.url.searchParams.get("uploadType")).toBe("resumable");
    expect(f.calls[1]?.init.method).toBe("PUT");
    expect(f.calls[1]?.init.body).toEqual(video.bytes);
  });
  it("does not follow arbitrary resumable upload locations", async () => {
    const f = fixture(
      new Response(null, {
        status: 200,
        headers: { location: "https://attacker.example/steal-token" },
      }),
    );
    await expect(
      publishOfficial(
        "youtube",
        config,
        tokens(),
        { ...input([video]), madeForKids: false, alteredContent: false },
        f.fetcher,
      ),
    ).rejects.toBeInstanceOf(SocialError);
    expect(f.calls).toHaveLength(1);
  });
  it("does not claim public YouTube success when an unverified API project forces private", async () => {
    const f = fixture(
      new Response(null, {
        status: 200,
        headers: {
          location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fixture",
        },
      }),
      { id: "post" },
      {
        items: [
          {
            id: "post",
            status: { uploadStatus: "processed", privacyStatus: "private" },
            processingDetails: { processingStatus: "succeeded" },
          },
        ],
      },
    );
    await expect(
      publishOfficial(
        "youtube",
        config,
        tokens(),
        { ...input([video]), madeForKids: false, alteredContent: false },
        f.fetcher,
      ),
    ).rejects.toMatchObject({ uncertain: true, message: expect.stringContaining("공개") });
  });
  it("bounds container polling and never publishes an unfinished container", async () => {
    vi.useFakeTimers();
    const f = fixture(
      { id: "container" },
      ...Array.from({ length: 6 }, () => ({ status: "IN_PROGRESS" })),
    );
    const pending = expect(
      publishOfficial("threads", config, tokens(), input([video]), f.fetcher),
    ).rejects.toMatchObject({ status: 504, uncertain: false });
    await Promise.all([pending, vi.runAllTimersAsync()]);
    expect(f.calls).toHaveLength(7);
    expect(f.calls.some((call) => call.url.pathname.endsWith("/threads_publish"))).toBe(false);
  });
  it("marks lost final-write response uncertain and sanitizes transport details", async () => {
    const f = fixture(
      new Error("request failed https://provider?access_token=user-token&url=secret-signed-url"),
    );
    const connection = tokens({
      accounts: [{ id: "account", name: "Cafe", accessToken: "page-token" }],
    });
    try {
      await publishOfficial("facebook", config, connection, input(), f.fetcher);
      throw new Error("Expected failure");
    } catch (error) {
      expect(error).toMatchObject({ uncertain: true });
      expect(String(error)).not.toMatch(/user-token|signed-url|page-token/);
    }
    expect(f.calls).toHaveLength(1);
  });
  it("requires a publication ID and treats missing final-write IDs as uncertain", async () => {
    const f = fixture({ success: true });
    await expect(
      publishOfficial(
        "facebook",
        config,
        tokens({ accounts: [{ id: "account", name: "Cafe", accessToken: "page-token" }] }),
        input(),
        f.fetcher,
      ),
    ).rejects.toMatchObject({ uncertain: true });
  });
  it.each([400, 403, 500])(
    "handles final HTTP %i without exposing provider error bodies",
    async (status) => {
      const f = fixture(
        Response.json({ error: { message: "secret-token signed-url" } }, { status }),
      );
      try {
        await publishOfficial(
          "facebook",
          config,
          tokens({ accounts: [{ id: "account", name: "Cafe", accessToken: "page-token" }] }),
          input(),
          f.fetcher,
        );
        throw new Error("Expected failure");
      } catch (error) {
        expect(error).toMatchObject({ uncertain: status === 500 });
        expect(String(error)).not.toContain("secret-token");
      }
    },
  );
});
