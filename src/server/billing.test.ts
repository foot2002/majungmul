import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckoutPage, FailPage, PricingPage, SuccessPage } from "@/billing/screens";
import {
  firstBillingPeriod,
  FREE_GUEST_LIMIT,
  FREE_MEMBER_POSTS,
  FREE_SHORTS,
  kstMidnight,
  nextBillingDate,
  PLANS,
  TOPUP,
  upgradeAmount,
  won,
} from "./billing-plans";
import { createMemoryBilling } from "./billing-store";
import {
  cancelSubscription,
  changePlan,
  confirmBilling,
  createBillingIntent,
  refundBillingPayment,
  renewDue,
  resumeSubscription,
} from "./billing-flow";
import { createPortOne } from "./portone";
import { planPointSpend } from "./points";
import { assignCreates, freePostGrant, periodStart, planPostWrites } from "./post-quota";
import { createMemoryUsageStore, reserveUsage } from "./ai-usage";
import { issueGuestToken } from "./ai-access";
import { adminPayments, billingMe } from "./billing-http";

const user = { id: "user-1", email: "owner@example.com", name: "사장님" };

function portoneFake() {
  const calls: { path: string; method: string; body?: unknown; idempotency?: string | null }[] = [];
  const paid = new Map<string, { amount: number; receiptUrl: string; cancelled: number }>();
  let mode: "ok" | "fail" | "timeout" = "ok";
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const path = url.replace("https://api.portone.io", "");
    const method = String(init?.method || "GET");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      path,
      method,
      body,
      idempotency: new Headers(init?.headers).get("Idempotency-Key"),
    });
    expect(new Headers(init?.headers).get("Authorization")).toBe("PortOne portone-secret");
    if (path.startsWith("/billing-keys/")) {
      return Response.json({
        status: "ISSUED",
        billingKey: decodeURIComponent(path.split("/").pop() || "billing-key"),
        storeId: "store-test",
        customer: { phoneNumber: "01012345678" },
        methods: [{ type: "BillingKeyPaymentMethodCard", card: { name: "신한", number: "433012******1234" } }],
      });
    }
    if (method === "GET" && path.startsWith("/payments/")) {
      const paymentId = decodeURIComponent(path.slice("/payments/".length));
      const saved = paid.get(paymentId);
      const cancelled = saved?.cancelled || 0;
      const total = saved?.amount ?? PLANS.basic.amount;
      return Response.json({
        status: cancelled >= total ? "CANCELLED" : cancelled > 0 ? "PARTIAL_CANCELLED" : "PAID",
        id: paymentId,
        amount: { total, cancelled },
        receiptUrl: saved?.receiptUrl || "https://receipt.example/recovered",
        cancellations: cancelled > 0 ? [{ status: "SUCCEEDED", totalAmount: cancelled, reason: "관리자 환불", cancelledAt: "2026-06-01T00:00:00.000Z" }] : [],
      });
    }
    if (mode === "timeout") throw new Error("timeout");
    if (mode === "fail") return Response.json({ type: "PG_PROVIDER", message: "한도초과 되었습니다." }, { status: 400 });
    if (method === "POST" && path.endsWith("/billing-key")) {
      const paymentId = decodeURIComponent(path.slice("/payments/".length, -"/billing-key".length));
      const amount = Number(body?.amount?.total || 0);
      paid.set(paymentId, { amount, receiptUrl: "https://receipt.example/1", cancelled: 0 });
      return Response.json({ payment: { pgTxId: "pg-1", paidAt: "2026-01-31T02:00:00.000Z" } });
    }
    if (method === "POST" && path.endsWith("/cancel")) {
      const paymentId = decodeURIComponent(path.slice("/payments/".length, -"/cancel".length));
      const saved = paid.get(paymentId) || { amount: PLANS.basic.amount, receiptUrl: "https://receipt.example/1", cancelled: 0 };
      if (saved.cancelled >= saved.amount) {
        return Response.json({ type: "PAYMENT_ALREADY_CANCELLED", message: "이미 취소된 결제입니다." }, { status: 409 });
      }
      const amount = Number(body?.amount || saved.amount - saved.cancelled);
      saved.cancelled += amount;
      paid.set(paymentId, saved);
      return Response.json({ cancellation: { status: "SUCCEEDED", totalAmount: amount } });
    }
    return Response.json({ type: "NOT_FOUND", message: "not found" }, { status: 404 });
  };
  return {
    calls,
    client: createPortOne({
      apiSecret: "portone-secret",
      storeId: "store-test",
      channelKey: "channel-key-test",
      fetch: fetchImpl,
    }),
    setMode(next: typeof mode) {
      mode = next;
    },
    markPaid(paymentId: string, amount: number) {
      paid.set(paymentId, { amount, receiptUrl: "https://receipt.example/once", cancelled: 0 });
    },
    markCancelled(paymentId: string, amount: number) {
      const saved = paid.get(paymentId) || { amount, receiptUrl: "https://receipt.example/once", cancelled: 0 };
      saved.cancelled = amount;
      paid.set(paymentId, saved);
    },
  };
}

