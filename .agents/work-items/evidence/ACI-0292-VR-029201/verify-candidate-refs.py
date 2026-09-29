"""Check active ACI-0292 references against staged Git blobs, not working files."""

import hashlib
import json
import subprocess

ACTIVE = (
    ".agents/work-items/ACI-0292.json",
    ".agents/work-items/task-requests/ACI-0292.json",
    ".agents/work-items/agent-outputs/ACI-0292.json",
    ".agents/work-items/validation-reports/ACI-0292-VR-029201.json",
)


def blob(path: str) -> bytes:
    return subprocess.check_output(["git", "show", f":{path}"])


def refs(value):
    if isinstance(value, dict):
        if isinstance(value.get("uri"), str) and "integrity_sha256" in value:
            yield value
        for nested in value.values():
            yield from refs(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from refs(nested)


checked = 0
for path in ACTIVE:
    data = json.loads(blob(path))
    for item in refs(data):
        uri = item["uri"]
        if not uri.startswith("repo://"):
            continue
        target = uri.removeprefix("repo://")
        actual = hashlib.sha256(blob(target)).hexdigest()
        assert actual == item["integrity_sha256"], f"{path} -> {target}: {actual}"
        checked += 1
print(f"STAGED_ACTIVE_REFS=PASS count={checked}")
