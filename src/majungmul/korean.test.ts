import { describe, expect, it } from "vitest";
import { eulReul, eunNeun } from "./korean";

describe("korean particles", () => {
  it("picks the particle from the last syllable", () => {
    expect(eulReul("설명")).toBe("을");
    expect(eulReul("정보")).toBe("를");
    expect(eunNeun("유튜브 쇼츠")).toBe("는");
    expect(eunNeun("인스타그램")).toBe("은");
    expect(eunNeun("스레드")).toBe("는");
  });
});
