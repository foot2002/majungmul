import { describe, expect, it, vi } from "vitest";
import * as access from "./ai-access";
import * as auth from "./auth";
import * as database from "./db";
import type { getDb } from "./db";
import type { Caller } from "./ai-access";
import { createMemoryUsageStore } from "./ai-usage";
import {
  beginShortsCompletionRequest,
  completeShortsRequest,
  shortsCompletionService,
} from "./shorts-completion";

type Receipt = {
  id: string;
  owner: string;
  task: string;
  status: string;
  units: number;
  ip: string;
  created_at: Date;
};
const member: Caller = { kind: "member", userId: "member-a" };
const guest: Caller = { kind: "guest", key: "guest-a" };
const receiptId = "337ab51f-5673-4514-a216-2fc76018d182";
const secondId = "6ce50d50-ad59-4599-a311-b2996a5c075b";
const thirdId = "8ad390ee-28ca-4d68-aadc-526aeb94e91e";
const now = Date.parse("2026-12-21T03:00:00.000Z");

function fixture() {
  const rows = new Map<string, Receipt>();
  let spent = 0;
  let failCommit = false;
  let queue = Promise.resolve();
  const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?");
    if (/^\s*(create|alter|drop)\b/i.test(text)) throw new Error("schema changes forbidden");
    if (text.includes("pg_advisory_xact_lock") || text.includes("from users")) return [];
    if (text.includes("select owner, task, status")) {
      const row = rows.get(String(values[0]));
      return row ? [row] : [];
    }
    if (text.includes("insert into ai_usage")) {
      rows.set(String(values[0]), {
        id: String(values[0]),
        owner: String(values[1]),
        ip: String(values[2]),
        task: String(values[3]),
        units: 0,
        status: "reserved",
        created_at: new Date(values[4] as number),
      });
      return [];
    }
    if (text.includes("update ai_usage")) {
      if (failCommit) throw new Error("commit failed");
      const row = rows.get(String(values.at(-1)));
      if (!row) throw new Error("missing receipt");
      row.status = "done";
      row.units = 1;
      row.created_at = new Date(values[0] as number);
      if (text.includes("ip =")) row.ip = String(values[2]);
      return [];
    }
    if (text.includes("count(*)::int as n from ai_usage")) {
      const done = [...rows.values()].filter(
        (row) => row.status === "done" && row.task === "guestShortsDone",
      );
      if (text.includes("where owner ="))
        return [{ n: done.filter((row) => row.owner === values[0]).length }];
      if (text.includes("where ip ="))
        return [
          {
            n: done.filter((row) => row.ip === values[0] && +row.created_at >= +(values[2] as Date))
              .length,
          },
        ];
      return [{ n: done.filter((row) => +row.created_at >= +(values[1] as Date)).length }];
    }
    throw new Error(`Unexpected query: ${text}`);
  };
  const db = Object.assign(sql, {
    begin: async (run: (tx: typeof sql) => Promise<unknown>) => {
      const previous = queue;
      let unlock!: () => void;
      queue = new Promise((resolve) => {
        unlock = resolve;
      });
      await previous;
      const backup = structuredClone([...rows.entries()]);
      const beforeSpent = spent;
      try {
        return await run(sql);
      } catch (error) {
        rows.clear();
        backup.forEach(([id, row]) => rows.set(id, row));
        spent = beforeSpent;
        throw error;
      } finally {
        unlock();
      }
    },
  }) as unknown as ReturnType<typeof getDb>;
  const service = shortsCompletionService(db, {
    now: () => now,
    balance: async () => 2 - spent,
    spend: async () => {
      if (spent >= 2) return { ok: false, error: "no shorts" };
      spent++;
      return { ok: true };
    },
  });
  return {
    service,
    db,
    rows,
    spent: () => spent,
    failCommit: () => {
      failCommit = true;
    },
  };
}

