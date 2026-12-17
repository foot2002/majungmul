import type { TransactionSql } from "postgres";
import { memberGrade, type MemberGrade } from "./auth";
import type { getDb } from "./db";
import { updateFreeLimit } from "./free-quota";
import {
  asGrant,
  parseGrantInput,
  periodStart,
  postLabel,
  postsFromState,
  type PostGrant,
  updateMemberGrant,
} from "./post-quota";
import { ensurePointSchema, parsePointAmount, readPointBalance } from "./points";

type Sql = ReturnType<typeof getDb> | TransactionSql;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return UUID_RE.test(value);
}

function storedState(state: unknown): unknown {
  if (typeof state === "string") {
    try {
      return JSON.parse(state) as unknown;
    } catch {
      return null;
    }
  }
  return state;
}

function shopNameOf(state: unknown) {
  const stored = storedState(state);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return "";
  const profile = (stored as { profile?: { name?: unknown } }).profile;
  return String(profile?.name || "").trim().slice(0, 80);
}

function countInPeriod(rows: { createdAt: Date }[], period: PostGrant["period"], now: Date) {
  const start = periodStart(period, now).getTime();
  return rows.filter((row) => row.createdAt.getTime() >= start).length;
}

export async function adminOverview(db: Sql) {
  const [members, posts, services, recent] = await Promise.all([
    db`select count(*)::int as count from users`,
    db`select count(*)::int as count from member_post_ledger`,
    db`select count(*)::int as count from services where status = 'active'`,
    db`
      select email, name, created_at
      from users
      order by created_at desc
      limit 5
    `,
  ]);
  return {
    members: Number(members[0]?.["count"] || 0),
    posts: Number(posts[0]?.["count"] || 0),
    services: Number(services[0]?.["count"] || 0),
    recent: recent.map((row) => ({
      email: String(row["email"]),
      name: String(row["name"] || ""),
      createdAt: new Date(row["created_at"] as string | Date).toISOString(),
    })),
  };
}

export async function listMembers(db: Sql, query: string) {
  const q = query.trim().slice(0, 80);
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const rows = await db`
    select u.id, u.email, u.name, u.grade, u.created_at, s.state,
           g.status, g.period, g.create_limit, g.edit_limit,
           (select count(*)::int from member_service_grants e
             where e.user_id = u.id and e.status = 'active') as service_count
    from users u
    left join member_post_grants g on g.user_id = u.id
    left join shop_state s on s.user_id = u.id
    where ${q} = '' or u.email ilike ${like} or u.name ilike ${like}
    order by u.created_at desc
    limit 100
  `;
  return rows.map((row) => ({
    id: String(row["id"]),
    email: String(row["email"]),
    name: String(row["name"] || ""),
    grade: memberGrade(row["grade"]),
    shopName: shopNameOf(row["state"]),
    createdAt: new Date(row["created_at"] as string | Date).toISOString(),
    grant: row["status"]
      ? asGrant(row as Record<string, unknown>)
      : null,
    serviceCount: Number(row["service_count"] || 0),
  }));
}

