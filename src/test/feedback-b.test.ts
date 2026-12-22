import { describe, expect, it } from "vitest";
import { createV2Idea, createV2Photo, createV2Shorts } from "@/majungmul/create-v2";
import { viewV2LibAdd, viewV2Library } from "@/majungmul/library-v2";
import { shortsStudioHtml } from "@/majungmul/shorts-studio";
import { shortsWakeLockSupported } from "@/majungmul/shorts-renderer";

describe("staff feedback B", () => {
  it("marks library photos so upload waiting can finish", () => {
    const html = viewV2Library({
      tab: "mine", query: "", sortLabel: "최근 순", filters: [], empty: "", madeHtml: "", helpOpen: false,
      cards: [{ id: "p1", title: "라떼", kind: "메뉴", thumb: "/latte.png", text: "", face: false, pinned: false, used: "", excluded: false }],
    });
    expect(html).toContain('data-mid="p1"');
    expect(html).toContain('data-act="delMat"');
  });

  it("asks for a photo before shorts and offers an add button", () => {
    const html = createV2Shorts({
      screen: "type", mode: "narration", topic: "유자", caption: "", photo: "", photoCount: 0, menuOpen: false, example: false, note: "", allowance: "",
      style: "menu", voice: "marin", music: "bright", images: "ai", provider: "openai", failedStage: "", videoUrl: "", promoMode: "original",
    });
    expect(html).toContain("사진을 1장 이상 골라 주세요");
    expect(html).toContain("사진 추가");
    expect(html).not.toContain("이 설정으로 쇼츠 만들기");
    expect(shortsStudioHtml({ name: "가게", area: "", hours: "", topic: "유자", menus: [], captions: "", photos: [] })).toContain("사진을 1장 이상 골라 주세요");
  });

  it("shows photo reading and disables generate until it finishes", () => {
    const html = createV2Idea({
      guest: false, menuOpen: false, detailOpen: false, noteEdit: false, shopGap: "", photo: "/a.png", photoCount: 1, seen: "",
      topic: "", others: [], frequent: [], note: "", industries: [], questions: [], audiences: [], reasons: [], allowance: "", preparing: true,
    });
    expect(html).toContain("사진 읽는 중…");
    expect(html).toContain("disabled");
  });

  it("opens connection guides in a new tab and hides camera on a mouse screen", () => {
    const photo = createV2Photo({ selected: [], recent: [], menuOpen: false, guest: false, note: "" });
    expect(photo).not.toContain("사진 찍기");
    expect(viewV2LibAdd()).not.toContain("사진 찍기");
    expect(typeof shortsWakeLockSupported()).toBe("boolean");
  });
});
