import { timingSafeEqual } from "node:crypto";
import { getUserFromRequest, isAdminGrade, json, type AuthUser } from "./auth";
import { createPostgresBilling, ensureBillingServices, readServicePrices } from "./billing-db";
import {
  cancelSubscription,
  changePlan,
  confirmBilling,
  createBillingIntent,
  refundBillingPayment,
  renewDue,
  resumeSubscription,
  topupWithCard,
  type BillingUser,
} from "./billing-flow";
import { FREE_MEMBER_POSTS, PLANS, TRIAL, won, type PaidPlanCode } from "./billing-plans";
import { registerManualPayment } from "./admin";
import { getDb, hasDatabaseUrl } from "./db";
import { SHORTS_POINT_COST, readPointBalance } from "./points";
import { periodStart } from "./post-quota";
import { createPortOne, portOneReady } from "./portone";
import { readRefundQuote } from "./refund-quote";

function asUser(user: AuthUser): BillingUser {
  return { id: user.id, email: user.email, name: user.name || "" };
}

async function ready() {
  if (!hasDatabaseUrl()) return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
  const db = getDb();
  await ensureBillingServices(db);
  return {
    db,
    deps: {
      store: createPostgresBilling(db),
      portone: createPortOne({
        apiSecret: process.env["PORTONE_API_SECRET"]?.trim() || "",
        storeId: process.env["PORTONE_STORE_ID"]?.trim() || "",
        channelKey: process.env["PORTONE_CHANNEL_KEY"]?.trim() || "",
      }),
      priceOf: async (code: "basic" | "pro" | "topup") => (await readServicePrices(db))[code],
    },
  };
}

export async function billingCatalog() {
  if (!hasDatabaseUrl()) return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
  const db = getDb();
  await ensureBillingServices(db);
  return json({ ok: true, prices: await readServicePrices(db) });
}

async function member(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
  const context = await ready();
  if (context instanceof Response) return context;
  return { ...context, user };
}

function reply(result: { ok: boolean; status?: unknown; message?: string }) {
  const status = result.ok ? 200 : typeof result.status === "number" ? result.status : 400;
  if (!result.ok && result.message) return json({ ...result, error: result.message }, { status });
  return json(result, { status });
}

