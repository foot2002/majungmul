import { describe, expect, it } from "vitest";
import type { getDb } from "./db";
import { readPointBalance, spendPoints } from "./points";

type Sql = ReturnType<typeof getDb>;

function memoryPoints(pointAmount: number) {
  const cycles = new Map<number, { charged: number; spent: number }>();
  const topups = [
    { id: "old", remaining: 5, created_at: new Date("2026-05-02T00:00:00.000Z") },
    { id: "expired", remaining: 5, created_at: new Date("2026-03-01T00:00:00.000Z") },
  ];
  const spent: string[] = [];
  let pointLock = Promise.resolve();
  let releasePointLock: (() => void) | undefined;
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join(" ");
    // The application role can use existing tables but does not own them.
    if (/^\s*(alter|create|drop|grant|revoke|truncate)\b/i.test(text)) {
      throw Object.assign(new Error("must be owner of table services"), { code: "42501" });
    }
    if (text.includes("from users") && text.includes("for update")) {
      const previous = pointLock;
      let release!: () => void;
      pointLock = new Promise(resolve => { release = resolve; });
      await previous;
      releasePointLock = release;
      return [{ id: values[0] }];
    }
    if (text.includes("information_schema.columns")) return [{ exists: 1 }];
    if (text.includes("from member_service_grants")) {
      return [
        {
          id: "grant-1",
          status: "active",
          period: "day",
          point_period: "month",
          point_amount: pointAmount,
          name: "베이직",
        },
      ];
    }
    if (text.includes("insert into member_point_cycles")) {
      const start = new Date(values[2] as string | Date).getTime();
      if (!cycles.has(start)) cycles.set(start, { charged: Number(values[3]), spent: 0 });
      return [];
    }
    if (text.includes("from member_point_cycles")) {
      const start = new Date(values[1] as string | Date).getTime();
      const cycle = cycles.get(start) || { charged: 0, spent: 0 };
      return [cycle];
    }
    if (text.includes("from member_point_topups")) {
      return topups
        .filter((item) => item.remaining > 0)
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
    }
    if (text.includes("update member_point_cycles")) {
      const take = Number(values[0]);
      const start = new Date(values[2] as string).getTime();
      const cycle = cycles.get(start);
      if (!cycle || cycle.charged - cycle.spent < take) return [];
      cycle.spent += take;
      spent.push(`cycle:${take}`);
      return [];
    }
    if (text.includes("update member_point_topups")) {
      const take = Number(values[0]);
      const topup = topups.find((item) => item.id === values[1]);
      if (!topup || topup.remaining < take) return [];
      topup.remaining -= take;
      spent.push(`topup:${topup.id}:${take}`);
      return [];
    }
    return [];
  };
  const db = Object.assign(tag, {
    begin: async (run: (tx: Sql) => Promise<unknown>) => {
      try { return await run(tag as unknown as Sql); }
      finally { releasePointLock?.(); releasePointLock = undefined; }
    },
  });
  return { db: db as unknown as Sql, cycles, topups, spent };
}

describe("spendPoints order and monthly refill", () => {
  it("reads the balance with data permissions and no table ownership", async () => {
    const { db } = memoryPoints(4);
    const result = await readPointBalance(db, "user-1", new Date("2026-05-15T03:00:00.000Z"));

    expect(result.balance).toBe(9);
    expect(result.cost).toBe(1);
    expect(result.after).toBe(8);
    expect(result.grants[0]).toMatchObject({ charged: 4, spent: 0, remaining: 4 });
    expect(result.topupRemaining).toBe(5);
  });

  it("spends this period's shorts before the oldest top-up", async () => {
    const { db, topups, spent } = memoryPoints(4);
    const result = await spendPoints(db, "user-1", 6, new Date("2026-05-15T03:00:00.000Z"));
    expect(result.ok).toBe(true);
    expect(spent).toEqual(["cycle:4", "topup:old:2"]);
    expect(topups.find((item) => item.id === "old")?.remaining).toBe(3);
    expect(topups.find((item) => item.id === "expired")?.remaining).toBe(5);
  });

  it("opens a new cycle at 00:00 KST on the first and drops last month's top-ups", async () => {
    const { db, cycles, topups } = memoryPoints(4);
    const april = new Date("2026-04-30T14:59:00.000Z");
    const spentApril = await spendPoints(db, "user-1", 1, april);
    expect(spentApril.ok).toBe(true);
    const may = new Date("2026-04-30T15:00:00.000Z");
    const balance = await readPointBalance(db, "user-1", may);
    const grant = balance.grants[0];
    expect(grant?.charged).toBe(4);
    expect(grant?.spent).toBe(0);
    expect(grant?.remaining).toBe(4);
    expect(cycles.size).toBe(2);
    expect(topups.map((item) => item.remaining)).toEqual([5, 5]);
    expect(balance.topupRemaining).toBe(5);
  });
});


it("does not report two successful spends when concurrent videos share the last allowance", async () => {
  const { db, spent } = memoryPoints(0);
  const results = await Promise.all([
    spendPoints(db, "user-1", 4, new Date("2026-05-15T03:00:00.000Z")),
    spendPoints(db, "user-1", 4, new Date("2026-05-15T03:00:00.000Z")),
  ]);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(spent).toEqual(["topup:old:4"]);
});
