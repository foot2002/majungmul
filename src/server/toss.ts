const API = "https://api.tosspayments.com/v1";
const TIMEOUT_MS = 15_000;

export type TossCard = { company: string; number: string };
export type TossBillingKey = { billingKey: string; card: TossCard };
export type TossPayment = {
  status: string;
  paymentKey: string;
  orderId: string;
  totalAmount: number;
  receiptUrl: string;
};
export type TossFailure = { ok: false; code: string; message: string; unknown?: boolean };
export type TossSuccess<T> = { ok: true; data: T };
export type TossResult<T> = TossSuccess<T> | TossFailure;

type Fetcher = typeof fetch;

function authHeader(secretKey: string) {
  return `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;
}

function cardOf(body: Record<string, unknown>): TossCard {
  const card = body["card"];
  const record = card && typeof card === "object" ? (card as Record<string, unknown>) : {};
  const company = String(body["cardCompany"] || record["company"] || record["cardCompany"] || record["issuerCode"] || "");
  const number = String(record["number"] || body["cardNumber"] || "");
  return { company, number };
}

function paymentOf(body: Record<string, unknown>): TossPayment {
  const receipt = body["receipt"];
  const receiptUrl =
    receipt && typeof receipt === "object" ? String((receipt as Record<string, unknown>)["url"] || "") : "";
  return {
    status: String(body["status"] || ""),
    paymentKey: String(body["paymentKey"] || ""),
    orderId: String(body["orderId"] || ""),
    totalAmount: Number(body["totalAmount"] || 0),
    receiptUrl,
  };
}

async function callToss(
  fetcher: Fetcher,
  secretKey: string,
  path: string,
  init: { method: string; body?: unknown; idempotencyKey?: string },
): Promise<TossResult<Record<string, unknown>>> {
  const headers: Record<string, string> = {
    Authorization: authHeader(secretKey),
    "Content-Type": "application/json",
  };
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  try {
    const request: RequestInit = {
      method: init.method,
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    };
    if (init.body !== undefined) request.body = JSON.stringify(init.body);
    const response = await fetcher(`${API}${path}`, request);
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      return {
        ok: false,
        code: String(payload?.["code"] || "TOSS_ERROR"),
        message: String(payload?.["message"] || "결제를 완료하지 못했어요."),
      };
    }
    return { ok: true, data: payload || {} };
  } catch {
    return { ok: false, code: "UNKNOWN", message: "결제 결과를 확인하지 못했어요.", unknown: true };
  }
}

export function createToss(options: { secretKey: string; fetch?: Fetcher }) {
  const fetcher = options.fetch ?? fetch;
  const secretKey = options.secretKey;
  return {
    issueBillingKey(body: { authKey: string; customerKey: string }) {
      return callToss(fetcher, secretKey, "/billing/authorizations/issue", {
        method: "POST",
        body,
      }).then((result): TossResult<TossBillingKey> => {
        if (!result.ok) return result;
        const billingKey = String(result.data["billingKey"] || "");
        if (!billingKey) return { ok: false, code: "MISSING_BILLING_KEY", message: "카드 등록 결과를 확인하지 못했어요." };
        return { ok: true, data: { billingKey, card: cardOf(result.data) } };
      });
    },
    charge(
      billingKey: string,
      body: {
        customerKey: string;
        amount: number;
        orderId: string;
        orderName: string;
        customerEmail: string;
        customerName: string;
      },
    ) {
      return callToss(fetcher, secretKey, `/billing/${encodeURIComponent(billingKey)}`, {
        method: "POST",
        body,
        idempotencyKey: body.orderId,
      }).then((result): TossResult<TossPayment> => (result.ok ? { ok: true, data: paymentOf(result.data) } : result));
    },
    findOrder(orderId: string) {
      return callToss(fetcher, secretKey, `/payments/orders/${encodeURIComponent(orderId)}`, {
        method: "GET",
      }).then((result): TossResult<TossPayment> => (result.ok ? { ok: true, data: paymentOf(result.data) } : result));
    },
    cancel(paymentKey: string, body: { cancelReason: string; cancelAmount?: number }, idempotencyKey: string) {
      return callToss(fetcher, secretKey, `/payments/${encodeURIComponent(paymentKey)}/cancel`, {
        method: "POST",
        body,
        idempotencyKey,
      }).then((result): TossResult<TossPayment> => (result.ok ? { ok: true, data: paymentOf(result.data) } : result));
    },
  };
}

export function assertTossKeyIsTest(env: Record<string, string | undefined> = process.env) {
  const secret = env["TOSS_SECRET_KEY"]?.trim() || "";
  if (secret.startsWith("live_") && env["NODE_ENV"] !== "production") {
    throw new Error("TOSS_SECRET_KEY live keys are refused outside production");
  }
}
