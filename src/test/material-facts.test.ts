import { describe, expect, it } from "vitest";
import {
  deriveMaterialFactInbox,
  materialFactKey,
  legacyInboxFactKey,
  normalizeMaterialFactText,
  validMaterialFactDate,
} from "@/majungmul/material-facts";

const base = {
  materialId: "photo-1",
  today: "2026-12-21",
  menu: [
    { name: "유자 라떼", price: "5,500" },
    { name: "무료 시음", price: 0 },
  ],
};

describe("photo facts to confirmation inbox", () => {
  it("gives old persisted confirmation items the same acknowledgement identity", () => {
    for (const type of ["priceChange", "menuNew"])
      expect(legacyInboxFactKey({ type, mat: "photo-1", item: " 유자라떼 ", to: 6000 })).toBe(
        materialFactKey("photo-1", { type: "price", item: "유자 라떼", value: 6000 }),
      );
    expect(
      legacyInboxFactKey({ type: "event", mat: "photo-1", title: "겨울 행사", ends: "" }),
    ).toBe(materialFactKey("photo-1", { type: "event", title: "겨울행사", ends: "" }));
    expect(legacyInboxFactKey({ type: "face", mat: "photo-1" })).toBeNull();
  });
  it("compares normalized menu names and numeric prices without changing source data", () => {
    const facts = [
      { type: "price", item: " 유자　라떼 ", value: 5500 },
      { type: "price", item: "무료시음", value: 0 },
    ];
    expect(deriveMaterialFactInbox({ ...base, facts })).toEqual([]);
    expect(base.menu[0]).toEqual({ name: "유자 라떼", price: "5,500" });
    expect(facts[0]!.item).toBe(" 유자　라떼 ");
  });

  it("keeps zero-valued changes, priced candidates and unknown prices distinct", () => {
    const result = deriveMaterialFactInbox({
      ...base,
      facts: [
        { type: "price", item: "유자라떼", value: 0 },
        { type: "price", item: "스콘", value: 3000 },
        { type: "menu", item: "보리차" },
      ],
    });
    expect(result).toEqual([
      {
        type: "priceChange",
        mat: "photo-1",
        item: "유자 라떼",
        from: 5500,
        to: 0,
        factKey: '["photo-1","price","유자라떼",0]',
      },
      {
        type: "menuNew",
        mat: "photo-1",
        item: "스콘",
        to: 3000,
        factKey: '["photo-1","price","스콘",3000]',
      },
      {
        type: "menuNew",
        mat: "photo-1",
        item: "보리차",
        to: null,
        factKey: '["photo-1","menu","보리차"]',
      },
    ]);
  });

  it("does not duplicate known names or priced candidates with name-only observations", () => {
    expect(
      deriveMaterialFactInbox({
        ...base,
        facts: [
          { type: "menu", item: "유자라떼" },
          { type: "menu", item: "스콘" },
          { type: "price", item: "스 콘", value: 3000 },
          { type: "price", item: "스콘", value: 3000 },
        ],
      }),
    ).toEqual([
      {
        type: "menuNew",
        mat: "photo-1",
        item: "스 콘",
        to: 3000,
        factKey: '["photo-1","price","스콘",3000]',
      },
    ]);
  });

  it("normalizes NFKC, case and whitespace while keeping different prices and event dates", () => {
    expect(normalizeMaterialFactText(" Ｃａｆｅ　Latte ")).toBe("cafelatte");
    const result = deriveMaterialFactInbox({
      ...base,
      facts: [
        { type: "event", title: "겨울 행사", ends: "2026-12-25" },
        { type: "event", title: "겨울행사", ends: "2026-12-25" },
        { type: "event", title: "겨울 행사", ends: "2026-12-31" },
        { type: "event", title: "봄 행사", ends: "" },
        { type: "price", item: "스콘", value: 3000 },
        { type: "price", item: "스콘", value: 3500 },
      ],
    });
    expect(result).toHaveLength(5);
    expect(result.filter((f) => f.type === "event")).toMatchObject([
      { title: "겨울 행사", ends: "2026-12-25" },
      { title: "겨울 행사", ends: "2026-12-31" },
      { title: "봄 행사", ends: "" },
    ]);
  });

  it("suppresses acknowledged facts from the same source even after menu registration changes", () => {
    const fact = { type: "price", item: " CAFE Latte ", value: 5500 };
    const key = materialFactKey("photo-1", fact)!;
    expect(key).toBe('["photo-1","price","cafelatte",5500]');
    expect(
      deriveMaterialFactInbox({
        ...base,
        facts: [fact],
        menu: [{ name: "Ｃａｆｅ　Latte", price: 5000 }],
        acknowledgedKeys: [key],
      }),
    ).toEqual([]);
    expect(
      deriveMaterialFactInbox({
        ...base,
        materialId: "photo-2",
        facts: [fact],
        acknowledgedKeys: [key],
      }),
    ).toHaveLength(1);
  });

  it("validates real calendar dates and retains an event through its last day", () => {
    expect(validMaterialFactDate("2028-02-29")).toBe(true);
    expect(validMaterialFactDate("2026-02-29")).toBe(false);
    expect(validMaterialFactDate("2026-13-01")).toBe(false);
    expect(validMaterialFactDate("")).toBe(false);
    expect(
      deriveMaterialFactInbox({
        ...base,
        facts: [
          { type: "event", title: "오늘 행사", ends: "2026-12-21" },
          { type: "event", title: "지난 행사", ends: "2026-12-20" },
          { type: "event", title: "잘못된 날짜", ends: "2026-02-30" },
          { type: "event", title: "날짜 미확인" },
        ],
      }),
    ).toMatchObject([
      { title: "오늘 행사", ends: "2026-12-21" },
      { title: "날짜 미확인", ends: "" },
    ]);
  });

  it.each([
    null,
    undefined,
    "",
    true,
    -1,
    NaN,
    Infinity,
    12.5,
    "5,50",
    "5,500원",
    Number.MAX_SAFE_INTEGER + 1,
  ])("ignores malformed observed price %s", (value) => {
    expect(
      deriveMaterialFactInbox({ ...base, facts: [{ type: "price", item: "라떼", value }] }),
    ).toEqual([]);
  });

  it("never interprets an unset registered price as free", () => {
    expect(
      deriveMaterialFactInbox({
        ...base,
        menu: [{ name: "라떼", price: "" }],
        facts: [{ type: "price", item: "라떼", value: 0 }],
      }),
    ).toMatchObject([{ type: "priceChange", from: null, to: 0 }]);
  });

  it("ignores malformed saved fact collections and names safely", () => {
    expect(deriveMaterialFactInbox({ ...base, facts: null })).toEqual([]);
    expect(
      deriveMaterialFactInbox({
        ...base,
        facts: [
          null,
          {},
          { type: "menu", item: " " },
          { type: "event", title: " " },
          { type: "menu", item: "x".repeat(81) },
        ],
      }),
    ).toEqual([]);
  });
});
