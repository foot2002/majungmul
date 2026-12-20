import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SocialClient, type SocialPlatform } from "@/lib/sns/social-client";
const channels: SocialPlatform[] = ["instagram", "threads", "facebook", "youtube"];
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const post = {
  requestId: "request-12345678",
  target: "shop",
  title: "가게",
  text: "소개",
  photos: ["photo"],
  visibility: "public" as const,
  remember: false,
};
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it.each(channels)(
  "%s routes status, publication, authentication and video through same-origin server only",
  async (platform) => {
    const calls: { path: string | null; init: RequestInit | undefined }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (raw: string, init: RequestInit | undefined) => {
        const url = new URL(raw, window.location.origin);
        expect(url.pathname).toBe("/api/sns/social");
        expect(url.origin).toBe(window.location.origin);
        expect(init?.credentials).toBe("same-origin");
        expect(new Headers(init?.headers).has("Authorization")).toBe(false);
        expect(url.searchParams.get("mode")).toBe("guest");
        calls.push({ path: url.searchParams.get("path"), init });
        if (url.searchParams.get("op") === "config") return json({ enabled: true });
        if (url.searchParams.get("op") === "connect")
          return json({ expires: Date.now() + 7200000 });
        if (url.searchParams.get("path") === "/health") return json({ channels });
        return json({ id: "fixture-job", jobs: [] });
      }),
    );
    const client = new SocialClient(false, platform);
    await client.status();
    await client.publish(post);
    await client.screen("fixture-job");
    await client.input("fixture-job", "frame", { type: "text", text: "user supplied" });
    const video = new Blob(["fixture"], { type: "video/mp4" });
    await client.upload(video);
    await client.removeMedia("media-id");
    expect(client.isRemote).toBe(true);
    expect(calls.map((c) => c.path)).toContain(`/sns/${platform}/jobs/fixture-job/input`);
    expect(calls.find((c) => c.path === `/sns/${platform}/media`)?.init?.body).toBe(video);
  },
);
it("a missing server configuration never falls back to a PC connector", async () => {
  const fetchMock = vi.fn(async () => json({ enabled: false }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(new SocialClient(false, "instagram").status()).rejects.toThrow("서버 SNS 발행");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("does not replay a lost publication or authentication input", async () => {
  let writes = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (raw: string) => {
      const url = new URL(raw, window.location.origin);
      if (url.searchParams.get("op") === "config") return json({ enabled: true });
      if (url.searchParams.get("op") === "connect") return json({ expires: Date.now() + 7200000 });
      writes++;
      throw new Error("network lost");
    }),
  );
  const client = new SocialClient(true, "threads");
  await expect(client.publish(post)).rejects.toThrow("서버의 SNS");
  expect(writes).toBe(1);
  await expect(client.input("job", "frame", { type: "key", key: "Enter" })).rejects.toThrow();
  expect(writes).toBe(2);
});
