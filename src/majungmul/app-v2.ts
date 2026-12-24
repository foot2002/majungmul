import { v2Icon } from "./v2-icons";

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

const chev = v2Icon("chev", 18);

export type V2HomeTodo = { title: string; detail: string; done: boolean; act: string; value?: string; icon?: string };
export type V2Check = { id: string; title: string; thumb: string; eventEnd?: string; needsPrice?: boolean };
export function viewV2Check(item: V2Check) {
  return `<div class="mj-v2-check">
    ${item.thumb ? `<img src="${esc(item.thumb)}" alt="">` : `<span class="mj-v2-checkph" aria-hidden="true">${v2Icon("image", 18)}</span>`}
    <span><b>${esc(item.title)}</b>
      ${item.eventEnd !== undefined ? `<label class="mj-v2-label" for="ev${esc(item.id)}">이벤트 종료일<input id="ev${esc(item.id)}" class="mj-v2-input" type="date" value="${esc(item.eventEnd)}"></label>` : ""}
      ${item.needsPrice ? `<label class="mj-v2-label" for="price${esc(item.id)}">메뉴 가격<input id="price${esc(item.id)}" class="mj-v2-input" inputmode="numeric" placeholder="가격을 확인해 주세요"></label>` : ""}
    </span>
    <span class="mj-v2-checkacts"><button type="button" data-act="inYes" data-i="${esc(item.id)}">맞아요</button><button type="button" data-act="inNo" data-i="${esc(item.id)}">아니에요</button></span>
  </div>`;
}
export type V2HomeTopic = { tag: string; title: string; why: string };

export function v2TodayLabel(now = new Date()) {
  const days = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
  return `${now.getMonth() + 1}월 ${now.getDate()}일 ${days[now.getDay()]}`;
}

