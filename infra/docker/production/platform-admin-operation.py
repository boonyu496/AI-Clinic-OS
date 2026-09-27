#!/usr/bin/env python3
"""Host-local bootstrap journal. No tokens/passwords are serialized or printed."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import uuid

STAGES = {"PREPARED", "FILES_WRITTEN", "RELOAD_STARTED", "SQL_STARTED", "COMMITTED", "ROLLED_BACK", "OUTCOME_UNKNOWN", "NEEDS_RECOVERY", "CONFIG_ONLY"}

def secure_directory(directory):
    directory = Path(directory)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("STATE_DIRECTORY_UNSAFE")

def save(path, value):
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=".journal-")
    try:
        with os.fdopen(descriptor, "w") as handle:
            json.dump(value, handle, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
        descriptor = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)

def main():
    path = Path(sys.argv[1])
    command = sys.argv[2]
    secure_directory(path.parent)
    if command == "directory":
        return
    binding = hashlib.sha256(json.dumps({key: os.environ.get(key, "") for key in (
        "OIDC_ISSUER", "CLIENT_ID", "PLATFORM_ADMIN_EMAIL", "PLATFORM_ADMIN_SUBJECT",
        "PLATFORM_ADMIN_USER_ID", "PLATFORM_MEMBERSHIP_ID", "PLATFORM_ROLE_ID", "TENANT_ID", "CLINIC_ID",
        "DEX_FILE", "CREDS_OUTPUT", "COMPOSE_FILE", "ENV_FILE", "PROD_INTEGRATION_USER", "PROD_INTEGRATION_DB", "CONFIG_ONLY",
    )}, sort_keys=True).encode()).hexdigest()
    value = None
    if path.exists() or path.is_symlink():
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd) as handle:
            info = os.fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise ValueError("STATE_FILE_UNSAFE")
            value = json.load(handle)
        if value.get("binding_hash") != binding:
            raise ValueError("STATE_BINDING_CONFLICT")
        requested = os.environ.get("BOOTSTRAP_OPERATION_ID")
        if requested and requested != value["operation_id"]:
            raise ValueError("ORIGINAL_OPERATION_ID_REQUIRED")
    if command == "init":
        if value is None:
            operation = str(uuid.UUID(os.environ["BOOTSTRAP_OPERATION_ID"])) if os.environ.get("BOOTSTRAP_OPERATION_ID") else str(uuid.uuid4())
            dex = Path(os.environ["DEX_FILE"])
            creds = Path(os.environ["CREDS_OUTPUT"])
            if creds.exists():
                info = creds.lstat()
                if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                    raise ValueError("CREDENTIAL_FILE_UNSAFE")
            value = {"schema_version": 1, "operation_id": operation, "audit_event_id": operation,
                     "correlation_id": "bootstrap-" + operation, "binding_hash": binding,
                     "resource_hash": binding, "stage": "PREPARED", "dex_existed": dex.exists(),
                     "creds_existed": creds.exists(), "dex_mode": format(stat.S_IMODE(dex.stat().st_mode) if dex.exists() else 0o644, "o"),
                     "dex_hash": hashlib.sha256(dex.read_bytes()).hexdigest() if dex.exists() else "",
                     "creds_hash": hashlib.sha256(creds.read_bytes()).hexdigest() if creds.exists() else ""}
            save(path, value)
    elif value is None:
        raise ValueError("STATE_MISSING")
    elif command == "get":
        item = value[sys.argv[3]]
        print(int(item) if isinstance(item, bool) else item)
    elif command == "stage":
        stage = sys.argv[3]
        if stage not in STAGES:
            raise ValueError("INVALID_STAGE")
        value["stage"] = stage
        save(path, value)
    else:
        raise ValueError("INVALID_COMMAND")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("BOOTSTRAP_JOURNAL_REJECTED", file=sys.stderr)
        sys.exit(1)
