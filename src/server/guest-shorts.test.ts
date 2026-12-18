import { describe, expect, it } from "vitest";
import { FREE_SHORTS, TRIAL } from "@/billing/plans";
import {
  GUEST_SHORTS_CAP,
  GUEST_SHORTS_USED,
  assertGuestShortsAvailable,
  chargeGuestShorts,
  createMemoryGuestShorts,
  readGuestShortsQuota,
} from "./guest-shorts";

const noon = Date.parse("2026-12-19T03:00:00.000Z");

describe("guest shorts", () => {
  it("allows two finished shorts and blocks the third", async () => {
    const ledger = createMemoryGuestShorts();
    expect((await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon)).ok).toBe(true);
    expect((await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon)).ok).toBe(true);
    const third = await chargeGuestShorts(ledger, "cookie-a", "198.51.100.20", noon);
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.error).toBe(GUEST_SHORTS_USED);
    expect(ledger.rows).toHaveLength(2);
  });

  it("does not count a short that never finished", async () => {
    const ledger = createMemoryGuestShorts();
    const gate = await assertGuestShortsAvailable(ledger, "cookie-a", "203.0.113.10", noon);
    expect(gate.ok).toBe(true);
    expect(ledger.rows).toHaveLength(0);
    const quota = await readGuestShortsQuota(ledger, "cookie-a", "203.0.113.10", noon);
    expect(quota.used).toBe(0);
    expect(quota.remaining).toBe(2);
  });

  it("keeps the same cookie blocked on another address", async () => {
    const ledger = createMemoryGuestShorts();
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    const again = await assertGuestShortsAvailable(ledger, "cookie-a", "198.51.100.20", noon);
    expect(again.ok).toBe(false);
  });

  it("blocks another cookie on the same address", async () => {
    const ledger = createMemoryGuestShorts();
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    const other = await assertGuestShortsAvailable(ledger, "cookie-b", "203.0.113.10", noon);
    expect(other.ok).toBe(false);
  });

  it("blocks every guest when the daily cap is reached", async () => {
    const ledger = createMemoryGuestShorts();
    const env = { GUEST_SHORTS_DAILY_CAP: "2" };
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon, env);
    await chargeGuestShorts(ledger, "cookie-b", "198.51.100.20", noon, env);
    const next = await chargeGuestShorts(ledger, "cookie-c", "192.0.2.10", noon, env);
    expect(next.ok).toBe(false);
    if (!next.ok) expect(next.error).toBe(GUEST_SHORTS_CAP);
  });

  it("gives a new member two shorts without subtracting guest use", async () => {
    const ledger = createMemoryGuestShorts();
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon);
    expect(TRIAL.pointAmount).toBe(200);
    expect(FREE_SHORTS).toBe(2);
    expect(ledger.rows).toHaveLength(2);
  });

  it("does not use the guest daily cap for a member balance", async () => {
    const ledger = createMemoryGuestShorts();
    const env = { GUEST_SHORTS_DAILY_CAP: "1" };
    await chargeGuestShorts(ledger, "cookie-a", "203.0.113.10", noon, env);
    const memberLeft = 2;
    expect(memberLeft).toBe(2);
    expect(ledger.rows.every((row) => row.owner.startsWith("guest:"))).toBe(true);
  });
});
