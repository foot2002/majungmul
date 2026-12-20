import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: (async () => []) as unknown,
  user: null as { id: string; email: string; name: string; grade: "member" } | null,
}));

vi.mock("./auth", async (original) => {
  const actual = await original<typeof import("./auth")>();
  return { ...actual, getUserFromRequest: vi.fn(async () => state.user) };
});
vi.mock("@/server/auth", async (original) => {
  const actual = await original<typeof import("@/server/auth")>();
  return { ...actual, getUserFromRequest: vi.fn(async () => state.user) };
});
vi.mock("./db", () => ({ getDb: () => state.db, hasDatabaseUrl: () => true }));
vi.mock("@/server/db", () => ({ getDb: () => state.db, hasDatabaseUrl: () => true }));

import { billingMe } from "./billing-http";
import { handlePointsGet } from "@/routes/api/points";

function memberDb() {
  const sql: string[] = [];
  const tag = async (strings: TemplateStringsArray) => {
    const text = strings.join(" ");
    sql.push(text);
    if (/\balter table\b|\bcreate table\b|\bcreate index\b/i.test(text)) {
      throw new Error("must be owner of table services");
    }
    if (text.includes("information_schema")) return [{ ok: 1 }];
    if (text.includes("from member_service_grants")) {
      return [
        {
          id: "grant-1",
          status: "active",
          period: "year",
          point_period: "year",
          point_amount: 200,
          name: "체험",
          code: "trial",
        },
      ];
    }
    if (text.includes("from member_post_grants")) return [{ period: "year", create_limit: 5 }];
    if (text.includes("as used")) return [{ used: 0 }];
    if (text.includes("as today")) return [{ today: 0, month: 0 }];
    if (text.includes("from member_point_cycles")) return [{ charged: 200, spent: 0 }];
    return [];
  };
  return { db: tag, sql };
}

describe("logged-in billing and points", () => {
  beforeEach(() => {
    state.user = { id: "11111111-1111-1111-1111-111111111111", email: "member@example.com", name: "회원", grade: "member" };
  });

  it("returns 200 and the free plan without altering tables", async () => {
    const { db, sql } = memberDb();
    state.db = db;
    const points = await handlePointsGet(new Request("https://dev.maonai.co.kr/api/points"));
    const billing = await billingMe(new Request("https://dev.maonai.co.kr/api/billing/me"));
    expect(points.status).toBe(200);
    expect(billing.status).toBe(200);
    await expect(points.json()).resolves.toMatchObject({
      ok: true,
      points: { balance: 2, cost: 1 },
    });
    await expect(billing.json()).resolves.toMatchObject({
      ok: true,
      plan: null,
      usage: { postsLimit: 5, postsPeriod: "total", shortsLimit: 2, shortsRemaining: 2 },
    });
    expect(sql.some((text) => text.includes("insert into member_service_grants"))).toBe(true);
    expect(sql.some((text) => /alter table/i.test(text))).toBe(false);
  });

  it("does not write trial limits while reading billing me", async () => {
    const { db, sql } = memberDb();
    state.db = db;
    const billing = await billingMe(new Request("https://dev.maonai.co.kr/api/billing/me"));
    expect(billing.status).toBe(200);
    await expect(billing.json()).resolves.toMatchObject({
      ok: true,
      usage: { postsLimit: 5, shortsLimit: 2 },
    });
    expect(sql.some((text) => /\b(insert|update|delete)\b/i.test(text))).toBe(false);
  });
});
