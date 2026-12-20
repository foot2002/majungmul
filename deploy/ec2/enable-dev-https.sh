#!/usr/bin/env bash
set -euo pipefail

# Run on EC2. Certificate issuance and security-group changes are separate steps.
if [[ $EUID -ne 0 ]]; then
  echo 'Run with sudo.' >&2
  exit 1
fi
source_conf=/etc/majungmul/nginx-dev-https.conf.pending
target_conf=/etc/nginx/conf.d/majungmul-dev-https.conf
cert=/etc/letsencrypt/live/16.208.56.91/fullchain.pem
key=/etc/letsencrypt/live/16.208.56.91/privkey.pem
test -s "$source_conf"
if [[ ! -s "$cert" || ! -s "$key" ]]; then
  echo 'IP certificate is not ready. No Nginx configuration was changed.' >&2
  exit 2
fi
openssl x509 -in "$cert" -noout -checkip 16.208.56.91
openssl x509 -in "$cert" -noout -checkend 3600
cert_public=$(openssl x509 -in "$cert" -pubkey -noout | openssl pkey -pubin -outform DER | sha256sum)
key_public=$(openssl pkey -in "$key" -pubout -outform DER | sha256sum)
if [[ "$cert_public" != "$key_public" ]]; then
  echo 'Certificate and key do not match.' >&2
  exit 2
fi

backup=$(mktemp -d)
previous=false
if [[ -e "$target_conf" ]]; then
  cp -p "$target_conf" "$backup/previous.conf"
  previous=true
fi
committed=false
cleanup() {
  local result=$?
  if [[ "$committed" != true ]]; then
    if [[ "$previous" == true ]]; then
      cp -p "$backup/previous.conf" "$target_conf"
    else
      rm -f "$target_conf"
    fi
    if nginx -t; then systemctl reload nginx; fi
  fi
  rm -rf "$backup"
  return "$result"
}
trap cleanup EXIT
install -m 0644 "$source_conf" "$target_conf"
nginx -t
systemctl reload nginx
# Verify the certificate and response through the local listener, even before SG access opens.
curl --fail --silent --show-error --noproxy '*' --connect-timeout 10 --max-time 20 \
  --retry 15 --retry-connrefused --retry-delay 1 --retry-max-time 40 \
  --resolve 16.208.56.91:8443:127.0.0.1 https://16.208.56.91:8443/api/health/db
committed=true
printf '\nDevelopment HTTPS is active: https://16.208.56.91:8443\n'
