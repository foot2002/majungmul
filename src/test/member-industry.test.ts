import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { getAiConfiguration } from "@/lib/ai/functions";
import { SHELL_HTML } from "@/majungmul/shell";

vi.mock("@/lib/ai/functions", () => ({ getAiConfiguration: vi.fn(), requestAiJson: vi.fn() }));
vi.mock("@/majungmul/media-studio", () => ({
  clearMediaStudio: vi.fn(),
  handleMediaAction: async () => false,
  mediaStudioHtml: () => "",
  mountMediaCards: vi.fn(),
  promotionBrief: () => ({ photos: [] }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

it("uses the free-use industry chips on a member post and saves the choice to the shop", async () => {
  localStorage.setItem(
    "gk2-state",
    JSON.stringify({
      seenLanding: true,
      setupDone: false,
      example: false,
      profile: {
        industry: "restaurant",
        industryPicked: false,
        name: "",
        area: "",
        hours: "",
        menu: [],
        strengths: [],
        tone: "warm",
        banned: [],
        extra: {},
        fields: {},
      },
    }),
  );
  localStorage.setItem("majungmul-ai-provider", "off");
  vi.mocked(getAiConfiguration).mockResolvedValue({
    defaultProvider: "openai",
    providers: [{ id: "openai", label: "ChatGPT", model: "test", quickModel: "test", configured: true }],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 503, headers: { "content-type": "application/json" } })),
  );
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = SHELL_HTML;
  const { startMajungmul } = await import("@/majungmul/app");
  startMajungmul();
  await waitFor(() => expect(getAiConfiguration).toHaveBeenCalled());
  fireEvent.click(document.querySelector("[data-act=nav][data-v=create]")!);
  await waitFor(() => expect(document.querySelector("h1")).toHaveTextContent("1. 준비"));

  const story = [...document.querySelectorAll("section")].find((section) => section.textContent?.includes("어떤 이야기를 올릴까요?"));
  expect(story?.textContent).toContain("고르면 주제, 누구에게, 왜 지금이 바뀌어요.");
  expect([...story!.querySelectorAll("[data-act=setFlowInd]")].map((button) => button.textContent)).toEqual([
    "음식점",
    "카페",
    "학원·교습소",
    "미용·뷰티",
    "동네 가게",
  ]);
  expect(document.body.textContent).not.toContain("고르면 가게 기본 정보에도 저장돼요.");
  expect([...document.querySelectorAll(".prep-card h2")].map((heading) => heading.textContent)).toContain("가게 이름 · 동네");
  expect([...document.querySelectorAll(".prep-card h2")].some((heading) => heading.textContent?.includes("업종"))).toBe(false);

  fireEvent.click(story!.querySelector("[data-act=setFlowInd][data-v=cafe]")!);
  await waitFor(() => expect(document.querySelector("#toast")).toHaveTextContent("업종을 가게 기본 정보에 저장했어요"));
  const saved = JSON.parse(localStorage.getItem("gk2-state") || "{}");
  expect(saved.profile.industry).toBe("cafe");
  expect(saved.profile.industryPicked).toBe(true);
  expect(document.querySelector("[data-act=setFlowInd]")).not.toBeInTheDocument();
});
