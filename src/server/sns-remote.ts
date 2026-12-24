import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getUserFromRequest, json } from "./auth";

const COOKIE = "mj_sns_guest";
const VIDEO_LIMIT = 100 * 1024 * 1024;
const TTL = 2 * 60 * 60 * 1000;
const LIMIT = 16_000_000;
const allowed = (method: string, path: string) =>
  (method === "GET" &&
    /^\/naver\/(status|requests\?id=[\w%-]{1,200}|jobs\/[\w-]{1,100}(\/screen)?)$/.test(path)) ||
  (method === "POST" && /^\/naver\/jobs(\/[\w-]{1,100}\/(cancel|retry|input))?$/.test(path)) ||
  (method === "POST" && path === "/naver/connections") ||
  (method === "DELETE" && path === "/naver/account");
const allowedSocial = (method: string, path: string) =>
  (method === "GET" &&
    (path === "/health" ||
      /^\/sns\/(instagram|threads|facebook|youtube)\/(status|requests\?id=[\w%-]{1,200}|jobs\/[\w-]{1,100}(\/screen)?)$/.test(
        path,
      ))) ||
  (method === "POST" &&
    /^\/sns\/(instagram|threads|facebook|youtube)\/(media|jobs(\/[\w-]{1,100}\/(cancel|retry|input))?)$/.test(
      path,
    )) ||
  (method === "DELETE" &&
    /^\/sns\/(instagram|threads|facebook|youtube)\/(account|media\/[a-f0-9-]{36})$/.test(path));
const sign = (secret: string, value: string) =>
  createHmac("sha256", secret).update(value).digest("hex");
