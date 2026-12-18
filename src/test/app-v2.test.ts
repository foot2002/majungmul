import { describe, expect, it } from "vitest";
import { v2AppNav, v2TodayLabel, v2WhenLabel, viewV2Home } from "@/majungmul/app-v2";

describe("v2 today", () => {
  const html = viewV2Home({
    greeting: false,
    shop: "온기카페",
    quota: "글 세트 1/5회 · 쇼츠 2편",
    quotaHref: "/billing",
    draft: { title: "유자 라떼", step: "4/4 올리기 · 블로그 직접 올리기 남음", photo: "/media/demo/yuja-latte.png", when: "어제 오후 3:10" },
    todos: [],
    topics: [{ tag: "메뉴", title: "이번 주 시즌 음료 소개", why: "계절이 바뀔 때 알리기 좋아요" }],
    question: "손님이 모르는 정성이 있나요?",
    answer: "",
    showMic: false,
    weekCount: 1,
    weekGoal: 3,
    photoCount: 3,
    storyCount: 1,
    thumbs: ["/media/demo/yuja-latte.png"],
    now: new Date("2026-12-18T03:00:00.000Z"),
  });

  it("puts the draft, two starts, topics, question and summary on today", () => {
    expect(html).toContain("오늘");
    expect(html).toContain("12월 18일 금요일");
    expect(html).toContain("글 세트 1/5회 · 쇼츠 2편");
    expect(html).toContain('href="/billing"');
    expect(html).toContain("쓰던 글");
    expect(html).toContain("이어서 쓰기");
    expect(html).toContain('data-act="homePhoto"');
    expect(html).toContain('data-act="homeIdea"');
    expect(html).toContain("이런 글은 어때요");
    expect(html).toContain('data-act="aiTopics"');
    expect(html).toContain("오늘의 질문");
    expect(html).toContain("가게 이야기");
    expect(html).toContain("목표 3건 중 1건");
    expect(html).toContain("사진 3 · 이야기 1");
  });

  it("replaces the three notices with one list and strikes finished rows", () => {
    const first = viewV2Home({
      greeting: true,
      shop: "온기카페",
      quota: "",
      quotaHref: "/pricing",
      draft: null,
      todos: [
        { title: "가게 정보 채우기", detail: "2분이면 돼요 · 7개 중 2개 채움", done: false, act: "openSetup" },
        { title: "3분 사용법 보기", detail: "다 봤어요", done: true, act: "v2OpenGuide" },
      ],
      topics: [],
      question: "질문",
      answer: "",
      showMic: false,
      weekCount: 0,
      weekGoal: 3,
      photoCount: 0,
      storyCount: 0,
      thumbs: [],
    });
    expect(first).toContain("반가워요, 사장님");
    expect(first).toContain("먼저 해 두면 좋은 일");
    expect(first).toContain("1/2");
    expect(first).toContain("is-done");
    expect(first).not.toContain("2분 만에 채우기");
  });

  it("labels a saved draft with yesterday when that is the real time", () => {
    const now = new Date("2026-12-18T06:00:00.000Z").getTime();
    expect(v2WhenLabel(now - 86400000, now)).toContain("어제");
    expect(v2TodayLabel(new Date("2026-12-18T03:00:00.000Z"))).toBe("12월 18일 금요일");
  });
});

describe("v2 app chrome", () => {
  it("keeps five tabs, a teal new-post button, and account actions on the account row", () => {
    const nav = v2AppNav({ view: "home", statusDot: true, shop: "온기카페", email: "boss@example.com", plan: "글 세트 1/5회", loggedIn: true, accountOpen: true });
    expect(nav.bottom.match(/mj-v2-tab/g)).toHaveLength(5);
    expect(nav.bottom).toContain("새 글");
    expect(nav.bottom).toContain("mj-v2-dot");
    expect(nav.side).toContain("새 글 만들기");
    expect(nav.side).toContain("요금제");
    expect(nav.side).toContain('href="/guide"');
    expect(nav.side).not.toContain("채널 만들기 안내");
    expect(nav.side).toContain("가입 정보 수정");
    expect(nav.side).toContain("로그아웃");
    expect(nav.side).toContain('data-act="goLanding"');
  });
});
