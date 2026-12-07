import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import { ConnectorError, NaverClient } from "@/lib/sns/naver-client";
import { NaverPanel } from "@/majungmul/naver-publish";

const draft = { title: "한옥에서 즐기는 한 끼", text: "오늘도 따뜻하게 준비했어요.", photos: [] };
const job = {
  id: "job-1",
  requestId: "request-1",
  status: "done",
  message: "네이버 블로그에 공개 발행했어요.",
  url: "https://blog.naver.com/my_blog/123",
};
let panel: NaverPanel;
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  document.body.innerHTML = '<section id="host"></section>';
});
afterEach(() => {
  panel?.detach();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function mount(saved = false, overrides = {}) {
  const client = {
    status: vi.fn().mockResolvedValue({ saved, username: saved ? "saved_account" : "", jobs: [] }),
    publish: vi.fn().mockImplementation(async (post) => ({ ...job, requestId: post.requestId })),
    lookup: vi.fn(),
    job: vi.fn(),
    cancel: vi.fn(),
    retry: vi.fn(),
    forget: vi.fn(),
    ...overrides,
  };
  panel = new NaverPanel(
    { account: saved ? "member@example.com" : "guest", flow: {}, getDraft: () => draft },
    client as unknown as NaverClient,
  );
  panel.mount(document.getElementById("host")!);
  await waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('[data-naver="publish"]')?.disabled).toBe(
      false,
    ),
  );
  return client;
}
function fill(name: string, value: string) {
  fireEvent.input(document.querySelector(`[name="${name}"]`)!, { target: { value } });
}
function click(action: string) {
  fireEvent.click(document.querySelector(`[data-naver="${action}"]`)!);
}

it("guest sends reviewed content in one click; password is not persisted or left in the form", async () => {
  let submitted: unknown;
  const client = await mount(false, {
    publish: vi.fn(async (post) => {
      submitted = JSON.parse(JSON.stringify(post));
      return { ...job, requestId: post.requestId };
    }),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("발행된 글 보기"));
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(submitted).toMatchObject({
    ...draft,
    visibility: "public",
    remember: false,
    credentials: { username: "guest_account", password: "private-password" },
  });
  expect(document.querySelector<HTMLInputElement>('[name="naver-password"]')?.value).toBe("");
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("private-password");
  expect(document.querySelector('[data-naver="publish"]')).toBeNull();
});

it("member with a saved account publishes without any login fields or credential transfer", async () => {
  const client = await mount(true);
  expect(document.body.textContent).toContain("saved_account");
  expect(document.querySelector('[name="naver-password"]')).toBeNull();
  click("publish");
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  expect(client.publish.mock.calls[0]![0]).not.toHaveProperty("credentials");
  await waitFor(() => expect(document.body.textContent).toContain("발행된 글 보기"));
});

it("a missing guest password blocks submission", async () => {
  const client = await mount();
  click("publish");
  await waitFor(() =>
    expect(document.body.textContent).toContain("네이버 아이디와 비밀번호를 입력해 주세요."),
  );
  expect(client.publish).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("mj-naver-receipt:guest")).toBeNull();
});

