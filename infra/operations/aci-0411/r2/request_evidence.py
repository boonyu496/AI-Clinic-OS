"""WSGI request-context observations. No DB/Redis getter, hook or script call.

New deployment candidate, never a live patch to the frozen V1 observer.
"""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import stat
import sys
import threading
import time
from urllib.parse import parse_qsl

sys.path.append(str(Path(__file__).resolve().parent.parent))
from worker_snapshot import canonical, digest, process_identity, project, resident_snapshot, _plain, validate_manifest

PROTOCOL = "ACI0411_REQUEST_V2"
IDENTITY = "/api/method/frappe.auth.get_logged_user"
INSPECTOR = "/api/method/frappe.handler.run_doc_method"
APPS = "/api/method/frappe.core.doctype.installed_applications.installed_applications.get_installed_app_order"
PERMISSIONS = "/api/method/frappe.client.get_doc_permissions"
FIXED_METHODS = [path.rsplit("/", 1)[1] for path in (IDENTITY, INSPECTOR, APPS, PERMISSIONS)]
HEADER = "HTTP_X_ACI0411_R2_PROOF"
EXTRA_FIELDS = {"items", "native_source_sha256", "original_items_sha256"}


def validate(value, now=None):
    base = {k: v for k, v in value.items() if k not in EXTRA_FIELDS}
    validate_manifest(base, now)
    if (set(value) != set(base) | EXTRA_FIELDS or value["expires_at"] - value["created_at"] > 900
            or value["max_records"] > 32 or value["scope"]["user"] in ("Guest", "Administrator")
            or value["methods"] != FIXED_METHODS
            or not re.fullmatch(r"[a-f0-9]{64}", value["original_items_sha256"])
            or not isinstance(value["items"], list) or len(value["items"]) != 3
            or any(not isinstance(x, str) or not x or len(x) > 128 for x in value["items"])
            or len(set(value["items"])) != 3
            or not isinstance(value["native_source_sha256"], dict)
            or set(value["native_source_sha256"]) != {"app", "local", "caching", "redis_wrapper"}
            or any(not re.fullmatch(r"[a-f0-9]{64}", x) for x in value["native_source_sha256"].values())):
        raise ValueError("R2_MANIFEST_INVALID")
    return value


def load(path, historic=False):
    path = Path(path)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077
                or info.st_uid not in (0, os.geteuid()) or info.st_size > 16384):
            raise ValueError("PRIVATE_MANIFEST_REQUIRED")
        value = json.loads(os.read(fd, 16385))
    finally:
        os.close(fd)
    validate(value, now=value.get("created_at") if historic else None)
    directory = Path(value["export_dir"])
    info = directory.lstat()
    if (directory.resolve() != directory or not stat.S_ISDIR(info.st_mode)
            or info.st_mode & 0o077 or info.st_uid != os.geteuid()):
        raise ValueError("PRIVATE_DIRECTORY_REQUIRED")
    return value


def request_scope(m, env):
    if env.get("REQUEST_METHOD") != "GET" or env.get("HTTP_HOST") != m["site_host"]:
        raise ValueError("FIXED_GET_HOST_REQUIRED")
    raw = env.get("QUERY_STRING", "")
    if not isinstance(raw, str) or len(raw) > 4096:
        raise ValueError("QUERY_TOO_LARGE")
    pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True, max_num_fields=4)
    params = dict(pairs)
    if len(params) != len(pairs):
        raise ValueError("DUPLICATE_QUERY_PARAMETER")
    path = env.get("PATH_INFO")
    if path == IDENTITY and not params:
        return path, params, m["scope"]["user"]
    if path == APPS and not params:
        return path, params, "Administrator"
    if path == PERMISSIONS and params.get("doctype") == "Item" and params.get("docname") in m["items"] and set(params) == {"doctype", "docname"}:
        return path, params, m["scope"]["user"]
    if path == INSPECTOR and set(params) == {"method", "docs"} and params["method"] == "debug":
        doc = json.loads(params["docs"])
        expected = {"doctype": "Permission Inspector", "name": "Permission Inspector", "modified": None,
                    "ref_doctype": "Item", "docname": doc.get("docname"),
                    "user": m["scope"]["user"], "permission_type": "read"}
        if doc == expected and doc["docname"] in m["items"]:
            return path, params, "Administrator"
    raise ValueError("FIXED_NATIVE_OPERATION_REQUIRED")


def proof(m, env, nonce, stamp):
    path, params, actor = request_scope(m, env)
    message = canonical([PROTOCOL, m["run_id"], m["generation"], m["scope"], m["site_host"], path, params, actor, nonce, stamp])
    signature = hmac.new(bytes.fromhex(m["key_hex"]), b"request-r2\0" + message, hashlib.sha256).hexdigest()
    return f"{stamp}.{nonce}.{signature}"


