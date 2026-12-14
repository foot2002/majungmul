import { describe, expect, it } from "vitest";
import { clientAddress, freeQuotaView, isFreeKey, normalizeIp, readFreeKey } from "./free-quota";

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

  it("keeps a public address and ignores a spoofed forwarding prefix", () => {
    expect(normalizeIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeIp("not-an-ip")).toBe("");
    const request = new Request("http://localhost/api/free/quota", {
      headers: {
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.20, 203.0.113.10",
      },
    });
    expect(clientAddress(request)).toBe("203.0.113.10");
    const proxied = new Request("http://localhost/api/free/quota", {
      headers: { "x-forwarded-for": "198.51.100.20, 203.0.113.10" },
    });
    expect(clientAddress(proxied)).toBe("203.0.113.10");
  });

  it("counts remaining generations against the admin limit", () => {
    expect(freeQuotaView(10, 0)).toEqual({ limit: 10, used: 0, remaining: 10 });
    expect(freeQuotaView(10, 10)).toEqual({ limit: 10, used: 10, remaining: 0 });
    expect(freeQuotaView(3, 9).remaining).toBe(0);
  });
});
