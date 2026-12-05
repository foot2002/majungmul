import type { TransactionSql } from "postgres";
import type { getDb } from "./db";

export const PERIODS = ["day", "week", "month", "year"] as const;
export const GRANT_STATUSES = ["active", "inactive"] as const;

export type Period = (typeof PERIODS)[number];
export type GrantStatus = (typeof GRANT_STATUSES)[number];

export type PostGrant = {
  status: GrantStatus;
  period: Period;
  createLimit: number;
  editLimit: number;
};

export type PostSnap = {
  id?: string;
  example?: boolean;
  at?: number;
  drafts?: Record<string, { title?: string; body?: string } | undefined>;
};

export type LedgerRow = {
  postId: string;
  createdAt: Date;
  editCount: number;
};

export type WritePlan = {
  ok: boolean;
  error?: string;
  backfill: { postId: string; createdAt: Date }[];
  create: { postId: string; createdAt: Date }[];
  edits: { postId: string; nextCount: number }[];
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// Both a connection and a transaction expose the tagged query API used below.
type Sql = ReturnType<typeof getDb> | TransactionSql;

export function isQuotaAdmin(email: string) {
  const raw = process.env["ADMIN_EMAILS"] || "";
  const allowed = raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

export function periodStart(period: Period, now: Date) {
  const seoul = new Date(now.getTime() + KST_OFFSET_MS);
  const y = seoul.getUTCFullYear();
  const m = seoul.getUTCMonth();
  const d = seoul.getUTCDate();
  const midnight = (year: number, month: number, day: number) =>
    new Date(Date.UTC(year, month, day) - KST_OFFSET_MS);
  if (period === "day") return midnight(y, m, d);
  if (period === "month") return midnight(y, m, 1);
  if (period === "year") return midnight(y, 0, 1);
  const daysFromMonday = (seoul.getUTCDay() + 6) % 7;
  return midnight(y, m, d - daysFromMonday);
}

export function draftSignature(post: PostSnap) {
  const drafts = post.drafts || {};
  return JSON.stringify(
    Object.keys(drafts)
      .sort()
      .map((key) => [key, drafts[key]?.title || "", drafts[key]?.body || ""]),
  );
}

function realPosts(posts: PostSnap[]) {
  return posts.filter((post) => post && !post.example && typeof post.id === "string" && post.id);
}

function periodPhrase(period: Period) {
  if (period === "week") return "일주일에는";
  if (period === "month") return "한 달에는";
  if (period === "year") return "1년에는";
  return "하루에는";
}

const IMPORT_GRACE_MS = 2 * 60 * 1000;

export function planPostWrites(input: {
  grant: PostGrant;
  now: Date;
  oldPosts: PostSnap[];
  newPosts: PostSnap[];
  ledger: LedgerRow[];
  hadStoredState?: boolean;
}): WritePlan {
  const empty = { backfill: [], create: [], edits: [] };
  const now = input.now;
  const oldList = realPosts(input.oldPosts);
  const newList = realPosts(input.newPosts);
  const oldById = new Map(oldList.map((post) => [String(post.id), post]));
  const ledgerById = new Map(input.ledger.map((row) => [row.postId, row]));
  const backfill: WritePlan["backfill"] = [];
  const create: WritePlan["create"] = [];
  const edits: WritePlan["edits"] = [];
  const importing = input.hadStoredState === false && input.ledger.length === 0;

  for (const post of newList) {
    const postId = String(post.id);
    const known = ledgerById.get(postId);
    const previous = oldById.get(postId);
    if (!known) {
      const stamped = createdAtOf(post, now);
      const historical = importing && now.getTime() - stamped.getTime() >= IMPORT_GRACE_MS;
      if (previous || historical) backfill.push({ postId, createdAt: stamped });
      else create.push({ postId, createdAt: now });
      continue;
    }
    if (previous && draftSignature(previous) !== draftSignature(post)) {
      edits.push({ postId, nextCount: known.editCount + 1 });
    }
  }

  if (input.grant.status !== "active" && (create.length || edits.length)) {
    return { ok: false, error: "새 글 권한이 꺼져 있어요. 관리자에게 문의해 주세요.", ...empty };
  }
  const start = periodStart(input.grant.period, now).getTime();
  const already = input.ledger.filter((row) => row.createdAt.getTime() >= start).length;
  const backfilledInWindow = backfill.filter((row) => row.createdAt.getTime() >= start).length;
  if (create.length && already + backfilledInWindow + create.length > input.grant.createLimit) {
    return {
      ok: false,
      error: `${periodPhrase(input.grant.period)} 새 글을 ${input.grant.createLimit}건까지 만들 수 있어요.`,
      ...empty,
    };
  }
  for (const edit of edits) {
    if (edit.nextCount > input.grant.editLimit) {
      return {
        ok: false,
        error: `이 글은 ${input.grant.editLimit}번까지 수정할 수 있어요.`,
        ...empty,
      };
    }
  }
  return { ok: true, backfill, create, edits };
}

function createdAtOf(post: PostSnap, now: Date) {
  const at = Number(post.at);
  if (!Number.isFinite(at) || at <= 0 || at > now.getTime()) return now;
  return new Date(at);
}

export function postsFromState(state: unknown): PostSnap[] {
  if (!state || typeof state !== "object" || Array.isArray(state)) return [];
  const posts = (state as { posts?: unknown }).posts;
  if (!Array.isArray(posts)) return [];
  return posts.filter((post) => post && typeof post === "object") as PostSnap[];
}

export function parseStoredState(state: unknown) {
  if (typeof state === "string") {
    try {
      return JSON.parse(state) as unknown;
    } catch {
      return null;
    }
  }
  return state ?? null;
}

function asGrant(row: Record<string, unknown> | undefined): PostGrant {
  const periodValue = row?.["period"];
  const statusValue = row?.["status"];
  const period = PERIODS.includes(periodValue as Period) ? (periodValue as Period) : "day";
  const status = GRANT_STATUSES.includes(statusValue as GrantStatus)
    ? (statusValue as GrantStatus)
    : "active";
  return {
    status,
    period,
    createLimit: Number(row?.["create_limit"] ?? 1),
    editLimit: Number(row?.["edit_limit"] ?? 3),
  };
}

export class PostQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostQuotaError";
  }
}

