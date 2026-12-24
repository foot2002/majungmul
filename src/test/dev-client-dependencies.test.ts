// @vitest-environment node
import { expect, it } from "vitest";
import { resolveConfig } from "vite";
import { fileURLToPath } from "node:url";

it("keeps the native server renderer out of the resolved browser dependency optimizer", async () => {
  const config = await resolveConfig({ configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)) }, "serve");
  const optimizer = config.environments["client"]!.optimizeDeps;
  expect(optimizer.exclude).toContain("@napi-rs/canvas");
  expect(optimizer.include).toContain("react-dom/client");
});
