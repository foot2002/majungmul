import { v2Icon } from "./v2-icons";
import { weeklyHoursSentence, type DayHours, type WritingStyle } from "./shop-details";

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] || ch));
}

const chev = v2Icon("chev", 18);
const check = v2Icon("check", 18, 2.4);

export const V2_DAYS = ["월", "화", "수", "목", "금", "토", "일"] as const;
export const V2_HOUR_PRESETS = [
  { open: "10:00", close: "21:00" },
  { open: "11:00", close: "22:00" },
];
export const V2_BAN_SUGGEST: Record<string, string[]> = {
  restaurant: ["가성비", "역대급", "완벽한", "100%"],
  cafe: ["가성비", "역대급", "완벽한", "100%"],
  academy: ["무조건 합격", "전국 1위", "100%", "완벽한"],
  beauty: ["완벽한", "100%", "부작용 없음", "기적"],
  retail: ["가성비", "역대급", "완벽한", "100%"],
  hospital: ["완벽한", "100%", "기적", "부작용 없음"],
};

export type V2HoursDraft = {
  days: string[];
  open: string;
  close: string;
  custom: boolean;
  breakOn: boolean;
  breakStart: string;
  breakEnd: string;
};

export function v2DefaultHours(): V2HoursDraft {
  return { days: ["화", "수", "목", "금", "토", "일"], open: "10:00", close: "21:00", custom: false, breakOn: false, breakStart: "15:00", breakEnd: "17:00" };
}

export function v2EmptyHours(): V2HoursDraft {
  return { days: [], open: "", close: "", custom: false, breakOn: false, breakStart: "", breakEnd: "" };
}

function padTime(value: string) {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match || !match[1] || !match[2]) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function expandDayToken(token: string) {
  if (token === "매일") return V2_DAYS.slice();
  const days: string[] = [];
  for (const part of token.split("·")) {
    const range = part.split("–");
    const from = range[0] || "";
    const to = range[1] || "";
    if (range.length === 1) {
      if (!V2_DAYS.includes(from as typeof V2_DAYS[number])) return null;
      days.push(from);
    } else if (range.length === 2) {
      const start = V2_DAYS.indexOf(from as typeof V2_DAYS[number]);
      const end = V2_DAYS.indexOf(to as typeof V2_DAYS[number]);
      if (start < 0 || end < start) return null;
      for (let index = start; index <= end; index++) {
        const day = V2_DAYS[index];
        if (!day) return null;
        days.push(day);
      }
    } else return null;
  }
  return days.length ? days : null;
}

/** Reads a sentence this screen wrote. Extra words, such as brunch hours, stay unreadable. */
export function v2ParseHours(sentence: string): V2HoursDraft | null {
  const text = String(sentence || "").trim().replace(/-/g, "–").replace(/\s+/g, " ");
  if (!text) return null;
  const match = text.match(/^(매일|[월화수목금토일](?:–[월화수목금토일])?(?:·[월화수목금토일](?:–[월화수목금토일])?)*) (\d{1,2}:\d{2})–(\d{1,2}:\d{2})(?: · 브레이크 (\d{1,2}:\d{2})–(\d{1,2}:\d{2}))?(?: · (.+) 휴무)?$/);
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const days = expandDayToken(match[1]);
  const open = padTime(match[2]);
  const close = padTime(match[3]);
  if (!days || !open || !close) return null;
  const closed = V2_DAYS.filter((day) => !days.includes(day));
  if (match[6]) {
    const named = match[6].split("·").map((part) => part.replace(/요일$/, ""));
    if (named.length !== closed.length || named.some((day, index) => day !== closed[index])) return null;
  } else if (closed.length) return null;
  const breakStart = match[4] ? padTime(match[4]) : "";
  const breakEnd = match[5] ? padTime(match[5]) : "";
  const preset = V2_HOUR_PRESETS.some((item) => item.open === open && item.close === close);
  return {
    days,
    open,
    close,
    custom: !preset,
    breakOn: !!(breakStart && breakEnd),
    breakStart: breakStart || "15:00",
    breakEnd: breakEnd || "17:00",
  };
}

