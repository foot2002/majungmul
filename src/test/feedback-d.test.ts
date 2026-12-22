import { describe, expect, it } from "vitest";
import { createV2Idea, createV2Photo, createV2Publish, v2NoticeDialog } from "@/majungmul/create-v2";
import { viewV2Fill } from "@/majungmul/store-v2";

describe("staff feedback D", () => {
  it("puts action-needed errors in the common notice with next-step buttons", () => {
    const guestLimit = v2NoticeDialog({
      title: "무료 글 만들기를 다 썼어요",
      body: "남은 0회예요. 체험은 5회까지 만들 수 있어요.",
      primary: { act: "noticeSignup", label: "가입하고 5회 더 받기" },
      secondary: { act: "noticePricing", label: "요금제 보기" },
    });
    expect(guestLimit).toContain("무료 글 만들기를 다 썼어요");
    expect(guestLimit).toContain("가입하고 5회 더 받기");
    expect(guestLimit).toContain("요금제 보기");
    expect(guestLimit).not.toContain("하시겠습니까");

    const connect = v2NoticeDialog({
      title: "채널 연결이 필요해요",
      body: "인스타그램에 올리려면 계정을 먼저 연결해야 해요.",
      primary: { act: "noticeConnect", label: "연결하기", value: "insta" },
      secondary: { act: "noticeDropPublish", label: "이번엔 빼고 올리기" },
    });
    expect(connect).toContain('data-act="noticeConnect"');
    expect(connect).toContain("이번엔 빼고 올리기");

    const photo = v2NoticeDialog({
      title: "사진을 열지 못했어요",
      body: "사진 파일을 열 수 없어요. 파일이 손상됐거나 지원하지 않는 형식일 수 있어요.",
      note: "15MB 이하 JPG·PNG·WebP·GIF·BMP·HEIC",
      photos: [{ id: "fail0", src: "", order: 1, reason: "menu.jpg", actions: [] }],
      primary: { act: "noticePickPhoto", label: "다른 사진 고르기" },
    });
    expect(photo).toContain("menu.jpg");
    expect(photo).toContain("다른 사진 고르기");
    expect(photo).toContain("사진 파일을 열 수 없어요. 파일이 손상됐거나 지원하지 않는 형식일 수 있어요.");
    expect(photo).toContain('class="mj-v2-notice-note"');
    expect(photo).toContain("15MB 이하 JPG·PNG·WebP·GIF·BMP·HEIC");

    const generate = v2NoticeDialog({
      title: "글을 만들지 못했어요",
      body: "AI 응답 시간이 길어지고 있어요. 다시 시도해 주세요.",
      primary: { act: "noticeRetryGenerate", label: "다시 만들기" },
      secondary: { act: "closeModal", label: "닫기" },
    });
    expect(generate).toContain("글을 만들지 못했어요");
    expect(generate).toContain("다시 만들기");
    expect(generate).toContain("닫기");
    expect(generate).not.toContain("횟수");

    const blocked = v2NoticeDialog({
      title: "이 자료는 지금 쓸 수 없어요",
      body: "보관함에 넣어 둔 자료예요.",
      photos: [{
        id: "a", src: "/a.png", order: 1, reason: "보관함에 넣어 둔 사진이에요",
        actions: [
          { act: "noticeLibUse", label: "이번엔 쓰기", value: "a" },
          { act: "noticeLibDrop", label: "빼기", value: "a" },
        ],
      }],
      primary: { act: "closeModal", label: "확인" },
    });
    expect(blocked).toContain("이번엔 쓰기");
    expect(blocked).toContain(">빼기<");
    expect(blocked).toContain('class="mj-v2-notice-act"');
  });

  it("shows missing-input hints next to the field and photo counts on the picker", () => {
    const idea = createV2Idea({
      guest: false, menuOpen: false, detailOpen: false, noteEdit: false, shopGap: "", photo: "", photoCount: 0, seen: "",
      topic: "", others: [], frequent: [], note: "",
      industries: [{ id: "cafe", label: "카페", on: false }],
      questions: [], audiences: [], reasons: [], allowance: "", fieldHint: "topic",
    });
    expect(idea).toContain("사진을 올리거나 주제를 적어 주세요");
    expect(idea).toContain('class="mj-v2-fieldhint"');
    expect(idea).toContain('id="mj-hint-topic"');
    expect(idea).toContain('aria-invalid="true"');
    expect(idea).toContain('aria-describedby="mj-hint-topic"');
    const industry = createV2Idea({
      guest: false, menuOpen: false, detailOpen: false, noteEdit: false, shopGap: "", photo: "", photoCount: 0, seen: "",
      topic: "유자", others: [], frequent: [], note: "",
      industries: [{ id: "cafe", label: "카페", on: false }],
      questions: [], audiences: [], reasons: [], allowance: "", fieldHint: "industry",
    });
    expect(industry).toContain("업종을 먼저 골라 주세요");
    expect(industry).toContain('aria-describedby="mj-hint-industry"');
    const shop = viewV2Fill({
      step: 2, edit: true, save: "", industry: "cafe", industries: [],
      nameLabel: "가게 이름", name: "", area: "",
      hours: { days: ["화"], open: "10:00", close: "21:00", custom: false, breakOn: false, breakStart: "", breakEnd: "" },
      hoursSaved: "", traits: [], item: "메뉴", itemPh: "", sheet: "메뉴판",
      menu: [], menuBusy: "", strengths: [], strengthEx: [], tone: "warm", shop: "", doneBits: [],
      fieldHint: "shop",
    });
    expect(shop).toContain("가게 이름과 동네를 먼저 적어 주세요");
    expect(shop).toContain('aria-describedby="mj-hint-shop"');
    const publish = createV2Publish({
      channels: [{ id: "blog", name: "블로그", on: false, enabled: true, summary: "", warn: false, connectLabel: "", guideHref: "" }],
      menuOpen: false, example: false, guest: false, note: "", fieldHint: "게시할 SNS를 선택해 주세요", sheet: null,
    });
    expect(publish).toContain("게시할 SNS를 선택해 주세요");
    expect(publish).toContain('aria-describedby="mj-hint-channels"');

    const full = createV2Photo({
      selected: [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, src: `/${n}.png`, order: n, face: false })),
      recent: [
        { id: "p1", src: "/1.png", order: 1, face: false },
        { id: "p6", src: "/6.png", order: 0, face: false },
      ],
      menuOpen: false, guest: false, note: "", max: 5,
    });
    expect(full).toContain("5/5장");
    expect(full).toContain('data-act="togglePick" data-v="p6" aria-pressed="false" disabled');
    expect(full).toContain('data-act="photoAlbum" disabled');
  });
});
