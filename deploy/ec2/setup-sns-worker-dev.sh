#!/usr/bin/env bash
set -euo pipefail
# Run as root on the development EC2 host. Argument: uploaded systemd unit file.
[[ $(id -u) == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
unit_file=${1:?Pass the majungmul-sns-dev.service file}
test -f /etc/majungmul/.env_dev
command -v google-chrome >/dev/null || dnf install -y https://dl.google.com/linux/direct/google-chrome-stable_current_x86_64.rpm
dnf install -y google-noto-sans-cjk-kr-fonts
id majungmul-sns-dev >/dev/null 2>&1 || useradd --system --home-dir /var/lib/majungmul-sns-dev --shell /sbin/nologin majungmul-sns-dev
install -d -m 700 -o majungmul-sns-dev -g majungmul-sns-dev /var/lib/majungmul-sns-dev /var/cache/majungmul-sns-dev
python3 - <<'PY'
import os, pathlib, secrets
worker = pathlib.Path('/etc/majungmul/sns-dev.env')
old = dict(line.split('=', 1) for line in worker.read_text().splitlines() if '=' in line and not line.startswith('#')) if worker.exists() else {}
secret = old.get('SNS_WORKER_SECRET') or secrets.token_hex(32)
if len(secret) < 32:
    raise SystemExit('Existing worker secret is invalid; do not rotate automatically.')
def write(path, additions):
    previous = path.read_text().splitlines() if path.exists() else []
    lines = [line for line in previous if line.split('=', 1)[0] not in additions]
    text = '\n'.join(lines + [f'{key}={value}' for key, value in additions.items()]) + '\n'
    tmp = path.with_name(path.name + '.sns-tmp')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as stream:
        stream.write(text)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)
write(worker, {'SNS_WORKER_SECRET': secret, 'SNS_WORKER_ROOT': '/var/lib/majungmul-sns-dev', 'SNS_WORKER_PORT': '43128'})
write(pathlib.Path('/etc/majungmul/.env_dev'), {'SNS_WORKER_URL': 'http://127.0.0.1:43128', 'SNS_WORKER_SECRET': secret})
print('Development worker configuration saved; secrets were not printed.')
PY
install -m 644 "$unit_file" /etc/systemd/system/majungmul-sns-dev.service
systemctl daemon-reload
systemctl enable majungmul-sns-dev.service
echo 'Worker configured. deploy.sh dev starts it with the new release.'
