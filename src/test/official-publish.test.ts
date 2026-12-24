import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import {
  OfficialPanel,
  mountOfficialPublish,
  publishOfficialSelected,
  resetOfficialPublish,
  officialVideoAvailability,
  type OfficialContext,
} from "@/majungmul/official-publish";
import type { OfficialJob, OfficialPlatform, OfficialStatus } from "@/lib/sns/official-client";
vi.mock("@/majungmul/shorts-studio", () => ({ completedShorts: vi.fn(() => null) }));
import { completedShorts } from "@/majungmul/shorts-studio";
vi.mock("@/lib/sns/official-media-cache", () => ({
  cacheOfficialVideo: vi.fn(),
  readOfficialVideo: vi.fn(),
}));
import {
  cacheOfficialVideo,
  readOfficialVideo,
  type OfficialMediaEntry,
} from "@/lib/sns/official-media-cache";

type Call = {
  platform: OfficialPlatform;
  action: string;
  init: RequestInit;
  query: URLSearchParams;
};
let calls: Call[], panels: OfficialPanel[];
const connected = (): OfficialStatus => ({
  configured: true,
  connected: true,
  accounts: [{ id: "page-1", name: "우리 가게" }],
  selectedAccountId: "page-1",
  jobs: [],
});
const job = (status: OfficialJob["status"], requestId = "request-1"): OfficialJob => ({
  id: "job-1",
  requestId,
  platform: "threads",
  status,
  message: status === "done" ? "게시 완료" : "처리 중",
  createdAt: 1,
  updatedAt: 2,
  ...(status === "done" ? { url: "https://www.threads.net/@shop/post/1" } : {}),
});
let handler: (call: Call) => Promise<Response> | Response;
function context(overrides: Partial<OfficialContext> = {}): OfficialContext {
  return {
    account: "guest",
    flow: {},
    getDraft: () => ({ title: "가게 소개", text: "오늘도 따뜻한 한 끼", photos: [] }),
    persist: vi.fn(async () => true),
    ...overrides,
  };
}
beforeEach(() => {
  vi.spyOn(window, "open").mockReturnValue(null);
  calls = [];
  panels = [];
  vi.stubGlobal("crypto", webcrypto);
  vi.mocked(completedShorts).mockReturnValue(null);
  const media = new Map<string, Blob>();
  vi.mocked(cacheOfficialVideo)
    .mockReset()
    .mockImplementation(async (blob, scope, name) => {
      const entry: OfficialMediaEntry = {
        ...scope,
        id: crypto.randomUUID(),
        expiresAt: Date.now() + 7200000,
        ...(name ? { name } : {}),
      };
      media.set(entry.id, blob);
      return entry;
    });
  vi.mocked(readOfficialVideo)
    .mockReset()
    .mockImplementation(async (entry, scope) =>
      entry.account === scope.account &&
      entry.flowId === scope.flowId &&
      entry.sourceKey === scope.sourceKey &&
      entry.expiresAt > Date.now()
        ? media.get(entry.id) || null
        : null,
    );
  document.body.innerHTML = '<section id="official-publish-panel"></section>';
  handler = (call) =>
    Response.json(
      call.action === "status" || call.action === "select" || call.action === "disconnect"
        ? connected()
        : call.action === "media"
          ? { id: "media-1" }
          : job(
              "queued",
              call.init.body ? JSON.parse(String(call.init.body)).requestId : "request-1",
            ),
    );
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const query = new URL(url, "https://app.test").searchParams;
    const call = {
      platform: query.get("platform") as OfficialPlatform,
      action: query.get("action")!,
      init,
      query,
    };
    calls.push(call);
    return handler(call);
  });
});
afterEach(() => {
  panels.forEach((panel) => panel.detach());
  mountOfficialPublish(null, null);
  resetOfficialPublish();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function mount(platform: OfficialPlatform, ctx = context()) {
  const panel = new OfficialPanel(ctx, platform);
  panels.push(panel);
  panel.mount(document.getElementById("official-publish-panel")!);
  await waitFor(() => expect(document.body.textContent).not.toContain("연결을 확인하고 있어요"));
  return { panel, ctx };
}

it("checks the actual outgoing copy before a direct publish can write media or posts", async () => {
  const validateDraft = vi.fn(() => false);
  const { panel } = await mount("threads", context({ validateDraft }));
  await expect(panel.publish()).rejects.toThrow("글을 확인");
  expect(validateDraft).toHaveBeenCalledWith("threads", expect.objectContaining({
    title: "가게 소개", text: "오늘도 따뜻한 한 끼",
  }));
  expect(calls.filter(call => ["media", "publish"].includes(call.action))).toHaveLength(0);
});
const click = (action: string) =>
  fireEvent.click(document.querySelector(`[data-official="${action}"]`)!);
const change = (name: string, value: string) =>
  fireEvent.change(document.querySelector(`[name="official-${name}"]`)!, { target: { value } });

it("opens Google channel change from a connected YouTube sheet without deleting the old connection", async () => {
  document.getElementById("official-publish-panel")!.dataset["sheet"] = "v2";
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  handler = call => Response.json(call.action === "connect"
    ? { url: "https://accounts.google.com/o/oauth2/v2/auth?state=fixture" }
    : connected());
  await mount("youtube", context({ account: "member-a@example.invalid" }));
  await waitFor(() => expect(document.body.textContent).toContain("우리 가게"));
  const button = document.querySelector<HTMLButtonElement>('[data-official="connect"]');
  expect(button).not.toBeNull();
  fireEvent.click(button!);
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(calls.filter(call => call.action === "disconnect")).toHaveLength(0);
  expect(calls.find(call => call.action === "connect")?.query.get("mode")).toBe("member");
  expect(calls.filter(call => call.action === "publish")).toHaveLength(0);
});

it("propagates disconnect to the publishing list and disables posting until connected", async () => {
  document.getElementById("official-publish-panel")!.dataset["sheet"] = "v2";
  const onConnection = vi.fn();
  handler = call => Response.json(call.action === "disconnect"
    ? { configured: true, connected: false, accounts: [], jobs: [] }
    : connected());
  await mount("youtube", context({ onConnection }));
  await waitFor(() => expect(document.body.textContent).toContain("우리 가게"));
  const button = document.querySelector<HTMLButtonElement>('[data-official="disconnect"]');
  expect(button).not.toBeNull();
  fireEvent.click(button!);
  await waitFor(() => expect(onConnection).toHaveBeenLastCalledWith("youtube",
    expect.objectContaining({ connected: false })));
  expect(document.querySelector('[data-official="publish"]')).toBeNull();
  expect(document.querySelector<HTMLButtonElement>('[data-official="connect"]')!.disabled).toBe(false);
});

it("restores the generated video for the channel list without requiring an open sheet", async () => {
  const flowId = crypto.randomUUID();
  const blob = new Blob(["generated video"], { type: "video/mp4" });
  const entry = await cacheOfficialVideo(blob, { account: "member-a", flowId, sourceKey: "photo-a" });
  const flow = { officialMediaCache: { flowId, generated: entry, platforms: {} } };
  const onMediaReady = vi.fn();
  let sourceKey = "photo-a";
  const ctx = context({ account: "member-a", flow, onMediaReady,
    videoSourceKey: () => sourceKey, getVideo: () => null });
  mountOfficialPublish(ctx, null);
  await waitFor(() => expect(onMediaReady).toHaveBeenCalled());
  expect(officialVideoAvailability("youtube", ctx.account, flow)).toBe("ready");
  expect(calls.some(call => call.action === "publish")).toBe(false);
  sourceKey = "other-photo";
  mountOfficialPublish(ctx, null);
  await waitFor(() => expect(officialVideoAvailability("youtube", ctx.account, flow)).toBe("unavailable"));
  mountOfficialPublish({ ...ctx, account: "member-b" }, null);
  expect(officialVideoAvailability("youtube", "member-b", flow)).not.toBe("ready");
});

it.each(["expired", "missing"])("does not enable YouTube from %s cached video metadata", async kind => {
  const flowId = crypto.randomUUID();
  const entry = await cacheOfficialVideo(new Blob(["video"], { type: "video/mp4" }),
    { account: "guest", flowId, sourceKey: "photo" });
  if (kind === "expired") entry.expiresAt = Date.now() - 1;
  else entry.id = crypto.randomUUID();
  const onMediaReady = vi.fn();
  const flow = { officialMediaCache: { flowId, generated: entry, platforms: {} } };
  mountOfficialPublish(context({ flow,
    videoSourceKey: () => "photo", getVideo: () => null, onMediaReady }), null);
  await waitFor(() => expect(onMediaReady).toHaveBeenCalled());
  expect(officialVideoAvailability("youtube", "guest", flow)).toBe("unavailable");
});

it("disables connect and publish when the operator has not configured the official app", async () => {
  handler = () => Response.json({ configured: false, connected: false, accounts: [], jobs: [] });
  await mount("instagram");
  expect(document.body.textContent).toContain("지금은 이 채널 연결을 준비 중이에요.");
  expect(document.querySelector<HTMLButtonElement>('[data-official="connect"]')!.disabled).toBe(
    true,
  );
  expect(document.querySelector<HTMLButtonElement>('[data-official="publish"]')!.disabled).toBe(
    true,
  );
  expect(document.querySelector('input[type="password"]')).toBeNull();
});

it("requires explicit Facebook Page selection before issuing a publish", async () => {
  let selected = false;
  handler = (call) => {
    if (call.action === "select") selected = true;
    if (call.action === "publish")
      return Response.json(job("queued", JSON.parse(String(call.init.body)).requestId));
    return Response.json({
      ...connected(),
      selectedAccountId: selected ? "page-2" : undefined,
      accounts: [
        { id: "page-1", name: "첫째" },
        { id: "page-2", name: "둘째" },
      ],
    });
  };
  const { panel } = await mount("facebook");
  await expect(panel.publish()).rejects.toThrow("선택");
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(0);
  change("account", "page-2");
  await waitFor(() =>
    expect(document.querySelector<HTMLSelectElement>('[name="official-account"]')!.value).toBe(
      "page-2",
    ),
  );
  await panel.publish();
  expect(calls.find((call) => call.action === "select")!.init.body).toBe('{"accountId":"page-2"}');
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(1);
});

it("persists the request before submitting and never converts queued jobs into timer-based success", async () => {
  const ctx = context();
  let saved = false;
  ctx.persist = vi.fn(async () => {
    saved = true;
    return true;
  });
  handler = (call) => {
    if (call.action === "publish") {
      expect(saved).toBe(true);
      expect(JSON.stringify(ctx.flow)).toContain(JSON.parse(String(call.init.body)).requestId);
      return Response.json(job("queued", JSON.parse(String(call.init.body)).requestId));
    }
    return Response.json(call.action === "status" ? connected() : job("publishing"));
  };
  const { panel } = await mount("threads", ctx);
  await panel.publish();
  vi.useFakeTimers();
  panel.detach();
  panel.mount(document.getElementById("official-publish-panel")!);
  await vi.advanceTimersByTimeAsync(120000);
  expect(document.querySelector("[data-official-status]")?.getAttribute("data-status")).not.toBe(
    "done",
  );
  expect(document.querySelector("[data-official-link]")).toBeNull();
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(1);
});

it("keeps a lost-response receipt across remount and checks that request without re-posting", async () => {
  handler = (call) => {
    if (call.action === "publish") throw new Error("transport lost");
    return call.action === "job"
      ? Response.json({ error: "기록 없음" }, { status: 404 })
      : Response.json(connected());
  };
  const ctx = context(),
    { panel } = await mount("threads", ctx);
  await expect(panel.publish()).rejects.toThrow();
  expect(JSON.stringify(ctx.flow)).toContain("requestId");
  panel.detach();
  const restored = new OfficialPanel(ctx, "threads");
  panels.push(restored);
  restored.mount(document.getElementById("official-publish-panel")!);
  await waitFor(() => expect(calls.some((call) => call.action === "job")).toBe(true));
  await expect(restored.publish()).rejects.toThrow("게시");
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(1);
  expect(document.querySelector('[data-official="check"]')).not.toBeNull();
  expect(document.querySelector('[data-official="publish"]')).toBeNull();
});

it("preflights every selected channel before publishing any of them", async () => {
  const onSelect = vi.fn();
  const ctx = context({ onSelect });
  mountOfficialPublish(ctx, "threads");
  const naverPublish = vi.fn();
  await expect(publishOfficialSelected(["threads", "youtube"], naverPublish)).rejects.toThrow("영상");
  expect(naverPublish).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenCalledWith("youtube");
  expect(calls.filter((call) => ["publish", "media"].includes(call.action))).toHaveLength(0);
});

it("publishes the prepared Naver request only after every selected official channel is ready", async () => {
  mountOfficialPublish(context(), "threads");
  const naverPublish = vi.fn(async () => {
    expect(calls.some(call => call.action === "status")).toBe(true);
    expect(calls.filter(call => call.action === "publish")).toHaveLength(0);
  });
  await publishOfficialSelected(["threads"], naverPublish);
  expect(naverPublish).toHaveBeenCalledTimes(1);
  expect(calls.filter(call => call.action === "publish")).toHaveLength(1);
});

it("requires a real MP4 and both YouTube choices then sends the completed video", async () => {
  const { panel } = await mount("youtube");
  await expect(panel.publish()).rejects.toThrow("영상");
  const blob = new Blob(["video"], { type: "video/mp4" });
  vi.mocked(completedShorts).mockReturnValue({ blob, url: "blob:test", extension: "mp4" });
  await expect(panel.publish()).rejects.toThrow("아동용");
  change("kids", "false");
  change("altered", "true");
  await panel.publish();
  expect(calls.find((call) => call.action === "media")!.init.body).toBe(blob);
  expect(
    JSON.parse(String(calls.find((call) => call.action === "publish")!.init.body)),
  ).toMatchObject({ mediaIds: ["media-1"], madeForKids: false, alteredContent: true });
});

it("does not send when saving the pending receipt fails", async () => {
  const { panel } = await mount("threads", context({ persist: async () => false }));
  await expect(panel.publish()).rejects.toThrow("저장");
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(0);
});

it("only presents a publication link after a provider reports completion", async () => {
  handler = (call) =>
    Response.json(
      call.action === "status"
        ? connected()
        : job("done", JSON.parse(String(call.init.body)).requestId),
    );
  const { panel } = await mount("threads");
  await panel.publish();
  expect(document.querySelector("[data-official-status]")?.getAttribute("data-status")).toBe(
    "done",
  );
  expect(document.querySelector("[data-official-link]")?.getAttribute("href")).toBe(
    "https://www.threads.net/@shop/post/1",
  );
});

it("ignores late results from the previous account after the context changes", async () => {
  let release: (value: Response) => void = () => {};
  const old = context({ account: "old@shop.test", onJob: vi.fn() });
  handler = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  mountOfficialPublish(old, "threads");
  const current = context({ account: "new@shop.test", onJob: vi.fn() });
  handler = () =>
    Response.json({
      ...connected(),
      accounts: [{ id: "new", name: "새 가게" }],
      selectedAccountId: "new",
    });
  mountOfficialPublish(current, "threads");
  await waitFor(() => expect(document.body.textContent).toContain("새 가게"));
  release(
    Response.json({
      ...connected(),
      accounts: [{ id: "old", name: "이전 가게" }],
      jobs: [job("done")],
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.body.textContent).not.toContain("이전 가게");
  expect(old.onJob).not.toHaveBeenCalled();
  expect(current.onJob).not.toHaveBeenCalled();
});

it("uses only a video owned by the current context even when a previous shorts video exists", async () => {
  vi.mocked(completedShorts).mockReturnValue({
    blob: new Blob(["stale"], { type: "video/mp4" }),
    url: "blob:old",
    extension: "mp4",
  });
  const { panel } = await mount("youtube", context({ getVideo: () => null }));
  await expect(panel.publish()).rejects.toThrow("영상");
  expect(calls.filter((call) => ["publish", "media"].includes(call.action))).toHaveLength(0);
});

it("retains the submitted draft snapshot when the editable draft changes during the request", async () => {
  const ctx = context();
  let text = "처음 글";
  ctx.getDraft = () => ({ title: "제목", text, photos: [] });
  handler = (call) => {
    if (call.action === "publish") {
      text = "나중 글";
      return Response.json(job("done", JSON.parse(String(call.init.body)).requestId));
    }
    return Response.json(connected());
  };
  const { panel } = await mount("threads", ctx);
  await panel.publish();
  expect(ctx.flow).toMatchObject({
    officialReceipts: { threads: { draft: { title: "제목", text: "처음 글" } } },
  });
});

it("converts selected local photos to JPEG and contains tall Instagram pictures inside a supported ratio", async () => {
  const sources: string[] = [];
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 200;
      naturalHeight = 2000;
      onload: (() => void) | null = null;
      set src(value: string) {
        sources.push(value);
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  const paint = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    paint as unknown as CanvasRenderingContext2D,
  );
  const sizes: number[][] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback,
    type,
  ) {
    sizes.push([this.width, this.height]);
    callback(new Blob(["jpeg"], { type: type || "" }));
  });
  const photos = ["data:image/png;base64,cGhvdG8=", "blob:current-photo"];
  const { panel } = await mount(
    "instagram",
    context({ getDraft: () => ({ title: "제목", text: "사진 글", photos }) }),
  );
  await panel.publish();
  expect(sources).toEqual(photos);
  expect(sizes).toEqual([
    [1152, 1440],
    [1152, 1440],
  ]);
  expect(paint.drawImage.mock.calls[0]!.slice(1)).toEqual([504, 0, 144, 1440]);
  const media = calls.filter((call) => call.action === "media");
  expect(media).toHaveLength(2);
  expect(media.every((call) => (call.init.body as Blob).type === "image/jpeg")).toBe(true);
  const post = JSON.parse(String(calls.find((call) => call.action === "publish")!.init.body));
  expect(post.mediaIds).toEqual(["media-1", "media-1"]);
  expect(post).not.toHaveProperty("photos");
});

it.each([
  ["external", ["https://untrusted.test/photo.jpg"]],
  ["over-limit", Array(6).fill("data:image/jpeg;base64,cGhvdG8=")],
] as const)("blocks %s image inputs before upload or publish", async (_label, photos) => {
  const { panel } = await mount(
    "instagram",
    context({ getDraft: () => ({ title: "제목", text: "글", photos: [...photos] }) }),
  );
  await expect(panel.publish()).rejects.toThrow("사진");
  expect(calls.filter((call) => ["publish", "media"].includes(call.action))).toHaveLength(0);
});

it("stops polling when detached and resumes reading the same job when remounted", async () => {
  const { panel } = await mount("threads");
  await panel.publish();
  panel.detach();
  vi.useFakeTimers();
  const before = calls.length;
  await vi.advanceTimersByTimeAsync(10000);
  expect(calls).toHaveLength(before);
  panel.mount(document.getElementById("official-publish-panel")!);
  await vi.advanceTimersByTimeAsync(2000);
  expect(calls.some((call) => call.action === "job")).toBe(true);
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(1);
});

it("does not label a done response without a provider link as completed", async () => {
  handler = (call) =>
    Response.json(
      call.action === "status"
        ? connected()
        : { ...job("done", JSON.parse(String(call.init.body)).requestId), url: undefined },
    );
  const { panel } = await mount("threads");
  await panel.publish();
  expect(document.querySelector("[data-official-status]")?.getAttribute("data-status")).toBe(
    "uncertain",
  );
  expect(document.querySelector("[data-official-link]")).toBeNull();
});

it("waits for draft persistence before requesting OAuth and navigates the full window", async () => {
  let save: (value: boolean) => void = () => {};
  const persist = new Promise<boolean>((resolve) => {
    save = resolve;
  });
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://www.facebook.com/dialog/oauth?state=bound" }
        : { ...connected(), connected: false },
    );
  await mount("facebook", context({ persist: () => persist }));
  click("connect");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls.filter((call) => call.action === "connect")).toHaveLength(0);
  save(true);
  await waitFor(() =>
    expect(assign).toHaveBeenCalledWith("https://www.facebook.com/dialog/oauth?state=bound"),
  );
});

