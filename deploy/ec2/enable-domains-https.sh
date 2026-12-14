#!/usr/bin/env bash
set -euo pipefail

# Run on EC2 with the adjacent, reviewed config files. App releases are not changed.
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
certbot=/opt/majungmul-certbot/bin/certbot
test -x "$certbot"
test -s /etc/nginx/snippets/majungmul-acme.conf
nginx -t
for port in 3000 3001; do
  curl --fail --silent --show-error --noproxy '*' --max-time 20 "http://127.0.0.1:$port/" -o /dev/null
done

# The existing port-80 default vhost serves this webroot before domain vhosts exist.
# Reuse the existing ACME account; do not replace the IP certificate.
"$certbot" certonly --non-interactive --keep-until-expiring \
  --cert-name maonai.co.kr --webroot -w /var/www/letsencrypt \
  -d maonai.co.kr -d www.maonai.co.kr -d dev.maonai.co.kr

backup=$(mktemp -d /etc/majungmul/domain-backup.XXXXXX)
targets=(
  /etc/nginx/conf.d/majungmul-domains.conf
  /etc/systemd/system/majungmul-certbot-renew.service
  /etc/letsencrypt/renewal-hooks/deploy/majungmul-nginx-reload
)
for index in "${!targets[@]}"; do
  if [[ -e ${targets[$index]} ]]; then cp -p "${targets[$index]}" "$backup/$index"; fi
done
committed=false
cleanup() {
  local result=$?
  if [[ "$committed" != true ]]; then
    for index in "${!targets[@]}"; do
      if [[ -e $backup/$index ]]; then
        cp -p "$backup/$index" "${targets[$index]}"
      else
        rm -f "${targets[$index]}"
      fi
    done
    systemctl daemon-reload
    if nginx -t; then systemctl reload nginx; fi
    echo "Domain configuration rolled back; backup: $backup" >&2
  fi
  return "$result"
}
trap cleanup EXIT

install -m 0644 "$source_dir/nginx-domains.conf" "${targets[0]}"
install -m 0644 "$source_dir/majungmul-certbot-renew.service" "${targets[1]}"
install -m 0755 "$source_dir/certbot-reload-nginx.sh" "${targets[2]}"
nginx -t
systemctl daemon-reload
systemctl reload nginx
systemctl enable --now majungmul-certbot-renew.timer

for pair in maonai.co.kr:prod dev.maonai.co.kr:dev; do
  domain=${pair%:*}; environment=${pair#*:}
  headers=$(curl --fail --silent --show-error --noproxy '*' --max-time 20 \
    --retry 10 --retry-connrefused --retry-delay 1 --retry-max-time 30 \
    --resolve "$domain:443:127.0.0.1" -D - "https://$domain/" -o /dev/null)
  printf '%s\n' "$headers" | tr -d '\r' | grep -qi "^X-Majungmul-Environment: $environment$"
done
committed=true
printf 'Domain HTTPS enabled. Previous configuration: %s\n' "$backup"
