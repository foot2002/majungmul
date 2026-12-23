import { describe, expect, it } from "vitest";
import {
  toggleLibrarySelection,
  selectLibraryPage,
  clearLibraryPage,
} from "@/majungmul/library-selection";
import { viewV2Library, type V2LibCard } from "@/majungmul/library-v2";

const card = (id: string, archived = false): V2LibCard => ({
  id,
  title: id,
  kind: "메뉴",
  thumb: "",
  text: "사진 설명",
  face: false,
  pinned: false,
  used: "글에 1번 씀",
  excluded: false,
  archived,
});
function render(overrides: Partial<Parameters<typeof viewV2Library>[0]> = {}) {
  const element = document.createElement("div");
  element.innerHTML = viewV2Library({
    tab: "mine",
    query: "",
    sortLabel: "최근 순",
    filters: [],
    cards: [card("visible"), card("archived", true)],
    empty: "자료 없음",
    madeHtml: "<p>영상</p>",
    helpOpen: false,
    ...overrides,
  });
  return element;
}
const button = (el: HTMLElement, action: string) =>
  el.querySelector<HTMLButtonElement>(`[data-act="${action}"]`);

describe("자료함 선택 모드", () => {
  it("offers selection on my materials while preserving the ordinary edit, delete and unarchive actions", () => {
    const el = render();
    expect(button(el, "libSelectMode")?.getAttribute("aria-pressed")).toBe("false");
    expect(button(el, "editMat")).not.toBeNull();
    expect(button(el, "delMat")).not.toBeNull();
    expect(button(el, "unarchive")).not.toBeNull();
    expect(button(el, "libDeleteSelected")).toBeNull();
    expect(button(render({ tab: "made", selectionMode: true }), "libSelectMode")).toBeNull();
  });

  it("makes each card one keyboard-accessible selection action and counts hidden selections exactly once", () => {
    const el = render({ selectionMode: true, selectedIds: ["visible", "hidden", "visible"] });
    expect(button(el, "libSelectMode")?.getAttribute("aria-pressed")).toBe("true");
    const cards = Array.from(el.querySelectorAll('button[data-act="libSelect"]'));
    expect(cards.map((c) => [c.getAttribute("data-v"), c.getAttribute("aria-pressed")])).toEqual([
      ["visible", "true"],
      ["archived", "false"],
    ]);
    expect(el.querySelector('[role="status"]')?.textContent).toContain("2개 선택");
    expect(el.querySelector('[role="status"]')?.textContent).toContain("다른 목록 1개 포함");
    expect(button(el, "libDeleteSelected")?.disabled).toBe(false);
    expect(button(el, "libSelectAll")).not.toBeNull();
    for (const action of ["editMat", "delMat", "unarchive"]) expect(button(el, action)).toBeNull();
    expect(el.querySelector("button button")).toBeNull();
  });

  it("offers to deselect only this list when every visible item is selected", () => {
    const el = render({ selectionMode: true, selectedIds: ["hidden", "visible", "archived"] });
    expect(button(el, "libClearSelection")?.disabled).toBe(false);
    expect(button(el, "libClearSelection")?.textContent).toContain("현재 목록");
    expect(button(el, "libSelectAll")).toBeNull();
  });

  it("keeps hidden selections actionable when the query returns no results", () => {
    const el = render({ cards: [], selectionMode: true, selectedIds: ["hidden"] });
    expect(el.textContent).toContain("자료 없음");
    expect(el.querySelector('[role="status"]')?.textContent).toContain("1개 선택");
    expect(button(el, "libSelectAll")?.disabled ?? true).toBe(true);
    expect(button(el, "libDeleteSelected")?.disabled).toBe(false);
    expect(button(el, "libSelectMode")).not.toBeNull();
  });

  it("blocks duplicate bulk deletion and changing the selection while deletion is pending", () => {
    const empty = render({ selectionMode: true, selectedIds: [] });
    expect(button(empty, "libDeleteSelected")?.disabled).toBe(true);
    const busy = render({ selectionMode: true, selectedIds: ["visible"], deleting: true });
    for (const action of ["libSelectMode", "libSelect", "libSelectAll", "libDeleteSelected"])
      expect(button(busy, action)?.disabled).toBe(true);
  });
});

describe("selection updates while filtering", () => {
  it("adds the current list once without losing the earlier filter's selection", () => {
    const selectedIds = ["hidden", "tea"];
    expect(selectLibraryPage(selectedIds, ["coffee", "tea", "coffee"])).toEqual([
      "hidden",
      "tea",
      "coffee",
    ]);
    expect(selectedIds).toEqual(["hidden", "tea"]);
  });

  it("clears only visible IDs and keeps an empty result page from erasing the selection", () => {
    const ids = ["cafe", "hidden", "menu"];
    expect(clearLibraryPage(ids, ["menu", "cafe"])).toEqual(["hidden"]);
    expect(clearLibraryPage(ids, [])).toEqual(ids);
  });

  it("toggles exactly one ID even when a restored selection contains duplicates", () => {
    expect(toggleLibrarySelection(["a", "b", "a"], "a")).toEqual(["b"]);
    expect(toggleLibrarySelection(["a", "a"], "b")).toEqual(["a", "b"]);
  });
});
