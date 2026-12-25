import { randomUUID } from "node:crypto";
import type { PaidPlanCode } from "./billing-plans";

export type IntentKind = "subscribe" | "topup" | "card_change" | "once";
export type IntentStatus = "pending" | "processing" | "done" | "failed" | "expired";
export type PaymentKind = "subscribe" | "renew" | "upgrade" | "topup" | "once";
export type PaymentStatus = "pending" | "done" | "failed" | "unknown" | "canceled" | "partial_canceled";
export type SubscriptionStatus = "active" | "past_due" | "canceled" | "expired";

export type Customer = {
  userId: string;
  customerKey: string;
  billingKey: string;
  cardCompany: string;
  cardNumberMasked: string;
};
export type Intent = {
  id: string;
  userId: string;
  kind: IntentKind;
  planCode: PaidPlanCode | null;
  amount: number;
  status: IntentStatus;
  createdAt: Date;
  expiresAt: Date;
  result: unknown;
};
export type Payment = {
  id: string;
  userId: string;
  subscriptionId: string | null;
  intentId: string | null;
  kind: PaymentKind;
  planCode: string | null;
  periodStart: Date | null;
  orderId: string;
  orderName: string;
  amount: number;
  status: PaymentStatus;
  paymentKey: string;
  receiptUrl: string;
  failureCode: string;
  failureMessage: string;
  canceledAmount: number;
  cancelReason: string;
  refundDetail: RefundRecord[];
  approvedAt: Date | null;
  createdAt: Date;
};
export type RefundRecord = {
  amount: number;
  reason: string;
  remainingLabel: string;
  formula: string;
  at: string;
};
export type Subscription = {
  id: string;
  userId: string;
  planCode: PaidPlanCode;
  pendingPlanCode: PaidPlanCode | null;
  status: SubscriptionStatus;
  billingAnchorDay: number;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  cancelReason: string;
  graceUntil: Date | null;
  serviceGrantId: string | null;
};
export type Topup = {
  id: string;
  userId: string;
  paymentId: string;
  points: number;
  remaining: number;
  createdAt: Date;
};
export type Grant = {
  id: string;
  userId: string;
  code: string;
  status: "active" | "inactive";
  period: string;
  createLimit: number;
  pointAmount: number;
  pointPeriod: string;
};

export type BillingStore = {
  customer(userId: string): Promise<Customer | null>;
  saveCustomer(customer: Customer): Promise<void>;
  insertIntent(intent: Intent): Promise<void>;
  intentsSince(userId: string, since: Date): Promise<number>;
  lockIntent(id: string, userId: string, now: Date): Promise<Intent | null>;
  saveIntent(intent: Intent): Promise<void>;
  paymentByOrder(orderId: string): Promise<Payment | null>;
  paymentByPeriod(subscriptionId: string, periodStart: Date): Promise<Payment | null>;
  savePayment(payment: Payment): Promise<void>;
  liveSubscription(userId: string): Promise<Subscription | null>;
  dueSubscriptions(now: Date): Promise<Subscription[]>;
  saveSubscription(subscription: Subscription): Promise<void>;
  saveGrant(grant: Grant): Promise<void>;
  grantByCode(userId: string, code: string): Promise<Grant | null>;
  saveTopup(topup: Topup): Promise<void>;
  topupByPayment(paymentId: string): Promise<Topup | null>;
  topups(userId: string): Promise<Topup[]>;
  paymentsFor(userId: string, limit: number): Promise<Payment[]>;
  allPayments(limit: number): Promise<Payment[]>;
  tryRenewLock(): Promise<boolean>;
  releaseRenewLock(): Promise<void>;
  setBasePosts(userId: string, active: boolean): Promise<void>;
};

