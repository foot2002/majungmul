#!/usr/bin/env bash
set -euo pipefail
case ${RENEWED_LINEAGE:-} in
  /etc/letsencrypt/live/16.208.56.91|/etc/letsencrypt/live/maonai.co.kr)
    nginx -t -q
    systemctl reload nginx
    ;;
esac
