"""Correlate actual request-context receipts and an immutable native snapshot.

Value equivalence to a snapshot is not silently promoted to current database
freshness, an original-409 observation, or authorization to export history.
"""
import hashlib
import hmac
import json
from pathlib import Path
import re
from request_evidence import PROTOCOL, INSPECTOR, APPS, canonical, digest, request_scope, validate


def check_expanded_hooks(m, snapshot):
    merged = snapshot.get("merged_hooks", {})
    entry = merged.get("entry", {})
    if (merged.get("healthy") is not True or entry.get("state") != "RESIDENT_UNEXPIRED"
            or entry.get("ttl_seconds_at_sample", 0) <= 0 or digest(entry.get("projection")) != entry.get("projection_sha256")):
        raise ValueError("MERGED_HOOK_RESIDENT_EVIDENCE_REQUIRED")
    expected = {}
    for group in entry["projection"]["doc_events"]:
        for key in group["keys"]:
            if key not in m["doctypes"] and key != "*":
                continue
            target = expected.setdefault(key, {})
            if not isinstance(group["value"], dict):
                raise ValueError("DOC_EVENTS_MAPPING_UNSUPPORTED")
            for event, callbacks in group["value"].items():
                if not isinstance(callbacks, list) or any(not isinstance(x, str) for x in callbacks):
                    raise ValueError("DOC_EVENTS_CALLBACK_SHAPE_UNSUPPORTED")
                target.setdefault(event, []).extend(callbacks)
    actual = {}
    for group in snapshot["doc_events"]["projection"]:
        if group["key_kind"] != "string" or len(group["keys"]) != 1 or group["keys"][0] in actual:
            raise ValueError("EXPANDED_LOCAL_HOOK_SHAPE_UNSUPPORTED")
        actual[group["keys"][0]] = group["value"]
    if actual != expected:
        raise ValueError("EXPANDED_LOCAL_AND_RESIDENT_HOOKS_DIFFER")


