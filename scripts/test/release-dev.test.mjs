import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../../deploy/ec2/release-dev.sh");
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "mj-release-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin.git"), cwd = join(root, "repo"), bin = join(root, "bin");
  execFileSync("git", ["init", "--bare", origin], { stdio: "ignore" });
  execFileSync("git", ["clone", origin, cwd], { stdio: "ignore" });
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("config", "user.name", "Release Test");
  git("config", "user.email", "release@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", join(root, "no-hooks"));
  git("switch", "-c", "dev");
  mkdirSync(join(cwd, "deploy/ec2"), { recursive: true });
  writeFileSync(join(cwd, "deploy/ec2/deploy.sh"), `#!/usr/bin/env bash
set -euo pipefail
[[ $(git branch --show-current) == dev ]]
[[ $(git rev-parse HEAD) == $(git rev-parse origin/dev) ]]
[[ $(git rev-parse 'HEAD^{tree}') == "$MAJUNGMUL_VERIFIED_TREE" ]]
git rev-parse HEAD > "$RELEASE_TEST_RESULT"
exit "\${RELEASE_TEST_DEPLOY_EXIT:-0}"
`);
  writeFileSync(join(cwd, "base.txt"), "base\n");
  git("add", "."); git("commit", "-m", "base"); git("push", "-u", "origin", "dev");
  const initial = git("rev-parse", "dev");
  git("switch", "-c", "feature/test");
  writeFileSync(join(cwd, "feature.txt"), "feature\n");
  git("add", "."); git("commit", "-m", "feature");
  const feature = git("rev-parse", "HEAD");
  mkdirSync(bin);
  writeFileSync(join(bin, "npm"), '#!/usr/bin/env bash\n[[ "$*" == "run verify:dev" ]] || exit 99\nexit "${RELEASE_TEST_VERIFY_EXIT:-0}"\n', { mode: 0o755 });
  const resultFile = join(root, "deployed-commit");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, MAJUNGMUL_SSH_KEY: "", RELEASE_TEST_RESULT: resultFile };
  const run = (extra = {}) => spawnSync("bash", [script], { cwd, env: { ...env, ...extra }, encoding: "utf8" });
  return { cwd, git, initial, feature, run, resultFile };
}

test("validates and merges locally, pushes dev, deploys that commit and returns to the feature branch", t => {
  const f = setup(t), result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(f.git("branch", "--show-current"), "feature/test");
  assert.equal(f.git("status", "--porcelain"), "");
  assert.equal(f.git("rev-parse", "origin/dev"), f.git("rev-parse", "dev"));
  assert.equal(f.git("rev-parse", "origin/feature/test"), f.feature);
  assert.equal(readFileSync(f.resultFile, "utf8").trim(), f.git("rev-parse", "dev"));
  assert.equal(f.git("rev-parse", "dev^{tree}"), f.git("rev-parse", "feature/test^{tree}"));
});

test("failed validation aborts the uncommitted merge and never pushes or deploys dev", t => {
  const f = setup(t), result = f.run({ RELEASE_TEST_VERIFY_EXIT: "1" });
  assert.notEqual(result.status, 0);
  assert.equal(f.git("branch", "--show-current"), "feature/test");
  assert.equal(f.git("status", "--porcelain"), "");
  assert.equal(f.git("rev-parse", "dev"), f.initial);
  assert.equal(f.git("rev-parse", "origin/dev"), f.initial);
  assert.throws(() => readFileSync(f.resultFile));
});

test("uncommitted local changes are preserved without changing dev", t => {
  const f = setup(t);
  writeFileSync(join(f.cwd, "feature.txt"), "uncommitted change\n");
  assert.notEqual(f.run().status, 0);
  assert.equal(readFileSync(join(f.cwd, "feature.txt"), "utf8"), "uncommitted change\n");
  assert.equal(f.git("branch", "--show-current"), "feature/test");
  assert.equal(f.git("rev-parse", "dev"), f.initial);
});

test("deployment failure preserves the pushed merge and restores the feature branch for a safe retry", t => {
  const f = setup(t), result = f.run({ RELEASE_TEST_DEPLOY_EXIT: "42" });
  assert.equal(result.status, 42);
  assert.equal(f.git("branch", "--show-current"), "feature/test");
  assert.equal(f.git("rev-parse", "dev"), f.git("rev-parse", "origin/dev"));
  assert.notEqual(f.git("rev-parse", "dev"), f.initial);
});

test("a merge conflict preserves both branches and returns without validation or deployment", t => {
  const f = setup(t);
  writeFileSync(join(f.cwd, "base.txt"), "feature version\n");
  f.git("add", "."); f.git("commit", "-m", "feature edit");
  const source = f.git("rev-parse", "HEAD");
  f.git("switch", "dev");
  writeFileSync(join(f.cwd, "base.txt"), "dev version\n");
  f.git("add", "."); f.git("commit", "-m", "dev edit"); f.git("push", "origin", "dev");
  const dev = f.git("rev-parse", "HEAD");
  f.git("switch", "feature/test");
  assert.notEqual(f.run().status, 0);
  assert.equal(f.git("branch", "--show-current"), "feature/test");
  assert.equal(f.git("rev-parse", "HEAD"), source);
  assert.equal(f.git("rev-parse", "dev"), dev);
  assert.equal(f.git("status", "--porcelain"), "");
  assert.throws(() => readFileSync(f.resultFile));
});
