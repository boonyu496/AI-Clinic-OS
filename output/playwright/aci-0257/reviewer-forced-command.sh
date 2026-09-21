#!/bin/sh
set -eu
# ACI-0257 reviewer forced command. Allowlist only. No directory creation, chmod, or shell.
cmd=${SSH_ORIGINAL_COMMAND-}
login=/root/aci0249-synthetic-physician-login.txt
encounter=/root/aci0251-receipt-encounter.id

case "$cmd" in
aci0257-read-login)
  test -f "$login"
  test "$(stat -c %a "$login")" = 600
  cat "$login"
  ;;
aci0257-read-encounter)
  test -f "$encounter"
  test "$(stat -c %a "$encounter")" = 600
  tr -d '\r\n' <"$encounter"
  ;;
*)
  echo "ACI0257_SSH_DENIED" >&2
  exit 1
  ;;
esac
