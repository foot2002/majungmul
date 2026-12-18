import { photoDraftQuality } from "@/lib/ai/photo-promotion";

const UI_KEY = "mj_ui";

export function syncUiVersion(
  search = typeof location === "undefined" ? "" : location.search,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage,
): boolean {
  const asked = new URLSearchParams(search).get("ui");
  if ((asked === "v1" || asked === "v2") && storage) {
    try { storage.setItem(UI_KEY, asked); } catch { /* ignore quota */ }
  }
  let stored = "v1";
  if (storage) {
    try { stored = storage.getItem(UI_KEY) || "v1"; } catch { stored = "v1"; }
  }
  const mode = asked === "v1" || asked === "v2" ? asked : stored;
  return mode === "v2";
}

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const LABELS: Record<string, string> = {
  blog: "블로그",
  insta: "인스타그램",
  threads: "스레드",
  facebook: "페이스북",
};

export function issuesForChannel(
  drafts: Record<string, { title?: string; body?: string }>,
  channel: string,
) {
  const label = LABELS[channel];
  if (!label) return [];
  return photoDraftQuality(drafts).filter((line) => line.startsWith(`${label}:`));
}

export function createV2Making(input: {
  topic: string;
  channels: { id: string; name: string }[];
  menuOpen: boolean;
  note?: string;
}): string {
  const rows = input.channels.map((ch) => `<li class="mj-v2-make">
    <span class="mj-v2-spin" aria-hidden="true"></span>
    <span class="mj-v2-make-name">${esc(ch.name)}</span>
    <span class="mj-v2-make-state">쓰는 중</span>
  </li>`).join("");
  return `<section class="mj-v2" aria-label="글 생성">
    ${head("글을 만들고 있어요", input.menuOpen, true)}
    <div class="mj-v2-body">
      <p class="mj-v2-lead">${esc(input.topic || "이번 글")} 글을 채널에 맞게 쓰고 있어요. 글이 다 모이면 함께 보여 드려요.</p>
      <ul class="mj-v2-makes">${rows}</ul>
    </div>
    ${bar("취소하고 사진 확인", "cancelGeneration", "", input.note || "", true)}
  </section>`;
}

