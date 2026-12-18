import { afterEach, describe, expect, it } from "vitest";
import { temporaryPassword } from "./admin";
import { sendMail } from "./mail";

describe("temporary password mail", () => {
  const previous = {
    host: process.env["SMTP_HOST"],
    from: process.env["MAIL_FROM"],
    user: process.env["SMTP_USER"],
  };
  afterEach(() => {
    process.env["SMTP_HOST"] = previous.host;
    process.env["MAIL_FROM"] = previous.from;
    process.env["SMTP_USER"] = previous.user;
  });

  it("makes a 12 character password without ambiguous letters", () => {
    const password = temporaryPassword();
    expect(password).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789]{12}$/);
  });

  it("does not send when mail settings are missing", async () => {
    delete process.env["SMTP_HOST"];
    delete process.env["MAIL_FROM"];
    delete process.env["SMTP_USER"];
    await expect(sendMail({ to: "member@example.com", subject: "임시 비밀번호", text: "secret" })).resolves.toEqual({
      ok: false,
      error: "메일을 보낼 설정이 없어요. SMTP_HOST와 MAIL_FROM을 확인해 주세요.",
    });
  });
});
