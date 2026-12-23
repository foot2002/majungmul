import { randomUUID } from "node:crypto";
import { isPartnerType, type PartnerStatus, type PartnerType } from "@/majungmul/partner-labels";
import { getDb } from "./db";

export type PartnerLead = {
  id: string;
  company: string;
  contactName: string;
  phone: string;
  email: string;
  type: PartnerType;
  region: string;
  storeCount: number | null;
  body: string;
  consentAt: string;
  status: PartnerStatus;
  adminMemo: string | null;
  answerBody: string | null;
  answeredAt: string | null;
  answeredBy: string | null;
  createdAt: string;
};

export type PartnerDraft = {
  company: string;
  contactName: string;
  phone: string;
  email: string;
  type: string;
  region: string;
  storeCount: string;
  body: string;
  consent: boolean;
  honeypot: string;
  ipHash: string;
};

function rowOf(row: Record<string, unknown>): PartnerLead {
  return {
    id: String(row["id"]),
    company: String(row["company"] || ""),
    contactName: String(row["contact_name"] || ""),
    phone: String(row["phone"] || ""),
    email: String(row["email"] || ""),
    type: isPartnerType(String(row["type"])) ? (String(row["type"]) as PartnerType) : "other",
    region: String(row["region"] || ""),
    storeCount: row["store_count"] == null ? null : Number(row["store_count"]),
    body: String(row["body"] || ""),
    consentAt: new Date(String(row["consent_at"])).toISOString(),
    status: row["status"] === "contacted" || row["status"] === "done" ? row["status"] : "new",
    adminMemo: row["admin_memo"] ? String(row["admin_memo"]) : null,
    answerBody: row["answer_body"] ? String(row["answer_body"]) : null,
    answeredAt: row["answered_at"] ? new Date(String(row["answered_at"])).toISOString() : null,
    answeredBy: row["answered_by"] ? String(row["answered_by"]) : null,
    createdAt: new Date(String(row["created_at"])).toISOString(),
  };
}

function seoulDayStart(now = new Date()) {
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${stamp}T00:00:00+09:00`);
}

export type PartnerStore = {
  countToday(ipHash: string, since: Date): Promise<number>;
  insert(row: PartnerLead & { ipHash: string }): Promise<void>;
  listAdmin(): Promise<PartnerLead[]>;
  getAdmin(id: string): Promise<PartnerLead | null>;
  saveAdmin(id: string, status: PartnerStatus, memo: string): Promise<PartnerLead | null>;
  saveAnswer(id: string, answer: string, answeredBy: string): Promise<PartnerLead | null>;
};

export function createPostgresPartnerStore(db = getDb()): PartnerStore {
  return {
    async countToday(ipHash, since) {
      const rows = await db`select count(*)::int as n from partner_leads where created_at >= ${since} and ip_hash = ${ipHash}`;
      return Number(rows[0]?.["n"] || 0);
    },
    async insert(row) {
      await db`
        insert into partner_leads (id, company, contact_name, phone, email, type, region, store_count, body, consent_at, status, admin_memo, answer_body, answered_at, answered_by, ip_hash, created_at)
        values (${row.id}::uuid, ${row.company}, ${row.contactName}, ${row.phone}, ${row.email || null}, ${row.type}, ${row.region || null}, ${row.storeCount}, ${row.body || null}, ${row.consentAt}, 'new', ${row.adminMemo}, ${row.answerBody}, ${row.answeredAt}, ${row.answeredBy}, ${row.ipHash}, ${row.createdAt})
      `;
    },
    async listAdmin() {
      const rows = await db`select * from partner_leads order by created_at desc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async getAdmin(id) {
      const rows = await db`select * from partner_leads where id = ${id}::uuid limit 1`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async saveAdmin(id, status, memo) {
      const rows = await db`update partner_leads set status = ${status}, admin_memo = ${memo} where id = ${id}::uuid returning *`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async saveAnswer(id, answer, answeredBy) {
      const rows = await db`
        update partner_leads
        set answer_body = ${answer}, answered_at = now(), answered_by = ${answeredBy}, status = case when status = 'done' then status else 'contacted' end
        where id = ${id}::uuid
        returning *
      `;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
  };
}

export function createMemoryPartnerStore(rows: Array<PartnerLead & { ipHash: string }> = []): PartnerStore & { rows: typeof rows } {
  return {
    rows,
    async countToday(ipHash, since) {
      return rows.filter((row) => row.ipHash === ipHash && new Date(row.createdAt) >= since).length;
    },
    async insert(row) {
      rows.push(row);
    },
    async listAdmin() {
      return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getAdmin(id) {
      return rows.find((row) => row.id === id) || null;
    },
    async saveAdmin(id, status, memo) {
      const row = rows.find((item) => item.id === id);
      if (!row) return null;
      row.status = status;
      row.adminMemo = memo;
      return row;
    },
    async saveAnswer(id, answer, answeredBy) {
      const row = rows.find((item) => item.id === id);
      if (!row) return null;
      row.answerBody = answer;
      row.answeredAt = new Date().toISOString();
      row.answeredBy = answeredBy;
      if (row.status !== "done") row.status = "contacted";
      return row;
    },
  };
}

export async function submitPartner(store: PartnerStore, draft: PartnerDraft) {
  if (draft.honeypot.trim()) return { ok: true as const, ignored: true as const };
  if (!draft.consent) return { ok: false as const, error: "개인정보 수집·이용에 동의해 주세요." };
  const company = draft.company.trim();
  const contactName = draft.contactName.trim();
  const phone = draft.phone.trim();
  if (!company || !contactName || !phone) return { ok: false as const, error: "회사·단체 이름, 담당자, 연락처를 적어 주세요." };
  if (!isPartnerType(draft.type)) return { ok: false as const, error: "유형을 골라 주세요." };
  const email = draft.email.trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false as const, error: "이메일을 확인해 주세요." };
  const used = await store.countToday(draft.ipHash, seoulDayStart());
  if (used >= 5) return { ok: false as const, error: "오늘은 문의를 5건까지 남길 수 있어요." };
  const storeCount = draft.storeCount.trim() ? Number(draft.storeCount) : null;
  const row: PartnerLead & { ipHash: string } = {
    id: randomUUID(),
    company,
    contactName,
    phone,
    email,
    type: draft.type,
    region: draft.region.trim(),
    storeCount: storeCount != null && Number.isFinite(storeCount) ? storeCount : null,
    body: draft.body.trim(),
    consentAt: new Date().toISOString(),
    status: "new",
    adminMemo: null,
    answerBody: null,
    answeredAt: null,
    answeredBy: null,
    createdAt: new Date().toISOString(),
    ipHash: draft.ipHash,
  };
  await store.insert(row);
  return { ok: true as const, ignored: false as const, lead: row };
}
