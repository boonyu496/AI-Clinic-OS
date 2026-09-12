#!/bin/bash
set -euo pipefail

# Make the existing synthetic ERP SSH tunnel reachable from Integration's
# Docker bridge without exposing ERP on a public interface. The default bridge
# gateway is the address Docker's host-gateway token resolves to on this host.

SERVICE=clinic-erp-tunnel.service
COMPOSE_NETWORK=clinic-os-cloud-test_clinic-cloud-test
DROP_IN_DIR="/etc/systemd/system/${SERVICE}.d"
DROP_IN_FILE="${DROP_IN_DIR}/aci0180-container-gateway.conf"
SSH_CONFIG=/root/.ssh/clinic-erp.conf
LOCAL_PORT=8104

if [ "$(id -u)" -ne 0 ]; then
  echo "root is required"
  exit 1
fi

if [ ! -f "${SSH_CONFIG}" ]; then
  echo "missing synthetic ERP tunnel SSH config"
  exit 1
fi

DOCKER_GATEWAY="$(docker network inspect "${COMPOSE_NETWORK}" --format '{{(index .IPAM.Config 0).Gateway}}')"
DOCKER_SUBNET="$(docker network inspect "${COMPOSE_NETWORK}" --format '{{(index .IPAM.Config 0).Subnet}}')"
case "${DOCKER_GATEWAY}" in
  10.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[0-1].* | 192.168.*) ;;
  *)
    echo "Docker gateway is not an RFC1918 address"
    exit 1
    ;;
esac

DOCKER_INTERFACE="$(ip -o -4 address show | awk -v gateway="${DOCKER_GATEWAY}" '$4 ~ ("^" gateway "/") {print $2}')"
if [[ "${DOCKER_INTERFACE}" != br-* ]]; then
  echo "cloud-test gateway is not a private Docker bridge address"
  exit 1
fi

install -d -m 755 "${DROP_IN_DIR}"
TEMP_FILE="$(mktemp "${DROP_IN_DIR}/.aci0180-container-gateway.XXXXXX")"
trap 'rm -f "${TEMP_FILE}"' EXIT
cat >"${TEMP_FILE}" <<EOF
[Service]
ExecStart=
ExecStartPre=/bin/sh -c '/usr/sbin/iptables -C INPUT -i ${DOCKER_INTERFACE} -s ${DOCKER_SUBNET} -d ${DOCKER_GATEWAY} -p tcp --dport ${LOCAL_PORT} -m comment --comment ACI0180_ERP_DOCKER_BRIDGE -j ACCEPT || /usr/sbin/iptables -I INPUT 1 -i ${DOCKER_INTERFACE} -s ${DOCKER_SUBNET} -d ${DOCKER_GATEWAY} -p tcp --dport ${LOCAL_PORT} -m comment --comment ACI0180_ERP_DOCKER_BRIDGE -j ACCEPT'
ExecStart=/usr/bin/ssh -F ${SSH_CONFIG} -N -L 127.0.0.1:${LOCAL_PORT}:127.0.0.1:${LOCAL_PORT} -L ${DOCKER_GATEWAY}:${LOCAL_PORT}:127.0.0.1:${LOCAL_PORT} erp-lab
EOF
chmod 644 "${TEMP_FILE}"
mv "${TEMP_FILE}" "${DROP_IN_FILE}"
trap - EXIT

systemctl daemon-reload
systemctl restart "${SERVICE}"

for attempt in $(seq 1 20); do
  if curl -fsS --max-time 3 -H 'Host: lab.localhost' \
    "http://127.0.0.1:${LOCAL_PORT}/api/method/frappe.ping" >/dev/null &&
    curl -fsS --max-time 3 -H 'Host: lab.localhost' \
      "http://${DOCKER_GATEWAY}:${LOCAL_PORT}/api/method/frappe.ping" >/dev/null; then
    echo "ERP_CONTAINER_TUNNEL_READY gateway=${DOCKER_GATEWAY} subnet=${DOCKER_SUBNET}"
    exit 0
  fi
  sleep 2
done

echo "synthetic ERP tunnel did not become reachable"
exit 1