export function createV2Review(input: {
  channels: { id: string; name: string; title: boolean }[];
  tab: string;
  drafts: Record<string, { title?: string; body?: string }>;
  photos: string[];
  materials: string[];
  rewriteLeft: number;
  editing: boolean;
  menuOpen: boolean;
  saveLabel: string;
  saveFailed: boolean;
  example: boolean;
  note?: string;
}): string {
  const tab = input.channels.some((c) => c.id === input.tab) ? input.tab : input.channels[0]?.id || "blog";
  const draft = input.drafts[tab] || { title: "", body: "" };
  const channel = input.channels.find((c) => c.id === tab);
  const issues = issuesForChannel(input.drafts, tab);
  const issueLine = issues[0] || "";
  const tabs = input.channels.map((c) => {
    const on = c.id === tab;
    const dot = issuesForChannel(input.drafts, c.id).length ? `<span class="mj-v2-dot" aria-hidden="true"></span>` : "";
    return `<button type="button" class="mj-v2-tab${on ? " is-on" : ""}" role="tab" aria-selected="${on}" data-act="tab" data-v="${esc(c.id)}">${esc(LABELS[c.id] || c.name)}${dot}</button>`;
  }).join("");
  const photos = input.photos.slice(0, 4).map((src) => `<img src="${esc(src)}" alt="">`).join("");
  const titleField = channel?.title
    ? `<label class="mj-v2-label" for="dTitle">제목<input id="dTitle" class="mj-v2-input" data-draft="title" value="${esc(draft.title || "")}"></label>`
    : "";
  const materials = input.materials.length
    ? input.materials.map((name) => `<li>${esc(name)}</li>`).join("")
    : `<li>이번 글에 고른 자료가 없어요.</li>`;
  const left = Math.max(0, input.rewriteLeft);
  const disabled = left <= 0 ? " disabled" : "";
  const save = input.example ? "" : input.saveLabel;
  return `<section class="mj-v2" aria-label="글 확인">
    ${head("글 4개를 만들었어요", input.menuOpen, false)}
    <div class="mj-v2-tabs" role="tablist" aria-label="채널">${tabs}</div>
    <div class="mj-v2-split${input.editing ? " is-editing" : ""}">
      <div class="mj-v2-main">
        ${issueLine ? `<p class="mj-v2-issue"><span class="mj-v2-dot" aria-hidden="true"></span><span>${esc(issueLine)}</span></p>` : ""}
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>이렇게 보여요</span><span id="mj-v2-save">${esc(save)}</span></div>
          ${photos ? `<div class="mj-v2-photos">${photos}</div>` : ""}
          ${draft.title ? `<p class="mj-v2-title">${esc(draft.title)}</p>` : ""}
          <p class="mj-v2-copy">${esc(draft.body || "")}</p>
          <div class="mj-v2-row">
            <button type="button" class="mj-v2-chip mj-v2-edit-open" data-act="v2Edit">본문 직접 고치기</button>
            <button type="button" class="mj-v2-chip" data-act="copyDraft">홍보 글 복사</button>
          </div>
        </div>
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>AI로 고치기 · ${left}번 남음</span><button type="button" class="mj-v2-link" data-act="restore">처음 글로</button></div>
          <div class="mj-v2-row">
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="short"${disabled}>더 짧게</button>
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="friendly"${disabled}>더 친근하게</button>
            <button type="button" class="mj-v2-chip" data-act="rw" data-v="detail"${disabled}>가게 이야기 더 넣기</button>
          </div>
        </div>
        <div class="mj-v2-card">
          <div class="mj-v2-card-head"><span>이번 글에 쓴 자료</span><button type="button" class="mj-v2-link" data-act="openPicker">바꾸고 다시 쓰기</button></div>
          <ul class="mj-v2-mats">${materials}</ul>
        </div>
      </div>
      <div class="mj-v2-editor" role="dialog" aria-label="직접 고치기">
        <div class="mj-v2-card-head"><span>직접 고치기</span><button type="button" class="mj-v2-close" data-act="v2Close">닫기</button></div>
        ${titleField}
        <label class="mj-v2-label" for="dBody">본문<textarea id="dBody" class="mj-v2-input" data-draft="body" rows="${tab === "blog" ? 12 : 7}">${esc(draft.body || "")}</textarea></label>
        <button type="button" class="mj-v2-retry" id="mj-v2-retry" data-act="saveDraft"${input.saveFailed ? "" : " hidden"}>다시 시도</button>
      </div>
    </div>
    ${bar("다음: 쇼츠", "createStep", "3", input.note || "", false, save)}
  </section>`;
}

function head(title: string, menuOpen: boolean, making: boolean) {
  return `<div class="mj-v2-head">${topBar(title, menuOpen, making)}${progress(2)}</div>`;
}

function topBar(title: string, menuOpen: boolean, making: boolean) {
  return `<header class="mj-v2-top">
    <button type="button" class="mj-v2-icon" data-act="${making ? "cancelGeneration" : "backInput"}" aria-label="뒤로">←</button>
    <h1>${esc(title)}</h1>
    <button type="button" class="mj-v2-icon" data-act="v2Menu" aria-label="더보기: 처음부터 다시하기, 나가기" aria-expanded="${menuOpen}">···</button>
    <div class="mj-v2-menu"${menuOpen ? "" : " hidden"}>
      <button type="button" data-act="resetCreate">처음부터 다시하기</button>
      <button type="button" data-act="goLanding">나가기</button>
    </div>
  </header>`;
}

function progress(step: number) {
  const bars = [1, 2, 3, 4].map((n) => `<i class="${n <= step ? "is-on" : ""}"></i>`).join("");
  return `<div class="mj-v2-progress"><div class="mj-v2-bars" aria-hidden="true">${bars}</div><span>${step}/4 글 생성</span></div>`;
}

function bar(label: string, act: string, value: string, note: string, quiet = false, save = "") {
  const data = value ? ` data-v="${esc(value)}"` : "";
  const line = note ? `<p class="mj-v2-note">${esc(note)}</p>` : "";
  const status = save ? `<p class="mj-v2-bar-save" id="mj-v2-save-bar">${esc(save)}</p>` : "";
  const tone = quiet ? " mj-v2-go-quiet" : "";
  return `<div class="mj-v2-bar"><div class="mj-v2-bar-meta">${status}${line}</div><button type="button" class="mj-v2-go${tone}" data-act="${esc(act)}"${data}>${esc(label)}</button></div>`;
}
