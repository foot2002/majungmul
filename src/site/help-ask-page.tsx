import { useEffect, useMemo, useState } from "react";
import { SUPPORT_CATEGORIES, supportPlanLabel } from "@/majungmul/support-labels";
import { v2Icon } from "@/majungmul/v2-icons";
import { InquirySwitch, TalkShell, talkHref } from "./talk-chrome";

type Photo = { key: string; name: string; type: string; size: number; preview: string };
type Session = { email: string; member: boolean };

function readContext() {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem("mj_help_context");
    return raw ? (JSON.parse(raw) as Record<string, string>) : null;
  } catch {
    return null;
  }
}

function deviceLabel() {
  if (typeof window === "undefined") return "PC 화면";
  return window.matchMedia("(max-width: 960px)").matches ? "휴대폰 화면" : "PC 화면";
}

export function HelpAskPage({
  fromApp = false,
  mode,
  category,
}: {
  fromApp?: boolean;
  mode?: string | undefined;
  category?: string | undefined;
}) {
  const start = SUPPORT_CATEGORIES.some((item) => item.id === category) ? category! : "bug";
  const [kind, setKind] = useState(start);
  const [body, setBody] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [member, setMember] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [pendingPreview, setPendingPreview] = useState("");
  const [omit, setOmit] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [mine, setMine] = useState(0);
  const [plan, setPlan] = useState(supportPlanLabel());
  // The server and first browser render must use the same context.
  const [browserContext, setBrowserContext] = useState({ shop: "", screen: "", draft: "", device: "", at: "" });
  const context = useMemo(() => ({ ...browserContext, plan }), [browserContext, plan]);

  useEffect(() => {
    const saved = readContext() || {};
    setPlan(supportPlanLabel(saved["plan"]));
    setBrowserContext({
      shop: saved["shop"] || "",
      screen: saved["screen"] || "",
      draft: saved["draft"] || "",
      device: deviceLabel(),
      at: new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }),
    });
    fetch("/api/support/session", { credentials: "include" })
      .then((res) => res.json())
      .then((data: Session & { ok?: boolean }) => {
        if (data?.email) setEmail(data.email);
        setMember(Boolean(data?.member));
        if (!data?.member) setPlan("무료 체험");
      })
      .catch(() => undefined);
    fetch("/api/support/inquiries", { credentials: "include" })
      .then((res) => res.json())
      .then((data: { inquiries?: unknown[] }) => setMine((data.inquiries || []).length))
      .catch(() => undefined);
    fetch("/api/billing/me", { credentials: "include" })
      .then((res) => res.json())
      .then((data: { ok?: boolean; plan?: { name?: string } | null }) => {
        if (!data?.ok) return;
        const next = supportPlanLabel(data.plan?.name);
        setPlan(next);
        const saved = readContext() || {};
        sessionStorage.setItem("mj_help_context", JSON.stringify({ ...saved, plan: next }));
      })
      .catch(() => undefined);
  }, []);

  async function addPhoto(file: File) {
    if (photos.length >= 3 || uploading) return;
    const preview = URL.createObjectURL(file);
    setUploading(true);
    setPendingPreview(preview);
    setError("");
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/support/photos", { method: "POST", credentials: "include", body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "사진을 올리지 못했어요.");
        URL.revokeObjectURL(preview);
        return;
      }
      setPhotos((prev) => [...prev, { ...data.attachment, preview }]);
    } catch {
      setError("사진을 올리지 못했어요.");
      URL.revokeObjectURL(preview);
    } finally {
      setUploading(false);
      setPendingPreview("");
    }
  }

  async function submit() {
    if (uploading) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/support/inquiries", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          category: kind,
          body,
          replyEmail: email,
          attachments: photos.map(({ key, name, type, size }) => ({ key, name, type, size })),
          context: omit ? null : context,
          omitContext: omit,
          honeypot,
          guestConsent: consent,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "문의를 보내지 못했어요.");
        return;
      }
      setToast("보냈어요. 보통 하루 안에 답해요");
      window.setTimeout(() => {
        const next = talkHref("/help/my", fromApp, mode);
        if (fromApp) location.replace(next);
        else location.assign(next);
      }, 700);
    } finally {
      setBusy(false);
    }
  }

  const contextLine = [context.shop, context.plan, context.draft, context.screen, context.device].filter(Boolean).join(" · ");

  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="ask" className="mj-ask">
      <main className="mj-help-main mj-ask-main">
        <InquirySwitch current="ask" count={mine} fromApp={fromApp} mode={mode} />
        <div className="mj-ask-block">
          <b>어떤 문의인가요?</b>
          <div className="mj-help-chips">
            {SUPPORT_CATEGORIES.map((item) => (
              <button key={item.id} type="button" className={kind === item.id ? "is-on" : ""} onClick={() => setKind(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <label className="mj-ask-block">
          <span>내용</span>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="어떤 화면에서 무엇이 안 됐는지 적어 주세요" />
        </label>
        <div className="mj-ask-block">
          <b>
            화면 사진 <span className="mj-ask-optional">· 선택</span>
          </b>
          <div className="mj-ask-photos">
            {photos.map((photo) => (
              <img key={photo.key} src={photo.preview} alt="" />
            ))}
            {uploading && pendingPreview ? (
              <div className="mj-ask-uploading" aria-live="polite" aria-busy="true">
                <img src={pendingPreview} alt="" />
                <span>올리는 중</span>
              </div>
            ) : null}
            {photos.length + (uploading ? 1 : 0) < 3 ? (
              <label className={uploading ? "mj-ask-add is-busy" : "mj-ask-add"}>
                <span dangerouslySetInnerHTML={{ __html: v2Icon("camera", 20) }} />
                {uploading ? "올리는 중" : `${photos.length}/3`}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void addPhoto(file);
                  }}
                />
              </label>
            ) : null}
          </div>
        </div>
        <label className="mj-ask-block">
          <span>답 받을 이메일</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          <small>답은 이 이메일과 ‘내 문의’에 남겨요.</small>
        </label>
        {member ? null : (
          <label className="mj-ask-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            답변을 위해 이메일을 받아요(답변 후 1년 보관) 동의
          </label>
        )}
        {omit ? null : (
          <div className="mj-ask-context">
            <div>
              <b>함께 보내는 정보</b>
              <button type="button" onClick={() => setOmit(true)}>
                빼기
              </button>
            </div>
            <p>{contextLine || "보고 있던 화면과 기기 정보를 함께 보내요."}</p>
          </div>
        )}
        <label className="mj-ask-hp" aria-hidden="true">
          웹사이트
          <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
        </label>
        {error ? <p className="mj-ask-error">{error}</p> : null}
        <div className="mj-ask-foot">
          <p>보통 하루 안에 답해요 · 주말·공휴일은 늦을 수 있어요</p>
          <button type="button" disabled={busy || uploading} onClick={() => void submit()}>
            보내기
          </button>
        </div>
      </main>
      {toast ? <div className="mj-ask-toast">{toast}</div> : null}
    </TalkShell>
  );
}
