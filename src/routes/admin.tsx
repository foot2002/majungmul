import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminSupport } from "@/site/admin-support";
import { AdminApiError, AdminLogoutButton, adminRequest } from "@/site/admin-auth";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "마중물ON 관리" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminPage,
});

type Section = "home" | "members" | "permissions" | "posts" | "settings" | "freeUse" | "payments" | "inquiries" | "partners" | "notices" | "faqs";
const SUPPORT_SECTIONS = ["inquiries", "partners", "notices", "faqs"] as const;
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
  accountStatus?: "active" | "blocked";
  shopName: string;
  createdAt: string;
  services: string[];
};
type Service = Grant & {
  id: string;
  code?: string;
  name: string;
  description: string;
  pointAmount: number;
  price: number;
  monthlyPostLimit: number;
  storageLabel: "7일" | "1GB" | "5GB";
  makePriority: "normal" | "first";
};
type Entitlement = Grant & { id: string; serviceId: string; serviceName: string; created: number; remaining: number; pointAmount: number; pointsRemaining: number; pointsCharged: number };
type MemberPayment = {
  id: string;
  orderName: string;
  amount: number;
  payStatus: string;
  at: string;
  serviceId: string;
  grantId: string;
  grantStatus: "active" | "inactive";
  period: Grant["period"];
  startsOn: string;
  endsOn: string;
  createLimit: number;
  pointAmount: number;
};
type PaymentEdit = { status: "active" | "inactive"; startsOn: string; endsOn: string; createLimit: number; pointAmount: number };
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
type RefundQuote = {
  suggestedAmount: number;
  remainingLabel: string;
  formula: string;
};
type RefundRecord = {
  amount: number;
  reason: string;
  remainingLabel: string;
  formula: string;
  at: string;
};

