import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import { ConnectorError, type NaverClient, type NaverJob } from "@/lib/sns/naver-client";
import { NaverChannelPanel, type NaverChannelContext } from "@/majungmul/naver-channel";

const draft = { title: "오늘의 한 끼", text: "사장님이 직접 준비했어요.", photos: [] as string[] };
const job = (kind = "publish", status = "done") =>
  ({
    id: "job-one",
    requestId: "request-test-12345",
    kind,
    status,
    message: status === "done" ? "완료" : "추가 인증을 완료해 주세요.",
    ...(kind === "publish" && status === "done"
      ? { url: "https://blog.naver.com/my_blog/12345" }
      : {}),
  }) as NaverJob;
let panel: NaverChannelPanel | undefined;
let current = true;
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  sessionStorage.clear();
  current = true;
  document.body.innerHTML = '<section id="host"></section>';
});
afterEach(() => {
  panel?.dispose();
  panel = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
async function setup(
  connected = true,
  overrides: Record<string, unknown> = {},
  extra: Partial<NaverChannelContext> = {},
) {
  const client = {
    isRemote: true,
    status: vi.fn().mockResolvedValue({
      connected,
      saved: connected,
      username: connected ? "naver_owner" : "",
      jobs: [],
    }),
    connectAccount: vi.fn().mockResolvedValue(job("connect")),
    publish: vi.fn().mockResolvedValue(job()),
    lookup: vi.fn(),
    job: vi.fn(),
    forget: vi.fn().mockResolvedValue({ ok: true }),
    cancel: vi.fn(),
    retry: vi.fn(),
    screen: vi.fn().mockResolvedValue({
      id: "frame1",
      image: "data:image/png;base64,AA==",
      width: 1000,
      height: 900,
    }),
    input: vi.fn(),
    ...overrides,
  };
  const context: NaverChannelContext = {
    account: "member-one",
    member: true,
    flow: {},
    getDraft: () => draft,
    isCurrent: () => current,
    persist: vi.fn().mockResolvedValue(true),
    onConnection: vi.fn(),
    onConnected: vi.fn(),
    onJob: vi.fn(),
    onAttention: vi.fn(),
    ...extra,
  };
  panel = new NaverChannelPanel(context, client as unknown as NaverClient);
  panel.mount(document.getElementById("host"));
  await panel.refresh();
  return { client, context, panel };
}
function click(action: string) {
  fireEvent.click(document.querySelector(`[data-naver-channel="${action}"]`)!);
}

it("starts connection without an app credential form; verified connection enables publication", async () => {
  const { client, context, panel } = await setup(false);
  client.status.mockResolvedValue({
    connected: true,
    saved: true,
    username: "naver_owner",
    jobs: [],
  });
  await panel.connectAccount();
  await waitFor(() => expect(document.body.textContent).toContain("연결됨"));
  expect(client.connectAccount).toHaveBeenCalledTimes(1);
  expect(client.connectAccount.mock.calls[0]![0]).not.toHaveProperty("credentials");
  expect(context.onConnected).toHaveBeenCalledTimes(1);
  expect(client.publish).not.toHaveBeenCalled();
  expect(context.onJob).not.toHaveBeenCalled();
  expect(document.querySelector('[name="naver-password"]')).toBeNull();
  expect(JSON.stringify(context.flow) + JSON.stringify({ ...sessionStorage })).not.toContain(
    "test-password-only",
  );
  const prepared = await panel.prepare();
  await panel.publish(prepared);
  expect(client.publish).toHaveBeenCalledWith(
    expect.objectContaining({ title: draft.title, text: draft.text, visibility: "public" }),
  );
  expect(client.publish.mock.calls[0]![0]).not.toHaveProperty("credentials");
});

it("blocks unconnected publication and opens connection guidance", async () => {
  const { client, panel, context } = await setup(false);
  await expect(panel.prepare()).rejects.toThrow(/연결/);
  expect(context.onAttention).toHaveBeenCalled();
  expect(client.publish).not.toHaveBeenCalled();
});

it("publishes exactly once and records only a verified publication result", async () => {
  const { client, panel, context } = await setup();
  const prepared = await panel.prepare();
  await panel.publish(prepared);
  await expect(panel.prepare()).rejects.toThrow(/이전|확인|발행/);
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(context.onJob).toHaveBeenCalledWith(
    expect.objectContaining({ status: "done", url: expect.stringContaining("blog.naver.com") }),
    expect.objectContaining({ title: draft.title, text: draft.text }),
  );
  expect(document.body.textContent).toContain("게시된 글 보기");
});

it("recovers a lost POST response by request id without posting again", async () => {
  const { client, panel } = await setup(true, {
    publish: vi.fn().mockRejectedValue(new ConnectorError("lost", 0)),
    lookup: vi.fn().mockResolvedValue(job()),
  });
  await panel.publish(await panel.prepare());
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(client.lookup).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain("게시된 글 보기");
});

it("keeps an ambiguous receipt across remount and never silently retries", async () => {
  const { client, panel, context } = await setup(true, {
    publish: vi.fn().mockRejectedValue(new ConnectorError("lost", 0)),
    lookup: vi.fn().mockRejectedValue(new ConnectorError("not found", 404)),
  });
  await expect(panel.publish(await panel.prepare())).rejects.toThrow();
  expect(context.flow.naverReceipt).toBeTruthy();
  panel.mount(document.getElementById("host"));
  await expect(panel.prepare()).rejects.toThrow();
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain("다시 확인");
});

it("does not publish a draft changed after preflight", async () => {
  let title = draft.title;
  const { client, panel } = await setup(true, {}, { getDraft: () => ({ ...draft, title }) });
  const prepared = await panel.prepare();
  title = "바뀐 제목";
  await expect(panel.publish(prepared)).rejects.toThrow(/변경|바뀌/);
  expect(client.publish).not.toHaveBeenCalled();
});

it("blocks missing saved images and a rejected durable draft save", async () => {
  const result = await setup(
    true,
    {},
    { getDraft: () => ({ ...draft, mediaError: "선택한 사진을 모두 불러오지 못했어요." }) },
  );
  await expect(result.panel.prepare()).rejects.toThrow(/사진/);
  expect(result.client.publish).not.toHaveBeenCalled();
  result.panel.dispose();
  const next = await setup(true, {}, { persist: vi.fn().mockResolvedValue(false) });
  await expect(next.panel.publish(await next.panel.prepare())).rejects.toThrow(/저장/);
  expect(next.client.publish).not.toHaveBeenCalled();
});

it("ignores late results after an account is replaced", async () => {
  let resolve!: (value: NaverJob) => void;
  const { client, panel, context } = await setup(true, {
    publish: vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
  });
  const pending = panel.publish(await panel.prepare());
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  current = false;
  panel.dispose();
  resolve(job());
  await pending;
  expect(context.onJob).not.toHaveBeenCalled();
});

it("shows manual authentication and preserves the auth input across polling", async () => {
  const auth = job("connect", "needs_auth");
  const { client, panel } = await setup(false, {
    connectAccount: vi.fn().mockResolvedValue(auth),
    job: vi.fn().mockResolvedValue(auth),
  });
  click("connect");
  await waitFor(() => expect(document.querySelector('[name="naver-auth-text"]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[name="naver-auth-text"]')!;
  input.value = "사용자 입력";
  input.focus();
  await panel.poll();
  expect(document.querySelector('[name="naver-auth-text"]')).toBe(input);
  expect(input.value).toBe("사용자 입력");
  document.body.innerHTML = '<section id="replacement-host"></section>';
  panel.mount(document.getElementById("replacement-host"));
  expect(document.querySelector('[name="naver-auth-text"]')).toBe(input);
  expect(input.value).toBe("사용자 입력");
  expect(client.publish).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("인증이 끝나면 서버가 자동으로 글을 발행해요");
});

it("makes examples inert without contacting the worker", async () => {
  const { client, panel } = await setup(false, {}, { example: true });
  expect(client.status).not.toHaveBeenCalled();
  await expect(panel.prepare()).rejects.toThrow(/예시/);
  expect(client.connectAccount).not.toHaveBeenCalled();
  expect(client.publish).not.toHaveBeenCalled();
});

it("cancels connection authentication without creating publication history", async () => {
  const { client, context } = await setup(false, {
    connectAccount: vi.fn().mockResolvedValue(job("connect", "needs_auth")),
    cancel: vi.fn().mockResolvedValue(job("connect", "cancelled")),
  });
  click("connect");
  await waitFor(() => expect(document.querySelector('[name="naver-auth-text"]')).not.toBeNull());
  click("cancel");
  await waitFor(() => expect(document.querySelector('[name="naver-auth-text"]')).toBeNull());
  expect(client.cancel).toHaveBeenCalledTimes(1);
  expect(context.onJob).not.toHaveBeenCalled();
  expect(context.flow.naverReceipt).toBeUndefined();
  expect(client.publish).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("mj-naver-connect:member-one")).toBeNull();
});

it("offers removal of saved credentials even when the saved login has expired", async () => {
  const { client } = await setup(false, {
    status: vi
      .fn()
      .mockResolvedValue({ connected: false, saved: true, username: "old_owner", jobs: [] }),
  });
  expect(document.body.textContent).toContain("저장된 연결 해제");
  click("forget");
  await waitFor(() => expect(client.forget).toHaveBeenCalledTimes(1));
});

it("sends all five small photos in order and sends none if one cannot be loaded", async () => {
  const sources = Array.from({ length: 5 }, (_, i) => `/photo-${i}.png`);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      blob: async () => new Blob([url], { type: "image/png" }),
    })),
  );
  const first = await setup(true, {}, { getDraft: () => ({ ...draft, photos: sources }) });
  await first.panel.publish(await first.panel.prepare());
  const sent = first.client.publish.mock.calls[0]![0].photos;
  expect(sent).toHaveLength(5);
  expect(sent.map((src: string) => atob(src.split(",")[1]!))).toEqual(sources);
  first.panel.dispose();
  vi.mocked(fetch).mockImplementation(
    async (url) =>
      ({
        ok: !String(url).includes("photo-2"),
        blob: async () => new Blob(["photo"], { type: "image/png" }),
      }) as Response,
  );
  const second = await setup(true, {}, { getDraft: () => ({ ...draft, photos: sources }) });
  await expect(second.panel.prepare()).rejects.toThrow(/사진/);
  expect(second.client.publish).not.toHaveBeenCalled();
});

