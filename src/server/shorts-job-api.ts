import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { z } from "zod";
import { GUEST_COOKIE, resolveCaller } from "./ai-access";
import { SESSION_COOKIE } from "./auth";
import { ownerOf } from "./ai-usage";
import { shortsCompletionService } from "./shorts-completion";
import { serverRendererAvailable } from "./shorts-encoder";
import { createShortsJobs, RenderError, renderInputSchema } from "./shorts-jobs";
import { runShortsPipeline } from "./shorts-pipeline";

const jobs = createShortsJobs(
  join(process.env["SHORTS_JOB_DIR"] || process.env["STATE_DIRECTORY"] || tmpdir(), "mj-shorts-v1"),
  runShortsPipeline,
);
const cleanup = setInterval(() => {
  try {
    jobs.purge();
  } catch {
    /* The next submission also purges expired work. */
  }
}, 60 * 60_000);
cleanup.unref();
const payload = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("start"), id: z.string().uuid(), input: renderInputSchema })
    .strict(),
  z
    .object({ action: z.enum(["status", "result", "cancel", "retry"]), id: z.string().uuid() })
    .strict(),
]);
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (status: number, message: string, notAccepted = false) =>
  Response.json(
    { error: message, ...(notAccepted ? { code: "SHORTS_NOT_ACCEPTED" } : {}) },
    { status, headers },
  );
const maxBytes = 15 * 1024 * 1024;

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) return null;
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function handleShortsJob(request: Request) {
  if (
    request.headers.get("x-mj-shorts") !== "1" ||
    request.headers.get("content-type") !== "application/json" ||
    (request.headers.get("sec-fetch-site") &&
      request.headers.get("sec-fetch-site") !== "same-origin")
  )
    return error(403, "요청을 확인해 주세요.", true);
  if (Number(request.headers.get("content-length")) > maxBytes)
    return error(413, "사진 크기를 줄여 주세요.");
  const caller = await resolveCaller(request);
  if (!caller) return error(401, "쇼츠를 시작한 계정으로 다시 로그인해 주세요.", true);
  const owner = ownerOf(caller);
  const parsed = payload.safeParse(await readBody(request).catch(() => null));
  if (!parsed.success) return error(400, "쇼츠의 사진과 설정을 확인해 주세요.");
  const { id, action } = parsed.data;
  const missing = () => error(404, "보관된 작업을 찾을 수 없어요. 다시 시작해 주세요.");
  let admissionAttempted = false;
  try {
    if (action === "result") {
      const path = jobs.result(owner, id);
      if (!path) return missing();
      const { size } = await stat(path);
      return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
        headers: { ...headers, "Content-Type": "video/mp4", "Content-Length": String(size) },
      });
    }
    let status;
    if (action === "start" || action === "retry") {
      if (!(await shortsCompletionService().pending(caller, id))) return missing();
      if (!(await serverRendererAvailable()))
        return error(503, "서버 합성을 준비하지 못했어요.", action === "start");
      // Only session and forwarded client metadata survive the HTTP request. A browser disconnect
      // must neither keep the body alive nor abort provider calls already accepted by the server.
      const metadata = new Headers();
      for (const name of ["x-real-ip", "x-forwarded-for"]) {
        const value = request.headers.get(name);
        if (value) metadata.set(name, value);
      }
      const guest = caller.kind === "guest";
      if (guest) metadata.set("x-majungmul-mode", "guest");
      // A member session expiring mid-job must not fall back to an unrelated guest allowance.
      const cookies = (request.headers.get("cookie") || "")
        .split(/;\s*/)
        .filter(
          (part) =>
            part.startsWith(SESSION_COOKIE + "=") || (guest && part.startsWith(GUEST_COOKIE + "=")),
        );
      metadata.set("cookie", cookies.join("; "));
      const context = new Request(new URL(request.url).origin, { headers: metadata });
      // A failure after this point may have left accepted work behind. Only failures
      // before admission can explicitly tell the client to release its start receipt.
      admissionAttempted = true;
      status =
        parsed.data.action === "start"
          ? jobs.start(owner, id, parsed.data.input, context)
          : jobs.retry(owner, id, context);
    } else status = action === "cancel" ? jobs.cancel(owner, id) : jobs.status(owner, id);
    return status ? Response.json(status, { headers }) : missing();
  } catch (reason) {
    return reason instanceof RenderError
      ? error(409, reason.message)
      : error(503, "서버 작업을 확인하지 못했어요. 다시 시도해 주세요.", action === "start" && !admissionAttempted);
  }
}
