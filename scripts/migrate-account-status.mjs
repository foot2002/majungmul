import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== "/majungmul_dev") throw new Error("This command only migrates majungmul_dev.");
const db = postgres(url, { max: 1, ssl: "require", connect_timeout: 10 });
try {
  await db.unsafe(`
    alter table users add column if not exists account_status text not null default 'active';
    do $$
    begin
      if not exists (select 1 from pg_constraint where conname = 'users_account_status_check') then
        alter table users add constraint users_account_status_check check (account_status in ('active', 'blocked'));
      end if;
    end $$;
  `);
  console.log("account_status is ready.");
} catch (error) {
  console.error("account status migration failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
