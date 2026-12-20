import { describe, expect, it } from "vitest";
import { FREE_MEMBER_POSTS } from "./billing-plans";
import { assignCreates, freePostGrant, periodStart, planPostWrites, postingBuckets, type LedgerRow, type PostGrant, type PostSnap } from "./post-quota";

const grant: PostGrant = { status: "active", period: "day", createLimit: 1, editLimit: 3 };
const now = new Date("2026-12-02T06:30:00.000Z"); // 2026-12-02 15:30 KST, Wednesday

function post(id: string, body: string, at = now.getTime()): PostSnap {
  return { id, at, drafts: { blog: { title: "제목", body } } };
}

describe("periodStart", () => {
  it("uses the Asia/Seoul calendar", () => {
    expect(periodStart("day", now).toISOString()).toBe("2026-12-01T15:00:00.000Z");
    expect(periodStart("week", now).toISOString()).toBe("2026-11-29T15:00:00.000Z");
    expect(periodStart("month", now).toISOString()).toBe("2026-11-30T15:00:00.000Z");
    expect(periodStart("year", now).toISOString()).toBe("2025-12-31T15:00:00.000Z");
    expect(periodStart("none", now).toISOString()).toBe("1970-01-01T00:00:00.000Z");
  });
});

describe("planPostWrites", () => {
  it("allows the first post of the day and records it", () => {
    const plan = planPostWrites({ grant, now, oldPosts: [], newPosts: [post("p1", "본문")], ledger: [] });
    expect(plan.ok).toBe(true);
    expect(plan.create.map((row) => row.postId)).toEqual(["p1"]);
  });

  it("rejects a second post in the same day", () => {
    const ledger: LedgerRow[] = [{ postId: "p1", createdAt: now, editCount: 0 }];
    const plan = planPostWrites({
      grant,
      now,
      oldPosts: [post("p1", "본문")],
      newPosts: [post("p1", "본문"), post("p2", "다른 글")],
      ledger,
    });
    expect(plan.ok).toBe(false);
    expect(plan.error).toContain("1건");
  });

  it("does not treat an existing post as a new create", () => {
    const existing = post("p1", "본문", now.getTime() - 86400000);
    const plan = planPostWrites({ grant, now, oldPosts: [existing], newPosts: [existing], ledger: [] });
    expect(plan.ok).toBe(true);
    expect(plan.create).toEqual([]);
    expect(plan.backfill).toHaveLength(1);
  });

  it("counts a draft change as one edit and stops after the limit", () => {
    const ledger: LedgerRow[] = [{ postId: "p1", createdAt: now, editCount: 3 }];
    const plan = planPostWrites({
      grant,
      now,
      oldPosts: [post("p1", "이전")],
      newPosts: [post("p1", "수정")],
      ledger,
    });
    expect(plan.ok).toBe(false);
    expect(plan.error).toContain("3번");
  });

  it("allows an edit while edits remain", () => {
    const ledger: LedgerRow[] = [{ postId: "p1", createdAt: now, editCount: 2 }];
    const plan = planPostWrites({
      grant,
      now,
      oldPosts: [post("p1", "이전")],
      newPosts: [post("p1", "수정")],
      ledger,
    });
    expect(plan.ok).toBe(true);
    expect(plan.edits).toEqual([{ postId: "p1", nextCount: 3 }]);
  });

  it("keeps older local posts when the cloud row does not exist yet", () => {
    const old = post("p-old", "예전", now.getTime() - 3 * 86400000);
    const plan = planPostWrites({
      grant,
      now,
      oldPosts: [],
      newPosts: [old],
      ledger: [],
      hadStoredState: false,
    });
    expect(plan.ok).toBe(true);
    expect(plan.create).toEqual([]);
    expect(plan.backfill.map((row) => row.postId)).toEqual(["p-old"]);
  });

  it("ignores example posts", () => {
    const plan = planPostWrites({
      grant,
      now,
      oldPosts: [],
      newPosts: [{ id: "ex1", example: true, drafts: { blog: { title: "", body: "예시" } } }],
      ledger: [],
    });
    expect(plan.ok).toBe(true);
    expect(plan.create).toEqual([]);
  });

  it("blocks creates and edits while the grant is inactive", () => {
    const plan = planPostWrites({
      grant: { ...grant, status: "inactive" },
      now,
      oldPosts: [],
      newPosts: [post("p1", "본문")],
      ledger: [],
    });
    expect(plan.ok).toBe(false);
    expect(plan.error).toContain("꺼져");
  });
});

