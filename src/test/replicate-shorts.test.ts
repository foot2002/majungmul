import { describe, expect, it, vi } from "vitest";
import {
  createReplicateShortsService,
  makeReplicateTicket,
  readReplicateTicket,
  replicateVideoConfiguration,
  isReplicateVideoUrl,
} from "../lib/ai/replicate-shorts.server";

const env = { LLM_ENABLED: "true", REPLICATE_API_KEY: "private-replicate-key" };
const id = "abc123abc123abc123abc123ab";
const input = {
  requestId: "a6db9acb-6227-4fdc-8db9-21922594a798",
  image: "data:image/jpeg;base64,AAAA",
  facts: { name: "", area: "", hours: "", topic: "따뜻한 음식", menus: [] },
  visual: "Gentle steam rises from the existing hot dish.",
};
describe("Replicate image-to-video shorts", () => {
  it("accepts the user's KEY alias, defaults to 480p, and rejects unsupported model/resolution settings", () => {
    expect(replicateVideoConfiguration(env)).toEqual({ video: true, videoResolution: "480p" });
    expect(
      replicateVideoConfiguration({
        LLM_ENABLED: "true",
        REPLICATE_API_TOKEN: "token",
        REPLICATE_VIDEO_RESOLUTION: "720p",
      }).videoResolution,
    ).toBe("720p");
    for (const change of [
      { LLM_ENABLED: "false" },
      { REPLICATE_API_KEY: "" },
      { REPLICATE_VIDEO_MODEL: "other/model" },
      { REPLICATE_VIDEO_RESOLUTION: "1080p" },
    ])
      expect(replicateVideoConfiguration({ ...env, ...change }).video).toBe(false);
    expect(JSON.stringify(replicateVideoConfiguration(env))).not.toContain(env.REPLICATE_API_KEY);
  });
  it("sends the actual photo once for concurrent duplicate submissions and retains only a signed receipt", async () => {
    const service = createReplicateShortsService();
    const fetcher = vi.fn(async () =>
      Response.json({ id, status: "starting", input, logs: "secret" }),
    );
    const [a, b] = await Promise.all([
      service.submit(input, env, fetcher),
      service.submit(input, env, fetcher),
    ]);
    expect(a).toEqual(b);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.replicate.com/v1/models/wan-video/wan-2.2-i2v-fast/predictions");
    expect(JSON.parse(String(init.body)).input).toMatchObject({
      image: input.image,
      resolution: "480p",
      num_frames: 81,
      frames_per_second: 16,
      interpolate_output: false,
      disable_safety_checker: false,
    });
    expect(JSON.stringify(a)).not.toMatch(/secret|AAAA|private-replicate-key/);
    expect(a.ok && readReplicateTicket(a.value.ticket, env.REPLICATE_API_KEY)?.id).toBe(id);
    const changed = await service.submit({ ...input, visual: "Different motion" }, env, fetcher);
    expect(changed.ok).toBe(false);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("never blindly repeats a paid POST after an uncertain response", async () => {
    const service = createReplicateShortsService();
    const fetcher = vi.fn(async () => {
      throw new Error("private upstream details");
    });
    const a = await service.submit(input, env, fetcher);
    const b = await service.submit(input, env, fetcher);
    expect(a).toEqual(b);
    expect(a.ok).toBe(false);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.stringify(a)).not.toContain("private upstream");
  });
  it("uses the same prediction for polling and handles running, success and failed/canceled results", async () => {
    const service = createReplicateShortsService();
    const ticket = makeReplicateTicket(id, env.REPLICATE_API_KEY);
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ status: "starting" }))
      .mockResolvedValueOnce(Response.json({ status: "processing" }))
      .mockResolvedValueOnce(
        Response.json({
          status: "succeeded",
          output: "https://replicate.delivery/files/video.mp4",
        }),
      )
      .mockResolvedValueOnce(Response.json({ status: "failed", error: "private provider body" }))
      .mockResolvedValueOnce(Response.json({ status: "canceled" }));
    expect(await service.poll(ticket, env, fetcher)).toEqual({
      ok: true,
      value: { state: "queued" },
    });
    expect(await service.poll(ticket, env, fetcher)).toEqual({
      ok: true,
      value: { state: "running" },
    });
    expect(await service.poll(ticket, env, fetcher)).toEqual({
      ok: true,
      value: { state: "ready", url: `/api/shorts/video?ticket=${encodeURIComponent(ticket)}` },
    });
    for (let i = 0; i < 2; i++) {
      const failed = await service.poll(ticket, env, fetcher);
      expect(failed.ok && failed.value.state).toBe("failed");
      expect(JSON.stringify(failed)).not.toContain("private provider");
    }
    for (const [url, options] of fetcher.mock.calls) {
      expect(url).toBe(`https://api.replicate.com/v1/predictions/${id}`);
      expect(options.method).toBeUndefined();
      expect(options.redirect).toBe("error");
    }
  });
  it("rejects forged/expired receipts before network access and unsafe output URLs", async () => {
    const service = createReplicateShortsService();
    const ticket = makeReplicateTicket(id, env.REPLICATE_API_KEY);
    const fetcher = vi.fn(async () =>
      Response.json({ status: "succeeded", output: "http://127.0.0.1/private" }),
    );
    expect((await service.poll(ticket + "x", env, fetcher)).ok).toBe(false);
    expect(
      (await service.poll(makeReplicateTicket(id, env.REPLICATE_API_KEY, 0), env, fetcher)).ok,
    ).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await service.poll(ticket, env, fetcher)).ok).toBe(false);
    for (const url of [
      "https://replicate.delivery.evil.test/a",
      "http://replicate.delivery/a",
      "https://x@replicate.delivery/a",
      "https://replicate.delivery:1234/a",
      "https://bucket.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com.evil.test/a",
      "https://bucket.invalid-account.r2.cloudflarestorage.com/a",
    ])
      expect(isReplicateVideoUrl(url)).toBe(false);
    expect(isReplicateVideoUrl("https://tjzk.replicate.delivery/a.mp4")).toBe(true);
  });
  it("sanitizes provider failures and validates photo inputs before any paid call", async () => {
    const service = createReplicateShortsService();
    const fetcher = vi.fn(async () => new Response("private-replicate-key", { status: 402 }));
    expect(
      (await service.submit({ ...input, image: "http://localhost/photo" }, env, fetcher)).ok,
    ).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    const result = await service.submit(input, env, fetcher);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain("크레딧");
    expect(JSON.stringify(result)).not.toContain("private-replicate-key");
    const funded = vi.fn(async () => Response.json({ id }));
    expect((await service.submit(input, env, funded)).ok).toBe(true);
    expect(funded).toHaveBeenCalledOnce();
  });
  it("recovers completed R2 output without exposing its signed URL or resubmitting generation", async () => {
    const service = createReplicateShortsService();
    const ticket = makeReplicateTicket(id, env.REPLICATE_API_KEY);
    const output =
      "https://ai-gateway-outputs.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/object?signature=private-storage-signature";
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ status: "succeeded", output }));
    expect(await service.poll(ticket, env, fetcher)).toEqual({
      ok: true,
      value: { state: "ready", url: `/api/shorts/video?ticket=${encodeURIComponent(ticket)}` },
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.method).toBeUndefined();
  });
});