it("invalidates an in-flight upload on account reset before any publish or new-flow mutation", async () => {
  let release: (value: Response) => void = () => {};
  handler = (call) =>
    call.action === "media"
      ? new Promise<Response>((resolve) => {
          release = resolve;
        })
      : Response.json(connected());
  const ctx = context();
  mountOfficialPublish(ctx, "threads");
  await waitFor(() => expect(document.body.textContent).toContain("우리 가게"));
  change("mode", "file");
  fireEvent.change(document.querySelector('[name="official-video"]')!, {
    target: { files: [new File(["video"], "shop.mp4", { type: "video/mp4" })] },
  });
  const pending = publishOfficialSelected(["threads"]);
  const rejected = expect(pending).rejects.toThrow("계정");
  await waitFor(() => expect(calls.some((call) => call.action === "media")).toBe(true));
  resetOfficialPublish();
  release(Response.json({ id: "old-owner-media" }));
  await rejected;
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(0);
  expect(ctx.flow).not.toHaveProperty("officialReceipts");
});

it("preserves a selected MP4 and YouTube choices across a full OAuth reload", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://accounts.google.com/o/oauth2/auth" }
        : { ...connected(), connected: false },
    );
  const ctx = context({ videoSourceKey: () => "shop-photo-topic", getVideo: () => null });
  const { panel } = await mount("youtube", ctx);
  change("mode", "file");
  fireEvent.change(document.querySelector('[name="official-video"]')!, {
    target: { files: [new File(["local mp4"], "my-video.mp4", { type: "video/mp4" })] },
  });
  change("kids", "false");
  change("altered", "true");
  click("connect");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  const restoredFlow = JSON.parse(JSON.stringify(ctx.flow));
  panel.invalidate();
  handler = (call) =>
    Response.json(
      call.action === "status"
        ? connected()
        : call.action === "media"
          ? { id: "restored-video" }
          : job("queued", JSON.parse(String(call.init.body)).requestId),
    );
  const restored = await mount(
    "youtube",
    context({ flow: restoredFlow, videoSourceKey: () => "shop-photo-topic", getVideo: () => null }),
  );
  expect(document.querySelector<HTMLSelectElement>('[name="official-mode"]')!.value).toBe("file");
  expect(document.body.textContent).toContain("my-video.mp4");
  await restored.panel.publish();
  expect((calls.find((call) => call.action === "media")!.init.body as Blob).size).toBe(9);
  expect(
    JSON.parse(String(calls.find((call) => call.action === "publish")!.init.body)),
  ).toMatchObject({ madeForKids: false, alteredContent: true, mediaIds: ["restored-video"] });
});

