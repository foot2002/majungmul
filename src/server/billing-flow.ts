import { credentialKey, decryptSecret, encryptSecret } from "./channel-credentials";
import {
  firstBillingPeriod,
  isPaidPlan,
  nextBillingDate,
  orderName,
  PLANS,
  renewOrderId,
  TOPUP,
  upgradeAmount,
  type PaidPlanCode,
} from "./billing-plans";
import { newId, type BillingStore, type Intent, type Payment, type RefundRecord, type Subscription } from "./billing-store";
import type { createPortOne } from "./portone";

type PortOne = ReturnType<typeof createPortOne>;
const INTENT_MS = 30 * 60 * 1000;
const INTENT_LIMIT = 10;
const HOUR_MS = 60 * 60 * 1000;
const GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export type BillingUser = { id: string; email: string; name: string };
export type BillingDeps = {
  store: BillingStore;
  portone: PortOne;
  now?: () => Date;
  encrypt?: (value: string) => string;
  decrypt?: (value: string) => string;
  priceOf?: (code: PaidPlanCode | "topup") => Promise<number>;
};

async function catalogAmount(deps: BillingDeps, code: PaidPlanCode | "topup") {
  if (deps.priceOf) {
    const price = await deps.priceOf(code);
    if (Number.isInteger(price) && price >= 0) return price;
  }
  return code === "topup" ? TOPUP.amount : PLANS[code].amount;
}

function nowOf(deps: BillingDeps) {
  return deps.now?.() ?? new Date();
}

function keyMaterial() {
  const secret = process.env["BILLING_KEY_SECRET"]?.trim() || "";
  if (secret.length < 32) throw new Error("BILLING_KEY_SECRET is required");
  return credentialKey(secret);
}

function cipher(deps: BillingDeps, value: string) {
  if (deps.encrypt) return deps.encrypt(value);
  return encryptSecret(value, keyMaterial());
}

function plainKey(deps: BillingDeps, value: string) {
  if (!value) return "";
  if (deps.decrypt) return deps.decrypt(value);
  return decryptSecret(value, keyMaterial());
}

function fail(code: string, message: string, status = 400) {
  return { ok: false as const, code, message, status };
}

function isOncePlan(subscription: Subscription | null) {
  return Boolean(subscription && subscription.cancelAtPeriodEnd && subscription.cancelReason === "once");
}

function payChannelKey(kind: string) {
  if (kind === "once") return process.env["PORTONE_PAY_CHANNEL_KEY"]?.trim() || process.env["PORTONE_CHANNEL_KEY"] || "";
  return process.env["PORTONE_CHANNEL_KEY"] || "";
}

async function customerOf(deps: BillingDeps, userId: string) {
  const existing = await deps.store.customer(userId);
  if (existing) return existing;
  const created = {
    userId,
    customerKey: newId(),
    billingKey: "",
    cardCompany: "",
    cardNumberMasked: "",
  };
  await deps.store.saveCustomer(created);
  return created;
}

function paymentRow(input: Partial<Payment> & Pick<Payment, "userId" | "kind" | "orderId" | "orderName" | "amount" | "status">): Payment {
  return {
    id: input.id || newId(),
    userId: input.userId,
    subscriptionId: input.subscriptionId ?? null,
    intentId: input.intentId ?? null,
    kind: input.kind,
    planCode: input.planCode ?? null,
    periodStart: input.periodStart ?? null,
    orderId: input.orderId,
    orderName: input.orderName,
    amount: input.amount,
    status: input.status,
    paymentKey: input.paymentKey || "",
    receiptUrl: input.receiptUrl || "",
    failureCode: input.failureCode || "",
    failureMessage: input.failureMessage || "",
    canceledAmount: input.canceledAmount || 0,
    cancelReason: input.cancelReason || "",
    refundDetail: input.refundDetail || [],
    approvedAt: input.approvedAt ?? null,
    createdAt: input.createdAt || new Date(),
  };
}

