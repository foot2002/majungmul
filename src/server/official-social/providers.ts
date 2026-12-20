import { threadsTextLength } from "@/lib/sns/text-length";
import type { OfficialOAuthErrorCode } from "@/lib/sns/official-oauth-errors";
import { createHash } from "node:crypto";
import {
  SocialError,
  SocialOAuthError,
  type Account,
  type Platform,
  type ProviderConfig,
  type Tokens,
  type PublishInput,
  type Publication,
} from "./shared";

// Official protocols checked 2026-12-20; this module runs only on the server.
const SCOPES: Record<Platform, string[]> = {
  instagram: ["instagram_business_basic", "instagram_business_content_publish"],
  threads: ["threads_basic", "threads_content_publish"],
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  youtube: [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
  ],
};
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const YOUTUBE = "https://www.googleapis.com/youtube/v3";
type Json = Record<string, unknown>;
type Fetcher = typeof fetch;
const object = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
function required(value: unknown, uncertain = false): string {
  const result = str(value);
  if (!result)
    throw new SocialError(
      "SNS 응답을 확인할 수 없습니다. 계정에서 결과를 확인해 주세요.",
      502,
      uncertain,
    );
  return result;
}
function single(data: Json): Json {
  if (!("data" in data)) return data;
  const entries = list(data["data"]);
  if (entries.length !== 1 || data["access_token"])
    throw new SocialError("SNS 계정 응답을 확인할 수 없습니다.", 502);
  return entries[0]!;
}
function url(base: string, params: Record<string, string>): string {
  const value = new URL(base);
  for (const [key, val] of Object.entries(params)) value.searchParams.set(key, val);
  return value.href;
}
function base(platform: Platform, config: ProviderConfig): string {
  if (platform === "threads") return "https://graph.threads.com/v1.0";
  const legacyInstagram = platform === "instagram" && !config.instagramConfigId;
  return `https://graph.${legacyInstagram ? "instagram" : "facebook"}.com/${config.graphVersion}`;
}
const bearer = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` });
function post(values: Record<string, string>, token?: string): RequestInit {
  return {
    method: "POST",
    headers: {
      ...(token ? bearer(token) : {}),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(values).toString(),
  };
}
function providerFailure(
  data: unknown,
  httpStatus: number,
): NonNullable<SocialError["providerFailure"]> {
  const error = object(object(data)["error"]);
  const number = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  return {
    httpStatus,
    ...(number(error["code"]) ? { code: error["code"] } : {}),
    ...(number(error["error_subcode"]) ? { subcode: error["error_subcode"] } : {}),
  };
}
async function response(
  fetcher: Fetcher,
  target: string,
  init: RequestInit = {},
  irreversible = false,
): Promise<Response> {
  try {
    const res = await fetcher(target, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const uncertain = irreversible && (res.status >= 500 || res.status === 408);
      const error = new SocialError(
        res.status === 401 || res.status === 403
          ? "SNS 권한이 만료되었거나 부족합니다. 계정을 다시 연결해 주세요."
          : "SNS 요청이 거절되었습니다. 계정과 콘텐츠 설정을 확인해 주세요.",
        res.status === 401 || res.status === 403 ? res.status : 502,
        uncertain,
      );
      error.providerFailure = providerFailure(await res.json().catch(() => ({})), res.status);
      throw error;
    }
    return res;
  } catch (error) {
    if (error instanceof SocialError) throw error;
    // Never propagate transport errors: they may contain tokens or signed URLs.
    throw new SocialError(
      "SNS 응답을 받지 못했습니다. 계정에서 게시 결과를 확인해 주세요.",
      502,
      irreversible,
    );
  }
}
async function json(
  fetcher: Fetcher,
  target: string,
  init: RequestInit = {},
  irreversible = false,
): Promise<Json> {
  const res = await response(fetcher, target, init, irreversible);
  let data: Json;
  try {
    data = object(await res.json());
  } catch {
    throw new SocialError("SNS 응답을 확인할 수 없습니다.", 502, irreversible);
  }
  if (data["error"] || data["error_type"]) {
    const code = object(data["error"])["code"];
    const auth = code === 190 || code === 102;
    const failure = new SocialError(
      auth
        ? "SNS 계정을 다시 연결해 주세요."
        : "SNS 요청이 거절되었습니다. 권한과 콘텐츠를 확인해 주세요.",
      auth ? 401 : 502,
      irreversible && !auth,
    );
    failure.providerFailure = providerFailure(data, res.status);
    throw failure;
  }
  return data;
}
function checkScopes(
  platform: Platform,
  granted: unknown,
  requiredScopes = SCOPES[platform],
): void {
  const values = Array.isArray(granted) ? granted : str(granted).split(/[ ,]+/);
  if (!requiredScopes.every((scope) => values.includes(scope)))
    throw new SocialError("게시 권한을 모두 허용한 후 계정을 다시 연결해 주세요.", 403);
}
function tokenResult(data: Json, accounts: Account[], selectedAccountId?: string): Tokens {
  const seconds = Number(data["expires_in"]);
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw new SocialError("SNS 토큰 만료 정보를 확인할 수 없습니다.", 502);
  return {
    accessToken: required(data["access_token"]),
    expiresAt: Date.now() + seconds * 1000,
    accounts,
    ...(str(data["refresh_token"]) ? { refreshToken: str(data["refresh_token"]) } : {}),
    ...(selectedAccountId ? { selectedAccountId } : {}),
  };
}

export function authorizationUrl(
  platform: Platform,
  config: ProviderConfig,
  state: string,
  verifier: string,
): string {
  if (platform === "instagram" && config.instagramConfigId)
    return url("https://www.facebook.com/dialog/oauth", {
      client_id: config.clientId,
      config_id: config.instagramConfigId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      override_default_response_type: "true",
      state,
      prompt: "login",
    });
  const host = {
    instagram: "https://www.instagram.com/oauth/authorize",
    threads: "https://threads.com/oauth/authorize",
    facebook: `https://www.facebook.com/${config.graphVersion}/dialog/oauth`,
    youtube: "https://accounts.google.com/o/oauth2/v2/auth",
  }[platform];
  return url(host, {
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    state,
    scope: SCOPES[platform].join(platform === "youtube" ? " " : ","),
    ...(platform === "instagram" ? { enable_fb_login: "false", force_reauth: "true" } : {}),
    ...(platform === "facebook" ? { auth_type: "rerequest" } : {}),
    ...(platform === "youtube"
      ? {
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
          code_challenge_method: "S256",
          access_type: "offline",
          prompt: "consent select_account",
        }
      : {}),
  });
}

