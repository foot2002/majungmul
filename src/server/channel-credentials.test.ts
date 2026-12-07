import { describe, expect, it } from "vitest";
import {
  credentialKey,
  decryptSecret,
  encryptSecret,
  resolveCredentialSecret,
  toPublicCredential,
} from "./channel-credentials";

describe("channel credential encryption", () => {
  it("round-trips a login and password without storing them in the cipher text", () => {
    const key = credentialKey("test-channel-secret");
    const login = encryptSecret("naver-boss", key);
    const password = encryptSecret("correct horse", key);
    expect(login.startsWith("v1:")).toBe(true);
    expect(login.includes("naver-boss")).toBe(false);
    expect(password.includes("correct horse")).toBe(false);
    expect(decryptSecret(login, key)).toBe("naver-boss");
    expect(decryptSecret(password, key)).toBe("correct horse");
  });

  it("uses a different ciphertext each time", () => {
    const key = credentialKey("test-channel-secret");
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });

  it("does not put the password in the value sent back to the browser", () => {
    expect(toPublicCredential("naver-boss")).toEqual({ loginId: "naver-boss", hasPassword: true });
    expect(JSON.stringify(toPublicCredential("naver-boss"))).not.toContain("password");
  });

  it("prefers the dedicated key over the session secret", () => {
    expect(
      resolveCredentialSecret({
        CHANNEL_CREDENTIAL_KEY: "dedicated",
        SESSION_SECRET: "session",
      }),
    ).toBe("dedicated");
    expect(resolveCredentialSecret({ SESSION_SECRET: "session" })).toBe("majungmul-channel:session");
  });
});
