import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { webcrypto } from "node:crypto";
import { SocialPanel } from "@/majungmul/social-publish";
import { SocialClient, type SocialPlatform } from "@/lib/sns/social-client";
import { ConnectorError } from "@/lib/sns/naver-client";
vi.mock("@/majungmul/shorts-studio", () => ({ completedShorts: vi.fn(() => null) }));
import { completedShorts } from "@/majungmul/shorts-studio";
const draft = {
  title: "한옥 가게 소개",
  text: "따뜻한 한 끼",
  photos: ["data:image/png;base64,photo"],
};
let panel: SocialPanel;
beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("crypto", webcrypto);
  document.body.innerHTML = '<section id="host"></section>';
  vi.mocked(completedShorts).mockReturnValue(null);
});
afterEach(() => {
  panel?.detach();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function mount(platform: SocialPlatform, overrides = {}, member = false) {
  const client = {
    status: vi.fn().mockResolvedValue({ saved: member, username: member ? "shop" : "", jobs: [] }),
    publish: vi.fn(async (post) => ({
      id: "job",
      requestId: post.requestId,
      status: "done",
      message: "게시 완료",
    })),
    upload: vi.fn().mockResolvedValue({ id: "video-id" }),
    lookup: vi.fn(),
    job: vi.fn(),
    cancel: vi.fn(),
    retry: vi.fn(),
    forget: vi.fn(),
    removeMedia: vi.fn(),
    ...overrides,
  };
  panel = new SocialPanel(
    { platform, account: member ? "member@example.com" : "guest", flow: {}, getDraft: () => draft },
    client as unknown as SocialClient,
  );
  panel.mount(document.getElementById("host")!);
  await waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('[data-social="publish"]')?.disabled).toBe(
      false,
    ),
  );
  return client;
}
const field = (name: string) => document.querySelector(`[name="social-${name}"]`)!;
const click = (action: string) =>
  fireEvent.click(document.querySelector(`[data-social="${action}"]`)!);