export function v2HoursSentence(draft: V2HoursDraft) {
  const openDays = V2_DAYS.filter((day) => draft.days.includes(day));
  if (!openDays.length || !draft.open || !draft.close) return "";
  if (draft.breakOn && (!draft.breakStart || !draft.breakEnd)) return "";
  const closed = V2_DAYS.filter((day) => !draft.days.includes(day));
  const range = compressDays(openDays);
  const br = draft.breakOn && draft.breakStart && draft.breakEnd ? ` · 브레이크 ${draft.breakStart}–${draft.breakEnd}` : "";
  const rest = closed.length ? ` · ${closed.map((day) => `${day}요일`).join("·")} 휴무` : "";
  return `${range} ${draft.open}–${draft.close}${br}${rest}`;
}

function compressDays(days: readonly string[]) {
  if (days.length === 7) return "매일";
  const groups: string[][] = [];
  for (const day of days) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    if (last && prev && V2_DAYS.indexOf(day as typeof V2_DAYS[number]) === V2_DAYS.indexOf(prev as typeof V2_DAYS[number]) + 1) last.push(day);
    else groups.push([day]);
  }
  return groups.map((group) => group.length > 1 ? `${group[0]}–${group[group.length - 1]}` : group[0]).join("·");
}

export function v2ShopSteps(input: {
  industryPicked: boolean;
  name: string;
  area: string;
  hours: string;
  traitsOk: boolean;
  menuOk: boolean;
  strengths: number;
  tone: string;
}) {
  return [
    input.industryPicked,
    !!(input.name.trim() && input.area.trim()),
    !!input.hours.trim(),
    input.traitsOk,
    input.menuOk,
    input.strengths > 0,
    !!input.tone,
  ];
}

export function v2FirstEmptyStep(steps: boolean[]) {
  const index = steps.findIndex((ok) => !ok);
  return index < 0 ? 8 : index + 1;
}

function chip(label: string, on: boolean, act: string, extra = "") {
  return `<button type="button" class="mj-v2-chip${on ? " is-on" : ""}" data-act="${act}" ${extra} aria-pressed="${on}">${esc(label)}</button>`;
}

function flowBar(step: number, edit: boolean) {
  if (edit || step > 7) return "";
  const bars = Array.from({ length: 7 }, (_, index) => `<i class="${index < step ? "is-on" : ""}"></i>`).join("");
  return `<div class="mj-v2-flow-progress"><div>${bars}</div><span>${step}/7</span></div>`;
}

function flowShell(input: { title: string; later: boolean; back: string; step: number; edit: boolean; body: string; action: string; actionLabel: string; save: string }) {
  return `<div class="mj-v2-flow">
    <header class="mj-v2-flow-bar">
      <button type="button" class="mj-v2-flow-back" data-act="${esc(input.back)}" aria-label="뒤로">${v2Icon("back", 22)}</button>
      <b>${esc(input.title)}</b>
      ${input.later ? `<button type="button" class="mj-v2-flow-later" data-act="v2FillLater">나중에</button>` : `<span class="mj-v2-flow-later"></span>`}
    </header>
    ${flowBar(input.step, input.edit)}
    <div class="mj-v2-flow-body"><p class="mj-v2-store-save" id="mj-v2-store-save"${input.save ? "" : " hidden"}>${esc(input.save)}</p>${input.body}</div>
    ${input.action ? `<div class="mj-v2-flow-foot"><button type="button" class="mj-v2-flow-go" data-act="${esc(input.action)}">${esc(input.actionLabel)}</button></div>` : ""}
  </div>`;
}

export type V2StoreRow = { title: string; detail: string; act: string; value?: string; href?: string; ok?: boolean; need?: boolean; icon: string };

