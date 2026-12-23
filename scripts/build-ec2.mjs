import { spawn, spawnSync } from "node:child_process";

const child = spawn("npx", ["vite", "build"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NITRO_PRESET: "node-server" },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  if (code !== 0) process.exit(code ?? 1);
  const prepare = spawnSync(process.execPath, ["scripts/prepare-ec2-runtime.mjs"], {
    stdio: "inherit",
  });
  process.exit(prepare.status ?? 1);
});
