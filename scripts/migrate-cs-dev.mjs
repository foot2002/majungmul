import { readFileSync } from "node:fs";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== "/majungmul_dev") {
  throw new Error("This command only migrates majungmul_dev.");
}
const sql = readFileSync(new URL("../deploy/rds/prod-cs-tables.sql", import.meta.url), "utf8");
const db = postgres(url, { max: 1, ssl: "require", connect_timeout: 10 });
try {
  await db.unsafe(sql);
  console.log("support tables are ready on majungmul_dev.");
} catch (error) {
  console.error("support migration failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
