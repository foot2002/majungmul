import http from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Connector } from "./service.mjs";
import { SeleniumBrowser } from "./browser.mjs";
import { UserError, digest } from "./protocol.mjs";
import { ConnectorSessions } from "./sessions.mjs";
import { PLATFORMS } from "./social-protocol.mjs";
import { MediaStore } from "./media-store.mjs";
import { SocialConnector } from "./social-service.mjs";
import { SocialBrowser } from "./social-browser.mjs";

export function allowedOrigins(value = "") {
  const list = [
    "http://localhost:5173",
    "http://localhost:5180",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5180",
    ...value.split(",").filter(Boolean),
  ];
  return new Set(
    list.map((raw) => {
      const url = new URL(raw.trim());
      if (
        url.origin !== raw.trim() ||
        (url.protocol !== "https:" &&
          !(["localhost", "127.0.0.1"].includes(url.hostname) && url.protocol === "http:"))
      )
        throw new Error("SNS_APP_ORIGINS에는 HTTPS 주소 또는 localhost 주소만 지정하세요.");
      return url.origin;
    }),
  );
}
async function readJson(req, max = 16_000_000) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new UserError("JSON 요청이 필요해요.", 415);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > max) throw new UserError("요청이 너무 커요.", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new UserError("잘못된 요청이에요.");
  }
}
export async function verifyMember(origin, ticket) {
  if (typeof ticket !== "string" || !/^[a-f0-9]{64}$/.test(ticket))
    throw new UserError("마중물에 다시 로그인해 주세요.", 401);
  const response = await fetch(`${origin}/api/sns/member-ticket`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "redeem", ticket }),
  });
  const member = await response.json();
  if (
    !response.ok ||
    member.origin !== origin ||
    typeof member.userId !== "string" ||
    !member.userId
  )
    throw new UserError("회원 연결이 만료됐어요. 다시 연결해 주세요.", 401);
  return member.userId;
}
export function createServer(
  connector,
  {
    origins = allowedOrigins(),
    verify = verifyMember,
    sessions = new ConnectorSessions(),
    social = {},
    media = null,
    isReady = () => true,
  } = {},
) {
  return http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    try {
      const port = req.socket.localPort;
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host))
        throw new UserError("허용되지 않은 주소예요.", 403);
      const origin = req.headers.origin;
      if (!origins.has(origin)) throw new UserError("허용된 마중물 화면에서 연결해 주세요.", 403);
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Private-Network", "true");
        res.writeHead(204);
        res.end();
        return;
      }
      const url = new URL(req.url, "http://127.0.0.1");
      if (!isReady())
        throw new UserError("SNS 실행기를 준비하고 있어요. 잠시 후 다시 연결해 주세요.", 503);
      if (req.method === "GET" && url.pathname === "/health")
        return send(200, {
          service: "majungmul-sns-connector",
          version: 3,
          sessionHandshake: true,
          channels: ["naver", ...Object.keys(social)],
        });
      if (req.method === "POST" && url.pathname === "/auth/connect") {
        const body = await readJson(req, 2048);
        if (!body || !["guest", "member"].includes(body.mode))
          throw new UserError("잘못된 연결 요청이에요.");
        const member = body.mode === "member";
        const verifiedOwner = member
          ? digest(`${origin}:member:${await verify(origin, body.ticket)}`)
          : null;
        const connected = await sessions.connect(origin, member, verifiedOwner, body.resumeToken);
        return send(200, { service: "majungmul-sns-connector", version: 3, ...connected });
      }
      const session = sessions.get(req.headers.authorization?.replace(/^Bearer /, ""), origin);
      if (!session) throw new UserError("SNS 실행기에 다시 연결해 주세요.", 401);
      const channel =
        /^\/sns\/(instagram|threads|facebook|youtube)\/(status|account|media|jobs|requests)(?:\/([a-f0-9-]{36})(?:\/(cancel|retry))?)?$/.exec(
          url.pathname,
        );
      if (channel) {
        const [, platform, action, id, operation] = channel,
          service = social[platform];
        if (!service) throw new UserError("SNS 실행기를 새 버전으로 다시 실행해 주세요.", 409);
        if (action === "media" && media && !operation) {
          if (req.method === "POST" && !id)
            return send(201, await media.upload(session, platform, req));
          if (req.method === "DELETE" && id) {
            await media.remove(session, platform, id);
            return send(200, { ok: true });
          }
        }
        if (!id && req.method === "GET" && action === "status")
          return send(200, await service.status(session));
        if (!id && req.method === "DELETE" && action === "account")
          return send(200, await service.forget(session));
        if (!id && req.method === "GET" && action === "requests")
          return send(200, service.byRequest(session, url.searchParams.get("id")));
        if (!id && req.method === "POST" && action === "jobs")
          return send(202, await service.create(session, await readJson(req)));
        if (id && action === "jobs") {
          if (req.method === "GET" && !operation) return send(200, service.get(session, id));
          if (req.method === "POST" && operation) {
            await readJson(req, 512);
            return send(200, await service[operation](session, id));
          }
        }
      }
      if (req.method === "GET" && url.pathname === "/naver/status")
        return send(200, await connector.status(session));
      if (req.method === "DELETE" && url.pathname === "/naver/account")
        return send(200, await connector.forget(session));
      if (req.method === "POST" && url.pathname === "/naver/connections")
        return send(202, await connector.connect(session, await readJson(req, 4096)));
      if (req.method === "POST" && url.pathname === "/naver/jobs")
        return send(202, await connector.create(session, await readJson(req)));
      if (req.method === "GET" && url.pathname === "/naver/requests")
        return send(200, connector.byRequest(session, url.searchParams.get("id")));
      const job = /^\/naver\/jobs\/([a-f0-9-]{36})(\/(?:cancel|retry))?$/.exec(url.pathname);
      if (job && req.method === "GET" && !job[2]) return send(200, connector.get(session, job[1]));
      if (job && req.method === "POST" && job[2]) {
        await readJson(req, 512);
        return send(
          200,
          await connector[job[2] === "/retry" ? "retry" : "cancel"](session, job[1]),
        );
      }
      return send(404, { error: "지원하지 않는 요청이에요." });
    } catch (e) {
      send(e instanceof UserError ? e.status : 500, {
        error:
          e instanceof UserError
            ? e.message
            : "SNS 실행기에서 처리하지 못했어요. 연결 상태를 확인해 주세요.",
      });
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const root = process.env.SNS_CONNECTOR_HOME || join(homedir(), ".majungmul-sns-v3");
  const browser = new SeleniumBrowser(root),
    connector = new Connector(root, browser);
  const media = new MediaStore(root);
  const sessions = new ConnectorSessions(root);
  const social = {},
    socialBrowsers = [];
  for (const platform of Object.keys(PLATFORMS)) {
    const directory = join(root, "channels", platform);
    const adapter = new SocialBrowser(directory, platform);
    socialBrowsers.push(adapter);
    social[platform] = new SocialConnector(directory, platform, adapter, media);
  }
  let ready = false;
  const server = createServer(connector, {
    origins: allowedOrigins(process.env.SNS_APP_ORIGINS),
    sessions,
    social,
    media,
    isReady: () => ready,
  });
  // Claim the exclusive port BEFORE touching profiles, receipts or unfinished uploads.
  // Starting a second helper must never clean up the first helper's active work.
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(43127, "127.0.0.1", resolve);
    });
  } catch {
    console.error("SNS 실행기 포트 43127을 확인해 주세요. 이미 실행 중인 실행기가 있을 수 있어요.");
    process.exit(1);
  }
  const stop = async () => {
    server.close();
    await browser.shutdown();
    await Promise.allSettled(socialBrowsers.map((adapter) => adapter.shutdown()));
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await connector.init();
    await media.init();
    await sessions.init();
    for (const service of Object.values(social)) await service.init();
    ready = true;
    const cleanup = setInterval(() => {
      void media.prune().catch(() => {});
    }, 60000);
    cleanup.unref();
    console.log(
      "마중물 SNS 실행기 준비 완료 · 네이버·인스타그램·스레드·페이스북 페이지·유튜브 쇼츠",
    );
  } catch {
    console.error("SNS 실행기 저장소를 초기화하지 못했어요. 폴더 권한을 확인해 주세요.");
    server.close();
    process.exitCode = 1;
  }
}
