import { readFile } from "node:fs/promises";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== "/majungmul_dev") throw new Error("This command only migrates majungmul_dev.");
const db = postgres(url, { max: 1, ssl: "require", connect_timeout: 10 });
try {
  await db.unsafe(await readFile(new URL("../deploy/rds/ai-usage.sql", import.meta.url), "utf8"));
  console.log("Development ai_usage schema is ready.");
} catch (error) {
  console.error("AI usage migration failed:", error.code || error.name);
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 2 });
}
