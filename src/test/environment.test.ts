import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { developmentEnvironment } from "../lib/ai/environment.server";

const directories: string[] = [];
function directory() {
  const path = mkdtempSync(join(tmpdir(), "majungmul-env-"));
  directories.push(path);
  return path;
}
afterEach(() => directories.splice(0).forEach((path) => rmSync(path, { recursive: true })));
describe("development credential isolation", () => {
  it("loads the server-only Instagram webhook verification token", () => {
    const path = directory();
    writeFileSync(
      join(path, ".env_dev"),
      "INSTAGRAM_WEBHOOK_VERIFY_TOKEN=verification-only\nVITE_INSTAGRAM_WEBHOOK_VERIFY_TOKEN=never-browser",
    );
    expect(developmentEnvironment(path)).toEqual({
      APP_ENV: "dev",
      INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "verification-only",
    });
  });
  it("loads PortOne billing keys from .env_dev", () => {
    const path = directory();
    writeFileSync(
      join(path, ".env_dev"),
      "PORTONE_STORE_ID=store-example\nPORTONE_CHANNEL_KEY=channel-key-example\nPORTONE_API_SECRET=portone-secret-example\nPORTONE_WEBHOOK_SECRET=webhook-example\nBILLING_KEY_SECRET=billing-secret-value-32chars!!\nAPP_ORIGIN=http://localhost:5180\nVITE_PORTONE_API_SECRET=never-browser",
    );
    expect(developmentEnvironment(path)).toEqual({
      APP_ENV: "dev",
      PORTONE_STORE_ID: "store-example",
      PORTONE_CHANNEL_KEY: "channel-key-example",
      PORTONE_API_SECRET: "portone-secret-example",
      PORTONE_WEBHOOK_SECRET: "webhook-example",
      BILLING_KEY_SECRET: "billing-secret-value-32chars!!",
      APP_ORIGIN: "http://localhost:5180",
    });
  });
  it("loads Instagram Unified Login configuration from .env_dev", () => {
    const path = directory();
    writeFileSync(join(path, ".env_dev"), "INSTAGRAM_CONFIG_ID=123456789");
    expect(developmentEnvironment(path)).toEqual({
      APP_ENV: "dev",
      INSTAGRAM_CONFIG_ID: "123456789",
    });
  });
  it("does not load production credentials when the development file is missing", () => {
    const path = directory();
    writeFileSync(
      join(path, ".env"),
      "OPENAI_API_KEY=production-value\nDATABASE_URL=production-db",
    );
    expect(developmentEnvironment(path)).toEqual({ APP_ENV: "dev" });
  });
  it("reads the custom development file and filters out browser-prefixed and unrelated keys", () => {
    const path = directory();
    writeFileSync(join(path, ".env"), "OPENAI_API_KEY=production-value");
    writeFileSync(
      join(path, ".env_dev"),
      'OPENAI_API_KEY="development-value"\nDATABASE_URL=development-db\nREPLICATE_API_KEY=dev-replicate\nREPLICATE_VIDEO_MODEL=wan-video/wan-2.2-i2v-fast\nREPLICATE_VIDEO_RESOLUTION=480p\nAPP_ENV=prod\nVITE_SECRET=hidden\nPATH=unexpected',
    );
    expect(developmentEnvironment(path)).toEqual({
      OPENAI_API_KEY: "development-value",
      DATABASE_URL: "development-db",
      REPLICATE_API_KEY: "dev-replicate",
      REPLICATE_VIDEO_MODEL: "wan-video/wan-2.2-i2v-fast",
      REPLICATE_VIDEO_RESOLUTION: "480p",
      APP_ENV: "dev",
    });
  });
});