def authorize(m, env, now):
    token = env.get(HEADER, "")
    if not isinstance(token, str) or not re.fullmatch(r"[0-9]{10}\.[a-f0-9]{32}\.[a-f0-9]{64}", token):
        raise ValueError("SIGNED_R2_REQUEST_REQUIRED")
    stamp, nonce, _ = token.split(".")
    if not m["created_at"] <= int(stamp) <= now < m["expires_at"] or abs(now - int(stamp)) > 30:
        raise ValueError("PROOF_EXPIRED")
    if not hmac.compare_digest(token, proof(m, env, nonce, int(stamp))):
        raise ValueError("PROOF_MISMATCH")
    return nonce


def local_snapshot(m, native, caching):
    """Only read populated Local fields and exact keys; no default-producing map access."""
    local = vars(native).get("local")
    if local is None:
        raise ValueError("REQUEST_LOCAL_UNAVAILABLE")
    session = getattr(local, "session", None)
    actor = session.get("user") if isinstance(session, dict) else None
    result = {"actor": actor, "roles": {"state": "MISS"}, "user_permissions": {"state": "MISS"},
              "doc_events": {"state": "MISS"}, "installed_apps": {"state": "MISS"},
              "phase": "BEFORE_NATIVE_RESPONSE_CLOSE", "database_freshness_proven": False}
    site = getattr(local, "site", None)
    conf = getattr(local, "conf", None)
    if site != m["site_host"] or not isinstance(conf, dict) or conf.get("db_name", "") + "|" != m["cache_prefix"]:
        raise ValueError("REQUEST_SITE_DATABASE_SCOPE_MISMATCH")
    cache = getattr(local, "cache", None)
    if isinstance(cache, dict):
        for name, output in (("roles", "roles"), ("user_permissions", "user_permissions")):
            table = cache.get((m["cache_prefix"] + name).encode())
            if not isinstance(table, dict) or m["scope"]["user"] not in table:
                continue
            value = _plain(table[m["scope"]["user"]])
            if name == "roles":
                if not isinstance(value, list) or len(value) > 100 or any(not isinstance(x, str) for x in value) or len(set(value)) != len(value):
                    raise ValueError("ROLE_CACHE_LAYOUT_UNSUPPORTED")
                projection = value
            else:
                if not isinstance(value, dict):
                    raise ValueError("USER_PERMISSION_CACHE_LAYOUT_UNSUPPORTED")
                projection = {k: v for k, v in value.items() if k in m["doctypes"]}
            result[output] = {"state": "REQUEST_RESIDENT", "projection": projection,
                              "full_value_sha256": digest(value), "projection_sha256": digest(projection)}
    events = getattr(local, "doc_events_hooks", None)
    if events is not None:
        projection = project("app_hooks", {"doc_events": events}, m)["doc_events"]
        result["doc_events"] = {"state": "REQUEST_RESIDENT", "projection": projection, "projection_sha256": digest(projection)}
    resident = resident_snapshot(vars(native).get("client_cache"), m)
    result["merged_hooks"] = {"healthy": resident.get("healthy"), "entry": resident.get("entries", {}).get("app_hooks", {"state": resident.get("state")})}
    function = vars(native).get("get_installed_apps")
    original = getattr(function, "__wrapped__", None)
    request_cache = getattr(local, "request_cache", None)
    rows = request_cache.get(original) if original is not None and isinstance(request_cache, dict) else None
    if isinstance(rows, dict):
        sentinel = vars(caching).get("_KWD_MARK") if caching is not None else None
        projections = []
        if len(rows) > 8:
            raise ValueError("INSTALLED_APPS_CACHE_LAYOUT_UNSUPPORTED")
        for key, value in list(rows.items()):
            if key == ():
                kind = "DEFAULT"
            elif sentinel is not None and key == ((), sentinel, frozenset({("_ensure_on_bench", True)})):
                kind = "ENSURE_ON_BENCH"
            else:
                raise ValueError("INSTALLED_APPS_CACHE_KEY_UNSUPPORTED")
            if not isinstance(value, list) or len(value) > 64 or any(not isinstance(x, str) or not re.fullmatch(r"[a-zA-Z0-9_]{1,80}", x) for x in value) or len(set(value)) != len(value):
                raise ValueError("INSTALLED_APPS_CACHE_VALUE_UNSUPPORTED")
            projections.append({"key_kind": kind, "ordered_apps": list(value)})
        if projections:
            result["installed_apps"] = {"state": "REQUEST_RESIDENT", "projection": projections, "projection_sha256": digest(projections)}
    if len(canonical(result)) > 65536:
        raise ValueError("REQUEST_PROJECTION_TOO_LARGE")
    return result