it("lost create response is recovered by request ID without a second publication", async () => {
  const client = await mount(false, {
    publish: vi.fn().mockRejectedValue(new ConnectorError("connection lost")),
    lookup: vi.fn().mockResolvedValue(job),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("발행된 글 보기"));
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(client.lookup).toHaveBeenCalledTimes(1);
});

it("authentication progress automatically becomes a public result without another click", async () => {
  const client = await mount(false, {
    publish: vi.fn().mockResolvedValue({
      ...job,
      url: undefined,
      status: "needs_auth",
      message: "Chrome에서 추가 인증을 완료해 주세요.",
    }),
    job: vi.fn().mockResolvedValue(job),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("추가 인증"));
  await waitFor(() => expect(document.body.textContent).toContain("발행된 글 보기"), {
    timeout: 3000,
  });
  expect(client.publish).toHaveBeenCalledTimes(1);
});

it("an unresolved receipt after reload cannot silently create another post", async () => {
  sessionStorage.setItem(
    "mj-naver-receipt:guest",
    JSON.stringify({ requestId: "old-request", signature: "old" }),
  );
  const client = {
    status: vi.fn().mockResolvedValue({ saved: false, username: "", jobs: [] }),
    lookup: vi.fn().mockRejectedValue(new ConnectorError("missing", 404)),
    publish: vi.fn(),
  };
  panel = new NaverPanel(
    { account: "guest", flow: {}, getDraft: () => draft },
    client as unknown as NaverClient,
  );
  panel.mount(document.getElementById("host")!);
  await waitFor(() =>
    expect(document.body.textContent).toContain("이전 발행 기록을 찾지 못했어요"),
  );
  expect(document.querySelector('[data-naver="publish"]')).toBeNull();
  expect(client.publish).not.toHaveBeenCalled();
});

it("resumes a paused editor in the same job without collecting credentials or creating another post", async () => {
  const client = await mount(false, {
    publish: vi.fn().mockResolvedValue({
      ...job,
      url: undefined,
      status: "needs_attention",
      message: "제목 입력 단계에서 멈췄어요. 백그라운드 작업을 유지해요.",
    }),
    retry: vi
      .fn()
      .mockResolvedValue({ ...job, status: "preparing", message: "기존 작업을 다시 확인해요." }),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.querySelector('[data-naver="retry"]')).toBeInTheDocument());
  expect(document.querySelector<HTMLInputElement>('[name="naver-password"]')?.value).toBe("");
  click("retry");
  await waitFor(() => expect(client.retry).toHaveBeenCalledWith("job-1"));
  expect(client.publish).toHaveBeenCalledTimes(1);
});

it("remote authentication preserves the mobile input during polling and removes it after completion", async () => {
  const pending = {
    ...job,
    status: "needs_auth",
    message: "아래 화면에서 인증해 주세요.",
    url: undefined,
  };
  const screen = {
    id: "frame-1",
    image: "data:image/jpeg;base64,fixture",
    width: 560,
    height: 900,
  };
  const client = await mount(false, {
    isRemote: true,
    publish: vi.fn(async (post) => ({ ...pending, requestId: post.requestId })),
    job: vi.fn().mockResolvedValue(pending),
    screen: vi.fn().mockResolvedValue(screen),
    input: vi.fn().mockResolvedValue({ ok: true }),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.querySelector(".naver-remote-auth")).not.toBeNull());
  expect(document.body.textContent).toContain("PC 실행기는 필요 없어요");
  const field = document.querySelector<HTMLInputElement>('[name="naver-auth-text"]')!;
  field.focus();
  field.value = "unfinished-code";
  await waitFor(() => expect(client.job).toHaveBeenCalled(), { timeout: 2500 });
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("unfinished-code");
  client.job.mockRejectedValueOnce(new ConnectorError("일시적인 연결 오류", 503));
  await waitFor(
    () =>
      expect(document.querySelector("[data-auth-connection]")?.textContent).toContain("연결 오류"),
    { timeout: 2500 },
  );
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("unfinished-code");
  fireEvent.submit(document.querySelector(".naver-auth-entry")!);
  await waitFor(() =>
    expect((client as any).input).toHaveBeenCalledWith(job.id, screen.id, {
      type: "text",
      text: "unfinished-code",
    }),
  );
  expect(field.value).toBe("");
  expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("unfinished-code");
  client.job.mockResolvedValue(job);
  await waitFor(() => expect(document.querySelector(".naver-remote-auth")).toBeNull(), {
    timeout: 4000,
  });
}, 10000);

it("waits for server capacity before posting and re-enables the button without replay", async () => {
  const client = await mount(false, { isRemote: true });
  client.status.mockResolvedValue({
    saved: false,
    username: "",
    jobs: [],
    capacity: { busy: true },
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("발행 버튼이 자동으로 활성화"));
  expect(client.publish).not.toHaveBeenCalled();
  expect(document.querySelector<HTMLButtonElement>('[data-naver="publish"]')!.disabled).toBe(true);
  client.status.mockResolvedValue({
    saved: false,
    username: "",
    jobs: [],
    capacity: { busy: false },
  });
  await waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('[data-naver="publish"]')!.disabled).toBe(
        false,
      ),
    { timeout: 4000 },
  );
  expect(client.publish).not.toHaveBeenCalled();
});

it("keeps polling through worker recovery without resubmitting a public post", async () => {
  const pending = { ...job, status: "logging_in", message: "연결 중", url: undefined };
  const client = await mount(false, {
    isRemote: true,
    publish: vi.fn(async (post) => ({ ...pending, requestId: post.requestId })),
    job: vi
      .fn()
      .mockRejectedValueOnce(new ConnectorError("서버 복구 중", 503))
      .mockResolvedValue({ ...pending, status: "failed", message: "인증 시간이 지나 종료했어요." }),
  });
  fill("naver-username", "guest_account");
  fill("naver-password", "private-password");
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("인증 시간이 지나 종료"), {
    timeout: 6000,
  });
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(client.job).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[data-naver="new"]')).not.toBeNull();
}, 8000);
