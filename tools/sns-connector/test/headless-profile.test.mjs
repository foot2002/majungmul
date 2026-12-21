import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RemoteBrowser } from "../remote-browser.mjs";
import { quitDriver } from "../browser.mjs";
import { removeFixture } from "./fixture-cleanup.mjs";

// Saving passwords and showing leak warnings are separate Chrome preferences.
// A native leak dialog blocks page input but is absent from Page.captureScreenshot.
// Check Chrome's effective preference, including a pre-existing member profile;
// never submit credentials to a real site or a password-check service in this test.
test("headless authentication profiles cannot open an invisible password-check dialog", {
  skip: process.env.SNS_BROWSER_TEST !== "1", timeout: 60000,
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mj-headless-profile-"));
  t.after(() => removeFixture(root));
  for (const existing of [false, true]) {
    const profile = join(root, existing ? "existing" : "fresh");
    if (existing) {
      await mkdir(join(profile, "Default"), { recursive: true });
      await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
        profile: { password_manager_leak_detection: true },
      }));
    }
    const browser = new RemoteBrowser(root);
    const driver = await browser.buildDriver(profile);
    try {
      await driver.get("chrome://settings/security");
      const effective = await driver.executeAsyncScript(`
        chrome.settingsPrivate.getPref('profile.password_manager_leak_detection',
          pref => arguments[arguments.length - 1](pref.value));
      `);
      assert.equal(effective, false, existing ? "existing member profile" : "fresh guest profile");
    } finally {
      await quitDriver(driver);
    }
  }
});
