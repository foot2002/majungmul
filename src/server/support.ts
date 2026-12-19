import { createHash, randomUUID } from "node:crypto";
import { SUPPORT_CATEGORIES, type SupportCategory } from "@/majungmul/support-labels";
import { getDb } from "./db";

export { SUPPORT_CATEGORIES, type SupportCategory };
export type SupportStatus = "received" | "answered";

export type SupportAttachment = { key: string; name: string; type: string; size: number };

export type SupportInquiry = {
  id: string;
  userId: string | null;
  guestId: string | null;
  category: SupportCategory;
  body: string;
  replyEmail: string;
  attachments: SupportAttachment[];
  context: Record<string, string> | null;
  status: SupportStatus;
  answerBody: string | null;
  answeredAt: string | null;
  adminMemo: string | null;
  helpful: boolean | null;
  createdAt: string;
};

export type SupportDraft = {
  userId: string | null;
  guestId: string | null;
  category: string;
  body: string;
  replyEmail: string;
  attachments: SupportAttachment[];
  context: Record<string, string> | null;
  ipHash: string;
  honeypot: string;
  guestConsent: boolean;
};

const BLOCKED_CONTEXT = /pass|token|secret|cookie|authorization|card/i;

export function isSupportCategory(value: string): value is SupportCategory {
  return SUPPORT_CATEGORIES.some((item) => item.id === value);
}

export function categoryLabel(id: string) {
  return SUPPORT_CATEGORIES.find((item) => item.id === id)?.label || "기타";
}

export function isSupportAdmin(email: string | null | undefined, env = process.env["ADMIN_EMAILS"] || "") {
  const needle = String(email || "").trim().toLowerCase();
  if (!needle) return false;
  return env
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(needle);
}

export function hashSupportIp(ip: string, salt = process.env["SESSION_SECRET"] || "support") {
  if (!ip) return "";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

export function cleanSupportContext(input: unknown): Record<string, string> | null {
  if (!input || typeof input !== "object") return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (BLOCKED_CONTEXT.test(key)) continue;
    const text = String(value ?? "").trim().slice(0, 200);
    if (text) out[key.slice(0, 40)] = text;
  }
  return Object.keys(out).length ? out : null;
}

export function inquiryTitle(body: string) {
  return body.trim().split(/\r?\n/)[0]?.slice(0, 40) || "문의";
}

