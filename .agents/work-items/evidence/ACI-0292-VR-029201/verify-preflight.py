"""Recompute the frozen ACI-0292 delivery preflight without using the shared tree."""

import hashlib
import json
from pathlib import Path

import jsonschema

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def self_digest(data: dict) -> str:
    body = {key: value for key, value in data.items() if key != "integrity_sha256"}
    raw = json.dumps(body, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()


for name, schema_name in (
    ("original-task-request.json", "task-request.schema.json"),
    ("original-work-item.json", "work-item.schema.json"),
    ("original-agent-output.json", "agent-output.schema.json"),
):
    path = HERE / name
    data = json.loads(path.read_text(encoding="utf-8"))
    schema = json.loads((ROOT / ".agents" / "schemas" / schema_name).read_text(encoding="utf-8"))
    errors = sorted(jsonschema.Draft202012Validator(schema).iter_errors(data), key=lambda item: str(item.path))
    print(f"{name}: raw_sha256={digest(path)} declared_self={data['integrity_sha256']} canonical_self={self_digest(data)} schema_errors={len(errors)}")
    for error in errors:
        print(f"  {list(error.path)}: {error.message}")

for name in ("dispensing.domain.ts", "dispensing.routes.ts", "AppPrescriptionPanel.tsx"):
    path = HERE / "original-code" / name
    print(f"original-code/{name}: raw_sha256={digest(path)}")