def verify(manifest, receipts, transcript, inventory, expected_source_sha256):
    m = validate(manifest, now=manifest["created_at"])
    workers = inventory.get("workers")
    if (inventory.get("generation") != m["generation"] or not isinstance(workers, list) or not workers
            or len(workers) > 16 or len(set(workers)) != len(workers)
            or workers != inventory.get("before") or workers != inventory.get("after")
            or any(not re.fullmatch(r"[0-9]+-[0-9]+", x) for x in workers)):
        raise ValueError("WORKER_INVENTORY_INCOMPLETE_OR_CHANGED")
    if (not isinstance(transcript, list) or not 1 <= len(transcript) <= 512
            or len({x.get("nonce") for x in transcript}) != len(transcript)):
        raise ValueError("TRANSCRIPT_DUPLICATED_OR_INVALID")
    requests = {x["nonce"]: x for x in transcript}
    seen, evidence = set(), {w: {"items": set(), "apps": False} for w in workers}
    configuration_hash = digest({k: v for k, v in m.items() if k != "key_hex"})
    values = []
    for row in receipts:
        raw = {k: v for k, v in row.items() if k != "receipt_hmac_sha256"}
        signature = hmac.new(bytes.fromhex(m["key_hex"]), b"receipt-r2\0" + canonical(raw), hashlib.sha256).hexdigest()
        request = requests.get(row.get("nonce"))
        if (not hmac.compare_digest(row.get("receipt_hmac_sha256", ""), signature)
                or row.get("protocol") != PROTOCOL or row.get("run_id") != m["run_id"]
                or row.get("generation") != m["generation"] or row.get("scope") != m["scope"]
                or row.get("manifest_sha256") != configuration_hash or row.get("worker") not in workers
                or row.get("observer_source_sha256") != expected_source_sha256
                or not request or row["nonce"] in seen or row.get("history_read_authorized") is not False):
            raise ValueError("RECEIPT_SIGNATURE_SCOPE_SOURCE_OR_REPLAY_INVALID")
        env = {"REQUEST_METHOD": request.get("method"), "HTTP_HOST": request.get("host"),
               "PATH_INFO": request.get("path"), "QUERY_STRING": request.get("query", "")}
        path, params, actor = request_scope(m, env)
        if (row.get("path") != path or row.get("parameters_sha256") != digest(params)
                or row.get("status") != 200 or request.get("status") != 200
                or request.get("verified_native_actor") != actor
                or type(request.get("started_at")) not in (int, float)
                or type(request.get("finished_at")) not in (int, float)
                or request["started_at"] > request["finished_at"]
                or not request["started_at"] - 2 <= row.get("recorded_at_epoch", 0) <= request["finished_at"] + 5
                or not m["created_at"] <= row["recorded_at_epoch"] < m["expires_at"]):
            raise ValueError("NATIVE_REQUEST_CORRELATION_INVALID")
        snapshot = row.get("snapshot", {})
        if snapshot.get("actor") != actor or snapshot.get("phase") != "BEFORE_NATIVE_RESPONSE_CLOSE":
            raise ValueError("REQUEST_ACTOR_OR_PHASE_INVALID")
        seen.add(row["nonce"])
        if path == INSPECTOR:
            for kind in ("roles", "user_permissions", "doc_events"):
                entry = snapshot.get(kind, {})
                if entry.get("state") != "REQUEST_RESIDENT" or digest(entry.get("projection")) != entry.get("projection_sha256"):
                    raise ValueError("REQUEST_LOCAL_EVIDENCE_MISS_OR_INVALID")
                if kind in ("roles", "user_permissions") and not re.fullmatch(r"[a-f0-9]{64}", entry.get("full_value_sha256", "")):
                    raise ValueError("REQUEST_CACHE_FULL_VALUE_HASH_REQUIRED")
                if kind == "roles" and entry["full_value_sha256"] != entry["projection_sha256"]:
                    raise ValueError("ROLE_CACHE_VALUE_HASH_MISMATCH")
            doc = json.loads(params["docs"])
            check_expanded_hooks(m, snapshot)
            if request.get("verified_native_subject") != m["scope"]["user"] or request.get("verified_native_item") != doc["docname"]:
                raise ValueError("NATIVE_INSPECTOR_TARGET_NOT_CORRELATED")
            evidence[row["worker"]]["items"].add(doc["docname"])
            values.append(snapshot)
        elif path == APPS:
            entry = snapshot.get("installed_apps", {})
            if (entry.get("state") != "REQUEST_RESIDENT" or digest(entry.get("projection")) != entry.get("projection_sha256")
                    or not any(x.get("key_kind") == "ENSURE_ON_BENCH" for x in entry["projection"])
                    or request.get("verified_native_app_order") != next(x["ordered_apps"] for x in entry["projection"] if x.get("key_kind") == "ENSURE_ON_BENCH")):
                raise ValueError("INSTALLED_APP_REQUEST_CACHE_MISS_OR_RESPONSE_MISMATCH")
            evidence[row["worker"]]["apps"] = True
    if seen != set(requests) or any(row["items"] != set(m["items"]) or not row["apps"] for row in evidence.values()):
        raise ValueError("ALL_WORKER_ITEM_AND_APP_COVERAGE_REQUIRED")
    hashes = {digest({k: x[k]["projection_sha256"] for k in ("roles", "user_permissions", "doc_events")}) for x in values}
    if len(hashes) != 1:
        raise ValueError("CROSS_REQUEST_OR_WORKER_VALUE_DRIFT")
    return {"state": "CORRELATED_REQUEST_LOCAL_OBSERVATIONS_VERIFIED", "workers": len(workers), "receipts": len(seen),
            "source_sha256": expected_source_sha256, "request_local_capture_proven": True,
            "database_cache_freshness_proven": False, "global_history_snapshot_proven": False,
            "all400requirements_proven": False, "history_read_authorized": False}


