import type { getDb } from "./db";
import { PLANS, TOPUP, isPaidPlan, monthStart, won } from "./billing-plans";
import type { BillingStore, Payment } from "./billing-store";
import { readPointBalance, shortCount } from "./points";

type Sql = ReturnType<typeof getDb>;

export type RefundQuote = {
  paymentId: string;
  amount: number;
  canceledAmount: number;
  cancellable: number;
  suggestedAmount: number;
  postsLimit: number;
  postsRemaining: number;
  shortsLimit: number;
  shortsRemaining: number;
  ratio: number;
  remainingLabel: string;
  formula: string;
};

function clampCount(value: number, limit: number) {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (limit > 0) return Math.min(limit, Math.floor(value));
  return Math.floor(value);
}

export function remainingRatio(postsLimit: number, postsRemaining: number, shortsLimit: number, shortsRemaining: number) {
  const parts: number[] = [];
  if (postsLimit > 0) parts.push(clampCount(postsRemaining, postsLimit) / postsLimit);
  if (shortsLimit > 0) parts.push(clampCount(shortsRemaining, shortsLimit) / shortsLimit);
  if (!parts.length) return 0;
  return parts.reduce((sum, part) => sum + part, 0) / parts.length;
}

export function quoteRefundAmount(input: {
  amount: number;
  canceledAmount: number;
  postsLimit: number;
  postsRemaining: number;
  shortsLimit: number;
  shortsRemaining: number;
}) {
  const cancellable = Math.max(0, input.amount - input.canceledAmount);
  const ratio = remainingRatio(input.postsLimit, input.postsRemaining, input.shortsLimit, input.shortsRemaining);
  const unusedValue = Math.floor(input.amount * ratio);
  const suggestedAmount = Math.min(cancellable, Math.max(0, unusedValue));
  return { cancellable, ratio, unusedValue, suggestedAmount };
}

function remainingLabel(postsLimit: number, postsRemaining: number, shortsLimit: number, shortsRemaining: number) {
  const parts: string[] = [];
  if (postsLimit > 0) parts.push(`글 ${postsRemaining}/${postsLimit}회 남음`);
  if (shortsLimit > 0) parts.push(`쇼츠 ${shortsRemaining}/${shortsLimit}편 남음`);
  return parts.join(" · ") || "남은 개수 없음";
}

function formulaText(input: {
  amount: number;
  canceledAmount: number;
  postsLimit: number;
  postsRemaining: number;
  shortsLimit: number;
  shortsRemaining: number;
  ratio: number;
  unusedValue: number;
  suggestedAmount: number;
  cancellable: number;
  expired: boolean;
}) {
  if (input.expired) {
    return "이용 기간이 끝나 남은 개수가 없어요. 자동 계산 금액은 0원이에요.";
  }
  const ratioBits: string[] = [];
  if (input.postsLimit > 0) ratioBits.push(`${input.postsRemaining}/${input.postsLimit}`);
  if (input.shortsLimit > 0) ratioBits.push(`${input.shortsRemaining}/${input.shortsLimit}`);
  const ratioLabel = ratioBits.length > 1 ? `(${ratioBits.join(" + ")}) ÷ ${ratioBits.length}` : ratioBits[0] || "0";
  const percent = `${(input.ratio * 100).toFixed(1)}%`;
  let text = `${won(input.amount)} × 남은 비율 ${ratioLabel} (${percent}) = ${won(input.unusedValue)}`;
  if (input.canceledAmount > 0) text += ` · 이미 환불 ${won(input.canceledAmount)}`;
  if (input.suggestedAmount !== input.unusedValue) text += ` · 환불 가능 ${won(input.cancellable)}이라 ${won(input.suggestedAmount)}으로 넣었어요`;
  if (input.suggestedAmount === 0) text += " · 남은 개수가 없어 자동 계산 금액은 0원이에요";
  return text;
}

