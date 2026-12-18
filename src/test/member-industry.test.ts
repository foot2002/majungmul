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
  await waitFor(() => expect(document.querySelector("[data-act=v2Prep][data-v=idea]")).toBeTruthy());
  fireEvent.click(document.querySelector("[data-act=v2Prep][data-v=idea]")!);
  await waitFor(() => expect(document.querySelector("[data-act=setFlowInd]")).toBeTruthy());

  const story = document.querySelector("[aria-label=업종]")?.closest(".mj-v2-card");
  expect(story?.textContent).toContain("고르면 주제와 누구에게·왜 지금 추천이 업종에 맞게 바뀌어요");
  expect([...story!.querySelectorAll("[data-act=setFlowInd]")].map((button) => button.textContent)).toEqual([
    "음식점",
    "카페",
    "학원·교습소",
    "미용·뷰티",
    "동네 가게",
  ]);
  expect(document.body.textContent).not.toContain("고르면 가게 기본 정보에도 저장돼요.");

  fireEvent.click(story!.querySelector("[data-act=setFlowInd][data-v=cafe]")!);
  await waitFor(() => expect(document.querySelector("#toast")).toHaveTextContent("업종을 가게 기본 정보에 저장했어요"));
  const saved = JSON.parse(localStorage.getItem("gk2-state") || "{}");
  expect(saved.profile.industry).toBe("cafe");
  expect(saved.profile.industryPicked).toBe(true);
  expect(document.querySelector("[data-act=setFlowInd]")).not.toBeInTheDocument();
});
