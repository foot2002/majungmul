import { describe, expect, it } from "vitest";
import { findBannedExpressions, removeBannedExpressions } from "@/lib/ai/promotion-text-policy";

describe("store banned expressions", () => {
  it("detects repeated words despite case, width, spacing, and invisible separators", () => {
    expect(
      findBannedExpressions("최 고의 BEST 맛! 최\u200b고예요. Ｂｅｓｔ", ["최고", "best"]),
    ).toEqual(["최 고", "최\u200b고", "BEST", "Best"]);
  });
  it("removes every spelling variant without interpreting punctuation as a regex", () => {
    expect(removeBannedExpressions("100% 합격! C++ 와 c + + 소개", ["100%합격", "C++"])).toBe(
      "! 와 소개",
    );
    expect(removeBannedExpressions("최최고고", ["최고"])).toBe("");
  });
  it("preserves allowed facts and never uses another account's terms", () => {
    const copy = "서울 카페 · 라떼 5,000원\n편하게 들러주세요.";
    expect(removeBannedExpressions(copy, ["최고", "BEST"])).toBe(copy);
    expect(findBannedExpressions("최고", [])).toEqual([]);
  });
  it("preserves internal apostrophes in forbidden phrases", () => {
    expect(findBannedExpressions("Don't miss it. 최고예요", ["don't", "‘최고’"])).toEqual([
      "Don't",
      "최고",
    ]);
  });
});
