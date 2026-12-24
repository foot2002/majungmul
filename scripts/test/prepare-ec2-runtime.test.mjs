import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../prepare-ec2-runtime.mjs", import.meta.url));
function fixture(t, manifest) {
  const root = mkdtempSync(join(tmpdir(), "mj-ec2-runtime-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const server = join(root, "server");
  mkdirSync(server);
  if (manifest) writeFileSync(join(server, "package.json"), JSON.stringify(manifest));
  return { server, run: (...args) => spawnSync(process.execPath, [script, server, ...args], { encoding: "utf8" }) };
}

test("a Mac-traced release can install its exact canvas version on Linux", t => {
  const f = fixture(t, {
    type: "module", private: true,
    dependencies: { "@napi-rs/canvas": "1.2.0", "@napi-rs/canvas-darwin-arm64": "1.2.0", postgres: "4.1.1" },
  });
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(f.server, "package.json")));
  assert.deepEqual(manifest.dependencies, { "@napi-rs/canvas": "1.2.0", postgres: "4.1.1" });
  assert.equal(manifest.type, "module");
  assert.equal(manifest.private, true);
  assert.equal(f.run().status, 0);
});

test("releases without native modules retain their dependency manifest", t => {
  const input = { name: "server", dependencies: { postgres: "4.1.1" } };
  const f = fixture(t, input), result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(f.server, "package.json"))), input);
});

test("a release without a runtime manifest needs no native preparation", t => {
  const f = fixture(t), result = f.run();
  assert.equal(result.status, 0, result.stderr);
});

test("the deployment target pins its native binary even when npm skips optional dependencies", t => {
  const f = fixture(t, { dependencies: { "@napi-rs/canvas": "1.2.0", "@napi-rs/canvas-darwin-arm64": "1.2.0" } });
  const result = f.run("linux-x64-gnu");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(f.server, "package.json"))).dependencies, {
    "@napi-rs/canvas": "1.2.0", "@napi-rs/canvas-linux-x64-gnu": "1.2.0",
  });
});