it("preserves the generated video while connecting Instagram in photo mode and rejects a changed source", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  const blob = new Blob(["current video"], { type: "video/mp4" });
  const ctx = context({ getVideo: () => blob, videoSourceKey: () => "original-source" });
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://www.instagram.com/oauth/authorize" }
        : { ...connected(), connected: false },
    );
  const { panel } = await mount("instagram", ctx);
  click("connect");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(cacheOfficialVideo).toHaveBeenCalledWith(
    blob,
    expect.objectContaining({ account: "guest", sourceKey: "original-source" }),
    expect.any(String),
  );
  panel.invalidate();
  const flow = JSON.parse(JSON.stringify(ctx.flow));
  handler = () => Response.json(connected());
  const wrong = await mount(
    "youtube",
    context({ flow, getVideo: () => null, videoSourceKey: () => "changed-source" }),
  );
  await expect(wrong.panel.publish()).rejects.toThrow("영상");
  wrong.panel.invalidate();
  const restored = await mount(
    "youtube",
    context({ flow, getVideo: () => null, videoSourceKey: () => "original-source" }),
  );
  change("kids", "false");
  change("altered", "true");
  expect((await restored.panel.prepare()).blobs).toEqual([blob]);
});

it.each(["guest", "member@example.invalid"])(
  "uploads the selected shorts for %s after returning from Threads login",
  async (account) => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      assign,
    });
    const blob = new Blob(["completed shorts"], { type: "video/mp4" });
    const ctx = context({
      account,
      getVideo: () => blob,
      videoSourceKey: () => "current-draft",
      flow: {
        officialMediaCache: {
          flowId: crypto.randomUUID(),
          platforms: {
            threads: { mode: "generated", madeForKids: "", alteredContent: "" },
          },
        },
      },
    });
    const originalHandler = handler;
    handler = (call) =>
      Response.json(
        call.action === "connect"
          ? { url: "https://www.threads.com/oauth/authorize" }
          : { ...connected(), connected: false },
      );
    const first = await mount("threads", ctx);
    click("connect");
    await waitFor(() => expect(assign).toHaveBeenCalled());
    first.panel.invalidate();
    handler = originalHandler;
    calls = [];
    const restored = await mount(
      "threads",
      context({
        account,
        flow: JSON.parse(JSON.stringify(ctx.flow)),
        getVideo: () => null,
        videoSourceKey: () => "current-draft",
      }),
    );
    await restored.panel.publish();
    expect(calls.filter((call) => call.action === "media")).toHaveLength(1);
    expect(calls.find((call) => call.action === "media")!.init.body).toBe(blob);
    const published = calls.find((call) => call.action === "publish")!;
    expect(published.query.get("mode")).toBe(
      account === "guest" ? "guest" : "member",
    );
    expect(JSON.parse(String(published.init.body))).toMatchObject({
      mediaIds: ["media-1"],
    });
  },
);

