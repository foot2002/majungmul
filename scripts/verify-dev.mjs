import { spawnSync } from "node:child_process";

const checks = [
  [process.execPath, ["--test", "scripts/test/release-dev.test.mjs", "scripts/test/dev-supervisor.test.mjs", "scripts/test/update-dev-domain.test.mjs", "scripts/test/prepare-ec2-runtime.test.mjs"]],
  ["npm", ["test"]],
  ["npx", ["tsc", "--noEmit"]],
  ["npm", ["run", "sns:test"]],
  // Avoid simultaneous Chrome startups failing before fixture assertions run.
  [process.execPath, ["--test", "--test-concurrency=1", "tools/sns-connector/test/remote-controls.test.mjs", "tools/sns-connector/test/remote.test.mjs", "tools/sns-connector/test/remote-auth-trace.test.mjs", "tools/sns-connector/test/remote-social.test.mjs", "tools/sns-connector/test/social-browser.test.mjs"], { SNS_BROWSER_TEST: "1" }],
];
for (const [command, args, extra] of checks) {
  // cmd.exe splits an unquoted path at the space in "C:\Program Files".
  const executable = command.includes(" ") ? `"${command}"` : command;
  const result = spawnSync(executable, args, {
    stdio: "inherit", env: { ...process.env, ...extra }, shell: process.platform === "win32",
  });
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
console.log("Development checks passed. Browser tests use fixtures; actual Naver authentication is not certified by these tests.");
