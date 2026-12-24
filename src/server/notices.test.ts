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

  it("keeps a hidden notice hidden when it is saved again", async () => {
    const store = createMemoryNoticeStore();
    const saved = await store.save({
      category: "notice",
      title: "내린 공지",
      body: "잠시 내려 둔 글입니다.",
      isImportant: false,
      showFrom: null,
      showUntil: null,
    });
    await store.hide(saved.id);
    await store.save({
      id: saved.id,
      category: "notice",
      title: "내린 공지 수정",
      body: "내용은 고쳤지만 아직 내려 둡니다.",
      isImportant: false,
      showFrom: null,
      showUntil: null,
    });
    expect(await store.listPublic()).toHaveLength(0);
    expect((await store.getAdmin(saved.id))?.title).toBe("내린 공지 수정");
  });

  it("publishes a hidden notice again", async () => {
    const store = createMemoryNoticeStore();
    const saved = await store.save({
      category: "update",
      title: "다시 올릴 공지",
      body: "내렸다가 다시 올립니다.",
      isImportant: false,
      showFrom: null,
      showUntil: null,
    });
    await store.hide(saved.id);
    expect(await store.publish(saved.id)).toBe(true);
    expect(await store.listPublic()).toHaveLength(1);
    expect((await store.getAdmin(saved.id))?.hiddenAt).toBeNull();
  });

  it("deletes a notice from the admin list", async () => {
    const store = createMemoryNoticeStore();
    const saved = await store.save({
      category: "notice",
      title: "삭제할 공지",
      body: "목록에서 지웁니다.",
      isImportant: false,
      showFrom: null,
      showUntil: null,
    });
    expect(await store.remove(saved.id)).toBe(true);
    expect(await store.listAdmin()).toHaveLength(0);
    expect(await store.getAdmin(saved.id)).toBeNull();
  });
});
