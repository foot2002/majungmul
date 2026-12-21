import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/dom";
import { NaverRemoteAuth } from "@/majungmul/naver-remote-auth";
import type { NaverClient } from "@/lib/sns/naver-client";

const frame = {
  id: "frame-1",
  image: "data:image/jpeg;base64,same-screen",
  width: 560,
  height: 900,
};
let view: NaverRemoteAuth;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
});
afterEach(() => {
  view?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function setup(label = "네이버") {
  const client = {
    screen: vi.fn().mockResolvedValue(frame),
    input: vi.fn().mockResolvedValue({ ok: true, confirmationClick: true }),
  };
  view = new NaverRemoteAuth(client as unknown as NaverClient, "job-1", label);
  document.body.append(view.element);
  await vi.advanceTimersByTimeAsync(0);
  const image = view.element.querySelector("img")!;
  vi.spyOn(image, "getBoundingClientRect").mockReturnValue({
    left: 10,
    top: 20,
    width: 280,
    height: 450,
  } as DOMRect);
  return {
    client,
    image,
    field: view.element.querySelector<HTMLInputElement>("input")!,
    form: view.element.querySelector("form")!,
  };
}
it("does not lose a mobile tap while a slow screenshot refresh is in flight", async () => {
  const { client, image } = await setup();
  let finish!: (value: typeof frame) => void;
  client.screen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(2000);
  fireEvent.click(image, { clientX: 150, clientY: 245 });
  finish({ ...frame, id: "frame-2" });
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledExactlyOnceWith("job-1", "frame-2", {
    type: "click",
    x: 280,
    y: 450,
  });
});
it("shows a busy cover until the clicked screen is refreshed and never queues extra taps", async () => {
  const { client, image } = await setup();
  let acknowledge!: () => void;
  let refresh!: (value: typeof frame) => void;
  client.input.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve;
      }),
  );
  client.screen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        refresh = resolve;
      }),
  );
  const cover = view.element.querySelector<HTMLElement>("[data-auth-busy]")!;
  fireEvent.click(image, { clientX: 150, clientY: 245 });
  expect(cover.hidden).toBe(false);
  expect(cover.textContent).toContain("새 화면이 나오면");
  fireEvent.click(image, { clientX: 180, clientY: 270 });
  expect(client.input).toHaveBeenCalledTimes(1);
  acknowledge();
  await vi.advanceTimersByTimeAsync(0);
  expect(cover.hidden).toBe(false);
  refresh({ ...frame, id: "frame-after-click" });
  await vi.advanceTimersByTimeAsync(0);
  expect(cover.hidden).toBe(true);
  expect(client.input).toHaveBeenCalledTimes(1);
  expect(view.element.querySelector("[data-auth-notice]")?.textContent).toContain(
    "클릭 여부는 확인하지 못했어요",
  );
  fireEvent.click(image, { clientX: 180, clientY: 270 });
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenLastCalledWith("job-1", "frame-after-click", {
    type: "click",
    x: 340,
    y: 500,
  });
});
it("keeps manually entered authentication text when the server rejects input", async () => {
  const { client, field, form } = await setup();
  client.input.mockRejectedValueOnce(new Error("먼저 네이버 입력칸을 선택해 주세요."));
  field.value = "manual-fixture-code";
  fireEvent.submit(form);
  await vi.advanceTimersByTimeAsync(0);
  expect(field.value).toBe("manual-fixture-code");
  expect(view.element.textContent).toContain("입력칸을 선택");
});
it("never replays a queued tap onto a changed screen", async () => {
  const { client, image } = await setup();
  let finish!: (value: typeof frame) => void;
  client.screen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(2000);
  fireEvent.click(image, { clientX: 150, clientY: 245 });
  finish({ ...frame, id: "frame-2", image: "data:image/jpeg;base64,changed-screen" });
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).not.toHaveBeenCalled();
  expect(view.element.textContent).toContain("다시 눌러");
});
it("sends text once after refresh and clears only the acknowledged value", async () => {
  const { client, field, form } = await setup();
  let finish!: (value: typeof frame) => void;
  client.screen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(2000);
  field.value = "manual-fixture-code";
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(field.value).toBe("manual-fixture-code");
  finish({ ...frame, id: "frame-2" });
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledExactlyOnceWith("job-1", "frame-2", {
    type: "text",
    text: "manual-fixture-code",
  });
  expect(field.value).toBe("");
});
it("does not deliver queued input after the authentication view is removed", async () => {
  const { client, image } = await setup();
  let finish!: (value: typeof frame) => void;
  client.screen.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await vi.advanceTimersByTimeAsync(2000);
  fireEvent.click(image, { clientX: 150, clientY: 245 });
  view.stop();
  finish(frame);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).not.toHaveBeenCalled();
});
it("keeps screenshot coordinates correct when the view is enlarged", async () => {
  const { client, image, field } = await setup();
  fireEvent.click(view.element.querySelector("[data-zoom]")!);
  expect(view.element.classList.contains("naver-auth-enlarged")).toBe(true);
  vi.mocked(image.getBoundingClientRect).mockReturnValue({
    left: -100,
    top: 20,
    width: 560,
    height: 900,
  } as DOMRect);
  fireEvent.click(image, { clientX: 180, clientY: 470 });
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledWith("job-1", "frame-1", { type: "click", x: 280, y: 450 });
  expect(field.type).toBe("text");
  fireEvent.click(view.element.querySelector("[data-reveal]")!);
  expect(field.type).toBe("password");
  fireEvent.click(view.element.querySelector("[data-reveal]")!);
  expect(field.type).toBe("text");
});

