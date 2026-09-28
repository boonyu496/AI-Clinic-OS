import hashlib
import json
import subprocess
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

root = Path(sys.argv[1]).resolve()
check_index = "--index" in sys.argv[2:]
items = [
    (".agents/work-items/ACI-0286.json", ".agents/schemas/work-item.schema.json"),
    (".agents/work-items/task-requests/ACI-0286.json", ".agents/schemas/task-request.schema.json"),
    (".agents/work-items/agent-outputs/ACI-0286.json", ".agents/schemas/agent-output.schema.json"),
    (".agents/work-items/validation-reports/ACI-0286-VR-028601.json", ".agents/schemas/validation-report.schema.json"),
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verify_index(rel):
    if not check_index:
        return
    blob = subprocess.run(
        ["git", "show", f":{rel}"], cwd=root, capture_output=True, check=True
    ).stdout
    if blob != (root / rel).read_bytes():
        raise AssertionError(f"index/worktree byte mismatch: {rel}")
    indexed.add(rel)


def refs(value, label):
    if isinstance(value, dict):
        uri = value.get("uri")
        if isinstance(uri, str) and uri.startswith("repo://"):
            rel = uri.removeprefix("repo://")
            target = (root / rel).resolve()
            if not target.is_relative_to(root) or not target.is_file():
                raise AssertionError(f"missing or escaped {label}: {uri}")
            expected = value.get("integrity_sha256")
            actual = sha(target.read_bytes())
            if expected != actual:
                raise AssertionError(f"mismatch {label}: {uri}: {expected} != {actual}")
            verify_index(rel)
            counts[0] += 1
        for key, child in value.items():
            refs(child, f"{label}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            refs(child, f"{label}[{index}]")


counts = [0]
indexed = set()
for path, schema_path in items:
    verify_index(path)
    data = json.loads((root / path).read_text(encoding="utf-8"))
    schema = json.loads((root / schema_path).read_text(encoding="utf-8"))
    errors = sorted(Draft202012Validator(schema).iter_errors(data), key=lambda e: list(map(str, e.path)))
    if errors:
        raise AssertionError(f"{path} schema errors: " + "; ".join(e.message[:240] for e in errors))
    expected = data.pop("integrity_sha256")
    actual = sha(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode())
    if expected != actual:
        raise AssertionError(f"{path} self hash mismatch: {expected} != {actual}")
    data["integrity_sha256"] = expected
    refs(data, path)
    print(f"PASS {path} schema/self-hash/references")
print(f"REFERENCES_VERIFIED={counts[0]}")
if check_index:
    print(f"INDEX_BYTES_VERIFIED={len(indexed)}")
