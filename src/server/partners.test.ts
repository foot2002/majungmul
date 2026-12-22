import { describe, expect, it } from "vitest";
import { handlePartnerAdmin } from "./cs-http";
import { createMemoryPartnerStore, submitPartner } from "./partners";

const base = {
  company: "온기커피 본사",
  contactName: "김담당",
  phone: "010-0000-0000",
  email: "partner@company.com",
  type: "franchise",
  region: "서울 강남",
  storeCount: "3",
  body: "함께 소개하고 싶어요.",
  consent: true,
  honeypot: "",
  ipHash: "ip-a",
};

describe("partner leads", () => {
  it("rejects a lead without consent", async () => {
    const store = createMemoryPartnerStore();
    const saved = await submitPartner(store, { ...base, consent: false });
    expect(saved.ok).toBe(false);
    expect(store.rows).toHaveLength(0);
  });

  it("saves a consented lead and ignores a filled honeypot", async () => {
    const store = createMemoryPartnerStore();
    const saved = await submitPartner(store, base);
    expect(saved.ok).toBe(true);
    const ignored = await submitPartner(store, { ...base, honeypot: "bot" });
    expect(ignored).toEqual({ ok: true, ignored: true });
    expect(store.rows).toHaveLength(1);
  });

  it("saves an admin answer on a lead", async () => {
    const store = createMemoryPartnerStore();
    const saved = await submitPartner(store, base);
    expect(saved.ok).toBe(true);
    if (!saved.ok || saved.ignored) return;
    const answered = await store.saveAnswer(saved.lead.id, "이번 주 안에 연락드릴게요.", "admin@test.com");
    expect(answered?.answerBody).toBe("이번 주 안에 연락드릴게요.");
    expect(answered?.status).toBe("contacted");
  });

  it("blocks a non-admin from the partner admin API", async () => {
    const previous = process.env["ADMIN_EMAILS"];
    process.env["ADMIN_EMAILS"] = "boss@example.com";
    try {
      const denied = await handlePartnerAdmin(new Request("http://local/api/partners/admin"), {
        store: createMemoryPartnerStore(),
        email: "member@example.com",
      });
      expect(denied.status).toBe(403);
    } finally {
      process.env["ADMIN_EMAILS"] = previous;
    }
  });
});