export function viewV2Store(input: {
  photo: string;
  name: string;
  line: string;
  filled: number;
  rows: { heading: string; items: V2StoreRow[] }[];
  logout: boolean;
  note: string;
}) {
  const left = 7 - input.filled;
  const hint = left > 0 ? `${left}개만 더 채우면 글이 더 정확해져요` : "가게 정보를 다 채웠어요";
  const groups = input.rows.map((group) => `<div class="mj-v2-store-group"><h2>${esc(group.heading)}</h2><section class="mj-v2-home-card mj-v2-store-list">
    ${group.items.map((item) => {
      const end = item.need ? `<span class="mj-v2-need"><i></i>채워 주세요</span>` : item.ok ? `<span class="mj-v2-ok">${check}</span>` : "";
      const inner = `<span class="mj-v2-row-ico" aria-hidden="true">${v2Icon(item.icon, 22)}</span><span><b>${esc(item.title)}</b>${item.detail ? `<span>${esc(item.detail)}</span>` : ""}</span>${end}${chev}`;
      if (item.href) return `<a class="mj-v2-row" href="${esc(item.href)}">${inner}</a>`;
      return `<button type="button" class="mj-v2-row" data-act="${esc(item.act)}"${item.value ? ` data-v="${esc(item.value)}"` : ""}>${inner}</button>`;
    }).join("")}
  </section></div>`).join("");
  return `<div class="mj-v2-store">
    <header class="mj-v2-pagehead"><div><h1>우리 가게</h1></div></header>
    ${input.note ? `<p class="mj-v2-store-note">${esc(input.note)}</p>` : ""}
    <section class="mj-v2-home-card mj-v2-shopcard">
      <div class="mj-v2-shophead">
        ${input.photo ? `<img src="${esc(input.photo)}" alt="">` : `<span class="mj-v2-shopph">${v2Icon("store", 26)}</span>`}
        <div><b>${esc(input.name || "우리 가게")}</b><span>${esc(input.line || "이름과 동네를 적어 주세요")}</span></div>
      </div>
      <div class="mj-v2-shopprog"><b>가게 정보 ${input.filled}/7</b><span>${esc(hint)}</span></div>
      <div class="mj-v2-shopbar" aria-hidden="true"><i style="width:${Math.round(input.filled / 7 * 100)}%"></i></div>
      ${input.filled >= 7 ? "" : `<button type="button" class="mj-v2-continue" data-act="openSetup">이어서 채우기</button>`}
    </section>
    ${groups}
    ${input.logout ? `<button type="button" class="mj-v2-logout" data-act="logout">로그아웃</button>` : ""}
  </div>`;
}

