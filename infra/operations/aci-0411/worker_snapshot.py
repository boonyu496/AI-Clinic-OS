"""Short-lived, signed Gunicorn post_request observations of resident cache only.

No Frappe import, cache getter, database/Redis client, method or script execution.
Receipts are private evidence, never a permission or history-read grant.
"""
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import re
import stat
import sys
import threading
import time

IDENTITY_PATH = "/api/method/frappe.auth.get_logged_user"
HEADER = "HTTP_X_ACI0411_PROOF"
MAX_BYTES = 131072


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def validate_manifest(value, now=None):
    now = time.time() if now is None else now
    required = {"run_id", "generation", "created_at", "expires_at", "scope", "contract_sha256",
                "cache_prefix", "site_host", "doctypes", "methods", "key_hex", "export_dir", "max_records"}
    if not isinstance(value, dict) or set(value) != required:
        raise ValueError("MANIFEST_FIELDS_INVALID")
    if (not all(isinstance(value[k], str) and re.fullmatch(r"[a-zA-Z0-9_-]{8,80}", value[k]) for k in ("run_id", "generation"))
            or not re.fullmatch(r"[a-f0-9]{64}", value["key_hex"])
            or not re.fullmatch(r"[a-f0-9]{64}", value["contract_sha256"])
            or not all(type(value[k]) in (int, float) and math.isfinite(value[k]) for k in ("created_at", "expires_at"))
            or not value["created_at"] - 5 <= now < value["expires_at"] <= value["created_at"] + 1800
            or not isinstance(value["scope"], dict) or set(value["scope"]) != {"tenant", "clinic", "user"}
            or not all(isinstance(v, str) and 0 < len(v) <= 128 for v in value["scope"].values())
            or not isinstance(value["cache_prefix"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}\|", value["cache_prefix"])
            or not isinstance(value["site_host"], str) or not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", value["site_host"])
            or type(value["max_records"]) is not int or not 1 <= value["max_records"] <= 64):
        raise ValueError("MANIFEST_SCOPE_TIME_KEY_OR_LIMIT_INVALID")
    for key in ("doctypes", "methods"):
        rows = value[key]
        if (not isinstance(rows, list) or not 1 <= len(rows) <= 32 or len(set(rows)) != len(rows)
                or any(not isinstance(x, str) or not re.fullmatch(r"[A-Za-z0-9_ .-]{1,160}", x) for x in rows)):
            raise ValueError("FIXED_PROJECTION_INVALID")
    directory = Path(value["export_dir"])
    if not directory.is_absolute():
        raise ValueError("PRIVATE_DIRECTORY_MUST_BE_ABSOLUTE")
    return value


def load_manifest(path, *, historic_receipts_only=False):
    path = Path(path)
    info = path.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_mode & 0o027
            or info.st_uid not in (0, os.geteuid()) or info.st_size > 16384):
        raise ValueError("PRIVATE_MANIFEST_PERMISSION_INVALID")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        opened = os.fstat(fd)
        if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns, opened.st_mode, opened.st_uid) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_mode, info.st_uid):
            raise ValueError("MANIFEST_CHANGED")
        raw = os.read(fd, 16385)
    finally:
        os.close(fd)
    decoded = json.loads(raw)
    value = validate_manifest(decoded, now=decoded.get("created_at") if historic_receipts_only and isinstance(decoded, dict) else None)
    directory = Path(value["export_dir"])
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o077 or info.st_uid != os.geteuid():
        raise ValueError("PRIVATE_DIRECTORY_PERMISSION_INVALID")
    # Do not follow a substituted parent or export-root symlink.
    if directory.resolve() != directory:
        raise ValueError("PRIVATE_DIRECTORY_SYMLINK_INVALID")
    return value


def proof(manifest, nonce, timestamp):
    message = canonical([manifest["run_id"], manifest["generation"], manifest["scope"], manifest["site_host"], "GET", IDENTITY_PATH, nonce, timestamp])
    signature = hmac.new(bytes.fromhex(manifest["key_hex"]), b"request\0" + message, hashlib.sha256).hexdigest()
    return f"{timestamp}.{nonce}.{signature}"


