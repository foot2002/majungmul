import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { getUserFromRequest, readSessionToken } from "../auth";
import { officialPopupResponse } from "./popup-response";
import { officialConfig, type OfficialConfig } from "./config";
import {
  OfficialStore,
  publicJob,
  type OAuthState,
  type OfficialState,
  type StoredJob,
  type StoredOwner,
} from "./store";
import {
  PLATFORMS,
  SocialError,
  SocialOAuthError,
  type Platform,
  type ProviderConfig,
  type ProviderMedia,
  type Publication,
  type PublishInput,
  type Tokens,
} from "./shared";

const COOKIE = "mj_sns_official";
const GUEST_TTL = 2 * 60 * 60 * 1000;
const STATE_TTL = 10 * 60 * 1000;
const MAX_JSON = 64 * 1024;
// All owners share one publication slot: resolving an MP4 can retain up to 100 MB.
let publicationQueue: Promise<unknown> = Promise.resolve();
const pendingPublications = new Set<string>();
const SETUP_MESSAGE = "지금은 이 채널 연결을 준비 중이에요.";
const SETUP_DETAIL = "SNS 앱 설정, 공개 콜백 주소, 저장 암호화 키를 확인해 주세요.";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const mac = (key: Buffer, value: string) => createHmac("sha256", key).update(value).digest("hex");

type ProviderFunctions = {
  authorizationUrl: (
    platform: Platform,
    config: ProviderConfig,
    state: string,
    verifier: string,
  ) => string;
  exchangeCode: (
    platform: Platform,
    config: ProviderConfig,
    code: string,
    verifier: string,
  ) => Promise<Tokens>;
  refreshTokens: (platform: Platform, config: ProviderConfig, tokens: Tokens) => Promise<Tokens>;
  publishOfficial: (
    platform: Platform,
    config: ProviderConfig,
    tokens: Tokens,
    input: PublishInput,
  ) => Promise<Publication>;
};
type MediaFunctions = {
  stageOfficialMedia: (
    owner: string,
    body: ReadableStream<Uint8Array> | null,
    mimeType: string,
  ) => Promise<{ id: string }>;
  resolveOfficialMedia: (owner: string, ids: string[]) => Promise<ProviderMedia[]>;
  removeOfficialMedia: (owner: string, ids: string[]) => Promise<void>;
};
export type OfficialSocialDependencies = {
  config?: () => OfficialConfig;
  getUser?: (request: Request) => Promise<{ id: string } | null>;
  now?: () => number;
  providers?: ProviderFunctions;
  media?: MediaFunctions;
  schedule?: (task: () => Promise<void>) => void;
};
type Identity = { owner: string; binding: string; expiresAt: number | null; cookie?: string };

