"""Fixed identity GETs through an existing session; no login/password/stock query."""
import argparse
import json
import os
from pathlib import Path
import secrets
import stat
import time
import urllib.error
import urllib.request
from worker_snapshot import IDENTITY_PATH, canonical, load_manifest, proof


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, hdrs, newurl):
        return None


def collect(manifest, session_path, port, count):
    if port not in (8000, 8104) or not 1 <= count <= 64:
        raise ValueError("FIXED_LOOPBACK_PORT_OR_COUNT_INVALID")
    path = Path(session_path)
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077 or info.st_uid != os.geteuid() or info.st_size > 4096:
        raise ValueError("PRIVATE_SESSION_PERMISSION_INVALID")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        opened = os.fstat(fd)
        if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns, opened.st_mode, opened.st_uid) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_mode, info.st_uid):
            raise ValueError("SESSION_FILE_CHANGED")
        session = json.loads(os.read(fd, 4097))
    finally:
        os.close(fd)
    sid = session.get("sid")
    if not isinstance(sid, str) or not sid or len(sid) > 256 or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in sid):
        raise ValueError("SESSION_FORMAT_INVALID")
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    result = []
    for _ in range(count):
        nonce = secrets.token_hex(16)
        started = time.time()
        headers = {"Host": manifest["site_host"], "Cookie": "sid=" + sid, "Connection": "close",
                   "X-Aci0411-Proof": proof(manifest, nonce, int(started))}
        request = urllib.request.Request(f"http://127.0.0.1:{port}" + IDENTITY_PATH, headers=headers, method="GET")
        # Do not follow redirects carrying a cookie or proof to another path/site.
        try:
            with client.open(request, timeout=10) as response:
                status = response.status
                raw = response.read(4097)
                if len(raw) > 4096:
                    raise ValueError("NATIVE_IDENTITY_RESPONSE_TOO_LARGE")
                actor = json.loads(raw).get("message")
        except (urllib.error.HTTPError, urllib.error.URLError, ValueError, TypeError, AttributeError):
            status, actor = 0, None
        result.append({"nonce": nonce, "method": "GET", "path": IDENTITY_PATH, "status": status,
                       "actor": actor if actor == manifest["scope"]["user"] else None,
                       "started_at": started, "finished_at": time.time()})
        if status != 200 or actor != manifest["scope"]["user"]:
            break
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--session", required=True)
    parser.add_argument("--port", type=int, choices=(8000, 8104), default=8000)
    parser.add_argument("--count", type=int, default=16)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    rows = collect(load_manifest(args.manifest), args.session, args.port, args.count)
    fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(canonical(rows) + b"\n")
    print(json.dumps({"requests": len(rows), "all200_expected_actor": bool(rows) and all(x["status"] == 200 and x["actor"] for x in rows)}))