def verify_proof(manifest, token, now):
    if not isinstance(token, str) or len(token) > 150:
        return None
    parts = token.split(".")
    if (len(parts) != 3 or not re.fullmatch(r"[0-9]{10}", parts[0])
            or not re.fullmatch(r"[a-f0-9]{32}", parts[1]) or not re.fullmatch(r"[a-f0-9]{64}", parts[2])):
        return None
    stamp = int(parts[0])
    if not manifest["created_at"] <= stamp < manifest["expires_at"] or abs(now - stamp) > 30:
        return None
    return parts[1] if hmac.compare_digest(token, proof(manifest, parts[1], stamp)) else None


def _plain(value, depth=0):
    if depth > 10:
        raise ValueError("PROJECTION_DEPTH_EXCEEDED")
    if value is None or type(value) in (bool, int):
        return value
    if isinstance(value, str) and len(value) <= 4096:
        return value
    if isinstance(value, (list, tuple)) and len(value) <= 512:
        return [_plain(x, depth + 1) for x in value]
    if isinstance(value, dict) and len(value) <= 512 and all(isinstance(k, str) and len(k) <= 160 for k in value):
        return {k: _plain(v, depth + 1) for k, v in value.items()}
    raise ValueError("PROJECTION_TYPE_OR_SIZE_UNSUPPORTED")


def project(kind, value, manifest):
    if not isinstance(value, dict):
        raise ValueError("CACHE_MAP_REQUIRED")
    targets = [*manifest["doctypes"], "*"]
    if kind == "app_hooks":
        result = {}
        for section in ("has_permission", "permission_query_conditions", "doc_events", "override_whitelisted_methods"):
            rows = value.get(section, {})
            if not isinstance(rows, dict):
                raise ValueError("HOOK_SECTION_NOT_MAPPING")
            keys = manifest["methods"] if section == "override_whitelisted_methods" else targets
            # Doc-event tuple keys are expanded by Frappe later. Preserve their
            # original order and type; silently dropping them would hide hooks.
            entries = []
            if len(rows) > 512:
                raise ValueError("HOOK_MAPPING_TOO_LARGE")
            for raw_key, item in rows.items():
                if isinstance(raw_key, str):
                    members = [raw_key]
                    key_kind = "string"
                elif section == "doc_events" and isinstance(raw_key, tuple) and len(raw_key) <= 32 and all(isinstance(x, str) for x in raw_key):
                    members = list(raw_key)
                    key_kind = "tuple"
                else:
                    raise ValueError("HOOK_KEY_TYPE_UNSUPPORTED")
                if any(key in keys for key in members):
                    entries.append({"key_kind": key_kind, "keys": _plain(members), "value": _plain(item)})
            result[section] = entries
        return result
    result = {"permission_query": {}, "_api": {}, "doc_events": {}}
    for section, keys in (("permission_query", targets), ("_api", manifest["methods"])):
        rows = value.get(section, {})
        if not isinstance(rows, dict):
            raise ValueError("SCRIPT_SECTION_NOT_MAPPING")
        result[section] = {key: _plain(rows[key]) for key in keys if key in rows}
    result["doc_events"] = {key: _plain(value[key]) for key in targets if key in value}
    return result


def resident_snapshot(cache, manifest, monotonic=None):
    moment = time.monotonic() if monotonic is None else monotonic
    if cache is None:
        return {"state": "CLIENT_CACHE_NOT_INITIALIZED"}
    fields = vars(cache)
    if not isinstance(fields.get("cache"), dict) or "lock" not in fields:
        return {"state": "CLIENT_CACHE_LAYOUT_UNSUPPORTED"}
    result = {"state": "RESIDENT_SAMPLE_ONLY", "healthy": fields.get("healthy") is True, "entries": {},
              "consistency": "WORKER_LOCAL_LOCKED_RESIDENT_SAMPLE_NOT_GLOBAL_SNAPSHOT"}
    with fields["lock"]:
        for kind in ("app_hooks", "server_script_map"):
            entry = fields["cache"].get((manifest["cache_prefix"] + kind).encode())
            if entry is None:
                result["entries"][kind] = {"state": "CACHE_MISS_UNAVAILABLE"}
                continue
            expiry = getattr(entry, "expiry", None)
            if type(expiry) not in (int, float) or not math.isfinite(expiry) or expiry <= moment:
                result["entries"][kind] = {"state": "EXPIRED_OR_PLACEHOLDER_UNAVAILABLE"}
                continue
            first = project(kind, entry.value, manifest)
            second = project(kind, entry.value, manifest)
            if digest(first) != digest(second):
                raise ValueError("PROJECTION_CHANGED_DURING_SAMPLE")
            result["entries"][kind] = {"state": "RESIDENT_UNEXPIRED", "ttl_seconds_at_sample": expiry - moment,
                                       "projection": first, "projection_sha256": digest(first)}
    if len(canonical(result)) > MAX_BYTES:
        raise ValueError("SNAPSHOT_TOO_LARGE")
    return result


