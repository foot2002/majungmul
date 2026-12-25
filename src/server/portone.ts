const API = "https://api.portone.io";
const TIMEOUT_MS = 60_000;

export type PortOneCard = { company: string; number: string };
export type PortOneBillingKey = {
  billingKey: string;
  card: PortOneCard;
  customerId: string;
  storeId: string;
  phoneNumber: string;
};
export type PortOnePayment = {
  status: string;
  paymentKey: string;
  orderId: string;
  totalAmount: number;
  cancelledAmount: number;
  receiptUrl: string;
  cancellations: { amount: number; reason: string; cancelledAt: string }[];
};
export type PortOneFailure = { ok: false; code: string; message: string; unknown?: boolean };
export type PortOneSuccess<T> = { ok: true; data: T };
export type PortOneResult<T> = PortOneSuccess<T> | PortOneFailure;

type Fetcher = typeof fetch;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function cardOf(body: Record<string, unknown>): PortOneCard {
  const methods = Array.isArray(body["methods"]) ? body["methods"] : [];
  for (const method of methods) {
    const card = asRecord(asRecord(method)["card"]);
    const company = String(card["name"] || card["issuer"] || card["publisher"] || "");
    const number = String(card["number"] || "");
    if (company || number) return { company, number };
  }
  return { company: "", number: "" };
}

function paymentOf(body: Record<string, unknown>, fallbackId = ""): PortOnePayment {
  const amount = asRecord(body["amount"]);
  const id = String(body["id"] || fallbackId);
  return {
    status: String(body["status"] || ""),
    paymentKey: id,
    orderId: id,
    totalAmount: Number(amount["total"] || 0),
    cancelledAmount: Number(amount["cancelled"] || amount["canceled"] || 0),
    receiptUrl: String(body["receiptUrl"] || ""),
    cancellations: Array.isArray(body["cancellations"])
      ? body["cancellations"].map((item) => {
          const row = asRecord(item);
          return {
            amount: Number(row["totalAmount"] || 0),
            reason: String(row["reason"] || ""),
            cancelledAt: String(row["cancelledAt"] || row["requestedAt"] || ""),
          };
        })
      : [],
  };
}

function failureOf(payload: Record<string, unknown> | null, fallback: string): PortOneFailure {
  return {
    ok: false,
    code: String(payload?.["type"] || payload?.["code"] || "PORTONE_ERROR"),
    message: String(payload?.["message"] || fallback),
  };
}

function idempotencyHeader(key: string) {
  const value = key.length >= 16 ? key : `pay-${key}`.padEnd(16, "0");
  return `"${value.replace(/"/g, "")}"`;
}

async function callPortOne(
  fetcher: Fetcher,
  apiSecret: string,
  path: string,
  init: { method: string; body?: unknown; idempotencyKey?: string },
): Promise<PortOneResult<Record<string, unknown>>> {
  const headers: Record<string, string> = {
    Authorization: `PortOne ${apiSecret}`,
    "Content-Type": "application/json",
  };
  if (init.idempotencyKey) headers["Idempotency-Key"] = idempotencyHeader(init.idempotencyKey);
  try {
    const request: RequestInit = {
      method: init.method,
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    };
    if (init.body !== undefined) request.body = JSON.stringify(init.body);
    const response = await fetcher(`${API}${path}`, request);
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) return failureOf(payload, "결제를 완료하지 못했어요.");
    return { ok: true, data: payload || {} };
  } catch {
    return { ok: false, code: "UNKNOWN", message: "결제 결과를 확인하지 못했어요.", unknown: true };
  }
}