it("can complete a fresh connection with manual auth while retaining an earlier published receipt", async () => {
  const auth = job("connect", "needs_auth");
  const { client, panel, context } = await setup(true, {
    connectAccount: vi.fn().mockResolvedValue(auth),
    job: vi.fn().mockResolvedValue(auth),
  });
  await panel.publish(await panel.prepare());
  const receipt = context.flow.naverReceipt;
  client.status.mockResolvedValue({ connected: false, saved: false, username: "", jobs: [] });
  click("forget");
  await waitFor(() =>
    expect(document.querySelector('[data-naver-channel="connect"]')).not.toBeNull(),
  );
  click("connect");
  await waitFor(() => expect(document.querySelector('[name="naver-auth-text"]')).not.toBeNull());
  await panel.poll();
  expect(context.flow.naverReceipt).toBe(receipt);
  expect(context.flow.naverReceipt?.job?.kind).toBe("publish");
  expect(document.body.textContent).toContain("계정 연결만 완료해요");
  client.job.mockResolvedValue(job("connect", "done"));
  client.status.mockResolvedValue({
    connected: true,
    saved: true,
    username: "naver_owner",
    jobs: [],
  });
  await panel.poll();
  expect(document.body.textContent).toContain("연결됨");
  expect(client.publish).toHaveBeenCalledTimes(1);
});