async function lockGrant(db: Sql, userId: string): Promise<PostGrant> {
  await db`
    insert into member_post_grants (user_id)
    values (${userId}::uuid)
    on conflict (user_id) do nothing
  `;
  const rows = await db`
    select status, period, create_limit, edit_limit
    from member_post_grants
    where user_id = ${userId}::uuid
    for update
  `;
  return asGrant(rows[0] as Record<string, unknown> | undefined);
}

async function readLedger(db: Sql, userId: string): Promise<LedgerRow[]> {
  const rows = await db`
    select post_id, created_at, edit_count
    from member_post_ledger
    where user_id = ${userId}::uuid
  `;
  return rows.map((row) => ({
    postId: String(row["post_id"]),
    createdAt: new Date(row["created_at"] as string | Date),
    editCount: Number(row["edit_count"]) || 0,
  }));
}

export async function enforcePostQuota(
  db: Sql,
  userId: string,
  oldState: unknown,
  newState: unknown,
) {
  const grant = await lockGrant(db, userId);
  const ledger = await readLedger(db, userId);
  const plan = planPostWrites({
    grant,
    now: new Date(),
    oldPosts: postsFromState(oldState),
    newPosts: postsFromState(newState),
    ledger,
    hadStoredState: oldState != null,
  });
  if (!plan.ok) throw new PostQuotaError(plan.error || "새 글 한도를 넘었어요");
  for (const row of [...plan.backfill, ...plan.create]) {
    await db`
      insert into member_post_ledger (user_id, post_id, created_at, edit_count)
      values (${userId}::uuid, ${row.postId}, ${row.createdAt}, 0)
      on conflict (user_id, post_id) do nothing
    `;
  }
  for (const edit of plan.edits) {
    await db`
      update member_post_ledger
      set edit_count = ${edit.nextCount}
      where user_id = ${userId}::uuid and post_id = ${edit.postId}
    `;
  }
}

export async function readPostQuota(db: Sql, userId: string, state: unknown) {
  await enforcePostQuota(db, userId, state, state);
  const grant = await lockGrant(db, userId);
  const ledger = await readLedger(db, userId);
  const start = periodStart(grant.period, new Date()).getTime();
  const created = ledger.filter((row) => row.createdAt.getTime() >= start).length;
  const edits: Record<string, number> = {};
  for (const row of ledger) edits[row.postId] = row.editCount;
  return {
    status: grant.status,
    period: grant.period,
    createLimit: grant.createLimit,
    editLimit: grant.editLimit,
    created,
    remaining: Math.max(0, grant.createLimit - created),
    edits,
  };
}

export function parseGrantInput(body: {
  status?: unknown;
  period?: unknown;
  createLimit?: unknown;
  editLimit?: unknown;
}): { error: string; grant?: undefined } | { error?: undefined; grant: PostGrant } {
  const status = String(body.status || "");
  const period = String(body.period || "");
  const createLimit = Number(body.createLimit);
  const editLimit = Number(body.editLimit);
  if (!GRANT_STATUSES.includes(status as GrantStatus))
    return { error: "상태는 사용 또는 중지예요" };
  if (!PERIODS.includes(period as Period))
    return { error: "기간은 1일, 1주일, 1달, 1년 중 하나예요" };
  if (!Number.isInteger(createLimit) || createLimit < 0 || createLimit > 1000) {
    return { error: "생성 횟수는 0부터 1000까지 숫자예요" };
  }
  if (!Number.isInteger(editLimit) || editLimit < 0 || editLimit > 1000) {
    return { error: "수정 횟수는 0부터 1000까지 숫자예요" };
  }
  return {
    grant: { status: status as GrantStatus, period: period as Period, createLimit, editLimit },
  };
}

export async function updateMemberGrant(db: Sql, email: string, grant: PostGrant) {
  const users = await db`
    select id from users where email = ${email.trim().toLowerCase()} limit 1
  `;
  const user = users[0];
  if (!user) return null;
  const userId = String(user["id"]);
  await db`
    insert into member_post_grants (user_id, status, period, create_limit, edit_limit, updated_at)
    values (${userId}::uuid, ${grant.status}, ${grant.period}, ${grant.createLimit}, ${grant.editLimit}, now())
    on conflict (user_id) do update
      set status = excluded.status,
          period = excluded.period,
          create_limit = excluded.create_limit,
          edit_limit = excluded.edit_limit,
          updated_at = now()
  `;
  return { userId, ...grant };
}