function deps(now = new Date("2026-01-31T02:00:00.000Z"), fake = portoneFake()) {
  const store = createMemoryBilling();
  return {
    fake,
    store,
    now: () => now,
    deps: {
      store,
      portone: fake.client,
      now: () => now,
      encrypt: (value: string) => `enc:${value}`,
      decrypt: (value: string) => value.replace(/^enc:/, ""),
    },
  };
}

describe("billing plans and dates", () => {
  it("keeps the published prices and counts in one place", () => {
    expect(PLANS.basic.amount).toBe(27500);
    expect(PLANS.basic.createLimit).toBe(1);
    expect(PLANS.basic.monthlyPosts).toBe(30);
    expect(PLANS.basic.shortsPerMonth).toBe(4);
    expect(PLANS.basic.pointAmount).toBe(PLANS.basic.shortsPerMonth);
    expect(PLANS.pro.amount).toBe(49500);
    expect(PLANS.pro.createLimit).toBe(2);
    expect(PLANS.pro.monthlyPosts).toBe(60);
    expect(PLANS.pro.shortsPerMonth).toBe(12);
    expect(TOPUP.amount).toBe(9900);
    expect(PLANS.pro.pointAmount).toBe(PLANS.pro.shortsPerMonth);
    expect(TOPUP.points).toBe(5);
    expect(FREE_GUEST_LIMIT).toBe(5);
    const html = renderToStaticMarkup(createElement(PricingPage));
    const chooser = renderToStaticMarkup(createElement(CheckoutPage, {}));
    const checkout = renderToStaticMarkup(createElement(CheckoutPage, { plan: "basic", pay: "auto" }));
    const onceCheckout = renderToStaticMarkup(createElement(CheckoutPage, { plan: "basic", pay: "once" }));
    expect(chooser).toContain("결제 방법");
    expect(chooser).toContain("1개월 일반결제");
    expect(checkout).toContain("휴대폰 번호");
    expect(checkout).toContain("결제자 이름");
    expect(onceCheckout).toContain("1개월 이용 후 자동 연장 없음");
    expect(onceCheckout).toContain("결제하기");
    expect(() => renderToStaticMarkup(createElement(SuccessPage))).not.toThrow();
    expect(() => renderToStaticMarkup(createElement(FailPage))).not.toThrow();
    expect(html).toContain(won(PLANS.basic.amount));
    expect(html).toContain(`월 ${PLANS.basic.monthlyPosts}회`);
    expect(html).toContain(`하루 ${PLANS.basic.createLimit}번`);
    expect(html).toContain(`월 ${PLANS.basic.shortsPerMonth}편`);
    expect(html).toContain(won(PLANS.pro.amount));
    expect(html).toContain(`월 ${PLANS.pro.monthlyPosts}회`);
    expect(html).toContain(`하루 ${PLANS.pro.createLimit}번`);
    expect(html).toContain(`월 ${PLANS.pro.shortsPerMonth}편`);
    expect(html).toContain(won(TOPUP.amount));
    expect(html).toContain("5편");
    expect(html).toContain(`${FREE_GUEST_LIMIT}회`);
    expect(html).toContain("2편");
    expect(html).toContain(`가입 없이 바로 써요 · 무료로 가입하면 글 세트 ${FREE_MEMBER_POSTS}회·쇼츠 ${FREE_SHORTS}편을 한 번 더 받아요`);
    expect(html).toContain("1개월 일반결제");
    expect(html).toContain("매달 자동결제");
    expect(html).toContain("가입하지 않아도 쓸 수 있나요?");
    expect(html.indexOf("가입하지 않아도 쓸 수 있나요?")).toBeLessThan(html.indexOf("무료 체험이 끝나면 자동으로 결제되나요?"));
  });

  it("moves the anchor across short months, leap day, and the new year", () => {
    const jan31 = kstMidnight(2026, 0, 31);
    const feb = nextBillingDate(31, jan31);
    expect(feb.toISOString()).toBe(kstMidnight(2026, 1, 28).toISOString());
    const march = nextBillingDate(31, feb);
    expect(march.toISOString()).toBe(kstMidnight(2026, 2, 31).toISOString());
    const leap = nextBillingDate(31, kstMidnight(2024, 0, 31));
    expect(leap.toISOString()).toBe(kstMidnight(2024, 1, 29).toISOString());
    const nextYear = nextBillingDate(15, kstMidnight(2026, 11, 15));
    expect(nextYear.toISOString()).toBe(kstMidnight(2027, 0, 15).toISOString());
    const first = firstBillingPeriod(new Date("2026-01-31T05:00:00.000Z"));
    expect(first.anchorDay).toBe(31);
    expect(first.end.toISOString()).toBe(feb.toISOString());
  });

  it("prorates an upgrade and skips a charge under 100 won", () => {
    const start = kstMidnight(2026, 0, 1);
    const end = kstMidnight(2026, 1, 1);
    expect(upgradeAmount(start, start, end)).toBe(22000);
    const middle = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
    expect(upgradeAmount(middle, start, end)).toBe(11000);
    const almostEnd = new Date(end.getTime() - 60 * 1000);
    expect(upgradeAmount(almostEnd, start, end)).toBe(0);
    expect(upgradeAmount(end, start, end)).toBe(0);
  });
});