async function activatePlan(deps: BillingDeps, user: BillingUser, plan: PaidPlanCode, period: { start: Date; end: Date; anchorDay: number }, grantId?: string) {
  const spec = PLANS[plan];
  const grant = {
    id: grantId || newId(),
    userId: user.id,
    code: plan,
    status: "active" as const,
    period: spec.period,
    createLimit: spec.createLimit,
    pointAmount: spec.pointAmount,
    pointPeriod: spec.pointPeriod,
  };
  await deps.store.saveGrant(grant);
  const trial = await deps.store.grantByCode(user.id, "trial");
  if (trial?.status === "active") await deps.store.saveGrant({ ...trial, status: "inactive" });
  const other = plan === "basic" ? "pro" : "basic";
  const previous = await deps.store.grantByCode(user.id, other);
  if (previous) await deps.store.saveGrant({ ...previous, status: "inactive" });
  await deps.store.setBasePosts(user.id, false);
  return grant.id;
}

export async function createBillingIntent(
  deps: BillingDeps,
  user: BillingUser,
  input: { kind?: string; plan?: string; amount?: number },
) {
  const now = nowOf(deps);
  if ((await deps.store.intentsSince(user.id, new Date(now.getTime() - HOUR_MS))) >= INTENT_LIMIT) {
    return fail("RATE_LIMITED", "결제 요청이 많아요. 잠시 후 다시 시도해 주세요.", 429);
  }
  const kind = input.kind;
  if (kind !== "subscribe" && kind !== "topup" && kind !== "card_change" && kind !== "once") {
    return fail("BAD_KIND", "결제 종류를 확인해 주세요.");
  }
  const live = await deps.store.liveSubscription(user.id);
  if (kind === "subscribe" || kind === "once") {
    if (!input.plan || !isPaidPlan(input.plan)) return fail("BAD_PLAN", "요금제를 골라 주세요.");
    if (live && live.status !== "expired" && !(kind === "once" && isOncePlan(live)) && !(kind === "subscribe" && isOncePlan(live))) {
      return fail("ALREADY_SUBSCRIBED", "이미 이용 중인 요금제가 있어요.", 409);
    }
  }
  const plan = input.plan && isPaidPlan(input.plan) ? input.plan : null;
  const amount = (kind === "subscribe" || kind === "once") && plan ? await catalogAmount(deps, plan) : kind === "topup" ? await catalogAmount(deps, "topup") : 0;
  const customer = await customerOf(deps, user.id);
  const intent: Intent = {
    id: newId(),
    userId: user.id,
    kind,
    planCode: plan,
    amount,
    status: "pending",
    createdAt: now,
    expiresAt: new Date(now.getTime() + INTENT_MS),
    result: null,
  };
  await deps.store.insertIntent(intent);
  return {
    ok: true as const,
    intentId: intent.id,
    customerKey: customer.customerKey,
    storeId: process.env["PORTONE_STORE_ID"] || "",
    channelKey: payChannelKey(kind),
    customerEmail: user.email,
    customerName: user.name,
    amount,
    paymentId: intent.id,
  };
}

async function saveCard(deps: BillingDeps, userId: string, billingKey: string, company: string, masked: string) {
  const customer = await customerOf(deps, userId);
  await deps.store.saveCustomer({
    ...customer,
    billingKey: cipher(deps, billingKey),
    cardCompany: company,
    cardNumberMasked: masked,
  });
  return customer;
}

async function openSubscription(
  deps: BillingDeps,
  user: BillingUser,
  plan: PaidPlanCode,
  now: Date,
  payment: Payment,
) {
  const period = firstBillingPeriod(now);
  const grantId = await activatePlan(deps, user, plan, period);
  const subscription: Subscription = {
    id: newId(),
    userId: user.id,
    planCode: plan,
    pendingPlanCode: null,
    status: "active",
    billingAnchorDay: period.anchorDay,
    currentPeriodStart: period.start,
    currentPeriodEnd: period.end,
    cancelAtPeriodEnd: false,
    cancelReason: "",
    graceUntil: null,
    serviceGrantId: grantId,
  };
  await deps.store.saveSubscription(subscription);
  payment.subscriptionId = subscription.id;
  await deps.store.savePayment(payment);
  return subscription;
}