it("stays on the page when a prepared video cannot be cached before OAuth", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  vi.mocked(cacheOfficialVideo).mockRejectedValue(
    new Error("준비한 영상을 임시 저장하지 못했어요."),
  );
  handler = () => Response.json({ ...connected(), connected: false });
  await mount("threads", context({ getVideo: () => new Blob(["video"], { type: "video/mp4" }) }));
  click("connect");
  await waitFor(() => expect(document.body.textContent).toContain("임시 저장"));
  expect(assign).not.toHaveBeenCalled();
  expect(calls.filter((call) => call.action === "connect")).toHaveLength(0);
});

it("polls every queued channel in the active flow while pausing all reads outside its screen", async () => {
  const onJob = vi.fn();
  const ctx = context({ onJob });
  handler = (call) =>
    Response.json(
      call.action === "status"
        ? connected()
        : {
            ...job(
              call.action === "job" ? "done" : "queued",
              call.init.body ? JSON.parse(String(call.init.body)).requestId : "request-1",
            ),
            platform: call.platform,
            id: `job-${call.platform}`,
          },
    );
  mountOfficialPublish(ctx, "threads");
  await publishOfficialSelected(["threads", "facebook"]);
  vi.useFakeTimers();
  mountOfficialPublish(null, null);
  const pausedCount = calls.length;
  await vi.advanceTimersByTimeAsync(10000);
  expect(calls).toHaveLength(pausedCount);
  mountOfficialPublish(ctx, "threads");
  await vi.advanceTimersByTimeAsync(2000);
  expect(
    onJob.mock.calls
      .filter(([, value]) => value.status === "done")
      .map(([platform]) => platform)
      .sort(),
  ).toEqual(["facebook", "threads"]);
});

