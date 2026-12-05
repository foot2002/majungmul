import { describe, expect, it } from "vitest";
import { freeQuotaView, isFreeKey, readFreeKey } from "./free-quota";

describe("free use quota", () => {
  it("accepts only a browser key shaped like a uuid", () => {
    expect(isFreeKey("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isFreeKey("shared")).toBe(false);
    expect(isFreeKey("")).toBe(false);
  });

  it("reads the free key from the browser cookie", () => {
    const request = new Request("http://localhost/api/free/quota", {
      headers: { cookie: "mj_session=abc; mj_free_key=11111111-1111-4111-8111-111111111111" },
    });
    expect(readFreeKey(request)).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("counts remaining generations against the admin limit", () => {
    expect(freeQuotaView(10, 0)).toEqual({ limit: 10, used: 0, remaining: 10 });
    expect(freeQuotaView(10, 10)).toEqual({ limit: 10, used: 10, remaining: 0 });
    expect(freeQuotaView(3, 9).remaining).toBe(0);
  });
});
