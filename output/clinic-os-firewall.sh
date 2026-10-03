#!/bin/bash
set -euo pipefail

# The installed oneshot unit supplies ROLE through EnvironmentFile. Interactive
# invocations must pass an explicit role when that environment is absent.
ROLE="${1:-${ROLE:?explicit clinical or operations role required}}"
CLINICAL_IP="${CLINICAL_IP:-82.156.85.60}"
OPERATIONS_IP="${OPERATIONS_IP:-154.8.237.187}"
FIREWALL_CONFIG_DIR="${FIREWALL_CONFIG_DIR:-/etc/clinic-os}"

case "$ROLE" in
  clinical|operations) ;;
  *) echo "invalid_firewall_role" >&2; exit 2 ;;
esac

# Build both complete chains before switching either INPUT jump. In particular,
# never flush a chain that may still protect an active host.
CHAIN4="CLINIC-OS-4-${BASHPID}-${RANDOM}"
CHAIN6="CLINIC-OS-6-${BASHPID}-${RANDOM}"
CREATED4=0
CREATED6=0
INSERTED4=0
INSERTED6=0
ACTIVATED=0

cleanup_staging() {
  if [ "$ACTIVATED" -eq 1 ]; then return; fi
  if [ "$INSERTED6" -eq 1 ]; then ip6tables -D INPUT -j "$CHAIN6" || true; fi
  if [ "$INSERTED4" -eq 1 ]; then iptables -D INPUT -j "$CHAIN4" || true; fi
  if [ "$CREATED6" -eq 1 ]; then
    ip6tables -F "$CHAIN6" || true
    ip6tables -X "$CHAIN6" || true
  fi
  if [ "$CREATED4" -eq 1 ]; then
    iptables -F "$CHAIN4" || true
    iptables -X "$CHAIN4" || true
  fi
}
trap cleanup_staging EXIT

PROHIBITED_PORTS=(3001 3306 3307 5432 5556 6379 8000 8080 8103 8104 8443 9000 9001 55432 55433 56379 56380)

append_prohibited_ports() {
  local table="$1" chain="$2" start batch
  for ((start=0; start<${#PROHIBITED_PORTS[@]}; start+=15)); do
    batch=$(IFS=,; echo "${PROHIBITED_PORTS[*]:start:15}")
    "$table" -A "$chain" -p tcp -m multiport --dports "$batch" -j DROP
  done
}

iptables -N "$CHAIN4"
CREATED4=1
ip6tables -N "$CHAIN6"
CREATED6=1

iptables -A "$CHAIN4" -i lo -j ACCEPT
iptables -A "$CHAIN4" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A "$CHAIN4" -p icmp -j ACCEPT
if [ "$ROLE" = "clinical" ]; then
  # The Integration container reaches the ERP SSH tunnel through the Docker
  # bridge. Restrict 8104 to the bridge interfaces, container subnets and the
  # two host bridge addresses; the public interface still reaches DROP.
  iptables -A "$CHAIN4" -i docker0 -s 172.17.0.0/16 -d 172.17.0.1 -p tcp --dport 8104 -j ACCEPT
  iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.17.0.1 -p tcp --dport 8104 -j ACCEPT
  iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.18.0.1 -p tcp --dport 8104 -j ACCEPT
  # OIDC discovery and JWKS use the same host gateway through the internal
  # HTTPS listener. Without this, every new staff login fails closed after the
  # verifier's 10 second timeout. Public HTTPS remains behind terminal DROP.
  iptables -A "$CHAIN4" -i docker0 -s 172.17.0.0/16 -d 172.17.0.1 -p tcp --dport 443 -j ACCEPT
  iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.17.0.1 -p tcp --dport 443 -j ACCEPT
  iptables -A "$CHAIN4" -i br+ -s 172.18.0.0/16 -d 172.18.0.1 -p tcp --dport 443 -j ACCEPT
fi
append_prohibited_ports iptables "$CHAIN4"

ip6tables -A "$CHAIN6" -i lo -j ACCEPT
ip6tables -A "$CHAIN6" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
ip6tables -A "$CHAIN6" -p ipv6-icmp -j ACCEPT
append_prohibited_ports ip6tables "$CHAIN6"

if [ "$ROLE" = "clinical" ]; then
  ip6tables -A "$CHAIN6" -p tcp -m multiport --dports 80,443 -j ACCEPT
fi

if [ "$ROLE" = "clinical" ]; then
  # The clinical host public cutover approved (Phase 2): Allow public HTTP (80) and HTTPS (443) for Doctor Web.
  iptables -A "$CHAIN4" -p tcp -m multiport --dports 80,443 -j ACCEPT
  iptables -A "$CHAIN4" -p tcp --dport 22 -j ACCEPT
else
  # The operations host has no public SSH fallback. Only the approved
  # clinical-host source may reach its management port over IPv4.
  iptables -A "$CHAIN4" -s "$CLINICAL_IP" -p tcp --dport 22 -j ACCEPT
fi

iptables -A "$CHAIN4" -j DROP
ip6tables -A "$CHAIN6" -j DROP

iptables -I INPUT 1 -j "$CHAIN4"
INSERTED4=1
ip6tables -I INPUT 1 -j "$CHAIN6"
INSERTED6=1
ACTIVATED=1
trap - EXIT

# Remove only jumps installed by previous versions of this script. Old chains
# remain intact for rollback; the new terminal DROP chains are first in INPUT.
remove_older_jumps() {
  local table="$1" current="$2" old
  while read -r old; do
    if [ "$old" = "$current" ]; then continue; fi
    case "$old" in
      CLINIC-OS-INPUT|CLINIC-OS-INPUT6|CLINIC-OS-4-*|CLINIC-OS-6-*)
        while "$table" -C INPUT -j "$old" >/dev/null 2>&1; do
          "$table" -D INPUT -j "$old"
        done
        ;;
    esac
  done < <("$table" -S INPUT | awk '$1=="-A" && $2=="INPUT" && $3=="-j" {print $4}' | sort -u)
}

remove_older_jumps iptables "$CHAIN4"
remove_older_jumps ip6tables "$CHAIN6"

install -d -m 0750 "$FIREWALL_CONFIG_DIR"
cat >"$FIREWALL_CONFIG_DIR/firewall.env" <<ENVEOF
ROLE=${ROLE}
CLINICAL_IP=${CLINICAL_IP}
OPERATIONS_IP=${OPERATIONS_IP}
ENVEOF
chmod 0640 "$FIREWALL_CONFIG_DIR/firewall.env"

echo "firewall_applied role=${ROLE}"
iptables -nL "$CHAIN4"