def process_identity():
    # PID plus Linux start tick prevents treating a reused PID as the same worker.
    text = Path("/proc/self/stat").read_text()
    start_tick = text[text.rfind(")") + 2:].split()[19]
    return f"{os.getpid()}-{start_tick}"


class Observer:
    def __init__(self, manifest, worker_identity=None):
        self.manifest = validate_manifest(manifest)
        self.worker = worker_identity or process_identity()
        if not re.fullmatch(r"[0-9]+-[0-9]+", self.worker):
            raise ValueError("WORKER_ID_INVALID")
        self.count = 0
        self.lock = threading.Lock()
        self.config_hash = digest({k: v for k, v in manifest.items() if k != "key_hex"})

    def _record(self, value, name):
        value = {"protocol": "ACI0411_RESIDENT_V1", "run_id": self.manifest["run_id"],
                 "generation": self.manifest["generation"], "worker": self.worker,
                 "scope": self.manifest["scope"], "manifest_sha256": self.config_hash,
                 "recorded_at_epoch": time.time(), **value}
        value["receipt_hmac_sha256"] = hmac.new(bytes.fromhex(self.manifest["key_hex"]), b"receipt\0" + canonical(value), hashlib.sha256).hexdigest()
        raw = canonical(value) + b"\n"
        if len(raw) > MAX_BYTES + 4096:
            raise ValueError("RECEIPT_TOO_LARGE")
        # Revalidate the private root immediately before writing; dirfd pins it.
        directory = Path(self.manifest["export_dir"])
        dfd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(dfd)
            if info.st_uid != os.geteuid() or info.st_mode & 0o077:
                raise ValueError("PRIVATE_DIRECTORY_PERMISSION_INVALID")
            fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dfd)
            try:
                with os.fdopen(fd, "wb") as out:
                    out.write(raw)
                    out.flush()
                    os.fsync(out.fileno())
            except BaseException:
                # An incomplete file stays as failed evidence; never rewrite it.
                raise
        finally:
            os.close(dfd)

    def register(self):
        self._record({"event": "WORKER_REGISTERED", "observer_source_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}, f"worker-{self.worker}.json")

    def observe(self, environ, status, cache):
        now = time.time()
        if (environ.get("REQUEST_METHOD") != "GET" or environ.get("PATH_INFO") != IDENTITY_PATH
                or environ.get("HTTP_HOST") != self.manifest["site_host"]
                or environ.get("QUERY_STRING") or str(status).split(" ", 1)[0] != "200"
                or not self.manifest["created_at"] <= now < self.manifest["expires_at"]):
            return False
        nonce = verify_proof(self.manifest, environ.get(HEADER), now)
        if nonce is None:
            return False
        with self.lock:
            if self.count >= self.manifest["max_records"]:
                return False
            try:
                snapshot = resident_snapshot(cache, self.manifest)
            except (ValueError, TypeError, AttributeError):
                snapshot = {"state": "SNAPSHOT_UNAVAILABLE_LAYOUT_SIZE_OR_CONCURRENT_CHANGE"}
            self._record({"event": "RESIDENT_CACHE_OBSERVATION", "nonce": nonce, "native_path": IDENTITY_PATH,
                          "native_status": 200, "snapshot": snapshot, "history_read_authorized": False},
                         f"sample-{self.worker}-{nonce}.json")
            self.count += 1
        return True


def loaded_cache():
    module = sys.modules.get("frappe")
    return vars(module).get("client_cache") if module is not None else None