const NAV_GROUPS: { id: Section; label: string }[][] = [
  [{ id: "home", label: "메인" }],
  [{ id: "members", label: "회원관리" }],
  [
    { id: "settings", label: "서비스 상품 설정" },
    { id: "payments", label: "서비스 결제 내역" },
  ],
  [
    { id: "posts", label: "글관리" },
    { id: "freeUse", label: "무료사용 로그" },
  ],
  [
    { id: "notices", label: "공지" },
    { id: "faqs", label: "자주 묻는 질문" },
  ],
  [
    { id: "inquiries", label: "문의" },
    { id: "partners", label: "제휴" },
  ],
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
const EMPTY_SERVICE: Service = {
  id: "",
  code: "",
  name: "",
  description: "",
  status: "active",
  period: "day",
  createLimit: 1,
  editLimit: 3,
  pointAmount: 4,
  price: 0,
  monthlyPostLimit: 30,
  storageLabel: "1GB",
  makePriority: "normal",
};
function memberChoiceLabel(member: Member) {
  const name = member.shopName || member.name || member.email;
  return name === member.email ? member.email : `${name} · ${member.email}`;
}
function suggestedPaymentAmount(service: Service) {
  return service.price || 0;
}
function paymentKindLabel(kind: string) {
  if (kind === "subscribe") return "첫 결제";
  if (kind === "renew") return "정기 결제";
  if (kind === "upgrade") return "요금제 변경";
  if (kind === "topup") return "쇼츠 충전";
  if (kind === "once") return "1개월 결제";
  return kind;
}
function paymentStatusLabel(status: string) {
  if (status === "done") return "결제 완료";
  if (status === "failed") return "실패";
  if (status === "unknown") return "확인 중";
  if (status === "canceled") return "환불";
  if (status === "partial_canceled") return "부분 환불";
  if (status === "pending") return "진행 중";
  return status;
}
function priorityLabel(value: string) {
  return value === "first" ? "먼저" : "보통";
}
function postLimitLabel(service: Service) {
  if (service.code === "topup") return "없음";
  if (service.code === "trial") return `${service.createLimit}회`;
  return service.monthlyPostLimit > 0 ? `월 ${service.monthlyPostLimit}회 (하루 ${service.createLimit}번)` : `하루 ${service.createLimit}번`;
}
function shortsLimitLabel(service: Service) {
  if (service.code === "topup") return `${service.pointAmount}편 충전`;
  if (service.code === "trial") return `${service.pointAmount}편`;
  return `월 ${service.pointAmount}편`;
}
function gradeLabel(grade: string) {
  return grade === "admin" ? "관리자" : "일반회원";
}
function when(value: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}
function payDay(value: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
async function api(path: string, init?: RequestInit) {
  return adminRequest(path, init);
}

function AdminPage() {
  const [section, setSection] = useState<Section>("home");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [gate, setGate] = useState<"loading" | "login" | "denied" | "error" | "ready" | "support">("loading");
  const [gateAttempt, setGateAttempt] = useState(0);
  const [overview, setOverview] = useState<{ members: number; posts: number; services: number; recent: { email: string; name: string; createdAt: string }[] } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberQuery, setMemberQuery] = useState("");
  const [memberGradeFilter, setMemberGradeFilter] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState("");
  const [memberServiceFilter, setMemberServiceFilter] = useState("");
  const [memberServices, setMemberServices] = useState<{ id: string; name: string }[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<{ user: Member; grant: Grant & { created: number; remaining: number }; entitlements: Entitlement[]; payments: MemberPayment[]; services: { id: string; name: string }[]; points?: { balance: number } } | null>(null);
  const [paymentEdits, setPaymentEdits] = useState<Record<string, PaymentEdit>>({});
  const [grade, setGrade] = useState<"admin" | "member">("member");
  const [accountStatus, setAccountStatus] = useState<"active" | "blocked">("active");
  const [issuedPassword, setIssuedPassword] = useState<{ password: string; mailed: boolean } | null>(null);
  const [posts, setPosts] = useState<{ userId: string; email: string; name: string; shopName: string; postId: string; title: string; createdAt: string; editCount: number; source: string }[]>([]);
  const [postQuery, setPostQuery] = useState("");
  const [services, setServices] = useState<Service[]>([]);
  const [draft, setDraft] = useState<Service>(EMPTY_SERVICE);
  const [serviceEditor, setServiceEditor] = useState(false);
  const [loaded, setLoaded] = useState<Section | "">("");
  const [freeIps, setFreeIps] = useState<FreeIp[]>([]);
  const [freeEvents, setFreeEvents] = useState<FreeEvent[]>([]);
  const [payments, setPayments] = useState<{ id: string; user: string; kind: string; orderName: string; amount: number; status: string; at: string; receiptUrl: string; refundable: boolean; canceledAmount?: number }[]>([]);
  const [paymentEditor, setPaymentEditor] = useState(false);
  const [paymentMembers, setPaymentMembers] = useState<Member[]>([]);
  const [paymentServices, setPaymentServices] = useState<Service[]>([]);
  const [paymentDraft, setPaymentDraft] = useState({ userId: "", serviceId: "", amount: "" });
  const [paymentMemberQuery, setPaymentMemberQuery] = useState("");
  const [paymentMemberResults, setPaymentMemberResults] = useState<Member[]>([]);
  const paymentSearchTimer = useRef(0);
  const paymentMemberQueryRef = useRef("");
  const [refundAmount, setRefundAmount] = useState<Record<string, string>>({});
  const [refundReason, setRefundReason] = useState<Record<string, string>>({});
  const [refundOpenId, setRefundOpenId] = useState("");
  const [refundQuote, setRefundQuote] = useState<Record<string, RefundQuote>>({});
  const [refundQuoteBusy, setRefundQuoteBusy] = useState("");
  const [refundHistoryId, setRefundHistoryId] = useState("");
  const [refundHistory, setRefundHistory] = useState<Record<string, RefundRecord[]>>({});
  const [refundHistoryBusy, setRefundHistoryBusy] = useState("");
  useEffect(() => {
    if (section !== "payments") return;
    void api("/api/admin/payments")
      .then((data) => setPayments((data as { payments: typeof payments }).payments || []))
      .catch((reason: Error) => setError(reason.message));
  }, [section]);
  useEffect(() => {
    if (!serviceEditor && !paymentEditor) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setDraft(EMPTY_SERVICE);
      setServiceEditor(false);
      setPaymentEditor(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [serviceEditor, paymentEditor]);

  const load = useCallback(async (next: Section, extra = "") => {
    setError("");
    if (next === "payments" || SUPPORT_SECTIONS.includes(next as (typeof SUPPORT_SECTIONS)[number])) return;
    const data = await api(`/api/admin?section=${next === "home" ? "overview" : next === "permissions" ? "members" : next}${extra}`);
    if (next === "home") setOverview((data as { overview: typeof overview }).overview);
    if (next === "members" || next === "permissions") {
      const listed = data as { members: Member[]; services?: { id: string; name: string }[] };
      setMembers(listed.members || []);
      if (listed.services) setMemberServices(listed.services);
    }
    if (next === "posts") setPosts((data as { posts: typeof posts }).posts || []);
    if (next === "settings") {
      setServices((data as { services: Service[] }).services);
    }
    if (next === "freeUse") {
      const usage = data as { ips: FreeIp[]; events: FreeEvent[] };
      setFreeIps(usage.ips || []);
      setFreeEvents(usage.events || []);
    }
    setLoaded(next);
  }, []);

  useEffect(() => {
    let active = true;
    setGate("loading");
    setError("");
    adminRequest("/api/auth/admin", undefined, false)
      .then((data) => {
        if (!active) return;
        if (data["access"] === "admin") setGate("ready");
        else if (data["access"] === "support") setGate("support");
        else throw new Error("관리자 권한을 확인하지 못했어요.");
      })
      .catch((reason: Error) => {
        if (!active) return;
        if (reason instanceof AdminApiError && reason.status === 401) {
          setGate("login");
          window.location.replace("/admin/login");
        } else {
          setGate(reason instanceof AdminApiError && reason.status === 403 ? "denied" : "error");
          setError(reason.message);
        }
      });
    return () => { active = false; };
  }, [gateAttempt]);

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

  function openRefundHistory(paymentId: string) {
    setError("");
    setRefundOpenId("");
    setRefundHistoryId(paymentId);
    setRefundHistoryBusy(paymentId);
    void api(`/api/admin/payments?paymentId=${encodeURIComponent(paymentId)}&history=1`)
      .then((data) => {
        const records = (data as { refund?: { records?: RefundRecord[] } }).refund?.records || [];
        setRefundHistory((current) => ({ ...current, [paymentId]: records }));
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setRefundHistoryBusy((current) => (current === paymentId ? "" : current)));
  }
  function openRefund(paymentId: string) {
    setError("");
    setRefundHistoryId("");
    setRefundOpenId(paymentId);
    setRefundQuoteBusy(paymentId);
    void api(`/api/admin/payments?paymentId=${encodeURIComponent(paymentId)}`)
      .then((data) => {
        const quote = (data as { quote?: RefundQuote }).quote;
        if (!quote) throw new Error("환불 금액을 계산하지 못했어요.");
        setRefundQuote((current) => ({ ...current, [paymentId]: quote }));
        setRefundAmount((current) => ({ ...current, [paymentId]: String(quote.suggestedAmount) }));
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setRefundQuoteBusy((current) => (current === paymentId ? "" : current)));
  }
  function openPaymentRegister(userId = "") {
    setError("");
    void Promise.all([api("/api/admin?section=members"), api("/api/admin?section=settings")])
      .then(([memberData, settingData]) => {
        const nextMembers = (memberData as { members: Member[] }).members || [];
        const nextServices = ((settingData as { services: Service[] }).services || []).filter((service) => service.status === "active" && service.code !== "trial");
        const service = nextServices[0];
        const picked = nextMembers.some((member) => member.id === userId) ? userId : "";
        const known = detail?.user.id === userId ? [detail.user] : [];
        setPaymentMembers([...known, ...nextMembers.filter((member) => member.id !== userId)]);
        paymentMemberQueryRef.current = "";
        setPaymentMemberQuery("");
        setPaymentMemberResults([]);
        setPaymentServices(nextServices);
        setPaymentDraft({
          userId: picked,
          serviceId: service?.id || "",
          amount: service ? String(suggestedPaymentAmount(service) || "") : "",
        });
        setPaymentEditor(true);
      })
      .catch((reason: Error) => setError(reason.message));
  }

  async function openMember(id: string) {
    if (id !== selectedId) setIssuedPassword(null);
    setSelectedId(id);
    setSection("permissions");
    setError("");
    try {
      const data = await api(`/api/admin?section=member&userId=${encodeURIComponent(id)}`);
      const next = data as unknown as NonNullable<typeof detail>;
      setDetail(next);
      setGrade(next.user.grade === "admin" ? "admin" : "member");
      setAccountStatus(next.user.accountStatus === "blocked" ? "blocked" : "active");
      setPaymentEdits(Object.fromEntries((next.payments || []).map((item) => [item.id, { status: item.grantStatus, startsOn: item.startsOn, endsOn: item.endsOn, createLimit: item.createLimit, pointAmount: item.pointAmount }])));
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
  if (gate === "support") return <><header className="admin-support-session"><AdminLogoutButton /></header><AdminSupport /></>;
  if (gate !== "ready") {
    return (
      <main className="admin-gate">
        <h1>마중물ON 관리</h1>
        <p>{error || "관리자만 들어올 수 있어요."}</p>
        {gate === "error" ? <button className="btn primary" onClick={() => setGateAttempt((value) => value + 1)}>다시 확인</button> : <a className="btn primary" href="/admin/login">관리자 계정으로 로그인</a>}
        <a className="btn primary" href="/">가게 화면으로</a>
      </main>
    );
  }

  return (
    <div className="admin-app">
      <aside className="admin-side">
        <a className="admin-brand" href="/">마중물ON 관리</a>
        <nav className="admin-nav" aria-label="관리 메뉴">
          {NAV_GROUPS.map((group) => (
            <div key={group[0]?.id} className="admin-nav-group">
              {group.map((item) => (
                <button key={item.id} className="nav-btn" type="button" aria-current={section === item.id || (item.id === "members" && section === "permissions") ? "page" : undefined} onClick={() => { setNotice(""); setSection(item.id); }}>
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <AdminLogoutButton />
      </aside>
      <main className="admin-main">
        {error ? <p className="admin-alert" role="alert">{error}</p> : null}
        {notice ? <p className="admin-note">{notice}</p> : null}
        {SUPPORT_SECTIONS.includes(section as (typeof SUPPORT_SECTIONS)[number]) ? (
          <AdminSupport key={section} initialTab={section as (typeof SUPPORT_SECTIONS)[number]} hideTabs />
        ) : null}
        {section === "home" && overview ? (
          <section className="stack">
            <h1>메인</h1>
            <div className="admin-stats">
              <article className="card"><b>{overview.members}</b><span>회원</span></article>
              <article className="card"><b>{overview.posts}</b><span>기록된 글</span></article>
              <article className="card"><b>{overview.services}</b><span>판매 중 서비스</span></article>
            </div>
            <article className="card stack">
              <div className="row between">
                <h2>최근 가입</h2>
                <button className="btn sm" type="button" onClick={() => { setNotice(""); setSection("members"); }}>더보기</button>
              </div>
              <div className="admin-table admin-service-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">이름</th>
                      <th scope="col">이메일</th>
                      <th scope="col">가입 일시</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recent.map((member) => (
                      <tr key={member.email}>
                        <td>{member.name || "-"}</td>
                        <td>{member.email}</td>
                        <td>{when(member.createdAt)}</td>
                      </tr>
                    ))}
                    {!overview.recent.length ? <tr><td className="admin-empty" colSpan={3}>아직 회원이 없어요.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </article>
          </section>
        ) : null}
        {section === "members" ? (
          <section className="stack">
            <h1>회원관리</h1>
            <article className="card stack">
            <div className="row between">
              <h2>회원 목록</h2>
            </div>
            <form className="admin-member-search" onSubmit={(event) => {
              event.preventDefault();
              const params = new URLSearchParams();
              if (memberQuery.trim()) params.set("q", memberQuery.trim());
              if (memberGradeFilter) params.set("grade", memberGradeFilter);
              if (memberStatusFilter) params.set("status", memberStatusFilter);
              if (memberServiceFilter) params.set("service", memberServiceFilter);
              const extra = params.toString();
              load("members", extra ? `&${extra}` : "").catch((reason: Error) => setError(reason.message));
            }}>
              <input className="inp" value={memberQuery} placeholder="이메일 또는 이름" onChange={(event) => setMemberQuery(event.target.value)} />
              <label>회원등급
                <select className="inp" value={memberGradeFilter} onChange={(event) => setMemberGradeFilter(event.target.value)}>
                  <option value="">전체</option>
                  <option value="member">일반회원</option>
                  <option value="admin">관리자</option>
                </select>
              </label>
              <label>상태
                <select className="inp" value={memberStatusFilter} onChange={(event) => setMemberStatusFilter(event.target.value)}>
                  <option value="">전체</option>
                  <option value="active">이용가능</option>
                  <option value="blocked">이용불가능</option>
                </select>
              </label>
              <label>이용중인 서비스
                <select className="inp" value={memberServiceFilter} onChange={(event) => setMemberServiceFilter(event.target.value)}>
                  <option value="">전체</option>
                  {memberServices.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                </select>
              </label>
              <button className="btn dark" type="submit">찾기</button>
            </form>
            <div className="admin-table admin-service-table">
              <table>
                <thead><tr><th>회원</th><th>등급</th><th>가게</th><th>서비스 상품</th><th>가입</th></tr></thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td><button className="admin-link" type="button" onClick={() => openMember(member.id)}>{member.name || member.email}</button><div className="xs muted">{member.email}</div></td>
                      <td>{gradeLabel(member.grade)}</td>
                      <td>{member.shopName || "-"}</td>
                      <td>{member.services.length ? member.services.join(", ") : "없음"}</td>
                      <td>{when(member.createdAt)}</td>
                    </tr>
                  ))}
                  {loaded === "members" && !members.length ? <tr><td className="admin-empty" colSpan={5}>회원이 없어요.</td></tr> : null}
                </tbody>
              </table>
            </div>
            </article>
          </section>
        ) : null}
        {section === "permissions" ? (
          <section className="stack admin-member">
            <div className="row between">
              <h1>{detail ? (detail.user.shopName || detail.user.name || detail.user.email) : "회원 상세"}</h1>
              <button className="btn sm" type="button" onClick={() => { setNotice(""); setIssuedPassword(null); setDetail(null); setSelectedId(""); setSection("members"); }}>목록</button>
            </div>
            {detail ? (
              <>
                <article className="card">
                  <h2>회원정보</h2>
                  <dl className="admin-member-info">
                    <div><dt>이름</dt><dd>{detail.user.name || "-"}</dd></div>
                    <div><dt>이메일</dt><dd>{detail.user.email}</dd></div>
                    <div><dt>가입일</dt><dd>{when(detail.user.createdAt)}</dd></div>
                  </dl>
                  <div className="admin-temp-password">
                    <button className="btn sm" type="button" onClick={() => {
                      if (!window.confirm(`${detail.user.email}의 비밀번호를 임시 비밀번호로 바꿀까요? 이메일로 보내고, 이 화면에도 남겨 직접 전달할 수 있어요. 기존 로그인은 풀려요.`)) return;
                      setNotice("");
                      setError("");
                      void api("/api/admin", { method: "PATCH", body: JSON.stringify({ section: "passwordReset", userId: detail.user.id }) })
                        .then((data) => {
                          const result = data as { password?: string; mailed?: boolean };
                          if (!result.password) return;
                          setIssuedPassword({ password: result.password, mailed: !!result.mailed });
                          setNotice(result.mailed ? "임시 비밀번호를 만들었고, 가입 이메일로도 보냈어요." : "임시 비밀번호를 만들었어요. 메일은 보내지 못했어요.");
                        })
                        .catch((reason: Error) => setError(reason.message));
                    }}>비밀번호 초기화</button>
                    {issuedPassword ? (
                      <>
                        <span>임시 비밀번호</span>
                        <code>{issuedPassword.password}</code>
                        <button className="btn sm" type="button" onClick={() => {
                          void navigator.clipboard.writeText(issuedPassword.password)
                            .then(() => setNotice("임시 비밀번호를 복사했어요."))
                            .catch(() => setError("복사하지 못했어요. 비밀번호를 직접 선택해 주세요."));
                        }}>복사</button>
                        <span className="muted">{issuedPassword.mailed ? "이메일로도 보냈어요. 메일이 안 오면 이 비밀번호를 직접 전달해 주세요." : "메일은 보내지 못했어요. 이 비밀번호를 직접 전달해 주세요."}</span>
                      </>
                    ) : null}
                  </div>
                </article>
                <article className="card admin-member-account">
                  <div className="admin-member-account-row">
                    <span>회원 등급</span>
                    <select className="inp" aria-label="회원 등급" value={grade} onChange={(event) => setGrade(event.target.value === "admin" ? "admin" : "member")}>
                      <option value="member">일반회원</option>
                      <option value="admin">관리자</option>
                    </select>
                    <button className="btn sm dark" type="button" onClick={() => save({ section: "grade", userId: detail.user.id, grade }, () => openMember(detail.user.id))}>저장</button>
                    <span className="muted">관리자는 관리자 메뉴에 들어갈 수 있어요.</span>
                  </div>
                  <div className="admin-member-account-row">
                    <span>회원 상태</span>
                    <select className="inp" aria-label="회원 상태" value={accountStatus} onChange={(event) => setAccountStatus(event.target.value === "blocked" ? "blocked" : "active")}>
                      <option value="active">이용가능</option>
                      <option value="blocked">이용불가능</option>
                    </select>
                    <button className="btn sm dark" type="button" onClick={() => save({ section: "accountStatus", userId: detail.user.id, status: accountStatus }, () => openMember(detail.user.id))}>저장</button>
                    <span className="muted">이용불가능이면 로그인과 서비스 이용이 막혀요.</span>
                  </div>
                </article>
                <article className="card">
                  <div className="admin-member-head">
                    <h2>서비스 결제 내역</h2>
                    <button className="btn dark sm" type="button" onClick={() => openPaymentRegister(detail.user.id)}>등록하기</button>
                  </div>
                  <div className="admin-table admin-service-table admin-pay-table">
                    <table>
                      <colgroup>
                        <col style={{ width: "12%" }} />
                        <col style={{ width: "10%" }} />
                        <col style={{ width: "9%" }} />
                        <col style={{ width: "9%" }} />
                        <col style={{ width: "8%" }} />
                        <col style={{ width: "14%" }} />
                        <col style={{ width: "14%" }} />
                        <col style={{ width: "8%" }} />
                        <col style={{ width: "8%" }} />
                        <col style={{ width: "8%" }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>결제일</th>
                          <th>상품</th>
                          <th>금액</th>
                          <th>결제</th>
                          <th>상태</th>
                          <th>시작일</th>
                          <th>종료일</th>
                          <th>글 횟수</th>
                          <th>쇼츠 횟수</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail.payments || []).map((item) => {
                          const edit = paymentEdits[item.id] || { status: item.grantStatus, startsOn: item.startsOn, endsOn: item.endsOn, createLimit: item.createLimit, pointAmount: item.pointAmount };
                          const change = (next: Partial<PaymentEdit>) => setPaymentEdits({ ...paymentEdits, [item.id]: { ...edit, ...next } });
                          return (
                            <tr key={item.id}>
                              <td>{payDay(item.at)}</td>
                              <td>{item.orderName || "-"}</td>
                              <td>{item.amount.toLocaleString("ko-KR")}원</td>
                              <td>{paymentStatusLabel(item.payStatus)}</td>
                              <td>
                                <select className="inp" aria-label={`${item.orderName} 상태`} value={edit.status} onChange={(event) => change({ status: event.target.value === "inactive" ? "inactive" : "active" })}>
                                  <option value="active">사용</option>
                                  <option value="inactive">중지</option>
                                </select>
                              </td>
                              <td><input className="inp admin-date" type="date" aria-label={`${item.orderName} 시작일`} value={edit.startsOn} onChange={(event) => change({ startsOn: event.target.value })} /></td>
                              <td><input className="inp admin-date" type="date" aria-label={`${item.orderName} 종료일`} value={edit.endsOn} onChange={(event) => change({ endsOn: event.target.value })} /></td>
                              <td><input className="inp admin-point" type="number" min={0} max={1000} aria-label={`${item.orderName} 글 횟수`} value={edit.createLimit} onChange={(event) => change({ createLimit: Number(event.target.value) })} /></td>
                              <td><input className="inp admin-point" type="number" min={0} max={1000} aria-label={`${item.orderName} 쇼츠 횟수`} value={edit.pointAmount} onChange={(event) => change({ pointAmount: Number(event.target.value) })} /></td>
                              <td><button className="btn sm dark" type="button" onClick={() => save({ section: "paymentGrant", userId: detail.user.id, paymentId: item.id, status: edit.status, startsOn: edit.startsOn, endsOn: edit.endsOn, createLimit: edit.createLimit, pointAmount: edit.pointAmount }, () => openMember(detail.user.id))}>저장</button></td>
                            </tr>
                          );
                        })}
                        {!(detail.payments || []).length ? <tr><td className="admin-empty" colSpan={10}>결제 내역이 없어요.</td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                </article>
              </>
            ) : <p className="muted">회원관리 목록에서 회원을 열어 주세요.</p>}
          </section>
        ) : null}
        {section === "posts" ? (
          <section className="stack">
            <h1>글관리</h1>
            <article className="card stack">
            <div className="row between">
              <h2>글 목록</h2>
            </div>
            <form className="admin-member-search" onSubmit={(event) => { event.preventDefault(); load("posts", `&q=${encodeURIComponent(postQuery)}`).catch((reason: Error) => setError(reason.message)); }}>
              <input className="inp" value={postQuery} placeholder="회원, 가게, 제목" onChange={(event) => setPostQuery(event.target.value)} />
              <button className="btn dark" type="submit">찾기</button>
            </form>
            <div className="admin-table admin-service-table">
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
                  {loaded === "posts" && !posts.length ? <tr><td className="admin-empty" colSpan={6}>표시할 글이 없어요.</td></tr> : null}
                </tbody>
              </table>
            </div>
            </article>
          </section>
        ) : null}
        {section === "freeUse" ? (
          <section className="stack">
            <h1>무료사용 로그</h1>
            <article className="card stack">
            <div className="row between">
              <h2>IP별 사용</h2>
            </div>
            <p className="muted">글을 만들 때 브라우저 키, IP, 브라우저 정보를 남깁니다. 브라우저 수가 3개 이상이거나 생성 횟수가 20회 이상이면 같은 환경에서 키를 바꿔 쓰는 경우로 표시합니다. 차단하면 그 IP에서는 무료 글 만들기가 거절됩니다.</p>
            <div className="admin-table admin-service-table">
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
                  {loaded === "freeUse" && !freeIps.length ? <tr><td className="admin-empty" colSpan={8}>아직 기록된 IP가 없어요.</td></tr> : null}
                </tbody>
              </table>
            </div>
            </article>
            <article className="card stack">
            <div className="row between">
              <h2>최근 생성 기록</h2>
            </div>
            <div className="admin-table admin-service-table">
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
                  {loaded === "freeUse" && !freeEvents.length ? <tr><td className="admin-empty" colSpan={6}>아직 생성 기록이 없어요.</td></tr> : null}
                </tbody>
              </table>
            </div>
            </article>
          </section>
        ) : null}
        {section === "payments" ? (
          <section className="stack">
            <h1>서비스 결제 내역</h1>
            <article className="card stack">
            <div className="row between">
              <h2>결제 목록</h2>
              <div className="row">
                <button className="btn sm" type="button" onClick={() => void api("/api/admin/payments").then((data) => setPayments((data as { payments: typeof payments }).payments || [])).catch((reason: Error) => setError(reason.message))}>다시 불러오기</button>
                <button className="btn dark sm" type="button" onClick={() => openPaymentRegister()}>결제 등록</button>
              </div>
            </div>
            <p className="muted">요금제 결제와 여기서 등록한 결제가 저장돼요. 등록한 상품은 그 회원의 서비스 권한에 들어가요.</p>
            <div className="admin-table admin-service-table admin-payments-table">
              <table>
                <thead>
                  <tr><th>결제일시</th><th>회원</th><th>구분</th><th>상품</th><th>금액</th><th>상태</th><th>영수증</th><th>환불</th></tr>
                </thead>
                <tbody>
                  {payments.map((item) => (
                    <tr key={item.id}>
                      <td>{when(item.at)}</td>
                      <td>{item.user}</td>
                      <td>{item.refundable ? paymentKindLabel(item.kind) : "관리자 등록"}</td>
                      <td>{item.orderName || "-"}</td>
                      <td>{item.amount.toLocaleString("ko-KR")}원</td>
                      <td>{paymentStatusLabel(item.status)}</td>
                      <td>{item.receiptUrl ? <a href={item.receiptUrl} target="_blank" rel="noreferrer">영수증</a> : "-"}</td>
                      <td>
                        {refundHistoryId === item.id ? (
                          <div className="admin-refund">
                            {refundHistoryBusy === item.id ? <span className="admin-refund-quote">환불 내역을 확인하고 있어요.</span> : null}
                            {(refundHistory[item.id] || []).map((record, index) => (
                              <div className="admin-refund-quote" key={`${item.id}-${index}`}>
                                <b>환불 금액 {record.amount.toLocaleString("ko-KR")}원</b>
                                <span>환불 사유 {record.reason || "-"}</span>
                                {record.remainingLabel ? <span>{record.remainingLabel}</span> : null}
                                {record.formula ? <span>{record.formula}</span> : null}
                                {record.at ? <span>{when(record.at)}</span> : null}
                              </div>
                            ))}
                            {refundHistoryBusy !== item.id && !(refundHistory[item.id] || []).length ? <span className="admin-refund-quote">저장된 환불 내역이 없어요.</span> : null}
                            <div className="admin-refund-actions">
                              <button className="btn sm" type="button" onClick={() => setRefundHistoryId("")}>닫기</button>
                            </div>
                          </div>
                        ) : item.refundable && (item.status === "done" || item.status === "partial_canceled") ? (
                          refundOpenId === item.id ? (
                            <div className="admin-refund">
                              <div className="admin-refund-main">
                                <input className="inp" inputMode="numeric" placeholder="환불 금액" value={refundAmount[item.id] || ""} onChange={(event) => setRefundAmount({ ...refundAmount, [item.id]: event.target.value })} />
                                <div className="admin-refund-quote">
                                  {refundQuoteBusy === item.id ? <span>남은 개수를 확인하고 있어요.</span> : null}
                                  {refundQuote[item.id] ? (
                                    <>
                                      <b>{refundQuote[item.id]?.remainingLabel}</b>
                                      <span>{refundQuote[item.id]?.formula}</span>
                                    </>
                                  ) : null}
                                </div>
                              </div>
                              <input className="inp" placeholder="환불 사유" value={refundReason[item.id] || ""} onChange={(event) => setRefundReason({ ...refundReason, [item.id]: event.target.value })} />
                              <div className="admin-refund-actions">
                                <button className="btn sm" type="button" onClick={() => setRefundOpenId("")}>닫기</button>
                                <button className="btn dark sm" type="button" disabled={refundQuoteBusy === item.id || !Number.isInteger(Number(refundAmount[item.id])) || Number(refundAmount[item.id]) <= 0} onClick={() => void api("/api/admin/payments", { method: "POST", body: JSON.stringify({ paymentId: item.id, cancelReason: refundReason[item.id] || "관리자 환불", cancelAmount: Number(refundAmount[item.id]) }) }).then(async () => { setNotice("환불을 요청했어요"); setRefundOpenId(""); const data = await api("/api/admin/payments"); setPayments((data as { payments: typeof payments }).payments || []); }).catch((reason: Error) => setError(reason.message))}>환불 처리</button>
                              </div>
                            </div>
                          ) : (
                            <div className="admin-refund-actions">
                              {item.status === "partial_canceled" ? <button className="btn sm admin-refund-open" type="button" onClick={() => openRefundHistory(item.id)}>환불 내역</button> : null}
                              <button className="btn sm admin-refund-open" type="button" onClick={() => openRefund(item.id)}>환불하기</button>
                            </div>
                          )
                        ) : item.refundable && item.status === "canceled" ? (
                          <button className="btn sm admin-refund-open" type="button" onClick={() => openRefundHistory(item.id)}>환불 내역</button>
                        ) : "-"}
                      </td>
                    </tr>
                  ))}
                  {payments.length ? null : <tr><td className="admin-empty" colSpan={8}>아직 결제 내역이 없어요.</td></tr>}
                </tbody>
              </table>
            </div>
            </article>
          </section>
        ) : null}
        {paymentEditor ? (
          <div className="modal-bg" onClick={() => setPaymentEditor(false)}>
            <div className="modal admin-service-modal" role="dialog" aria-modal="true" aria-labelledby="payment-editor-title" onClick={(event) => event.stopPropagation()}>
              <div className="row between">
                <h2 id="payment-editor-title">결제 등록</h2>
                <button className="btn sm" type="button" onClick={() => setPaymentEditor(false)}>닫기</button>
              </div>
              <p className="muted">등록하면 결제 내역에 남고, 고른 상품이 그 회원의 서비스 권한에 추가돼요.</p>
              {paymentMembers.length && paymentServices.length ? (
                <>
                  <div className="admin-payment-member">
                    <label className="stack" style={{ gap: 6 }}>
                      <span className="lbl">회원</span>
                      <input className="inp" value={paymentMemberQuery} placeholder="이름, 가게, 이메일" onChange={(event) => {
                        const value = event.target.value;
                        paymentMemberQueryRef.current = value;
                        setPaymentMemberQuery(value);
                        window.clearTimeout(paymentSearchTimer.current);
                        const q = value.trim();
                        if (!q) {
                          setPaymentMemberResults([]);
                          return;
                        }
                        paymentSearchTimer.current = window.setTimeout(() => {
                          void api(`/api/admin?section=members&q=${encodeURIComponent(q)}`)
                            .then((data) => {
                              if (paymentMemberQueryRef.current.trim() !== q) return;
                              setPaymentMemberResults((data as { members: Member[] }).members || []);
                            })
                            .catch((reason: Error) => setError(reason.message));
                        }, 200);
                      }} />
                    </label>
                    {paymentMembers.find((member) => member.id === paymentDraft.userId) ? (
                      <p className="admin-member-picked">선택: {memberChoiceLabel(paymentMembers.find((member) => member.id === paymentDraft.userId)!)}</p>
                    ) : <p className="muted">회원을 검색해서 선택해 주세요.</p>}
                    {paymentMemberQuery.trim() ? (
                      <ul className="admin-member-picker">
                        {paymentMemberResults.map((member) => (
                          <li key={member.id}>
                            <button type="button" aria-pressed={paymentDraft.userId === member.id} onClick={() => {
                              setPaymentDraft({ ...paymentDraft, userId: member.id });
                              setPaymentMembers((current) => current.some((item) => item.id === member.id) ? current : [member, ...current]);
                              paymentMemberQueryRef.current = "";
                              setPaymentMemberQuery("");
                              setPaymentMemberResults([]);
                            }}>{memberChoiceLabel(member)}</button>
                          </li>
                        ))}
                        {paymentMemberResults.length ? null : <li className="muted">찾는 회원이 없어요.</li>}
                      </ul>
                    ) : null}
                  </div>
                  <label className="stack" style={{ gap: 6 }}>
                    <span className="lbl">서비스 상품</span>
                    <select className="inp" value={paymentDraft.serviceId} onChange={(event) => {
                      const service = paymentServices.find((item) => item.id === event.target.value);
                      setPaymentDraft({ ...paymentDraft, serviceId: event.target.value, amount: service ? String(suggestedPaymentAmount(service) || "") : "" });
                    }}>
                      {paymentServices.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                    </select>
                  </label>
                  <label className="stack" style={{ gap: 6 }}>
                    <span className="lbl">결제 금액</span>
                    <input className="inp" type="number" min={1} max={10000000} value={paymentDraft.amount} onChange={(event) => setPaymentDraft({ ...paymentDraft, amount: event.target.value })} />
                  </label>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button className="btn" type="button" onClick={() => setPaymentEditor(false)}>취소</button>
                    <button className="btn dark" type="button" onClick={() => {
                      const amount = Number(paymentDraft.amount);
                      if (!paymentDraft.userId || !paymentDraft.serviceId || !Number.isInteger(amount) || amount <= 0) {
                        setError("회원, 상품, 금액을 확인해 주세요");
                        return;
                      }
                      const registeredUserId = paymentDraft.userId;
                      void api("/api/admin/payments", { method: "POST", body: JSON.stringify({ userId: registeredUserId, serviceId: paymentDraft.serviceId, amount }) })
                        .then(async () => {
                          setNotice("결제 내역을 등록하고 회원 권한에 상품을 넣었어요");
                          setPaymentEditor(false);
                          if (section === "payments") {
                            const data = await api("/api/admin/payments");
                            setPayments((data as { payments: typeof payments }).payments || []);
                          }
                          if (detail?.user.id === registeredUserId) await openMember(registeredUserId);
                        })
                        .catch((reason: Error) => setError(reason.message));
                    }}>등록</button>
                  </div>
                </>
              ) : <p className="muted">등록할 회원이나 상품이 없어요.</p>}
            </div>
          </div>
        ) : null}
        {section === "settings" ? (
          <section className="stack">
            <h1>서비스 상품 설정</h1>
            <article className="card stack">
              <div className="row between">
                <h2>서비스 목록</h2>
                <button className="btn dark sm" type="button" onClick={() => { setDraft(EMPTY_SERVICE); setServiceEditor(true); }}>서비스 등록</button>
              </div>
              <div className="admin-table admin-service-table">
                <table>
                  <thead>
                    <tr>
                      <th>이름</th>
                      <th>금액</th>
                      <th>상태</th>
                      <th>글 만들고 발행</th>
                      <th>쇼츠 영상</th>
                      <th>사진·영상 보관</th>
                      <th>만들기 순서</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((service) => (
                      <tr key={service.id}>
                        <td><b>{service.name}</b></td>
                        <td>{service.price.toLocaleString("ko-KR")}원</td>
                        <td>{service.status === "active" ? "사용" : "중지"}</td>
                        <td>{postLimitLabel(service)}</td>
                        <td>{shortsLimitLabel(service)}</td>
                        <td>{service.storageLabel}</td>
                        <td>{priorityLabel(service.makePriority)}</td>
                        <td>
                          <div className="row">
                            <button className="btn sm" type="button" onClick={() => { setDraft(service); setServiceEditor(true); }}>수정</button>
                            {service.code === "trial" ? null : (
                              <button className="btn sm" type="button" onClick={() => {
                                if (!window.confirm(`${service.name} 서비스를 지울까요? 부여된 서비스 권한도 함께 사라져요.`)) return;
                                api(`/api/admin?section=service&id=${encodeURIComponent(service.id)}`, { method: "DELETE" })
                                  .then(() => load("settings"))
                                  .catch((reason: Error) => setError(reason.message));
                              }}>삭제</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {loaded === "settings" && !services.length ? <tr><td colSpan={8}>등록한 서비스가 없어요.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </article>
          </section>
        ) : null}
        {section === "settings" && serviceEditor ? (
          <div className="modal-bg" onClick={() => { setDraft(EMPTY_SERVICE); setServiceEditor(false); }}>
            <div className="modal admin-service-modal" role="dialog" aria-modal="true" aria-labelledby="service-editor-title" onClick={(event) => event.stopPropagation()}>
              <div className="row between">
                <h2 id="service-editor-title">{draft.id ? `${draft.name || "서비스"} 수정` : "서비스 등록"}</h2>
                <button className="btn sm" type="button" onClick={() => { setDraft(EMPTY_SERVICE); setServiceEditor(false); }}>닫기</button>
              </div>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">이름</span><input className="inp" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">금액</span><input className="inp" type="number" min={0} max={10000000} value={draft.price} onChange={(event) => setDraft({ ...draft, price: Number(event.target.value) })} /></label>
              <div className="admin-service-areas">
                    <section className="admin-service-area">
                      <h3>상태</h3>
                      <select className="inp" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Grant["status"] })}>
                        <option value="active">사용</option>
                        <option value="inactive">중지</option>
                      </select>
                    </section>
                    <section className="admin-service-area">
                      <h3>글 만들고 발행</h3>
                      {draft.code === "topup" ? <p className="muted">쇼츠 충전만 하는 상품이라 글 발행은 없어요.</p> : (
                        <div className="stack" style={{ gap: 8 }}>
                          <label className="stack" style={{ gap: 6 }}>
                            <span className="lbl">{draft.code === "trial" ? "총 횟수" : "하루"}</span>
                            <input className="inp" type="number" min={0} max={1000} value={draft.createLimit} onChange={(event) => setDraft({ ...draft, createLimit: Number(event.target.value) })} />
                          </label>
                          {draft.code === "trial" ? null : (
                            <label className="stack" style={{ gap: 6 }}>
                              <span className="lbl">한 달</span>
                              <input className="inp" type="number" min={0} max={1000} value={draft.monthlyPostLimit} onChange={(event) => setDraft({ ...draft, monthlyPostLimit: Number(event.target.value) })} />
                            </label>
                          )}
                        </div>
                      )}
                    </section>
                    <section className="admin-service-area">
                      <h3>쇼츠 영상</h3>
                      <label className="stack" style={{ gap: 6 }}>
                        <span className="lbl">{draft.code === "topup" ? "충전 편수" : draft.code === "trial" ? "총 편수" : "한 달"}</span>
                        <input className="inp" type="number" min={0} max={1000} value={draft.pointAmount} onChange={(event) => setDraft({ ...draft, pointAmount: Number(event.target.value) })} />
                      </label>
                    </section>
                    <section className="admin-service-area">
                      <h3>사진·영상 보관</h3>
                      <select className="inp" value={draft.storageLabel} onChange={(event) => setDraft({ ...draft, storageLabel: event.target.value as Service["storageLabel"] })}>
                        <option value="7일">7일</option>
                        <option value="1GB">1GB</option>
                        <option value="5GB">5GB</option>
                      </select>
                    </section>
                    <section className="admin-service-area">
                      <h3>만들기 순서</h3>
                      <select className="inp" value={draft.makePriority} onChange={(event) => setDraft({ ...draft, makePriority: event.target.value === "first" ? "first" : "normal" })}>
                        <option value="normal">보통</option>
                        <option value="first">먼저</option>
                      </select>
                    </section>
                  </div>
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button className="btn" type="button" onClick={() => { setDraft(EMPTY_SERVICE); setServiceEditor(false); }}>취소</button>
                <button className="btn dark" type="button" onClick={() => save({ section: "service", id: draft.id || undefined, name: draft.name, description: draft.description, status: draft.status, createLimit: draft.createLimit, editLimit: draft.editLimit, pointAmount: draft.pointAmount, price: draft.price, monthlyPostLimit: draft.monthlyPostLimit, storageLabel: draft.storageLabel, makePriority: draft.makePriority }, async () => { setDraft(EMPTY_SERVICE); setServiceEditor(false); await load("settings"); })}>{draft.id ? "수정 저장" : "서비스 등록"}</button>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
