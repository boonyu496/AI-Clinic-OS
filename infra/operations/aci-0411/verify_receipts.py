"""Offline verifier. Success means resident samples, never overall history clearance."""
import argparse
import hashlib
import hmac
import json
import re
from pathlib import Path
from worker_snapshot import IDENTITY_PATH, canonical, digest, load_manifest


def verify(manifest, registrations, samples, transcript, inventory):
    expected = inventory.get("workers")
    if (inventory.get("generation") != manifest["generation"] or inventory.get("before") != inventory.get("after")
            or inventory.get("before") != expected or not isinstance(expected, list) or not expected
            or len(expected) != len(set(expected)) or len(expected) > 16
            or any(not re.fullmatch(r"[0-9]+-[0-9]+", w) for w in expected)):
        raise ValueError("WORKER_INVENTORY_INCOMPLETE_OR_CHANGED")
    config_hash = digest({k: v for k, v in manifest.items() if k != "key_hex"})

    def signed(value):
        raw = {k: v for k, v in value.items() if k != "receipt_hmac_sha256"}
        actual = hmac.new(bytes.fromhex(manifest["key_hex"]), b"receipt\0" + canonical(raw), hashlib.sha256).hexdigest()
        if (not hmac.compare_digest(str(value.get("receipt_hmac_sha256", "")), actual)
                or value.get("protocol") != "ACI0411_RESIDENT_V1" or value.get("run_id") != manifest["run_id"]
                or value.get("generation") != manifest["generation"] or value.get("scope") != manifest["scope"]
                or value.get("manifest_sha256") != config_hash or value.get("worker") not in expected
                or type(value.get("recorded_at_epoch")) not in (int, float)
                or not manifest["created_at"] <= value["recorded_at_epoch"] <= manifest["expires_at"]):
            raise ValueError("RECEIPT_SIGNATURE_SCOPE_OR_GENERATION_INVALID")

    registered = set()
    for row in registrations:
        signed(row)
        if (row.get("event") != "WORKER_REGISTERED" or row["worker"] in registered
                or row.get("observer_source_sha256") != inventory.get("observer_source_sha256")):
            raise ValueError("WORKER_REGISTRATION_OR_SOURCE_INVALID")
        registered.add(row["worker"])
    if registered != set(expected):
        raise ValueError("WORKER_REGISTRATION_COVERAGE_INCOMPLETE")
    if (not isinstance(transcript, list) or len(transcript) > 1024
            or len({x.get("nonce") for x in transcript}) != len(transcript)):
        raise ValueError("NATIVE_TRANSCRIPT_INVALID")
    requests = {x["nonce"]: x for x in transcript}
    coverage, digests, seen = set(), set(), set()
    for row in samples:
        signed(row)
        request = requests.get(row.get("nonce"), {})
        if (row.get("event") != "RESIDENT_CACHE_OBSERVATION" or row.get("native_path") != IDENTITY_PATH
                or row.get("native_status") != 200 or row.get("history_read_authorized") is not False
                or row.get("nonce") in seen or request.get("actor") != manifest["scope"]["user"]
                or request.get("status") != 200 or request.get("method") != "GET" or request.get("path") != IDENTITY_PATH
                or not isinstance(request.get("started_at"), (int, float)) or not isinstance(request.get("finished_at"), (int, float))):
            raise ValueError("NATIVE_REQUEST_ACTOR_OR_REPLAY_INVALID")
        if not request["started_at"] - 2 <= row["recorded_at_epoch"] <= request["finished_at"] + 5:
            raise ValueError("NATIVE_REQUEST_RECEIPT_TIME_MISMATCH")
        seen.add(row["nonce"])
        snapshot = row.get("snapshot", {})
        if snapshot.get("state") != "RESIDENT_SAMPLE_ONLY" or snapshot.get("healthy") is not True:
            raise ValueError("RESIDENT_SAMPLE_UNAVAILABLE_OR_UNHEALTHY")
        projections = {}
        if set(snapshot.get("entries", {})) != {"app_hooks", "server_script_map"}:
            raise ValueError("CACHE_ENTRIES_INCOMPLETE")
        for kind, entry in snapshot["entries"].items():
            if (entry.get("state") != "RESIDENT_UNEXPIRED" or type(entry.get("ttl_seconds_at_sample")) not in (int, float)
                    or entry["ttl_seconds_at_sample"] <= 0 or digest(entry.get("projection")) != entry.get("projection_sha256")):
                raise ValueError("CACHE_MISS_EXPIRED_OR_PROJECTION_INVALID")
            projections[kind] = entry["projection_sha256"]
        digests.add(digest(projections))
        coverage.add(row["worker"])
    if coverage != set(expected):
        raise ValueError("WORKER_SAMPLE_COVERAGE_INCOMPLETE")
    if seen != set(requests):
        raise ValueError("NATIVE_REQUEST_RECEIPT_COVERAGE_INCOMPLETE")
    if len(digests) != 1:
        raise ValueError("WORKER_PROJECTIONS_DIVERGENT")
    return {"status": "CORRELATED_RESIDENT_SAMPLES_VERIFIED", "workers": len(coverage), "samples": len(seen),
            "projection_sha256": next(iter(digests)), "atomic_snapshot_proven": False,
            "cache_freshness_against_DB_proven": False, "past409_state_proven": False,
            "request_local_doc_events_observed": False, "all5_400_requirements_proven": False,
            "history_read_authorized": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--transcript", required=True)
    parser.add_argument("--inventory", required=True)
    args = parser.parse_args()
    manifest = load_manifest(args.manifest, historic_receipts_only=True)
    directory = Path(manifest["export_dir"])
    registrations = [json.loads(p.read_bytes()) for p in sorted(directory.glob("worker-*.json"))]
    samples = [json.loads(p.read_bytes()) for p in sorted(directory.glob("sample-*.json"))]
    value = verify(manifest, registrations, samples, json.loads(Path(args.transcript).read_bytes()), json.loads(Path(args.inventory).read_bytes()))
    # Public summary has no user, tenant, method mappings or cache contents.
    print(json.dumps(value, sort_keys=True))
