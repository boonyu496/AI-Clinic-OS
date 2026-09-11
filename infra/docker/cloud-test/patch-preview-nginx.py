#!/usr/bin/env python3
"""Patch clinic-preview host Nginx for the synthetic cloud-test reverse proxy."""
from __future__ import annotations

import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

CONF = Path("/www/server/panel/vhost/nginx/clinic-preview.boonai.cn.conf")
API_BLOCK = """
    location ^~ /api/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Request-Id $request_id;
        proxy_read_timeout 60s;
    }
"""
DEX_BLOCK = """
    location ^~ /dex/ {
        proxy_pass http://127.0.0.1:5556/dex/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
    }
"""
LOCATION_API = re.compile(
    r"\n[ \t]*location[ \t]+(?:\^~[ \t]+)?/api/[ \t]*\{(?:[^{}]|\{[^{}]*\})*\}",
    re.MULTILINE,
)


def main() -> int:
    if not CONF.exists():
        print(f"missing {CONF}", file=sys.stderr)
        return 1
    original = CONF.read_text(encoding="utf-8")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = CONF.with_name(f"{CONF.name}.aci0162-{stamp}.bak")
    if not backup.exists():
        shutil.copy2(CONF, backup)
        print(f"backup={backup}")
    text = original
    if LOCATION_API.search(text):
        text = LOCATION_API.sub("\n" + API_BLOCK.rstrip() + "\n", text, count=1)
    elif "location / {" in text:
        text = text.replace("    location / {", API_BLOCK + "\n    location / {", 1)
    else:
        print("no insertion point for /api/", file=sys.stderr)
        return 1
    if "location ^~ /dex/" not in text and "location /dex/" not in text:
        if "location ^~ /api/" in text:
            text = text.replace("    location ^~ /api/", DEX_BLOCK + "\n    location ^~ /api/", 1)
        else:
            print("no insertion point for /dex/", file=sys.stderr)
            return 1
    text = text.replace("synthetic-non-clinical", "synthetic-cloud-test")
    if "X-AI-Clinic-Preview" not in text:
        text = text.replace(
            "server_name clinic-preview.boonai.cn;",
            "server_name clinic-preview.boonai.cn;\n    add_header X-AI-Clinic-Preview synthetic-cloud-test always;",
            1,
        )
    CONF.write_text(text, encoding="utf-8")
    print("nginx_patched")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
