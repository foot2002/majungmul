import { describe, expect, it } from "vitest";
import { exampleDrafts, examplePhotoPreparation, exampleRewrite } from "./example-flow";

const shop = {
  name: "온기카페",
  area: "성수동",
  hours: "매일 10:00–21:00",
  menuName: "유자 라떼",
  price: 5800,
  strength: "직접 담근 수제청",
  story: "오후 3시 창가 자리를 혼자 오시는 분을 위해 비워 둬요.",
  topic: "직접 담근 유자 라떼",
  note: "",
  photo: "유자 라떼 한 잔, 위에 유자 슬라이스",
};

describe("example shop fixtures", () => {
  it("fills the same preparation slots a member photo analysis would", () => {
    const prep = examplePhotoPreparation({ summary: shop.photo, kind: "메뉴" });
    expect(prep.topics).toHaveLength(5);
    expect(prep.questions).toHaveLength(2);
    expect(prep.description.length).toBeGreaterThan(20);
    expect(prep.audiences.length).toBeGreaterThan(1);
    expect(prep.reasons.length).toBeGreaterThan(1);
  });

  it("writes channel-length sample posts and swaps a prewritten edit", () => {
    const drafts = exampleDrafts(shop);
    expect(drafts.blog.body.length).toBeGreaterThan(180);
    expect(drafts.blog.body).toContain(shop.photo);
    expect(drafts.insta.body).toContain("들러주세요");
    expect(drafts.shorts.body.split("\n")).toHaveLength(3);
    const shorter = exampleRewrite("short", drafts.blog);
    expect(shorter.body).not.toBe(drafts.blog.body);
    expect(shorter.body.length).toBeLessThan(drafts.blog.body.length);
    expect(exampleRewrite("friendly", drafts.insta).body).toContain("오늘 기분 좋게");
  });
});
