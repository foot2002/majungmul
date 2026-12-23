import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Nitro traces native packages for the build machine. Let the target server's
// npm install select canvas's optional binary for its own OS, CPU and libc.
const file = join(process.argv[2] || ".output/server", "package.json");
if (existsSync(file)) {
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  if (manifest.dependencies?.["@napi-rs/canvas"]) {
    for (const name of Object.keys(manifest.dependencies)) {
      if (name.startsWith("@napi-rs/canvas-")) delete manifest.dependencies[name];
    }
    writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  }
}