export function createPortOne(options: {
  apiSecret: string;
  storeId?: string;
  channelKey?: string;
  fetch?: Fetcher;
}) {
  const fetcher = options.fetch ?? fetch;
  const apiSecret = options.apiSecret;
  const storeId = options.storeId?.trim() || "";
  const channelKey = options.channelKey?.trim() || "";

  async function lookup(paymentId: string): Promise<PortOneResult<PortOnePayment>> {
    const result = await callPortOne(fetcher, apiSecret, `/payments/${encodeURIComponent(paymentId)}`, {
      method: "GET",
    });
    if (!result.ok) return result;
    return { ok: true, data: paymentOf(result.data, paymentId) };
  }

  return {
    verifyBillingKey(body: { billingKey: string; customerKey: string }) {
      return callPortOne(fetcher, apiSecret, `/billing-keys/${encodeURIComponent(body.billingKey)}`, {
        method: "GET",
      }).then((result): PortOneResult<PortOneBillingKey> => {
        if (!result.ok) return result;
        const billingKey = String(result.data["billingKey"] || "");
        const status = String(result.data["status"] || "");
        if (!billingKey || status !== "ISSUED") {
          return { ok: false, code: "BILLING_KEY_NOT_ISSUED", message: "카드 등록 결과를 확인하지 못했어요." };
        }
        const issuedStore = String(result.data["storeId"] || "");
        if (storeId && issuedStore && issuedStore !== storeId) {
          return { ok: false, code: "STORE_MISMATCH", message: "카드 등록 정보가 맞지 않아요." };
        }
        const customer = asRecord(result.data["customer"]);
        const customerId = String(customer["id"] || "");
        if (customerId && customerId !== body.customerKey) {
          return { ok: false, code: "CUSTOMER_MISMATCH", message: "카드 등록 정보가 맞지 않아요." };
        }
        return {
          ok: true,
          data: {
            billingKey,
            card: cardOf(result.data),
            customerId,
            storeId: issuedStore,
            phoneNumber: String(customer["phoneNumber"] || ""),
          },
        };
      });
    },
    async charge(
      billingKey: string,
      body: {
        customerKey: string;
        amount: number;
        orderId: string;
        orderName: string;
        customerEmail: string;
        customerName: string;
        customerPhone: string;
      },
    ): Promise<PortOneResult<PortOnePayment>> {
      const charged = await callPortOne(
        fetcher,
        apiSecret,
        `/payments/${encodeURIComponent(body.orderId)}/billing-key`,
        {
          method: "POST",
          idempotencyKey: body.orderId,
          body: {
            ...(storeId ? { storeId } : {}),
            ...(channelKey ? { channelKey } : {}),
            billingKey,
            orderName: body.orderName,
            customer: {
              id: body.customerKey,
              email: body.customerEmail,
              name: { full: body.customerName || "사장님" },
              phoneNumber: body.customerPhone,
            },
            amount: { total: body.amount },
            currency: "KRW",
          },
        },
      );
      if (!charged.ok && charged.code !== "ALREADY_PAID" && charged.code !== "PaymentAlreadyPaidError") {
        return charged;
      }
      const looked = await lookup(body.orderId);
      if (!looked.ok) return looked.unknown ? looked : charged.ok ? looked : charged;
      if (looked.data.status !== "PAID") {
        return { ok: false, code: looked.data.status || "NOT_PAID", message: "결제가 완료되지 않았어요." };
      }
      if (looked.data.totalAmount !== body.amount) {
        return { ok: false, code: "AMOUNT_MISMATCH", message: "결제 금액이 맞지 않아요." };
      }
      return looked;
    },
    findOrder(orderId: string) {
      return lookup(orderId);
    },
    cancel(
      paymentId: string,
      body: { cancelReason: string; cancelAmount?: number; currentCancellableAmount?: number },
      idempotencyKey: string,
    ) {
      return callPortOne(fetcher, apiSecret, `/payments/${encodeURIComponent(paymentId)}/cancel`, {
        method: "POST",
        idempotencyKey,
        body: {
          ...(storeId ? { storeId } : {}),
          reason: body.cancelReason,
          ...(body.cancelAmount !== undefined ? { amount: body.cancelAmount } : {}),
          ...(body.currentCancellableAmount !== undefined
            ? { currentCancellableAmount: body.currentCancellableAmount }
            : {}),
        },
      }).then((result): PortOneResult<PortOnePayment> => {
        if (!result.ok) return result;
        const cancellation = asRecord(result.data["cancellation"]);
        const status = String(cancellation["status"] || "");
        if (status === "FAILED") {
          return { ok: false, code: "CANCEL_FAILED", message: "환불을 완료하지 못했어요." };
        }
        return {
          ok: true,
          data: {
            status,
            paymentKey: paymentId,
            orderId: paymentId,
            totalAmount: Number(asRecord(cancellation["totalAmount"])["value"] || cancellation["totalAmount"] || body.cancelAmount || 0),
            cancelledAmount: Number(asRecord(cancellation["totalAmount"])["value"] || cancellation["totalAmount"] || body.cancelAmount || 0),
            receiptUrl: "",
            cancellations: [],
          },
        };
      });
    },
  };
}

export function portOneReady(env: Record<string, string | undefined> = process.env) {
  const storeId = env["PORTONE_STORE_ID"]?.trim() || "";
  const channelKey = env["PORTONE_CHANNEL_KEY"]?.trim() || "";
  const apiSecret = env["PORTONE_API_SECRET"]?.trim() || "";
  const billingSecret = env["BILLING_KEY_SECRET"]?.trim() || "";
  return Boolean(storeId && channelKey && apiSecret && billingSecret.length >= 32);
}
