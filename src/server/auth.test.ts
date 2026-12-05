import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./auth";

describe("password verification", () => {
  it("verifies scrypt hashes and rejects a wrong password", () => {
    const hash = hashPassword("test-password");
    expect(verifyPassword("test-password", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
  });
  it.each(["scrypt:", "scrypt:salt", "scrypt::abcd", "scrypt:salt:invalid"])(
    "rejects malformed stored hashes without throwing: %s",
    (hash) => expect(verifyPassword("test-password", hash)).toBe(false),
  );
});
