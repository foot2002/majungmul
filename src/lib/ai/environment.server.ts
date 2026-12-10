import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** Local development never falls back to production credentials in .env. */
export function developmentEnvironment(directory: string): Record<string, string> {
  const path = join(directory, ".env_dev");
  const values = existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
  return Object.fromEntries(
    Object.entries({ ...values, APP_ENV: "dev" }).filter(
      ([key]) =>
        key.startsWith("LLM_") ||
        [
          "ANTHROPIC_API_KEY",
          "ANTHROPIC_WORKSPACE_ID",
          "OPENAI_API_KEY",
          "FAL_KEY",
          "REPLICATE_API_TOKEN",
          "REPLICATE_API_KEY",
          "REPLICATE_VIDEO_MODEL",
          "REPLICATE_VIDEO_RESOLUTION",
          "DATABASE_URL",
          "SESSION_COOKIE_NAME",
          "SESSION_SECRET",
          "CHANNEL_CREDENTIAL_KEY",
          "ADMIN_EMAILS",
          "APP_ENV",
          "S3_MEDIA_BUCKET",
          "S3_USE_INSTANCE_ROLE",
          "AWS_REGION",
          "AWS_PROFILE",
          "AWS_ACCESS_KEY_ID",
          "AWS_SECRET_ACCESS_KEY",
          "AWS_SESSION_TOKEN",
        ].includes(key),
    ),
  );
}
