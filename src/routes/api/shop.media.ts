import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getUserFromRequest, json } from "@/server/auth";
import { mediaFileService } from "@/server/media-files";
import { MediaStorageError, mediaStorageConfig } from "@/server/media-storage";

const uuid = z.string().uuid();
export async function handleShopMedia(request: Request) {
  const reply = (data: unknown, status = 200) =>
    json(data, { status, headers: { "Cache-Control": "no-store, private" } });
  try {
    const url = new URL(request.url);
    const proto = request.headers.get("x-forwarded-proto");
    if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
    if (
      request.headers.get("sec-fetch-site") === "cross-site" ||
      (request.method !== "GET" && request.headers.get("origin") !== url.origin)
    )
      return reply({ error: "잘못된 파일 요청이에요." }, 403);
    const user = await getUserFromRequest(request);
    if (!user || url.searchParams.get("mode") === "guest")
      return reply({ error: "로그인 후 파일을 보관할 수 있어요." }, 401);
    if (request.method === "GET" && url.searchParams.get("action") === "config")
      return reply({ enabled: Boolean(mediaStorageConfig()) });
    if (!mediaStorageConfig()) throw new MediaStorageError("파일 보관 연결을 준비 중이에요.", 503);
    const service = mediaFileService();
    if (request.method === "GET") {
      if (url.searchParams.get("action") === "access") {
        const result = await service.access(
          user.id,
          uuid.parse(url.searchParams.get("id")),
          url.searchParams.get("download") === "1",
        );
        return reply(result);
      }
      const at = url.searchParams.get("before"),
        id = url.searchParams.get("beforeId");
      const before =
        at && id ? { at: z.string().datetime().parse(at), id: uuid.parse(id) } : undefined;
      return reply(await service.list(user.id, before));
    }
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return reply({ error: "JSON 요청이 필요해요." }, 415);
    // Small JSON metadata only. File bytes go directly to a signed S3 upload.
    const reader = request.body?.getReader();
    let text = "",
      size = 0;
    if (reader) {
      const decoder = new TextDecoder();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 16384) {
          await reader.cancel();
          return reply({ error: "파일 정보가 너무 커요." }, 413);
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    }
    const body = JSON.parse(text || "{}");
    if (body.accountId !== user.id)
      return reply({ error: "로그인 계정이 바뀌었어요. 현재 계정에서 다시 저장해 주세요." }, 409);
    if (body.action === "reserve") return reply(await service.reserve(user.id, body.file));
    if (body.action === "complete")
      return reply({ file: await service.complete(user.id, uuid.parse(body.id)) });
    return reply({ error: "지원하지 않는 파일 요청이에요." }, 400);
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return reply({ error: "파일 정보를 확인해 주세요." }, 400);
    if (error instanceof MediaStorageError) return reply({ error: error.message }, error.status);
    // Never log signed URLs, database strings, credentials, filenames or response bodies.
    console.error("[shop.media]", error instanceof Error ? error.name : "StorageError");
    return reply({ error: "파일 보관에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." }, 503);
  }
}
export const Route = createFileRoute("/api/shop/media")({
  server: {
    handlers: {
      GET: ({ request }) => handleShopMedia(request),
      POST: ({ request }) => handleShopMedia(request),
    },
  },
});
