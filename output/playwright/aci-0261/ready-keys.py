import json, urllib.request
with urllib.request.urlopen("http://127.0.0.1:3001/health/ready", timeout=8) as response:
    payload = json.load(response)
print("TOP=" + ",".join(sorted(payload.keys())))
data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
print("DATA=" + ",".join(sorted(data.keys())))
checks = data.get("checks") if isinstance(data.get("checks"), dict) else None
if isinstance(checks, dict):
    for key, value in sorted(checks.items()):
        if isinstance(value, dict):
            print(f"{key}={value.get('status') or value.get('state') or value.get('outcome') or 'obj'}")
        else:
            print(f"{key}={str(value)[:80]}")
else:
    for key, value in sorted(data.items()):
        if key in {"status", "ok"} or isinstance(value, str):
            print(f"{key}={value[:80] if isinstance(value, str) else value}")
        elif isinstance(value, dict):
            inner = value.get("status") or value.get("state") or value.get("outcome")
            if inner:
                print(f"{key}={inner}")
