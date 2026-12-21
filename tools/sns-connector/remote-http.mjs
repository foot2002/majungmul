import { timingSafeEqual } from "node:crypto";
import { UserError } from "./protocol.mjs";
import { timedJob } from "./remote-watchdog.mjs";

export function remoteHandler(connector, browser, secret, log = console.info, { social = {}, media = null } = {}) {
  const services = [connector, ...Object.values(social)];
  const active = () => services.reduce((n, service) => n + service.locks.size, 0);
  return async (req, res) => {
    const reply = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value?.id && value?.status ? timedJob(value) : value));
    };
    const auth = Buffer.from(req.headers.authorization || ""),
      expected = Buffer.from(`Bearer ${secret}`);
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected))
      return reply(401, { error: "인증이 필요해요." });
    if (req.url === "/health" && req.method === "GET")
      return reply(200, {
        service: "majungmul-sns-worker",
        ready: true,
        active: active() + (media?.uploading.size || 0),
        channels: ["naver", ...Object.keys(social)],
      });
    const owner = req.headers["x-sns-owner"],
      member = req.headers["x-sns-member"];
    if (typeof owner !== "string" || !/^[a-f0-9]{64}$/.test(owner) || !["0", "1"].includes(member))
      return reply(403, { error: "발행 소유자를 확인하지 못했어요." });
    const session = { owner, member: member === "1" };
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const channel = /^\/sns\/(instagram|threads|facebook|youtube)(\/.*)$/.exec(url.pathname);
      const platform = channel?.[1];
      const service = platform ? social[platform] : connector;
      const adapter = platform ? service?.browser : browser;
      if (!service || !adapter) throw new UserError("지원하지 않는 SNS 채널이에요.", 404);
      if (channel) url.pathname = `/naver${channel[2]}`;
      if (platform && media) {
        if (req.method === "POST" && url.pathname === "/naver/media")
          return reply(201, await media.upload(session, platform, req));
        const mediaId = /^\/naver\/media\/([a-f0-9-]{36})$/.exec(url.pathname);
        if (req.method === "DELETE" && mediaId) {
          await media.remove(session, platform, mediaId[1]);
          return reply(200, { ok: true });
        }
      }
      let body = {};
      if (req.method === "POST") {
        if (!req.headers["content-type"]?.startsWith("application/json"))
          throw new UserError("JSON 요청이 필요해요.", 415);
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 16_000_000) throw new UserError("요청이 너무 커요.", 413);
          chunks.push(chunk);
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
        } catch {
          throw new UserError("요청 형식을 확인해 주세요.");
        }
        if (!body || typeof body !== "object" || Array.isArray(body))
          throw new UserError("요청 형식을 확인해 주세요.");
      }
      if (req.method === "GET" && url.pathname === "/naver/status") {
        const status = await service.status(session);
        return reply(200, {
          ...status,
          jobs: status.jobs.map(timedJob),
          capacity: { busy: active() >= 1 },
        });
      }
      if (req.method === "GET" && url.pathname === "/naver/requests")
        return reply(200, service.byRequest(session, url.searchParams.get("id")));
      if (req.method === "DELETE" && url.pathname === "/naver/account")
        return reply(200, await service.forget(session));
      const connecting = !platform && url.pathname === "/naver/connections";
      if (req.method === "POST" && (connecting || url.pathname === "/naver/jobs")) {
        const existing = [...service.jobs.values()].some(job => job.owner === session.owner && job.requestId === body.requestId);
        if (!existing && active() >= 1) throw new UserError("다른 SNS 발행 작업을 처리하고 있어요.", 429);
        if (connecting) {
          const expires = Number(req.headers["x-sns-expires"]);
          if (Number.isFinite(expires)) session.expires = expires;
          return reply(202, await connector.connect(session, body));
        }
        return reply(202, await service.create(session, body));
      }
      const match = /^\/naver\/jobs\/([\w-]{1,100})(?:\/(cancel|retry|screen|input))?$/.exec(
        url.pathname,
      );
      if (match) {
        const [, id, action] = match;
        const visible = service.get(session, id); // Ownership before browser access.
        if (req.method === "GET" && !action) return reply(200, visible);
        if (req.method === "POST" && action === "cancel")
          return reply(200, await service.cancel(session, id));
        if (req.method === "POST" && action === "retry")
          return reply(200, await service.retry(session, id));
        const job = service.jobs.get(id);
        if (req.method === "GET" && action === "screen")
          return reply(200, await adapter.screen(job));
        if (req.method === "POST" && action === "input") {
          const inputType = ["click", "text", "confirm", "key", "scroll"].includes(body.type) ? body.type : "unknown";
          const trace = (phase, details = {}) => {
            // Only fixed action categories/outcomes. Never log bodies, text, images,
            // coordinates, URLs, credentials, or provider error messages.
            try { log(JSON.stringify({ event: platform ? "sns_auth_input" : "naver_auth_input", ...(platform ? { platform } : {}), jobId: id, action: inputType, phase, ...details })); } catch {}
          };
          trace("received");
          try {
            const result = await adapter.input(job, body);
            const pointerEvents = Array.isArray(result.pointerEvents) ? result.pointerEvents.slice(0, 12)
              .filter(event => event && ['pointerdown','mousedown','focusout','focusin','pointerup','mouseup','click'].includes(event.type) && ['confirm','input','other'].includes(event.target))
              .map(event => ({ type: event.type, target: event.target, trusted: event.trusted === true })) : undefined;
            trace("completed", {
              ...(inputType === "text" ? { inputApplied: true } : {}),
              ...(typeof result.confirmationClick === "boolean" ? { confirmationClick: result.confirmationClick } : {}),
              ...(["confirm", "button", "input", "other"].includes(result.target) ? { target: result.target } : {}),
              ...(inputType === "click" ? {
                clickObserved: typeof result.clickObserved === "boolean" ? result.clickObserved : null,
                ...(typeof result.targetDisabled === "boolean" ? { targetDisabled: result.targetDisabled } : {}),
                ...(["next", "confirm", "other"].includes(result.buttonKind) ? { buttonKind: result.buttonKind } : {}),
              } : {}),
              ...(pointerEvents ? { pointerEvents } : {}),
            });
            return reply(200, result);
          } catch (error) {
            trace("failed", { status: error instanceof UserError ? error.status : 503 });
            throw error;
          }
        }
      }
      return reply(404, { error: "발행 요청을 찾지 못했어요." });
    } catch (error) {
      return reply(error instanceof UserError ? error.status : 503, {
        error:
          error instanceof UserError && error.status === 429
            ? "서버가 다른 발행 작업을 처리하고 있어요. 작업이 끝나면 발행 버튼이 다시 활성화돼요."
            : error instanceof UserError
              ? error.message
              : "서버의 SNS 화면을 처리하지 못했어요. 잠시 후 다시 확인해 주세요.",
      });
    }
  };
}
