#!/bin/bash
set -euo pipefail

ROLE="${1:-clinical}"
CLINICAL_IP="${CLINICAL_IP:-82.156.85.60}"
OPERATIONS_IP="${OPERATIONS_IP:-154.8.237.187}"

install -d -m 0750 /etc/clinic-os
cat >/etc/clinic-os/firewall.env <<ENVEOF
ROLE=${ROLE}
CLINICAL_IP=${CLINICAL_IP}
OPERATIONS_IP=${OPERATIONS_IP}
ENVEOF
chmod 0640 /etc/clinic-os/firewall.env

ensure_chain() {
  local table="$1"
  local chain="$2"
  if $table -nL "$chain" >/dev/null 2>&1; then
    $table -F "$chain"
  else
    $table -N "$chain"
  fi
}

ensure_jump() {
  local table="$1"
  local parent="$2"
  local chain="$3"
  if ! $table -C "$parent" -j "$chain" >/dev/null 2>&1; then
    $table -I "$parent" 1 -j "$chain"
  fi
}

ensure_chain iptables CLINIC-OS-INPUT
iptables -A CLINIC-OS-INPUT -i lo -j ACCEPT
iptables -A CLINIC-OS-INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A CLINIC-OS-INPUT -s 169.254.0.0/16 -j ACCEPT
iptables -A CLINIC-OS-INPUT -p icmp -j ACCEPT

# Explicitly DROP prohibited internal database, cache and microservice ports on external interface
PROHIBITED_PORTS="3001,3306,3307,5432,5556,6379,8000,8080,8103,8104,8443,9000,9001,55432,55433,56379,56380"
iptables -A CLINIC-OS-INPUT -p tcp -m multiport --dports "$PROHIBITED_PORTS" -j DROP

# Role-specific ingress permissions
if [ "$ROLE" = "clinical" ]; then
  # Clinical host: SSH 22, HTTP 80 (redirect/ACME), HTTPS 443
  iptables -A CLINIC-OS-INPUT -p tcp --dport 22 -j ACCEPT
  iptables -A CLINIC-OS-INPUT -p tcp --dport 80 -j ACCEPT
  iptables -A CLINIC-OS-INPUT -p tcp --dport 443 -j ACCEPT
elif [ "$ROLE" = "operations" ]; then
  # Operations host: Only SSH 22 is allowed; HTTP/HTTPS are NEVER opened to public
  if [ -n "$CLINICAL_IP" ]; then
    iptables -A CLINIC-OS-INPUT -s "$CLINICAL_IP" -p tcp --dport 22 -j ACCEPT
  fi
  iptables -A CLINIC-OS-INPUT -p tcp --dport 22 -j ACCEPT
fi

# Default deny all other inbound traffic
iptables -A CLINIC-OS-INPUT -j DROP
ensure_jump iptables INPUT CLINIC-OS-INPUT

ensure_chain ip6tables CLINIC-OS-INPUT6
ip6tables -A CLINIC-OS-INPUT6 -i lo -j ACCEPT
ip6tables -A CLINIC-OS-INPUT6 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
ip6tables -A CLINIC-OS-INPUT6 -p ipv6-icmp -j ACCEPT

ip6tables -A CLINIC-OS-INPUT6 -p tcp -m multiport --dports "$PROHIBITED_PORTS" -j DROP

if [ "$ROLE" = "clinical" ]; then
  ip6tables -A CLINIC-OS-INPUT6 -p tcp --dport 80 -j ACCEPT
  ip6tables -A CLINIC-OS-INPUT6 -p tcp --dport 443 -j ACCEPT
fi

ip6tables -A CLINIC-OS-INPUT6 -j DROP
ensure_jump ip6tables INPUT CLINIC-OS-INPUT6

echo "firewall_applied role=${ROLE}"
iptables -nL CLINIC-OS-INPUT