it("delivers typed text then clicks Naver confirmation once using a fresh frame", async () => {
  const { client, field } = await setup();
  let acknowledge!: () => void;
  client.input.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve;
      }),
  );
  client.screen.mockResolvedValueOnce({ ...frame, id: "frame-after-input" });
  field.value = "manual-fixture-code";
  const confirm = view.element.querySelector<HTMLButtonElement>("[data-confirm]")!;
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(client.input).toHaveBeenCalledTimes(1);
  expect(confirm.disabled).toBe(true);
  acknowledge();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input.mock.calls).toEqual([
    ["job-1", "frame-1", { type: "text", text: "manual-fixture-code" }],
    ["job-1", "frame-after-input", { type: "confirm" }],
  ]);
  expect(field.value).toBe("");
  expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain(
    "확인 클릭이 전달됐어요",
  );
});

it("does not confirm or clear text when input delivery fails", async () => {
  const { client, field } = await setup();
  field.value = "manual-fixture-code";
  client.input.mockRejectedValueOnce(new Error("입력칸을 선택해 주세요."));
  fireEvent.click(view.element.querySelector("[data-confirm]")!);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledTimes(1);
  expect(field.value).toBe("manual-fixture-code");
  expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain("입력칸을 선택");
});

it.each([false, true])(
  "reports an unobserved click without claiming success or retrying, with text=%s",
  async (withText) => {
    const { client, field } = await setup();
    if (withText) {
      field.value = "manual-fixture-code";
      client.input.mockResolvedValueOnce({ ok: true });
    }
    client.input.mockResolvedValueOnce({ ok: true, confirmationClick: false });
    fireEvent.click(view.element.querySelector("[data-confirm]")!);
    await vi.advanceTimersByTimeAsync(4000);
    const result = view.element.querySelector("[data-auth-result]")!.textContent;
    expect(result).toContain("클릭을 확인하지 못했어요");
    expect(result).not.toContain("확인 클릭이 전달됐어요");
    expect(result).not.toContain("인증 결과를 기다려");
    expect(client.input).toHaveBeenCalledTimes(withText ? 2 : 1);
    expect(field.value).toBe("");
  },
);

it.each([null, undefined])(
  "keeps an unavailable click observation distinct from a successful click (%s)",
  async (confirmationClick) => {
    const { client } = await setup();
    client.input.mockResolvedValueOnce({ ok: true, confirmationClick });
    fireEvent.click(view.element.querySelector("[data-confirm]")!);
    await vi.advanceTimersByTimeAsync(4000);
    expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain(
      "클릭 결과를 확인하지 못했어요",
    );
    expect(client.input).toHaveBeenCalledTimes(1);
  },
);

