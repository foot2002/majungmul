import { beforeEach, describe, expect, it, vi } from "vitest";
import { FREE_GUEST_LIMIT, FREE_MEMBER_POSTS, FREE_SHORTS } from "@/billing/plans";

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

import { createPostgresUsageStore } from "./ai-usage";
import { billingMe } from "./billing-http";
import { GUEST_SHORTS_LIMIT } from "./guest-shorts";
import { freeTrialCreateLimit, postingBuckets, readPostQuota, trialCreateLimitForRead } from "./post-quota";
import { shortCount } from "./points";

const USER = "11111111-1111-1111-1111-111111111111";
const TRIAL_GRANT = "22222222-2222-2222-2222-222222222222";

function quotaDb(trialCreateLimit: number) {
  const tag = async (strings: TemplateStringsArray) => {
    const text = strings.join(" ");
    if (text.includes("from shop_state")) return [];
    if (text.includes("from member_post_grants")) {
      return [{ status: "active", period: "year", create_limit: 5, edit_limit: 3 }];
    }
    if (text.includes("from member_service_grants") && text.includes("left join services")) {
      return [
        {
          id: TRIAL_GRANT,
          status: "active",
          period: "year",
          create_limit: trialCreateLimit,
          edit_limit: 3,
          starts_at: null,
          ends_at: null,
          code: "trial",
          service_status: "active",
          monthly_post_limit: 0,
          storage_label: "7일",
          make_priority: "normal",
        },
      ];
    }
    if (text.includes("from member_service_grants") && text.includes("join services")) {
      if (text.includes("s.name") && !text.includes("point_amount")) return [{ id: TRIAL_GRANT, name: "체험" }];
      return [
        {
          id: TRIAL_GRANT,
          status: "active",
          period: "year",
          point_period: "year",
          point_amount: 200,
          name: "체험",
          code: "trial",
          service_status: "active",
        },
      ];
    }
    if (text.includes("from member_post_ledger") && text.includes("post_id")) {
      return [{ post_id: "post-1", created_at: new Date("2026-12-18T00:00:00.000Z"), edit_count: 0, grant_source: "service", service_grant_id: TRIAL_GRANT }];
    }
    if (text.includes("from member_post_ledger")) return [{ used: 1, today: 0, month: 1 }];
    if (text.includes("from member_point_cycles")) return [{ charged: 200, spent: 0 }];
    if (text.includes("from member_point_topups")) return [];
    if (text.includes("from subscriptions")) return [];
    if (text.includes("from billing_customers")) return [];
    if (text.includes("from payments")) return [];
    if (text.includes("from services where code = 'trial'")) return [{ create_limit: trialCreateLimit }];
    if (text.includes("from free_use_policy")) return [{ create_limit: 5 }];
    return [];
  };
  return tag;
}

describe("free quota parity", () => {
  beforeEach(() => {
    state.user = { id: USER, email: "member@example.com", name: "회원", grade: "member" };
  });

  it("keeps free members, guests, and shorts on the same published limits", () => {
    expect(FREE_MEMBER_POSTS).toBe(5);
    expect(FREE_GUEST_LIMIT).toBe(5);
    expect(FREE_SHORTS).toBe(2);
    expect(GUEST_SHORTS_LIMIT).toBe(2);
  });

  it("reads a zero as five only for an open free-trial grant", () => {
    expect(trialCreateLimitForRead("trial", "active", "active", 0)).toBe(5);
    expect(trialCreateLimitForRead("basic", "active", "active", 0)).toBe(0);
    expect(trialCreateLimitForRead("pro", "active", "active", 0)).toBe(0);
    expect(trialCreateLimitForRead("trial", "inactive", "active", 0)).toBe(0);
    expect(trialCreateLimitForRead("trial", "active", "stopped", 0)).toBe(0);
    expect(freeTrialCreateLimit(0)).toBe(5);
    const base = { id: "base", grant: { status: "active" as const, period: "year" as const, createLimit: 5, editLimit: 3 }, lifetime: true };
    const trial = {
      id: "trial",
      code: "trial",
      grant: { status: "active" as const, period: "year" as const, createLimit: freeTrialCreateLimit(0), editLimit: 3 },
    };
    const buckets = postingBuckets(base, [trial]);
    expect(buckets.find((bucket) => bucket.code === "trial")?.grant.createLimit).toBe(5);
  });

  it("returns the same free-member five and shorts two from post quota and billing me", async () => {
    state.db = quotaDb(0);
    const quota = await readPostQuota(state.db as never, USER, { posts: [] });
    const billing = await billingMe(new Request("https://dev.maonai.co.kr/api/billing/me"));
    const me = (await billing.json()) as { usage: { postsLimit: number; shortsLimit: number } };
    expect(quota.createLimit).toBe(FREE_MEMBER_POSTS);
    expect(quota.remaining).toBe(4);
    expect(quota.created).toBe(1);
    expect(shortCount(200)).toBe(FREE_SHORTS);
    expect(me.usage.postsLimit).toBe(FREE_MEMBER_POSTS);
    expect(me.usage.shortsLimit).toBe(FREE_SHORTS);
    expect(quota.createLimit).toBe(me.usage.postsLimit);
  });

  it("keeps the guest five when the trial service row is zero", async () => {
    state.db = quotaDb(0);
    const store = createPostgresUsageStore(state.db as never);
    await expect(store.guestLimit()).resolves.toBe(FREE_GUEST_LIMIT);
  });
});