function reply(value: unknown, status = 200, cookie?: string) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Referrer-Policy": "no-referrer",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
}
function oauthReturn(path: string, parameter: "sns_connected" | "sns_error", value: string, platform?: Platform, attempt?: string) {
  const url = new URL(path, "https://local.invalid");
  url.searchParams.set(parameter, value);
  const location = `${url.pathname}${url.search}`;
  if (platform && attempt)
    return officialPopupResponse(platform, attempt, parameter === "sns_error" ? value : "", location);
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "no-store, private",
      "Referrer-Policy": "no-referrer",
    },
  });
}
function popupAttempt(key: Buffer, generation: string, binding: string) {
  return mac(key, `popup:${generation}:${binding}`);
}
function platformOf(value: string | null): Platform {
  if (!PLATFORMS.includes(value as Platform)) throw new SocialError("지원하지 않는 SNS예요.", 400);
  return value as Platform;
}
function blankStatus(configured: boolean, message?: string) {
  return { configured, connected: false, accounts: [], jobs: [], ...(message ? { message } : {}) };
}
function viewStatus(state: OfficialState, owner: string, platform: Platform) {
  const connection = state.owners[owner]?.connections[platform];
  const tokens = connection?.tokens;
  const jobs = Object.values(state.jobs)
    .filter((job) => job.owner === owner && job.platform === platform)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 10)
    .map(publicJob);
  return {
    configured: true,
    connected: Boolean(connection),
    accounts: tokens?.accounts.map((account) => ({ id: account.id, name: account.name })) || [],
    ...(tokens?.selectedAccountId ? { selectedAccountId: tokens.selectedAccountId } : {}),
    jobs,
    ...(connection && !tokens?.selectedAccountId
      ? { message: "게시할 계정 또는 페이지를 선택해 주세요." }
      : {}),
  };
}
function invalidateJobs(state: OfficialState, owner: string, platform: Platform, now: number) {
  for (const job of Object.values(state.jobs)) {
    if (job.owner !== owner || job.platform !== platform) continue;
    if (job.status === "queued") {
      job.status = "failed";
      job.message = "연결 또는 게시 계정이 변경되어 게시하지 않았어요.";
      job.updatedAt = now;
    } else if (job.status === "publishing") {
      job.status = "uncertain";
      job.message = "게시 중 연결이 변경되었어요. SNS에서 실제 게시 여부를 확인해 주세요.";
      job.updatedAt = now;
    }
  }
}
async function bodyJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    throw new SocialError("JSON 요청이 필요해요.", 415);
  const reader = request.body?.getReader();
  if (!reader) return {};
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_JSON) {
      await reader.cancel();
      throw new SocialError("게시 요청이 너무 커요.", 413);
    }
    chunks.push(value);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new SocialError("잘못된 JSON 요청이에요.", 400);
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SocialError("잘못된 게시 요청이에요.", 400);
  return value as Record<string, unknown>;
}
function publishBody(body: Record<string, unknown>, platform: Platform) {
  if (typeof body["requestId"] !== "string" || !UUID.test(body["requestId"]))
    throw new SocialError("새 게시 요청 번호가 필요해요.", 400);
  if (
    typeof body["title"] !== "string" ||
    body["title"].length > 100 ||
    typeof body["text"] !== "string" ||
    body["text"].length > 20_000
  )
    throw new SocialError("제목 또는 본문 길이를 확인해 주세요.", 400);
  const mediaIds = body["mediaIds"];
  if (
    !Array.isArray(mediaIds) ||
    mediaIds.length > 10 ||
    mediaIds.some((id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) ||
    new Set(mediaIds).size !== mediaIds.length
  )
    throw new SocialError("첨부한 사진 또는 영상을 확인해 주세요.", 400);
  if (
    platform === "youtube" &&
    (typeof body["madeForKids"] !== "boolean" || typeof body["alteredContent"] !== "boolean")
  )
    throw new SocialError("YouTube 아동용 및 합성 콘텐츠 여부를 선택해 주세요.", 400);
  if (
    ["madeForKids", "alteredContent"].some(
      (key) => body[key] !== undefined && typeof body[key] !== "boolean",
    )
  )
    throw new SocialError("콘텐츠 설정을 확인해 주세요.", 400);
  const input: StoredJob["input"] = {
    title: body["title"],
    text: body["text"],
    mediaIds: mediaIds as string[],
    ...(typeof body["madeForKids"] === "boolean" ? { madeForKids: body["madeForKids"] } : {}),
    ...(typeof body["alteredContent"] === "boolean"
      ? { alteredContent: body["alteredContent"] }
      : {}),
  };
  return { requestId: body["requestId"], input, fingerprint: hash(JSON.stringify(input)) };
}

export function createOfficialSocialService(dependencies: OfficialSocialDependencies = {}) {
  const now = dependencies.now || Date.now;
  const getUser = dependencies.getUser || getUserFromRequest;
  const schedule =
    dependencies.schedule ||
    ((task: () => Promise<void>) => {
      setImmediate(() => {
        void task().catch(() => undefined);
      });
    });
  let store: OfficialStore | undefined;
  const providers = async () => dependencies.providers || (await import("./providers"));
  const media = async () => dependencies.media || (await import("./media"));

  async function identity(
    request: Request,
    mode: "guest" | "member",
    config: OfficialConfig,
    create = false,
  ): Promise<Identity | null> {
    const key = config.key!;
    if (mode === "member") {
      const user = await getUser(request);
      const session = readSessionToken(request);
      if (!user || !session) throw new SocialError("마중물에 다시 로그인해 주세요.", 401);
      const expectedUserId = new URL(request.url).searchParams.get("expectedUserId");
      if (expectedUserId && expectedUserId !== user.id)
        throw new SocialError("로그인 계정이 바뀌었어요. 현재 계정에서 다시 연결해 주세요.", 409);
      return {
        owner: mac(key, `owner:member:${user.id}`),
        binding: mac(key, `session:${session}`),
        expiresAt: null,
      };
    }
    const value = request.headers
      .get("cookie")
      ?.split(";")
      .map((value) => value.trim())
      .find((value) => value.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    if (value && /^[a-f0-9]{48}\.\d{13}\.[a-f0-9]{64}$/.test(value)) {
      const [nonce, expiry, signature] = value.split(".");
      const expected = mac(key, `${config.origin}:guest:${nonce}.${expiry}`);
      if (
        timingSafeEqual(Buffer.from(signature!), Buffer.from(expected)) &&
        Number(expiry) > now()
      ) {
        return {
          owner: mac(key, `owner:guest:${nonce}`),
          binding: mac(key, `browser:${nonce}`),
          expiresAt: Number(expiry),
        };
      }
    }
    if (!create) return null;
    const nonce = randomBytes(24).toString("hex");
    const expiresAt = now() + GUEST_TTL;
    const unsigned = `${nonce}.${expiresAt}`;
    const cookie = `${COOKIE}=${unsigned}.${mac(key, `${config.origin}:guest:${unsigned}`)}; Path=/api/sns/official; HttpOnly; SameSite=Lax; Max-Age=${GUEST_TTL / 1000}${config.origin?.startsWith("https:") ? "; Secure" : ""}`;
    return {
      owner: mac(key, `owner:guest:${nonce}`),
      binding: mac(key, `browser:${nonce}`),
      expiresAt,
      cookie,
    };
  }

  async function callback(request: Request, url: URL, config: OfficialConfig) {
    let returnPath = "/";
    let attempt = "";
    let callbackPlatform: Platform | undefined;
    const finish = (parameter: "sns_connected" | "sns_error", value: string) =>
      oauthReturn(returnPath, parameter, value, callbackPlatform, attempt);
    let stage = "state";
    try {
      const platform = platformOf(url.searchParams.get("callback"));
      callbackPlatform = platform;
      const settings = config.providers[platform];
      if (!settings || !config.key || !config.origin)
        return finish("sns_error", "setup_required");
      const stateToken = url.searchParams.get("state");
      if (!stateToken || !/^[a-f0-9]{64}$/.test(stateToken))
        return finish("sns_error", "invalid_state");
      const stateId = hash(stateToken);
      const saved = await store!.transaction((state) => state.states[stateId]);
      if (!saved || saved.platform !== platform)
        return finish("sns_error", "invalid_state");
      returnPath = saved.returnPath;
      stage = "session";
      const who = await identity(request, saved.mode, config);
      if (!who || who.owner !== saved.owner || who.binding !== saved.binding)
        return finish("sns_error", "session_mismatch");
      if (saved.popup) attempt = popupAttempt(config.key, saved.generation, who.binding);
      const accepted = await store!.transaction((state) => {
        const pending = state.states[stateId];
        if (
          !pending ||
          pending.owner !== who.owner ||
          pending.binding !== who.binding ||
          state.owners[who.owner]?.generations[platform] !== pending.generation
        )
          return null;
        delete state.states[stateId];
        return pending;
      });
      if (!accepted) return finish("sns_error", "invalid_state");
      if (url.searchParams.has("error")) return finish("sns_error", "access_denied");
      const code = url.searchParams.get("code");
      if (!code || code.length > 8192) return finish("sns_error", "missing_code");
      stage = "exchange";
      const adapter = await providers();
      const tokens = await adapter.exchangeCode(platform, settings, code, accepted.verifier);
      if (
        !tokens.accessToken ||
        !tokens.accounts.length ||
        tokens.accounts.some((account) => !account.id || !account.name)
      )
        throw new Error("No authorized account");
      // A provider-suggested page is never a substitute for the user's choice among candidates.
      if (platform !== "facebook" && tokens.accounts.length === 1)
        tokens.selectedAccountId = tokens.accounts[0]!.id;
      else delete tokens.selectedAccountId;
      stage = "save_connection";
      const connected = await store!.transaction((state) => {
        const owner = state.owners[who.owner];
        if (!owner || owner.generations[platform] !== accepted.generation) return false;
        invalidateJobs(state, who.owner, platform, now());
        owner.connections[platform] = { tokens, revision: accepted.generation };
        return true;
      });
      return finish(
        connected ? "sns_connected" : "sns_error",
        connected ? platform : "connection_changed",
      );
    } catch (error) {
      const reason = error instanceof SocialOAuthError ? error.reason : "connection_failed";
      const failure = error instanceof SocialError ? error.providerFailure : undefined;
      // Never log the request URL, original message, stack, tokens, or account details.
      console.error("[official oauth]", {
        platform: callbackPlatform || "unknown",
        stage,
        reason,
        ...(failure
          ? {
              httpStatus: failure.httpStatus,
              ...(failure.code !== undefined ? { code: failure.code } : {}),
              ...(failure.subcode !== undefined ? { subcode: failure.subcode } : {}),
            }
          : {}),
      });
      return finish("sns_error", reason);
    }
  }

  async function runJob(id: string, config: OfficialConfig) {
    let active: StoredJob | undefined;
    try {
      const snapshot = await store!.transaction((state) => {
        const job = state.jobs[id];
        if (!job) return null;
        if (job.status !== "queued") return { job, tokens: null };
        const connection = state.owners[job.owner]?.connections[job.platform];
        if (!connection || connection.revision !== job.revision) {
          job.status = "failed";
          job.updatedAt = now();
          job.message = "SNS 연결이 변경되어 게시하지 않았어요.";
          return { job, tokens: null };
        }
        job.status = "publishing";
        job.updatedAt = now();
        job.message = "공식 SNS API에 게시하고 있어요.";
        return { job, tokens: connection.tokens };
      });
      if (!snapshot) return;
      active = snapshot.job;
      if (!snapshot.tokens) return;
      let tokens = snapshot.tokens;
      const settings = config.providers[active.platform]!;
      const adapter = await providers();
      const refreshWindow =
        active.platform === "instagram" || active.platform === "threads"
          ? 7 * 86400_000
          : active.platform === "youtube"
            ? 5 * 60_000
            : 60_000;
      if (tokens.expiresAt <= now() + refreshWindow) {
        tokens = await adapter.refreshTokens(active.platform, settings, tokens);
        const refreshed = await store!.transaction((state) => {
          const connection = state.owners[active!.owner]?.connections[active!.platform];
          if (
            !connection ||
            connection.revision !== active!.revision ||
            state.jobs[id]?.status !== "publishing"
          )
            return false;
          // Selection remains explicit even when the provider refreshes candidate data.
          const selectedAccountId = connection.tokens.selectedAccountId;
          if (
            !selectedAccountId ||
            !tokens.accounts.some((account) => account.id === selectedAccountId)
          )
            return false;
          tokens.selectedAccountId = selectedAccountId;
          connection.tokens = tokens;
          return true;
        });
        if (!refreshed) throw new SocialError("SNS 연결 또는 선택한 계정이 변경되었어요.", 409);
      }
      const mediaAdapter = await media();
      const resolved = await mediaAdapter.resolveOfficialMedia(active.owner, active.input.mediaIds);
      const valid = await store!.transaction(
        (state) =>
          state.jobs[id]?.status === "publishing" &&
          state.owners[active!.owner]?.connections[active!.platform]?.revision === active!.revision,
      );
      if (!valid) return;
      const publication = await adapter.publishOfficial(active.platform, settings, tokens, {
        title: active.input.title,
        text: active.input.text,
        media: resolved,
        ...(active.input.madeForKids !== undefined
          ? { madeForKids: active.input.madeForKids }
          : {}),
        ...(active.input.alteredContent !== undefined
          ? { alteredContent: active.input.alteredContent }
          : {}),
      });
      if (!publication.id || !publication.url || new URL(publication.url).protocol !== "https:")
        throw new SocialError(
          "게시 결과를 확인할 수 없어요. SNS에서 직접 확인해 주세요.",
          502,
          true,
        );
      await store!.transaction((state) => {
        const job = state.jobs[id];
        if (!job || job.status !== "publishing") return;
        job.status = "done";
        job.url = publication.url;
        job.updatedAt = now();
        job.message = "공식 SNS API에서 게시 완료를 확인했어요.";
      });
    } catch (error) {
      await store!.transaction((state) => {
        const job = state.jobs[id];
        if (!job || !["queued", "publishing"].includes(job.status)) return;
        const uncertain = error instanceof SocialError ? error.uncertain : true;
        job.status = uncertain ? "uncertain" : "failed";
        job.updatedAt = now();
        job.message = uncertain
          ? "게시 결과가 불명확해요. 중복 게시를 막기 위해 SNS에서 확인한 뒤 새 게시를 시작해 주세요."
          : "SNS 게시에 실패했어요. 연결과 콘텐츠 조건을 확인해 주세요.";
      });
    } finally {
      if (active) {
        try {
          await (await media()).removeOfficialMedia(active.owner, active.input.mediaIds);
        } catch {
          /* Private temporary media also expires automatically. */
        }
      }
    }
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.searchParams.get("action") === "health") {
      if (request.method !== "GET") return reply({ error: "지원하지 않는 요청이에요." }, 405);
      const secret = process.env["SNS_WORKER_SECRET"] || "";
      if (secret.length < 32) return reply({ error: "서버 점검 인증이 설정되지 않았어요." }, 503);
      const provided = Buffer.from(request.headers.get("authorization") || "");
      const expected = Buffer.from(`Bearer ${secret}`);
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected))
        return reply({ error: "인증이 필요해요." }, 401);
      return reply({ ready: true, active: pendingPublications.size });
    }
    const config = (dependencies.config || officialConfig)();
    if (config.key) store ||= new OfficialStore(config.root, config.key, now);
    if (url.searchParams.has("callback")) {
      if (request.method !== "GET") return reply({ error: "지원하지 않는 요청이에요." }, 405);
      return callback(request, url, config);
    }
    try {
      const platform = platformOf(url.searchParams.get("platform"));
      const action = url.searchParams.get("action") || "status";
      const mode = url.searchParams.get("mode");
      if (mode !== "guest" && mode !== "member")
        throw new SocialError("이용 방식을 확인해 주세요.", 400);
      if (!(
        (request.method === "GET" && ["status", "job"].includes(action)) ||
        (request.method === "POST" &&
          ["connect", "select", "disconnect", "media", "publish"].includes(action))
      ))
        throw new SocialError("지원하지 않는 요청이에요.", 405);
      const configured = Boolean(config.key && config.origin && config.providers[platform]);
      if (!configured) {
        console.error(`[official ${platform}] ${SETUP_DETAIL}`);
        return action === "status"
          ? reply(blankStatus(false, SETUP_MESSAGE))
          : reply({ error: SETUP_MESSAGE }, 503);
      }
      if (
        request.method !== "GET" &&
        (request.headers.get("origin") !== config.origin ||
          request.headers.get("sec-fetch-site") === "cross-site")
      )
        throw new SocialError("잘못된 SNS 요청이에요. 원래 페이지에서 다시 시도해 주세요.", 403);
      const who = await identity(request, mode, config, action === "connect");
      if (!who) {
        if (action === "status" && !url.searchParams.has("attempt"))
          return reply(blankStatus(true, "SNS를 연결해 주세요. 무료 연결은 2시간 동안 유지돼요."));
        throw new SocialError("SNS 연결이 만료됐어요. 다시 연결해 주세요.", 401);
      }
      if (action === "status")
        return reply(await store!.transaction((state) => {
          const attempt = url.searchParams.get("attempt");
          if (attempt !== null) {
            const owner = state.owners[who.owner];
            const generation = owner?.generations[platform];
            if (!generation || owner?.connections[platform]?.revision !== generation
              || attempt !== popupAttempt(config.key!, generation, who.binding))
              throw new SocialError("연결 요청이나 로그인 정보가 바뀌었어요. 현재 연결 상태를 다시 확인해 주세요.", 409);
          }
          return viewStatus(state, who.owner, platform);
        }));
      if (action === "job") {
        const job = await store!.transaction((state) =>
          Object.values(state.jobs).find(
            (job) =>
              job.owner === who.owner &&
              job.platform === platform &&
              (url.searchParams.has("id")
                ? job.id === url.searchParams.get("id")
                : job.requestId === url.searchParams.get("requestId")),
          ),
        );
        if (!job) throw new SocialError("게시 요청을 찾을 수 없어요.", 404);
        return reply(publicJob(job));
      }
      if (action === "media") {
        const mime = request.headers.get("content-type")?.split(";")[0]?.trim() || "";
        if (!["image/jpeg", "video/mp4"].includes(mime))
          throw new SocialError("JPEG 사진 또는 MP4 영상만 사용할 수 있어요.", 415);
        if (Number(request.headers.get("content-length")) > 100 * 1024 * 1024)
          throw new SocialError("파일은 100MB 이하로 올려 주세요.", 413);
        const connected = await store!.transaction((state) =>
          Boolean(state.owners[who.owner]?.connections[platform]),
        );
        if (!connected) throw new SocialError("먼저 SNS를 연결해 주세요.", 409);
        return reply(await (await media()).stageOfficialMedia(who.owner, request.body, mime));
      }
      const body = await bodyJson(request);
      if (action === "connect") {
        const returnPath = body["returnPath"];
        if (returnPath !== "/" && returnPath !== "/?mode=guest")
          throw new SocialError("잘못된 돌아가기 주소예요.", 400);
        if (
          (mode === "guest" && returnPath !== "/?mode=guest") ||
          (mode === "member" && returnPath !== "/")
        )
          throw new SocialError("이용 방식과 돌아가기 주소가 일치하지 않아요.", 400);
        const token = randomBytes(32).toString("hex");
        const verifier = randomBytes(32).toString("base64url");
        const generation = randomUUID();
        const popup = body["popup"] === true;
        await store!.transaction((state) => {
          const owner: StoredOwner = (state.owners[who.owner] ||= {
            expiresAt: who.expiresAt,
            connections: {},
            generations: {},
          });
          owner.generations[platform] = generation;
          for (const [id, saved] of Object.entries(state.states))
            if (saved.owner === who.owner && saved.platform === platform) delete state.states[id];
          const pending: OAuthState = {
            owner: who.owner,
            binding: who.binding,
            mode,
            platform,
            verifier,
            returnPath,
            ...(popup ? { popup } : {}),
            expiresAt: Math.min(now() + STATE_TTL, who.expiresAt || Infinity),
            generation,
          };
          state.states[hash(token)] = pending;
        });
        return reply(
          {
            ...(popup ? { attempt: popupAttempt(config.key!, generation, who.binding) } : {}),
            url: (await providers()).authorizationUrl(
              platform,
              config.providers[platform]!,
              token,
              verifier,
            ),
          },
          200,
          who.cookie,
        );
      }
      if (action === "disconnect") {
        const status = await store!.transaction((state) => {
          const owner = state.owners[who.owner];
          if (owner) {
            delete owner.connections[platform];
            owner.generations[platform] = randomUUID();
          }
          for (const [id, pending] of Object.entries(state.states))
            if (pending.owner === who.owner && pending.platform === platform)
              delete state.states[id];
          invalidateJobs(state, who.owner, platform, now());
          return viewStatus(state, who.owner, platform);
        });
        return reply(status);
      }
      if (action === "select") {
        const status = await store!.transaction((state) => {
          const connection = state.owners[who.owner]?.connections[platform];
          if (!connection) throw new SocialError("먼저 SNS를 연결해 주세요.", 409);
          if (
            typeof body["accountId"] !== "string" ||
            !connection.tokens.accounts.some((account) => account.id === body["accountId"])
          )
            throw new SocialError("허용된 계정 또는 페이지를 선택해 주세요.", 400);
          if (connection.tokens.selectedAccountId !== body["accountId"]) {
            invalidateJobs(state, who.owner, platform, now());
            connection.revision = randomUUID();
          }
          connection.tokens.selectedAccountId = body["accountId"];
          return viewStatus(state, who.owner, platform);
        });
        return reply(status);
      }
      const submission = publishBody(body, platform);
      const outcome = await store!.transaction((state) => {
        const existing = Object.values(state.jobs).find(
          (job) =>
            job.owner === who.owner &&
            job.platform === platform &&
            job.requestId === submission.requestId,
        );
        if (existing) {
          if (existing.fingerprint !== submission.fingerprint)
            throw new SocialError(
              "같은 요청 번호로 다른 내용을 게시할 수 없어요. 새 게시를 시작해 주세요.",
              409,
            );
          return { job: publicJob(existing), created: false };
        }
        const connection = state.owners[who.owner]?.connections[platform];
        if (!connection) throw new SocialError("먼저 SNS를 연결해 주세요.", 409);
        if (
          !connection.tokens.selectedAccountId ||
          !connection.tokens.accounts.some(
            (account) => account.id === connection.tokens.selectedAccountId,
          )
        )
          throw new SocialError("게시할 계정 또는 페이지를 먼저 선택해 주세요.", 409);
        const job: StoredJob = {
          id: randomUUID(),
          requestId: submission.requestId,
          platform,
          owner: who.owner,
          fingerprint: submission.fingerprint,
          revision: connection.revision,
          input: submission.input,
          status: "queued",
          message: "게시 요청을 안전하게 저장했어요.",
          createdAt: now(),
          updatedAt: now(),
        };
        state.jobs[job.id] = job;
        return { job: publicJob(job), created: true };
      });
      if (outcome.created) {
        pendingPublications.add(outcome.job.id);
        try {
          schedule(() => {
            const task = publicationQueue
              .catch(() => undefined)
              .then(() => runJob(outcome.job.id, config));
            publicationQueue = task.catch(() => undefined);
            return task.finally(() => {
              pendingPublications.delete(outcome.job.id);
            });
          });
        } catch (error) {
          pendingPublications.delete(outcome.job.id);
          throw error;
        }
      }
      return reply(outcome.job, outcome.created ? 202 : 200);
    } catch (error) {
      return reply(
        {
          error:
            error instanceof SocialError
              ? error.message
              : "SNS 연결 상태를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.",
        },
        error instanceof SocialError ? error.status : 503,
      );
    }
  };
}

export const handleOfficialSocial = createOfficialSocialService();