it("requires a canonical post URL before declaring the publication complete", async () => {
  const { panel, context } = await setup(true, {
    publish: vi.fn().mockResolvedValue({ ...job(), url: "https://blog.naver.com/" }),
  });
  await panel.publish(await panel.prepare());
  expect(context.flow.naverReceipt?.job?.status).toBe("uncertain");
  expect(document.body.textContent).not.toContain("게시된 글 보기");
});

it("ignores an old in-flight poll after a new publication receipt replaces it", async () => {
  let resolve!: (value: NaverJob) => void;
  const firstJob = { ...job("publish", "queued"), id: "old-job" };
  const { client, panel, context } = await setup(true, {
    publish: vi.fn().mockResolvedValue(firstJob),
    job: vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ),
    lookup: vi.fn().mockResolvedValue({ ...job(), id: "old-job" }),
  });
  await panel.publish(await panel.prepare());
  const oldPoll = panel.poll();
  await panel.refresh();
  click("new");
  await waitFor(() => expect(context.flow.naverReceipt).toBeUndefined());
  client.publish.mockResolvedValue({ ...job("publish", "queued"), id: "new-job" });
  await panel.publish(await panel.prepare());
  const currentReceipt = context.flow.naverReceipt;
  resolve({ ...job(), id: "old-job" });
  await oldPoll;
  expect(context.flow.naverReceipt).toBe(currentReceipt);
  expect(currentReceipt?.job).toMatchObject({ id: "new-job", status: "queued" });
});