async function openOncePlan(
  deps: BillingDeps,
  user: BillingUser,
  plan: PaidPlanCode,
  now: Date,
  payment: Payment,
) {
  const live = await deps.store.liveSubscription(user.id);
  if (live && isOncePlan(live) && live.currentPeriodEnd > now) {
    live.planCode = plan;
    live.currentPeriodEnd = nextBillingDate(live.billingAnchorDay, live.currentPeriodEnd);
    live.status = "canceled";
    live.cancelAtPeriodEnd = true;
    live.cancelReason = "once";
    live.serviceGrantId = await activatePlan(deps, user, plan, {
      start: live.currentPeriodStart,
      end: live.currentPeriodEnd,
      anchorDay: live.billingAnchorDay,
    }, live.serviceGrantId || undefined);
    await deps.store.saveSubscription(live);
    payment.subscriptionId = live.id;
    await deps.store.savePayment(payment);
    return live;
  }
  if (live && isOncePlan(live)) {
    live.status = "expired";
    await deps.store.saveSubscription(live);
  }
  const period = firstBillingPeriod(now);
  const grantId = await activatePlan(deps, user, plan, period);
  const subscription: Subscription = {
    id: newId(),
    userId: user.id,
    planCode: plan,
    pendingPlanCode: null,
    status: "canceled",
    billingAnchorDay: period.anchorDay,
    currentPeriodStart: period.start,
    currentPeriodEnd: period.end,
    cancelAtPeriodEnd: true,
    cancelReason: "once",
    graceUntil: null,
    serviceGrantId: grantId,
  };
  await deps.store.saveSubscription(subscription);
  payment.subscriptionId = subscription.id;
  await deps.store.savePayment(payment);
  return subscription;
}

