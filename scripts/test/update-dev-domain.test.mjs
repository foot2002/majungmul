import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../../deploy/ec2/update-dev-domain.py");
const redirect = "server { listen 80; server_name dev.maonai.co.kr; return 308 https://dev.maonai.co.kr$request_uri; }";
const production = '# Production café configuration\r\nserver {\r\n  listen 443 ssl;\r\n  server_name maonai.co.kr www.maonai.co.kr;\r\n  location / { proxy_pass http://127.0.0.1:3000; }\r\n}';
const oldDev = "server { listen 443 ssl; server_name dev.maonai.co.kr; location / { proxy_pass http://127.0.0.1:3001; } }";
const nextDev = `server {
  listen 443 ssl;
  server_name dev.maonai.co.kr;
  location = /api/sns/official {
    client_max_body_size 100m;
    proxy_request_buffering off;
    access_log off;
    error_log /dev/null crit;
    proxy_pass http://127.0.0.1:3001;
  }
  location / { proxy_pass http://127.0.0.1:3001; }
}`;

function fixture(t, current, template) {
  const directory = mkdtempSync(join(tmpdir(), "mj-domain-update-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const currentPath = join(directory, "installed.conf");
  const templatePath = join(directory, "versioned.conf");
  writeFileSync(currentPath, current);
  writeFileSync(templatePath, template);
  return { currentPath, templatePath, run: () => spawnSync("python3", [script, currentPath, templatePath], { encoding: "utf8" }) };
}

test("replaces only the SSL dev block and preserves production and redirects byte for byte", t => {
  const current = `${production}\r\n\r\n${redirect}\n# Keep this comment\n${oldDev}\n# trailing comment\n`;
  const template = `server { listen 443 ssl; server_name maonai.co.kr; return 500; }\n${nextDev}`;
  const f = fixture(t, current, template);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, current.replace(oldDev, nextDev));
  assert.equal(readFileSync(f.currentPath, "utf8"), current);
  assert.equal(readFileSync(f.templatePath, "utf8"), template);
});

test("repeated deployment is idempotent", t => {
  const f = fixture(t, `${redirect}\n${production}\n${oldDev}\n`, nextDev);
  const first = f.run();
  assert.equal(first.status, 0, first.stderr);
  writeFileSync(f.currentPath, first.stdout);
  const second = f.run();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout, first.stdout);
});

test("ignores braces in quoted values, escaped values, variables and comments", t => {
  const decorated = oldDev.replace('location /', 'add_header X-Example "{ # not a comment }"; set $value ${host}; # unmatched } ignored\nlocation /');
  const quotedTemplate = nextDev.replace('server_name dev.maonai.co.kr;', 'server_name "dev.maonai.co.kr"; add_header X-Quoted "escaped \\\" } quote";');
  const current = `${production}\n# server { listen 443 ssl; server_name dev.maonai.co.kr; }\n${decorated}\n${redirect}`;
  const f = fixture(t, current, quotedTemplate);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, current.replace(decorated, quotedTemplate));
});

for (const [name, current, template] of [
  ["missing installed dev TLS block", `${production}\n${redirect}`, nextDev],
  ["duplicate installed dev TLS blocks", `${oldDev}\n${oldDev}`, nextDev],
  ["missing template dev TLS block", oldDev, production],
  ["duplicate template dev TLS blocks", oldDev, `${nextDev}\n${nextDev}`],
  ["dev TLS block sharing a production hostname", oldDev.replace('server_name dev.maonai.co.kr;', 'server_name dev.maonai.co.kr maonai.co.kr;'), nextDev],
  ["unclosed installed block", `${production}\n${oldDev.slice(0, -1)}`, nextDev],
  ["unclosed template block", oldDev, nextDev.slice(0, -1)],
  ["extra closing brace", `${oldDev}\n}`, nextDev],
  ["unterminated quoted value", `${oldDev}\nset $value "unfinished;`, nextDev],
  ["missing directive semicolon", oldDev.replace('listen 443 ssl;', 'listen 443 ssl'), nextDev],
]) {
  test(`aborts without output or file changes for ${name}`, t => {
    const f = fixture(t, current, template);
    const result = f.run();
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.notEqual(result.stderr.trim(), "");
    assert.equal(readFileSync(f.currentPath, "utf8"), current);
    assert.equal(readFileSync(f.templatePath, "utf8"), template);
  });
}
