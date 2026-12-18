import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "마중물ON 관리" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminPage,
});

type Section = "home" | "members" | "permissions" | "posts" | "settings" | "freeUse" | "payments";
type Grant = {
  status: "active" | "inactive";
  period: "day" | "week" | "month" | "year" | "none";
  createLimit: number;
  editLimit: number;
};
type Member = {
  id: string;
  email: string;
  name: string;
  grade: "admin" | "member";
  shopName: string;
  createdAt: string;
  grant: Grant | null;
  serviceCount: number;
};
type Service = Grant & { id: string; name: string; description: string; pointAmount: number };
type Entitlement = Grant & { id: string; serviceId: string; serviceName: string; created: number; remaining: number; pointAmount: number; pointsRemaining: number; pointsCharged: number };
type FreeIp = {
  ip: string;
  reserved: number;
  limited: number;
  blockedAttempts: number;
  browsers: number;
  lastAt: string;
  blocked: boolean;
  suspicious: boolean;
};
type FreeEvent = {
  id: string;
  browserKey: string;
  ip: string;
  userAgent: string;
  acceptLanguage: string;
  result: string;
  createdAt: string;
};

const NAV: { id: Section; label: string }[] = [
  { id: "home", label: "메인" },
  { id: "members", label: "회원관리" },
  { id: "permissions", label: "권한설정" },
  { id: "posts", label: "글 관리" },
  { id: "freeUse", label: "무료사용 로그" },
  { id: "payments", label: "결제 내역" },
  { id: "settings", label: "사이트 설정" },
];
const PERIODS: { id: Grant["period"]; label: string }[] = [
  { id: "day", label: "1일" },
  { id: "week", label: "1주일" },
  { id: "month", label: "1달" },
  { id: "year", label: "1년" },
  { id: "none", label: "기간 없음" },
];
const CYCLE_PERIODS = PERIODS.filter((item) => item.id !== "none");

function freeResultLabel(result: string) {
  if (result === "reserved") return "생성";
  if (result === "limited") return "한도 초과";
  if (result === "blocked") return "차단됨";
  return result;
}
function shortKey(value: string) {
  return value.length > 13 ? `${value.slice(0, 8)}…` : value || "-";
}
function clip(value: string, size: number) {
  if (!value) return "-";
  return value.length > size ? `${value.slice(0, size)}…` : value;
}
function gradeLabel(grade: string) {
  return grade === "admin" ? "관리자" : "일반회원";
}
function periodLabel(period: string) {
  return PERIODS.find((item) => item.id === period)?.label || period;
}
function when(value: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}
async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) throw new Error(data.error || "요청에 실패했어요");
  return data;
}

