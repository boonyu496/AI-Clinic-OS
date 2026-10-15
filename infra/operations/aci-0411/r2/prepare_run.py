"""Create a new private V2 manifest from three hash-pinned original inputs."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import time
from request_evidence import canonical, validate, FIXED_METHODS


def prepare(contract, subject, original_items, source_index, hashes, root, generation, cache_prefix, site_host):
    inputs = []
    for path, expected in zip((contract, subject, original_items, source_index), hashes):
        raw = Path(path).read_bytes()
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError("FROZEN_INPUT_HASH_MISMATCH")
        inputs.append(json.loads(raw))
    contract, subject, original_items, source_index = inputs
    if contract["scope"] != subject["scope"] or contract["scope"] != original_items["scope"]:
        raise ValueError("ORIGINAL_SCOPE_MISMATCH")
    root = Path(root)
    if not root.is_absolute() or root.resolve() != root:
        raise ValueError("NEW_PRIVATE_ROOT_REQUIRED")
    sources = {x["path"]: x["raw_sha256"] for x in source_index["files"]}
    now = int(time.time())
    m = {"run_id": "aci0411_r2_" + secrets.token_hex(8), "generation": generation, "created_at": now,
         "expires_at": now + 900, "scope": {**contract["scope"], "user": subject["subject_user"]},
         "contract_sha256": hashes[0], "cache_prefix": cache_prefix, "site_host": site_host,
         "doctypes": contract["target_doctypes"], "methods": list(FIXED_METHODS),
         "items": [x["item_code"] for x in original_items["items"]],
         "original_items_sha256": hashes[2],
         "native_source_sha256": {k: sources[p] for k, p in {"app": "frappe/app.py", "local": "frappe/utils/local.py", "caching": "frappe/utils/caching.py", "redis_wrapper": "frappe/utils/redis_wrapper.py"}.items()},
         "key_hex": secrets.token_hex(32), "export_dir": str(root / "receipts"), "max_records": 32}
    validate(m)
    root.mkdir(mode=0o700)
    (root / "receipts").mkdir(mode=0o700)
    fd = os.open(root / "manifest.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as output:
        output.write(canonical(m) + b"\n")
    return {"created": True, "run_id": m["run_id"], "expires_at": m["expires_at"], "deployment_performed": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("contract", "subject", "original-items", "source-index", "contract-sha256", "subject-sha256", "original-items-sha256", "source-index-sha256", "root", "generation", "cache-prefix", "site-host"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    print(json.dumps(prepare(args.contract, args.subject, args.original_items, args.source_index,
          [args.contract_sha256, args.subject_sha256, args.original_items_sha256, args.source_index_sha256],
          args.root, args.generation, args.cache_prefix, args.site_host)))
