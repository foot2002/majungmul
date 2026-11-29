import { createFileRoute } from "@tanstack/react-router";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const LOG = join(ROOT, "_push_dbconnect.log");
const TOKEN = "local-oneshot-dbconnect-push";

function run(cmd: string, args: string[]) {
  try {
    const out = execFileSync(cmd, args, {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 120_000,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    return { ok: true as const, out: out || "" };
  } catch (error) {
    const err = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
      status?: number;
    };
    const stdout = err.stdout ? String(err.stdout) : "";
    const stderr = err.stderr ? String(err.stderr) : "";
    return {
      ok: false as const,
      out: `${stdout}${stderr}${err.message || ""}`,
      status: err.status ?? 1,
    };
  }
}

function append(lines: string[]) {
  writeFileSync(LOG, `${lines.join("\n")}\n`, { flag: "a" });
}

export const Route = createFileRoute("/api/tmp/git-push")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("token") !== TOKEN) {
          return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        }

        writeFileSync(LOG, `=== START ${new Date().toISOString()} ===\n`);
        const steps: Array<{ step: string; ok: boolean; out: string }> = [];

        const status0 = run("git", ["status", "-sb"]);
        append(["STATUS:", status0.out]);
        steps.push({ step: "status", ok: status0.ok, out: status0.out.slice(0, 2000) });

        const checkout = run("git", ["checkout", "feature/DBconnect"]);
        append(["CHECKOUT:", checkout.out]);
        steps.push({ step: "checkout", ok: checkout.ok, out: checkout.out.slice(0, 1000) });

        const addArgs = [
          "add",
          "--",
          "src/majungmul/app.ts",
          "src/server",
          "src/routes/api",
          "deploy/rds",
          "deploy/ec2",
          ".env.example",
          "package.json",
          "package-lock.json",
        ];
        // Never stage secrets or this temp route intentionally via path filter below.
        const add = run("git", addArgs);
        append(["ADD:", add.out]);
        steps.push({ step: "add", ok: add.ok, out: add.out.slice(0, 1000) });

        // Unstage temp route / logs / secrets if staged
        run("git", [
          "reset",
          "HEAD",
          "--",
          "src/routes/api/tmp.git-push.ts",
          "src/routeTree.gen.ts",
          "_push_dbconnect.cmd",
          "_push_dbconnect.log",
          "_staged_names.txt",
          "_git_out.txt",
          ".env",
        ]);

        const staged = run("git", ["diff", "--cached", "--name-only"]);
        append(["STAGED:", staged.out]);
        steps.push({ step: "staged", ok: staged.ok, out: staged.out.slice(0, 4000) });

        const stagedNames = staged.out
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        const secretHit = stagedNames.find(
          (n) =>
            /(^|\/)\.env(\.|$)/i.test(n) ||
            /\.pem$/i.test(n) ||
            /credentials/i.test(n) ||
            /tmp\.git-push\.ts$/i.test(n),
        );
        if (secretHit) {
          append([`REFUSING_SECRETS: ${secretHit}`]);
          return Response.json(
            { ok: false, error: "secret_or_temp_staged", secretHit, steps },
            { status: 400 },
          );
        }

        if (stagedNames.length === 0) {
          append(["NO_CHANGES_TO_COMMIT"]);
          const pushOnly = run("git", ["push", "-u", "origin", "feature/DBconnect"]);
          append(["PUSH:", pushOnly.out]);
          steps.push({ step: "push", ok: pushOnly.ok, out: pushOnly.out.slice(0, 4000) });
          const finalStatus = run("git", ["status", "-sb"]);
          const branchVv = run("git", ["branch", "-vv"]);
          const head = run("git", ["rev-parse", "HEAD"]);
          const log1 = run("git", ["log", "-1", "--oneline"]);
          append(["FINAL_STATUS:", finalStatus.out, "BRANCH:", branchVv.out, "HEAD:", head.out, "LOG1:", log1.out]);
          return Response.json({
            ok: pushOnly.ok,
            commitMade: false,
            head: head.out.trim(),
            log1: log1.out.trim(),
            finalStatus: finalStatus.out,
            branchVv: branchVv.out,
            steps,
          });
        }

        const commit = run("git", [
          "commit",
          "-m",
          "Sync today/create/status screens and materials to RDS shop_state",
        ]);
        append(["COMMIT:", commit.out]);
        steps.push({ step: "commit", ok: commit.ok, out: commit.out.slice(0, 4000) });

        const head = run("git", ["rev-parse", "HEAD"]);
        const log1 = run("git", ["log", "-1", "--oneline"]);
        append(["HEAD:", head.out, "LOG1:", log1.out]);

        const push = run("git", ["push", "-u", "origin", "feature/DBconnect"]);
        append(["PUSH:", push.out]);
        steps.push({ step: "push", ok: push.ok, out: push.out.slice(0, 4000) });

        const finalStatus = run("git", ["status", "-sb"]);
        const branchVv = run("git", ["branch", "-vv"]);
        append(["FINAL_STATUS:", finalStatus.out, "BRANCH:", branchVv.out, "=== DONE ==="]);

        // Best-effort self cleanup of this temp route file after response preparation
        try {
          const selfPath = join(ROOT, "src", "routes", "api", "tmp.git-push.ts");
          if (existsSync(selfPath)) unlinkSync(selfPath);
        } catch {
          /* ignore */
        }

        return Response.json({
          ok: commit.ok && push.ok,
          commitMade: commit.ok,
          head: head.out.trim(),
          log1: log1.out.trim(),
          finalStatus: finalStatus.out,
          branchVv: branchVv.out,
          steps,
        });
      },
    },
  },
});