export function viewV2Fill(input: {
  step: number;
  edit: boolean;
  save: string;
  industry: string;
  industries: { id: string; label: string; desc: string; icon: string }[];
  nameLabel: string;
  name: string;
  area: string;
  hours: V2HoursDraft;
  hoursSaved: string;
  hoursFree?: boolean;
  hoursText?: string;
  hoursMode?: "uniform" | "weekly";
  weeklyHours?: DayHours[];
  writingStyle?: WritingStyle;
  traits: { key: string; label: string; options: string[]; selected: string[] }[];
  item: string;
  itemPh: string;
  sheet: string;
  menu: { name: string; price: string }[];
  menuBusy: string;
  strengths: string[];
  strengthEx: string[];
  tone: string;
  shop: string;
  doneBits: string[];
  fieldHint?: string;
}) {
  const edit = input.edit;
  const action = input.step >= 8 ? "homePhoto" : "v2FillNext";
  const actionLabel = input.step >= 8 ? "첫 글 쓰기" : edit ? "저장" : input.step === 7 ? "다 채웠어요" : "다음";
  const back = edit || input.step <= 1 || input.step >= 8 ? "v2FillLater" : "v2FillBack";
  let body = "";
  if (input.step === 1) {
    body = `<div><h1>어떤 가게인가요?</h1><p>업종에 맞춰 질문과 글이 달라져요. 나중에 바꿀 수 있어요.</p></div>
      <div class="mj-v2-picks"${input.fieldHint === "industry" ? ` aria-invalid="true" aria-describedby="mj-hint-industry"` : ""}>${input.industries.map((item) => `<button type="button" class="mj-v2-pick${input.industry === item.id ? " is-on" : ""}" data-act="setInd" data-v="${esc(item.id)}" role="radio" aria-checked="${input.industry === item.id}">
        <span class="mj-v2-row-ico">${v2Icon(item.icon, 22)}</span>
        <span><b>${esc(item.label)}</b><span>${esc(item.desc)}</span></span>
        <i></i>
      </button>`).join("")}</div>${input.fieldHint === "industry" ? `<p class="mj-v2-fieldhint" id="mj-hint-industry" role="alert">업종을 먼저 골라 주세요</p>` : ""}`;
  } else if (input.step === 2) {
    const shopInvalid = input.fieldHint === "shop" ? ` aria-invalid="true" aria-describedby="mj-hint-shop"` : "";
    body = `<div><h1>이름과 동네를 알려 주세요</h1><p>글 제목과 첫 문장에 들어가요.</p></div>
      <label class="mj-v2-field"><span>${esc(input.nameLabel)}</span><input class="mj-v2-input" data-field="name" value="${esc(input.name)}" placeholder="예) 온기카페"${shopInvalid}></label>
      <label class="mj-v2-field"><span>동네</span><input class="mj-v2-input" data-field="area" value="${esc(input.area)}" placeholder="예) 성수동"${shopInvalid}></label>
      ${input.fieldHint === "shop" ? `<p class="mj-v2-fieldhint" id="mj-hint-shop" role="alert">가게 이름과 동네를 먼저 적어 주세요</p>` : ""}
      ${edit ? `<button type="button" class="mj-v2-textlink" data-act="v2Edit" data-v="3">영업시간 고치기 · ${esc(input.hoursSaved || "아직 없어요")}</button>` : ""}`;
  } else if (input.step === 3) {
    const sentence = input.hoursFree ? (input.hoursText || input.hoursSaved) : v2HoursSentence(input.hours);
    const presetOn = (open: string, close: string) => !input.hours.custom && input.hours.open === open && input.hours.close === close;
    const savedField = input.hoursFree ? `<label class="mj-v2-field"><span>지금 저장된 영업시간</span><input class="mj-v2-input" data-v2hoursfree value="${esc(input.hoursText || input.hoursSaved)}"></label><p class="mj-v2-helptext">이 문장은 칩으로 옮길 수 없어요. 아래를 고르면 새 영업시간으로 바뀌어요.</p>` : "";
    const modeButtons=`<div class="mj-v2-chips">${chip('같은 시간으로',input.hoursMode!=='weekly','v2HoursMode','data-v="uniform"')}${chip('요일별로 다르게',input.hoursMode==='weekly','v2HoursMode','data-v="weekly"')}</div>`;
    body = `<div><h1>언제 문을 여나요?</h1></div>${modeButtons}
      ${savedField ? `<div data-v2hours-free>${savedField}</div>` : ""}
      <div><b class="mj-v2-label">여는 날 <span>· 쉬는 날은 눌러서 끄세요</span></b>
        <div class="mj-v2-days">${V2_DAYS.map((day) => chip(day, input.hours.days.includes(day), "v2HourDay", `data-v="${day}"`)).join("")}</div>
      </div>
      <div><b class="mj-v2-label">여는 시간</b>
        <div class="mj-v2-chips">${V2_HOUR_PRESETS.map((item) => chip(`${item.open} – ${item.close}`, presetOn(item.open, item.close), "v2HourPreset", `data-v="${item.open}|${item.close}"`)).join("")}${chip("직접 정하기", input.hours.custom, "v2HourCustom")}</div>
        <div class="mj-v2-times">
          <label><span class="sr">여는 시각</span><input class="mj-v2-input" type="time" data-v2hour="open" value="${esc(input.hours.open)}"></label>
          <span>~</span>
          <label><span class="sr">닫는 시각</span><input class="mj-v2-input" type="time" data-v2hour="close" value="${esc(input.hours.close)}"></label>
        </div>
      </div>
      <button type="button" class="mj-v2-switchrow" data-act="v2Break" role="switch" aria-checked="${input.hours.breakOn}"><span>브레이크 타임이 있어요</span><i class="${input.hours.breakOn ? "is-on" : ""}"></i></button>
      ${input.hours.breakOn ? `<div class="mj-v2-times"><label><span class="sr">브레이크 시작</span><input class="mj-v2-input" type="time" data-v2hour="breakStart" value="${esc(input.hours.breakStart)}"></label><span>~</span><label><span class="sr">브레이크 끝</span><input class="mj-v2-input" type="time" data-v2hour="breakEnd" value="${esc(input.hours.breakEnd)}"></label></div>` : ""}
      <div class="mj-v2-preview"><span>글에는 이렇게 들어가요</span><b data-v2hours-preview>${esc(sentence || "여는 날과 시간을 모두 골라 주세요")}</b></div>`;
    if(input.hoursMode==='weekly')body=`<div><h1>언제 문을 여나요?</h1><p>요일별로 영업시간과 휴무를 정해요. 닫는 시각이 이르면 다음 날로 표시돼요.</p></div>${modeButtons}
      <div class="mj-v2-weekhours">${(input.weeklyHours||[]).map(row=>`<fieldset><legend>${row.day}요일</legend><button type="button" class="mj-v2-chip${row.closed?' is-on':''}" data-act="v2WeekClosed" data-v="${row.day}" aria-pressed="${row.closed}">휴무</button>
      ${row.closed?'':`<div class="mj-v2-times"><label>여는 시각<input class="mj-v2-input" type="time" data-weekday="${row.day}" data-weekfield="open" value="${esc(row.open)}"></label><span>~</span><label>닫는 시각<input class="mj-v2-input" type="time" data-weekday="${row.day}" data-weekfield="close" value="${esc(row.close)}"></label></div><div class="mj-v2-times"><label>브레이크 시작 (선택)<input class="mj-v2-input" type="time" data-weekday="${row.day}" data-weekfield="breakStart" value="${esc(row.breakStart)}"></label><span>~</span><label>브레이크 끝 (선택)<input class="mj-v2-input" type="time" data-weekday="${row.day}" data-weekfield="breakEnd" value="${esc(row.breakEnd)}"></label></div>`}</fieldset>`).join('')}</div>
      <div class="mj-v2-preview"><span>글에는 이렇게 들어가요</span><b data-v2hours-preview>${esc(weeklyHoursSentence(input.weeklyHours||[])||'각 요일의 시간이나 휴무를 정해 주세요')}</b></div>`;
  } else if (input.step === 4) {
    body = `<div><h1>우리 가게는 어떤 곳인가요?</h1></div>
      ${input.traits.map((group) => `<div><b class="mj-v2-label">${esc(group.label)}</b><div class="mj-v2-chips">${group.options.map((option) => chip(option, group.selected.includes(option), "fieldChip", `data-k="${esc(group.key)}" data-v="${esc(option)}"`)).join("")}</div></div>`).join("")}
      <p class="mj-v2-helptext">여러 개 골라도 돼요. 고른 것만 글에 써요.</p>`;
  } else if (input.step === 5) {
    body = `<div><h1>대표 ${esc(input.item)}를 알려 주세요</h1></div>
      <button type="button" class="mj-v2-menuphoto" data-act="menuPhoto"><span class="mj-v2-row-ico">${v2Icon("camera", 22)}</span><span><b>${esc(input.sheet)} 사진 찍기</b><span>AI가 메뉴 이름과 가격을 채워요</span></span>${chev}</button>
      ${input.menuBusy}
      <div class="mj-v2-menulist">${input.menu.map((item, index) => `<div class="mj-v2-menurow"><span>${esc(item.name)}</span><b>${esc(item.price)}</b><button type="button" data-act="delMenu" data-i="${index}" aria-label="${esc(item.name)} 지우기">${v2Icon("x", 18)}</button></div>`).join("") || `<p class="mj-v2-helptext">아직 없어요. 사진으로 채우거나 직접 추가하세요.</p>`}</div>
      <div class="mj-v2-menuadd">
        <label class="sr" for="mName">${esc(input.item)} 이름</label><input id="mName" class="mj-v2-input" placeholder="${esc(input.itemPh)}">
        <label class="mj-v2-price"><span class="sr">가격</span><input id="mPrice" class="mj-v2-input" inputmode="text" placeholder="8,000~12,000 또는 5,000원부터"><span>원</span></label>
        <button type="button" class="mj-v2-save" data-act="addMenu">추가</button>
      </div>`;
  } else if (input.step === 6) {
    body = `<div><h1>우리 가게 자랑을 골라 주세요</h1><p>손님이 이 가게를 고를 이유예요.</p></div>
      <div class="mj-v2-chips">${input.strengths.map((item, index) => `<span class="mj-v2-chip is-on">${esc(item)}<button type="button" data-act="delStr" data-i="${index}" aria-label="${esc(item)} 빼기">×</button></span>`).join("")}</div>
      <div class="mj-v2-menuadd"><label class="sr" for="strNew">새 장점</label><input id="strNew" class="mj-v2-input" placeholder="손님이 이 가게를 고를 이유 한 가지"><button type="button" class="mj-v2-save" data-act="addStr">추가</button></div>
      <b class="mj-v2-label">예시를 누르면 추가돼요</b>
      <div class="mj-v2-chips">${input.strengthEx.map((item) => chip(`＋ ${item}`, false, "strEx", `data-v="${esc(item)}"`)).join("")}</div>`;
  } else if (input.step === 7) {
    const tones = [
      ["warm", "다정하게", "동네 단골에게 말하듯", "“추운 날, 따뜻한 유자 라떼 한 잔 어떠세요?”"],
      ["clean", "깔끔하게", "군더더기 없이 정보 위주로", "“직접 담근 유자청으로 만든 유자 라떼, 5,800원이에요.”"],
      ["fun", "유쾌하게", "가볍고 재미있게", "“겨울엔 유자 라떼죠. 손이 먼저 알아요!”"],
    ];
    body = `<div><h1>어떤 말투로 쓸까요?</h1><p>예시 문장을 보고 골라 주세요.</p></div>
      <div class="mj-v2-picks">${tones.map(([id, label, desc, sample]) => `<button type="button" class="mj-v2-pick${input.tone === id ? " is-on" : ""}" data-act="tone" data-v="${id}" role="radio" aria-checked="${input.tone === id}"><span><b>${label}</b><span>${desc}</span><em>${sample}</em></span><i></i></button>`).join("")}</div>`;
    body+=`<label class="mj-v2-field"><span>내가 쓴 글 예시 (선택)</span><textarea class="mj-v2-input" rows="5" data-writing="examples" maxlength="4000" placeholder="평소 고객에게 쓰는 글을 붙여 넣어 주세요">${esc(input.writingStyle?.examples||'')}</textarea></label>
      <label class="mj-v2-field"><span>글쓰기 지침 (선택)</span><textarea class="mj-v2-input" rows="3" data-writing="instructions" maxlength="1000" placeholder="예) 짧은 문장과 존댓말, 이모지는 한 개만">${esc(input.writingStyle?.instructions||'')}</textarea></label><p class="mj-v2-helptext">내 가게의 글과 쇼츠에만 참고해요. 예시의 옛 가격이나 행사 내용은 그대로 가져오지 않아요.</p>`;
  } else {
    body = `<div class="mj-v2-done"><span>${v2Icon("check", 36, 2.6)}</span><h1>준비 끝!</h1><p>이제 글이 ${esc(input.shop || "우리 가게")}답게 나와요. 정보는 우리 가게에서 언제든 고칠 수 있어요.</p><div class="mj-v2-donebits">${input.doneBits.map((bit) => `<span class="mj-v2-pill">${esc(bit)}</span>`).join("")}</div><button type="button" class="mj-v2-outline" data-act="v2Panel" data-v="channels">채널 연결하기</button><button type="button" class="mj-v2-textlink" data-act="v2FillLater">우리 가게 보기</button></div>`;
  }
  return flowShell({ title: "가게 정보", later: !edit && input.step < 8, back, step: input.step, edit, body, action, actionLabel, save: input.save });
}

