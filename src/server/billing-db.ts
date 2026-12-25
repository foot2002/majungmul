import type { getDb } from "./db";
import { catalogByCode, FREE_MEMBER_POSTS, PLANS, TOPUP, type PaidPlanCode } from "./billing-plans";
import type {
  BillingStore,
  Customer,
  Grant,
  Intent,
  IntentKind,
  IntentStatus,
  Payment,
  PaymentKind,
  PaymentStatus,
  Subscription,
  SubscriptionStatus,
  Topup,
} from "./billing-store";

type Sql = ReturnType<typeof getDb>;
type Row = Record<string, unknown>;

function dateOf(value: unknown) {
  return value ? new Date(value as string | Date) : null;
}

function intent(row: Row): Intent {
  return {
    id: String(row["id"]),
    userId: String(row["user_id"]),
    kind: String(row["kind"]) as IntentKind,
    planCode: row["plan_code"] === "basic" || row["plan_code"] === "pro" ? row["plan_code"] : null,
    amount: Number(row["amount"] || 0),
    status: String(row["status"]) as IntentStatus,
    createdAt: new Date(row["created_at"] as string | Date),
    expiresAt: new Date(row["expires_at"] as string | Date),
    result: null,
  };
}

function payment(row: Row): Payment {
  return {
    id: String(row["id"]),
    userId: String(row["user_id"]),
    subscriptionId: row["subscription_id"] ? String(row["subscription_id"]) : null,
    intentId: row["intent_id"] ? String(row["intent_id"]) : null,
    kind: String(row["kind"]) as PaymentKind,
    planCode: row["plan_code"] ? String(row["plan_code"]) : null,
    periodStart: dateOf(row["period_start"]),
    orderId: String(row["order_id"]),
    orderName: String(row["order_name"]),
    amount: Number(row["amount"] || 0),
    status: String(row["status"]) as PaymentStatus,
    paymentKey: String(row["payment_key"] || ""),
    receiptUrl: String(row["receipt_url"] || ""),
    failureCode: String(row["failure_code"] || ""),
    failureMessage: String(row["failure_message"] || ""),
    canceledAmount: Number(row["canceled_amount"] || 0),
    cancelReason: String(row["cancel_reason"] || ""),
    refundDetail: refundRecords(row["refund_detail"]),
    approvedAt: dateOf(row["approved_at"]),
    createdAt: new Date(row["created_at"] as string | Date),
  };
}

function refundRecords(value: unknown) {
  let parsed = value;
  if (typeof value === "string") {
    try { parsed = JSON.parse(value) as unknown; } catch { parsed = []; }
  }
  const rows = Array.isArray(parsed) ? parsed : [];
  return rows.map((item) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return {
      amount: Number(row["amount"] || 0),
      reason: String(row["reason"] || ""),
      remainingLabel: String(row["remainingLabel"] || ""),
      formula: String(row["formula"] || ""),
      at: String(row["at"] || ""),
    };
  }).filter((item) => item.amount > 0 || item.reason);
}

function subscription(row: Row): Subscription {
  const pending = row["pending_plan_code"];
  return {
    id: String(row["id"]),
    userId: String(row["user_id"]),
    planCode: String(row["plan_code"]) as PaidPlanCode,
    pendingPlanCode: pending === "basic" || pending === "pro" ? pending : null,
    status: String(row["status"]) as SubscriptionStatus,
    billingAnchorDay: Number(row["billing_anchor_day"]),
    currentPeriodStart: new Date(row["current_period_start"] as string | Date),
    currentPeriodEnd: new Date(row["current_period_end"] as string | Date),
    cancelAtPeriodEnd: Boolean(row["cancel_at_period_end"]),
    cancelReason: String(row["cancel_reason"] || ""),
    graceUntil: dateOf(row["grace_until"]),
    serviceGrantId: row["service_grant_id"] ? String(row["service_grant_id"]) : null,
  };
}

export async function readServicePrices(db: Sql) {
  const prices = { basic: PLANS.basic.amount, pro: PLANS.pro.amount, topup: TOPUP.amount };
  const rows = await db`select code, price from services where code in ('basic', 'pro', 'topup')`;
  for (const row of rows) {
    const code = String(row["code"] || "");
    const price = Number(row["price"]);
    if ((code === "basic" || code === "pro" || code === "topup") && Number.isInteger(price) && price >= 0) {
      prices[code] = price;
    }
  }
  return prices;
}