async function exchangeUnifiedInstagram(
  config: ProviderConfig,
  code: string,
  fetcher: Fetcher,
): Promise<Tokens> {
  const endpoint = base("instagram", config);
  const data = await json(
    fetcher,
    url(`${endpoint}/oauth/access_token`, {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      code: code.replace(/#_$/, ""),
    }),
  );
  const accessToken = required(data["access_token"]);
  const debug = object(
    (
      await json(fetcher, url(`${endpoint}/debug_token`, { input_token: accessToken }), {
        headers: bearer(`${config.clientId}|${config.clientSecret}`),
      })
    )["data"],
  );
  if (debug["is_valid"] !== true || debug["app_id"] !== config.clientId)
    throw new SocialError("Instagram 계정을 다시 연결해 주세요.", 401);
  checkScopes("instagram", debug["scopes"], ["instagram_basic", "instagram_content_publish"]);
  // BISU tokens may have no scheduled expiry (expires_at: 0). Keep a finite,
  // JSON-safe value while still respecting any earlier data-access expiry.
  const expiration = (value: unknown): number => {
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > Number.MAX_SAFE_INTEGER / 1000
    )
      throw new SocialError("SNS 토큰 만료 정보를 확인할 수 없습니다.", 502);
    return value === 0 ? Number.MAX_SAFE_INTEGER : value * 1000;
  };
  const expiresAt = Math.min(
    expiration(debug["expires_at"]),
    debug["data_access_expires_at"] === undefined
      ? Number.MAX_SAFE_INTEGER
      : expiration(debug["data_access_expires_at"]),
  );
  if (expiresAt <= Date.now())
    throw new SocialError("SNS 연결이 만료되었습니다. 다시 연결해 주세요.", 401);
  const business = await json(fetcher, url(`${endpoint}/me`, { fields: "client_business_id" }), {
    headers: bearer(accessToken),
  });
  const clientBusinessId = required(business["client_business_id"]);
  const accounts: Account[] = [];
  let after = "";
  for (let page = 0; page < 10; page++) {
    const result = await json(
      fetcher,
      url(`${endpoint}/me/assigned_instagram_accounts`, {
        fields: "id,username",
        limit: "100",
        ...(after ? { after } : {}),
      }),
      { headers: bearer(accessToken) },
    );
    for (const entry of list(result["data"])) {
      const account = { id: required(entry["id"]), name: required(entry["username"]) };
      if (!accounts.some((item) => item.id === account.id)) accounts.push(account);
    }
    const paging = object(result["paging"]);
    if (!paging["next"]) break;
    after = required(object(paging["cursors"])["after"]);
    if (page === 9)
      throw new SocialError("계정 목록이 너무 많습니다. 연결할 계정 범위를 줄여 주세요.", 400);
  }
  if (!accounts.length)
    throw new SocialError("연결할 Instagram 프로페셔널 계정을 선택하고 권한을 허용해 주세요.", 403);
  return {
    accessToken,
    expiresAt,
    accounts,
    instagramLogin: "unified",
    clientBusinessId,
    ...(accounts.length === 1 ? { selectedAccountId: accounts[0]!.id } : {}),
  };
}