export async function memberDetail(db: Sql, userId: string) {
  if (!isUuid(userId)) return null;
  const users = await db`
    select u.id, u.email, u.name, u.grade, u.created_at, s.state,
           g.status, g.period, g.create_limit, g.edit_limit
    from users u
    left join member_post_grants g on g.user_id = u.id
    left join shop_state s on s.user_id = u.id
    where u.id = ${userId}::uuid
    limit 1
  `;
  const user = users[0];
  if (!user) return null;
  const now = new Date();
  const grant = asGrant((user["status"] ? user : undefined) as Record<string, unknown> | undefined);
  const baseRows = await db`
    select created_at from member_post_ledger
    where user_id = ${userId}::uuid and grant_source = 'base'
  `;
  const created = countInPeriod(
    baseRows.map((row) => ({ createdAt: new Date(row["created_at"] as string | Date) })),
    grant.period,
    now,
  );
  await ensurePointSchema(db);
  const pointBalance = await readPointBalance(db, userId);
  const pointsById = new Map(pointBalance.grants.map((item) => [item.id, item]));
  const entitlements = await db`
    select g.id, g.service_id, g.status, g.period, g.create_limit, g.edit_limit, g.point_amount, s.name
    from member_service_grants g
    join services s on s.id = g.service_id
    where g.user_id = ${userId}::uuid
    order by g.granted_at
  `;
  const services = await db`
    select id, name, status from services where status = 'active' order by name
  `;
  const entitlementViews = [];
  for (const row of entitlements) {
    const item = asGrant(row as Record<string, unknown>);
    const usedRows = await db`
      select created_at from member_post_ledger
      where service_grant_id = ${String(row["id"])}::uuid
    `;
    const used = countInPeriod(
      usedRows.map((entry) => ({ createdAt: new Date(entry["created_at"] as string | Date) })),
      item.period,
      now,
    );
    entitlementViews.push({
      id: String(row["id"]),
      serviceId: String(row["service_id"]),
      serviceName: String(row["name"]),
      ...item,
      created: used,
      remaining: Math.max(0, item.createLimit - used),
      pointAmount: Number(row["point_amount"] || 0),
      pointsRemaining: pointsById.get(String(row["id"]))?.remaining ?? 0,
      pointsCharged: pointsById.get(String(row["id"]))?.charged ?? 0,
    });
  }
  return {
    user: {
      id: String(user["id"]),
      email: String(user["email"]),
      name: String(user["name"] || ""),
      grade: memberGrade(user["grade"]),
      shopName: shopNameOf(user["state"]),
      createdAt: new Date(user["created_at"] as string | Date).toISOString(),
    },
    grant: {
      ...grant,
      created,
      remaining: Math.max(0, grant.createLimit - created),
    },
    entitlements: entitlementViews,
    points: pointBalance,
    services: services.map((row) => ({
      id: String(row["id"]),
      name: String(row["name"]),
      status: String(row["status"]),
    })),
  };
}

export async function saveMemberGrade(
  db: Sql,
  userId: string,
  grade: string,
): Promise<{ grade: MemberGrade } | { error: string } | null> {
  if (!isUuid(userId) || (grade !== "admin" && grade !== "member")) return null;
  const current = await db`select grade from users where id = ${userId}::uuid limit 1`;
  if (!current[0]) return null;
  if (grade === "member" && current[0]["grade"] === "admin") {
    const admins = await db`select count(*)::int as count from users where grade = 'admin'`;
    if (Number(admins[0]?.["count"] || 0) <= 1) {
      return { error: "마지막 관리자는 일반회원으로 바꿀 수 없어요" };
    }
  }
  const rows = await db`
    update users set grade = ${grade}
    where id = ${userId}::uuid
    returning grade
  `;
  const saved = rows[0];
  if (!saved) return null;
  return { grade: memberGrade(saved["grade"]) };
}

export async function saveMemberGrant(db: Sql, userId: string, grant: PostGrant) {
  if (!isUuid(userId)) return null;
  const rows = await db`select email from users where id = ${userId}::uuid limit 1`;
  const email = rows[0] ? String(rows[0]["email"]) : "";
  if (!email) return null;
  return updateMemberGrant(db, email, grant);
}

