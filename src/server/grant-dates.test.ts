import { describe, expect, it } from "vitest";
import { defaultEndDay, grantCovers, kstEnd, kstStart, monthEndDay, parseGrantDates } from "./grant-dates";

describe("grant dates", () => {
  it("uses an inclusive Korean end date", () => {
    expect(defaultEndDay("2026-12-18", "month")).toBe("2027-01-17");
    expect(defaultEndDay("2026-12-18", "day")).toBe("2026-12-18");
    expect(monthEndDay("2026-12-18")).toBe("2026-12-31");
    const end = kstEnd("2026-12-18");
    expect(end && grantCovers(kstStart("2026-12-18"), end, new Date("2026-12-18T14:59:00.000Z"))).toBe(true);
    expect(end && grantCovers(kstStart("2026-12-18"), end, new Date("2026-12-18T15:00:00.000Z"))).toBe(false);
  });

  it("rejects an end date before the start date", () => {
    expect(parseGrantDates("2026-12-20", "2026-12-18")).toEqual({ error: "종료일은 시작일보다 빠를 수 없어요" });
  });
});