export function createMemoryBilling(): BillingStore & {
  customers: Customer[];
  intents: Intent[];
  payments: Payment[];
  subscriptions: Subscription[];
  grants: Grant[];
  topupRows: Topup[];
  baseActive: Map<string, boolean>;
} {
  const customers: Customer[] = [];
  const intents: Intent[] = [];
  const payments: Payment[] = [];
  const subscriptions: Subscription[] = [];
  const grants: Grant[] = [];
  const topupRows: Topup[] = [];
  const baseActive = new Map<string, boolean>();
  let renewLocked = false;
  const live = (status: SubscriptionStatus) => status === "active" || status === "past_due" || status === "canceled";
  return {
    customers,
    intents,
    payments,
    subscriptions,
    grants,
    topupRows,
    baseActive,
    async customer(userId) {
      return customers.find((item) => item.userId === userId) || null;
    },
    async saveCustomer(customer) {
      const index = customers.findIndex((item) => item.userId === customer.userId);
      if (index >= 0) customers[index] = customer;
      else customers.push(customer);
    },
    async insertIntent(intent) {
      intents.push(intent);
    },
    async intentsSince(userId, since) {
      return intents.filter((item) => item.userId === userId && item.createdAt >= since).length;
    },
    async lockIntent(id, userId, now) {
      const intent = intents.find((item) => item.id === id && item.userId === userId);
      if (!intent) return null;
      if (intent.status === "pending" && intent.expiresAt <= now) intent.status = "expired";
      else if (intent.status === "pending") intent.status = "processing";
      return intent;
    },
    async saveIntent(intent) {
      const index = intents.findIndex((item) => item.id === intent.id);
      if (index >= 0) intents[index] = intent;
    },
    async paymentByOrder(orderId) {
      return payments.find((item) => item.orderId === orderId) || null;
    },
    async paymentByPeriod(subscriptionId, periodStart) {
      return (
        payments.find(
          (item) =>
            item.kind === "renew" &&
            item.subscriptionId === subscriptionId &&
            item.periodStart?.getTime() === periodStart.getTime(),
        ) || null
      );
    },
    async savePayment(payment) {
      if (payments.some((item) => item.orderId === payment.orderId && item.id !== payment.id)) {
        throw new Error("duplicate order");
      }
      const index = payments.findIndex((item) => item.id === payment.id);
      if (index >= 0) payments[index] = payment;
      else payments.push(payment);
    },
    async liveSubscription(userId) {
      return subscriptions.find((item) => item.userId === userId && live(item.status)) || null;
    },
    async dueSubscriptions(now) {
      return subscriptions.filter((item) => live(item.status) && item.currentPeriodEnd <= now);
    },
    async saveSubscription(subscription) {
      if (
        live(subscription.status) &&
        subscriptions.some((item) => item.userId === subscription.userId && item.id !== subscription.id && live(item.status))
      ) {
        throw new Error("one live subscription");
      }
      const index = subscriptions.findIndex((item) => item.id === subscription.id);
      if (index >= 0) subscriptions[index] = subscription;
      else subscriptions.push(subscription);
    },
    async saveGrant(grant) {
      const index = grants.findIndex((item) => item.userId === grant.userId && item.code === grant.code);
      if (index >= 0) grants[index] = { ...grants[index], ...grant, id: grants[index]!.id };
      else grants.push(grant);
    },
    async grantByCode(userId, code) {
      return grants.find((item) => item.userId === userId && item.code === code) || null;
    },
    async saveTopup(topup) {
      const index = topupRows.findIndex((item) => item.paymentId === topup.paymentId);
      if (index >= 0) topupRows[index] = topup;
      else topupRows.push(topup);
    },
    async topupByPayment(paymentId) {
      return topupRows.find((item) => item.paymentId === paymentId) || null;
    },
    async topups(userId) {
      return topupRows
        .filter((item) => item.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
    async paymentsFor(userId, limit) {
      return payments
        .filter((item) => item.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },
    async allPayments(limit) {
      return [...payments].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
    },
    async tryRenewLock() {
      if (renewLocked) return false;
      renewLocked = true;
      return true;
    },
    async releaseRenewLock() {
      renewLocked = false;
    },
    async setBasePosts(userId, active) {
      baseActive.set(userId, active);
    },
  };
}

export function newId() {
  return randomUUID();
}
