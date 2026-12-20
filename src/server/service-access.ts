import type { TransactionSql } from "postgres";
import type { getDb } from "./db";
import { grantCovers } from "./grant-dates";

type Sql = ReturnType<typeof getDb> | TransactionSql;

export const STORAGE_LABELS = ["7일", "1GB", "5GB"] as const;
export type StorageLabel = (typeof STORAGE_LABELS)[number];
export type MakePriority = "normal" | "first";

const GB = 1024 * 1024 * 1024;
export const STORAGE_BYTES: Record<Exclude<StorageLabel, "7일">, number> = {
  "1GB": GB,
  "5GB": 5 * GB,
};
export const TRIAL_STORAGE_MS = 7 * 24 * 60 * 60 * 1000;
const FIRST_BUSY_MS = 3 * 60 * 1000;

const RANK: Record<string, number> = { pro: 0, basic: 1, trial: 2 };

export type ServicePolicy = {
  grantId: string;
  code: string;
  name: string;
  serviceStatus: "active" | "inactive";
  grantStatus: "active" | "inactive";
  startsAt: Date | null;
  endsAt: Date | null;
  storageLabel: StorageLabel;
  makePriority: MakePriority;
};

export function storageLabelOf(value: unknown): StorageLabel {
  return STORAGE_LABELS.includes(value as StorageLabel) ? (value as StorageLabel) : "1GB";
}

export function serviceOpen(policy: ServicePolicy, now: Date) {
  return (
    policy.serviceStatus === "active" &&
    policy.grantStatus === "active" &&
    grantCovers(policy.startsAt, policy.endsAt, now)
  );
}

export function bestPolicy(policies: ServicePolicy[], now: Date) {
  return policies
    .filter((policy) => policy.code !== "topup" && serviceOpen(policy, now))
    .sort((a, b) => (RANK[a.code] ?? 5) - (RANK[b.code] ?? 5) || a.name.localeCompare(b.name, "ko"))[0] || null;
}

export function storageLimitMessage(label: StorageLabel, used: number, adding: number) {
  if (label === "7일") return null;
  if (used + adding > STORAGE_BYTES[label]) return `사진·영상 보관은 ${label}까지예요.`;
  return null;
}

export function fileKept(label: StorageLabel, createdAt: Date, now: Date) {
  if (label !== "7일") return true;
  return now.getTime() - createdAt.getTime() <= TRIAL_STORAGE_MS;
}

export function makeTurnMessage(priority: MakePriority, firstBusy: boolean) {
  if (priority === "first" || !firstBusy) return null;
  return "먼저 만드는 회원이 있어요. 잠시 후 다시 시도해 주세요.";
}

export const SERVICE_STOPPED = "이용 중인 서비스가 중지되어 글을 만들 수 없어요.";
export const STORAGE_STOPPED = "이용 중인 서비스가 중지되어 사진·영상을 보관할 수 없어요.";
export const STORAGE_EXPIRED = "보관 기간 7일이 지나 이 파일을 볼 수 없어요.";

export function policyFromRow(row: Record<string, unknown>): ServicePolicy {
  return {
    grantId: String(row["id"] || ""),
    code: String(row["code"] || ""),
    name: String(row["name"] || ""),
    serviceStatus: row["service_status"] === "inactive" ? "inactive" : "active",
    grantStatus: row["status"] === "inactive" ? "inactive" : "active",
    startsAt: row["starts_at"] ? new Date(row["starts_at"] as string | Date) : null,
    endsAt: row["ends_at"] ? new Date(row["ends_at"] as string | Date) : null,
    storageLabel: storageLabelOf(row["storage_label"]),
    makePriority: row["make_priority"] === "first" ? "first" : "normal",
  };
}

export async function loadMemberPolicies(db: Sql, userId: string) {
  const rows = await db`
    select g.id, g.status, g.starts_at, g.ends_at, s.code, s.name, s.status as service_status, s.storage_label, s.make_priority
    from member_service_grants g
    join services s on s.id = g.service_id
    where g.user_id = ${userId}::uuid
    order by g.granted_at
  `;
  return rows.map((row) => policyFromRow(row as Record<string, unknown>));
}

export async function firstMakerBusy(db: Sql, userId: string, now = new Date()) {
  const since = new Date(now.getTime() - FIRST_BUSY_MS);
  const rows = await db`
    select 1
    from ai_usage u
    join member_service_grants g
      on g.user_id = substring(u.owner from 8)::uuid
    join services s on s.id = g.service_id
    where u.status = 'reserved'
      and u.created_at > ${since}
      and u.owner ~ '^member:[0-9a-fA-F-]{36}$'
      and u.owner <> ${`member:${userId}`}
      and g.status = 'active'
      and s.status = 'active'
      and s.make_priority = 'first'
      and (g.starts_at is null or g.starts_at <= ${now})
      and (g.ends_at is null or g.ends_at >= ${now})
    limit 1
  `;
  return rows.length > 0;
}

export async function memberCreateBlock(db: Sql, userId: string, now = new Date()) {
  const policies = await loadMemberPolicies(db, userId);
  if (!policies.length) return null;
  const best = bestPolicy(policies, now);
  if (!best) return SERVICE_STOPPED;
  if (best.makePriority === "normal" && (await firstMakerBusy(db, userId, now))) {
    return makeTurnMessage("normal", true);
  }
  return null;
}