it.each([
  [{ clickObserved: true, target: "button" }, "버튼이 클릭을 받았어요"],
  [{ clickObserved: false, target: "button" }, "클릭 반응을 확인하지 못했어요"],
  [{ clickObserved: false, targetDisabled: true }, "비활성 상태예요"],
  [{ clickObserved: null }, "클릭 여부는 확인하지 못했어요"],
  [{ clickObserved: false, target: "button", targetDisabled: true, buttonKind: "next" }, "‘다음’ 버튼이 SNS 화면에서 비활성 상태"],
  [{ clickObserved: true, target: "button", buttonKind: "confirm" }, "‘확인’ 버튼이 클릭을 받았어요"],
])("reports observed screenshot click state without claiming authentication or retrying (%j)", async (outcome, message) => {
  const { client } = await setup("인스타그램");
  client.input.mockResolvedValueOnce({ ok: true, ...outcome });
  const image = view.element.querySelector("img")!;
  fireEvent.click(image, { clientX: 100, clientY: 100 });
  await vi.advanceTimersByTimeAsync(4000);
  expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain(message);
  expect(client.input).toHaveBeenCalledTimes(1);
});

it("does not resend acknowledged text or retry an uncertain confirmation", async () => {
  const { client, field } = await setup();
  field.value = "manual-fixture-code";
  client.input.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("연결 오류"));
  fireEvent.click(view.element.querySelector("[data-confirm]")!);
  await vi.advanceTimersByTimeAsync(4000);
  expect(client.input).toHaveBeenCalledTimes(2);
  expect(field.value).toBe("");
  expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain(
    "입력은 전달했어요",
  );
});

it("keeps edits made during input delivery and does not confirm the earlier text", async () => {
  const { client, field } = await setup();
  let acknowledge!: () => void;
  client.input.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve;
      }),
  );
  field.value = "first-fixture-code";
  fireEvent.click(view.element.querySelector("[data-confirm]")!);
  field.value = "changed-fixture-code";
  acknowledge();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledTimes(1);
  expect(field.value).toBe("changed-fixture-code");
  expect(view.element.querySelector("[data-auth-result]")!.textContent).toContain(
    "입력 내용이 바뀌었어요",
  );
});

it("confirms without sending empty text and cancels pending confirmation when the view stops", async () => {
  const { client, field } = await setup();
  fireEvent.click(view.element.querySelector("[data-confirm]")!);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledExactlyOnceWith("job-1", "frame-1", { type: "confirm" });
  client.input.mockClear();
  let acknowledge!: () => void;
  client.input.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        acknowledge = resolve;
      }),
  );
  field.value = "manual-fixture-code";
  fireEvent.click(view.element.querySelector("[data-confirm]")!);
  view.stop();
  acknowledge();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledTimes(1);
});

it("social login masks temporary input and sends each field without an automatic login click", async () => {
  const client = {
    screen: vi.fn().mockResolvedValue(frame),
    input: vi.fn().mockResolvedValue({ ok: true }),
  };
  view = new NaverRemoteAuth(client as unknown as NaverClient, "instagram-job", "인스타그램");
  document.body.append(view.element);
  await vi.advanceTimersByTimeAsync(0);
  const field = view.element.querySelector<HTMLInputElement>("input")!;
  expect(field.type).toBe("password");
  expect(view.element.querySelector("[data-confirm]")).toBeNull();
  field.value = "private-fixture-password";
  fireEvent.submit(view.element.querySelector("form")!);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.input).toHaveBeenCalledExactlyOnceWith("instagram-job", "frame-1", {
    type: "text",
    text: "private-fixture-password",
  });
  expect(field.value).toBe("");
  expect(view.element.textContent).toContain("인스타그램 입력칸에 반영");
  view.stop();
  expect(view.element.querySelector("img")!.hasAttribute("src")).toBe(false);
});


it("masks manual login input and directs the user to the provider login button", async () => {
  const client = {screen:vi.fn().mockResolvedValue(frame),input:vi.fn()};
  view = new NaverRemoteAuth(client as unknown as NaverClient,"login-job","네이버","인증 후 연결해요.","manual_login");
  document.body.append(view.element);
  const field = view.element.querySelector<HTMLInputElement>("input")!;
  expect(field.type).toBe("password");
  expect(view.element.querySelector<HTMLButtonElement>('[data-confirm]')!.hidden).toBe(true);
  expect(view.element.textContent).toContain("아이디와 비밀번호를 각각");
  field.value="fixture-password";
  view.setStep("captcha");
  expect(field.value).toBe("");
  expect(view.element.querySelector<HTMLButtonElement>('[data-confirm]')!.hidden).toBe(false);
});