export async function listPosts(db: Sql, query: string) {
  const q = query.trim().slice(0, 80).toLowerCase();
  const rows = await db`
    select u.id as user_id, u.email, u.name, s.state
    from users u
    join shop_state s on s.user_id = u.id
    order by s.updated_at desc
    limit 200
  `;
  const ledger = await db`
    select user_id, post_id, created_at, edit_count, grant_source
    from member_post_ledger
  `;
  const byPost = new Map(
    ledger.map((row) => [
      `${row["user_id"]}:${row["post_id"]}`,
      {
        createdAt: new Date(row["created_at"] as string | Date).toISOString(),
        editCount: Number(row["edit_count"] || 0),
        source: String(row["grant_source"] || "base"),
      },
    ]),
  );
  const posts = [];
  for (const row of rows) {
    const state = storedState(row["state"]);
    const shopName = shopNameOf(state);
    for (const post of postsFromState(state).filter((item) => !item.example)) {
      const id = String(post.id);
      const known = byPost.get(`${row["user_id"]}:${id}`);
      const title = postLabel(post);
      const email = String(row["email"]);
      const name = String(row["name"] || "");
      if (
        q &&
        !email.toLowerCase().includes(q) &&
        !name.toLowerCase().includes(q) &&
        !shopName.toLowerCase().includes(q) &&
        !title.toLowerCase().includes(q)
      ) {
        continue;
      }
      posts.push({
        userId: String(row["user_id"]),
        email,
        name,
        shopName,
        postId: id,
        title,
        createdAt: known?.createdAt || (post.at ? new Date(Number(post.at)).toISOString() : ""),
        editCount: known?.editCount || 0,
        source: known?.source || "base",
      });
    }
  }
  posts.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return posts.slice(0, 200);
}

export async function deleteMemberPost(db: ReturnType<typeof getDb>, userId: string, postId: string) {
  if (!isUuid(userId) || !postId || postId.length > 80) return false;
  return db.begin(async (tx) => {
    const rows = await tx`
      select state from shop_state where user_id = ${userId}::uuid limit 1 for update
    `;
    const state = rows[0]?.["state"];
    if (state && typeof state === "object" && !Array.isArray(state)) {
      const posts = Array.isArray((state as { posts?: unknown }).posts)
        ? (state as { posts: unknown[] }).posts
        : [];
      const next = {
        ...(state as Record<string, unknown>),
        posts: posts.filter((post) => !post || typeof post !== "object" || String((post as { id?: unknown }).id) !== postId),
      };
      await tx`
        update shop_state
        set state = ${tx.json(next)}, updated_at = now()
        where user_id = ${userId}::uuid
      `;
    }
    await tx`
      delete from member_post_ledger
      where user_id = ${userId}::uuid and post_id = ${postId}
    `;
    return true;
  });
}

export async function readSettings(db: Sql) {
  const defaults = await db`select status, period, create_limit, edit_limit from site_member_defaults where id = 1`;
  const free = await db`select create_limit from free_use_policy where id = 1`;
  await ensurePointSchema(db);
  const services = await db`
    select id, name, description, status, period, create_limit, edit_limit, point_amount
    from services
    order by created_at desc
  `;
  return {
    defaults: asGrant(defaults[0] as Record<string, unknown> | undefined),
    freeLimit: Number(free[0]?.["create_limit"] ?? 10),
    services: services.map((row) => ({
      id: String(row["id"]),
      name: String(row["name"]),
      description: String(row["description"] || ""),
      ...asGrant(row as Record<string, unknown>),
      pointAmount: Number(row["point_amount"] || 0),
    })),
  };
}

export async function saveDefaults(db: Sql, grant: PostGrant) {
  await db`
    insert into site_member_defaults (id, status, period, create_limit, edit_limit, updated_at)
    values (1, ${grant.status}, ${grant.period}, ${grant.createLimit}, ${grant.editLimit}, now())
    on conflict (id) do update
      set status = excluded.status,
          period = excluded.period,
          create_limit = excluded.create_limit,
          edit_limit = excluded.edit_limit,
          updated_at = now()
  `;
  return grant;
}

export function parseServiceInput(body: {
  name?: unknown;
  description?: unknown;
  status?: unknown;
  period?: unknown;
  createLimit?: unknown;
  editLimit?: unknown;
  pointAmount?: unknown;
}) {
  const name = String(body.name || "").trim().slice(0, 60);
  const description = String(body.description || "").trim().slice(0, 300);
  if (!name) return { error: "서비스 이름이 필요해요" as const };
  const parsed = parseGrantInput({
    status: body.status,
    period: body.period,
    createLimit: body.createLimit ?? 0,
    editLimit: body.editLimit ?? 3,
  });
  if (!parsed.grant) return { error: parsed.error || "권한 값이 올바르지 않아요" };
  const pointAmount = parsePointAmount(body.pointAmount);
  if (pointAmount === null) return { error: "기간 안에 충전할 포인트를 확인해 주세요" };
  return { service: { name, description, ...parsed.grant, pointAmount } };
}