describe("shorts completion receipts", () => {
  it.each([member, guest])(
    "does not consume allowance when $kind generation starts or never completes",
    async (caller) => {
      const f = fixture();
      expect(await f.service.begin(caller, receiptId, "203.0.113.1")).toMatchObject({ ok: true });
      expect(f.rows.get(receiptId)).toMatchObject({ status: "reserved", units: 0 });
      expect(f.spent()).toBe(0);
    },
  );

  it.each([member, guest])(
    "settles a $kind video exactly once across concurrent retries",
    async (caller) => {
      const f = fixture();
      await f.service.begin(caller, receiptId, "203.0.113.1");
      const attempts = await Promise.all(
        Array.from({ length: 3 }, () => f.service.complete(caller, receiptId, "203.0.113.1")),
      );
      expect(attempts.every((result) => result.ok)).toBe(true);
      expect([...f.rows.values()].filter((row) => row.status === "done")).toHaveLength(1);
      expect(f.spent()).toBe(caller.kind === "member" ? 1 : 0);
    },
  );

  it("keeps the guest limit accurate when separate videos complete concurrently", async () => {
    const f = fixture();
    for (const id of [receiptId, secondId, thirdId])
      await f.service.begin(guest, id, "203.0.113.1");
    const results = await Promise.all(
      [receiptId, secondId, thirdId].map((id) => f.service.complete(guest, id, "203.0.113.1")),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(2);
    expect([...f.rows.values()].filter((row) => row.status === "done")).toHaveLength(2);
  });

  it.each([
    { kind: "member", userId: "member-b" },
    { kind: "guest", key: "guest-b" },
  ] as Caller[])("rejects a receipt when its caller changes to $kind", async (changed) => {
    const f = fixture();
    await f.service.begin(guest, receiptId, "203.0.113.1");
    expect((await f.service.complete(changed, receiptId, "203.0.113.1")).ok).toBe(false);
    expect((await f.service.begin(changed, receiptId, "203.0.113.1")).ok).toBe(false);
    expect(f.rows.get(receiptId)?.status).toBe("reserved");
    expect(f.spent()).toBe(0);
  });

  it("does not settle without a started receipt", async () => {
    const f = fixture();
    expect((await f.service.complete(member, receiptId, "203.0.113.1")).ok).toBe(false);
    expect(f.spent()).toBe(0);
  });

  it("rolls back member spending if recording completion fails", async () => {
    const f = fixture();
    await f.service.begin(member, receiptId, "203.0.113.1");
    f.failCommit();
    await expect(f.service.complete(member, receiptId, "203.0.113.1")).rejects.toThrow(
      "commit failed",
    );
    expect(f.spent()).toBe(0);
    expect(f.rows.get(receiptId)?.status).toBe("reserved");
  });
});

it("keeps completion receipts out of the provider request quota", async () => {
  const store = createMemoryUsageStore();
  for (const status of ["reserved", "done"] as const) {
    await store.insert({
      id: crypto.randomUUID(),
      owner: "member:member-a",
      ip: "",
      task: "memberShortsDone",
      units: status === "done" ? 1 : 0,
      status,
      createdAt: now,
    });
  }
  expect(await store.countOwner("member:member-a", 0)).toBe(0);
});

it("counts a completed guest video against its completion address", async () => {
  const f = fixture();
  await f.service.begin(guest, receiptId, "203.0.113.1");
  await f.service.complete(guest, receiptId, "198.51.100.2");
  expect(f.rows.get(receiptId)?.ip).toBe("198.51.100.2");
});

it("does not bind a late start request to a different signed-in account", async () => {
  const caller = vi
    .spyOn(access, "resolveCaller")
    .mockResolvedValue({ kind: "member", userId: "member-b" });
  try {
    await expect(
      beginShortsCompletionRequest(new Request("https://example.com"), {
        requestId: receiptId,
        accountId: "member-a",
      }),
    ).resolves.toMatchObject({ ok: false });
  } finally {
    caller.mockRestore();
  }
});

it("does not move a member receipt to another member", async () => {
  const f = fixture();
  await f.service.begin(member, receiptId, "203.0.113.1");
  expect(
    (await f.service.complete({ kind: "member", userId: "member-b" }, receiptId, "203.0.113.1")).ok,
  ).toBe(false);
  expect(f.spent()).toBe(0);
});

it("starts an owner receipt only once when the initial response is retried", async () => {
  const f = fixture();
  const results = await Promise.all(
    Array.from({ length: 3 }, () => f.service.begin(member, receiptId, "203.0.113.1")),
  );
  expect(results.every((result) => result.ok)).toBe(true);
  expect(f.rows.size).toBe(1);
  expect(f.spent()).toBe(0);
});

it("starts and completes a free receipt while the browser still has a member session", async () => {
  const f = fixture();
  vi.stubEnv("SESSION_SECRET", "test-session-secret-value");
  const db = vi.spyOn(database, "getDb").mockReturnValue(f.db);
  const user = vi
    .spyOn(auth, "getUserFromRequest")
    .mockResolvedValue({ id: "member-a", email: "member@test", name: "member", grade: "member" });
  const blocked = vi.spyOn(auth, "isBlockedSession").mockResolvedValue(false);
  try {
    const cookie = access.issueGuestToken();
    const request = new Request("https://example.com/ai", {
      headers: {
        cookie: `mj_session=member; mj_guest=${cookie.value}`,
        "x-majungmul-mode": "guest",
      },
    });
    expect(
      await beginShortsCompletionRequest(request, { requestId: receiptId, accountId: null }),
    ).toMatchObject({ ok: true });
    expect(await completeShortsRequest(request, receiptId)).toMatchObject({ ok: true });
    expect(f.rows.get(receiptId)).toMatchObject({
      owner: `guest:${cookie.key}`,
      task: "guestShortsDone",
      status: "done",
    });
    expect(f.spent()).toBe(0);
  } finally {
    db.mockRestore();
    user.mockRestore();
    blocked.mockRestore();
    vi.unstubAllEnvs();
  }
});

it.each([member, guest])("starts server work only for the matching unspent $kind receipt", async caller => {
  const f = fixture();
  expect(await f.service.pending(caller, receiptId)).toBe(false);
  await f.service.begin(caller, receiptId, "203.0.113.1");
  expect(await f.service.pending(caller, receiptId)).toBe(true);
  expect(await f.service.pending(caller.kind === "member" ? guest : member, receiptId)).toBe(false);
  await f.service.complete(caller, receiptId, "203.0.113.1");
  expect(await f.service.pending(caller, receiptId)).toBe(false);
});
