import { describe, expect, it } from "vitest";
import {
  bestPolicy,
  fileKept,
  makeTurnMessage,
  serviceOpen,
  storageLimitMessage,
  type ServicePolicy,
} from "./service-access";

const now = new Date("2026-12-18T03:00:00.000Z");

function policy(patch: Partial<ServicePolicy> = {}): ServicePolicy {
  return {
    grantId: "g",
    code: "basic",
    name: "베이직",
    serviceStatus: "active",
    grantStatus: "active",
    startsAt: null,
    endsAt: null,
    storageLabel: "1GB",
    makePriority: "normal",
    ...patch,
  };
}

describe("service product access", () => {
  it("treats a stopped product or a closed date as unusable", () => {
    expect(serviceOpen(policy({ serviceStatus: "inactive" }), now)).toBe(false);
    expect(serviceOpen(policy({ grantStatus: "inactive" }), now)).toBe(false);
    expect(serviceOpen(policy({ endsAt: new Date("2026-12-17T14:59:59.999Z") }), now)).toBe(false);
    expect(serviceOpen(policy(), now)).toBe(true);
  });

  it("picks the highest open product and ignores top-ups", () => {
    const picked = bestPolicy(
      [
        policy({ code: "trial", name: "체험", storageLabel: "7일" }),
        policy({ code: "topup", name: "쇼츠 충전" }),
        policy({ code: "pro", name: "프로", storageLabel: "5GB", makePriority: "first" }),
        policy({ code: "basic", name: "베이직" }),
      ],
      now,
    );
    expect(picked?.code).toBe("pro");
  });

  it("blocks storage past the product size and keeps a 7-day file only inside the window", () => {
    expect(storageLimitMessage("1GB", 1024 * 1024 * 1024 - 10, 11)).toBe("사진·영상 보관은 1GB까지예요.");
    expect(storageLimitMessage("5GB", 100, 100)).toBeNull();
    expect(storageLimitMessage("7일", 999999999, 1)).toBeNull();
    expect(fileKept("7일", new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000), now)).toBe(false);
    expect(fileKept("7일", new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000), now)).toBe(true);
    expect(fileKept("1GB", new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), now)).toBe(true);
  });

  it("asks a normal member to wait only while a first member is being made", () => {
    expect(makeTurnMessage("normal", true)).toBe("먼저 만드는 회원이 있어요. 잠시 후 다시 시도해 주세요.");
    expect(makeTurnMessage("first", true)).toBeNull();
    expect(makeTurnMessage("normal", false)).toBeNull();
  });
});