it("saves another channel's selected video before starting OAuth on the visible photo channel", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://www.instagram.com/oauth/authorize" }
        : { ...connected(), connected: false },
    );
  const ctx = context({ videoSourceKey: () => "shared-flow-source", getVideo: () => null });
  mountOfficialPublish(ctx, "youtube");
  await waitFor(() => expect(document.querySelector('[data-official="connect"]')).not.toBeNull());
  change("mode", "file");
  const file = new File(["youtube mp4"], "youtube.mp4", { type: "video/mp4" });
  fireEvent.change(document.querySelector('[name="official-video"]')!, {
    target: { files: [file] },
  });
  change("kids", "false");
  change("altered", "true");
  mountOfficialPublish(ctx, "instagram");
  await waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('[data-official="connect"]')!.disabled).toBe(
      false,
    ),
  );
  click("connect");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(cacheOfficialVideo).toHaveBeenCalledWith(
    file,
    expect.objectContaining({ sourceKey: "shared-flow-source" }),
    "youtube.mp4",
  );
  expect(ctx.flow).toMatchObject({
    officialMediaCache: {
      platforms: {
        youtube: {
          mode: "file",
          madeForKids: "false",
          alteredContent: "true",
          file: { name: "youtube.mp4" },
        },
      },
    },
  });
});

