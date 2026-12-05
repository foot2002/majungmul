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
      value: { state: "ready", url: "https://replicate.delivery/files/video.mp4" },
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
});
