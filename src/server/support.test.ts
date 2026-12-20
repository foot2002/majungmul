import { describe, expect, it } from "vitest";
import { handleSupportAdmin } from "./support-http";
import { createMemorySupportStore, isSupportAdmin, submitInquiry } from "./support";

const base = {
  userId: null as string | null,
  guestId: "guest-a",
  category: "bug",
  body: "쇼츠 만들기가 중간에 멈춰요.",
  replyEmail: "guest@example.com",
  attachments: [],
  context: { shop: "온기카페" },
  ipHash: "ip-a",
  honeypot: "",
  guestConsent: true,
};

describe("support inquiries", () => {
  it("saves an inquiry and stops the sixth one from the same guest or IP", async () => {
    const store = createMemorySupportStore();
    for (let i = 0; i < 5; i += 1) {
      const saved = await submitInquiry(store, { ...base, body: `쇼츠 만들기가 중간에 멈춰요 ${i}` });
      expect(saved.ok).toBe(true);
    }
    const blocked = await submitInquiry(store, base);
    expect(blocked.ok).toBe(false);
    expect(store.rows).toHaveLength(5);
  });

  it("does not save a filled honeypot", async () => {
    const store = createMemorySupportStore();
    const saved = await submitInquiry(store, { ...base, honeypot: "bot" });
    expect(saved).toEqual({ ok: true, ignored: true });
    expect(store.rows).toHaveLength(0);
  });

  it("keeps one guest from reading another guest inquiry", async () => {
    const store = createMemorySupportStore();
    const saved = await submitInquiry(store, base);
    if (!saved.ok || saved.ignored) throw new Error("save failed");
    expect(await store.getMine(saved.inquiry.id, { userId: null, guestId: "guest-b" })).toBeNull();
    expect(await store.listMine({ userId: null, guestId: "guest-b" })).toHaveLength(0);
    expect(await store.getMine(saved.inquiry.id, { userId: null, guestId: "guest-a" })).not.toBeNull();
  });

  it("treats only ADMIN_EMAILS as support admins", () => {
    expect(isSupportAdmin("boss@example.com", "boss@example.com, other@example.com")).toBe(true);
    expect(isSupportAdmin("member@example.com", "boss@example.com")).toBe(false);
    expect(isSupportAdmin("boss@example.com", "")).toBe(false);
  });

  it("blocks a non-admin from the admin inquiry API", async () => {
    const previous = process.env["ADMIN_EMAILS"];
    process.env["ADMIN_EMAILS"] = "boss@example.com";
    try {
      const store = createMemorySupportStore();
      const denied = await handleSupportAdmin(new Request("http://local/api/support/admin"), {
        store,
        email: "member@example.com",
      });
      expect(denied.status).toBe(403);
      const allowed = await handleSupportAdmin(new Request("http://local/api/support/admin?status=received"), {
        store,
        email: "boss@example.com",
      });
      expect(allowed.status).toBe(200);
    } finally {
      process.env["ADMIN_EMAILS"] = previous;
    }
  });
});