export async function billingMe(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
  if (!hasDatabaseUrl()) return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
  const db = getDb();
  await ensureBillingServices(db);
  const context = {
    db,
    user,
    deps: {
      store: createPostgresBilling(db),
      portone: createPortOne({
        apiSecret: process.env["PORTONE_API_SECRET"]?.trim() || "",
        storeId: process.env["PORTONE_STORE_ID"]?.trim() || "",
        channelKey: process.env["PORTONE_CHANNEL_KEY"]?.trim() || "",
      }),
      priceOf: async (code: "basic" | "pro" | "topup") => (await readServicePrices(db))[code],
    },
  };
  const live = await context.deps.store.liveSubscription(context.user.id);
  const receipt = new URL(request.url).searchParams.get("receipt")?.trim() || "";
  let nextBillingAt = live?.currentPeriodEnd.toISOString() || null;
  if (receipt) {
    const rows = await db`
      select s.current_period_end
      from payments p
      join subscriptions s on s.id = p.subscription_id
      where p.user_id = ${context.user.id}::uuid
        and p.receipt_url = ${receipt}
      order by p.created_at desc
      limit 1
    `;
    const end = rows[0]?.["current_period_end"];
    if (end) nextBillingAt = new Date(end as string | Date).toISOString();
  }
  const customer = await context.deps.store.customer(context.user.id);
  const payments = await context.deps.store.paymentsFor(context.user.id, 12);
  const points = await readPointBalance(context.db, context.user.id, new Date(), false);
  const now = new Date();
  const today = periodStart("day", now);
  const month = periodStart("month", now);
  const counts = await context.db`
    select
      count(*) filter (where created_at >= ${today})::int as today,
      count(*) filter (where created_at >= ${month})::int as month
    from member_post_ledger
    where user_id = ${context.user.id}::uuid
  `;
  const plan = live ? PLANS[live.planCode] : null;
  const trial = points.grants.find((grant) => grant.code === "trial" && grant.status === "active");
  const cycle = points.grants.find((grant) => grant.status === "active" && grant.pointAmount > 0);
  const shortsGrant = plan ? cycle : trial || cycle;
  const shortsLimit = plan
    ? plan.shortsPerMonth
    : Math.floor((shortsGrant?.pointAmount || TRIAL.pointAmount) / SHORTS_POINT_COST);
  const shortsLeft = Math.floor((shortsGrant?.remaining || 0) / SHORTS_POINT_COST);
  const postGrant = await context.db`
    select period, create_limit from member_post_grants where user_id = ${context.user.id}::uuid
  `;
  const rawPeriod = String(postGrant[0]?.["period"] || "year");
  const storedPeriod = rawPeriod === "day" || rawPeriod === "week" || rawPeriod === "month" || rawPeriod === "year" || rawPeriod === "none" ? rawPeriod : "year";
  const storedLimit = Number(postGrant[0]?.["create_limit"] ?? FREE_MEMBER_POSTS);
  const freeTotal = !plan && (storedLimit >= 1000 || storedLimit === FREE_MEMBER_POSTS);
  const postsLimit = freeTotal ? FREE_MEMBER_POSTS : storedLimit;
  const postsPeriod = freeTotal ? "total" : storedPeriod;
  const postsStart = periodStart(storedPeriod, now);
  const postUse = freeTotal
    ? await context.db`
        select count(*)::int as used
        from member_post_ledger
        where user_id = ${context.user.id}::uuid
      `
    : await context.db`
        select count(*)::int as used
        from member_post_ledger
        where user_id = ${context.user.id}::uuid and created_at >= ${postsStart}
      `;
  return json({
    ok: true,
    nextBillingAt,
    plan: live
      ? {
          code: live.planCode,
          name: PLANS[live.planCode].name,
          amount: (await readServicePrices(db))[live.planCode],
          status: live.status,
          nextBillingAt: nextBillingAt || live.currentPeriodEnd.toISOString(),
          cancelAtPeriodEnd: live.cancelAtPeriodEnd,
          pendingPlanCode: live.pendingPlanCode,
          dailyLimit: PLANS[live.planCode].createLimit,
          payMode: live.cancelReason === "once" ? "once" : "auto",
        }
      : null,
    card: customer?.cardNumberMasked
      ? { company: customer.cardCompany, number: customer.cardNumberMasked }
      : null,
    usage: {
      today: Number(counts[0]?.["today"] || 0),
      dailyLimit: plan?.createLimit ?? 0,
      month: Number(counts[0]?.["month"] || 0),
      postsUsed: Number(postUse[0]?.["used"] || 0),
      postsLimit,
      postsPeriod,
      shortsRemaining: shortsLeft,
      shortsLimit,
      topupShorts: Math.floor((points.topupRemaining || 0) / SHORTS_POINT_COST),
    },
    payments: payments.map((item) => ({
      id: item.id,
      at: (item.approvedAt || item.createdAt).toISOString(),
      name: item.orderName,
      amount: item.amount,
      amountLabel: won(item.amount),
      status: item.status,
      receiptUrl: item.receiptUrl,
    })),
  });
}

