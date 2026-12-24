#!/usr/bin/env bash
set -euo pipefail

# Usage: MAJUNGMUL_SSH_KEY=/path/key.pem bash deploy/ec2/deploy.sh dev|prod
target=${1:-}
case "$target" in
  dev) branch=dev; port=3001 ;;
  prod) branch=main; port=3000 ;;
  *) echo 'Usage: deploy/ec2/deploy.sh dev|prod' >&2; exit 2 ;;
esac
cd "$(git rev-parse --show-toplevel)"
if [[ $(git branch --show-current) != "$branch" ]]; then
  echo "Deploy $target from branch $branch only." >&2; exit 1
fi
if [[ -n $(git status --porcelain) ]]; then
  echo 'Commit working changes before deployment.' >&2; exit 1
fi
commit=$(git rev-parse HEAD)
tree=$(git rev-parse 'HEAD^{tree}')
git fetch origin "$branch"
if [[ $(git rev-parse "origin/$branch") != "$commit" ]]; then
  echo "Deploy the exact commit pushed to origin/$branch. Merge and push first." >&2; exit 1
fi
if [[ "$target" == dev ]]; then
  if [[ ${MAJUNGMUL_VERIFIED_TREE:-} != "$tree" ]]; then
    npm run verify:dev
  else
    echo "Using local validation for tree $tree."
  fi
else
  npm test
  npx tsc --noEmit
