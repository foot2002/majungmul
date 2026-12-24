import { describe, expect, it } from "vitest";
import { createV2Photo, createV2Shorts, v2NoticeDialog } from "@/majungmul/create-v2";

describe("staff feedback C", () => {
  it("builds a notice that stays open and carries a reason plus actions", () => {
    const html = v2NoticeDialog({
      title: "사진 2장은 지금 쓸 수 없어요",
      body: "사진마다 이유를 보고 골라 주세요.",
      photos: [
        {
          id: "a", src: "/a.png", order: 1, reason: "얼굴이 보여요. 손님 동의를 받았다면 써도 돼요",
          actions: [
            { act: "approveFace", label: "동의받았어요", value: "a" },
            { act: "clearFace", label: "얼굴이 없어요", value: "a" },
            { act: "noticeDrop", label: "빼기", value: "a" },
          ],
        },
        {
          id: "c", src: "/c.png", order: 3, reason: "가게와 관련 없는 사진 같아요",
          actions: [
            { act: "noticeStoreOk", label: "그래도 쓰기", value: "c" },
            { act: "noticeDrop", label: "빼기", value: "c" },
          ],
        },
      ],
      primary: { act: "noticeGenerate", label: "2장으로 글 만들기" },
      secondary: { act: "noticeRepick", label: "사진 다시 고르기" },
    });
    expect(html).toContain('class="mj-v2-sheetbg mj-v2-noticebg"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="mj-v2-notice-title"');
    expect(html).toContain("사진 2장은 지금 쓸 수 없어요");
    expect(html).toContain("사진마다 이유를 보고 골라 주세요.");
    expect(html).toContain("얼굴이 보여요. 손님 동의를 받았다면 써도 돼요");
    expect(html).toContain("가게와 관련 없는 사진 같아요");
    expect(html).toContain("동의받았어요");
    expect(html).toContain("그래도 쓰기");
    expect(html).toContain('class="mj-v2-notice-act"');
    expect(html).not.toContain('class="mj-v2-chip"');
    expect(html).toContain("2장으로 글 만들기");
    expect(html).toContain("사진 다시 고르기");
    expect(html).toContain('aria-label="닫기"');
    expect(html).toContain('data-act="closeModal"');
    expect(html).not.toContain("하시겠습니까");
    const resolved = v2NoticeDialog({
      title: "이제 사진을 쓸 수 있어요",
      body: "이대로 글을 만들 수 있어요.",
      photos: [{ id: "a", src: "/a.png", order: 1, reason: "", state: "ok" }],
      primary: { act: "noticeGenerate", label: "1장으로 글 만들기" },
    });
    expect(resolved).toContain("쓸 수 있어요 ✓");
    expect(resolved).toContain("되돌리기");
    expect(resolved).toContain("이대로 글을 만들 수 있어요.");
  });

  it("asks before deleting a photo and keeps one shorts add button", () => {
    const empty = createV2Photo({ selected: [], recent: [], menuOpen: false, guest: false, note: "" });
    expect(empty).toContain("앨범에서 골라 주세요");
    expect(empty).not.toContain("찍거나 앨범에서 골라 주세요");
    expect(empty).toContain('class="mj-v2-hint mj-v2-empty"');
    expect(empty).toContain("먼저 고른 사진이 대표가 돼요");
    expect(empty).toContain("0/5장");
    expect(empty).not.toContain("최대 5장 · 먼저 고른 사진이 대표가 돼요");
    const shorts = createV2Shorts({
      screen: "type", mode: "narration", topic: "유자", caption: "", photo: "", photoCount: 0, menuOpen: false, example: false, note: "", allowance: "",
      style: "menu", voice: "marin", music: "bright", images: "ai", provider: "openai", failedStage: "", videoUrl: "", promoMode: "original",
    });
    expect(shorts.match(/사진 추가/g)?.length).toBe(1);
    expect(shorts).toContain("이번엔 쇼츠 없이 넘어가기");
  });
});