export async function saveService(
  db: Sql,
  id: string | null,
  service: { name: string; description: string; pointAmount: number } & PostGrant,
) {
  await ensurePointSchema(db);
  if (id) {
    if (!isUuid(id)) return null;
    const rows = await db`
      update services
      set name = ${service.name},
          description = ${service.description},
          status = ${service.status},
          period = ${service.period},
          create_limit = ${service.createLimit},
          edit_limit = ${service.editLimit},
          point_amount = ${service.pointAmount},
          updated_at = now()
      where id = ${id}::uuid
      returning id
    `;
    return rows[0] ? String(rows[0]["id"]) : null;
  }
  const rows = await db`
    insert into services (name, description, status, period, create_limit, edit_limit, point_amount)
    values (${service.name}, ${service.description}, ${service.status}, ${service.period}, ${service.createLimit}, ${service.editLimit}, ${service.pointAmount})
    returning id
  `;
  return rows[0] ? String(rows[0]["id"]) : null;
}

export async function deleteService(db: Sql, id: string) {
  if (!isUuid(id)) return false;
  try {
    const protectedRow = await db`select code from services where id = ${id}::uuid limit 1`;
    const code = String(protectedRow[0]?.["code"] || "");
    if (code === "basic" || code === "pro" || code === "trial") return false;
  } catch {
    /* code column arrives with deploy/rds/billing.sql */
  }
  const rows = await db`delete from services where id = ${id}::uuid returning id`;
  return Boolean(rows[0]);
}

export async function setEntitlement(db: Sql, userId: string, serviceId: string, active: boolean) {
  if (!isUuid(userId) || !isUuid(serviceId)) return null;
  await ensurePointSchema(db);
  const services = await db`
    select status, period, create_limit, edit_limit, point_amount
    from services
    where id = ${serviceId}::uuid
    limit 1
  `;
  const service = services[0];
  if (!service) return null;
  const users = await db`select id from users where id = ${userId}::uuid limit 1`;
  if (!users[0]) return null;
  const grant = asGrant(service as Record<string, unknown>);
  const pointAmount = Number(service["point_amount"] || 0);
  const status = active ? "active" : "inactive";
  const rows = await db`
    insert into member_service_grants (user_id, service_id, status, period, create_limit, edit_limit, point_amount, granted_at)
    values (${userId}::uuid, ${serviceId}::uuid, ${status}, ${grant.period}, ${grant.createLimit}, ${grant.editLimit}, ${pointAmount}, now())
    on conflict (user_id, service_id) do update
      set status = excluded.status,
          period = excluded.period,
          create_limit = excluded.create_limit,
          edit_limit = excluded.edit_limit,
          point_amount = excluded.point_amount,
          granted_at = now()
    returning id, status
  `;
  if (active && rows[0]) {
    const grantId = String(rows[0]["id"]);
    const start = periodStart(grant.period, new Date());
    await db`
      insert into member_point_cycles (user_id, service_grant_id, period_start, charged, spent)
      values (${userId}::uuid, ${grantId}::uuid, ${start}, ${pointAmount}, 0)
      on conflict (service_grant_id, period_start) do update
        set charged = excluded.charged,
            spent = 0,
            updated_at = now()
    `;
  }
  return rows[0] ? { id: String(rows[0]["id"]), status: String(rows[0]["status"]) } : null;
}

export async function saveFreeLimit(db: Sql, createLimit: number) {
  return updateFreeLimit(db as ReturnType<typeof getDb>, createLimit);
}
