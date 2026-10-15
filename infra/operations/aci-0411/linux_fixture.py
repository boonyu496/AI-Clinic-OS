"""Actual two-worker Gunicorn transport fixture. NOT ERP runtime evidence.

Runs only a synthetic WSGI app and synthetic in-process cache on an unused
container-loopback port. Does not import Frappe, inspect ERP memory or use DB.
"""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from worker_snapshot import Observer, canonical, load_manifest
from native_collect import collect
from verify_receipts import verify
from prepare_run import prepare


def identity(pid):
    text = Path(f"/proc/{pid}/stat").read_text()
    return f"{pid}-" + text[text.rfind(")") + 2:].split()[19]


def run():
    import gunicorn
    source = Path(__file__).parent.resolve()
    # An occupied fixture port is a hard stop; never stop an existing listener.
    with socket.socket() as check:
        check.bind(("127.0.0.1", 8104))
    with tempfile.TemporaryDirectory(prefix="aci0411-fixture-") as folder:
        root = Path(folder).resolve()
        os.chmod(root, 0o700)
        exports = root / "receipts"
        exports.mkdir(mode=0o700)
        now = int(time.time())
        m = {"run_id": "fixture_run_0411", "generation": "fixture_generation_0411", "created_at": now - 1,
             "expires_at": now + 240, "scope": {"tenant": "fixture-tenant", "clinic": "fixture-clinic", "user": "fixture-user"},
             "contract_sha256": "0" * 64, "cache_prefix": "fixture|", "site_host": "fixture.localhost", "doctypes": ["Item"],
             "methods": ["frappe.auth.get_logged_user"], "key_hex": "1" * 64, "export_dir": str(exports), "max_records": 64}
        manifest_path = root / "manifest.json"
        manifest_path.write_bytes(canonical(m))
        manifest_path.chmod(0o600)
        session = root / "session.json"
        session.write_bytes(b'{"sid":"fixture-session"}')
        session.chmod(0o600)
        contract = root / "contract.json"
        subject = root / "subject.json"
        contract.write_bytes(canonical({"scope": {"tenant": "fixture-tenant", "clinic": "fixture-clinic"}, "target_doctypes": ["Item"]}))
        subject.write_bytes(canonical({"scope": {"tenant": "fixture-tenant", "clinic": "fixture-clinic"}, "subject_user": "fixture-user"}))
        prepared = prepare(contract, subject, hashlib.sha256(contract.read_bytes()).hexdigest(), hashlib.sha256(subject.read_bytes()).hexdigest(),
                           root / "prepared", m["generation"], m["cache_prefix"], m["site_host"])
        assert prepared["created"] and not prepared["deployment_performed"]
        assert (root / "prepared/manifest.json").stat().st_mode & 0o777 == 0o600
        preparation_hash_rejected = False
        try:
            prepare(contract, subject, "f" * 64, "e" * 64, root / "must-not-create", m["generation"], m["cache_prefix"], m["site_host"])
        except ValueError:
            preparation_hash_rejected = True
        assert preparation_hash_rejected and not (root / "must-not-create").exists()
        app_source = '''import json,sys,threading,time
from types import SimpleNamespace
class Cache:
 def __init__(self):
  self.lock=threading.RLock();self.healthy=True
  self.cache={b'fixture|app_hooks':SimpleNamespace(expiry=time.monotonic()+180,value={'has_permission':{'Item':['fixture.permission']}}),b'fixture|server_script_map':SimpleNamespace(expiry=time.monotonic()+180,value={'permission_query':{}})}
 def get_value(self,*a,**k):raise RuntimeError('GETTER_MUST_NOT_RUN')
sys.modules['frappe']=SimpleNamespace(client_cache=Cache())
def app(environ,start_response):
 time.sleep(0.025)
 body=json.dumps({'message':'fixture-user'}).encode()
 start_response('200 OK',[('Content-Type','application/json'),('Content-Length',str(len(body)))])
 return [body]
'''
        (root / "fixture_app.py").write_text(app_source)
        config = root / "gunicorn.conf.py"
        config.write_text("import sys\nsys.path.insert(0," + repr(str(source)) + ")\nfrom gunicorn_observer import post_worker_init,post_request\n")
        env = {**os.environ, "ACI0411_MANIFEST": str(manifest_path), "PYTHONDONTWRITEBYTECODE": "1"}
        command = [sys.executable, "-B", "-m", "gunicorn", "--config", str(config), "--pythonpath", str(source),
                   "--bind", "127.0.0.1:8104", "--workers", "2", "--threads", "2", "--timeout", "20", "fixture_app:app"]
        log = root / "gunicorn.log"
        with log.open("wb") as output:
            process = subprocess.Popen(command, cwd=root, env=env, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                deadline = time.monotonic() + 15
                while len(list(exports.glob("worker-*.json"))) != 2 and time.monotonic() < deadline:
                    if process.poll() is not None:
                        raise RuntimeError("FIXTURE_GUNICORN_START_FAILED")
                    time.sleep(0.05)
                registrations = [json.loads(p.read_bytes()) for p in exports.glob("worker-*.json")]
                assert len(registrations) == 2, "FIXTURE_WORKER_REGISTRATION_TIMEOUT"
                children = Path(f"/proc/{process.pid}/task/{process.pid}/children")
                before = sorted(identity(int(p)) for p in children.read_text().split())
                assert len(before) == 2
                transcript = []
                for batch in range(4):
                    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                        values = list(pool.map(lambda _: collect(m, session, 8104, 1), range(8)))
                    for rows in values:
                        transcript.extend(rows)
                    deadline = time.monotonic() + 2
                    while len(list(exports.glob("sample-*.json"))) < len(transcript) and time.monotonic() < deadline:
                        time.sleep(0.02)
                    samples = [json.loads(p.read_bytes()) for p in exports.glob("sample-*.json")]
                    if {x["worker"] for x in samples} == set(before):
                        break
                after = sorted(identity(int(p)) for p in children.read_text().split())
                inventory = {"generation": m["generation"], "workers": before, "before": before, "after": after,
                             "observer_source_sha256": hashlib.sha256((source / "worker_snapshot.py").read_bytes()).hexdigest()}
                result = verify(m, registrations, samples, transcript, inventory)
                # Replay attempts must never overwrite append-only receipts.
                sample = samples[0]
                duplicate_path = exports / f"sample-{sample['worker']}-{sample['nonce']}.json"
                original = duplicate_path.read_bytes()
                no_rewrite = False
                try:
                    fd = os.open(duplicate_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
                    os.close(fd)
                except FileExistsError:
                    no_rewrite = True
                assert no_rewrite and duplicate_path.read_bytes() == original
                assert all(p.stat().st_mode & 0o777 == 0o600 for p in exports.iterdir())
                manifest_path.chmod(0o644)
                unsafe_manifest_rejected = False
                try:
                    load_manifest(manifest_path)
                except ValueError:
                    unsafe_manifest_rejected = True
                finally:
                    manifest_path.chmod(0o600)
                exports.chmod(0o755)
                unsafe_directory_rejected = False
                try:
                    Observer(m, "99999-1").register()
                except ValueError:
                    unsafe_directory_rejected = True
                finally:
                    exports.chmod(0o700)
                assert unsafe_manifest_rejected and unsafe_directory_rejected
                return {"evidence_grade": "ACTUAL_LINUX_GUNICORN_SYNTHETIC_CACHE_INTEGRATION_NOT_ERP", "gunicorn_version": gunicorn.__version__,
                        "result": result, "inventory": inventory, "registrations": registrations, "samples": samples, "transcript": transcript,
                        "all_native_HTTP200_fixture_actor": all(r["status"] == 200 and r["actor"] == "fixture-user" for r in transcript),
                        "private_receipt_mode0600": True, "append_only_replay_rejected": True,
                        "world_readable_manifest_rejected": True, "nonprivate_export_directory_rejected": True,
                        "prepare_run_private_permissions_and_frozen_hash_rejection": True,
                        "actual_ERP_workers_observed": False, "framework_DB_Redis_credentials_used": False,
                        "source_hashes": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source.glob("*.py")},
                        "temporary_app_source_sha256": hashlib.sha256(app_source.encode()).hexdigest(),
                        "fixture_verification_manifest": m, "fixture_key_is_public_test_vector_only": True,
                        "sensitive_manifest_session_or_key_retained": False}
            finally:
                os.killpg(process.pid, signal.SIGTERM) if process.poll() is None else None
                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=3)
                # Only the just-started isolated process group is stopped.
                if process.returncode not in (0, -signal.SIGTERM):
                    sys.stderr.write("FIXTURE_PROCESS_EXIT_NONZERO\n" + log.read_text(errors="replace")[-6000:])


if __name__ == "__main__":
    print(json.dumps(run(), sort_keys=True))
