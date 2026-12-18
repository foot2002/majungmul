import { v2Icon } from "./v2-icons";

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

export function viewV2Status(input: {
  quota: string;
  range: string;
  todos: { title: string; detail: string; act: string; value?: string; post?: string; channel?: string; copy?: boolean }[];
  days: { key: string; label: string; date: number; on: boolean; today: boolean; posted: boolean }[];
  stats: { label: string; value: string }[];
  posts: { id: string; title: string; when: string; thumb: string; channels: { mark: string; color: string; done: boolean }[] }[];
  scores: { label: string; hint: string; value: string }[];
  placeNote: string;
  placeOpen: boolean;
  placeLogs: string;
}) {
  const chev = v2Icon("chev", 18);
  return `<div class="mj-v2-status">
    <header class="mj-v2-pagehead"><div><h1>현황</h1><p>${esc(input.range)}</p></div></header>
    ${input.quota ? `<a class="mj-v2-quota" href="/pricing">${esc(input.quota)}</a>` : ""}
    <section class="mj-v2-home-card">
      <div class="mj-v2-statushead"><h2>할 일</h2><span>${input.todos.length}</span></div>
      ${input.todos.length ? input.todos.map((item) => `<div class="mj-v2-statusrow">
        <span><b>${esc(item.title)}</b><span>${esc(item.detail)}</span></span>
        ${item.copy ? `<button type="button" class="mj-v2-textlink" data-act="copy" data-p="${esc(item.post || "")}" data-c="${esc(item.channel || "")}">복사하기</button>` : `<button type="button" class="mj-v2-iconbtn" data-act="${esc(item.act)}" data-v="${esc(item.value || "")}" aria-label="${esc(item.title)}">${chev}</button>`}
      </div>`).join("") : `<p class="mj-v2-helptext">지금 처리할 일은 없어요.</p>`}
    </section>
    <section class="mj-v2-home-card">
      <div class="mj-v2-statushead"><h2>이번 주</h2><button type="button" class="mj-v2-textlink" data-act="statusDay" data-v="">전체 보기</button></div>
      <div class="mj-v2-week">${input.days.map((day) => `<button type="button" class="mj-v2-weekday${day.today ? " is-today" : ""}${day.on ? " is-on" : ""}" data-act="statusDay" data-v="${esc(day.key)}" aria-pressed="${day.on}"><span>${esc(day.label)}</span><b>${day.date}</b><i class="${day.posted ? "is-on" : ""}"></i></button>`).join("")}</div>
      <p class="mj-v2-helptext">날짜를 누르면 그날 올린 글만 보여요.</p>
    </section>
    <section class="mj-v2-statgrid">${input.stats.map((item) => `<div><span>${esc(item.label)}</span><b>${esc(item.value)}</b></div>`).join("")}</section>
    <section class="mj-v2-home-card">
      <div class="mj-v2-statushead"><h2>올린 글</h2></div>
      <p class="mj-v2-helptext"><i class="mj-v2-dot-ok"></i>올렸어요 <i class="mj-v2-dot-wait"></i>직접 올리기 남음</p>
      ${input.posts.length ? input.posts.map((post) => `<button type="button" class="mj-v2-statuspost" data-act="openPost" data-v="${esc(post.id)}">
        <span class="mj-v2-statusph">${post.thumb ? `<img src="${esc(post.thumb)}" alt="">` : v2Icon("text", 22)}</span>
        <span><b>${esc(post.title)}</b><span>${esc(post.when)}</span><span class="mj-v2-statuschs">${post.channels.map((ch) => `<i style="background:${esc(ch.color)}">${esc(ch.mark)}<em class="${ch.done ? "is-ok" : "is-wait"}"></em></i>`).join("")}</span></span>
        ${chev}
      </button>`).join("") : `<p class="mj-v2-helptext">아직 올린 글이 없어요.</p>`}
    </section>
    <section class="mj-v2-home-card">
      <h2>잘 되고 있나요?</h2>
      ${input.scores.map((item) => `<div class="mj-v2-statusrow"><span><b>${esc(item.label)}</b><span>${esc(item.hint)}</span></span><strong>${esc(item.value)}</strong></div>`).join("")}
      <p class="mj-v2-helptext">인스타·쇼츠·스레드의 조회 수는 채널을 연결한 뒤에만 가져와요.</p>
    </section>
    <section class="mj-v2-home-card">
      <h2>네이버 플레이스 반응</h2>
      <p class="mj-v2-helptext">${esc(input.placeNote)}</p>
      <button type="button" class="mj-v2-row" data-act="v2PlaceSheet"><span class="mj-v2-row-ico">${v2Icon("store", 22)}</span><span><b>이번 주 숫자 적기</b><span>길찾기 · 전화 · 30초</span></span>${chev}</button>
      ${input.placeLogs}
    </section>
    ${input.placeOpen ? `<div class="mj-v2-sheetbg" data-act="v2PlaceClose"><div class="mj-v2-sheet" role="dialog" aria-modal="true" data-stop="1">
      <div class="mj-v2-sheethead"><h2>플레이스 숫자 적기</h2><button type="button" data-act="v2PlaceClose" aria-label="닫기">${v2Icon("x", 22)}</button></div>
      <label class="mj-v2-field"><span>이번 주 길찾기</span><input id="psDir" class="mj-v2-input" inputmode="numeric"></label>
      <label class="mj-v2-field"><span>이번 주 전화</span><input id="psCall" class="mj-v2-input" inputmode="numeric"></label>
      <button type="button" class="mj-v2-flow-go" data-act="savePs">기록하기</button>
    </div></div>` : ""}
  </div>`;
}