it("does not cache unrelated generated media from account management", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://www.facebook.com/dialog/oauth" }
        : { ...connected(), connected: false },
    );
  await mount(
    "facebook",
    context({ manageOnly: true, getVideo: () => new Blob(["unrelated"], { type: "video/mp4" }) }),
  );
  click("connect");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(cacheOfficialVideo).not.toHaveBeenCalled();
});

it("keeps a restored but unopened channel's video alive through another OAuth connection", async () => {
  const assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });
  const scope = { account: "guest", flowId: crypto.randomUUID(), sourceKey: "same-source" };
  const blob = new File(["saved video"], "hidden.mp4", { type: "video/mp4" });
  const entry = await cacheOfficialVideo(blob, scope, blob.name);
  const flow = {
    officialMediaCache: {
      flowId: scope.flowId,
      platforms: {
        youtube: { mode: "file", madeForKids: "false", alteredContent: "true", file: entry },
      },
    },
  };
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://www.instagram.com/oauth/authorize" }
        : { ...connected(), connected: false },
    );
  await mount(
    "instagram",
    context({ flow, videoSourceKey: () => scope.sourceKey, getVideo: () => null }),
  );
  click("connect");
  await waitFor(() => expect(assign).toHaveBeenCalled());
  expect(cacheOfficialVideo).toHaveBeenCalledTimes(2);
  expect(flow.officialMediaCache.platforms.youtube.file.id).not.toBe(entry.id);
});

