import { afterEach, expect, it, vi } from "vitest";
import { OfficialClient, OfficialError } from "@/lib/sns/official-client";

afterEach(() => vi.unstubAllGlobals());

it("uses only the official same-origin endpoint and cookie-owned member/guest scope", async () => {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: new URL(url, "https://app.test"), init });
    return Response.json({ configured: true, connected: false, accounts: [], jobs: [] });
  });
  await new OfficialClient(false, "threads").status();
  await new OfficialClient(true, "facebook").select("page-7");
  expect(calls[0]!.url.pathname).toBe("/api/sns/official");
  expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
    mode: "guest",
    platform: "threads",
    action: "status",
  });
  expect(calls[1]!.url.searchParams.get("mode")).toBe("member");
  expect(calls[1]!.init).toMatchObject({
    method: "POST",
    credentials: "same-origin",
    body: '{"accountId":"page-7"}',
  });
  expect(calls[0]!.init.headers).not.toHaveProperty("Authorization");
});

it("uploads bytes and publishes only opaque media IDs with explicit YouTube choices", async () => {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: new URL(url, "https://app.test"), init });
    return Response.json(
      calls.length === 1 ? { id: "video-1" } : { id: "job-1", status: "queued" },
    );
  });
  const client = new OfficialClient(true, "youtube");
  const blob = new Blob(["mp4"], { type: "video/mp4" });
  expect(await client.upload(blob)).toEqual({ id: "video-1" });
  const post = {
    requestId: "request-1",
    title: "오늘",
    text: "가게",
    mediaIds: ["video-1"],
    madeForKids: false,
    alteredContent: true,
  };
  await client.publish(post);
  expect(calls[0]!.init.body).toBe(blob);
  expect(calls[0]!.init.headers).toEqual({ "Content-Type": "video/mp4" });
  expect(JSON.parse(String(calls[1]!.init.body))).toEqual(post);
});

it("looks up an existing request without re-posting when the response was lost", async () => {
  const calls: { url: URL; method: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: new URL(url, "https://app.test"), method: init.method! });
    return Response.json({ id: "job-1", requestId: "old + id", status: "uncertain" });
  });
  await new OfficialClient(false, "instagram").lookup("old + id");
  expect(calls[0]!.method).toBe("GET");
  expect(calls[0]!.url.searchParams.get("requestId")).toBe("old + id");
  expect(calls[0]!.url.searchParams.get("action")).toBe("job");
});

it("requests full-window OAuth URLs with a mode-specific return path and no browser token", async () => {
  const requests: RequestInit[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    requests.push(init);
    return Response.json({ url: "https://www.facebook.com/dialog/oauth?state=opaque" });
  });
  const guest = await new OfficialClient(false, "facebook").connect();
  await new OfficialClient(true, "youtube").connect();
  expect(guest.url).toBe("https://www.facebook.com/dialog/oauth?state=opaque");
  expect(JSON.parse(String(requests[0]!.body))).toEqual({ returnPath: "/?mode=guest" });
  expect(JSON.parse(String(requests[1]!.body))).toEqual({ returnPath: "/" });
});

it("preserves safe server errors but never exposes raw transport or HTML errors", async () => {
  const client = new OfficialClient(true, "facebook");
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "지금은 이 채널 연결을 준비 중이에요." }, { status: 503 }),
  );
  await expect(client.status()).rejects.toMatchObject({
    message: "지금은 이 채널 연결을 준비 중이에요.",
    status: 503,
  });
  vi.stubGlobal("fetch", async () => new Response("<html>internal stack</html>", { status: 502 }));
  await expect(client.status()).rejects.toBeInstanceOf(OfficialError);
  await expect(client.status()).rejects.not.toThrow("internal stack");
  vi.stubGlobal("fetch", async () => {
    throw new Error("token=private-secret");
  });
  await expect(client.status()).rejects.toMatchObject({ status: 0 });
  await expect(client.status()).rejects.not.toThrow("private-secret");
});