fi
npm run build:ec2
mkdir -p .output/deploy
cp "deploy/ec2/majungmul-$target-official.conf" .output/deploy/official-social-state.conf
cp scripts/prepare-ec2-runtime.mjs .output/deploy/
if [[ "$target" == dev ]]; then
  mkdir -p .output/sns-worker .output/deploy
  cp deploy/ec2/nginx-dev.conf deploy/ec2/nginx-dev-https.conf deploy/ec2/nginx-domains.conf deploy/ec2/update-dev-domain.py .output/deploy/
  cp tools/sns-connector/*.mjs tools/sns-connector/package.json tools/sns-connector/package-lock.json .output/sns-worker/
  cp deploy/ec2/majungmul-sns-dev.service .output/sns-worker/
fi
[[ -z $(git status --porcelain) ]] || { echo 'Build changed source files; inspect and commit before deployment.' >&2; exit 1; }
remote_commit=$(git ls-remote origin "refs/heads/$branch" | cut -f1)
[[ "$remote_commit" == "$commit" ]] || { echo "origin/$branch changed during validation; deploy the newer integrated commit." >&2; exit 1; }
node --input-type=module - "$target" "$branch" "$commit" "$tree" <<'NODE'
import { writeFileSync } from 'node:fs';
const [environment, branch, commit, tree] = process.argv.slice(2);
writeFileSync('.output/release.json', JSON.stringify({ environment, branch, commit, tree, builtAt: new Date().toISOString() }, null, 2) + '\n');
NODE
release="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)"
archive="$(mktemp -d)/majungmul.tar.gz"
trap 'rm -f "$archive"; rmdir "$(dirname "$archive")"' EXIT
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$archive" -C .output .
ssh_args=(-o BatchMode=yes -o IdentitiesOnly=yes)
if [[ -n ${MAJUNGMUL_SSH_KEY:-} ]]; then ssh_args+=(-i "$MAJUNGMUL_SSH_KEY"); fi
host=${MAJUNGMUL_SSH_TARGET:-ec2-user@ec2-16-208-56-91.ap-northeast-3.compute.amazonaws.com}
remote_archive="/tmp/majungmul-${target}-${release}.tar.gz"
scp "${ssh_args[@]}" "$archive" "$host:$remote_archive"
ssh "${ssh_args[@]}" "$host" "sudo bash -s -- '$target' '$port' '$release' '$remote_archive'" <<'REMOTE'
set -euo pipefail
target=$1; port=$2; release=$3; archive=$4
base="/srv/majungmul/$target"
unit="majungmul-$target"
test -f "/etc/systemd/system/$unit.service"
previous=$(readlink -f "$base/current")
mkdir -p "$base/releases/$release"
tar --no-same-owner -xzf "$archive" -C "$base/releases/$release"
rm -f "$archive"
test -f "$base/releases/$release/server/index.mjs"
# Install the target platform's native dependency before touching the running
# release. A Mac-traced canvas binary cannot run on the Linux server.
if [[ -f "$base/releases/$release/server/package.json" ]] && node -e '
  const fs = require("node:fs");
  const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  process.exit(manifest.dependencies?.["@napi-rs/canvas"] ? 0 : 1);
' "$base/releases/$release/server/package.json"; then
  native_target=$(node -p '`${process.platform}-${process.arch}-${process.report.getReport().header.glibcVersionRuntime ? "gnu" : "musl"}`')
  node "$base/releases/$release/deploy/prepare-ec2-runtime.mjs" "$base/releases/$release/server" "$native_target"
  npm --prefix "$base/releases/$release/server" install --omit=dev --ignore-scripts --no-audit --no-fund
  node --input-type=module - "$base/releases/$release" <<'NATIVE_CHECK'
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const release = process.argv[2];
const require = createRequire(join(release, 'server/package.json'));
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
for (const face of ['Medium', 'SemiBold', 'Bold']) {
  if (!GlobalFonts.registerFromPath(join(release, `public/fonts/Pretendard-${face}.woff2`), 'Pretendard'))
    throw new Error(`Missing renderer font: ${face}`);
}
if (createCanvas(16, 16).toBuffer('image/png').length < 32) throw new Error('Native canvas check failed');
const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 10000 });
if (!/\blibx264\b/.test(encoders) || !/\baac\b/.test(encoders)) throw new Error('FFmpeg requires libx264 and AAC');
console.log('Linux canvas, Korean fonts and FFmpeg encoders verified.');
NATIVE_CHECK
fi
# Refuse to restart while the official API is publishing or cleaning up uploads.
# A 404 is only the first rollout from a release without the official route.
if systemctl is-active --quiet "$unit"; then
  python3 - "$target" "$port" <<'PY_HEALTH'
import json, sys, urllib.request, urllib.error
path = '/etc/majungmul/.env_dev' if sys.argv[1] == 'dev' else '/etc/majungmul/.env'
env = dict(line.strip().split('=', 1) for line in open(path) if '=' in line and not line.lstrip().startswith('#'))
secret = env.get('SNS_WORKER_SECRET', '').strip().strip('"').strip("'")
request = urllib.request.Request('http://127.0.0.1:' + sys.argv[2] + '/api/sns/official?action=health', headers={'Authorization': 'Bearer ' + secret})
try:
    with urllib.request.urlopen(request, timeout=10) as response:
        if json.load(response).get('active', 0):
            raise SystemExit('Official SNS publishing is active. Deploy after it completes.')
except urllib.error.HTTPError as error:
    if error.code != 404:
        raise SystemExit('Cannot verify official SNS publishing state; deployment stopped.')
PY_HEALTH
fi
worker="majungmul-sns-$target"
has_worker=false
if [[ "$target" == dev && -f "/etc/systemd/system/$worker.service" ]]; then
  has_worker=true
  # Never interrupt a public posting operation during a deployment.
  if systemctl is-active --quiet "$worker"; then
    python3 - <<'PY'
import json, urllib.request
env = dict(line.strip().split('=', 1) for line in open('/etc/majungmul/sns-dev.env') if '=' in line and not line.startswith('#'))
req = urllib.request.Request('http://127.0.0.1:43128/health', headers={'Authorization': 'Bearer ' + env['SNS_WORKER_SECRET']})
with urllib.request.urlopen(req, timeout=10) as response:
    if json.load(response)['active']:
        raise SystemExit('SNS publishing is active. Deploy after it completes.')
PY
  fi
  npm --prefix "$base/releases/$release/sns-worker" ci --omit=dev --no-audit --no-fund
  cp "/etc/systemd/system/$worker.service" "$base/releases/$release/sns-worker/previous-worker.service"
  install -m 644 "$base/releases/$release/sns-worker/majungmul-sns-dev.service" "/etc/systemd/system/$worker.service"
  systemctl daemon-reload
fi
nginx_changed=false
restore_nginx() {
  if "$nginx_changed"; then
    for conf in majungmul-dev.conf majungmul-dev-https.conf majungmul-domains.conf; do
      if [[ -f "$base/releases/$release/deploy/previous-$conf" ]]; then
        cp "$base/releases/$release/deploy/previous-$conf" "/etc/nginx/conf.d/$conf"
      fi
    done
    nginx -t && systemctl reload nginx
  fi
}
if [[ "$target" == dev ]]; then
  for name in dev dev-https; do
    conf="/etc/nginx/conf.d/majungmul-$name.conf"
    if [[ -f "$conf" ]]; then
      cp "$conf" "$base/releases/$release/deploy/previous-majungmul-$name.conf"
      install -m 644 "$base/releases/$release/deploy/nginx-$name.conf" "$conf"
      nginx_changed=true
    fi
  done
  domain_conf=/etc/nginx/conf.d/majungmul-domains.conf
  if [[ -f "$domain_conf" ]]; then
    cp "$domain_conf" "$base/releases/$release/deploy/previous-majungmul-domains.conf"
    if ! python3 "$base/releases/$release/deploy/update-dev-domain.py" "$domain_conf" "$base/releases/$release/deploy/nginx-domains.conf" > "$base/releases/$release/deploy/candidate-domains.conf"; then
      restore_nginx; exit 1
    fi
    install -m 644 "$base/releases/$release/deploy/candidate-domains.conf" "$domain_conf"
    nginx_changed=true
  fi
  if ! nginx -t; then restore_nginx; exit 1; fi
fi
# Keep encrypted OAuth tokens and receipts outside versioned release directories.
app_dropin="/etc/systemd/system/$unit.service.d/official-social-state.conf"
mkdir -p "$(dirname "$app_dropin")"
had_app_dropin=false
if [[ -f "$app_dropin" ]]; then
  had_app_dropin=true
  cp "$app_dropin" "$base/releases/$release/deploy/previous-official-social-state.conf"
fi
install -m 644 "$base/releases/$release/deploy/official-social-state.conf" "$app_dropin"
systemctl daemon-reload
ln -s "$base/releases/$release" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
worker_ok=true
if "$has_worker"; then
  systemctl restart "$worker" || worker_ok=false
  if ! python3 - <<'PY'
import json, time, urllib.request
env = dict(line.strip().split('=', 1) for line in open('/etc/majungmul/sns-dev.env') if '=' in line and not line.startswith('#'))
for attempt in range(15):
    try:
        req = urllib.request.Request('http://127.0.0.1:43128/health', headers={'Authorization': 'Bearer ' + env['SNS_WORKER_SECRET']})
        with urllib.request.urlopen(req, timeout=2) as response:
            if json.load(response).get('ready'):
                break
    except Exception:
        if attempt == 14:
            raise SystemExit('SNS worker health check failed.')
        time.sleep(1)
else:
    raise SystemExit('SNS worker is not ready.')
PY
  then worker_ok=false; fi
fi
if "$worker_ok" && systemctl restart "$unit" && curl --fail --silent --retry 15 --retry-connrefused --retry-delay 1 "http://127.0.0.1:$port/" -o /dev/null; then
  if "$nginx_changed"; then systemctl reload nginx; fi
  printf 'Deployed %s: %s\n' "$target" "$release"
else
  restore_nginx
  ln -s "$previous" "$base/current.rollback"
  mv -Tf "$base/current.rollback" "$base/current"
  if "$had_app_dropin"; then
    cp "$base/releases/$release/deploy/previous-official-social-state.conf" "$app_dropin"
  else
    rm -f "$app_dropin"
  fi
  systemctl daemon-reload
  systemctl restart "$unit"
  if "$has_worker"; then
    install -m 644 "$base/releases/$release/sns-worker/previous-worker.service" "/etc/systemd/system/$worker.service"
    systemctl daemon-reload
    systemctl restart "$worker" || true
  fi
  echo 'Deployment failed; restored previous release.' >&2
  exit 1
fi
REMOTE