export async function billingIntent(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  if (!portOneReady()) {
    return json({ ok: false, message: "결제 설정이 아직 없어요" }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as { kind?: string; plan?: string; amount?: number };
  return reply(await createBillingIntent(context.deps, asUser(context.user), body));
}

export async function billingConfirm(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  if (!portOneReady()) {
    return json({ ok: false, message: "결제 설정이 아직 없어요" }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    intentId?: string;
    customerKey?: string;
    billingKey?: string;
    paymentId?: string;
    amount?: number;
  };
  const result = await confirmBilling(context.deps, asUser(context.user), body);
  if (!result || typeof result !== "object" || !("ok" in result)) {
    return json({ ok: false, message: "결제 결과를 확인하지 못했어요" }, { status: 500 });
  }
  return reply(result as { ok: boolean; status?: unknown; message?: string });
}

export async function billingTopup(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  if (!portOneReady()) {
    return json({ ok: false, message: "결제 설정이 아직 없어요" }, { status: 503 });
  }
  return reply(await topupWithCard(context.deps, asUser(context.user)));
}

export async function billingChange(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  if (!portOneReady()) {
    return json({ ok: false, message: "결제 설정이 아직 없어요" }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as { plan?: string };
  return reply(await changePlan(context.deps, asUser(context.user), String(body.plan || "")));
}

export async function billingCancel(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  const body = (await request.json().catch(() => ({}))) as { reason?: string };
  return reply(await cancelSubscription(context.deps, asUser(context.user), String(body.reason || "")));
}

export async function billingResume(request: Request) {
  const context = await member(request);
  if (context instanceof Response) return context;
  return reply(await resumeSubscription(context.deps, asUser(context.user)));
}

export async function billingRenew(request: Request) {
  const expected = process.env["BILLING_CRON_SECRET"]?.trim() || "";
  const given = request.headers.get("x-cron-secret") || "";
  const left = Buffer.from(expected);
  const right = Buffer.from(given);
  if (!expected || left.length !== right.length || !timingSafeEqual(left, right)) {
    return json({ ok: false, error: "not found" }, { status: 404 });
  }
  const context = await ready();
  if (context instanceof Response) return context;
  const result = await renewDue(context.deps, async (id) => {
    const rows = await context.db`select id, email, name from users where id = ${id}::uuid`;
    const row = rows[0];
    if (!row) return null;
    return { id: String(row["id"]), email: String(row["email"]), name: String(row["name"] || "") };
  });
  return json(result);
}

export async function adminPayments(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
  if (!isAdminGrade(user.grade)) return json({ ok: false, error: "관리자만 볼 수 있어요" }, { status: 403 });
  const context = await ready();
  if (context instanceof Response) return context;
  if (request.method === "GET") {
    const paymentId = new URL(request.url).searchParams.get("paymentId") || "";
    if (paymentId) {
      const payments = await context.deps.store.allPayments(500);
      const payment = payments.find((item) => item.id === paymentId);
      if (!payment || !payment.paymentKey) return json({ ok: false, error: "결제를 찾지 못했어요." }, { status: 404 });
      if (new URL(request.url).searchParams.get("history") === "1") {
        const stored = payment.refundDetail || [];
        if (stored.length) return json({ ok: true, refund: { canceledAmount: payment.canceledAmount, records: stored } });
        const looked = await context.deps.portone.findOrder(payment.paymentKey);
        const records = looked.ok
          ? looked.data.cancellations.map((item) => ({
              amount: item.amount || payment.canceledAmount,
              reason: item.reason || payment.cancelReason || "",
              remainingLabel: "",
              formula: "",
              at: item.cancelledAt,
            }))
          : [];
        if (!records.length && payment.canceledAmount > 0) {
          records.push({
            amount: payment.canceledAmount,
            reason: payment.cancelReason || "",
            remainingLabel: "",
            formula: "",
            at: "",
          });
        }
        return json({ ok: true, refund: { canceledAmount: payment.canceledAmount, records } });
      }
      const quote = await readRefundQuote(context.db, context.deps.store, payment);
      return json({ ok: true, quote });
    }
    const payments = await context.deps.store.allPayments(100);
    const users = await context.db`select id, email, name from users`;
    const names = new Map(users.map((row) => [String(row["id"]), `${row["name"] || ""} ${row["email"] || ""}`.trim()]));
    return json({
      ok: true,
      payments: payments.map((item) => ({
        id: item.id,
        user: names.get(item.userId) || item.userId,
        kind: item.kind,
        orderName: item.orderName,
        amount: item.amount,
        status: item.status,
        at: (item.approvedAt || item.createdAt).toISOString(),
        receiptUrl: item.receiptUrl,
        refundable: Boolean(item.paymentKey),
        canceledAmount: item.canceledAmount,
        cancelReason: item.cancelReason,
      })),
    });
  }
  const body = (await request.json().catch(() => ({}))) as {
    paymentId?: string;
    userId?: string;
    serviceId?: string;
    amount?: number;
    cancelAmount?: number;
    cancelReason?: string;
  };
  if (body.userId || body.serviceId) {
    const saved = await registerManualPayment(context.db, {
      userId: String(body.userId || ""),
      serviceId: String(body.serviceId || ""),
      amount: Number(body.amount),
    });
    if (!saved.ok) return json({ ok: false, error: saved.error }, { status: 400 });
    return json({ ok: true });
  }
  if (!portOneReady()) {
    return json({ ok: false, error: "결제 설정이 아직 없어요", message: "결제 설정이 아직 없어요" }, { status: 503 });
  }
  try {
    const payments = await context.deps.store.allPayments(500);
    const payment = payments.find((item) => item.id === String(body.paymentId || ""));
    const quote = payment ? await readRefundQuote(context.db, context.deps.store, payment) : null;
    return reply(
      await refundBillingPayment(context.deps, String(body.paymentId || ""), {
        cancelReason: String(body.cancelReason || "관리자 환불"),
        ...(body.cancelAmount ? { cancelAmount: Number(body.cancelAmount) } : {}),
        ...(quote ? { detail: { remainingLabel: quote.remainingLabel, formula: quote.formula } } : {}),
      }),
    );
  } catch (reason) {
    const message = reason instanceof Error && reason.message ? reason.message : "환불을 처리하지 못했어요.";
    return json({ ok: false, error: message, message }, { status: 500 });
  }
}

export type { PaidPlanCode };