function checkInstagramLogin(platform: Platform, config: ProviderConfig, tokens: Tokens): void {
  if (
    platform === "instagram" &&
    Boolean(config.instagramConfigId) !== (tokens.instagramLogin === "unified")
  )
    throw new SocialError(
      "Instagram 로그인 설정이 변경되었습니다. 계정을 다시 연결해 주세요.",
      401,
    );
}

export async function exchangeCode(
  platform: Platform,
  config: ProviderConfig,
  code: string,
  verifier: string,
  fetcher: Fetcher = fetch,
): Promise<Tokens> {
  if (platform === "instagram" && config.instagramConfigId)
    return exchangeUnifiedInstagram(config, code, fetcher);
  const params = {
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    code: code.replace(/#_$/, ""),
    grant_type: "authorization_code",
  };
  if (platform === "youtube") {
    const data = await json(fetcher, GOOGLE_TOKEN, post({ ...params, code_verifier: verifier }));
    checkScopes(platform, data["scope"]);
    const channels = await json(
      fetcher,
      url(`${YOUTUBE}/channels`, { part: "snippet", mine: "true" }),
      { headers: bearer(required(data["access_token"])) },
    );
    const entries = list(channels["items"]);
    // A regular upload is bound to the OAuth channel; selecting an arbitrary channel ID cannot retarget it.
    if (entries.length !== 1)
      throw new SocialError("게시할 YouTube 채널 하나로 다시 연결해 주세요.", 403);
    const account = {
      id: required(entries[0]!["id"]),
      name: required(object(entries[0]!["snippet"])["title"]),
    };
    return tokenResult(data, [account], account.id);
  }
  if (platform === "facebook") {
    let stage: OfficialOAuthErrorCode = "facebook_code_exchange_failed";
    try {
      const short = await json(
        fetcher,
        `${base(platform, config)}/oauth/access_token`,
        post(params),
      );
      const shortToken = required(short["access_token"]);
      stage = "facebook_token_extension_failed";
      const long = await json(
        fetcher,
        url(`${base(platform, config)}/oauth/access_token`, {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "fb_exchange_token",
          fb_exchange_token: shortToken,
        }),
      );
      const accessToken = required(long["access_token"]);
      stage = "facebook_permissions_check_failed";
      const permissions = await json(fetcher, `${base(platform, config)}/me/permissions`, {
        headers: bearer(accessToken),
      });
      stage = "facebook_permissions_missing";
      checkScopes(
        platform,
        list(permissions["data"])
          .filter((p) => p["status"] === "granted")
          .map((p) => p["permission"]),
      );
      stage = "facebook_pages_check_failed";
      const accounts: Account[] = [];
      let after = "";
      for (let page = 0; page < 10; page++) {
        const result = await json(
          fetcher,
          url(`${base(platform, config)}/me/accounts`, {
            fields: "id,name,access_token,tasks",
            limit: "100",
            ...(after ? { after } : {}),
          }),
          { headers: bearer(accessToken) },
        );
        for (const entry of list(result["data"])) {
          if (Array.isArray(entry["tasks"]) && entry["tasks"].includes("CREATE_CONTENT"))
            accounts.push({
              id: required(entry["id"]),
              name: required(entry["name"]),
              accessToken: required(entry["access_token"]),
            });
        }
        const paging = object(result["paging"]);
        if (!paging["next"]) break;
        after = required(object(paging["cursors"])["after"]);
        if (page === 9)
          throw new SocialError(
            "페이지 목록이 너무 많습니다. 연결할 페이지 범위를 줄여 주세요.",
            400,
          );
      }
      if (!accounts.length)
        throw new SocialOAuthError("facebook_no_pages", new SocialError("", 403));
      stage = "facebook_token_details_failed";
      return tokenResult(long, accounts); // Explicit selection is required even for one page.
    } catch (error) {
      if (error instanceof SocialOAuthError) throw error;
      throw new SocialOAuthError(stage, error);
    }
  }
  const host =
    platform === "instagram" ? "https://graph.instagram.com" : "https://graph.threads.com";
  const short = single(
    await json(
      fetcher,
      platform === "instagram"
        ? "https://api.instagram.com/oauth/access_token"
        : `${host}/oauth/access_token`,
      post(params),
    ),
  );
  if (platform === "instagram") checkScopes(platform, short["permissions"]);
  const long = await json(
    fetcher,
    url(`${host}/access_token`, {
      grant_type: platform === "instagram" ? "ig_exchange_token" : "th_exchange_token",
      client_secret: config.clientSecret,
      access_token: required(short["access_token"]),
    }),
  );
  const accessToken = required(long["access_token"]);
  let checkedUserId = "";
  if (platform === "threads") {
    const debug = object(
      (
        await json(
          fetcher,
          url(`${base(platform, config)}/debug_token`, { input_token: accessToken }),
          { headers: bearer(`TH|${config.clientId}|${config.clientSecret}`) },
        )
      )["data"],
    );
    if (debug["is_valid"] !== true)
      throw new SocialError("Threads 계정을 다시 연결해 주세요.", 401);
    checkScopes(platform, debug["scopes"]);
    checkedUserId = required(debug["user_id"]);
  }
  const profile = single(
    await json(
      fetcher,
      url(`${base(platform, config)}/me`, {
        fields: platform === "instagram" ? "user_id,username,account_type" : "id,username",
      }),
      { headers: bearer(accessToken) },
    ),
  );
  if (
    platform === "instagram" &&
    !["BUSINESS", "MEDIA_CREATOR"].includes(str(profile["account_type"]).toUpperCase())
  )
    throw new SocialError("Instagram 프로페셔널 계정으로 연결해 주세요.", 403);
  const account = {
    id: required(profile[platform === "instagram" ? "user_id" : "id"]),
    name: required(profile["username"]),
  };
  if (platform === "threads" && checkedUserId !== account.id)
    throw new SocialError("Threads 계정 정보를 확인할 수 없습니다.", 403);
  return tokenResult(long, [account], account.id);
}

export async function refreshTokens(
  platform: Platform,
  config: ProviderConfig,
  tokens: Tokens,
  fetcher: Fetcher = fetch,
): Promise<Tokens> {
  checkInstagramLogin(platform, config, tokens);
  if (platform !== "youtube" && tokens.expiresAt <= Date.now())
    throw new SocialError("SNS 연결이 만료되었습니다. 다시 연결해 주세요.", 401);
  // BISU tokens do not use ig_refresh_token. Expired connections require OAuth again.
  if (platform === "facebook" || (platform === "instagram" && config.instagramConfigId))
    return tokens;
  let data: Json;
  if (platform === "youtube") {
    if (!tokens.refreshToken) throw new SocialError("YouTube 계정을 다시 연결해 주세요.", 401);
    data = await json(
      fetcher,
      GOOGLE_TOKEN,
      post({
        grant_type: "refresh_token",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: tokens.refreshToken,
      }),
    );
    if (data["scope"] !== undefined) checkScopes(platform, data["scope"]);
  } else {
    data = await json(
      fetcher,
      url(
        `https://graph.${platform === "instagram" ? "instagram" : "threads"}.com/refresh_access_token`,
        {
          grant_type: platform === "instagram" ? "ig_refresh_token" : "th_refresh_token",
          access_token: tokens.accessToken,
        },
      ),
    );
  }
  return { ...tokens, ...tokenResult(data, tokens.accounts, tokens.selectedAccountId) };
}

// Meta recommends one container status query per minute, for no more than five minutes.
async function poll(
  read: () => Promise<"ready" | "processing" | "failed">,
  irreversible = false,
): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt++) {
    let status: "ready" | "processing" | "failed";
    try {
      status = await read();
    } catch (error) {
      if (error instanceof SocialError && error.uncertain) throw error;
      if (irreversible)
        throw new SocialError(
          "게시 요청은 접수되었으나 결과를 확인하지 못했습니다. SNS에서 확인해 주세요.",
          502,
          true,
        );
      throw error;
    }
    if (status === "ready") return;
    if (status === "failed")
      throw new SocialError(
        "SNS 미디어 처리가 완료되지 않았습니다. 계정에서 게시 상태를 확인해 주세요.",
        422,
        irreversible,
      );
    if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 60_000));
  }
  throw new SocialError(
    "SNS 미디어 처리 확인 시간이 초과되었습니다. 계정에서 상태를 확인해 주세요.",
    504,
    irreversible,
  );
}
function validateInput(platform: Platform, input: PublishInput): void {
  if (platform === "threads") {
    const length = threadsTextLength(input.text);
    if (length > 500)
      throw new SocialError(
        "Threads 글은 500자 이내로 줄여 주세요. 이모지는 여러 글자로 계산될 수 있습니다.",
        400,
      );
  }
  if (platform === "instagram" && Array.from(input.text).length > 2200)
    throw new SocialError("Instagram 설명은 2,200자 이내로 줄여 주세요.", 400);
  if (!Array.isArray(input.media) || input.media.length > 5)
    throw new SocialError("사진은 최대 5개까지 올릴 수 있습니다.", 400);
  if (!input.text.trim() && !input.media.length)
    throw new SocialError("게시할 내용이나 미디어를 추가해 주세요.", 400);
  for (const media of input.media) {
    if (
      platform === "instagram" &&
      media.mimeType.startsWith("image/") &&
      media.mimeType !== "image/jpeg"
    )
      throw new SocialError("Instagram 사진은 JPEG 형식이 필요합니다.", 400);
    // URLs are created by the owner-scoped media service. Never download them here.
    let target: URL;
    try {
      target = new URL(media.url);
    } catch {
      throw new SocialError("미디어 주소를 확인해 주세요.", 400);
    }
    if (target.protocol !== "https:" || target.username || target.password)
      throw new SocialError("미디어 주소를 확인해 주세요.", 400);
    if (!media.mimeType.startsWith("image/") && !media.mimeType.startsWith("video/"))
      throw new SocialError("지원하지 않는 미디어 형식입니다.", 400);
  }
  const videos = input.media.filter((m) => m.mimeType.startsWith("video/"));
  if (
    platform === "instagram" &&
    (!input.media.length || (videos.length && input.media.length !== 1))
  )
    throw new SocialError("Instagram은 사진 1~5개 또는 동영상 하나가 필요합니다.", 400);
  if (platform === "facebook" && videos.length && input.media.length !== 1)
    throw new SocialError("Facebook 동영상은 하나씩 게시해 주세요.", 400);
  if (
    (platform === "facebook" || platform === "youtube") &&
    videos.some((m) => !m.bytes?.byteLength)
  )
    throw new SocialError("업로드한 동영상 파일이 필요합니다.", 400);
  if (platform === "youtube") {
    if (videos.length !== 1 || input.media.length !== 1 || !input.title.trim())
      throw new SocialError("YouTube 게시에는 제목과 완성된 동영상 하나가 필요합니다.", 400);
    if (typeof input.madeForKids !== "boolean" || typeof input.alteredContent !== "boolean")
      throw new SocialError("아동용 여부와 합성 콘텐츠 여부를 선택해 주세요.", 400);
  }
}
async function publishContainer(
  platform: "instagram" | "threads",
  config: ProviderConfig,
  tokens: Tokens,
  account: Account,
  input: PublishInput,
  fetcher: Fetcher,
): Promise<Publication> {
  const endpoint = base(platform, config);
  const mediaEdge = platform === "instagram" ? "media" : "threads";
  const textKey = platform === "instagram" ? "caption" : "text";
  const statusKey = platform === "instagram" ? "status_code" : "status";
  const create = async (fields: Record<string, string>): Promise<string> => {
    const container = required(
      (
        await json(
          fetcher,
          `${endpoint}/${encodeURIComponent(account.id)}/${mediaEdge}`,
          post(fields, tokens.accessToken),
        )
      )["id"],
    );
    await poll(async () => {
      const state = (
        await json(
          fetcher,
          url(`${endpoint}/${encodeURIComponent(container)}`, { fields: statusKey }),
          { headers: bearer(tokens.accessToken) },
        )
      )[statusKey];
      return state === "FINISHED" ? "ready" : state === "IN_PROGRESS" ? "processing" : "failed";
    });
    return container;
  };
  const mediaFields = (media: PublishInput["media"][number]): Record<string, string> =>
    media.mimeType.startsWith("video/")
      ? { media_type: platform === "instagram" ? "REELS" : "VIDEO", video_url: media.url }
      : { ...(platform === "threads" ? { media_type: "IMAGE" } : {}), image_url: media.url };
  let creationId: string;
  if (input.media.length > 1) {
    const children: string[] = [];
    for (const media of input.media)
      children.push(await create({ ...mediaFields(media), is_carousel_item: "true" }));
    creationId = await create({
      media_type: "CAROUSEL",
      children: children.join(","),
      [textKey]: input.text,
    });
  } else {
    creationId = await create({
      ...(input.media[0] ? mediaFields(input.media[0]) : { media_type: "TEXT" }),
      [textKey]: input.text,
    });
  }
  const published = await json(
    fetcher,
    `${endpoint}/${encodeURIComponent(account.id)}/${mediaEdge}_publish`,
    post({ creation_id: creationId }, tokens.accessToken),
    true,
  );
  const id = required(published["id"], true);
  // Numeric Graph IDs are not public shortcodes: request the actual permalink.
  try {
    const details = await json(
      fetcher,
      url(`${endpoint}/${encodeURIComponent(id)}`, { fields: "permalink" }),
      { headers: bearer(tokens.accessToken) },
    );
    const link = new URL(required(details["permalink"]));
    const allowed =
      platform === "instagram"
        ? ["instagram.com", "www.instagram.com"]
        : ["threads.com", "www.threads.com", "threads.net", "www.threads.net"];
    if (
      link.protocol !== "https:" ||
      !allowed.includes(link.hostname) ||
      link.username ||
      link.password
    )
      throw new Error("Invalid permalink");
    return { id, url: link.href };
  } catch {
    throw new SocialError(
      "게시물은 생성되었으나 링크를 확인하지 못했습니다. SNS 계정에서 확인해 주세요.",
      502,
      true,
    );
  }
}
async function publishFacebook(
  config: ProviderConfig,
  tokens: Tokens,
  account: Account,
  input: PublishInput,
  fetcher: Fetcher,
): Promise<Publication> {
  const endpoint = base("facebook", config);
  if (!account.accessToken) throw new SocialError("Facebook 페이지를 다시 연결해 주세요.", 401);
  const pageToken = account.accessToken;
  const video = input.media.find((media) => media.mimeType.startsWith("video/"));
  let id: string;
  if (video) {
    // The resumable file service requires the USER token; publication requires the selected PAGE token.
    const session = required(
      (
        await json(
          fetcher,
          url(`${endpoint}/${encodeURIComponent(config.clientId)}/uploads`, {
            file_name: "video.mp4",
            file_length: String(video.bytes!.byteLength),
            file_type: video.mimeType,
          }),
          post({}, tokens.accessToken),
        )
      )["id"],
    );
    if (!/^upload:[A-Za-z0-9_?=&:.-]+$/.test(session))
      throw new SocialError("동영상 업로드 응답을 확인할 수 없습니다.", 502);
    const uploaded = await json(fetcher, `${endpoint}/${session}`, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${tokens.accessToken}`,
        file_offset: "0",
        "Content-Type": "application/octet-stream",
      },
      body: video.bytes! as BodyInit,
    });
    id = required(
      (
        await json(
          fetcher,
          `https://graph-video.facebook.com/${config.graphVersion}/${encodeURIComponent(account.id)}/videos`,
          post(
            {
              title: input.title,
              description: input.text,
              fbuploader_video_file_chunk: required(uploaded["h"]),
            },
            pageToken,
          ),
          true,
        )
      )["id"],
      true,
    );
    await poll(async () => {
      const status = object(
        (
          await json(fetcher, url(`${endpoint}/${encodeURIComponent(id)}`, { fields: "status" }), {
            headers: bearer(pageToken),
          })
        )["status"],
      )["video_status"];
      return status === "ready" ? "ready" : status === "processing" ? "processing" : "failed";
    }, true);
  } else {
    const mediaIds: { media_fbid: string }[] = [];
    for (const media of input.media) {
      const photo = await json(
        fetcher,
        `${endpoint}/${encodeURIComponent(account.id)}/photos`,
        post({ url: media.url, published: "false", temporary: "true" }, pageToken),
      );
      mediaIds.push({ media_fbid: required(photo["id"]) });
    }
    const fields = {
      message: input.text,
      ...(mediaIds.length ? { attached_media: JSON.stringify(mediaIds) } : {}),
    };
    id = required(
      (
        await json(
          fetcher,
          `${endpoint}/${encodeURIComponent(account.id)}/feed`,
          post(fields, pageToken),
          true,
        )
      )["id"],
      true,
    );
  }
  return { id, url: `https://www.facebook.com/${encodeURIComponent(id)}` };
}
async function publishYouTube(
  tokens: Tokens,
  input: PublishInput,
  fetcher: Fetcher,
): Promise<Publication> {
  const media = input.media[0]!;
  const started = await response(
    fetcher,
    url("https://www.googleapis.com/upload/youtube/v3/videos", {
      uploadType: "resumable",
      part: "snippet,status",
    }),
    {
      method: "POST",
      headers: {
        ...bearer(tokens.accessToken),
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(media.bytes!.byteLength),
        "X-Upload-Content-Type": media.mimeType,
      },
      body: JSON.stringify({
        snippet: { title: input.title, description: input.text },
        status: {
          privacyStatus: "public",
          selfDeclaredMadeForKids: input.madeForKids,
          containsSyntheticMedia: input.alteredContent,
        },
      }),
    },
  );
  let upload: URL;
  try {
    upload = new URL(required(started.headers.get("location")));
  } catch {
    throw new SocialError("YouTube 업로드 세션을 확인할 수 없습니다.", 502);
  }
  if (
    upload.protocol !== "https:" ||
    !["www.googleapis.com", "youtube.googleapis.com"].includes(upload.hostname) ||
    upload.username ||
    upload.password ||
    (upload.port && upload.port !== "443") ||
    !upload.pathname.startsWith("/upload/youtube/v3/videos")
  )
    throw new SocialError("YouTube 업로드 주소를 확인할 수 없습니다.", 502);
  // No automatic retry after sending bytes: a lost response can already represent a public video.
  const data = await json(
    fetcher,
    upload.href,
    {
      method: "PUT",
      headers: {
        ...bearer(tokens.accessToken),
        "Content-Type": media.mimeType,
        "Content-Length": String(media.bytes!.byteLength),
      },
      body: media.bytes! as BodyInit,
    },
    true,
  );
  const id = required(data["id"], true);
  await poll(async () => {
    const details = await json(
      fetcher,
      url(`${YOUTUBE}/videos`, { part: "status,processingDetails", id }),
      { headers: bearer(tokens.accessToken) },
    );
    const entry = list(details["items"]).find((item) => item["id"] === id);
    if (!entry) return "processing";
    const status = object(entry["status"]);
    const processing = object(entry["processingDetails"])["processingStatus"];
    if (status["privacyStatus"] !== "public")
      throw new SocialError(
        "YouTube 공개 게시가 확인되지 않았습니다. 앱 심사와 동영상 공개 설정을 확인해 주세요.",
        422,
        true,
      );
    if (
      processing === "failed" ||
      processing === "terminated" ||
      ["failed", "rejected", "deleted"].includes(str(status["uploadStatus"]))
    )
      return "failed";
    return processing === "succeeded" && status["uploadStatus"] === "processed"
      ? "ready"
      : "processing";
  }, true);
  return { id, url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` };
}

export async function publishOfficial(
  platform: Platform,
  config: ProviderConfig,
  tokens: Tokens,
  input: PublishInput,
  fetcher: Fetcher = fetch,
): Promise<Publication> {
  checkInstagramLogin(platform, config, tokens);
  if (tokens.expiresAt <= Date.now())
    throw new SocialError("SNS 연결이 만료되었습니다. 다시 연결해 주세요.", 401);
  const account = tokens.accounts.find((candidate) => candidate.id === tokens.selectedAccountId);
  if (!account) throw new SocialError("게시할 계정 또는 Facebook 페이지를 선택해 주세요.", 400);
  validateInput(platform, input);
  if (platform === "facebook") return publishFacebook(config, tokens, account, input, fetcher);
  if (platform === "youtube") return publishYouTube(tokens, input, fetcher);
  return publishContainer(platform, config, tokens, account, input, fetcher);
}