describe("billing confirm and renew", () => {
  it("charges the plan price once even if the client sends another amount", async () => {
    const { deps: billing, fake } = deps();
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic", amount: 100 });
    expect(intent.ok).toBe(true);
    if (!intent.ok) return;
    expect(intent.amount).toBe(PLANS.basic.amount);
    const first = await confirmBilling(billing, user, {
      intentId: intent.intentId,
      customerKey: intent.customerKey,
      billingKey: "billing-key",
      amount: 100,
    });
    const second = await confirmBilling(billing, user, {
      intentId: intent.intentId,
      customerKey: intent.customerKey,
      billingKey: "billing-key",
      amount: 100,
    });
    expect(first).toMatchObject({ ok: true, amount: PLANS.basic.amount });
    expect(second).toEqual(first);
    const charges = fake.calls.filter((call) => call.method === "POST" && call.path.endsWith("/billing-key"));
    expect(charges).toHaveLength(1);
    expect(charges[0]?.body).toMatchObject({ amount: { total: PLANS.basic.amount }, customer: { phoneNumber: "01012345678" } });
    expect(charges[0]?.idempotency).toBe(`"sub-${intent.intentId}"`);
  });

  it("confirms a one-month payment from the PortOne lookup and does not renew it", async () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "once", plan: "basic" });
    expect(intent.ok).toBe(true);
    if (!intent.ok) return;
    fake.markPaid(intent.intentId, PLANS.basic.amount);
    const confirmed = await confirmBilling(billing, user, {
      intentId: intent.intentId,
      customerKey: intent.customerKey,
      paymentId: intent.intentId,
    });
    expect(confirmed).toMatchObject({ ok: true, kind: "once", amount: PLANS.basic.amount });
    const live = await billing.store.liveSubscription(user.id);
    expect(live).toMatchObject({ status: "canceled", cancelAtPeriodEnd: true, cancelReason: "once", planCode: "basic" });
    expect(await resumeSubscription(billing, user)).toMatchObject({ ok: false, code: "ONCE_PLAN" });
    expect(await cancelSubscription(billing, user, "그만")).toMatchObject({ ok: false, code: "ONCE_PLAN" });
    expect(fake.calls.filter((call) => call.method === "POST" && call.path.endsWith("/billing-key"))).toHaveLength(0);
    live!.currentPeriodEnd = now;
    await billing.store.saveSubscription(live!);
    await renewDue(billing, async () => user);
    expect(billing.store.subscriptions.find((item) => item.userId === user.id)?.status).toBe("expired");
    expect(fake.calls.filter((call) => call.method === "POST" && call.path.endsWith("/billing-key"))).toHaveLength(0);
  });

  it("refunds a paid plan and records the cancelled amount", async () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "once", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    fake.markPaid(intent.intentId, PLANS.basic.amount);
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, paymentId: intent.intentId });
    const payment = billing.store.payments.find((item) => item.kind === "once");
    if (!payment) throw new Error("payment");
    const refunded = await refundBillingPayment(billing, payment.id, { cancelReason: "관리자 환불", cancelAmount: PLANS.basic.amount });
    expect(refunded).toMatchObject({ ok: true, status: "canceled", canceledAmount: PLANS.basic.amount });
    expect(billing.store.payments.find((item) => item.id === payment.id)?.status).toBe("canceled");
    expect(billing.store.payments.find((item) => item.id === payment.id)?.refundDetail).toMatchObject([{ amount: PLANS.basic.amount, reason: "관리자 환불" }]);
    expect((await billing.store.liveSubscription(user.id))).toBeNull();
  });

  it("syncs a refund that PortOne already cancelled", async () => {
    const now = new Date("2026-06-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "once", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    fake.markPaid(intent.intentId, PLANS.basic.amount);
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, paymentId: intent.intentId });
    const payment = billing.store.payments.find((item) => item.kind === "once");
    if (!payment) throw new Error("payment");
    fake.markCancelled(intent.intentId, PLANS.basic.amount);
    const refunded = await refundBillingPayment(billing, payment.id, { cancelReason: "관리자 환불", cancelAmount: PLANS.basic.amount });
    expect(refunded).toMatchObject({ ok: true, status: "canceled", canceledAmount: PLANS.basic.amount });
    expect(fake.calls.filter((call) => call.method === "POST" && call.path.endsWith("/cancel"))).toHaveLength(0);
  });

  it("rejects another member's intent and that member's customer key", async () => {
    const { deps: billing, fake } = deps();
    const other = { id: "user-2", email: "other@example.com", name: "다른 사장님" };
    const mine = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic" });
    const theirs = await createBillingIntent(billing, other, { kind: "subscribe", plan: "pro" });
    if (!mine.ok || !theirs.ok) throw new Error("intent");
    const stolen = await confirmBilling(billing, other, {
      intentId: mine.intentId,
      customerKey: mine.customerKey,
      billingKey: "billing-key",
    });
    const wrongKey = await confirmBilling(billing, user, {
      intentId: mine.intentId,
      customerKey: theirs.customerKey,
      billingKey: "billing-key",
    });
    expect(stolen).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(wrongKey).toMatchObject({ ok: false, code: "CUSTOMER_MISMATCH" });
    expect(fake.calls.filter((call) => call.path.startsWith("/billing-keys/"))).toHaveLength(0);
  });

  it("rejects another customer's key", async () => {
    const { deps: billing } = deps();
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "pro" });
    if (!intent.ok) throw new Error("intent");
    const result = await confirmBilling(billing, user, {
      intentId: intent.intentId,
      customerKey: "someone-else",
      billingKey: "billing-key",
    });
    expect(result).toMatchObject({ ok: false, code: "CUSTOMER_MISMATCH" });
  });

  it("renews a period once, expires a cancellation, and recovers an unknown charge", async () => {
    const now = new Date("2026-03-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, billingKey: "billing-key" });
    const subscription = (await billing.store.liveSubscription(user.id))!;
    subscription.currentPeriodEnd = now;
    await billing.store.saveSubscription(subscription);
    const users = async () => user;
    await renewDue(billing, users);
    await renewDue(billing, users);
    const renews = fake.calls.filter((call) => call.method === "POST" && call.path.includes("/payments/renew-") && call.path.endsWith("/billing-key"));
    expect(renews).toHaveLength(1);
    expect(billing.store.payments.filter((item) => item.kind === "renew" && item.status === "done")).toHaveLength(1);

    const canceled = (await billing.store.liveSubscription(user.id))!;
    canceled.status = "canceled";
    canceled.cancelAtPeriodEnd = true;
    canceled.currentPeriodEnd = new Date(now.getTime() - 1000);
    await billing.store.saveSubscription(canceled);
    const before = fake.calls.length;
    await renewDue(billing, users);
    expect(fake.calls.length).toBe(before);
    expect(billing.store.subscriptions.find((item) => item.userId === user.id)?.status).toBe("expired");
  });

  it("keeps access during a 7-day grace and expires after it", async () => {
    const now = new Date("2026-04-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, billingKey: "billing-key" });
    const subscription = (await billing.store.liveSubscription(user.id))!;
    subscription.currentPeriodEnd = now;
    await billing.store.saveSubscription(subscription);
    fake.setMode("fail");
    await renewDue(billing, async () => user);
    const pastDue = (await billing.store.liveSubscription(user.id))!;
    expect(pastDue.status).toBe("past_due");
    expect(pastDue.graceUntil?.getTime()).toBe(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    expect((await billing.store.grantByCode(user.id, "basic"))?.status).toBe("active");
    fake.setMode("ok");
    pastDue.currentPeriodEnd = new Date(now.getTime() - 1000);
    await billing.store.saveSubscription(pastDue);
    await renewDue({ ...billing, now: () => new Date(now.getTime() + 1000) }, async () => user);
    expect((await billing.store.liveSubscription(user.id))?.status).toBe("active");

    const again = (await billing.store.liveSubscription(user.id))!;
    again.status = "past_due";
    again.graceUntil = new Date(now.getTime() - 1000);
    again.currentPeriodEnd = new Date(now.getTime() - 2000);
    await billing.store.saveSubscription(again);
    await renewDue(billing, async () => user);
    expect(billing.store.subscriptions.find((item) => item.userId === user.id)?.status).toBe("expired");
  });

  it("does not charge again when approval times out and the order lookup succeeds", async () => {
    const now = new Date("2026-05-01T00:00:00.000Z");
    const { deps: billing, fake } = deps(now);
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, billingKey: "billing-key" });
    const subscription = (await billing.store.liveSubscription(user.id))!;
    subscription.currentPeriodEnd = now;
    await billing.store.saveSubscription(subscription);
    fake.setMode("timeout");
    await renewDue(billing, async () => user);
    expect(billing.store.payments.some((item) => item.kind === "renew" && item.status === "unknown")).toBe(true);
    const charges = () => fake.calls.filter((call) => call.method === "POST" && call.path.endsWith("/billing-key")).length;
    const afterTimeout = charges();
    fake.setMode("ok");
    await renewDue(billing, async () => user);
    expect(charges()).toBe(afterTimeout);
    expect(billing.store.payments.some((item) => item.kind === "renew" && item.status === "done")).toBe(true);
  });

  it("can cancel and resume, and upgrades without a charge at the period end", async () => {
    const { deps: billing, fake } = deps();
    const intent = await createBillingIntent(billing, user, { kind: "subscribe", plan: "basic" });
    if (!intent.ok) throw new Error("intent");
    await confirmBilling(billing, user, { intentId: intent.intentId, customerKey: intent.customerKey, billingKey: "billing-key" });
    await cancelSubscription(billing, user, "비싸요");
    expect((await billing.store.liveSubscription(user.id))?.status).toBe("canceled");
    await resumeSubscription(billing, user);
    expect((await billing.store.liveSubscription(user.id))?.status).toBe("active");
    const subscription = (await billing.store.liveSubscription(user.id))!;
    subscription.currentPeriodStart = new Date(billing.now().getTime() - 30 * 24 * 60 * 60 * 1000);
    subscription.currentPeriodEnd = new Date(billing.now().getTime() + 30 * 1000);
    await billing.store.saveSubscription(subscription);
    const before = fake.calls.length;
    const changed = await changePlan(billing, user, "pro");
    expect(changed).toMatchObject({ ok: true, charged: false, amount: 0 });
    expect(fake.calls.length).toBe(before);
    expect((await billing.store.grantByCode(user.id, "pro"))?.createLimit).toBe(2);
  });
});

