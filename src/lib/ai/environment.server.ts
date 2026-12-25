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
          "SNS_OAUTH_ORIGIN",
          "SNS_OFFICIAL_ROOT",
          "SNS_GRAPH_VERSION",
          "INSTAGRAM_CLIENT_ID",
          "INSTAGRAM_CLIENT_SECRET",
          "INSTAGRAM_CONFIG_ID",
          "INSTAGRAM_WEBHOOK_VERIFY_TOKEN",
          "THREADS_CLIENT_ID",
          "THREADS_CLIENT_SECRET",
          "FACEBOOK_CLIENT_ID",
          "FACEBOOK_CLIENT_SECRET",
          "GOOGLE_CLIENT_ID",
          "GOOGLE_CLIENT_SECRET",
          "APP_ENV",
          "S3_MEDIA_BUCKET",
          "S3_USE_INSTANCE_ROLE",
          "AWS_REGION",
          "AWS_PROFILE",
          "AWS_ACCESS_KEY_ID",
          "AWS_SECRET_ACCESS_KEY",
          "AWS_SESSION_TOKEN",
          "SMTP_HOST",
          "SMTP_PORT",
          "SMTP_USER",
          "SMTP_PASS",
          "MAIL_FROM",
          "ADMIN_EMAILS",
          "PORTONE_STORE_ID",
          "PORTONE_CHANNEL_KEY",
          "PORTONE_PAY_CHANNEL_KEY",
          "PORTONE_API_SECRET",
          "PORTONE_WEBHOOK_SECRET",
          "BILLING_KEY_SECRET",
          "BILLING_CRON_SECRET",
          "APP_ORIGIN",
        ].includes(key),
    ),
  );
}