it("blocks emoji-heavy Threads text at the shared provider limit before uploading or publishing any channel", async () => {
  const ctx = context({
    getDraft: (platform) => ({
      title: "제목",
      text: platform === "threads" ? "😀".repeat(126) : "가게 글",
      photos: [],
    }),
  });
  mountOfficialPublish(ctx, "threads");
  await expect(publishOfficialSelected(["facebook", "threads"])).rejects.toThrow("500");
  expect(document.body.textContent).toContain("504/500");
  expect(calls.filter((call) => ["publish", "media"].includes(call.action))).toHaveLength(0);
});

it.each(['webm','oversized'])('can connect with a selected MP4 when the unused generated video is %s', async kind => {
  const assign=vi.fn();
  vi.spyOn(window,'location','get').mockReturnValue({...window.location,assign});
  const unsupported = kind === 'webm' ? new Blob(['webm'],{type:'video/webm'}) : new Blob(['large'],{type:'video/mp4'});
  if(kind === 'oversized')Object.defineProperty(unsupported,'size',{value:101*1024*1024});
  vi.mocked(cacheOfficialVideo).mockImplementation(async(blob,scope,name)=>{
    if(blob.type!=='video/mp4'||blob.size>100*1024*1024)throw new Error('unsupported generated video');
    return {...scope,id:crypto.randomUUID(),expiresAt:Date.now()+7200000,name:name||''};
  });
  handler=call=>Response.json(call.action==='connect'?{url:'https://accounts.google.com/o/oauth2/v2/auth'}:{...connected(),connected:false});
  await mount('youtube',context({getVideo:()=>unsupported}));
  change('mode','file');
  const selected=new File(['mp4'],'own.mp4',{type:'video/mp4'});
  fireEvent.change(document.querySelector('[name="official-video"]')!,{target:{files:[selected]}});
  click('connect');
  await waitFor(()=>expect(assign).toHaveBeenCalled());
  expect(cacheOfficialVideo).toHaveBeenCalledWith(selected,expect.anything(),'own.mp4');
  expect(vi.mocked(cacheOfficialVideo).mock.calls.some(([blob])=>blob===unsupported)).toBe(false);
});