it("Facebook sends the chosen Page and current content, never a personal-profile fallback", async () => {
  const client = await mount("facebook");
  fireEvent.input(field("target"), { target: { value: "https://www.facebook.com/shop" } });
  click("publish");
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  expect(client.publish.mock.calls[0]![0]).toMatchObject({
    ...draft,
    target: "https://www.facebook.com/shop",
    visibility: "public",
    remember: false,
  });
  expect(document.querySelector('[data-social="publish"]')).toBeNull();
});
it("YouTube requires a real video and explicit audience/AI choices, then uploads the completed 15s blob", async () => {
  const client = await mount("youtube");
  fireEvent.input(field("target"), {
    target: { value: "https://studio.youtube.com/channel/UC1234567890123456789012" },
  });
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("아동용 여부와 AI"));
  expect(client.publish).not.toHaveBeenCalled();
  fireEvent.change(field("kids"), { target: { value: "false" } });
  fireEvent.change(field("altered"), { target: { value: "true" } });
  const blob = new Blob(["video"], { type: "video/mp4" });
  vi.mocked(completedShorts).mockReturnValue({ blob, url: "blob:test", extension: "mp4" });
  click("publish");
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  expect(client.upload).toHaveBeenCalledWith(blob);
  expect(client.publish.mock.calls[0]![0]).toMatchObject({
    mediaId: "video-id",
    photos: [],
    madeForKids: false,
    alteredContent: true,
  });
});
it("Instagram member reuses stored target without transferring passwords", async () => {
  const client = await mount("instagram", {}, true);
  fireEvent.click(field("public"));
  click("publish");
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  expect(client.publish.mock.calls[0]![0]).toMatchObject({ target: "shop", remember: true });
  expect(client.publish.mock.calls[0]![0]).not.toHaveProperty("credentials");
});
it.each(["instagram", "threads"] as const)(
  "%s points to the missing on-page confirmation without claiming the account is private",
  async (platform) => {
    const client = await mount(platform);
    fireEvent.input(field("target"), { target: { value: "@public.shop" } });
    click("publish");
    await waitFor(() => expect(document.activeElement).toBe(field("public")));
    expect(field("public").getAttribute("aria-invalid")).toBe("true");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "‘게시할 계정이 공개 계정입니다’에 체크해 주세요",
    );
    expect(document.body.textContent).toContain("계정 설정을 다시 바꿀 필요는 없어요");
    expect(document.querySelector('[data-social="check"]')).toBeNull();
    expect(client.status).toHaveBeenCalledTimes(1);
    expect(client.publish).not.toHaveBeenCalled();
    expect(client.upload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(`mj-social-receipt:guest:${platform}`)).toBeNull();

    fireEvent.click(field("public"));
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(field("public").hasAttribute("aria-invalid")).toBe(false);
    expect(document.activeElement).toBe(field("public"));
    click("publish");
    await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
    expect(client.publish.mock.calls[0]![0]).toMatchObject({
      ...draft,
      target: "@public.shop",
      publicAccount: true,
      visibility: "public",
    });
  },
);
it("uncertain request cannot be sent again after a lost response or remount", async () => {
  const client = await mount("threads", {
    publish: vi.fn().mockRejectedValue(new ConnectorError("network")),
    lookup: vi.fn().mockRejectedValue(new ConnectorError("missing", 404)),
  });
  fireEvent.input(field("target"), { target: { value: "@shop" } });
  fireEvent.click(field("public"));
  click("publish");
  await waitFor(() => expect(document.body.textContent).toContain("자동으로 다시 보내지 않아요"));
  panel.detach();
  panel.mount(document.getElementById("host")!);
  expect(document.querySelector('[data-social="publish"]')).toBeNull();
  expect(client.publish).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("mj-social-receipt:guest:threads")).toContain("requestId");
  expect(sessionStorage.getItem("mj-social-receipt:guest:facebook")).toBeNull();
});

it("Instagram sends the current draft photos by default and no longer asks for a PC connector", async () => {
  const client = await mount("instagram", {}, true);
  expect(document.body.textContent).toContain("위 글과 선택한 사진 1장으로 게시");
  expect(document.body.textContent).not.toContain("npm run sns:connector");
  fireEvent.click(field("public"));
  click("publish");
  await waitFor(() => expect(client.publish).toHaveBeenCalledTimes(1));
  expect(client.publish.mock.calls[0]![0]).toMatchObject({ ...draft, visibility: "public" });
  expect(client.upload).not.toHaveBeenCalled();
});

it("keeps the mobile login input mounted and focused through status polling and temporary network failures", async () => {
  vi.useFakeTimers();
  const job = { id: "auth-job", status: "needs_auth", message: "로그인해 주세요" };
  const client = {
    isRemote: true,
    status: vi.fn().mockResolvedValue({ saved: false, jobs: [job] }),
    job: vi.fn().mockResolvedValue(job),
    screen: vi.fn().mockResolvedValue({
      id: "frame",
      image: "data:image/jpeg;base64,fixture",
      width: 560,
      height: 900,
    }),
  };
  panel = new SocialPanel(
    { platform: "instagram", account: "guest", flow: {}, getDraft: () => draft },
    client as unknown as SocialClient,
  );
  panel.mount(document.getElementById("host")!);
  await vi.advanceTimersByTimeAsync(0);
  const field = document.querySelector<HTMLInputElement>('[name="naver-auth-text"]')!;
  field.focus();
  field.value = "partial-user-input";
  await vi.advanceTimersByTimeAsync(1500);
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("partial-user-input");
  client.job.mockRejectedValueOnce(new ConnectorError("연결을 다시 확인하고 있어요", 503));
  await vi.advanceTimersByTimeAsync(1500);
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("partial-user-input");
  expect(document.querySelector("[data-auth-connection]")?.textContent).toContain("연결을 다시");
});
