import { describe, expect, it } from "vitest";
import { createV2Making, createV2Review, issuesForChannel, syncUiVersion } from "@/majungmul/create-v2";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("create v2 switch", () => {
  it("keeps v1 until ui=v2 is asked", () => {
    const storage = memory();
    expect(syncUiVersion("", storage)).toBe(false);
    expect(syncUiVersion("?ui=v2", storage)).toBe(true);
    expect(syncUiVersion("", storage)).toBe(true);
    expect(syncUiVersion("?ui=v1", storage)).toBe(false);
    expect(syncUiVersion("", storage)).toBe(false);
  });
});

describe("create v2 step 2", () => {
  const channels = [
    { id: "blog", name: "네이버 블로그", title: true },
    { id: "insta", name: "인스타그램", title: false },
    { id: "threads", name: "스레드", title: false },
    { id: "facebook", name: "페이스북 페이지", title: false },
  ];
  const drafts = {
    blog: { title: "유자 라떼", body: "첫 문장이 너무 길어서 검색 결과에서 잘리는 문장입니다. 매장에서 직접 담근 유자청으로 만들어요." },
    insta: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
    threads: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
    facebook: { title: "", body: "유자 라떼를 준비했어요. 편하게 들러주세요." },
  };

  it("shows every channel still writing and does not claim work continues off screen", () => {
    const html = createV2Making({ topic: "유자 라떼", channels, menuOpen: false });
    expect(html.match(/쓰는 중/g)).toHaveLength(4);
    expect(html).not.toContain("화면을 나가도");
    expect(html).not.toContain("다 된 글 먼저 보기");
    expect(html).toContain("mj-v2-head");
    expect(html).toContain("mj-v2-go-quiet");
    expect(html).toContain('data-act="cancelGeneration"');
  });

  it("keeps the current review actions and the blog title field", () => {
    const html = createV2Review({
      channels,
      tab: "blog",
      drafts,
      photos: [],
      materials: ["유자청"],
      rewriteLeft: 3,
      editing: true,
      menuOpen: true,
      saveLabel: "자동 저장됨",
      saveFailed: false,
      example: false,
    });
    expect(html).toContain('data-act="tab" data-v="blog"');
    expect(html).toContain('data-draft="title"');
    expect(html).toContain('data-draft="body"');
    expect(html).toContain('data-act="rw" data-v="short"');
    expect(html).toContain('data-act="rw" data-v="friendly"');
    expect(html).toContain('data-act="rw" data-v="detail"');
    expect(html).toContain("3번 남음");
    expect(html).toContain('data-act="restore"');
    expect(html).toContain('data-act="v2Edit"');
    expect(html).toContain('data-act="v2Close"');
    expect(html).toContain('data-act="copyDraft"');
    expect(html).toContain('data-act="openPicker"');
    expect(html).toContain('data-act="createStep" data-v="3"');
    expect(html).toContain("다음: 쇼츠");
    expect(html).toContain("이번 글에 쓴 자료");
    expect(html).toContain("바꾸고 다시 쓰기");
    expect(html).toContain("이렇게 보여요");
    expect(html).toContain("자동 저장됨");
    expect(html).toContain("처음부터 다시하기");
    expect(html).toContain("mj-v2-dot");
    expect(issuesForChannel(drafts, "blog").length).toBeGreaterThan(0);
    expect(html).not.toContain("콘텐츠");
    expect(html).not.toContain("화면을 나가도");
  });

  it("says example shops are not saved", () => {
    const html = createV2Review({
      channels,
      tab: "insta",
      drafts,
      photos: [],
      materials: [],
      rewriteLeft: 0,
      editing: false,
      menuOpen: false,
      saveLabel: "자동 저장됨",
      saveFailed: true,
      example: true,
      note: "예시 가게는 저장하지 않고, AI를 부르지 않아요.",
    });
    expect(html).toContain("예시 가게는 저장하지 않고, AI를 부르지 않아요.");
    expect(html).not.toContain("예시 가게는 저장하지 않아요");
    expect(html).toContain("0번 남음");
    expect(html).toContain("disabled");
  });
});
