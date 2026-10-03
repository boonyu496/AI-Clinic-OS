#!/bin/bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
TMP=$(mktemp -d)
mkdir "$TMP/bin" "$TMP/config"
cleanup() {
  rm -f "$TMP/bin/iptables" "$TMP/bin/ip6tables" "$TMP/bin/fake-iptables" \
    "$TMP/commands.log" "$TMP/config/firewall.env" "$TMP/old4" "$TMP/old6"
  rmdir "$TMP/bin" "$TMP/config" "$TMP"
}
trap cleanup EXIT

cat >"$TMP/bin/fake-iptables" <<'FAKE'
#!/bin/bash
set -euo pipefail
name=${0##*/}
printf '%s %s\n' "$name" "$*" >>"$FIREWALL_TEST_LOG"

for ((i=1; i<=$#; i++)); do
  if [ "${!i}" = "--dports" ]; then
    next=$((i+1))
    IFS=, read -ra ports <<<"${!next}"
    if [ "${#ports[@]}" -gt 15 ]; then exit 90; fi
  fi
done

if [ "${FIREWALL_FAIL_STAGE:-0}" = 1 ] && [ "$name" = ip6tables ] &&
   [ "${1:-}" = -A ] && [[ "$*" == *"ipv6-icmp"* ]]; then
  exit 91
fi
if [ "${FIREWALL_FAIL_SWITCH:-0}" = 1 ] && [ "$name" = ip6tables ] &&
   [ "${1:-}" = -I ] && [ "${2:-}" = INPUT ]; then
  exit 92
fi
old_marker="$FIREWALL_TEST_DIR/old4"
old_chain=CLINIC-OS-INPUT
if [ "$name" = ip6tables ]; then
  old_marker="$FIREWALL_TEST_DIR/old6"
  old_chain=CLINIC-OS-INPUT6
fi
if [ "${1:-}" = -S ]; then
  if [ -f "$old_marker" ]; then printf '%s\n' "-A INPUT -j $old_chain"; fi
  exit 0
fi
if [ "${1:-}" = -C ]; then
  [ "${4:-}" = "$old_chain" ] && [ -f "$old_marker" ]
  exit $?
fi
if [ "${1:-}" = -D ] && [ "${4:-}" = "$old_chain" ]; then
  rm -f "$old_marker"
fi
FAKE
chmod +x "$TMP/bin/fake-iptables"
ln -s fake-iptables "$TMP/bin/iptables"
ln -s fake-iptables "$TMP/bin/ip6tables"

export PATH="$TMP/bin:$PATH"
export FIREWALL_TEST_LOG="$TMP/commands.log"
export FIREWALL_TEST_DIR="$TMP"
export FIREWALL_CONFIG_DIR="$TMP/config"
touch "$TMP/old4" "$TMP/old6"

if env -u ROLE bash "$ROOT/output/clinic-os-firewall.sh" >/dev/null 2>&1; then
  echo "missing host role unexpectedly selected a permissive default" >&2
  exit 1
fi
if [ -s "$TMP/commands.log" ]; then
  echo "missing role changed firewall state" >&2
  exit 1
fi

# A failed IPv6 staging command must leave the previous INPUT jump untouched.
if FIREWALL_FAIL_STAGE=1 bash "$ROOT/output/clinic-os-firewall.sh" operations >/dev/null 2>&1; then
  echo "failed staging unexpectedly succeeded" >&2
  exit 1
fi
if grep -Eq '^ip6?tables -I INPUT|^ip6?tables -F CLINIC-OS-INPUT' "$TMP/commands.log"; then
  echo "failed staging touched an active INPUT jump or legacy chain" >&2
  exit 1
fi
if [ ! -f "$TMP/old4" ] || [ ! -f "$TMP/old6" ]; then
  echo "failed staging removed an old INPUT jump" >&2
  exit 1
fi

: >"$TMP/commands.log"
if FIREWALL_FAIL_SWITCH=1 bash "$ROOT/output/clinic-os-firewall.sh" operations >/dev/null 2>&1; then
  echo "failed IPv6 switch unexpectedly succeeded" >&2
  exit 1
fi
if ! grep -Eq '^iptables -D INPUT -j CLINIC-OS-4-' "$TMP/commands.log" ||
   grep -Eq '^ip6?tables -F CLINIC-OS-INPUT' "$TMP/commands.log"; then
  echo "failed switch did not restore the previous INPUT path" >&2
  exit 1
fi
if [ ! -f "$TMP/old4" ] || [ ! -f "$TMP/old6" ]; then
  echo "failed switch removed an old INPUT jump" >&2
  exit 1
fi

: >"$TMP/commands.log"
bash "$ROOT/output/clinic-os-firewall.sh" operations >/dev/null

if grep -Eq '^ip6?tables -A CLINIC-OS-[46]-.* --dport (443|8104) -j ACCEPT' "$TMP/commands.log"; then
  echo "operations firewall unexpectedly allowed clinical bridge dependencies" >&2
  exit 1
fi

# The fake rejects any multiport batch above 15. Both families must cover all
# 17 configured ports in two batches and install only complete terminal chains.
if [ "$(grep -c -- '--dports' "$TMP/commands.log")" -ne 4 ]; then
  echo "expected two multiport batches per address family" >&2
  exit 1
fi
if [ "$(grep -Ec '^ip6?tables -I INPUT 1 -j CLINIC-OS-' "$TMP/commands.log")" -ne 2 ]; then
  echo "both INPUT jumps must activate" >&2
  exit 1
fi
if grep -- '--dport 22 -j ACCEPT' "$TMP/commands.log" | grep -v -- ' -s ' >/dev/null; then
  echo "operations SSH accepted an unrestricted source" >&2
  exit 1
fi
if grep -Eq '^ip6?tables -F CLINIC-OS-INPUT' "$TMP/commands.log"; then
  echo "legacy active chain was flushed" >&2
  exit 1
fi
if [ -f "$TMP/old4" ] || [ -f "$TMP/old6" ] ||
   [ "$(grep -Ec '^ip6?tables -D INPUT -j CLINIC-OS-INPUT' "$TMP/commands.log")" -ne 2 ]; then
  echo "successful switch left a legacy INPUT jump active" >&2
  exit 1
fi

: >"$TMP/commands.log"
touch "$TMP/old4" "$TMP/old6"
ROLE=clinical bash "$ROOT/output/clinic-os-firewall.sh" >/dev/null
if [ "$(grep -Ec '^iptables -A CLINIC-OS-4-[0-9-]+ -i (docker0|br\+) -s 172\.(17|18)\.0\.0/16 -d 172\.(17|18)\.0\.1 -p tcp --dport 8104 -j ACCEPT$' "$TMP/commands.log")" -ne 3 ]; then
  echo "clinical firewall did not restrict ERP tunnel access to Docker bridges" >&2
  exit 1
fi
if grep -Eq '^ip6tables -A CLINIC-OS-6-.* --dport 8104 -j ACCEPT' "$TMP/commands.log"; then
  echo "clinical firewall unexpectedly opened ERP tunnel on IPv6" >&2
  exit 1
fi
if [ "$(grep -Ec '^iptables -A CLINIC-OS-4-[0-9-]+ -i (docker0|br\+) -s 172\.(17|18)\.0\.0/16 -d 172\.(17|18)\.0\.1 -p tcp --dport 443 -j ACCEPT$' "$TMP/commands.log")" -ne 3 ]; then
  echo "clinical firewall did not restrict OIDC HTTPS to Docker bridges" >&2
  exit 1
fi
if grep -E '^ip6?tables -A CLINIC-OS-[46]-.* --dport (80|443) -j ACCEPT' "$TMP/commands.log" | grep -vE '^iptables .* -i (docker0|br\+) -s 172\.(17|18)\.0\.0/16 -d 172\.(17|18)\.0\.1 -p tcp --dport 443 -j ACCEPT$' >/dev/null; then
  echo "clinical firewall reopened public HTTP/HTTPS" >&2
  exit 1
fi
if [ "$(grep -Ec '^ip6?tables -A CLINIC-OS-[46]-[0-9-]+ -j DROP$' "$TMP/commands.log")" -ne 2 ]; then
  echo "clinical firewall is missing a terminal DROP" >&2
  exit 1
fi

echo 'FIREWALL_STAGED_FAILURE_AND_CLINICAL_CLOSED_PORTS=PASS'
