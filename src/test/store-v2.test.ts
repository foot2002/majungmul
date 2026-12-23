import { describe, expect, it } from "vitest";
import { v2FirstEmptyStep, v2HoursSentence, v2ParseHours, v2ShopSteps, viewV2Fill, viewV2Store, viewV2StorePanel } from "@/majungmul/store-v2";

describe("v2 store", () => {
  it("builds one hours sentence from open days and times", () => {
    expect(v2ParseHours("화–일 10:00–21:00 · 월요일 휴무")?.days).toEqual(["화", "수", "목", "금", "토", "일"]);
    expect(v2ParseHours("매일 10:00–21:00 · 브런치 토·일 10:00–14:00")).toBeNull();
    expect(v2HoursSentence({
      days: ["화", "수", "목", "금", "토", "일"],
      open: "10:00",
      close: "21:00",
      custom: false,
      breakOn: false,
      breakStart: "15:00",
      breakEnd: "17:00",
    })).toBe("화–일 10:00–21:00 · 월요일 휴무");
  });

  it("opens the first empty shop step", () => {
    const steps = v2ShopSteps({
      industryPicked: true, name: "온기카페", area: "성수동", hours: "화–일 10:00–21:00",
      traitsOk: true, menuOk: false, strengths: 0, tone: "warm",
    });
    expect(steps.filter(Boolean)).toHaveLength(5);
    expect(v2FirstEmptyStep(steps)).toBe(5);
  });

  it("keeps blog and place free of password fields", () => {
    const html = viewV2StorePanel({
      kind: "channels", save: "", extra: [], sns: [], stories: [], banned: [], suggest: [],
      industryLabel: "카페", blogUrl: "https://blog.naver.com/onggi", placeOn: false,
      channels: [{ id: "insta", name: "인스타그램", mark: "IG", color: "#C13584", detail: "공식 로그인으로 연결 · 바로 올려요", state: "연결하기" }],
      ai: "off", aiBusy: false, aiNote: "",
    });
    expect(html).toContain("보안인증을 완료하면 연결돼요");
    expect(html).not.toContain("복사해서");
    expect(html).toContain("연결해 두었어요");
    expect(html).toContain("/guide/accounts/smartplace");
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("비밀번호 저장");
    expect(html).not.toContain('type="password"');
  });

  it("renames the AI check and hides the progress bar while editing", () => {
    const ai = viewV2StorePanel({
      kind: "ai", save: "", extra: [], sns: [], stories: [], banned: [], suggest: [],
      industryLabel: "카페", blogUrl: "", placeOn: false, channels: [],
      ai: "anthropic", aiBusy: false, aiNote: "",
    });
    expect(ai).toContain("깔끔하게");
    expect(ai).toContain("재치 있게");
    expect(ai).not.toContain("AI 없이 예시 문구만");
    expect(ai).toContain("가게 정보와 쓰지 말 표현");
    expect(ai).toContain("잘 되는지 확인하기 · AI 1번 사용");
    const edit = viewV2Fill({
      step: 2, edit: true, save: "", industry: "cafe", industries: [],
      nameLabel: "가게 이름", name: "온기카페", area: "성수동",
      hours: { days: ["화"], open: "10:00", close: "21:00", custom: false, breakOn: false, breakStart: "", breakEnd: "" },
      hoursSaved: "화–일 10:00–21:00", traits: [], item: "메뉴", itemPh: "", sheet: "메뉴판",
      menu: [], menuBusy: "", strengths: [], strengthEx: [], tone: "warm", shop: "온기카페", doneBits: [],
    });
    expect(edit).toContain("저장");
    expect(edit).not.toContain("2/7");
    expect(edit).toContain("영업시간 고치기");
    expect(edit).not.toContain("나중에");
    expect(edit).toContain("예) 온기카페");
    expect(edit).toContain("온기카페");
    const done = viewV2Fill({
      step: 8, edit: false, save: "", industry: "cafe", industries: [],
      nameLabel: "가게 이름", name: "온기카페", area: "성수동",
      hours: { days: ["화"], open: "10:00", close: "21:00", custom: false, breakOn: false, breakStart: "", breakEnd: "" },
      hoursSaved: "화–일 10:00–21:00", traits: [], item: "메뉴", itemPh: "", sheet: "메뉴판",
      menu: [], menuBusy: "", strengths: [], strengthEx: [], tone: "warm", shop: "온기카페", doneBits: ["카페"],
    });
    expect(done).toContain("채널 연결하기");
    expect(done).toContain('data-act="v2Panel"');
  });

  it("shows shop progress and the continue button", () => {
    const html = viewV2Store({
      photo: "", name: "온기카페", line: "카페 · 성수동", filled: 5, logout: false, note: "",
      rows: [{ heading: "가게 정보", items: [{ title: "대표 메뉴와 가격", detail: "", act: "v2Edit", value: "5", need: true, icon: "tag" }] }],
    });
    expect(html).toContain("가게 정보 5/7");
    expect(html).toContain("이어서 채우기");
    const done = viewV2Store({
      photo: "", name: "온기카페", line: "카페 · 성수동", filled: 7, logout: false, note: "",
      rows: [],
    });
    expect(done).not.toContain("가게 정보 보기");
    expect(done).not.toContain("이어서 채우기");
    expect(html).toContain("채워 주세요");
  });
});
