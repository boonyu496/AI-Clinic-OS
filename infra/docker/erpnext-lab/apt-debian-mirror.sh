#!/bin/sh
# Rewrite Debian apt sources for the synthetic lab build.
# Default: Tencent Cloud public mirror. This is not a Tencent Cloud deploy.
set -eu

MIRROR="${APT_DEBIAN_MIRROR:-https://mirrors.cloud.tencent.com}"
PROXY="${https_proxy:-${HTTPS_PROXY:-${http_proxy:-${HTTP_PROXY:-}}}}"

printf '%s\n' \
  'Acquire::Retries "8";' \
  'Acquire::http::Timeout "30";' \
  'Acquire::https::Timeout "30";' \
  'Acquire::http::Pipeline-Depth "0";' \
  > /etc/apt/apt.conf.d/80-retries

if [ -n "${PROXY}" ]; then
  printf 'Acquire::http::Proxy "%s";\nAcquire::https::Proxy "%s";\n' \
    "${PROXY}" "${PROXY}" \
    >> /etc/apt/apt.conf.d/80-retries
fi

rewrite() {
  file="$1"
  [ -f "$file" ] || return 0
  sed -i \
    -e "s|https://deb.debian.org/debian-security|${MIRROR}/debian-security|g" \
    -e "s|http://deb.debian.org/debian-security|${MIRROR}/debian-security|g" \
    -e "s|https://deb.debian.org/debian|${MIRROR}/debian|g" \
    -e "s|http://deb.debian.org/debian|${MIRROR}/debian|g" \
    -e "s|https://security.debian.org/debian-security|${MIRROR}/debian-security|g" \
    -e "s|http://security.debian.org/debian-security|${MIRROR}/debian-security|g" \
    -e "s|https://security.debian.org|${MIRROR}/debian-security|g" \
    -e "s|http://security.debian.org|${MIRROR}/debian-security|g" \
    "$file"
}

rewrite /etc/apt/sources.list
rewrite /etc/apt/sources.list.d/debian.sources
