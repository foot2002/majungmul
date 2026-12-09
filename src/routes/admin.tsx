import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "마중물 관리" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminPage,
});

type Section = "home" | "members" | "permissions" | "posts" | "settings";
type Grant = {
  status: "active" | "inactive";
  period: "day" | "week" | "month" | "year";
  createLimit: number;
  editLimit: number;
};
type Member = {
  id: string;
  email: string;
  name: string;
  shopName: string;
  createdAt: string;
  grant: Grant | null;
  serviceCount: number;
};
type Service = Grant & { id: string; name: string; description: string };
type Entitlement = Grant & { id: string; serviceId: string; serviceName: string; created: number; remaining: number };

const NAV: { id: Section; label: string }[] = [
  { id: "home", label: "메인" },
  { id: "members", label: "회원관리" },
  { id: "permissions", label: "권한설정" },
  { id: "posts", label: "글 관리" },
  { id: "settings", label: "사이트 설정" },
];
const PERIODS: { id: Grant["period"]; label: string }[] = [
  { id: "day", label: "1일" },
  { id: "week", label: "1주일" },
  { id: "month", label: "1달" },
  { id: "year", label: "1년" },
];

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
  const [detail, setDetail] = useState<{ user: Member; grant: Grant & { created: number; remaining: number }; entitlements: Entitlement[]; services: { id: string; name: string }[] } | null>(null);
  const [grant, setGrant] = useState<Grant>({ status: "active", period: "day", createLimit: 1, editLimit: 3 });
  const [serviceId, setServiceId] = useState("");
  const [posts, setPosts] = useState<{ userId: string; email: string; name: string; shopName: string; postId: string; title: string; createdAt: string; editCount: number; source: string }[]>([]);
  const [postQuery, setPostQuery] = useState("");
  const [defaults, setDefaults] = useState<Grant>({ status: "active", period: "day", createLimit: 1, editLimit: 3 });
  const [freeLimit, setFreeLimit] = useState(10);
  const [services, setServices] = useState<Service[]>([]);
  const [draft, setDraft] = useState<Service>({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 10, editLimit: 5 });
  const [loaded, setLoaded] = useState<Section | "">("");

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
        <h1>마중물 관리</h1>
        <p>{error || "관리자만 들어올 수 있어요."}</p>
        <a className="btn dark" href="/">가게 화면으로</a>
      </main>
    );
  }

  return (
    <div className="admin-app">
      <aside className="admin-side">
        <a className="admin-brand" href="/">마중물 관리</a>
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
                <thead><tr><th>회원</th><th>가게</th><th>기본 권한</th><th>서비스</th><th>가입</th></tr></thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td><button className="admin-link" type="button" onClick={() => openMember(member.id)}>{member.name || member.email}</button><div className="xs muted">{member.email}</div></td>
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
                  <p className="muted">{detail.user.email} · 이번 기간 기본 권한 {detail.grant.created}/{detail.grant.createLimit}건</p>
                  <GrantFields value={grant} onChange={setGrant} />
                  <button className="btn dark" type="button" onClick={() => save({ section: "grant", userId: detail.user.id, ...grant }, () => openMember(detail.user.id))}>기본 권한 저장</button>
                </article>
                <article className="card stack">
                  <h2>서비스 권한</h2>
                  <ul className="admin-list">
                    {detail.entitlements.map((item) => (
                      <li key={item.id}>
                        <b>{item.serviceName}</b>
                        <span>{item.status === "active" ? "사용" : "중지"} · {periodLabel(item.period)} {item.created}/{item.createLimit}건</span>
                        <button className="btn sm" type="button" onClick={() => save({ section: "entitlement", userId: detail.user.id, serviceId: item.serviceId, active: item.status !== "active" }, () => openMember(detail.user.id))}>
                          {item.status === "active" ? "해제" : "다시 부여"}
                        </button>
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
              <p className="muted">서비스마다 권한을 따로 둡니다. 회원이 그 서비스를 구매하면 이 권한을 기본 권한과 나눠 부여할 수 있어요.</p>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">이름</span><input className="inp" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
              <label className="stack" style={{ gap: 6 }}><span className="lbl">설명</span><input className="inp" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
              <GrantFields value={draft} onChange={(next) => setDraft({ ...draft, ...next })} />
              <div className="row">
                <button className="btn dark" type="button" onClick={() => save({ section: "service", id: draft.id || undefined, name: draft.name, description: draft.description, status: draft.status, period: draft.period, createLimit: draft.createLimit, editLimit: draft.editLimit }, async () => { setDraft({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 10, editLimit: 5 }); await load("settings"); })}>서비스 저장</button>
                {draft.id ? <button className="btn" type="button" onClick={() => setDraft({ id: "", name: "", description: "", status: "active", period: "month", createLimit: 10, editLimit: 5 })}>새로 입력</button> : null}
              </div>
              <ul className="admin-list">
                {services.map((service) => (
                  <li key={service.id}>
                    <b>{service.name}</b>
                    <span>{service.status === "active" ? "판매" : "중지"} · {periodLabel(service.period)} {service.createLimit}건 · 수정 {service.editLimit}</span>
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
