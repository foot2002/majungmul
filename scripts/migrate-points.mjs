import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing");
const db = postgres(url, {
  max: 1,
  ssl: /sslmode=disable/i.test(url) ? false : "require",
  connect_timeout: 10,
});
try {
  const serviceColumn = await db`
    select 1 from information_schema.columns
    where table_name = 'services' and column_name = 'point_amount'
  `;
  const grantColumn = await db`
    select 1 from information_schema.columns
    where table_name = 'member_service_grants' and column_name = 'point_amount'
  `;
  await db`alter table services add column if not exists point_amount integer not null default 0`;
  await db`alter table member_service_grants add column if not exists point_amount integer not null default 0`;
  if (!serviceColumn.length) {
    await db`update services set point_amount = create_limit * 100 where point_amount = 0 and create_limit > 0`;
  }
  if (!grantColumn.length) {
    await db`update member_service_grants set point_amount = create_limit * 100 where point_amount = 0 and create_limit > 0`;
  }
  await db`
    create table if not exists member_point_cycles (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references users(id) on delete cascade,
      service_grant_id uuid not null references member_service_grants(id) on delete cascade,
      period_start timestamptz not null,
      charged integer not null default 0 check (charged >= 0),
      spent integer not null default 0 check (spent >= 0),
      updated_at timestamptz not null default now(),
      unique (service_grant_id, period_start)
    )
  `;
  const cols = await db`
    select table_name from information_schema.columns
    where column_name = 'point_amount'
    order by table_name
  `;
  console.log("POINT_SCHEMA_OK", cols.map((row) => row.table_name).join(","));
} catch (error) {
  console.error("POINT_SCHEMA_FAIL", error.code || error.name, error.message);
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