function paymentInCurrentPeriod(payment: Payment, live: { id: string; currentPeriodStart: Date; currentPeriodEnd: Date } | null, now: Date) {
  if (payment.kind === "topup") {
    const paidAt = payment.approvedAt || payment.createdAt;
    return paidAt.getTime() >= monthStart(now).getTime();
  }
  if (!live || live.currentPeriodEnd.getTime() <= now.getTime()) return false;
  if (payment.subscriptionId && payment.subscriptionId !== live.id) return false;
  const paidAt = payment.periodStart || payment.approvedAt || payment.createdAt;
  return paidAt.getTime() + 1000 >= live.currentPeriodStart.getTime();
}

async function planLimits(db: Sql, planCode: string) {
  const fallback = isPaidPlan(planCode) ? PLANS[planCode] : null;
  const rows = await db`
    select monthly_post_limit, point_amount
    from services
    where code = ${planCode}
    limit 1
  `;
  const postsLimit = Number(rows[0]?.["monthly_post_limit"] ?? fallback?.monthlyPosts ?? 0);
  const shortsLimit = shortCount(Number(rows[0]?.["point_amount"] ?? fallback?.pointAmount ?? 0));
  return {
    postsLimit: Number.isFinite(postsLimit) && postsLimit > 0 ? postsLimit : fallback?.monthlyPosts || 0,
    shortsLimit: shortsLimit > 0 ? shortsLimit : fallback?.shortsPerMonth || 0,
  };
}

async function postsUsedThisMonth(db: Sql, grantId: string, now: Date) {
  const start = monthStart(now);
  const rows = await db`
    select count(*)::int as used
    from member_post_ledger
    where service_grant_id = ${grantId}::uuid and created_at >= ${start}
  `;
  return Number(rows[0]?.["used"] || 0);
}

export async function readRefundQuote(db: Sql, store: BillingStore, payment: Payment, now = new Date()): Promise<RefundQuote> {
  const live = await store.liveSubscription(payment.userId);
  const current = paymentInCurrentPeriod(payment, live, now);
  let postsLimit = 0;
  let postsRemaining = 0;
  let shortsLimit = 0;
  let shortsRemaining = 0;

  if (payment.kind === "topup") {
    const topup = await store.topupByPayment(payment.id);
    shortsLimit = shortCount(topup?.points ?? TOPUP.points) || TOPUP.points;
    shortsRemaining = current ? clampCount(shortCount(topup?.remaining ?? 0), shortsLimit) : 0;
  } else {
    const planCode = payment.planCode || live?.planCode || "";
    const limits = planCode ? await planLimits(db, planCode) : { postsLimit: 0, shortsLimit: 0 };
    postsLimit = limits.postsLimit;
    shortsLimit = limits.shortsLimit;
    if (current && planCode) {
      const grant = await store.grantByCode(payment.userId, planCode);
      if (grant && grant.status === "active") {
        const used = await postsUsedThisMonth(db, grant.id, now);
        postsRemaining = Math.max(0, postsLimit - used);
        const points = await readPointBalance(db, payment.userId, now, false);
        const view = points.grants.find((item) => item.id === grant.id);
        shortsRemaining = clampCount(view?.remaining ?? 0, shortsLimit);
      }
    }
  }

  const priced = quoteRefundAmount({
    amount: payment.amount,
    canceledAmount: payment.canceledAmount,
    postsLimit,
    postsRemaining,
    shortsLimit,
    shortsRemaining,
  });

  return {
    paymentId: payment.id,
    amount: payment.amount,
    canceledAmount: payment.canceledAmount,
    cancellable: priced.cancellable,
    suggestedAmount: priced.suggestedAmount,
    postsLimit,
    postsRemaining,
    shortsLimit,
    shortsRemaining,
    ratio: priced.ratio,
    remainingLabel: remainingLabel(postsLimit, postsRemaining, shortsLimit, shortsRemaining),
    formula: formulaText({
      amount: payment.amount,
      canceledAmount: payment.canceledAmount,
      postsLimit,
      postsRemaining,
      shortsLimit,
      shortsRemaining,
      ratio: priced.ratio,
      unusedValue: priced.unusedValue,
      suggestedAmount: priced.suggestedAmount,
      cancellable: priced.cancellable,
      expired: !current,
    }),
  };
}