export async function confirmBilling(
  deps: BillingDeps,
  user: BillingUser,
  input: { intentId?: string; customerKey?: string; billingKey?: string; paymentId?: string; amount?: number },
) {
  const now = nowOf(deps);
  const intent = await deps.store.lockIntent(String(input.intentId || ""), user.id, now);
  if (!intent) return fail("NOT_FOUND", "주문을 확인할 수 없어요.", 404);
  if (intent.status === "done" || intent.status === "failed") {
    if (intent.result) return intent.result;
    const payments = await deps.store.paymentsFor(user.id, 20);
    const payment = payments.find((item) => item.intentId === intent.id) || null;
    const savedCustomer = await deps.store.customer(user.id);
    if (intent.status === "failed") {
      return fail(payment?.failureCode || "FAILED", payment?.failureMessage || "결제를 완료하지 못했어요.");
    }
    const live = await deps.store.liveSubscription(user.id);
    return {
      ok: true,
      kind: intent.kind,
      amount: intent.amount,
      receiptUrl: payment?.receiptUrl || "",
      cardCompany: savedCustomer?.cardCompany || "",
      cardNumber: savedCustomer?.cardNumberMasked || "",
      nextBillingAt: live?.currentPeriodEnd.toISOString() || null,
    };
  }
  if (intent.status === "expired") return fail("EXPIRED", "결제 시간이 지났어요. 다시 시도해 주세요.");
  const customer = await deps.store.customer(user.id);
  if (!customer || input.customerKey !== customer.customerKey) {
    intent.status = "pending";
    await deps.store.saveIntent(intent);
    return fail("CUSTOMER_MISMATCH", "카드 등록 정보가 맞지 않아요.", 403);
  }
  if (intent.kind === "once") {
    return confirmOncePayment(deps, user, intent, String(input.paymentId || intent.id), now);
  }
  const liveBefore = await deps.store.liveSubscription(user.id);
  const issued = await deps.portone.verifyBillingKey({
    billingKey: String(input.billingKey || ""),
    customerKey: customer.customerKey,
  });
  if (!issued.ok) {
    intent.status = "failed";
    intent.result = fail(issued.code, issued.message);
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  await saveCard(deps, user.id, issued.data.billingKey, issued.data.card.company, issued.data.card.number);
  if (intent.kind === "subscribe" && liveBefore && isOncePlan(liveBefore) && liveBefore.currentPeriodEnd > now && intent.planCode) {
    liveBefore.planCode = intent.planCode;
    liveBefore.status = "active";
    liveBefore.cancelAtPeriodEnd = false;
    liveBefore.cancelReason = "";
    liveBefore.serviceGrantId = await activatePlan(deps, user, intent.planCode, {
      start: liveBefore.currentPeriodStart,
      end: liveBefore.currentPeriodEnd,
      anchorDay: liveBefore.billingAnchorDay,
    }, liveBefore.serviceGrantId || undefined);
    await deps.store.saveSubscription(liveBefore);
    intent.status = "done";
    intent.result = {
      ok: true,
      kind: "subscribe",
      amount: 0,
      receiptUrl: "",
      cardCompany: issued.data.card.company,
      cardNumber: issued.data.card.number,
      nextBillingAt: liveBefore.currentPeriodEnd.toISOString(),
    };
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  if (intent.kind === "subscribe" && liveBefore && isOncePlan(liveBefore)) {
    liveBefore.status = "expired";
    await deps.store.saveSubscription(liveBefore);
  }
  if (intent.kind === "card_change") {
    intent.status = "done";
    const live = await deps.store.liveSubscription(user.id);
    let retried = false;
    if (live?.status === "past_due") {
      const renewed = await chargeRenewal(deps, user, live, now, false);
      retried = renewed.ok;
    }
    intent.result = { ok: true, kind: "card_change", cardCompany: issued.data.card.company, cardNumber: issued.data.card.number, retried };
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  const plan = intent.planCode;
  const amount = intent.amount;
  const orderId = intent.kind === "topup" ? `topup-${newId()}` : `sub-${intent.id}`;
  const name = intent.kind === "topup" ? "마중물ON 쇼츠 충전" : plan ? orderName(plan) : "마중물ON";
  const phone = issued.data.phoneNumber.trim();
  if (!phone) {
    intent.status = "failed";
    intent.result = fail("PHONE_REQUIRED", "카드에 등록된 휴대폰 번호가 없어요.");
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  const charged = await deps.portone.charge(issued.data.billingKey, {
    customerKey: customer.customerKey,
    amount,
    orderId,
    orderName: name,
    customerEmail: user.email,
    customerName: user.name,
    customerPhone: phone,
  });
  if (!charged.ok || charged.data.status !== "PAID") {
    const unknown = !charged.ok && charged.unknown;
    const payment = paymentRow({
      userId: user.id,
      intentId: intent.id,
      kind: intent.kind === "topup" ? "topup" : "subscribe",
      planCode: plan,
      orderId,
      orderName: name,
      amount,
      status: unknown ? "unknown" : "failed",
      failureCode: charged.ok ? charged.data.status : charged.code,
      failureMessage: charged.ok ? "결제가 완료되지 않았어요." : charged.message,
      createdAt: now,
    });
    await deps.store.savePayment(payment);
    intent.status = unknown ? "processing" : "failed";
    intent.result = charged.ok
      ? fail(charged.data.status, "결제가 완료되지 않았어요.")
      : fail(charged.code, charged.message, unknown ? 504 : 402);
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  const payment = paymentRow({
    userId: user.id,
    intentId: intent.id,
    kind: intent.kind === "topup" ? "topup" : "subscribe",
    planCode: plan,
    orderId,
    orderName: name,
    amount,
    status: "done",
    paymentKey: charged.data.paymentKey,
    receiptUrl: charged.data.receiptUrl,
    approvedAt: now,
    createdAt: now,
  });
  if (intent.kind === "topup") {
    await deps.store.savePayment(payment);
    await deps.store.saveTopup({
      id: newId(),
      userId: user.id,
      paymentId: payment.id,
      points: TOPUP.points,
      remaining: TOPUP.points,
      createdAt: now,
    });
  } else if (plan) {
    await openSubscription(deps, user, plan, now, payment);
  }
  const saved = await deps.store.liveSubscription(user.id);
  intent.status = "done";
  intent.result = {
    ok: true,
    kind: intent.kind,
    amount,
    receiptUrl: charged.data.receiptUrl,
    cardCompany: issued.data.card.company,
    cardNumber: issued.data.card.number,
    nextBillingAt: saved?.currentPeriodEnd.toISOString() || null,
  };
  await deps.store.saveIntent(intent);
  return intent.result;
}

async function confirmOncePayment(
  deps: BillingDeps,
  user: BillingUser,
  intent: Intent,
  paymentId: string,
  now: Date,
) {
  const plan = intent.planCode;
  if (!plan) {
    intent.status = "failed";
    intent.result = fail("BAD_PLAN", "요금제를 골라 주세요.");
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  if (paymentId !== intent.id) {
    intent.status = "pending";
    await deps.store.saveIntent(intent);
    return fail("PAYMENT_MISMATCH", "결제 정보가 맞지 않아요.", 403);
  }
  const looked = await deps.portone.findOrder(paymentId);
  if (!looked.ok || looked.data.status !== "PAID") {
    const unknown = !looked.ok && looked.unknown;
    intent.status = unknown ? "processing" : "failed";
    intent.result = looked.ok
      ? fail(looked.data.status || "NOT_PAID", "결제가 완료되지 않았어요.")
      : fail(looked.code, looked.message, unknown ? 504 : 402);
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  if (looked.data.totalAmount !== intent.amount) {
    intent.status = "failed";
    intent.result = fail("AMOUNT_MISMATCH", "결제 금액이 맞지 않아요.");
    await deps.store.saveIntent(intent);
    return intent.result;
  }
  const payment = paymentRow({
    userId: user.id,
    intentId: intent.id,
    kind: "once",
    planCode: plan,
    orderId: paymentId,
    orderName: `마중물ON ${PLANS[plan].name} (1개월)`,
    amount: intent.amount,
    status: "done",
    paymentKey: looked.data.paymentKey,
    receiptUrl: looked.data.receiptUrl,
    approvedAt: now,
    createdAt: now,
  });
  const saved = await openOncePlan(deps, user, plan, now, payment);
  intent.status = "done";
  intent.result = {
    ok: true,
    kind: "once",
    amount: intent.amount,
    receiptUrl: looked.data.receiptUrl,
    cardCompany: "",
    cardNumber: "",
    nextBillingAt: saved.currentPeriodEnd.toISOString(),
  };
  await deps.store.saveIntent(intent);
  return intent.result;
}

async function chargeRenewal(deps: BillingDeps, user: BillingUser, subscription: Subscription, now: Date, advance: boolean) {
  const plan = subscription.pendingPlanCode || subscription.planCode;
  const periodStart = subscription.currentPeriodEnd;
  const orderId = renewOrderId(subscription.id, periodStart);
  const existing = await deps.store.paymentByPeriod(subscription.id, periodStart) || await deps.store.paymentByOrder(orderId);
  if (existing?.status === "done") return { ok: true as const, skipped: true };
  if (existing?.status === "unknown") {
    const looked = await deps.portone.findOrder(orderId);
    if (looked.ok && looked.data.status === "PAID") {
      existing.status = "done";
      existing.paymentKey = looked.data.paymentKey;
      existing.receiptUrl = looked.data.receiptUrl;
      await deps.store.savePayment(existing);
      await finishRenewal(deps, user, subscription, plan, now, advance);
      return { ok: true as const, recovered: true };
    }
    return { ok: false as const, unknown: true };
  }
  const customer = await deps.store.customer(user.id);
  if (!customer?.billingKey) return { ok: false as const, code: "NO_CARD", message: "등록된 카드가 없어요." };
  const amount = existing?.amount ?? await catalogAmount(deps, plan);
  let payment = existing;
  if (!payment) {
    payment = paymentRow({
      userId: user.id,
      subscriptionId: subscription.id,
      kind: "renew",
      planCode: plan,
      periodStart,
      orderId,
      orderName: orderName(plan),
      amount,
      status: "pending",
      createdAt: now,
    });
    await deps.store.savePayment(payment);
  }
  const plain = plainKey(deps, customer.billingKey);
  const issued = await deps.portone.verifyBillingKey({ billingKey: plain, customerKey: customer.customerKey });
  if (!issued.ok) {
    payment.status = "failed";
    payment.failureCode = issued.code;
    payment.failureMessage = issued.message;
    await deps.store.savePayment(payment);
    return fail(issued.code, issued.message, 402);
  }
  const phone = issued.data.phoneNumber.trim();
  if (!phone) {
    payment.status = "failed";
    payment.failureCode = "PHONE_REQUIRED";
    payment.failureMessage = "카드에 등록된 휴대폰 번호가 없어요.";
    await deps.store.savePayment(payment);
    return fail("PHONE_REQUIRED", "카드에 등록된 휴대폰 번호가 없어요.", 402);
  }
  const charged = await deps.portone.charge(plain, {
    customerKey: customer.customerKey,
    amount: payment.amount,
    orderId,
    orderName: orderName(plan),
    customerEmail: user.email,
    customerName: user.name,
    customerPhone: phone,
  });
  if (!charged.ok && charged.unknown) {
    payment.status = "unknown";
    await deps.store.savePayment(payment);
    return { ok: false as const, unknown: true };
  }
  if (!charged.ok || charged.data.status !== "PAID") {
    payment.status = "failed";
    payment.failureCode = charged.ok ? charged.data.status : charged.code;
    payment.failureMessage = charged.ok ? "결제가 완료되지 않았어요." : charged.message;
    await deps.store.savePayment(payment);
    subscription.status = "past_due";
    subscription.graceUntil = subscription.graceUntil || new Date(subscription.currentPeriodEnd.getTime() + GRACE_MS);
    await deps.store.saveSubscription(subscription);
    return { ok: false as const, code: payment.failureCode, message: payment.failureMessage };
  }
  payment.status = "done";
  payment.paymentKey = charged.data.paymentKey;
  payment.receiptUrl = charged.data.receiptUrl;
  payment.approvedAt = now;
  await deps.store.savePayment(payment);
  await finishRenewal(deps, user, subscription, plan, now, advance);
  return { ok: true as const };
}

async function finishRenewal(deps: BillingDeps, user: BillingUser, subscription: Subscription, plan: PaidPlanCode, now: Date, advance: boolean) {
  if (advance) {
    const start = subscription.currentPeriodEnd;
    subscription.currentPeriodStart = start;
    subscription.currentPeriodEnd = nextBillingDate(subscription.billingAnchorDay, start);
  }
  subscription.planCode = plan;
  subscription.pendingPlanCode = null;
  subscription.status = "active";
  subscription.cancelAtPeriodEnd = false;
  subscription.graceUntil = null;
  subscription.serviceGrantId = await activatePlan(deps, user, plan, {
    start: subscription.currentPeriodStart,
    end: subscription.currentPeriodEnd,
    anchorDay: subscription.billingAnchorDay,
  }, subscription.serviceGrantId || undefined);
  await deps.store.saveSubscription(subscription);
}

export async function renewDue(deps: BillingDeps, users: (id: string) => Promise<BillingUser | null>) {
  if (!(await deps.store.tryRenewLock())) return { ok: true as const, locked: true, processed: 0 };
  try {
    const now = nowOf(deps);
    const due = await deps.store.dueSubscriptions(now);
    let processed = 0;
    for (const subscription of due) {
      const user = await users(subscription.userId);
      if (!user) continue;
      if (subscription.status === "canceled") {
        subscription.status = "expired";
        const grant = await deps.store.grantByCode(user.id, subscription.planCode);
        if (grant) await deps.store.saveGrant({ ...grant, status: "inactive" });
        await deps.store.setBasePosts(user.id, true);
        await deps.store.saveSubscription(subscription);
        processed += 1;
        continue;
      }
      if (subscription.status === "past_due" && subscription.graceUntil && subscription.graceUntil <= now) {
        subscription.status = "expired";
        const grant = await deps.store.grantByCode(user.id, subscription.planCode);
        if (grant) await deps.store.saveGrant({ ...grant, status: "inactive" });
        await deps.store.setBasePosts(user.id, true);
        await deps.store.saveSubscription(subscription);
        processed += 1;
        continue;
      }
      await chargeRenewal(deps, user, subscription, now, true);
      processed += 1;
    }
    return { ok: true as const, locked: false, processed };
  } finally {
    await deps.store.releaseRenewLock();
  }
}

export async function changePlan(deps: BillingDeps, user: BillingUser, plan: string) {
  if (!isPaidPlan(plan)) return fail("BAD_PLAN", "요금제를 골라 주세요.");
  const now = nowOf(deps);
  const subscription = await deps.store.liveSubscription(user.id);
  if (!subscription || subscription.status === "expired") return fail("NO_SUBSCRIPTION", "이용 중인 요금제가 없어요.", 404);
  if (plan === subscription.planCode && !subscription.pendingPlanCode) return { ok: true as const, changed: false };
  if (plan === "basic" && subscription.planCode === "pro") {
    subscription.pendingPlanCode = "basic";
    await deps.store.saveSubscription(subscription);
    return { ok: true as const, pending: true, from: subscription.currentPeriodEnd.toISOString() };
  }
  if (!(subscription.planCode === "basic" && plan === "pro")) return fail("BAD_PLAN", "바꿀 수 있는 요금제가 아니에요.");
  const amount = upgradeAmount(
    now,
    subscription.currentPeriodStart,
    subscription.currentPeriodEnd,
    await catalogAmount(deps, "basic"),
    await catalogAmount(deps, "pro"),
  );
  if (amount === 0) {
    subscription.planCode = "pro";
    subscription.pendingPlanCode = null;
    subscription.serviceGrantId = await activatePlan(deps, user, "pro", {
      start: subscription.currentPeriodStart,
      end: subscription.currentPeriodEnd,
      anchorDay: subscription.billingAnchorDay,
    });
    await deps.store.saveSubscription(subscription);
    return { ok: true as const, charged: false, amount: 0 };
  }
  const customer = await deps.store.customer(user.id);
  if (!customer?.billingKey) return fail("NO_CARD", "등록된 카드가 없어요.", 409);
  const orderId = `upgrade-${newId()}`;
  const plain = plainKey(deps, customer.billingKey);
  const issued = await deps.portone.verifyBillingKey({ billingKey: plain, customerKey: customer.customerKey });
  if (!issued.ok) return fail(issued.code, issued.message, 402);
  const phone = issued.data.phoneNumber.trim();
  if (!phone) return fail("PHONE_REQUIRED", "카드에 등록된 휴대폰 번호가 없어요.", 402);
  const charged = await deps.portone.charge(plain, {
    customerKey: customer.customerKey,
    amount,
    orderId,
    orderName: "마중물ON 프로 변경",
    customerEmail: user.email,
    customerName: user.name,
    customerPhone: phone,
  });
  if (!charged.ok || charged.data.status !== "PAID") {
    return fail(charged.ok ? charged.data.status : charged.code, charged.ok ? "결제가 완료되지 않았어요." : charged.message, 402);
  }
  await deps.store.savePayment(paymentRow({
    userId: user.id,
    subscriptionId: subscription.id,
    kind: "upgrade",
    planCode: "pro",
    orderId,
    orderName: "마중물ON 프로 변경",
    amount,
    status: "done",
    paymentKey: charged.data.paymentKey,
    receiptUrl: charged.data.receiptUrl,
    approvedAt: now,
    createdAt: now,
  }));
  subscription.planCode = "pro";
  subscription.pendingPlanCode = null;
  subscription.serviceGrantId = await activatePlan(deps, user, "pro", {
    start: subscription.currentPeriodStart,
    end: subscription.currentPeriodEnd,
    anchorDay: subscription.billingAnchorDay,
  });
  await deps.store.saveSubscription(subscription);
  return { ok: true as const, charged: true, amount, receiptUrl: charged.data.receiptUrl };
}

export async function cancelSubscription(deps: BillingDeps, user: BillingUser, reason = "") {
  const subscription = await deps.store.liveSubscription(user.id);
  if (!subscription) return fail("NO_SUBSCRIPTION", "이용 중인 요금제가 없어요.", 404);
  if (isOncePlan(subscription)) return fail("ONCE_PLAN", "1개월 일반결제는 기간이 끝나면 자동으로 끝나요.");
  subscription.status = "canceled";
  subscription.cancelAtPeriodEnd = true;
  subscription.cancelReason = reason.slice(0, 200);
  await deps.store.saveSubscription(subscription);
  return { ok: true as const, until: subscription.currentPeriodEnd.toISOString() };
}

export async function resumeSubscription(deps: BillingDeps, user: BillingUser) {
  const subscription = await deps.store.liveSubscription(user.id);
  if (!subscription || subscription.status !== "canceled") return fail("NO_CANCEL", "해지 예약이 없어요.", 404);
  if (isOncePlan(subscription)) return fail("ONCE_PLAN", "1개월 일반결제는 자동결제로 이어서 쓸 수 없어요. 매달 자동결제로 바꿔 주세요.");
  if (subscription.currentPeriodEnd <= nowOf(deps)) return fail("EXPIRED", "이미 끝난 이용 기간이에요.");
  subscription.status = "active";
  subscription.cancelAtPeriodEnd = false;
  subscription.cancelReason = "";
  await deps.store.saveSubscription(subscription);
  return { ok: true as const };
}

export async function topupWithCard(deps: BillingDeps, user: BillingUser) {
  const customer = await deps.store.customer(user.id);
  if (!customer?.billingKey) return fail("NO_CARD", "등록된 카드가 없어요.", 409);
  const now = nowOf(deps);
  const orderId = `topup-${newId()}`;
  const amount = await catalogAmount(deps, "topup");
  const plain = plainKey(deps, customer.billingKey);
  const issued = await deps.portone.verifyBillingKey({ billingKey: plain, customerKey: customer.customerKey });
  if (!issued.ok) return fail(issued.code, issued.message, 402);
  const phone = issued.data.phoneNumber.trim();
  if (!phone) return fail("PHONE_REQUIRED", "카드에 등록된 휴대폰 번호가 없어요.", 402);
  const charged = await deps.portone.charge(plain, {
    customerKey: customer.customerKey,
    amount,
    orderId,
    orderName: "마중물ON 쇼츠 충전",
    customerEmail: user.email,
    customerName: user.name,
    customerPhone: phone,
  });
  if (!charged.ok || charged.data.status !== "PAID") {
    return fail(charged.ok ? charged.data.status : charged.code, charged.ok ? "결제가 완료되지 않았어요." : charged.message, 402);
  }
  const payment = paymentRow({
    userId: user.id,
    kind: "topup",
    orderId,
    orderName: "마중물ON 쇼츠 충전",
    amount,
    status: "done",
    paymentKey: charged.data.paymentKey,
    receiptUrl: charged.data.receiptUrl,
    approvedAt: now,
    createdAt: now,
  });
  await deps.store.savePayment(payment);
  await deps.store.saveTopup({
    id: newId(),
    userId: user.id,
    paymentId: payment.id,
    points: TOPUP.points,
    remaining: TOPUP.points,
    createdAt: now,
  });
  return { ok: true as const, points: TOPUP.points, receiptUrl: charged.data.receiptUrl };
}

export async function refundBillingPayment(
  deps: BillingDeps,
  paymentId: string,
  input: { cancelAmount?: number; cancelReason: string; detail?: Omit<RefundRecord, "amount" | "reason" | "at"> },
) {
  const payments = await deps.store.allPayments(500);
  const payment = payments.find((item) => item.id === paymentId);
  if (!payment || !payment.paymentKey) return fail("NOT_FOUND", "결제를 찾지 못했어요.", 404);
  const left = payment.amount - payment.canceledAmount;
  const amount = input.cancelAmount ?? left;
  if (!Number.isInteger(amount) || amount <= 0 || amount > left) return fail("BAD_AMOUNT", "환불 금액을 확인해 주세요.");
  const targetCanceled = payment.canceledAmount + amount;
  const looked = await deps.portone.findOrder(payment.paymentKey);
  const alreadyCanceled = looked.ok ? looked.data.cancelledAmount : 0;
  if (!(looked.ok && alreadyCanceled >= targetCanceled)) {
    const canceled = await deps.portone.cancel(payment.paymentKey, {
      cancelReason: input.cancelReason,
      currentCancellableAmount: left,
      ...(amount < left ? { cancelAmount: amount } : {}),
    }, `cancel-${payment.id}-${targetCanceled}`);
    if (!canceled.ok) {
      const again = await deps.portone.findOrder(payment.paymentKey);
      if (!(again.ok && again.data.cancelledAmount >= targetCanceled)) {
        return fail(canceled.code, canceled.message, 402);
      }
    }
  }
  payment.canceledAmount = Math.min(payment.amount, Math.max(targetCanceled, alreadyCanceled));
  payment.status = payment.canceledAmount >= payment.amount ? "canceled" : "partial_canceled";
  payment.cancelReason = input.cancelReason;
  payment.refundDetail = [
    ...(payment.refundDetail || []),
    {
      amount,
      reason: input.cancelReason,
      remainingLabel: input.detail?.remainingLabel || "",
      formula: input.detail?.formula || "",
      at: nowOf(deps).toISOString(),
    },
  ];
  await deps.store.savePayment(payment);
  if (payment.kind === "topup") {
    const topup = await deps.store.topupByPayment(payment.id);
    if (topup) await deps.store.saveTopup({ ...topup, remaining: 0 });
  }
  if ((payment.kind === "subscribe" || payment.kind === "renew" || payment.kind === "once") && payment.canceledAmount >= payment.amount && payment.subscriptionId) {
    const live = await deps.store.liveSubscription(payment.userId);
    if (live && live.id === payment.subscriptionId) {
      live.status = "expired";
      const grant = await deps.store.grantByCode(payment.userId, live.planCode);
      if (grant) await deps.store.saveGrant({ ...grant, status: "inactive" });
      await deps.store.setBasePosts(payment.userId, true);
      await deps.store.saveSubscription(live);
    }
  }
  return { ok: true as const, status: payment.status, canceledAmount: payment.canceledAmount };
}

export function billingKeySecret() {
  return process.env["BILLING_KEY_SECRET"]?.trim() || "";
}