describe("assignCreates", () => {
  const base = { id: "base", grant };
  const service = {
    id: "service-1",
    grant: { status: "active" as const, period: "month" as const, createLimit: 2, editLimit: 5 },
  };

  it("uses the member grant before a service grant", () => {
    const result = assignCreates({
      buckets: [base, service],
      now,
      creates: [{ postId: "p1", createdAt: now }],
      usage: [],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.assignments).toEqual([{ postId: "p1", createdAt: now, bucketId: "base" }]);
  });

  it("uses a service grant when the member grant for this period is full", () => {
    const result = assignCreates({
      buckets: [base, service],
      now,
      creates: [{ postId: "p2", createdAt: now }],
      usage: [{ bucketId: "base", createdAt: now }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.assignments[0]?.bucketId).toBe("service-1");
  });

  it("keeps service usage separate from the member grant", () => {
    const result = assignCreates({
      buckets: [base, service],
      now,
      creates: [{ postId: "p3", createdAt: now }],
      usage: [
        { bucketId: "base", createdAt: now },
        { bucketId: "service-1", createdAt: now },
        { bucketId: "service-1", createdAt: now },
      ],
    });
    expect(result.ok).toBe(false);
  });

  it("does not refill a free member's five post sets next year", () => {
    const lastYear = new Date("2025-06-02T03:00:00.000Z");
    const nextYear = new Date("2026-06-02T03:00:00.000Z");
    for (const period of ["year", "none"] as const) {
      const bucket = freePostGrant(
        { status: "active", period, createLimit: FREE_MEMBER_POSTS, editLimit: 3 },
        false,
      );
      expect(bucket.lifetime).toBe(true);
      const usage = Array.from({ length: FREE_MEMBER_POSTS }, () => ({ bucketId: "base", createdAt: lastYear }));
      const next = assignCreates({
        buckets: [{ id: "base", ...bucket }],
        now: nextYear,
        creates: [{ postId: "next", createdAt: nextYear }],
        usage,
      });
      expect(next.ok).toBe(false);
    }
  });
});

describe("postingBuckets", () => {
  const base = { id: "base", grant: { status: "active" as const, period: "year" as const, createLimit: 5, editLimit: 3 }, lifetime: true };
  const trial = { id: "trial", code: "trial", grant: { status: "active" as const, period: "year" as const, createLimit: 5, editLimit: 3 } };
  const basic = { id: "basic", code: "basic", grant: { status: "active" as const, period: "day" as const, createLimit: 1, editLimit: 3 }, monthlyLimit: 30 };

  it("uses the trial service for an unpaid member and does not add the base grant", () => {
    const buckets = postingBuckets(base, [trial]);
    const result = assignCreates({
      buckets,
      now,
      creates: [{ postId: "p1", createdAt: now }],
      usage: Array.from({ length: 5 }, (_, index) => ({ bucketId: "trial", createdAt: new Date(now.getTime() - (index + 1) * 86400000) })),
    });
    expect(buckets.map((bucket) => [bucket.id, bucket.grant.status, bucket.lifetime])).toEqual([["base", "inactive", true], ["trial", "active", true]]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("5회");
  });

  it("keeps a paid plan on its own period and leaves the trial unused", () => {
    const buckets = postingBuckets(base, [trial, basic]);
    const result = assignCreates({
      buckets,
      now,
      creates: [{ postId: "p2", createdAt: now }],
      usage: [{ bucketId: "basic", createdAt: now }],
    });
    expect(buckets.some((bucket) => bucket.code === "trial")).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("하루에는");
  });
});
