import { describe, expect, it } from "vitest";
import { noticeIsVisible, pickHomeNotice } from "@/majungmul/notice-text";
import { createMemoryNoticeStore } from "./notices";

describe("notices", () => {
  it("shows an important notice only inside its visible period", () => {
    const notice = {
      isImportant: true,
      publishedAt: "2026-12-18T00:00:00.000Z",
      hiddenAt: null,
      showFrom: "2026-12-19T00:00:00+09:00",
      showUntil: "2026-12-20T23:59:59+09:00",
    };
    expect(noticeIsVisible(notice, new Date("2026-12-18T12:00:00+09:00"))).toBe(false);
    expect(noticeIsVisible(notice, new Date("2026-12-19T12:00:00+09:00"))).toBe(true);
    expect(noticeIsVisible(notice, new Date("2026-12-21T00:00:00+09:00"))).toBe(false);
    expect(pickHomeNotice([notice], new Date("2026-12-19T12:00:00+09:00"))).toEqual(notice);
    expect(pickHomeNotice([{ ...notice, isImportant: false }], new Date("2026-12-19T12:00:00+09:00"))).toBeNull();
  });

  it("hides a notice from the public list", async () => {
    const store = createMemoryNoticeStore();
    const saved = await store.save({
      category: "maintenance",
      title: "점검 안내",
      body: "새벽에 점검해요.",
      isImportant: true,
      showFrom: null,
      showUntil: null,
    });
    expect(await store.listPublic()).toHaveLength(1);
    await store.hide(saved.id);
    expect(await store.listPublic()).toHaveLength(0);
    expect(await store.home()).toBeNull();
  });
});