function guest(request: Request, secret: string, origin: string, cookieName: string) {
  const value = request.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  if (!value || !/^[a-f0-9]{48}\.\d{13}\.[a-f0-9]{64}$/.test(value)) return null;
  const [nonce, expiry, mac] = value.split(".");
  const expected = sign(secret, `${origin}:${nonce}.${expiry}`);
  if (!timingSafeEqual(Buffer.from(mac!), Buffer.from(expected)) || Number(expiry) <= Date.now())
    return null;
  return { nonce: nonce!, expiry: Number(expiry), value };
}
async function readBody(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new Error("content");
  const reader = request.body?.getReader();
  if (!reader) return "{}";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > LIMIT) {
      await reader.cancel();
      throw new Error("size");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const handleRemoteNaver = (request: Request) => handleRemoteSns(request, "naver");
export const handleRemoteSocial = (request: Request) => handleRemoteSns(request, "social");
async function handleRemoteSns(request: Request, channel: "naver" | "social") {
  const cookieName = channel === "naver" ? COOKIE : "mj_sns_social_guest";
  const label = channel === "naver" ? "네이버" : "SNS";
  let oversizedVideo = false;
  const reply = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
    json(value, { status, headers: { "Cache-Control": "no-store, private", ...headers } });
  const secret = process.env["SNS_WORKER_SECRET"] || "";
  const worker = process.env["SNS_WORKER_URL"] || "";
  const enabled = secret.length >= 32 && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(worker);
  const url = new URL(request.url);
  if (request.method === "GET" && url.searchParams.get("op") === "config")
    return reply({ enabled });
  if (!enabled) return reply({ error: "서버 SNS 발행이 아직 설정되지 않았어요." }, 503);
  const protocol = request.headers.get("x-forwarded-proto");
  if (protocol === "https" || protocol === "http") url.protocol = `${protocol}:`;
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname))
    return reply({ error: `HTTPS 주소에서 ${label} 발행을 이용해 주세요.` }, 403);
  const origin = url.origin;
  if (
    (request.method !== "GET" && request.headers.get("origin") !== origin) ||
    (request.headers.get("origin") && request.headers.get("origin") !== origin) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return reply({ error: "잘못된 발행 요청이에요." }, 403);
  const mode = url.searchParams.get("mode");
  if (mode !== "guest" && mode !== "member")
    return reply({ error: "이용 방식을 확인해 주세요." }, 400);
  try {
    let identity: string;
    let cookie = "";
    let expires = Date.now() + TTL;
    const connecting = request.method === "POST" && url.searchParams.get("op") === "connect";
    if (mode === "member") {
      const user = await getUserFromRequest(request);
      if (!user) return reply({ error: "마중물에 다시 로그인해 주세요." }, 401);
      const expectedUserId = url.searchParams.get("expectedUserId");
      if (expectedUserId && expectedUserId !== user.id)
        return reply({ error: "로그인 계정이 바뀌었어요. 화면을 새로고침한 뒤 다시 연결해 주세요." }, 409);
      identity = `member:${user.id}`;
    } else {
      let session = guest(request, secret, origin, cookieName);
      if (!session && !connecting)
        return reply({ error: `${label} 발행 연결이 만료됐어요. 다시 연결해 주세요.` }, 401);
      if (!session) {
        const nonce = randomBytes(24).toString("hex");
        const value = `${nonce}.${expires}`;
        session = {
          nonce,
          expiry: expires,
          value: `${value}.${sign(secret, `${origin}:${value}`)}`,
        };
        cookie = `${cookieName}=${session.value}; Path=/api/sns/${channel}; HttpOnly; SameSite=Strict; Max-Age=${TTL / 1000}${url.protocol === "https:" ? "; Secure" : ""}`;
      }
      expires = session.expiry;
      identity = `guest:${session.nonce}`;
    }
    if (connecting)
      return reply({ ok: true, expires }, 200, cookie ? { "Set-Cookie": cookie } : {});
    const path = url.searchParams.get("path") || "";
    if (!(channel === "naver" ? allowed : allowedSocial)(request.method, path))
      return reply({ error: "지원하지 않는 발행 요청이에요." }, 404);
    const uploading = channel === "social" && request.method === "POST" && path.endsWith("/media");
    const contentType = request.headers.get("content-type")?.split(";")[0] || "";
    if (uploading && !["video/mp4", "video/webm"].includes(contentType))
      return reply({ error: "MP4 또는 WebM 영상만 사용할 수 있어요." }, 415);
    if (uploading && Number(request.headers.get("content-length")) > VIDEO_LIMIT)
      return reply({ error: "영상은 100MB 이하만 사용할 수 있어요." }, 413);
    let size = 0;
    // Stream videos to the loopback worker; do not buffer 100 MB in the app process.
    const body = uploading
      ? request.body?.pipeThrough(
          new TransformStream({
            transform(chunk: Uint8Array, controller) {
              size += chunk.byteLength;
              if (size > VIDEO_LIMIT) {
                oversizedVideo = true;
                throw new Error("video_size");
              }
              controller.enqueue(chunk);
            },
          }),
        )
      : request.method === "POST"
        ? await readBody(request)
        : undefined;
    const response = await fetch(`${worker}${path}`, {
      method: request.method,
      headers: {
        Authorization: `Bearer ${secret}`,
        "X-SNS-Owner": sign(secret, `${origin}:${identity}`),
        "X-SNS-Member": mode === "member" ? "1" : "0",
        ...(channel === "naver" && mode === "guest" ? { "X-SNS-Expires": String(expires) } : {}),
        "Content-Type": uploading ? contentType : "application/json",
      },
      ...(body !== undefined ? { body } : {}),
      ...(uploading ? { duplex: "half" } : {}),
      signal: AbortSignal.timeout(uploading ? 140000 : 18000),
      redirect: "error",
    });
    return reply(await response.json(), response.status);
  } catch (error) {
    if (oversizedVideo) return reply({ error: "영상은 100MB 이하만 사용할 수 있어요." }, 413);
    if ((error as Error).message === "size") return reply({ error: "사진 용량이 너무 커요." }, 413);
    if ((error as Error).message === "content")
      return reply({ error: "JSON 요청이 필요해요." }, 415);
    return reply(
      {
        error: `서버의 ${label} 발행 연결을 확인하지 못했어요. 잠시 후 상태를 다시 확인해 주세요.`,
      },
      503,
    );
  }
}