it("reserves a popup during the click and updates the original draft only after verifying the matching result", async () => {
  let release!: () => void;
  const persist = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const onConnection = vi.fn();
  const attempt = "a".repeat(64);
  const popup = { closed: false, close: vi.fn(), opener: window, location: { replace: vi.fn() } };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  const channels: TestChannel[] = [];
  class TestChannel extends EventTarget {
    constructor(readonly name: string) {
      super();
      channels.push(this);
    }
    postMessage = vi.fn();
    close = vi.fn();
  }
  vi.stubGlobal("BroadcastChannel", TestChannel);
  handler = (call) =>
    Response.json(
      call.action === "connect"
        ? { url: "https://accounts.google.com/o/oauth2/v2/auth", attempt }
        : { ...connected(), connected: !!call.query.get("attempt") },
    );
  await mount("youtube", context({ persist, onConnection }));
  click("connect");
  expect(open).toHaveBeenCalledTimes(1);
  expect(popup.opener).toBe(null);
  await waitFor(() => expect(persist).toHaveBeenCalled());
  expect(popup.location.replace).not.toHaveBeenCalled();
  release();
  await waitFor(() => expect(popup.location.replace).toHaveBeenCalledTimes(1));
  const channel = channels.find((c) => c.name.includes(attempt))!;
  const result = { type: "official-oauth-result", platform: "youtube", attempt, error: "" };
  for (const patch of [
    { origin: "https://unrelated.invalid", data: result },
    { origin: location.origin, data: { ...result, platform: "threads" } },
    { origin: location.origin, data: { ...result, attempt: "b".repeat(64) } },
  ])
    channel.dispatchEvent(new MessageEvent("message", patch));
  expect(popup.close).not.toHaveBeenCalled();
  expect(calls.filter((c) => c.query.get("attempt"))).toHaveLength(0);
  channel.dispatchEvent(new MessageEvent("message", { origin: location.origin, data: result }));
  await waitFor(() =>
    expect(onConnection).toHaveBeenLastCalledWith(
      "youtube",
      expect.objectContaining({ connected: true }),
    ),
  );
  expect(calls.filter((c) => c.query.get("attempt") === attempt)).toHaveLength(1);
  expect(popup.close).toHaveBeenCalled();
  expect(channel.close).toHaveBeenCalled();
  expect(calls.filter((c) => c.action === "publish")).toHaveLength(0);
});

it("clears the previous connected account when the returned login cannot be verified against its session", async () => {
  const attempt = "c".repeat(64);
  const popup = { closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  let channel!: EventTarget;
  vi.stubGlobal(
    "BroadcastChannel",
    class extends EventTarget {
      constructor() {
        super();
        channel = this;
      }
      postMessage() {}
      close() {}
    },
  );
  const onConnectionUnknown = vi.fn();
  handler = (call) =>
    call.action === "connect"
      ? Response.json({ url: "https://accounts.google.com/", attempt })
      : call.query.has("attempt")
        ? Response.json({ error: "로그인 계정이 바뀌었어요." }, { status: 409 })
        : Response.json(connected());
  await mount("youtube", context({ onConnectionUnknown }));
  await waitFor(() => expect(document.body.textContent).toContain("우리 가게"));
  click("connect");
  await waitFor(() => expect(popup.location.replace).toHaveBeenCalled());
  channel.dispatchEvent(
    new MessageEvent("message", {
      origin: location.origin,
      data: {
        type: "official-oauth-result",
        attempt,
        platform: "youtube",
        error: "",
      },
    }),
  );
  await waitFor(() => expect(document.body.textContent).toContain("로그인 계정이 바뀌었어요."));
  expect(document.body.textContent).not.toContain("우리 가게");
  expect(onConnectionUnknown).toHaveBeenCalledWith("youtube");
});
