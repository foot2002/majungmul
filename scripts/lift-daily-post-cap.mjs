import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing");
const db = postgres(url, {
  max: 1,
  ssl: /sslmode=disable/i.test(url) ? false : "require",
  connect_timeout: 10,
});
try {
  await db`alter table member_post_grants alter column create_limit set default 1000`;
  await db`alter table site_member_defaults alter column create_limit set default 1000`;
  const defaults = await db`
    update site_member_defaults
    set create_limit = 1000, updated_at = now()
    where id = 1 and period = 'day' and create_limit <= 1
    returning create_limit
  `;
  const grants = await db`
    update member_post_grants
    set create_limit = 1000, updated_at = now()
    where period = 'day' and create_limit <= 1
    returning user_id
  `;
  console.log("DAILY_CAP_LIFTED", `defaults=${defaults.length}`, `members=${grants.length}`);
} catch (error) {
  console.error("DAILY_CAP_FAIL", error.code || error.name, error.message);
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
