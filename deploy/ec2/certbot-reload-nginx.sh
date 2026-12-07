#!/usr/bin/env bash
set -euo pipefail
if [[ ${RENEWED_LINEAGE:-} == /etc/letsencrypt/live/16.208.56.91 ]]; then
  nginx -t -q
  systemctl reload nginx
fi