describe("same-origin completed video delivery", () => {
  const output =
    "https://ai-gateway-outputs.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/object?signature=private";
  const bytes = Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from("ftypisom"),
    Buffer.alloc(60),
  ]);
  function fixture() {
    const ticket = makeReplicateTicket(id, env.REPLICATE_API_KEY);
    const request = (headers?: HeadersInit) =>
      new Request(`https://app.test/api/shorts/video?ticket=${ticket}`, headers ? { headers } : {});
    const fetcher = vi.fn<typeof fetch>(async (url) =>
      String(url) === output
        ? new Response(bytes, { headers: { "Content-Type": "video/mp4" } })
        : Response.json({ status: "succeeded", output }),
    );
    return { service: createReplicateShortsService(), request, fetcher };
  }
  it("delivers CORS-free MP4 bytes without forwarding API credentials to storage", async () => {
    const { service, request, fetcher } = fixture();
    const response = await service.download(request(), env, fetcher);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ redirect: "error" });
    expect(fetcher.mock.calls[1]?.[1]?.headers).toBeUndefined();
  });
  it.each([
    ["bytes=0-1", 0, 1],
    ["bytes=8-", 8, 71],
    ["bytes=-12", 60, 71],
    ["bytes=0-999", 0, 71],
  ])("supports browser seeking with %s", async (range, start, end) => {
    const { service, request, fetcher } = fixture();
    const response = await service.download(request({ Range: range }), env, fetcher);
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(`bytes ${start}-${end}/${bytes.length}`);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes.subarray(start, end + 1));
  });
  it("rejects invalid tickets before fetching, and never fetches an arbitrary provider output", async () => {
    const { service, request, fetcher } = fixture();
    expect(
      (
        await service.download(
          new Request("https://app.test/api/shorts/video?ticket=forged&url=http://127.0.0.1"),
          env,
          fetcher,
        )
      ).status,
    ).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      Response.json({ status: "succeeded", output: "http://169.254.169.254/metadata" }),
    );
    expect((await service.download(request(), env, fetcher)).status).toBe(502);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it.each([
    new Response("redirect", { status: 302, headers: { Location: "http://127.0.0.1" } }),
    new Response("<html>invalid</html>", { headers: { "Content-Type": "text/html" } }),
    new Response("not an mp4", { headers: { "Content-Type": "video/mp4" } }),
    new Response(bytes, {
      headers: { "Content-Type": "video/mp4", "Content-Length": String(25 * 1024 * 1024) },
    }),
  ])("rejects redirects, non-video and oversized storage responses", async (upstream) => {
    const { service, request, fetcher } = fixture();
    fetcher
      .mockResolvedValueOnce(Response.json({ status: "succeeded", output }))
      .mockResolvedValueOnce(upstream);
    const response = await service.download(request(), env, fetcher);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("private");
  });
  it("rejects an oversized stream even without a content length", async () => {
    const { service, request, fetcher } = fixture();
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(25 * 1024 * 1024));
      },
      cancel,
    });
    fetcher
      .mockResolvedValueOnce(Response.json({ status: "succeeded", output }))
      .mockResolvedValueOnce(new Response(body, { headers: { "Content-Type": "video/mp4" } }));
    expect((await service.download(request(), env, fetcher)).status).toBe(502);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
