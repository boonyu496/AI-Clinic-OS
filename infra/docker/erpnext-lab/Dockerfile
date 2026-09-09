# Synthetic-only Frappe + ERPNext + Marley image for ACI-0145.
# Pins match third-party-reference/versions.yaml. Not a production image.

ARG PYTHON_VERSION=3.14
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS node

FROM python:${PYTHON_VERSION}-slim-bookworm AS builder

ARG HTTP_PROXY
ARG HTTPS_PROXY
ARG http_proxy
ARG https_proxy
ARG NO_PROXY
ARG no_proxy

COPY --from=node /usr/local /usr/local

ARG FRAPPE_BRANCH=v16.31.0
ARG FRAPPE_COMMIT=6a329d068416768ec47ccd3326b9cc95a8d7bf99
ARG ERPNEXT_BRANCH=v16.32.0
ARG ERPNEXT_COMMIT=81a6f97566b83609c3917404a560b673050e907d
ARG MARLEY_BRANCH=v16.5.1
ARG MARLEY_COMMIT=fe0af92825f3ad303dae4c6e241aa876ffd70841
ARG APT_DEBIAN_MIRROR=https://mirrors.cloud.tencent.com

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/home/frappe/.local/bin:${PATH}" \
    APT_DEBIAN_MIRROR=${APT_DEBIAN_MIRROR}

COPY --chmod=755 apt-debian-mirror.sh /usr/local/sbin/apt-debian-mirror.sh

RUN /usr/local/sbin/apt-debian-mirror.sh \
  && useradd -ms /bin/bash frappe \
  && apt_ok=0 \
  && for attempt in 1 2 3; do \
       if apt-get update \
            && find /var/lib/apt/lists -name '*Packages*' | grep -q . \
            && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y \
              git \
              curl \
              build-essential \
              libffi-dev \
              libjpeg-dev \
              liblcms2-dev \
              libldap2-dev \
              libmariadb-dev \
              libsasl2-dev \
              pkg-config \
              redis-tools \
              wait-for-it \
              mariadb-client; then \
         apt_ok=1; \
         break; \
       fi; \
       echo "ACI-0145 apt retry ${attempt}"; \
       sleep 20; \
     done \
  && test "$apt_ok" = 1 \
  && rm -rf /var/lib/apt/lists/*

# Node 24 already ships a yarn shim; overwrite it so frappe-bench postinstall cannot EEXIST.
RUN npm install -g yarn --force \
  && pip install --no-cache-dir frappe-bench

USER frappe
WORKDIR /home/frappe

RUN git config --global user.email "aci0145-synthetic@localhost" \
  && git config --global user.name "ACI-0145" \
  && git config --global --add safe.directory "*" \
  && bench init frappe-bench \
      --frappe-path https://github.com/frappe/frappe \
      --frappe-branch ${FRAPPE_BRANCH} \
      --skip-redis-config-generation \
      --skip-assets \
      --no-procfile \
      --no-backups \
      --verbose \
  && cd frappe-bench \
  && git -C apps/frappe checkout --detach ${FRAPPE_COMMIT} \
  && bench get-app erpnext https://github.com/frappe/erpnext --branch ${ERPNEXT_BRANCH} --skip-assets \
  && git -C apps/erpnext checkout --detach ${ERPNEXT_COMMIT} \
  && bench get-app healthcare https://github.com/earthians/marley --branch ${MARLEY_BRANCH} --skip-assets \
  && git -C apps/healthcare checkout --detach ${MARLEY_COMMIT} \
  && find apps -mindepth 2 -name .git -type d -prune -exec rm -rf {} +

FROM python:${PYTHON_VERSION}-slim-bookworm

ARG APT_DEBIAN_MIRROR=https://mirrors.cloud.tencent.com
ARG HTTP_PROXY
ARG HTTPS_PROXY
ARG http_proxy
ARG https_proxy
ARG NO_PROXY
ARG no_proxy
ENV APT_DEBIAN_MIRROR=${APT_DEBIAN_MIRROR}

COPY --from=node /usr/local /usr/local
COPY --chmod=755 apt-debian-mirror.sh /usr/local/sbin/apt-debian-mirror.sh

RUN /usr/local/sbin/apt-debian-mirror.sh \
  && useradd -ms /bin/bash frappe \
  && apt_ok=0 \
  && for attempt in 1 2 3; do \
       if apt-get update \
            && find /var/lib/apt/lists -name '*Packages*' | grep -q . \
            && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y \
              git \
              curl \
              libffi8 \
              libjpeg62-turbo \
              liblcms2-2 \
              libldap-2.5-0 \
              libmariadb3 \
              libsasl2-2 \
              redis-tools \
              wait-for-it \
              mariadb-client; then \
         apt_ok=1; \
         break; \
       fi; \
       echo "ACI-0145 apt retry ${attempt}"; \
       sleep 20; \
     done \
  && test "$apt_ok" = 1 \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g yarn --force \
  && pip install --no-cache-dir frappe-bench

COPY --from=builder --chown=frappe:frappe /home/frappe/frappe-bench /home/frappe/frappe-bench
COPY --chmod=755 entrypoint.sh /usr/local/bin/erpnext-lab-entrypoint.sh

USER frappe
WORKDIR /home/frappe/frappe-bench
EXPOSE 8000
ENTRYPOINT ["/usr/local/bin/erpnext-lab-entrypoint.sh"]