export function viewV2StorePanel(input: {
  kind: "extra" | "sns" | "stories" | "words" | "channels" | "ai";
  save: string;
  extra: { key: string; label: string; ph: string; value: string }[];
  sns: { key: string; label: string; ph: string; value: string }[];
  stories: { q: string; a: string; index: number }[];
  banned: string[];
  suggest: string[];
  industryLabel: string;
  blogUrl: string;
  placeOn: boolean;
  channels: { id: string; name: string; mark: string; color: string; detail: string; state: string }[];
  ai: string;
  aiBusy: boolean;
  aiNote: string;
  aiProviders?: { id: string; configured: boolean }[];
}) {
  const titles = { extra: "더 알려 주기", sns: "SNS 주소", stories: "가게 이야기", words: "쓰지 말 표현", channels: "채널 연결", ai: "글 쓰는 AI" };
  let body = "";
  if (input.kind === "extra") {
    body = input.extra.length
      ? input.extra.map((item) => `<label class="mj-v2-field"><span>${esc(item.label)}</span><input class="mj-v2-input" data-extra="${esc(item.key)}" value="${esc(item.value)}" placeholder="${esc(item.ph)}"></label>`).join("")
      : `<p class="mj-v2-helptext">이 업종에는 추가 항목이 없어요.</p>`;
    body = `<p class="mj-v2-helptext">비워 두면 글에 넣지 않아요. 고치면 바로 저장돼요.</p>${body}`;
  } else if (input.kind === "sns") {
    body = `<p class="mj-v2-helptext">비우면 글에 넣지 않아요. 고치면 바로 저장돼요.</p>${input.sns.map((item) => `<label class="mj-v2-field"><span>${esc(item.label)}</span><input class="mj-v2-input" data-sns="${esc(item.key)}" value="${esc(item.value)}" placeholder="${esc(item.ph)}" inputmode="url" autocomplete="url"></label>`).join("")}`;
  } else if (input.kind === "stories") {
    body = input.stories.length
      ? input.stories.map((item) => `<article class="mj-v2-story"><b>Q. ${esc(item.q)}</b><span>${esc(item.a)}</span><button type="button" data-act="delStory" data-i="${item.index}" aria-label="지우기">${v2Icon("trash", 18)}</button></article>`).join("")
      : `<p class="mj-v2-helptext">오늘 화면의 질문에 답해 보세요.</p>`;
  } else if (input.kind === "words") {
    body = `<p class="mj-v2-helptext">넣은 표현은 글에서 빼요. 과장 광고로 보일 수 있는 말을 막아 줘요.</p>
      <b class="mj-v2-label">지금 빼는 표현 ${input.banned.length}</b>
      <div class="mj-v2-chips">${input.banned.map((word, index) => `<span class="mj-v2-chip is-on">${esc(word)}<button type="button" data-act="delBan" data-i="${index}" aria-label="${esc(word)} 빼기">×</button></span>`).join("")}</div>
      <div class="mj-v2-menuadd"><label class="sr" for="banNew">추가할 표현</label><input id="banNew" class="mj-v2-input" placeholder="예) 가성비 끝판왕"><button type="button" class="mj-v2-save" data-act="addBan">추가</button></div>
      <b class="mj-v2-label">${esc(input.industryLabel)}에서 많이 빼는 표현</b>
      <div class="mj-v2-chips">${input.suggest.map((word) => chip(`＋ ${word}`, false, "v2BanSuggest", `data-v="${esc(word)}"`)).join("")}</div>
      <p class="mj-v2-helptext">고친 내용은 바로 저장돼요.</p>`;
  } else if (input.kind === "channels") {
    body = `<div class="mj-v2-lock">${v2Icon("lock", 20)}<span>네이버는 로그인과 보안인증을 완료하면 연결돼요. 다른 SNS는 공식 로그인 화면에서 연결을 허용해 주세요. 연결 후 올리기 화면에서 스위치를 켜고 게시할 수 있어요.</span></div>
      <section class="mj-v2-home-card">
        <h2>플레이스 연결</h2>
        <div class="mj-v2-channel"><span class="mj-v2-mark" style="background:#03C75A">P</span><div>
          <b>플레이스 소식</b><span>스마트플레이스에서 블로그를 한 번 연결해 두면, 블로그 글이 소식에 떠요</span>
          <button type="button" class="mj-v2-switchrow" data-act="v2Place" role="switch" aria-checked="${input.placeOn}"><span>연결해 두었어요</span><i class="${input.placeOn ? "is-on" : ""}"></i></button>
          <a class="mj-v2-chlink" href="/guide/accounts/smartplace" target="_blank" rel="noopener noreferrer">연결 방법 보기 ›</a>
        </div></div>
      </section>
      <section class="mj-v2-home-card">
        <h2>바로 올리는 곳</h2>
        ${input.channels.map((item) => `<button type="button" class="mj-v2-row" data-act="openChannelCred" data-v="${esc(item.id)}"><span class="mj-v2-mark" style="background:${esc(item.color)}">${esc(item.mark)}</span><span><b>${esc(item.name)}</b><span>${esc(item.detail)}</span></span><em class="mj-v2-chstate">${esc(item.state)}</em></button>`).join("")}
        <a class="mj-v2-chlink" href="/guide/accounts" target="_blank" rel="noopener noreferrer">계정이 없나요? 만드는 법 보기 ›</a>
      </section>`;
  } else {
    const options = [
      ["anthropic", "깔끔하게", "Claude · 정보가 정확하고 차분한 글", "“직접 담근 유자청으로 만든 따뜻한 유자 라떼예요.”"],
      ["openai", "재치 있게", "ChatGPT · 눈에 띄는 첫 문장", "“추운 날, 손이 먼저 찾는 그 한 잔!”"],
    ];
    body = `<p class="mj-v2-helptext">가게 정보와 쓰지 말 표현을 반영해 글을 쓰는 AI예요. 쇼츠 대본 느낌은 쇼츠 설정에서 따로 골라요.</p>
      <div class="mj-v2-picks">${options.map(([id, label, desc, sample]) => {
        const unavailable = input.aiProviders && !input.aiProviders.some((p) => p.id === id && p.configured);
        return `<button type="button" class="mj-v2-pick${input.ai === id ? " is-on" : ""}" data-act="v2Ai" data-v="${id}" role="radio" aria-checked="${input.ai === id}" ${input.aiBusy || unavailable ? "disabled" : ""}><span><b>${label}</b><span>${desc}${unavailable ? " · 연결 설정 필요" : ""}</span>${sample ? `<em>${sample}</em>` : ""}</span><i></i></button>`;
      }).join("")}</div>
      <button type="button" class="mj-v2-outline" data-act="testAi" ${input.aiBusy || input.ai === "off" ? "disabled" : ""}>잘 되는지 확인하기 · AI 1번 사용</button>
      ${input.aiNote ? `<p class="mj-v2-helptext" role="status">${esc(input.aiNote)}</p>` : ""}
      <p class="mj-v2-helptext">AI를 쓰면 가게 정보와 고른 자료가 그 AI에 전달돼요.</p>`;
  }
  return flowShell({ title: titles[input.kind], later: false, back: "v2PanelClose", step: 0, edit: true, body, action: "", actionLabel: "", save: input.save });
}
