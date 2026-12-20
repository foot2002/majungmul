import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Explicit paths work on Node 22 and Windows without shell glob expansion.
const directory = new URL("./test/", import.meta.url);
const files = readdirSync(directory)
  .filter((file) => file.endsWith(".test.mjs"))
  .sort()
  .map((file) => fileURLToPath(new URL(file, directory)));
if (!files.length) throw new Error("No SNS test files found.");
const result = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
