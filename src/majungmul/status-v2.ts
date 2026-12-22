import { v2Icon } from "./v2-icons";

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

export function viewV2Status(input: {
  quota: string;
  range: string;
  todos: { title: string; detail: string; act: string; value?: string; post?: string; channel?: string; copy?: boolean }[];
  checks?: { id: string; title: string; thumb: string }[];
  days: { key: string; label: string; date: number; on: boolean; today: boolean; posted: boolean }[];
  stats: { label: string; value: string }[];
  posts: { id: string; title: string; when: string; thumb: string; channels: { mark: string; color: string; done: boolean }[] }[];
  scores: { label: string; hint: string; value: string }[];
  placeNote: string;
  placeOpen: boolean;
  placeLogs: string;
  placeDir?: string;
  placeCall?: string;
}) {
  const chev = v2Icon("chev", 18);
  return `<div class="mj-v2-status">
    <header class="mj-v2-pagehead"><div><h1>현황</h1><p>${esc(input.range)}</p></div></header>
    ${input.quota ? `<a class="mj-v2-quota" href="/pricing">${esc(input.quota)}</a>` : ""}
    <section class="mj-v2-home-card">
      <div class="mj-v2-statushead"><h2>할 일</h2>${(input.checks || []).length > 1 ? `<button type="button" class="mj-v2-textlink" data-act="inboxAll">모두 확인</button>` : `<span>${input.todos.length + (input.checks || []).length}</span>`}</div>
      ${input.todos.length ? input.todos.map((item) => `<div class="mj-v2-statusrow">
        <span><b>${esc(item.title)}</b><span>${esc(item.detail)}</span></span>
        ${item.copy ? `<button type="button" class="mj-v2-textlink" data-act="copy" data-p="${esc(item.post || "")}" data-c="${esc(item.channel || "")}">복사하기</button>` : `<button type="button" class="mj-v2-statusgo" data-act="${esc(item.act)}" data-v="${esc(item.value || "")}" aria-label="${esc(item.title)}">${chev}</button>`}
      </div>`).join("") : ""}
      ${(input.checks || []).map((item) => `<div class="mj-v2-check">
        ${item.thumb ? `<img src="${esc(item.thumb)}" alt="">` : `<span class="mj-v2-checkph" aria-hidden="true">${v2Icon("image", 18)}</span>`}
        <span><b>${esc(item.title)}</b></span>
        <span class="mj-v2-checkacts"><button type="button" data-act="inYes" data-i="${esc(item.id)}">맞아요</button><button type="button" data-act="inNo" data-i="${esc(item.id)}">아니에요</button></span>
      </div>`).join("")}
      ${input.todos.length || (input.checks || []).length ? "" : `<p class="mj-v2-helptext">지금 처리할 일은 없어요.</p>`}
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
      <label class="mj-v2-field"><span>이번 주 길찾기</span><input id="psDir" class="mj-v2-input" inputmode="numeric" value="${esc(input.placeDir || "")}"></label>
      <label class="mj-v2-field"><span>이번 주 전화</span><input id="psCall" class="mj-v2-input" inputmode="numeric" value="${esc(input.placeCall || "")}"></label>
      <button type="button" class="mj-v2-flow-go" data-act="savePs">기록하기</button>
    </div></div>` : ""}
  </div>`;
}

export function viewV2Post(input: {
  id: string;
  title: string;
  when: string;
  thumb: string;
  tab: string;
  channels: { id: string; name: string; mark: string; color: string; status: string; copy: boolean; url: string; posted: boolean }[];
  draftTitle: string;
  draftBody: string;
  blogPending: boolean;
}) {
  const tab = input.channels.some((item) => item.id === input.tab) ? input.tab : (input.channels[0] && input.channels[0].id) || "";
  return `<div class="mj-v2-postsheet" data-act="closeModal"><div role="dialog" aria-modal="true" aria-labelledby="pmh" data-stop="1">
    <div class="mj-v2-sheethead"><h2 id="pmh">올린 글</h2><button type="button" data-act="closeModal">닫기</button></div>
    <div class="mj-v2-postbody">
      <div class="mj-v2-posthead">${input.thumb ? `<img src="${esc(input.thumb)}" alt="">` : `<span class="mj-v2-postph">${v2Icon("text", 22)}</span>`}<div><b>${esc(input.title)}</b><div class="mj-v2-helptext">${esc(input.when)}</div></div></div>
      <div>${input.channels.map((item) => `<div class="mj-v2-postrow">
        <span class="mj-v2-mark" style="background:${esc(item.color)}">${esc(item.mark)}</span>
        <span style="flex:1;min-width:0"><b>${esc(item.name)}</b><span>${esc(item.status)}</span></span>
        ${item.copy ? `<button type="button" class="mj-v2-postcopy" data-act="copy" data-p="${esc(input.id)}" data-c="${esc(item.id)}">복사하기</button>` : item.url ? `<a class="mj-v2-textlink" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">보기</a>` : ""}
      </div>`).join("")}</div>
      <div class="mj-v2-chips">${input.channels.map((item) => `<button type="button" class="mj-v2-chip${item.id === tab ? " is-on" : ""}" data-act="postTab" data-v="${esc(item.id)}">${esc(item.name)}</button>`).join("")}</div>
      <div class="mj-v2-postpreview">${input.draftTitle ? `<b>${esc(input.draftTitle)}</b>` : ""}<p>${esc(input.draftBody)}</p></div>
    </div>
    <div class="mj-v2-postfoot">
      ${input.blogPending ? `<button type="button" class="mj-v2-flow-go" data-act="v2BlogCopyOpen" data-p="${esc(input.id)}">블로그 글 복사하고 네이버 열기</button><p class="mj-v2-helptext">붙여 넣고 올린 뒤 ‘네이버에 올렸어요’를 눌러 주세요.</p><button type="button" class="mj-v2-outline" data-act="markDone" data-p="${esc(input.id)}" data-c="blog">네이버에 올렸어요</button>` : ""}
      <div class="mj-v2-postmore">
        <button type="button" data-act="copyPost" data-v="${esc(tab)}">이 글 복사</button>
        <button type="button" data-act="reusePost">같은 주제로 새 글</button>
        <button type="button" data-act="delPost">기록 지우기</button>
      </div>
    </div>
  </div></div>`;
}
