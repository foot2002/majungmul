import { v2Icon } from "./v2-icons";

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

export type V2LibCard = {
  id: string;
  title: string;
  kind: string;
  thumb: string;
  text: string;
  face: boolean;
  pinned: boolean;
  used: string;
  excluded: boolean;
  archived?: boolean;
};

export function viewV2Library(input: {
  tab: "mine" | "made";
  query: string;
  sortLabel: string;
  filters: { id: string; label: string; on: boolean }[];
  cards: V2LibCard[];
  selectionMode?: boolean;
  selectedIds?: string[];
  deleting?: boolean;
  empty: string;
  madeHtml: string;
  helpOpen: boolean;
}) {
  const selecting = input.selectionMode === true;
  const selected = new Set(input.selectedIds);
  const visible = new Set(input.cards.map(card => card.id));
  const hiddenCount = [...selected].filter(id => !visible.has(id)).length;
  const allVisible = visible.size > 0 && selected.size - hiddenCount === visible.size;
  const disabled = input.deleting ? "disabled" : "";
  const selectionTools = `<div class="row mj-v2-libselection" role="group" aria-label="자료 선택">
    <button type="button" class="mj-v2-chip" data-act="libSelectMode" aria-pressed="${selecting}" ${disabled || (!selecting && !input.cards.length ? "disabled" : "")}>${selecting ? "선택 종료" : "자료 선택"}</button>
    ${selecting ? `
      <span role="status" aria-live="polite">${selected.size}개 선택${hiddenCount ? ` · 다른 목록 ${hiddenCount}개 포함` : ""}</span>
      ${input.cards.length ? `<button type="button" class="mj-v2-chip" data-act="${allVisible ? "libClearSelection" : "libSelectAll"}" ${disabled}>현재 목록 ${allVisible ? "선택 해제" : "전체 선택"}</button>` : ""}
      <button type="button" class="mj-v2-chip" data-act="libDeleteSelected" ${selected.size && !input.deleting ? "" : "disabled"}>${input.deleting ? "삭제 중…" : "선택 자료 삭제"}</button>` : ""}
  </div>`;
  const tabs = `<div class="mj-v2-libtabs" role="tablist">
    <button type="button" role="tab" data-act="libTab" data-v="mine" aria-selected="${input.tab === "mine"}">내 자료</button>
    <button type="button" role="tab" data-act="libTab" data-v="made" aria-selected="${input.tab === "made"}">만든 영상·사진</button>
  </div>`;
  const mine = `<div class="mj-v2-libsearch">
      <label class="sr" for="libQ">자료 검색</label>
      <input id="libQ" class="mj-v2-input" placeholder="사진 설명이나 메뉴로 찾기" value="${esc(input.query)}">
      <button type="button" class="mj-v2-libsort" data-act="libSort">${esc(input.sortLabel)}</button>
    </div>
    <div class="mj-v2-chips mj-v2-libfilters">${input.filters.map((item) => `<button type="button" class="mj-v2-chip${item.on ? " is-on" : ""}" data-act="filter" data-v="${esc(item.id)}" aria-pressed="${item.on}">${esc(item.label)}</button>`).join("")}</div>
    ${selectionTools}
    ${input.cards.length ? `<div class="mj-v2-libgrid">${input.cards.map((card) => `<div class="mj-v2-libitem">
      <button type="button" class="mj-v2-libcard${card.excluded ? " is-off" : ""}" data-act="${selecting ? "libSelect" : "editMat"}" data-v="${esc(card.id)}"
        ${selecting ? `aria-pressed="${selected.has(card.id)}" aria-label="${esc(card.title)} 선택" ${disabled}` : ""}>
      <span class="mj-v2-libthumb${card.thumb ? "" : " is-text"}">${card.thumb ? `<img src="${esc(card.thumb)}" alt="" data-mid="${esc(card.id)}">` : `<span>${esc(card.text || card.title)}</span>`}
        <i>${esc(card.kind || "분류 전")}</i>
        ${card.face ? `<em>얼굴</em>` : ""}
        <b aria-hidden="true">${card.pinned ? "★" : "☆"}</b>
      </span>
      <span class="mj-v2-libcopy"><strong>${esc(card.title)}</strong><small>${esc(card.used)}</small>
        ${selecting ? `<span class="mj-v2-libmark" aria-hidden="true">${selected.has(card.id) ? "☑ 선택됨" : "☐ 선택"}</span>` : ""}
      </span>
    </button>
      ${selecting ? "" : card.archived ? `<button type="button" class="mj-v2-unarchive" data-act="unarchive" data-v="${esc(card.id)}">꺼내기</button>` : `<button type="button" class="mj-v2-libdel" data-act="delMat" data-v="${esc(card.id)}" aria-label="${esc(card.title)} 지우기">지우기</button>`}
    </div>`).join("")}</div>` : `<p class="mj-v2-helptext">${esc(input.empty)}</p>`}
    <button type="button" class="mj-v2-row mj-v2-libhelp" data-act="libHelp" aria-expanded="${input.helpOpen}"><span class="mj-v2-row-ico">${v2Icon("book", 22)}</span><span><b>무엇을 올리면 좋나요?</b><span>메뉴판, 만드는 과정, 손님 후기가 좋은 글감이 돼요</span></span></button>
    ${input.helpOpen ? `<p class="mj-v2-helptext">메뉴, 매장, 만드는 과정, 동의받은 사람 사진을 올려 주세요. 얼굴이 보이면 동의 전까지 글에 쓰지 않아요.</p>` : ""}`;
  return `<div class="mj-v2-library">
    <header class="mj-v2-pagehead"><div><h1>자료함</h1><p>새 글에 쓸 사진과 이야기를 모아 둬요</p></div>
      <button type="button" class="mj-v2-libadd" data-act="libAdd">${v2Icon("plus", 18)}추가</button></header>
    ${tabs}
    ${input.tab === "made" ? input.madeHtml : mine}
  </div>`;
}

function phoneCamera() {
  try { return !!window.matchMedia?.("(pointer: coarse)")?.matches; } catch { return false; }
}

export function viewV2LibAdd() {
  const camera = phoneCamera()
    ? `<button type="button" class="mj-v2-row" data-act="camLib"><span class="mj-v2-row-ico">${v2Icon("camera", 22)}</span><span><b>사진 찍기</b></span></button>`
    : "";
  return `<div class="mj-v2-sheetbg" data-act="closeModal"><div class="mj-v2-sheet" role="dialog" aria-modal="true" aria-labelledby="lah" data-stop="1">
    <div class="mj-v2-sheethead"><h2 id="lah">자료 추가</h2><button type="button" data-act="closeModal" aria-label="닫기">${v2Icon("x", 22)}</button></div>
    ${camera}
    <button type="button" class="mj-v2-row" data-act="upload"><span class="mj-v2-row-ico">${v2Icon("box", 22)}</span><span><b>앨범</b><span>사진과 파일을 골라요</span></span></button>
    <button type="button" class="mj-v2-row" data-act="menuPhoto"><span class="mj-v2-row-ico">${v2Icon("file", 22)}</span><span><b>메뉴판·파일</b></span></button>
    <button type="button" class="mj-v2-row" data-act="textMat"><span class="mj-v2-row-ico">${v2Icon("text", 22)}</span><span><b>글 붙여넣기</b></span></button>
  </div></div>`;
}