def compare_snapshot(snapshot, request_receipts, live_configuration):
    if snapshot.get("kind") != "IMMUTABLE_NATIVE_BACKUP_PERMISSION_SLICE" or snapshot.get("scope") != live_configuration.get("scope"):
        raise ValueError("SNAPSHOT_SCOPE_INVALID")
    before, after = live_configuration["before"], live_configuration["after"]
    if before != after or not live_configuration.get("selected_configuration_equal"):
        raise ValueError("LIVE_CONFIGURATION_CHANGED")
    selected, live = snapshot["selected_configuration"], before["user"]
    if sorted(selected["items"], key=lambda x: x["item_code"]) != sorted(before["items"], key=lambda x: x["item_code"]):
        raise ValueError("SNAPSHOT_ORIGINAL_ITEM_VERSIONS_DO_NOT_MATCH_LIVE")
    stored = selected["user"][0]
    if stored["name"] != live["name"] or stored["modified"] != live["modified"] or stored["user_type"] != live["user_type"] or str(stored["enabled"]) != str(live["enabled"]):
        raise ValueError("SNAPSHOT_USER_VERSION_DOES_NOT_MATCH_LIVE")
    if stored.get("role_profile_name") != live.get("role_profile_name") or live.get("role_profiles"):
        raise ValueError("ROLE_PROFILE_VERSION_EVIDENCE_REQUIRED")
    roles = [x for x in selected["roles"] if x not in ("All", "Guest", "Desk User", "Administrator")]
    if sorted(roles) != sorted(live["explicit_roles"]):
        raise ValueError("SNAPSHOT_ROLE_CONFIGURATION_DRIFT")
    roles += ["All", "Guest"]
    if stored["user_type"] == "System User":
        roles.append("Desk User")
    if selected["user_permissions"] or before["all_user_permissions"].get("count") != 0 or before["all_user_permissions"].get("rows") != []:
        # Nonempty rules require ERP's native descendant/link expansion proof.
        # Never implement a second authoritative permission algorithm here.
        raise ValueError("NONEMPTY_USER_PERMISSION_NATIVE_EXPANSION_EVIDENCE_REQUIRED")
    expected_roles = set(roles)
    apps = selected["installed_apps"][0]
    if apps != before["native_installed_app_order"]:
        raise ValueError("PERSISTED_AND_NATIVE_APP_ORDER_DIFFER")
    kinds = set()
    for row in request_receipts:
        value = row["snapshot"]
        if row["path"] == INSPECTOR:
            if (set(value["roles"].get("projection", [])) != expected_roles
                    or value["user_permissions"].get("full_value_sha256") != digest({})):
                raise ValueError("RESIDENT_VALUE_DIFFERS_FROM_NATIVE_SNAPSHOT")
            kinds.add("inspector")
        elif row["path"] == APPS:
            if any(entry["ordered_apps"] != apps for entry in value["installed_apps"].get("projection", [])):
                raise ValueError("RESIDENT_APP_CACHE_DIFFERS_FROM_NATIVE_SNAPSHOT")
            kinds.add("apps")
    if kinds != {"inspector", "apps"}:
        raise ValueError("SNAPSHOT_COMPARISON_MISSING_REQUEST_KINDS")
    return {"state": "RESIDENT_VALUES_MATCH_PINNED_NATIVE_SNAPSHOT_AND_VERSIONED_CONFIG",
            "snapshot_id": snapshot["snapshot_id"], "archive_sha256": snapshot["archive_sha256"],
            "cache_snapshot_value_equivalence_proven": True,
            "live_database_freshness_proven": False,
            "reason": "Version equality and a native-job audit still require independent temporal/provenance assessment",
            "future_history_read_must_use_same_immutable_archive": True,
            "history_read_authorized": False, "all400requirements_proven": False}


if __name__ == "__main__":
    import argparse
    from request_evidence import load
    parser = argparse.ArgumentParser()
    for name in ("manifest", "transcript", "inventory", "observer-source-sha256"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    manifest = load(args.manifest, historic=True)
    rows = [json.loads(p.read_bytes()) for p in sorted(Path(manifest["export_dir"]).glob("request-*.json"))]
    transcript = json.loads(Path(args.transcript).read_bytes())
    if isinstance(transcript, dict):
        if transcript.get("unsigned_admin_identity_GETs") != 2 or transcript.get("credential_origin") != "EXISTING_PRIVATE_SESSION_ONLY" or transcript.get("history_read_authorized") is not False:
            raise ValueError("NATIVE_COLLECTOR_IDENTITY_ENVELOPE_INVALID")
        transcript = transcript["requests"]
    print(json.dumps(verify(manifest, rows, transcript,
                     json.loads(Path(args.inventory).read_bytes()), args.observer_source_sha256)))