function GrantFields({
  value,
  onChange,
}: {
  value: Grant;
  onChange: (next: Grant) => void;
}) {
  return (
    <div className="admin-grid">
      <label className="stack" style={{ gap: 6 }}>
        <span className="lbl">상태</span>
        <select className="inp" value={value.status} onChange={(event) => onChange({ ...value, status: event.target.value as Grant["status"] })}>
          <option value="active">사용</option>
          <option value="inactive">중지</option>
        </select>
      </label>
      <label className="stack" style={{ gap: 6 }}>
        <span className="lbl">기간</span>
        <select className="inp" value={value.period} onChange={(event) => onChange({ ...value, period: event.target.value as Grant["period"] })}>
          {PERIODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <label className="stack" style={{ gap: 6 }}>
        <span className="lbl">생성 개수</span>
        <input className="inp" type="number" min={0} max={1000} value={value.createLimit} onChange={(event) => onChange({ ...value, createLimit: Number(event.target.value) })} />
      </label>
      <label className="stack" style={{ gap: 6 }}>
        <span className="lbl">글당 수정</span>
        <input className="inp" type="number" min={0} max={1000} value={value.editLimit} onChange={(event) => onChange({ ...value, editLimit: Number(event.target.value) })} />
      </label>
    </div>
  );
}

function AdminPage() {
  const [section, setSection] = useState<Section>("home");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [gate, setGate] = useState<"loading" | "login" | "denied" | "ready">("loading");
  const [overview, setOverview] = useState<{ members: number; posts: number; services: number; recent: { email: string; name: string; createdAt: string }[] } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberQuery, setMemberQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<{ user: Member; grant: Grant & { created: number; remaining: number }; entitlements: Entitlement[]; services: { id: string; name: string }[]; points?: { balance: number } } | null>(null);
  const [topUp, setTopUp] = useState<Record<string, number>>({});
  const [grant, setGrant] = useState<Grant>({ status: "active", period: "day", createLimit: 1, editLimit: 3 });
  const [grade, setGrade] = useState<"admin" | "member">("member");
  const [serviceId, setServiceId] = useState("");
  const [posts, setPosts] = useState<{ userId: string; email: string; name: string; shopName: string; postId: string; title: string; createdAt: string; editCount: number; source: string }[]>([]);
  const [postQuery, setPostQuery] = useState("");
  const [defaults, setDefaults] = useState<Grant>({ status: "active", period: "day", createLimit: 1, editLimit: 3 });
  const [freeLimit, setFreeLimit] = useState(10);
  const [services, setServices] = useState<Service[]>([]);
  const [draft, setDraft] = useState<Service>({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 0, editLimit: 3, pointAmount: 1000 });
  const [loaded, setLoaded] = useState<Section | "">("");
  const [freeIps, setFreeIps] = useState<FreeIp[]>([]);
  const [freeEvents, setFreeEvents] = useState<FreeEvent[]>([]);
  const [payments, setPayments] = useState<{ id: string; user: string; kind: string; amount: number; status: string; at: string }[]>([]);
  const [refundAmount, setRefundAmount] = useState<Record<string, string>>({});
  const [refundReason, setRefundReason] = useState<Record<string, string>>({});
  useEffect(() => {
    if (section !== "payments") return;
    void fetch("/api/admin/payments").then((res) => res.json()).then((data) => {
      if (data.ok) setPayments(data.payments);
    });
  }, [section]);

  const load = useCallback(async (next: Section, extra = "") => {
    setError("");
    const data = await api(`/api/admin?section=${next === "home" ? "overview" : next === "permissions" ? "members" : next}${extra}`);
    if (next === "home") setOverview((data as { overview: typeof overview }).overview);
    if (next === "members" || next === "permissions") setMembers((data as { members: Member[] }).members || []);
    if (next === "posts") setPosts((data as { posts: typeof posts }).posts || []);
    if (next === "settings") {
      const settings = data as { defaults: Grant; freeLimit: number; services: Service[] };
      setDefaults(settings.defaults);
      setFreeLimit(settings.freeLimit);
      setServices(settings.services);
    }
    if (next === "freeUse") {
      const usage = data as { ips: FreeIp[]; events: FreeEvent[] };
      setFreeIps(usage.ips || []);
      setFreeEvents(usage.events || []);
    }
    setLoaded(next);
  }, []);

  useEffect(() => {
    api("/api/admin?section=overview")
      .then((data) => {
        setOverview((data as { overview: typeof overview }).overview);
        setGate("ready");
      })
      .catch((reason: Error) => {
        setGate(reason.message.includes("로그인") ? "login" : reason.message.includes("관리자") ? "denied" : "denied");
        setError(reason.message);
      });
  }, []);

  useEffect(() => {
    if (gate !== "ready") return;
    let cancel = false;
    load(section).catch((reason: Error) => {
      if (!cancel) setError(reason.message);
    });
    if (section === "permissions" && selectedId) {
      void openMember(selectedId);
    }
    return () => {
      cancel = true;
    };
  }, [gate, section, selectedId, load]);

  async function openMember(id: string) {
    setSelectedId(id);
    setSection("permissions");
    setError("");
    try {
      const data = await api(`/api/admin?section=member&userId=${encodeURIComponent(id)}`);
      const next = data as unknown as NonNullable<typeof detail>;
      setDetail(next);
      setGrade(next.user.grade === "admin" ? "admin" : "member");
      setGrant({ status: next.grant.status, period: next.grant.period, createLimit: next.grant.createLimit, editLimit: next.grant.editLimit });
      setServiceId(next.services[0]?.id || "");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "회원을 불러오지 못했어요");
    }
  }

  async function save(body: Record<string, unknown>, after?: () => Promise<void>) {
    setNotice("");
    setError("");
    try {
      await api("/api/admin", { method: "PATCH", body: JSON.stringify(body) });
      setNotice("저장했어요");
      if (after) await after();
      else await load(section);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "저장에 실패했어요");
    }
  }

  if (gate === "loading") return <main className="admin-gate"><p>관리 화면을 확인하고 있어요.</p></main>;
  if (gate !== "ready") {
    return (
      <main className="admin-gate">
        <h1>마중물ON 관리</h1>
        <p>{error || "관리자만 들어올 수 있어요."}</p>
        <a className="btn dark" href="/">가게 화면으로</a>
      </main>
    );
  }

  return (
    <div className="admin-app">
      <aside className="admin-side">
        <a className="admin-brand" href="/">마중물ON 관리</a>
        {NAV.map((item) => (
          <button key={item.id} className="nav-btn" type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => { setNotice(""); setSection(item.id); }}>
            {item.label}
          </button>
        ))}
      </aside>
      <main className="admin-main">
        {error ? <p className="admin-alert" role="alert">{error}</p> : null}
        {notice ? <p className="admin-note">{notice}</p> : null}
        {section === "home" && overview ? (
          <section className="stack">
            <h1>메인</h1>
            <div className="admin-stats">
              <article className="card"><b>{overview.members}</b><span>회원</span></article>
              <article className="card"><b>{overview.posts}</b><span>기록된 글</span></article>
              <article className="card"><b>{overview.services}</b><span>판매 중 서비스</span></article>
            </div>
            <article className="card">
              <h2>최근 가입</h2>
              <ul className="admin-list">
                {overview.recent.map((member) => <li key={member.email}><b>{member.name || member.email}</b><span>{member.email}</span><span>{when(member.createdAt)}</span></li>)}
                {!overview.recent.length ? <li>아직 회원이 없어요.</li> : null}
              </ul>
            </article>
          </section>
        ) : null}
        {section === "members" ? (
          <section className="stack">
            <h1>회원관리</h1>
            <form className="row" onSubmit={(event) => { event.preventDefault(); load("members", `&q=${encodeURIComponent(memberQuery)}`).catch((reason: Error) => setError(reason.message)); }}>
              <input className="inp" value={memberQuery} placeholder="이메일 또는 이름" onChange={(event) => setMemberQuery(event.target.value)} />
              <button className="btn dark" type="submit">찾기</button>
            </form>
            <div className="admin-table">
              <table>
                <thead><tr><th>회원</th><th>등급</th><th>가게</th><th>기본 권한</th><th>서비스</th><th>가입</th></tr></thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td><button className="admin-link" type="button" onClick={() => openMember(member.id)}>{member.name || member.email}</button><div className="xs muted">{member.email}</div></td>
                      <td>{gradeLabel(member.grade)}</td>
                      <td>{member.shopName || "-"}</td>
                      <td>{member.grant ? `${member.grant.status === "active" ? "사용" : "중지"} · ${periodLabel(member.grant.period)} ${member.grant.createLimit}건` : "기본값"}</td>
                      <td>{member.serviceCount}</td>
                      <td>{when(member.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loaded === "members" && !members.length ? <p className="muted">회원이 없어요.</p> : null}
            </div>
          </section>
        ) : null}
        {section === "permissions" ? (
          <section className="stack">
            <h1>권한설정</h1>
            <p className="muted">회원 기본 권한과, 구매한 서비스 권한을 따로 둡니다. 글 생성은 남아 있는 권한 중 하나를 사용해요.</p>
            <label className="stack" style={{ gap: 6 }}>
              <span className="lbl">회원</span>
              <select className="inp" value={selectedId} onChange={(event) => {
                const id = event.target.value;
                if (!id) {
                  setSelectedId("");
                  setDetail(null);
                  return;
                }
                void openMember(id);
              }}>
                <option value="">회원을 선택해 주세요</option>
                {members.map((member) => <option key={member.id} value={member.id}>{member.name || member.email} · {member.email}</option>)}
              </select>
            </label>
            {detail ? (
              <>
                <article className="card stack">
                  <h2>{detail.user.shopName || detail.user.name || detail.user.email}</h2>
                  <p className="muted">{detail.user.email} · {gradeLabel(detail.user.grade)} · 이번 기간 기본 권한 {detail.grant.created}/{detail.grant.createLimit}건 · 남은 포인트 {detail.points?.balance ?? 0}P</p>
                  <label className="stack" style={{ gap: 6 }}>
                    <span className="lbl">회원 등급</span>
                    <select className="inp" value={grade} onChange={(event) => setGrade(event.target.value === "admin" ? "admin" : "member")}>
                      <option value="member">일반회원</option>
                      <option value="admin">관리자</option>
                    </select>
                  </label>
                  <button className="btn dark" type="button" onClick={() => save({ section: "grade", userId: detail.user.id, grade }, () => openMember(detail.user.id))}>등급 저장</button>
                  <GrantFields value={grant} onChange={setGrant} />
                  <button className="btn dark" type="button" onClick={() => save({ section: "grant", userId: detail.user.id, ...grant }, () => openMember(detail.user.id))}>기본 권한 저장</button>
                </article>
                <article className="card stack">
                  <h2>서비스 권한</h2>
                  <ul className="admin-list">
                    {detail.entitlements.map((item) => (
                      <li key={item.id}>
                        <b>{item.serviceName}</b>
                        <span>{item.status === "active" ? "사용" : "중지"} · {periodLabel(item.period)} {item.pointAmount}P 충전 · 남은 {item.pointsRemaining}P</span>
                        <button className="btn sm" type="button" onClick={() => save({ section: "entitlement", userId: detail.user.id, serviceId: item.serviceId, active: item.status !== "active" }, () => openMember(detail.user.id))}>
                          {item.status === "active" ? "해제" : "다시 부여"}
                        </button>
                        {item.status === "active" ? (
                          <span className="row">
                            <input className="inp" type="number" min={1} max={1000000} value={topUp[item.id] ?? 100} onChange={(event) => setTopUp({ ...topUp, [item.id]: Number(event.target.value) })} />
                            <button className="btn sm" type="button" onClick={() => save({ section: "points", userId: detail.user.id, grantId: item.id, amount: topUp[item.id] ?? 100 }, () => openMember(detail.user.id))}>추가 충전</button>
                          </span>
                        ) : null}
                      </li>
                    ))}
                    {!detail.entitlements.length ? <li>부여한 서비스가 없어요.</li> : null}
                  </ul>
                  <div className="row">
                    <select className="inp" value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
                      {detail.services.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    <button className="btn dark" type="button" disabled={!serviceId} onClick={() => save({ section: "entitlement", userId: detail.user.id, serviceId, active: true }, () => openMember(detail.user.id))}>서비스 권한 부여</button>
                  </div>
                </article>
              </>
            ) : null}
          </section>
        ) : null}
        {section === "posts" ? (
          <section className="stack">
            <h1>글 관리</h1>
            <form className="row" onSubmit={(event) => { event.preventDefault(); load("posts", `&q=${encodeURIComponent(postQuery)}`).catch((reason: Error) => setError(reason.message)); }}>
              <input className="inp" value={postQuery} placeholder="회원, 가게, 제목" onChange={(event) => setPostQuery(event.target.value)} />
              <button className="btn dark" type="submit">찾기</button>
            </form>
            <div className="admin-table">
              <table>
                <thead><tr><th>글</th><th>회원</th><th>권한</th><th>수정</th><th>만든 때</th><th></th></tr></thead>
                <tbody>
                  {posts.map((post) => (
                    <tr key={`${post.userId}:${post.postId}`}>
                      <td>{post.title}<div className="xs muted">{post.shopName || "-"}</div></td>
                      <td>{post.name || post.email}<div className="xs muted">{post.email}</div></td>
                      <td>{post.source === "service" ? "서비스" : "기본"}</td>
                      <td>{post.editCount}</td>
                      <td>{when(post.createdAt)}</td>
                      <td><button className="btn sm" type="button" onClick={() => {
                        if (!window.confirm("이 글을 회원의 가게에서 지울까요?")) return;
                        api(`/api/admin?section=post&userId=${encodeURIComponent(post.userId)}&postId=${encodeURIComponent(post.postId)}`, { method: "DELETE" })
                          .then(() => load("posts", postQuery ? `&q=${encodeURIComponent(postQuery)}` : ""))
                          .catch((reason: Error) => setError(reason.message));
                      }}>삭제</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loaded === "posts" && !posts.length ? <p className="muted">표시할 글이 없어요.</p> : null}
            </div>
          </section>
        ) : null}
        {section === "freeUse" ? (
          <section className="stack">
            <h1>무료사용 로그</h1>
            <p className="muted">글을 만들 때 브라우저 키, IP, 브라우저 정보를 남깁니다. 브라우저 수가 3개 이상이거나 생성 횟수가 20회 이상이면 같은 환경에서 키를 바꿔 쓰는 경우로 표시합니다. 차단하면 그 IP에서는 무료 글 만들기가 거절됩니다.</p>
            <h2>IP별 사용</h2>
            <div className="admin-table">
              <table>
                <thead><tr><th>IP</th><th>생성</th><th>브라우저</th><th>한도 초과</th><th>차단 시도</th><th>최근</th><th>상태</th><th></th></tr></thead>
                <tbody>
                  {freeIps.map((item) => (
                    <tr key={item.ip}>
                      <td>{item.ip}</td>
                      <td>{item.reserved}</td>
                      <td>{item.browsers}</td>
                      <td>{item.limited}</td>
                      <td>{item.blockedAttempts}</td>
                      <td>{when(item.lastAt)}</td>
                      <td>{item.blocked ? "차단" : item.suspicious ? "사용량 많음" : "정상"}</td>
                      <td>
                        <button className="btn sm" type="button" onClick={() => {
                          const next = !item.blocked;
                          if (!window.confirm(next ? `${item.ip} 에서 무료 사용을 차단할까요?` : `${item.ip} 차단을 해제할까요?`)) return;
                          save({ section: "freeBlock", ip: item.ip, blocked: next }, () => load("freeUse"));
                        }}>{item.blocked ? "해제" : "차단"}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loaded === "freeUse" && !freeIps.length ? <p className="muted">아직 기록된 IP가 없어요.</p> : null}
            </div>
            <h2>최근 생성 기록</h2>
            <div className="admin-table">
              <table>
                <thead><tr><th>시각</th><th>IP</th><th>브라우저 키</th><th>브라우저</th><th>언어</th><th>결과</th></tr></thead>
                <tbody>
                  {freeEvents.map((item) => (
                    <tr key={item.id}>
                      <td>{when(item.createdAt)}</td>
                      <td>{item.ip || "확인 안 됨"}</td>
                      <td title={item.browserKey}>{shortKey(item.browserKey)}</td>
                      <td title={item.userAgent}>{clip(item.userAgent, 72)}</td>
                      <td>{item.acceptLanguage || "-"}</td>
                      <td>{freeResultLabel(item.result)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loaded === "freeUse" && !freeEvents.length ? <p className="muted">아직 생성 기록이 없어요.</p> : null}
            </div>
          </section>
        ) : null}
        {section === "payments" ? (
          <section className="stack">
            <h1>결제 내역</h1>
            <button className="btn ghost" type="button" onClick={() => void fetch("/api/admin/payments").then((res) => res.json()).then((data) => { if (data.ok) setPayments(data.payments); })}>다시 불러오기</button>
            <table className="admin-table">
              <tbody>
                {payments.map((item) => (
                  <tr key={item.id}>
                    <td>{item.user}</td>
                    <td>{item.kind}</td>
                    <td>{item.amount.toLocaleString("ko-KR")}원</td>
                    <td>{item.status}</td>
                    <td>{item.at.slice(0, 10)}</td>
                    <td>
                      <input className="inp" placeholder="금액" value={refundAmount[item.id] || ""} onChange={(event) => setRefundAmount({ ...refundAmount, [item.id]: event.target.value })} />
                      <input className="inp" placeholder="사유" value={refundReason[item.id] || ""} onChange={(event) => setRefundReason({ ...refundReason, [item.id]: event.target.value })} />
                      <button className="btn sm" type="button" onClick={() => void fetch("/api/admin/payments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paymentId: item.id, cancelReason: refundReason[item.id] || "관리자 환불", ...(refundAmount[item.id] ? { cancelAmount: Number(refundAmount[item.id]) } : {}) }) }).then(() => setNotice("환불을 요청했어요"))}>환불</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
        {section === "settings" ? (
          <section className="stack">
            <h1>사이트 설정</h1>
            <article className="card stack">
              <h2>회원 기본 권한</h2>
              <p className="muted">새로 글을 쓰는 회원에게 처음 적용되는 권한이에요. 이미 권한이 있는 회원은 바뀌지 않아요.</p>
              <GrantFields value={defaults} onChange={setDefaults} />
              <button className="btn dark" type="button" onClick={() => save({ section: "defaults", ...defaults })}>기본 권한 저장</button>
            </article>
            <article className="card stack">
              <h2>무료 사용</h2>
              <label className="stack" style={{ gap: 6 }}>
                <span className="lbl">브라우저당 글 만들기</span>
                <input className="inp" type="number" min={0} max={10000} value={freeLimit} onChange={(event) => setFreeLimit(Number(event.target.value))} />
              </label>
              <button className="btn dark" type="button" onClick={() => save({ section: "free", createLimit: freeLimit })}>무료 횟수 저장</button>
            </article>
            <article className="card stack">
              <h2>서비스 등록</h2>
              <p className="muted">상품은 기간 안에 충전할 포인트로 설정합니다. 기간이 끝나면 남은 포인트는 사라지고, 다음 기간에 다시 충전돼요.</p>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">이름</span><input className="inp" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">설명</span><input className="inp" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
              <div className="admin-grid">
                <label className="stack" style={{ gap: 6 }}>
                  <span className="lbl">상태</span>
                  <select className="inp" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Grant["status"] })}>
                    <option value="active">사용</option>
                    <option value="inactive">중지</option>
                  </select>
                </label>
                <label className="stack" style={{ gap: 6 }}>
                  <span className="lbl">기간</span>
                  <select className="inp" value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value as Grant["period"] })}>
                    {CYCLE_PERIODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </label>
                <label className="stack" style={{ gap: 6 }}>
                  <span className="lbl">기간 내 충전 포인트</span>
                  <input className="inp" type="number" min={0} max={1000000} value={draft.pointAmount} onChange={(event) => setDraft({ ...draft, pointAmount: Number(event.target.value) })} />
                </label>
              </div>
              <div className="row">
                <button className="btn dark" type="button" onClick={() => save({ section: "service", id: draft.id || undefined, name: draft.name, description: draft.description, status: draft.status, period: draft.period, createLimit: draft.createLimit, editLimit: draft.editLimit, pointAmount: draft.pointAmount }, async () => { setDraft({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 0, editLimit: 3, pointAmount: 1000 }); await load("settings"); })}>서비스 저장</button>
                {draft.id ? <button className="btn" type="button" onClick={() => setDraft({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 0, editLimit: 3, pointAmount: 1000 })}>새로 입력</button> : null}
              </div>
              <ul className="admin-list">
                {services.map((service) => (
                  <li key={service.id}>
                    <b>{service.name}</b>
                    <span>{service.status === "active" ? "판매" : "중지"} · {periodLabel(service.period)} {service.pointAmount}P 충전</span>
                    <button className="btn sm" type="button" onClick={() => setDraft(service)}>수정</button>
                    <button className="btn sm" type="button" onClick={() => {
                      if (!window.confirm(`${service.name} 서비스를 지울까요? 부여된 서비스 권한도 함께 사라져요.`)) return;
                      api(`/api/admin?section=service&id=${encodeURIComponent(service.id)}`, { method: "DELETE" })
                        .then(() => load("settings"))
                        .catch((reason: Error) => setError(reason.message));
                    }}>삭제</button>
                  </li>
                ))}
                {loaded === "settings" && !services.length ? <li>등록한 서비스가 없어요.</li> : null}
              </ul>
            </article>
          </section>
        ) : null}
      </main>
    </div>
  );
}
