import { createHmac, timingSafeEqual } from "node:crypto";
import { officialEnvironment } from "./config";

const MAX_BODY_BYTES = 1024 * 1024;

function text(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

async function readBody(request: Request): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export async function handleInstagramWebhook(
  request: Request,
  environment: Record<string, string | undefined> = officialEnvironment(),
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST")
    return text("Method not allowed", 405, { allow: "GET, POST" });

  const verifyToken = environment["INSTAGRAM_WEBHOOK_VERIFY_TOKEN"]?.trim();
  const appSecret = environment["INSTAGRAM_CLIENT_SECRET"]?.trim();
  if (!verifyToken || !appSecret) return text("Webhook not configured", 503);

  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const names = ["hub.mode", "hub.verify_token", "hub.challenge"];
    if (names.some((name) => params.getAll(name).length !== 1))
      return text("Invalid verification request", 400);
    const challenge = params.get("hub.challenge")!;
    if (params.get("hub.mode") !== "subscribe" || !challenge || challenge.length > 2048)
      return text("Invalid verification request", 400);
    const provided = Buffer.from(params.get("hub.verify_token")!);
    const expected = Buffer.from(verifyToken);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected))
      return text("Verification failed", 403);
    return text(challenge);
  }

  const signature = request.headers.get("x-hub-signature-256") || "";
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature)) return text("Invalid signature", 403);
  let raw: Buffer | null;
  try {
    raw = await readBody(request);
  } catch {
    return text("Invalid request body", 400);
  }
  if (raw === null) return text("Request body too large", 413);
  const expected = createHmac("sha256", appSecret).update(raw).digest();
  const provided = Buffer.from(signature.slice(7), "hex");
  if (!timingSafeEqual(provided, expected)) return text("Invalid signature", 403);
  try {
    const payload = JSON.parse(raw.toString("utf8"));
    if (!payload || payload.object !== "instagram" || !Array.isArray(payload.entry))
      return text("Invalid Instagram event", 400);
  } catch {
    return text("Invalid JSON", 400);
  }
  // Publishing does not consume DM/comment events. Acknowledge verified deliveries
  // without storing personal payloads or changing any member's account or posts.
  return text("EVENT_RECEIVED");
}