export function v2WhenLabel(at: number, now = Date.now()) {
  if (!at) return "";
  const date = new Date(at);
  const today = new Date(now);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const hour = date.getHours();
  const minute = String(date.getMinutes()).padStart(2, "0");
  const clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${minute}`;
  if (day === start) return `오늘 ${clock}`;
  if (day === start - 86400000) return `어제 ${clock}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${clock}`;
}

export function viewV2Home(input: {
  greeting: boolean;
  shop: string;
  quota: string;
  quotaHref: string;
  draft: { title: string; step: string; photo: string; when: string } | null;
  todos: V2HomeTodo[];
  checks?: V2Check[];
  topics: V2HomeTopic[];
  question: string;
  answer: string;
  showMic: boolean;
  weekCount: number;
  weekGoal: number;
  photoCount: number;
  storyCount: number;
  thumbs: string[];
  now?: Date;
  notice?: { id: string; categoryLabel: string; title: string } | null;
  noticeHref?: string;
}) {
  const open = input.todos.filter((item) => !item.done).length;
  const title = input.greeting ? "반가워요, 사장님" : "오늘";
  const sub = input.greeting ? `${input.shop || "우리 가게"} · 처음 오셨어요` : v2TodayLabel(input.now);
  const quota = input.quota
    ? `<a class="mj-v2-quota" href="${esc(input.quotaHref)}"><i></i>${esc(input.quota)}</a>`
    : "";
  const draft = input.draft ? `<section class="mj-v2-home-card mj-v2-draft">
    <div class="mj-v2-draft-top"><span class="mj-v2-pill">쓰던 글</span><span>${esc(input.draft.when)}</span></div>
    <button type="button" class="mj-v2-draft-main" data-act="v2Resume" data-v="continue">
      ${input.draft.photo ? `<img src="${esc(input.draft.photo)}" alt="">` : `<span class="mj-v2-draft-ph" aria-hidden="true">${v2Icon("pencil", 22)}</span>`}
      <span><b>${esc(input.draft.title || "제목 없는 글")}</b><span>${esc(input.draft.step)}</span></span>
    </button>
    <button type="button" class="mj-v2-continue" data-act="v2Resume" data-v="continue">이어서 쓰기</button>
  </section>` : "";
  const checkItems = input.checks || [];
  const checks = checkItems.map(viewV2Check).join("");
  const checkHead = checkItems.length ? `<span>확인할 것 ${checkItems.length}개</span>` : `<span>${input.todos.length - open}/${input.todos.length}</span>`;
  const todos = open || checkItems.length ? `<section class="mj-v2-home-card mj-v2-todos">
    <div class="mj-v2-sec"><h2>먼저 해 두면 좋은 일</h2>${checkHead}</div>
    ${input.todos.map((item) => `<button type="button" class="mj-v2-row${item.done ? " is-done" : ""}" data-act="${esc(item.act)}"${item.value ? ` data-v="${esc(item.value)}"` : ""}>
      <span class="mj-v2-row-ico" aria-hidden="true">${v2Icon(item.icon || "store", 22)}</span>
      <span><b>${esc(item.title)}</b><span>${esc(item.detail)}</span></span>
      ${item.done ? "" : chev}
    </button>`).join("")}
    ${checks}
  </section>` : "";
  const topics = input.topics.slice(0, 3).map((topic, index) => `<button type="button" class="mj-v2-row" data-act="pickTopic" data-i="${index}">
    <span class="mj-v2-pill">${esc(topic.tag || "주제")}</span>
    <span><b>${esc(topic.title)}</b><span>${esc(topic.why)}</span></span>
    ${chev}
  </button>`).join("");
  const dots = Array.from({ length: input.weekGoal }, (_, index) => `<i class="${index < input.weekCount ? "is-on" : ""}"></i>`).join("");
  const thumbs = input.thumbs.slice(0, 3).map((src) => `<img src="${esc(src)}" alt="">`).join("");
  return `<div class="mj-v2-home">
    <header class="mj-v2-pagehead">
      <div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>
      <button type="button" class="mj-v2-help" data-act="homeHelp" aria-label="도움말">${v2Icon("help", 22)}</button>
    </header>
    ${quota}
    ${input.notice ? `<div class="mj-v2-home-notice"><a href="${esc(input.noticeHref || `/notice/${input.notice.id}?from=app`)}"><em>${esc(input.notice.categoryLabel)}</em><span>${esc(input.notice.title)}</span></a><button type="button" data-act="noticeHide" data-v="${esc(input.notice.id)}" aria-label="공지 닫기">×</button></div>` : ""}
    <div class="mj-v2-home-cols">
      <div class="mj-v2-home-main">
        ${draft}
        ${todos}
        <section class="mj-v2-home-card mj-v2-start">
          <h2>오늘 무엇을 올릴까요?</h2>
          <p>사진 한 장이면 블로그·인스타·쇼츠 글이 한 번에 나와요.</p>
          <div>
            <button type="button" class="is-photo" data-act="homePhoto">${v2Icon("camera", 26)}<span>사진으로 시작</span></button>
            <button type="button" data-act="homeIdea">${v2Icon("pencil", 26)}<span>글부터 시작</span></button>
          </div>
        </section>
        <section class="mj-v2-home-card mj-v2-q">
          <span class="mj-v2-pill is-quiet">오늘의 질문 · 30초</span>
          <h2>${esc(input.question)}</h2>
          <label class="sr" for="qAns">오늘의 답</label>
          <textarea id="qAns" class="mj-v2-input" rows="3" placeholder="말하듯 짧게 적어 주세요">${esc(input.answer)}</textarea>
          <div class="mj-v2-q-actions">
            <button type="button" class="mj-v2-textlink" data-act="nextQ">다른 질문</button>
            <span>${input.showMic ? `<button type="button" class="mj-v2-quiet" data-act="dict" data-t="qAns">말로 답하기</button>` : ""}<button type="button" class="mj-v2-save" data-act="saveQ">저장</button></span>
          </div>
          <p>답은 우리 가게 › 가게 이야기에 모여서 다음 글에 쓰여요.</p>
        </section>
      </div>
      <div class="mj-v2-home-side">
        <section class="mj-v2-home-card mj-v2-topics">
          <div class="mj-v2-sec"><h2>이런 글은 어때요</h2><button type="button" class="mj-v2-textlink" data-act="aiTopics">더 보기</button></div>
          ${topics}
        </section>
        <section class="mj-v2-home-card mj-v2-sum">
          <button type="button" class="mj-v2-row" data-act="nav" data-v="status">
            <span class="mj-v2-row-ico" aria-hidden="true">${v2Icon("chart", 22)}</span>
            <span><b>이번 주 올린 글</b><span>목표 ${input.weekGoal}건 중 ${input.weekCount}건</span></span>
            <span class="mj-v2-dots" aria-hidden="true">${dots}</span>
            ${chev}
          </button>
          <button type="button" class="mj-v2-row" data-act="nav" data-v="library">
            <span class="mj-v2-row-ico" aria-hidden="true">${v2Icon("box", 22)}</span>
            <span><b>자료함</b><span>사진 ${input.photoCount} · 이야기 ${input.storyCount}</span></span>
            <span class="mj-v2-thumbs">${thumbs}</span>
            ${chev}
          </button>
        </section>
      </div>
    </div>
  </div>`;
}

const NAV = [
  { id: "home", label: "오늘", icon: "home" },
  { id: "status", label: "현황", icon: "chart" },
  { id: "create", label: "새 글", icon: "plus" },
  { id: "store", label: "우리 가게", icon: "store" },
  { id: "library", label: "자료함", icon: "box" },
];

export function v2AppNav(input: {
  view: string;
  statusDot: boolean;
  shop: string;
  email: string;
  plan: string;
  loggedIn: boolean;
  admin?: boolean;
  accountOpen: boolean;
  helpHref?: string;
}) {
  const current = (id: string) => input.view === id ? ` aria-current="page"` : "";
  const sideItem = (id: string, label: string, icon: string) => `<button type="button" class="mj-v2-side-item" data-act="nav" data-v="${id}"${current(id)}>${v2Icon(icon, 22)}<span>${esc(label)}</span></button>`;
  const account = input.loggedIn
    ? `<button type="button" class="mj-v2-side-account" data-act="v2Account" aria-expanded="${input.accountOpen}"><span><b>${esc(input.shop || "사장님")}</b><span>${esc(input.email)}</span></span>${chev}</button>
      <div class="mj-v2-account-menu"${input.accountOpen ? "" : " hidden"}>
        ${input.admin ? `<a href="/admin">관리자</a>` : ""}
        <button type="button" data-act="nav" data-v="account">가입 정보 수정</button>
        <button type="button" data-act="logout">로그아웃</button>
      </div>`
    : `<button type="button" class="mj-v2-side-account" data-act="nav" data-v="login"><span><b>로그인</b><span>가입하고 이어서 써요</span></span>${chev}</button>`;
  const side = `<button type="button" class="mj-v2-side-logo" data-act="goLanding"><img src="/brand/logo-horizontal.svg" alt="마중물ON"></button>
    <button type="button" class="mj-v2-side-new" data-act="nav" data-v="create"${current("create")}>${v2Icon("plus", 20, 2.4)}새 글 만들기</button>
    ${sideItem("home", "오늘", "home")}
    ${sideItem("status", "현황", "chart")}
    ${sideItem("store", "우리 가게", "store")}
    ${sideItem("library", "자료함", "box")}
    <div class="mj-v2-side-foot">
      <a href="${input.loggedIn ? "/billing" : "/pricing"}">${v2Icon("card", 22)}<span><b>요금제</b>${input.plan ? `<span>${esc(input.plan)}</span>` : ""}</span>${chev}</a>
      <a href="/guide">${v2Icon("book", 22)}<span><b>사용법</b></span>${chev}</a>
      <a href="${esc(input.helpHref || "/notice?from=app")}">${v2Icon("help", 22)}<span><b>소통하기</b></span>${chev}</a>
      ${account}
    </div>`;
  const bottom = NAV.map((item) => {
    const dot = item.id === "status" && input.statusDot ? `<i class="mj-v2-dot"></i>` : "";
    if (item.id === "create") return `<button type="button" class="mj-v2-tab is-new" data-act="nav" data-v="create"${current("create")}><span aria-hidden="true">${v2Icon("plus", 20, 2.4)}</span>새 글</button>`;
    return `<button type="button" class="mj-v2-tab" data-act="nav" data-v="${item.id}"${current(item.id)}><span>${v2Icon(item.icon, 23)}${dot}</span>${esc(item.label)}</button>`;
  }).join("");
  return { side, bottom };
}
