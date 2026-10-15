"""Prepare a private, finite run from the frozen 400/401 subject contract.

No remote operation, installation, credential lookup, ERP import or execution.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import time
from worker_snapshot import canonical, validate_manifest


def prepare(contract_path, subject_path, expected_contract_hash, expected_subject_hash,
            root, generation, cache_prefix, site_host):
    contract_raw = Path(contract_path).read_bytes()
    subject_raw = Path(subject_path).read_bytes()
    if hashlib.sha256(contract_raw).hexdigest() != expected_contract_hash or hashlib.sha256(subject_raw).hexdigest() != expected_subject_hash:
        raise ValueError("FROZEN_CONTRACT_OR_SUBJECT_HASH_MISMATCH")
    contract, subject = json.loads(contract_raw), json.loads(subject_raw)
    if contract.get("scope") != subject.get("scope") or subject.get("subject_user") in (None, "Guest", "Administrator"):
        raise ValueError("ORIGINAL_SUBJECT_SCOPE_INVALID")
    root = Path(root)
    if not root.is_absolute() or root.resolve() != root:
        raise ValueError("NEW_PRIVATE_ROOT_REQUIRED")
    now = int(time.time())
    value = {"run_id": "aci0411_" + secrets.token_hex(8), "generation": generation, "created_at": now,
             "expires_at": now + 900, "scope": {**contract["scope"], "user": subject["subject_user"]},
             "contract_sha256": expected_contract_hash, "cache_prefix": cache_prefix, "site_host": site_host,
             "doctypes": contract["target_doctypes"], "methods": ["frappe.auth.get_logged_user", "frappe.handler.run_doc_method"],
             "key_hex": secrets.token_hex(32), "export_dir": str(root / "receipts"), "max_records": 32}
    validate_manifest(value)
    root.mkdir(mode=0o700)  # Existing folders and runs are never overwritten.
    (root / "receipts").mkdir(mode=0o700)
    fd = os.open(root / "manifest.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(canonical(value) + b"\n")
    return {"created": True, "expires_at": value["expires_at"], "run_id": value["run_id"], "deployment_performed": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for field in ("contract", "subject", "contract-sha256", "subject-sha256", "root", "generation", "cache-prefix", "site-host"):
        parser.add_argument("--" + field, required=True)
    args = parser.parse_args()
    print(json.dumps(prepare(args.contract, args.subject, args.contract_sha256, args.subject_sha256, args.root, args.generation, args.cache_prefix, args.site_host)))
