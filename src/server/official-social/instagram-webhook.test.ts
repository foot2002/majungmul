// @vitest-environment node
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { handleInstagramWebhook } from "./instagram-webhook";

const endpoint = "https://dev.example/api/sns/instagram/webhook";
const env = {
  INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "separate-webhook-verification-value",
  INSTAGRAM_CLIENT_SECRET: "test-meta-app-secret",
};
const payload = JSON.stringify({
  object: "instagram",
  entry: [{ id: "account-id", time: 123, changes: [] }],
});
function verification(overrides: Record<string, string> = {}) {
  const params = new URLSearchParams({
    "hub.mode": "subscribe",
    "hub.verify_token": env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
    "hub.challenge": "00012345",
    ...overrides,
  });
  return new Request(`${endpoint}?${params}`);
}
function notification(body = payload, secret = env.INSTAGRAM_CLIENT_SECRET) {
  return new Request(endpoint, {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
    },
  });
}

describe("Instagram webhook verification", () => {
  it("returns the exact challenge as plain text without requiring a member session", async () => {
    const response = await handleInstagramWebhook(verification(), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("00012345");
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it.each(["", "incorrect", env.INSTAGRAM_CLIENT_SECRET])(
    "rejects an incorrect verification token (%s)",
    async (token) => {
      const response = await handleInstagramWebhook(
        verification({ "hub.verify_token": token }),
        env,
      );
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain(env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN);
    },
  );
  it.each([{ "hub.mode": "unsubscribe" }, { "hub.challenge": "" }])(
    "rejects incomplete or unsupported verification parameters %j",
    async (params) => {
      expect((await handleInstagramWebhook(verification(params), env)).status).toBe(400);
    },
  );
  it("rejects ambiguous duplicate verification parameters", async () => {
    const request = verification();
    expect(
      (await handleInstagramWebhook(new Request(`${request.url}&hub.verify_token=other`), env))
        .status,
    ).toBe(400);
  });
  it.each(["INSTAGRAM_WEBHOOK_VERIFY_TOKEN", "INSTAGRAM_CLIENT_SECRET"])(
    "fails closed when %s is missing",
    async (key) => {
      expect((await handleInstagramWebhook(verification(), { ...env, [key]: "" })).status).toBe(
        503,
      );
    },
  );
});

describe("Instagram webhook notifications", () => {
  it("acknowledges a signed Instagram notification without a browser session", async () => {
    const response = await handleInstagramWebhook(notification(), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("EVENT_RECEIVED");
  });
  it.each([undefined, "sha256=invalid", `sha256=${"0".repeat(64)}`])(
    "rejects missing or invalid signatures (%s)",
    async (signature) => {
      const request = new Request(endpoint, {
        method: "POST",
        body: payload,
        headers: signature ? { "x-hub-signature-256": signature } : {},
      });
      expect((await handleInstagramWebhook(request, env)).status).toBe(403);
    },
  );
  it("rejects a notification signed with the verification token instead of the app secret", async () => {
    expect(
      (await handleInstagramWebhook(notification(payload, env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN), env))
        .status,
    ).toBe(403);
  });
  it("verifies the original bytes instead of parsed and reserialized JSON", async () => {
    const request = notification();
    const altered = new Request(endpoint, {
      method: "POST",
      body: `${payload}\n`,
      headers: request.headers,
    });
    expect((await handleInstagramWebhook(altered, env)).status).toBe(403);
    expect((await handleInstagramWebhook(notification(`${payload}\n`), env)).status).toBe(200);
  });
  it.each([
    "{",
    "null",
    JSON.stringify({ object: "page", entry: [] }),
    JSON.stringify({ object: "instagram" }),
  ])("rejects malformed or unrelated signed payloads (%s)", async (body) => {
    expect((await handleInstagramWebhook(notification(body), env)).status).toBe(400);
  });
  it("rejects oversized streamed bodies even without Content-Length", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode("a".repeat(600_000)));
        controller.enqueue(encoder.encode("b".repeat(600_000)));
        controller.close();
      },
    });
    const request = new Request(endpoint, {
      method: "POST",
      body,
      duplex: "half",
      headers: { "x-hub-signature-256": `sha256=${"0".repeat(64)}` },
    } as RequestInit);
    expect((await handleInstagramWebhook(request, env)).status).toBe(413);
  });
  it("rejects oversized Content-Length before reading a body", async () => {
    const request = notification();
    request.headers.set("content-length", "2000000");
    expect((await handleInstagramWebhook(request, env)).status).toBe(413);
  });
  it("limits supported methods", async () => {
    const response = await handleInstagramWebhook(new Request(endpoint, { method: "PUT" }), env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
  });
});