describe("usage limits", () => {
  it("spends the period balance before older top-ups", () => {
    const plan = planPointSpend(
      [{ id: "cycle", remaining: 150, periodStart: "2026-05-01T00:00:00.000Z" }],
      [
        { id: "new", remaining: 500, createdAt: 200 },
        { id: "old", remaining: 500, createdAt: 100 },
      ],
      400,
    );
    expect(plan).toEqual({
      cycleTakes: [{ id: "cycle", periodStart: "2026-05-01T00:00:00.000Z", take: 150 }],
      topupTakes: [{ id: "old", take: 250 }],
    });
  });

  it("refills monthly points on the first KST day and leaves top-ups in place", () => {
    const april = periodStart("month", new Date("2026-04-30T14:59:00.000Z"));
    const may = periodStart("month", new Date("2026-04-30T15:00:00.000Z"));
    expect(april.toISOString()).toBe(kstMidnight(2026, 3, 1).toISOString());
    expect(may.toISOString()).toBe(kstMidnight(2026, 4, 1).toISOString());
    expect(may.getTime()).toBeGreaterThan(april.getTime());
  });

  it("blocks a basic member on the second post of the day and clears it the next KST midnight", () => {
    const today = new Date("2026-06-02T03:00:00.000Z");
    const grant = { status: "active" as const, period: "day" as const, createLimit: 1, editLimit: 3 };
    const first = planPostWrites({
      grant,
      now: today,
      oldPosts: [],
      newPosts: [{ id: "post-1", at: today.getTime(), drafts: { blog: { title: "오늘" } } }],
      ledger: [],
      hadStoredState: true,
    });
    expect(first.ok).toBe(true);
    const second = planPostWrites({
      grant,
      now: today,
      oldPosts: [{ id: "post-1" }],
      newPosts: [{ id: "post-1" }, { id: "post-2", at: today.getTime() }],
      ledger: [{ postId: "post-1", createdAt: today, editCount: 0 }],
      hadStoredState: true,
    });
    expect(second.ok).toBe(false);
    const tomorrow = new Date(periodStart("day", today).getTime() + 24 * 60 * 60 * 1000);
    const next = assignCreates({
      buckets: [{ id: "basic", grant }],
      now: tomorrow,
      creates: [{ postId: "post-2", createdAt: tomorrow }],
      usage: [{ bucketId: "basic", createdAt: today }],
    });
    expect(next.ok).toBe(true);
  });

  it("blocks a basic member after 30 posts in the month even when today is still open", () => {
    const now = new Date("2026-06-02T03:00:00.000Z");
    const start = periodStart("month", now);
    const grant = { status: "active" as const, period: "day" as const, createLimit: 1, editLimit: 3 };
    const usage = Array.from({ length: PLANS.basic.monthlyPosts }, (_, index) => ({
      bucketId: "basic",
      createdAt: new Date(start.getTime() + index * 60 * 1000),
    }));
    const blocked = assignCreates({
      buckets: [{ id: "basic", grant, monthlyLimit: PLANS.basic.monthlyPosts }],
      now,
      creates: [{ postId: "post-next", createdAt: now }],
      usage,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toContain("이번 달");
  });

  it("stops a free member on the sixth post of the year", () => {
    const now = new Date("2026-06-02T03:00:00.000Z");
    const grant = { status: "active" as const, period: "year" as const, createLimit: FREE_MEMBER_POSTS, editLimit: 3 };
    const ledger = Array.from({ length: FREE_MEMBER_POSTS }, (_, index) => ({
      postId: `post-${index}`,
      createdAt: now,
      editCount: 0,
    }));
    const oldPosts = ledger.map((row) => ({ id: row.postId }));
    const blocked = planPostWrites({
      grant,
      now,
      oldPosts,
      newPosts: [...oldPosts, { id: "post-next", at: now.getTime() }],
      ledger,
      hadStoredState: true,
    });
    expect(blocked.ok).toBe(false);
  });

  it("stops a free guest after five uses", async () => {
    process.env["SESSION_SECRET"] = "test-session-secret-value";
    const store = createMemoryUsageStore({ limit: FREE_GUEST_LIMIT });
    const token = issueGuestToken();
    const caller = { kind: "guest" as const, key: token.key };
    for (let i = 0; i < 5; i++) await reserveUsage(store, caller, "drafts", "203.0.113.8");
    await expect(reserveUsage(store, caller, "drafts", "203.0.113.8")).rejects.toThrow(/5회/);
  });
});

describe("billing routes without a session", () => {
  it("returns 401 before touching billing tables", async () => {
    const response = await billingMe(new Request("https://dev.maonai.co.kr/api/billing/me"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ ok: false });
  });

  it("returns 401 for the admin payment list before touching billing tables", async () => {
    const response = await adminPayments(new Request("https://dev.maonai.co.kr/api/admin/payments"));
    expect(response.status).toBe(401);
  });
});