function seoulDayStart(now = new Date()) {
  const stamp = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${stamp}T00:00:00+09:00`);
}

export type SupportStore = {
  countToday(input: { userId: string | null; guestId: string | null; ipHash: string; since: Date }): Promise<number>;
  insert(row: SupportInquiry & { ipHash: string }): Promise<void>;
  listMine(input: { userId: string | null; guestId: string | null }): Promise<SupportInquiry[]>;
  getMine(id: string, input: { userId: string | null; guestId: string | null }): Promise<SupportInquiry | null>;
  setHelpful(id: string, input: { userId: string | null; guestId: string | null }, helpful: boolean): Promise<boolean>;
  listAdmin(status: SupportStatus | "all"): Promise<SupportInquiry[]>;
  getAdmin(id: string): Promise<SupportInquiry | null>;
  saveMemo(id: string, memo: string): Promise<boolean>;
  saveAnswer(id: string, answer: string, by: string): Promise<SupportInquiry | null>;
};

function rowOf(row: Record<string, unknown>): SupportInquiry {
  return {
    id: String(row["id"]),
    userId: row["user_id"] ? String(row["user_id"]) : null,
    guestId: row["guest_id"] ? String(row["guest_id"]) : null,
    category: isSupportCategory(String(row["category"])) ? (String(row["category"]) as SupportCategory) : "other",
    body: String(row["body"] || ""),
    replyEmail: String(row["reply_email"] || ""),
    attachments: Array.isArray(row["attachments"]) ? (row["attachments"] as SupportAttachment[]) : [],
    context: row["context"] && typeof row["context"] === "object" ? (row["context"] as Record<string, string>) : null,
    status: row["status"] === "answered" ? "answered" : "received",
    answerBody: row["answer_body"] ? String(row["answer_body"]) : null,
    answeredAt: row["answered_at"] ? new Date(String(row["answered_at"])).toISOString() : null,
    adminMemo: row["admin_memo"] ? String(row["admin_memo"]) : null,
    helpful: typeof row["helpful"] === "boolean" ? row["helpful"] : null,
    createdAt: new Date(String(row["created_at"])).toISOString(),
  };
}

export function createPostgresSupportStore(db = getDb()): SupportStore {
  return {
    async countToday({ userId, guestId, ipHash, since }) {
      const rows = await db`
        select count(*)::int as n from support_inquiries
        where created_at >= ${since}
          and (
            (${userId}::uuid is not null and user_id = ${userId}::uuid)
            or (${guestId}::text is not null and guest_id = ${guestId})
            or (${ipHash} <> '' and ip_hash = ${ipHash})
          )
      `;
      return Number(rows[0]?.["n"] || 0);
    },
    async insert(row) {
      await db`
        insert into support_inquiries
          (id, user_id, guest_id, category, body, reply_email, attachments, context, status, ip_hash, created_at)
        values (
          ${row.id}::uuid, ${row.userId}::uuid, ${row.guestId}, ${row.category}, ${row.body}, ${row.replyEmail},
          ${db.json(row.attachments)}, ${row.context ? db.json(row.context) : null}, 'received', ${row.ipHash}, ${row.createdAt}
        )
      `;
    },
    async listMine({ userId, guestId }) {
      const rows = userId
        ? await db`select * from support_inquiries where user_id = ${userId}::uuid order by created_at desc`
        : await db`select * from support_inquiries where guest_id = ${guestId} and user_id is null order by created_at desc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async getMine(id, { userId, guestId }) {
      const rows = userId
        ? await db`select * from support_inquiries where id = ${id}::uuid and user_id = ${userId}::uuid limit 1`
        : await db`select * from support_inquiries where id = ${id}::uuid and guest_id = ${guestId} and user_id is null limit 1`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async setHelpful(id, owner, helpful) {
      const current = await this.getMine(id, owner);
      if (!current) return false;
      await db`update support_inquiries set helpful = ${helpful} where id = ${id}::uuid`;
      return true;
    },
    async listAdmin(status) {
      const rows =
        status === "all"
          ? await db`select * from support_inquiries order by created_at desc`
          : await db`select * from support_inquiries where status = ${status} order by created_at desc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async getAdmin(id) {
      const rows = await db`select * from support_inquiries where id = ${id}::uuid limit 1`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async saveMemo(id, memo) {
      const rows = await db`update support_inquiries set admin_memo = ${memo} where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
    async saveAnswer(id, answer, by) {
      const rows = await db`
        update support_inquiries
        set status = 'answered', answer_body = ${answer}, answered_at = now(), answered_by = ${by}
        where id = ${id}::uuid
        returning *
      `;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
  };
}

export function createMemorySupportStore(rows: Array<SupportInquiry & { ipHash: string }> = []): SupportStore & { rows: typeof rows } {
  return {
    rows,
    async countToday({ userId, guestId, ipHash, since }) {
      return rows.filter((row) => {
        if (new Date(row.createdAt) < since) return false;
        return (userId && row.userId === userId) || (guestId && row.guestId === guestId) || (ipHash && row.ipHash === ipHash);
      }).length;
    },
    async insert(row) {
      rows.push(row);
    },
    async listMine({ userId, guestId }) {
      return rows
        .filter((row) => (userId ? row.userId === userId : row.guestId === guestId && !row.userId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getMine(id, owner) {
      const list = await this.listMine(owner);
      return list.find((row) => row.id === id) || null;
    },
    async setHelpful(id, owner, helpful) {
      const row = rows.find((item) => item.id === id);
      if (!row || !(await this.getMine(id, owner))) return false;
      row.helpful = helpful;
      return true;
    },
    async listAdmin(status) {
      return rows.filter((row) => status === "all" || row.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getAdmin(id) {
      return rows.find((row) => row.id === id) || null;
    },
    async saveMemo(id, memo) {
      const row = rows.find((item) => item.id === id);
      if (!row) return false;
      row.adminMemo = memo;
      return true;
    },
    async saveAnswer(id, answer, by) {
      const row = rows.find((item) => item.id === id);
      if (!row) return null;
      row.status = "answered";
      row.answerBody = answer;
      row.answeredAt = new Date().toISOString();
      row.adminMemo = row.adminMemo;
      void by;
      return row;
    },
  };
}

export async function submitInquiry(store: SupportStore, draft: SupportDraft) {
  if (draft.honeypot.trim()) return { ok: true as const, ignored: true as const };
  if (!isSupportCategory(draft.category)) return { ok: false as const, error: "문의 종류를 골라 주세요." };
  const body = draft.body.trim();
  if (body.length < 10) return { ok: false as const, error: "내용을 10자 이상 적어 주세요." };
  const email = draft.replyEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false as const, error: "답 받을 이메일을 확인해 주세요." };
  if (!draft.userId && !draft.guestConsent) return { ok: false as const, error: "답변을 위해 이메일 보관에 동의해 주세요." };
  if (!draft.userId && !draft.guestId) return { ok: false as const, error: "문의를 남길 브라우저를 확인하지 못했어요." };
  if (draft.attachments.length > 3) return { ok: false as const, error: "화면 사진은 3장까지예요." };
  const since = seoulDayStart();
  const used = await store.countToday({ userId: draft.userId, guestId: draft.guestId, ipHash: draft.ipHash, since });
  if (used >= 5) return { ok: false as const, error: "오늘은 문의를 5건까지 남길 수 있어요." };
  const row: SupportInquiry & { ipHash: string } = {
    id: randomUUID(),
    userId: draft.userId,
    guestId: draft.userId ? null : draft.guestId,
    category: draft.category,
    body,
    replyEmail: email,
    attachments: draft.attachments,
    context: draft.context,
    status: "received",
    answerBody: null,
    answeredAt: null,
    adminMemo: null,
    helpful: null,
    createdAt: new Date().toISOString(),
    ipHash: draft.ipHash,
  };
  await store.insert(row);
  return { ok: true as const, ignored: false as const, inquiry: row };
}