it("automatically completes authentication once, without choosing a channel or publishing", async () => {
  const { client, context, panel } = await setup(false, {
    connectAccount: vi.fn().mockResolvedValue(job("connect", "needs_auth")),
    job: vi.fn().mockResolvedValue(job("connect", "needs_auth")),
  });
  await Promise.all([panel.connectAccount(), panel.connectAccount()]);
  expect(client.connectAccount).toHaveBeenCalledTimes(1);
  expect(context.onConnected).not.toHaveBeenCalled();
  expect(context.flow.naverReceipt).toBeUndefined();
  client.job.mockResolvedValue(job("connect", "done"));
  client.status.mockResolvedValue({ connected: true, saved: true, username: "my_blog", jobs: [] });
  await panel.poll();
  await panel.poll();
  await panel.connectAccount();
  expect(document.body.textContent).toContain("연결됨");
  expect(context.onConnected).toHaveBeenCalledTimes(1);
  expect(client.connectAccount).toHaveBeenCalledTimes(1);
  expect(client.publish).not.toHaveBeenCalled();
  expect(context.onJob).not.toHaveBeenCalled();
});

it("recovers a failed status check after authentication without restarting the connection", async () => {
  const { client, context, panel } = await setup(false, {
    connectAccount: vi.fn().mockResolvedValue(job("connect", "needs_auth")),
    job: vi.fn().mockResolvedValue(job("connect", "done")),
    lookup: vi.fn().mockResolvedValue(job("connect", "done")),
  });
  await panel.connectAccount();
  client.status.mockRejectedValueOnce(new ConnectorError("temporary status failure", 503));
  await panel.poll();
  expect(context.onConnected).not.toHaveBeenCalled();
  client.status.mockResolvedValue({ connected: true, saved: true, username: "my_blog", jobs: [] });
  await panel.poll();
  expect(context.onConnected).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).toContain("연결됨");
  expect(client.connectAccount).toHaveBeenCalledTimes(1);
  expect(client.publish).not.toHaveBeenCalled();
});

it("unlocks a lost guest publication only after explicit acknowledgement, without replaying it", async () => {
  const receipt = {
    requestId: "request-test-12345",
    signature: "saved",
    draft,
    job: job("publish", "needs_auth"),
  };
  const { client, context } = await setup(
    false,
    { lookup: vi.fn().mockRejectedValue(new ConnectorError("missing", 404)) },
    { member: false, flow: { naverReceipt: receipt } },
  );
  expect(context.flow.naverReceipt?.job?.status).toBe("interrupted");
  expect(document.querySelector('[data-naver-channel="new"]')).not.toBeNull();
  expect(client.publish).not.toHaveBeenCalled();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  click("new");
  expect(context.flow.naverReceipt).toBe(receipt);
  confirm.mockReturnValue(true);
  click("new");
  await waitFor(() => expect(context.flow.naverReceipt).toBeUndefined());
  expect(client.publish).not.toHaveBeenCalled();
});
