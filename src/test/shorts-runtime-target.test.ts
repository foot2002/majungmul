// @vitest-environment node
import { expect, it } from "vitest";
import { shortsRuntimeAliases } from "../../vite.config";

it.each([undefined, "cloudflare-module", "lovable-fetch-bundle"])(
  "bundles a browser-render fallback for the %s Worker preset",
  async (preset) => {
    const aliases = shortsRuntimeAliases("build", preset);
    const mapped = (id: string) => aliases.find((alias) => alias.find.test(id))?.replacement;
    for (const module of ["@/server/shorts-encoder", "@/server/shorts-job-api"])
      expect(mapped(module)?.replace(/\\/g, "/")).toMatch(/\/src\/server\/shorts-worker\.ts$/);
    expect(mapped("@/server/shorts-completion")).toBeUndefined();
    expect(mapped("@/lib/ai/replicate-shorts.server")).toBeUndefined();
  },
);

it("keeps the real native job pipeline for the Node build and local development", () => {
  expect(shortsRuntimeAliases("build", "node-server")).toEqual([]);
  expect(shortsRuntimeAliases("serve", undefined)).toEqual([]);
});

it("advertises browser recording and declines direct job requests on a Worker", async () => {
  const worker = await import("../server/shorts-worker");
  expect(await worker.serverRendererAvailable()).toBe(false);
  const response = await worker.handleShortsJob(
    new Request("https://app.test/api/shorts/video", { method: "POST" }),
  );
  expect(response.status).toBe(501);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ error: expect.stringContaining("브라우저"), code: "SHORTS_NOT_ACCEPTED" });
});