export async function ensureBillingServices(db: Sql) {
  const plan = catalogByCode("trial");
  if (!plan) return;
  await db`
    insert into services (name, description, status, period, create_limit, edit_limit, point_amount, code, point_period, monthly_post_limit, storage_label, make_priority)
    values (${plan.name}, '', 'active', ${plan.period}, ${plan.createLimit}, ${plan.editLimit}, ${plan.pointAmount}, 'trial', ${plan.pointPeriod}, ${plan.monthlyPosts}, ${plan.storageLabel}, ${plan.makePriority})
    on conflict (code) do nothing
  `;
  await ensureOncePaymentKinds(db);
  await alterSchema(db, "ALTER TABLE payments ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT ''");
  await alterSchema(db, "ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_detail JSONB NOT NULL DEFAULT '[]'::jsonb");
}

async function alterSchema(db: Sql, statement: string) {
  const unsafe = (db as Sql & { unsafe?: (query: string) => Promise<unknown> }).unsafe;
  if (typeof unsafe !== "function") return;
  try {
    await unsafe.call(db, statement);
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code || "") : "";
    const message = error instanceof Error ? error.message : String(error);
    if (code === "42501" || /must be owner/i.test(message)) return;
    throw error;
  }
}

async function ensureOncePaymentKinds(db: Sql) {
  let rows: Row[] = [];
  try {
    rows = await db`
      select c.conname, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      where t.relname in ('billing_intents', 'payments')
        and c.conname in ('billing_intents_kind_check', 'payments_kind_check')
    `;
  } catch {
    return;
  }
  const intentDef = String(rows.find((row) => row["conname"] === "billing_intents_kind_check")?.["def"] || "");
  const paymentDef = String(rows.find((row) => row["conname"] === "payments_kind_check")?.["def"] || "");
  if (!intentDef.includes("'once'")) {
    await alterSchema(db, "ALTER TABLE billing_intents DROP CONSTRAINT IF EXISTS billing_intents_kind_check");
    await alterSchema(db, "ALTER TABLE billing_intents ADD CONSTRAINT billing_intents_kind_check CHECK (kind IN ('subscribe','topup','card_change','once'))");
  }
  if (!paymentDef.includes("'once'")) {
    await alterSchema(db, "ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_kind_check");
    await alterSchema(db, "ALTER TABLE payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('subscribe','renew','upgrade','topup','once'))");
  }
}

export async function grantTrial(db: Sql, userId: string) {
  await ensureBillingServices(db);
  await db`
    insert into member_service_grants (user_id, service_id, status, period, create_limit, edit_limit, point_amount, point_period)
    select ${userId}::uuid, id, 'active', period, case when create_limit > 0 then create_limit else ${FREE_MEMBER_POSTS} end, edit_limit, point_amount, coalesce(point_period, period)
    from services where code = 'trial'
    on conflict (user_id, service_id) do update set
      status = case
        when exists (
          select 1 from member_service_grants paid
          join services plan on plan.id = paid.service_id
          where paid.user_id = member_service_grants.user_id
            and paid.status = 'active'
            and plan.code in ('basic', 'pro')
            and paid.create_limit > 0
        ) then member_service_grants.status
        else 'active'
      end,
      period = excluded.period,
      create_limit = excluded.create_limit,
      edit_limit = excluded.edit_limit,
      point_amount = excluded.point_amount,
      point_period = excluded.point_period
  `;
}

export async function ensureFreePlan(db: Sql, userId: string) {
  await grantTrial(db, userId);
  await db`
    insert into member_post_grants (user_id, status, period, create_limit, edit_limit)
    select ${userId}::uuid, status, period, create_limit, edit_limit
    from site_member_defaults
    where id = 1
    on conflict (user_id) do nothing
  `;
}

