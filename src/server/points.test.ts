import { describe, expect, it } from "vitest";
import { parsePointAmount, SHORTS_POINT_COST } from "./points";
import { periodStart } from "./post-quota";

describe("shorts points", () => {
  it("charges a fixed shorts cost", () => {
    expect(SHORTS_POINT_COST).toBe(100);
  });

  it("accepts a period point grant", () => {
    expect(parsePointAmount(1000)).toBe(1000);
    expect(parsePointAmount(-1)).toBeNull();
    expect(parsePointAmount(1.5)).toBeNull();
  });

  it("starts a new day period at Seoul midnight so leftover points expire", () => {
    const before = periodStart("day", new Date("2026-12-14T14:59:00.000Z"));
    const after = periodStart("day", new Date("2026-12-14T15:00:00.000Z"));
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });
});
