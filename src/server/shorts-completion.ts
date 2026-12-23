import type { TransactionSql } from "postgres";
import { resolveCaller, type Caller } from "./ai-access";
import { getDb } from "./db";
import { clientAddress } from "./free-quota";
import {
  assertGuestShortsAvailable,
  createPostgresGuestShorts,
  GUEST_SHORTS_TASK,
} from "./guest-shorts";
import { readPointBalance, SHORTS_POINT_COST, spendPoints } from "./points";

export const MEMBER_SHORTS_TASK = "memberShortsDone";
const OWNER_CHANGED = "쇼츠를 시작한 계정이 바뀌었어요. 원래 계정에서 다시 시도해 주세요.";
const MISSING_RECEIPT = "쇼츠 생성 정보를 확인하지 못했어요. 다시 시작해 주세요.";
type Sql = ReturnType<typeof getDb> | TransactionSql;
type CompletionResult = { ok: true; requestId: string } | { ok: false; error: string };
type Deps = {
  now?: () => number;
  balance?: (db: Sql, userId: string) => Promise<number>;
  spend?: (db: Sql, userId: string) => Promise<{ ok: boolean; error?: string }>;
};
const ownerOf = (caller: Caller) =>
  caller.kind === "member" ? `member:${caller.userId}` : `guest:${caller.key}`;
const taskOf = (caller: Caller) =>
  caller.kind === "member" ? MEMBER_SHORTS_TASK : GUEST_SHORTS_TASK;

/** The existing usage row is an owner-bound receipt, not an allowance reservation. */
export function shortsCompletionService(db = getDb(), deps: Deps = {}) {
  const now = () => deps.now?.() ?? Date.now();
  return {
    async pending(caller: Caller, requestId: string) {
      const rows = await db`select owner, task, status from ai_usage where id = ${requestId}::uuid`;
      const row = rows[0];
      return row?.["status"] === "reserved" && row["owner"] === ownerOf(caller) && row["task"] === taskOf(caller);
    },
    async begin(caller: Caller, requestId: string, ip: string): Promise<CompletionResult> {
      return db.begin(async (tx) => {
        // The request ID is global: a retry cannot attach another account to it.
        await tx`select pg_advisory_xact_lock(742103, hashtext(${requestId}))`;
        const rows =
          await tx`select owner, task, status from ai_usage where id = ${requestId}::uuid`;
        const existing = rows[0];
        if (existing) {
          if (existing["owner"] !== ownerOf(caller) || existing["task"] !== taskOf(caller))
            return { ok: false as const, error: OWNER_CHANGED };
          return { ok: true as const, requestId };
        }
        if (caller.kind === "member") {
          const balance = deps.balance
            ? await deps.balance(tx, caller.userId)
            : (await readPointBalance(tx, caller.userId, new Date(now()), false)).balance;
          if (balance < SHORTS_POINT_COST)
            return { ok: false as const, error: "남은 쇼츠가 없어요." };
        } else {
          const available = await assertGuestShortsAvailable(
            createPostgresGuestShorts(tx),
            caller.key,
            ip,
            now(),
          );
          if (!available.ok) return { ok: false as const, error: available.error };
        }
        await tx`
          insert into ai_usage (id, owner, ip, task, units, status, created_at)
          values (${requestId}::uuid, ${ownerOf(caller)}, ${ip}, ${taskOf(caller)}, 0, 'reserved', ${new Date(now())})
        `;
        return { ok: true as const, requestId };
      });
    },
    async complete(caller: Caller, requestId: string, ip: string): Promise<CompletionResult> {
      return db.begin(async (tx) => {
        const rows =
          await tx`select owner, task, status from ai_usage where id = ${requestId}::uuid for update`;
        const receipt = rows[0];
        if (!receipt) return { ok: false as const, error: MISSING_RECEIPT };
        if (receipt["owner"] !== ownerOf(caller) || receipt["task"] !== taskOf(caller))
          return { ok: false as const, error: OWNER_CHANGED };
        // A response lost after commit must remain successful even at zero balance.
        if (receipt["status"] === "done") return { ok: true as const, requestId };
        if (receipt["status"] !== "reserved") return { ok: false as const, error: MISSING_RECEIPT };
        if (caller.kind === "member") {
          const spent = deps.spend
            ? await deps.spend(tx, caller.userId)
            : await spendPoints(tx, caller.userId, SHORTS_POINT_COST, new Date(now()));
          if (!spent.ok) return { ok: false as const, error: spent.error || "남은 쇼츠가 없어요." };
        } else {
          // Serialize the shared guest owner/IP/day limits across app processes.
          await tx`select pg_advisory_xact_lock(742104)`;
          const available = await assertGuestShortsAvailable(
            createPostgresGuestShorts(tx),
            caller.key,
            ip,
            now(),
          );
          if (!available.ok) return { ok: false as const, error: available.error };
        }
        const at = new Date(now());
        await tx`
          update ai_usage set status = 'done', units = 1, created_at = ${at}, settled_at = ${at}, ip = ${ip}
          where id = ${requestId}::uuid
        `;
        return { ok: true as const, requestId };
      });
    },
  };
}

export async function beginShortsCompletionRequest(
  request: Request,
  data: { requestId: string; accountId: string | null },
) {
  const caller = await resolveCaller(request);
  if (
    !caller ||
    (caller.kind === "member" ? caller.userId !== data.accountId : data.accountId !== null)
  )
    return { ok: false as const, error: OWNER_CHANGED };
  return shortsCompletionService().begin(caller, data.requestId, clientAddress(request));
}

export async function completeShortsRequest(request: Request, requestId: string) {
  const caller = await resolveCaller(request);
  if (!caller) return { ok: false as const, error: OWNER_CHANGED };
  return shortsCompletionService().complete(caller, requestId, clientAddress(request));
}
