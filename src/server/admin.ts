import { randomBytes, randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { hashPassword, memberGrade, type MemberGrade } from "./auth";
import { sendMail } from "./mail";
import type { getDb } from "./db";
import { updateFreeLimit } from "./free-quota";
import {
  asGrant,
  parseGrantInput,
  PERIODS,
  periodStart,
  postLabel,
  postsFromState,
  type PostGrant,
  updateMemberGrant,
} from "./post-quota";
import { defaultEndDay, kstDay, monthEndDay, parseGrantDates } from "./grant-dates";
import { parsePointAmount, readPointBalance } from "./points";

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

export async function listMembers(
  db: Sql,
  query: { q?: string; grade?: string; status?: string; serviceId?: string },
) {
  const q = String(query.q || "").trim().slice(0, 80);
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const grade = query.grade === "admin" || query.grade === "member" ? query.grade : "";
  const status = query.status === "active" || query.status === "blocked" ? query.status : "";
  const serviceId = query.serviceId && isUuid(query.serviceId) ? query.serviceId : "";
  const serviceFilter = serviceId
    ? db`and exists (
        select 1 from member_service_grants active_grant
        where active_grant.user_id = u.id
          and active_grant.status = 'active'
          and active_grant.service_id = ${serviceId}::uuid
      )`
    : db``;
  const rows = await db`
    select u.id, u.email, u.name, u.grade, u.created_at, s.state,
           (select coalesce(json_agg(json_build_object('name', sv.name, 'code', coalesce(sv.code, ''))), '[]'::json)
              from member_service_grants e
              join services sv on sv.id = e.service_id
             where e.user_id = u.id and e.status = 'active') as service_products
    from users u
    left join shop_state s on s.user_id = u.id
    where (${q} = '' or u.email ilike ${like} or u.name ilike ${like} or coalesce(s.state->'profile'->>'name', '') ilike ${like})
      and (${grade} = '' or u.grade = ${grade})
      and (${status} = '' or u.account_status = ${status})
      ${serviceFilter}
    order by u.created_at desc
    limit 100
  `;
  const services = await db`select id, name, code from services where status = 'active'`;
  return {
    members: rows.map((row) => ({
      id: String(row["id"]),
      email: String(row["email"]),
      name: String(row["name"] || ""),
      grade: memberGrade(row["grade"]),
      shopName: shopNameOf(row["state"]),
      createdAt: new Date(row["created_at"] as string | Date).toISOString(),
      services: serviceNames(row["service_products"]),
    })),
    services: services
      .map((row) => ({ id: String(row["id"]), name: String(row["name"]), code: String(row["code"] || "") }))
      .sort((left, right) => serviceRank(left.code) - serviceRank(right.code) || left.name.localeCompare(right.name, "ko"))
      .map(({ id, name }) => ({ id, name })),
  };
}

function serviceNames(value: unknown) {
  const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
  const rows = Array.isArray(parsed) ? parsed : [];
  return rows
    .map((row) => ({
      name: String((row as { name?: unknown }).name || ""),
      code: String((row as { code?: unknown }).code || ""),
    }))
    .filter((row) => row.name)
    .sort((left, right) => serviceRank(left.code) - serviceRank(right.code) || left.name.localeCompare(right.name, "ko"))
    .map((row) => row.name);
}

function serviceForPayment(payment: Record<string, unknown>, services: Record<string, unknown>[]) {
  const code = String(payment["plan_code"] || "");
  const kind = String(payment["kind"] || "");
  const name = String(payment["order_name"] || "");
  const rows = services.map((row) => ({ id: String(row["id"]), name: String(row["name"]), code: String(row["code"] || "") }));
  return rows.find((item) => code && item.code === code)
    || (kind === "topup" ? rows.find((item) => item.code === "topup") : undefined)
    || rows.find((item) => name && item.name === name);
}

export async function memberDetail(db: Sql, userId: string) {
  if (!isUuid(userId)) return null;
  const users = await db`
    select u.id, u.email, u.name, u.grade, u.account_status, u.created_at, s.state,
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
  const pointBalance = await readPointBalance(db, userId);
  const pointsById = new Map(pointBalance.grants.map((item) => [item.id, item]));
  const entitlements = await db`
    select g.id, g.service_id, g.status, g.period, g.create_limit, g.edit_limit, g.point_amount,
           g.starts_at, g.ends_at, g.granted_at, s.name, s.code
    from member_service_grants g
    join services s on s.id = g.service_id
    where g.user_id = ${userId}::uuid
    order by g.granted_at
  `;
  const services = await db`
    select id, name, status from services where status = 'active' order by name
  `;
  const entitlementViews: Array<ReturnType<typeof asGrant> & {
    id: string;
    serviceId: string;
    serviceName: string;
    created: number;
    remaining: number;
    pointAmount: number;
    code: string;
    pointsRemaining: number;
    pointsCharged: number;
    startsAt: string;
    endsAt: string;
  }> = [];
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
      code: String(row["code"] || ""),
      pointsRemaining: pointsById.get(String(row["id"]))?.remaining ?? 0,
      pointsCharged: pointsById.get(String(row["id"]))?.charged ?? 0,
      startsAt: row["starts_at"] ? new Date(row["starts_at"] as string | Date).toISOString() : "",
      endsAt: row["ends_at"] ? new Date(row["ends_at"] as string | Date).toISOString() : "",
    });
  }
  const paymentRows = await db`
    select id, kind, plan_code, order_name, amount, status, approved_at, created_at, period_start, period_end
    from payments
    where user_id = ${userId}::uuid
    order by created_at desc
  `;
  const catalog = await db`select id, name, code from services`;
  const topupRows = await db`
    select payment_id, points from member_point_topups where user_id = ${userId}::uuid
  `;
  const topupPoints = new Map(topupRows.map((row) => [String(row["payment_id"]), Number(row["points"] || 0)]));
  const payments = paymentRows.map((row) => {
    const service = serviceForPayment(row as Record<string, unknown>, catalog as Record<string, unknown>[]);
    const grant = service ? entitlementViews.find((item) => item.serviceId === service.id) : undefined;
    const kind = String(row["kind"] || "");
    const shorts = kind === "topup" ? (topupPoints.get(String(row["id"])) ?? grant?.pointAmount ?? 0) : (grant?.pointAmount ?? 0);
    const at = row["approved_at"] || row["created_at"];
    const startSource = row["period_start"] || grant?.startsAt || at;
    const startsOn = startSource ? kstDay(new Date(startSource as string | Date)) : kstDay(now);
    const code = grant?.code || "";
    const endsOn = row["period_end"]
      ? kstDay(new Date(row["period_end"] as string | Date))
      : grant?.endsAt
        ? kstDay(new Date(grant.endsAt))
        : code === "topup"
          ? monthEndDay(startsOn)
          : code === "basic" || code === "pro"
            ? defaultEndDay(startsOn, "month")
            : defaultEndDay(startsOn, grant?.period || "month");
    return {
      id: String(row["id"]),
      orderName: String(row["order_name"] || service?.name || ""),
      amount: Number(row["amount"] || 0),
      payStatus: String(row["status"] || ""),
      at: at ? new Date(at as string | Date).toISOString() : "",
      serviceId: service?.id || "",
      grantId: grant?.id || "",
      grantStatus: grant?.status === "active" ? "active" as const : "inactive" as const,
      period: grant?.period || "month",
      startsOn,
      endsOn,
      createLimit: grant?.createLimit ?? 0,
      pointAmount: shorts,
    };
  });
  return {
    user: {
      id: String(user["id"]),
      email: String(user["email"]),
      name: String(user["name"] || ""),
      grade: memberGrade(user["grade"]),
      accountStatus: user["account_status"] === "blocked" ? "blocked" as const : "active" as const,
      shopName: shopNameOf(user["state"]),
      createdAt: new Date(user["created_at"] as string | Date).toISOString(),
    },
    grant: {
      ...grant,
      created,
      remaining: Math.max(0, grant.createLimit - created),
    },
    entitlements: entitlementViews,
    payments,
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

export async function saveMemberAccountStatus(
  db: Sql,
  userId: string,
  status: string,
  actorId: string,
): Promise<{ accountStatus: "active" | "blocked" } | { error: string } | null> {
  if (!isUuid(userId) || (status !== "active" && status !== "blocked")) return null;
  if (status === "blocked" && userId === actorId) {
    return { error: "지금 로그인한 관리자 계정은 막을 수 없어요" };
  }
  const rows = await db`
    update users set account_status = ${status}
    where id = ${userId}::uuid
    returning account_status
  `;
  if (!rows[0]) return null;
  if (status === "blocked") await db`delete from sessions where user_id = ${userId}::uuid`;
  return { accountStatus: rows[0]["account_status"] === "blocked" ? "blocked" : "active" };
}

const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function temporaryPassword() {
  const bytes = randomBytes(12);
  return [...bytes].map((byte) => TEMP_PASSWORD_ALPHABET[byte % TEMP_PASSWORD_ALPHABET.length]).join("");
}

export async function resetMemberPassword(db: Sql, userId: string) {
  if (!isUuid(userId)) return { ok: false as const, error: "회원을 찾지 못했어요" };
  const rows = await db`select id, email, name from users where id = ${userId}::uuid limit 1`;
  const user = rows[0];
  if (!user) return { ok: false as const, error: "회원을 찾지 못했어요" };
  const email = String(user["email"] || "");
  const name = String(user["name"] || "").trim();
  const password = temporaryPassword();
  await db`update users set password_hash = ${hashPassword(password)} where id = ${userId}::uuid`;
  await db`delete from sessions where user_id = ${userId}::uuid`;
  let mailed = false;
  try {
    const sent = await sendMail({
      to: email,
      subject: "마중물ON 임시 비밀번호",
      text: [
        `${name || "사장님"}, 비밀번호를 초기화했어요.`,
        "",
        `임시 비밀번호: ${password}`,
        "",
        "이 비밀번호로 로그인한 뒤, 계정 설정에서 새 비밀번호로 바꿔 주세요.",
      ].join("\n"),
    });
    mailed = sent.ok;
    if (!sent.ok) console.error("[password reset mail]", sent.error);
  } catch (error) {
    console.error("[password reset mail]", error instanceof Error ? error.message : String(error));
  }
  return { ok: true as const, password, mailed };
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
  const services = await db`
    select id, name, description, status, period, create_limit, edit_limit, point_amount, price, code,
           monthly_post_limit, storage_label, make_priority
    from services
    order by created_at desc
  `;
  return {
    defaults: asGrant(defaults[0] as Record<string, unknown> | undefined),
    freeLimit: Number(free[0]?.["create_limit"] ?? 10),
    services: services.map((row) => ({
      id: String(row["id"]),
      code: row["code"] ? String(row["code"]) : "",
      name: String(row["name"]),
      description: String(row["description"] || ""),
      ...asGrant(row as Record<string, unknown>),
      pointAmount: Number(row["point_amount"] || 0),
      price: Number(row["price"] || 0),
      monthlyPostLimit: Number(row["monthly_post_limit"] || 0),
      storageLabel: storageLabelOf(row["storage_label"]),
      makePriority: row["make_priority"] === "first" ? "first" as const : "normal" as const,
    })).sort((left, right) => serviceRank(left.code) - serviceRank(right.code) || left.name.localeCompare(right.name, "ko")),
  };
}

const SERVICE_ORDER = ["trial", "basic", "pro", "topup"];

function serviceRank(code: string) {
  const index = SERVICE_ORDER.indexOf(code);
  return index < 0 ? SERVICE_ORDER.length : index;
}

const STORAGE_LABELS = ["7일", "1GB", "5GB"] as const;

function storageLabelOf(value: unknown) {
  const label = String(value || "");
  return STORAGE_LABELS.includes(label as (typeof STORAGE_LABELS)[number]) ? label as (typeof STORAGE_LABELS)[number] : "1GB";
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
  monthlyPostLimit?: unknown;
  storageLabel?: unknown;
  makePriority?: unknown;
  price?: unknown;
}) {
  const name = String(body.name || "").trim().slice(0, 60);
  const description = String(body.description || "").trim().slice(0, 300);
  if (!name) return { error: "서비스 이름이 필요해요" as const };
  const parsed = parseGrantInput({
    status: body.status,
    period: "day",
    createLimit: body.createLimit ?? 0,
    editLimit: body.editLimit ?? 3,
  });
  if (!parsed.grant) return { error: parsed.error || "권한 값이 올바르지 않아요" };
  if (parsed.grant.period === "none") return { error: "서비스 기간은 1일, 1주일, 1달, 1년 중 하나예요" };
  const pointAmount = parsePointAmount(body.pointAmount);
  if (pointAmount === null) return { error: "쇼츠 제한을 확인해 주세요" };
  const monthlyPostLimit = Number(body.monthlyPostLimit);
  if (!Number.isInteger(monthlyPostLimit) || monthlyPostLimit < 0 || monthlyPostLimit > 1000) {
    return { error: "한 달 글 제한을 확인해 주세요" };
  }
  const storageLabel = storageLabelOf(body.storageLabel);
  if (!STORAGE_LABELS.includes(storageLabel)) return { error: "사진·영상 보관을 골라 주세요" };
  const makePriority = body.makePriority === "first" ? "first" as const : "normal" as const;
  const price = Number(body.price);
  if (!Number.isInteger(price) || price < 0 || price > 10_000_000) {
    return { error: "금액은 0원부터 1000만 원까지예요" };
  }
  return { service: { name, description, ...parsed.grant, pointAmount, monthlyPostLimit, storageLabel, makePriority, price } };
}

export async function saveService(
  db: Sql,
  id: string | null,
  service: { name: string; description: string; pointAmount: number; monthlyPostLimit: number; storageLabel: string; makePriority: "normal" | "first"; price: number } & PostGrant,
) {
  if (id) {
    if (!isUuid(id)) return null;
    const rows = await db`
      update services
      set name = ${service.name},
          description = ${service.description},
          status = ${service.status},
          create_limit = ${service.createLimit},
          edit_limit = ${service.editLimit},
          point_amount = ${service.pointAmount},
          monthly_post_limit = ${service.monthlyPostLimit},
          storage_label = ${service.storageLabel},
          make_priority = ${service.makePriority},
          price = ${service.price},
          updated_at = now()
      where id = ${id}::uuid
      returning id
    `;
    return rows[0] ? String(rows[0]["id"]) : null;
  }
  const rows = await db`
    insert into services (name, description, status, period, create_limit, edit_limit, point_amount, point_period, monthly_post_limit, storage_label, make_priority, price)
    values (${service.name}, ${service.description}, ${service.status}, ${service.period}, ${service.createLimit}, ${service.editLimit}, ${service.pointAmount}, 'month', ${service.monthlyPostLimit}, ${service.storageLabel}, ${service.makePriority}, ${service.price})
    returning id
  `;
  return rows[0] ? String(rows[0]["id"]) : null;
}

export async function deleteService(db: Sql, id: string) {
  if (!isUuid(id)) return { ok: false as const, error: "서비스를 지우지 못했어요" };
  const rows = await db`select code from services where id = ${id}::uuid limit 1`;
  if (!rows[0]) return { ok: false as const, error: "서비스를 지우지 못했어요" };
  if (String(rows[0]["code"] || "") === "trial") {
    return { ok: false as const, error: "체험은 기본 서비스라 지울 수 없어요." };
  }
  const removed = await db`delete from services where id = ${id}::uuid returning id`;
  return removed[0]
    ? { ok: true as const }
    : { ok: false as const, error: "서비스를 지우지 못했어요" };
}

export async function setEntitlement(db: Sql, userId: string, serviceId: string, active: boolean) {
  if (!isUuid(userId) || !isUuid(serviceId)) return null;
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

export async function registerManualPayment(
  db: ReturnType<typeof getDb>,
  input: { userId: string; serviceId: string; amount: number },
) {
  if (!isUuid(input.userId) || !isUuid(input.serviceId)) {
    return { ok: false as const, error: "회원과 상품을 골라 주세요" };
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 10_000_000) {
    return { ok: false as const, error: "결제 금액은 1원부터 1000만 원까지예요" };
  }
  const users = await db`select id from users where id = ${input.userId}::uuid limit 1`;
  if (!users[0]) return { ok: false as const, error: "회원을 찾지 못했어요" };
  const services = await db`
    select id, name, code, point_amount, status
    from services
    where id = ${input.serviceId}::uuid
    limit 1
  `;
  const service = services[0];
  if (!service || String(service["status"]) !== "active") {
    return { ok: false as const, error: "사용 중인 상품을 골라 주세요" };
  }
  const code = String(service["code"] || "");
  if (code === "trial") return { ok: false as const, error: "체험은 결제 없이 기본으로 적용돼요" };
  const kind = code === "topup" ? "topup" : "subscribe";
  const planCode = code === "basic" || code === "pro" ? code : null;
  const points = Number(service["point_amount"] || 0);
  const paymentId = randomUUID();
  try {
    await db.begin(async (tx) => {
      await tx`
        insert into payments (
          id, user_id, kind, plan_code, order_id, order_name, amount, status, approved_at, created_at
        ) values (
          ${paymentId}::uuid, ${input.userId}::uuid, ${kind}, ${planCode}, ${`manual-${paymentId}`},
          ${String(service["name"])}, ${input.amount}, 'done', now(), now()
        )
      `;
      const granted = await setEntitlement(tx, input.userId, input.serviceId, true);
      if (!granted) throw new Error("grant failed");
      if (code === "basic" || code === "pro") {
        const pause = code === "basic" ? ["trial", "pro"] : ["trial", "basic"];
        await tx`
          update member_service_grants g
          set status = 'inactive'
          from services s
          where g.service_id = s.id
            and g.user_id = ${input.userId}::uuid
            and s.code in ${tx(pause)}
        `;
      }
      if (code === "topup" && points > 0) {
        await tx`
          insert into member_point_topups (user_id, payment_id, points, remaining)
          values (${input.userId}::uuid, ${paymentId}::uuid, ${points}, ${points})
        `;
      }
    });
  } catch (error) {
    console.error("[manual payment]", error instanceof Error ? error.message : String(error));
    return { ok: false as const, error: "결제 내역을 등록하지 못했어요" };
  }
  return { ok: true as const };
}

export async function updateMemberPaymentGrant(
  db: Sql,
  userId: string,
  paymentId: string,
  input: { status?: unknown; createLimit?: unknown; pointAmount?: unknown; startsOn?: unknown; endsOn?: unknown },
) {
  if (!isUuid(userId) || !isUuid(paymentId)) return { ok: false as const, error: "결제 내역을 찾지 못했어요" };
  const status = input.status === "active" || input.status === "inactive" ? input.status : "";
  const dates = parseGrantDates(input.startsOn, input.endsOn);
  const createLimit = Number(input.createLimit);
  const pointAmount = Number(input.pointAmount);
  if (!status) return { ok: false as const, error: "상태를 확인해 주세요" };
  if ("error" in dates) return { ok: false as const, error: dates.error };
  if (!Number.isInteger(createLimit) || createLimit < 0 || createLimit > 1000) {
    return { ok: false as const, error: "글 횟수는 0부터 1000까지예요" };
  }
  if (!Number.isInteger(pointAmount) || pointAmount < 0 || pointAmount > 1000) {
    return { ok: false as const, error: "쇼츠 횟수는 0부터 1000까지예요" };
  }
  const payments = await db`
    select id, kind, plan_code, order_name
    from payments
    where id = ${paymentId}::uuid and user_id = ${userId}::uuid
    limit 1
  `;
  const payment = payments[0];
  if (!payment) return { ok: false as const, error: "결제 내역을 찾지 못했어요" };
  const catalog = await db`select id, name, code, period from services`;
  const service = serviceForPayment(payment as Record<string, unknown>, catalog as Record<string, unknown>[]);
  if (!service) return { ok: false as const, error: "이 결제에 연결된 상품을 찾지 못했어요" };
  const servicePeriod = catalog.find((row) => String(row["id"]) === service.id)?.["period"];
  const period = PERIODS.includes(servicePeriod as (typeof PERIODS)[number]) ? servicePeriod as (typeof PERIODS)[number] : "month";
  const rows = await db`
    insert into member_service_grants (
      user_id, service_id, status, period, create_limit, edit_limit, point_amount, point_period, granted_at, starts_at, ends_at
    ) values (
      ${userId}::uuid, ${service.id}::uuid, ${status}, ${period}, ${createLimit}, 3, ${pointAmount}, ${period}, now(), ${dates.start}, ${dates.end}
    )
    on conflict (user_id, service_id) do update
      set status = excluded.status,
          create_limit = excluded.create_limit,
          point_amount = excluded.point_amount,
          starts_at = excluded.starts_at,
          ends_at = excluded.ends_at
    returning id
  `;
  const grantId = rows[0] ? String(rows[0]["id"]) : "";
  if (!grantId) return { ok: false as const, error: "결제 내역을 저장하지 못했어요" };
  await db`
    update payments
    set period_start = ${dates.start}, period_end = ${dates.end}
    where id = ${paymentId}::uuid and user_id = ${userId}::uuid
  `;
  if (status === "active" && (service.code === "basic" || service.code === "pro")) {
    const pause = service.code === "basic" ? ["trial", "pro"] : ["trial", "basic"];
    await db`
      update member_service_grants g
      set status = 'inactive'
      from services s
      where g.service_id = s.id
        and g.user_id = ${userId}::uuid
        and s.code in ${db(pause)}
    `;
  }
  if (service.code === "topup") {
    if (pointAmount > 0) {
      await db`
        insert into member_point_topups (user_id, payment_id, points, remaining)
        values (${userId}::uuid, ${paymentId}::uuid, ${pointAmount}, ${pointAmount})
        on conflict (payment_id) do update
          set points = excluded.points,
              remaining = excluded.remaining
      `;
    } else {
      await db`update member_point_topups set points = 0, remaining = 0 where payment_id = ${paymentId}::uuid`;
    }
  } else if (status === "active") {
    const start = periodStart(period, new Date());
    await db`
      insert into member_point_cycles (user_id, service_grant_id, period_start, charged, spent)
      values (${userId}::uuid, ${grantId}::uuid, ${start}, ${pointAmount}, 0)
      on conflict (service_grant_id, period_start) do update
        set charged = excluded.charged,
            updated_at = now()
    `;
  }
  return { ok: true as const };
}

export async function saveFreeLimit(db: Sql, createLimit: number) {
  return updateFreeLimit(db as ReturnType<typeof getDb>, createLimit);
}
