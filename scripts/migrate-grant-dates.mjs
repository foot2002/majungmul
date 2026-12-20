import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== "/majungmul_dev") throw new Error("This command only migrates majungmul_dev.");
const db = postgres(url, { max: 1, ssl: "require", connect_timeout: 10 });
try {
  await db.unsafe(`
    alter table member_service_grants add column if not exists starts_at timestamptz;
    alter table member_service_grants add column if not exists ends_at timestamptz;
    alter table payments add column if not exists period_end timestamptz;
  `);
  console.log("grant dates are ready.");
} catch (error) {
  console.error("grant date migration failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