class Observer:
    def __init__(self, manifest):
        self.manifest = validate(manifest)
        self.worker = process_identity()
        self.lock = threading.Lock()
        self.seen = set()

    def record(self, nonce, env, status, native, caching):
        m = self.manifest
        with self.lock:
            # Gunicorn --preload constructs the middleware in the master.
            # Identify and reset bookkeeping after fork, inside the worker.
            actual_worker = process_identity()
            if actual_worker != self.worker:
                self.worker, self.seen = actual_worker, set()
            if nonce in self.seen or len(self.seen) >= m["max_records"]:
                return
            # Reserve before writing: failure is retained and never silently retried.
            self.seen.add(nonce)
            if authorize(m, env, time.time()) != nonce:
                raise ValueError("REQUEST_NONCE_MISMATCH")
            path, params, actor = request_scope(m, env)
            if str(status).split(" ", 1)[0] != "200":
                return
            snapshot = local_snapshot(m, native, caching)
            if snapshot["actor"] != actor:
                raise ValueError("NATIVE_ACTOR_MISMATCH")
            value = {"protocol": PROTOCOL, "run_id": m["run_id"], "generation": m["generation"],
                     "manifest_sha256": digest({k: v for k, v in m.items() if k != "key_hex"}),
                     "scope": m["scope"], "worker": self.worker, "nonce": nonce,
                     "path": path, "parameters_sha256": digest(params), "status": 200,
                     "recorded_at_epoch": time.time(), "snapshot": snapshot,
                     "observer_source_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                     "history_read_authorized": False}
            value["receipt_hmac_sha256"] = hmac.new(bytes.fromhex(m["key_hex"]), b"receipt-r2\0" + canonical(value), hashlib.sha256).hexdigest()
            directory = Path(m["export_dir"])
            if directory.resolve() != directory:
                raise ValueError("PRIVATE_DIRECTORY_SYMLINK")
            dfd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                info = os.fstat(dfd)
                if info.st_uid != os.geteuid() or info.st_mode & 0o077:
                    raise ValueError("PRIVATE_DIRECTORY_REQUIRED")
                fd = os.open(f"request-{self.worker}-{nonce}.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dfd)
                with os.fdopen(fd, "wb") as out:
                    out.write(canonical(value) + b"\n")
                    out.flush()
                    os.fsync(out.fileno())
            finally:
                os.close(dfd)


class ResponseIterator:
    def __init__(self, inner, capture):
        self.inner, self.iterator, self.capture = inner, iter(inner), capture
        self.complete, self.closed = False, False

    def __iter__(self):
        return self

    def __next__(self):
        try:
            return next(self.iterator)
        except StopIteration:
            self.complete = True
            raise

    def close(self):
        if self.closed:
            return
        self.closed = True
        try:
            if self.complete:
                self.capture()
        finally:
            close = getattr(self.inner, "close", None)
            if close is not None:
                close()


class Middleware:
    def __init__(self, app, observer, failure=None):
        self.app, self.observer = app, observer
        self.failure = failure or (lambda: None)

    def __call__(self, env, start_response):
        try:
            nonce = authorize(self.observer.manifest, env, time.time())
        except (ValueError, TypeError, KeyError, AttributeError):
            return self.app(env, start_response)
        status = []

        def start(value, headers, exc_info=None):
            status.append(value)
            return start_response(value, headers, exc_info)

        inner = self.app(env, start)

        def capture():
            try:
                self.observer.record(nonce, env, status[-1] if status else "", sys.modules.get("frappe"), sys.modules.get("frappe.utils.caching"))
            except Exception:
                # Static failure only. Never swallow the native response close.
                try:
                    self.failure()
                except Exception:
                    pass
        return ResponseIterator(inner, capture)


def create_app():
    # Normal WSGI startup import, not runtime injection or a framework getter.
    from frappe.app import application
    import logging
    try:
        manifest = load(os.environ["ACI0411_R2_MANIFEST"])
        modules = {"app": "frappe.app", "local": "frappe.utils.local", "caching": "frappe.utils.caching", "redis_wrapper": "frappe.utils.redis_wrapper"}
        for kind, name in modules.items():
            module = sys.modules.get(name)
            path = vars(module).get("__file__") if module is not None else None
            if path is None or hashlib.sha256(Path(path).read_bytes()).hexdigest() != manifest["native_source_sha256"][kind]:
                raise ValueError("NATIVE_SOURCE_LAYOUT_CHANGED")
        observer = Observer(manifest)
    except Exception:
        logging.getLogger("gunicorn.error").warning("ACI0411_R2_INIT_FAILED")
        return application
    return Middleware(application, observer, lambda: logging.getLogger("gunicorn.error").warning("ACI0411_R2_RECEIPT_FAILED"))
