"""Fixed native diagnostics using an already authorized private Admin session.

No login, password discovery, permission grant, business write or new endpoint.
"""
import argparse
import concurrent.futures
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import time
from urllib.parse import urlencode
import urllib.request
from request_evidence import APPS, INSPECTOR, IDENTITY, canonical, load, proof
from snapshot_evidence import private_file


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, hdrs, newurl):
        return None


def collect(m, session_path, port=8104, cycles=8):
    if port not in (8000, 8104):
        raise ValueError("FIXED_LOOPBACK_PORT_REQUIRED")
    if type(cycles) is not int or not 1 <= cycles <= 8:
        raise ValueError("BOUNDED_REQUEST_COUNT_REQUIRED")
    with private_file(session_path, 4096) as session:
        sid = json.loads(session.read(4097)).get("sid")
    if not isinstance(sid, str) or not re_session(sid):
        raise ValueError("PRIVATE_EXISTING_SESSION_REQUIRED")

    def get(path, params, token=None, connection=None):
        headers = {"Host": m["site_host"], "Cookie": "sid=" + sid, "Connection": "keep-alive" if connection else "close"}
        if token:
            headers["X-Aci0411-R2-Proof"] = token
        target = path + ("?" + urlencode(params) if params else "")
        if connection is not None:
            connection.request("GET", target, headers=headers)
            response = connection.getresponse()
            raw = response.read(262145)
            if len(raw) > 262144:
                raise ValueError("NATIVE_RESPONSE_TOO_LARGE")
            return response.status, json.loads(raw)
        req = urllib.request.Request(f"http://127.0.0.1:{port}" + target, headers=headers, method="GET")
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        with opener.open(req, timeout=10) as response:
            raw = response.read(262145)
            if len(raw) > 262144:
                raise ValueError("NATIVE_RESPONSE_TOO_LARGE")
            return response.status, json.loads(raw)

    status, body = get(IDENTITY, {})
    if status != 200 or body.get("message") != "Administrator":
        raise ValueError("EXISTING_ADMIN_IDENTITY_NOT_VERIFIED")
    rows = []

    def one(index, connection):
        item = m["items"][index % 4] if index % 4 < 3 else None
        document = {"doctype": "Permission Inspector", "name": "Permission Inspector", "modified": None,
                    "ref_doctype": "Item", "docname": item, "user": m["scope"]["user"], "permission_type": "read"}
        path = INSPECTOR if item else APPS
        params = {"method": "debug", "docs": json.dumps(document, separators=(",", ":"))} if item else {}
        env = {"REQUEST_METHOD": "GET", "HTTP_HOST": m["site_host"], "PATH_INFO": path, "QUERY_STRING": urlencode(params)}
        nonce, started = secrets.token_hex(16), time.time()
        row = {"nonce": nonce, "method": "GET", "host": m["site_host"], "path": path, "query": env["QUERY_STRING"],
               "started_at": started, "status": 0, "verified_native_actor": None}
        try:
            status, body = get(path, params, proof(m, env, nonce, int(started)), connection)
            row["status"] = status
            if item:
                docs = body.get("docs")
                if not isinstance(docs, list) or len(docs) != 1:
                    raise ValueError("NATIVE_INSPECTOR_RESPONSE_INVALID")
                doc = docs[0]
                if any(doc.get(k) != v for k, v in document.items() if k != "modified"):
                    raise ValueError("NATIVE_INSPECTOR_TARGET_MISMATCH")
                output = doc.get("output")
                if not isinstance(output, str) or not output.endswith(("\n\nOuput of has_permission: True", "\n\nOuput of has_permission: False")):
                    raise ValueError("NATIVE_INSPECTOR_RESULT_MISSING")
                row.update(verified_native_subject=doc["user"], verified_native_item=doc["docname"], native_output_sha256=hashlib.sha256(output.encode()).hexdigest())
            else:
                apps = body.get("message")
                if not isinstance(apps, list) or not apps or len(apps) != len(set(apps)) or any(not isinstance(x, str) for x in apps):
                    raise ValueError("NATIVE_APP_ORDER_INVALID")
                row["verified_native_app_order"] = apps
            row["verified_native_actor"] = "Administrator"
        except Exception:
            row["error"] = "NATIVE_DIAGNOSTIC_OR_RESPONSE_VERIFICATION_FAILED"
        row["finished_at"] = time.time()
        return row

    def group(cycle):
        # A direct gthread connection stays on one worker. Each connection gets
        # all four fixed operations; external inventory still proves coverage.
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        try:
            return [one(cycle * 4 + (j + cycle) % 4, connection) for j in range(4)]
        finally:
            connection.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for start in range(0, cycles, 4):
            batches = list(pool.map(group, range(start, min(start + 4, cycles))))
            for batch in batches: rows.extend(batch)
            if any(x.get("error") or x["status"] != 200 for batch in batches for x in batch):
                break
    status, body = get(IDENTITY, {})
    if status != 200 or body.get("message") != "Administrator":
        raise ValueError("EXISTING_ADMIN_IDENTITY_CHANGED")
    return {"requests": rows, "unsigned_admin_identity_GETs": 2,
            "credential_origin": "EXISTING_PRIVATE_SESSION_ONLY", "history_read_authorized": False}


def re_session(value):
    return 1 <= len(value) <= 256 and all(c in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in value)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("manifest", "session", "out"):
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--port", type=int, choices=(8000, 8104), default=8104)
    parser.add_argument("--cycles", type=int, default=8)
    args = parser.parse_args()
    value = collect(load(args.manifest), args.session, args.port, args.cycles)
    fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(canonical(value) + b"\n")
    print(json.dumps({"requests": len(value["requests"]), "all200_verified": all(x["status"] == 200 and x["verified_native_actor"] for x in value["requests"])}))
