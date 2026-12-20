#!/usr/bin/env bash
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
# A bounded disk-backed reserve for the 1GB development host. Do not change
# existing swap areas or global VM tuning; the worker has its own swap limit.
swap_path=/var/lib/majungmul-sns.swap
if ! swapon --show=NAME --noheadings | grep -Fxq "$swap_path"; then
  if [[ ! -e "$swap_path" ]]; then
    install -m 600 /dev/null "$swap_path"
    fallocate -l 1G "$swap_path"
    mkswap "$swap_path"
  fi
  chmod 600 "$swap_path"
  swapon "$swap_path"
fi
grep -Fq "$swap_path " /etc/fstab || printf '%s none swap sw 0 0\n' "$swap_path" >> /etc/fstab
echo 'SNS swap reserve enabled (1 GiB); existing swap configuration preserved.'