export function createPostgresBilling(db: Sql): BillingStore {
  return {
    async customer(userId) {
      const rows = await db`select * from billing_customers where user_id = ${userId}::uuid`;
      const row = rows[0] as Row | undefined;
      if (!row) return null;
      return {
        userId,
        customerKey: String(row["customer_key"]),
        billingKey: String(row["billing_key_enc"] || ""),
        cardCompany: String(row["card_company"] || ""),
        cardNumberMasked: String(row["card_number_masked"] || ""),
      };
    },
    async saveCustomer(customer: Customer) {
      await db`
        insert into billing_customers (user_id, customer_key, billing_key_enc, card_company, card_number_masked, updated_at)
        values (${customer.userId}::uuid, ${customer.customerKey}, ${customer.billingKey || null}, ${customer.cardCompany}, ${customer.cardNumberMasked}, now())
        on conflict (user_id) do update set
          billing_key_enc = excluded.billing_key_enc,
          card_company = excluded.card_company,
          card_number_masked = excluded.card_number_masked,
          updated_at = now()
      `;
    },
    async insertIntent(row) {
      await db`
        insert into billing_intents (id, user_id, kind, plan_code, amount, status, created_at, expires_at)
        values (${row.id}::uuid, ${row.userId}::uuid, ${row.kind}, ${row.planCode}, ${row.amount}, ${row.status}, ${row.createdAt}, ${row.expiresAt})
      `;
    },
    async intentsSince(userId, since) {
      const rows = await db`
        select count(*)::int as count from billing_intents
        where user_id = ${userId}::uuid and created_at >= ${since}
      `;
      return Number(rows[0]?.["count"] || 0);
    },
    async lockIntent(id, userId, now) {
      const locked = await db`
        update billing_intents set status = 'processing'
        where id = ${id}::uuid and user_id = ${userId}::uuid and status = 'pending' and expires_at > ${now}
        returning *
      `;
      if (locked[0]) return intent(locked[0] as Row);
      const rows = await db`select * from billing_intents where id = ${id}::uuid and user_id = ${userId}::uuid`;
      if (!rows[0]) return null;
      const current = intent(rows[0] as Row);
      if (current.status === "pending" && current.expiresAt <= now) {
        current.status = "expired";
        await db`update billing_intents set status = 'expired' where id = ${id}::uuid`;
      }
      return current;
    },
    async saveIntent(row) {
      await db`update billing_intents set status = ${row.status} where id = ${row.id}::uuid`;
    },
    async paymentByOrder(orderId) {
      const rows = await db`select * from payments where order_id = ${orderId}`;
      return rows[0] ? payment(rows[0] as Row) : null;
    },
    async paymentByPeriod(subscriptionId, periodStart) {
      const rows = await db`
        select * from payments
        where subscription_id = ${subscriptionId}::uuid and period_start = ${periodStart} and kind = 'renew'
      `;
      return rows[0] ? payment(rows[0] as Row) : null;
    },
    async savePayment(row) {
      await db`
        insert into payments (
          id, user_id, subscription_id, intent_id, kind, plan_code, period_start, order_id, order_name,
          amount, status, payment_key, receipt_url, failure_code, failure_message, canceled_amount, cancel_reason, refund_detail, approved_at, created_at
        ) values (
          ${row.id}::uuid, ${row.userId}::uuid, ${row.subscriptionId}::uuid, ${row.intentId}::uuid, ${row.kind}, ${row.planCode},
          ${row.periodStart}, ${row.orderId}, ${row.orderName}, ${row.amount}, ${row.status}, ${row.paymentKey || null},
          ${row.receiptUrl || null}, ${row.failureCode || null}, ${row.failureMessage || null}, ${row.canceledAmount}, ${row.cancelReason || ""}, ${db.json(row.refundDetail || [])}, ${row.approvedAt}, ${row.createdAt}
        )
        on conflict (id) do update set
          subscription_id = excluded.subscription_id,
          status = excluded.status,
          payment_key = excluded.payment_key,
          receipt_url = excluded.receipt_url,
          failure_code = excluded.failure_code,
          failure_message = excluded.failure_message,
          canceled_amount = excluded.canceled_amount,
          cancel_reason = excluded.cancel_reason,
          refund_detail = excluded.refund_detail,
          approved_at = excluded.approved_at
      `;
    },
    async liveSubscription(userId) {
      const rows = await db`
        select * from subscriptions
        where user_id = ${userId}::uuid and status in ('active','past_due','canceled')
        limit 1
      `;
      return rows[0] ? subscription(rows[0] as Row) : null;
    },
    async dueSubscriptions(now) {
      const rows = await db`
        select * from subscriptions
        where status in ('active','past_due','canceled') and current_period_end <= ${now}
      `;
      return rows.map((row) => subscription(row as Row));
    },
    async saveSubscription(row) {
      await db`
        insert into subscriptions (
          id, user_id, plan_code, pending_plan_code, status, billing_anchor_day, current_period_start,
          current_period_end, cancel_at_period_end, cancel_reason, grace_until, service_grant_id, updated_at
        ) values (
          ${row.id}::uuid, ${row.userId}::uuid, ${row.planCode}, ${row.pendingPlanCode}, ${row.status}, ${row.billingAnchorDay},
          ${row.currentPeriodStart}, ${row.currentPeriodEnd}, ${row.cancelAtPeriodEnd}, ${row.cancelReason}, ${row.graceUntil},
          ${row.serviceGrantId}::uuid, now()
        )
        on conflict (id) do update set
          plan_code = excluded.plan_code,
          pending_plan_code = excluded.pending_plan_code,
          status = excluded.status,
          current_period_start = excluded.current_period_start,
          current_period_end = excluded.current_period_end,
          cancel_at_period_end = excluded.cancel_at_period_end,
          cancel_reason = excluded.cancel_reason,
          grace_until = excluded.grace_until,
          service_grant_id = excluded.service_grant_id,
          updated_at = now()
      `;
    },
    async saveGrant(grant: Grant) {
      const services = await db`
        select id, period, create_limit, edit_limit, point_amount, point_period
        from services where code = ${grant.code} limit 1
      `;
      const service = services[0];
      const serviceId = service?.["id"];
      if (!serviceId) throw new Error("billing service missing");
      const period = String(service["period"] || grant.period);
      const createLimit = Number(service["create_limit"] ?? grant.createLimit);
      const editLimit = Number(service["edit_limit"] ?? 3);
      const pointAmount = Number(service["point_amount"] ?? grant.pointAmount);
      const pointPeriod = String(service["point_period"] || grant.pointPeriod);
      await db`
        insert into member_service_grants (id, user_id, service_id, status, period, create_limit, edit_limit, point_amount, point_period)
        values (${grant.id}::uuid, ${grant.userId}::uuid, ${serviceId}::uuid, ${grant.status}, ${period}, ${createLimit}, ${editLimit}, ${pointAmount}, ${pointPeriod})
        on conflict (user_id, service_id) do update set
          status = excluded.status,
          period = excluded.period,
          create_limit = excluded.create_limit,
          point_amount = excluded.point_amount,
          point_period = excluded.point_period
      `;
    },
    async grantByCode(userId, code) {
      const rows = await db`
        select g.id, g.user_id, g.status, g.period, g.create_limit, g.point_amount, g.point_period, s.code
        from member_service_grants g join services s on s.id = g.service_id
        where g.user_id = ${userId}::uuid and s.code = ${code}
        limit 1
      `;
      const row = rows[0] as Row | undefined;
      if (!row) return null;
      return {
        id: String(row["id"]),
        userId,
        code,
        status: String(row["status"]) === "inactive" ? "inactive" : "active",
        period: String(row["period"]),
        createLimit: Number(row["create_limit"] || 0),
        pointAmount: Number(row["point_amount"] || 0),
        pointPeriod: String(row["point_period"] || row["period"]),
      };
    },
    async saveTopup(topup: Topup) {
      await db`
        insert into member_point_topups (id, user_id, payment_id, points, remaining, created_at)
        values (${topup.id}::uuid, ${topup.userId}::uuid, ${topup.paymentId}::uuid, ${topup.points}, ${topup.remaining}, ${topup.createdAt})
        on conflict (payment_id) do update set remaining = excluded.remaining
      `;
    },
    async topupByPayment(paymentId) {
      const rows = await db`select * from member_point_topups where payment_id = ${paymentId}::uuid`;
      const row = rows[0] as Row | undefined;
      if (!row) return null;
      return {
        id: String(row["id"]),
        userId: String(row["user_id"]),
        paymentId,
        points: Number(row["points"]),
        remaining: Number(row["remaining"]),
        createdAt: new Date(row["created_at"] as string | Date),
      };
    },
    async topups(userId) {
      const rows = await db`
        select * from member_point_topups where user_id = ${userId}::uuid order by created_at
      `;
      return rows.map((row) => ({
        id: String(row["id"]),
        userId,
        paymentId: String(row["payment_id"]),
        points: Number(row["points"]),
        remaining: Number(row["remaining"]),
        createdAt: new Date(row["created_at"] as string | Date),
      }));
    },
    async paymentsFor(userId, limit) {
      const rows = await db`
        select * from payments where user_id = ${userId}::uuid order by created_at desc limit ${limit}
      `;
      return rows.map((row) => payment(row as Row));
    },
    async allPayments(limit) {
      const rows = await db`select * from payments order by created_at desc limit ${limit}`;
      return rows.map((row) => payment(row as Row));
    },
    async tryRenewLock() {
      const rows = await db`select pg_try_advisory_lock(87421301) as locked`;
      return Boolean(rows[0]?.["locked"]);
    },
    async releaseRenewLock() {
      await db`select pg_advisory_unlock(87421301)`;
    },
    async setBasePosts(userId, active) {
      await db`
        update member_post_grants
        set status = ${active ? "active" : "inactive"}, updated_at = now()
        where user_id = ${userId}::uuid
      `;
    },
  };
}
