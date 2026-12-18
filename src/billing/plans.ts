export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const EDIT_LIMIT = 3;
export const UPGRADE_MIN_AMOUNT = 100;

export type PaidPlanCode = "basic" | "pro";
export type ServiceCode = PaidPlanCode | "trial";

export type BillingPlan = {
  code: PaidPlanCode;
  name: string;
  amount: number;
  period: "day";
  createLimit: number;
  editLimit: number;
  pointAmount: number;
  pointPeriod: "month";
  monthlyPosts: number;
  shortsPerMonth: number;
};

export const PLANS: Record<PaidPlanCode, BillingPlan> = {
  basic: {
    code: "basic",
    name: "베이직",
    amount: 27500,
    period: "day",
    createLimit: 1,
    editLimit: EDIT_LIMIT,
    pointAmount: 400,
    pointPeriod: "month",
    monthlyPosts: 30,
    shortsPerMonth: 4,
  },
  pro: {
    code: "pro",
    name: "프로",
    amount: 49500,
    period: "day",
    createLimit: 2,
    editLimit: EDIT_LIMIT,
    pointAmount: 1200,
    pointPeriod: "month",
    monthlyPosts: 60,
    shortsPerMonth: 12,
  },
};

export const TOPUP = {
  code: "topup" as const,
  name: "쇼츠 충전",
  amount: 9900,
  points: 500,
};

export const TRIAL = {
  code: "trial" as const,
  name: "trial",
  period: "year" as const,
  createLimit: 0,
  editLimit: EDIT_LIMIT,
  pointAmount: 200,
  pointPeriod: "year" as const,
};

export const SHORTS_POINT_COST = 100;
export const FREE_GUEST_LIMIT = 5;
/** No refill. Existing rows may still say year; those five posts stay a lifetime total. */
export const FREE_MEMBER_PERIOD = "none" as const;
export const FREE_MEMBER_POSTS = 5;
export const FREE_SHORTS = Math.floor(TRIAL.pointAmount / SHORTS_POINT_COST);
export const PROTECTED_SERVICE_CODES = ["basic", "pro", "trial"] as const;

export function isPaidPlan(value: string): value is PaidPlanCode {
  return value === "basic" || value === "pro";
}

export function planByCode(code: string) {
  return isPaidPlan(code) ? PLANS[code] : null;
}

export function orderName(plan: PaidPlanCode) {
  return `마중물ON ${PLANS[plan].name} (월)`;
}

export function kstParts(date: Date) {
  const seoul = new Date(date.getTime() + KST_OFFSET_MS);
  return { year: seoul.getUTCFullYear(), month: seoul.getUTCMonth(), day: seoul.getUTCDate() };
}

export function kstMidnight(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day) - KST_OFFSET_MS);
}

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function shiftMonth(year: number, month: number, amount: number) {
  const moved = new Date(Date.UTC(year, month + amount, 1));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() };
}

/** Next anchor date at 00:00 KST. Missing days fall on the month's last day. */
export function nextBillingDate(anchorDay: number, from: Date) {
  const { year, month } = kstParts(from);
  const next = shiftMonth(year, month, 1);
  const day = Math.min(anchorDay, daysInMonth(next.year, next.month));
  return kstMidnight(next.year, next.month, day);
}

export function firstBillingPeriod(paidAt: Date) {
  const anchor = kstParts(paidAt).day;
  return { anchorDay: anchor, start: paidAt, end: nextBillingDate(anchor, paidAt) };
}

export function kstStamp(date: Date) {
  const { year, month, day } = kstParts(date);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}${pad(month + 1)}${pad(day)}`;
}

export function renewOrderId(subscriptionId: string, periodStartAt: Date) {
  return `renew-${subscriptionId.slice(0, 8)}-${kstStamp(periodStartAt)}`;
}

export function upgradeAmount(now: Date, periodStartAt: Date, periodEnd: Date) {
  const total = periodEnd.getTime() - periodStartAt.getTime();
  if (total <= 0) return 0;
  const left = Math.max(0, periodEnd.getTime() - now.getTime());
  const raw = ((PLANS.pro.amount - PLANS.basic.amount) * left) / total;
  const amount = Math.floor(raw / 10) * 10;
  return amount < UPGRADE_MIN_AMOUNT ? 0 : amount;
}

export function won(amount: number) {
  return `${new Intl.NumberFormat("ko-KR").format(amount)}원`;
}
