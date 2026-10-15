"""Actual Linux Gunicorn/preload/WSGI-close integration; synthetic state, not ERP."""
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

sys.path.insert(0, str(Path(__file__).parent))
from test_evidence import manifest
from verify_evidence import verify


def workers(pid):
    ids = Path(f"/proc/{pid}/task/{pid}/children").read_text().split()
    result = []
    for pid in ids:
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
        result.append(pid + "-" + fields[19])
    return sorted(result)


APP = '''import json,sys,threading,time,os
from types import ModuleType,SimpleNamespace
from request_evidence import Middleware,Observer,load,APPS,IDENTITY
from urllib.parse import parse_qs
class Local(threading.local):pass
local=Local();native=ModuleType('frappe');native.local=local
native.client_cache=SimpleNamespace(healthy=True,lock=threading.RLock(),cache={b'fixture|app_hooks':SimpleNamespace(value={'doc_events':{'*':{'validate':['fixture.unchanged']}}},expiry=time.monotonic()+180)})
def original(*a,**k):raise AssertionError('GETTER_MUST_NOT_RUN')
def wrapped(*a,**k):raise AssertionError('GETTER_MUST_NOT_RUN')
wrapped.__wrapped__=original;native.get_installed_apps=wrapped
caching=ModuleType('frappe.utils.caching');caching._KWD_MARK=object()
sys.modules['frappe']=native;sys.modules['frappe.utils.caching']=caching
m=load(os.environ['ACI0411_R2_MANIFEST'])
class Body:
 def __init__(self,body):self.body=body
 def __iter__(self):return iter([self.body])
 def close(self):local.__dict__.clear()
def app(env,start):
 time.sleep(.03)
 local.session={'user':'Administrator'};local.site=m['site_host'];local.conf={'db_name':'fixture'}
 local.cache={b'fixture|roles':{m['scope']['user']:['fixture-role','All','Guest','Desk User']},b'fixture|user_permissions':{m['scope']['user']:{}}}
 local.doc_events_hooks={'*':{'validate':['fixture.unchanged']}}
 local.request_cache={original:{((),caching._KWD_MARK,frozenset({('_ensure_on_bench',True)})):['frappe','erpnext']}}
 value={'fixture':True,'worker':str(os.getpid()),'actor':'Administrator','apps':['frappe','erpnext']}
 if env['PATH_INFO']==IDENTITY:value['message']='Administrator'
 elif env['PATH_INFO']==APPS:value['message']=['frappe','erpnext']
 else:
  doc=json.loads(parse_qs(env['QUERY_STRING'])['docs'][0]);doc['output']='fixture debug\\n\\nOuput of has_permission: True';value['docs']=[doc]
 body=json.dumps(value).encode()
 start('200 OK',[('Content-Type','application/json'),('Content-Length',str(len(body)))])
 return Body(body)
def create_app():return Middleware(app,Observer(m))
'''


def run():
    source = Path(__file__).parent.resolve()
    with socket.socket() as sock:
        # Fail if occupied; never stop or reuse an existing listener.
        sock.bind(("127.0.0.1", 8104))
        port = 8104
    with tempfile.TemporaryDirectory(prefix="aci0411-r2-fixture-") as d:
        root = Path(d).resolve(); root.chmod(0o700)
        exports = root / "receipts"; exports.mkdir(mode=0o700)
        m = manifest(exports)
        path = root / "manifest.json"; path.write_text(json.dumps(m)); path.chmod(0o600)
        (root / "fixture_app.py").write_text(APP)
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "ACI0411_R2_MANIFEST": str(path),
               "PYTHONPATH": str(source) + os.pathsep + os.environ.get("PYTHONPATH", "")}
        command = [sys.executable, "-B", "-m", "gunicorn", "--preload", "--chdir", str(root),
                   "--bind", f"127.0.0.1:{port}", "--workers", "2", "--threads", "2",
                   "--worker-class", "gthread", "--timeout", "20", "fixture_app:create_app()"]
        with (root / "gunicorn.log").open("wb") as log:
            process = subprocess.Popen(command, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        raise RuntimeError("FIXTURE_START_FAILED:" + (root / "gunicorn.log").read_text())
                    if len(workers(process.pid)) == 2:
                        try:
                            with socket.create_connection(("127.0.0.1", port), timeout=.1): pass
                            break
                        except OSError: pass
                    time.sleep(.05)
                before = workers(process.pid)
                if len(before) != 2: raise ValueError("FIXTURE_WORKERS_NOT_READY")

                from native_collect import collect as native_collect
                session = root / "session.json"; session.write_text('{"sid":"fixture-session"}'); session.chmod(0o600)
                collected = native_collect(m, session, port, 8)
                transcript = collected["requests"]
                deadline = time.monotonic() + 5
                while len(list(exports.glob("request-*.json"))) < len(transcript) and time.monotonic() < deadline:
                    time.sleep(.02)
                after = workers(process.pid)
                inventory = {"generation": m["generation"], "workers": before, "before": before, "after": after}
                rows = [json.loads(p.read_bytes()) for p in sorted(exports.glob("request-*.json"))]
                source_hash = hashlib.sha256((source / "request_evidence.py").read_bytes()).hexdigest()
                result = verify(m, rows, transcript, inventory, source_hash)
                (root / "transcript.json").write_text(json.dumps(collected))
                (root / "inventory.json").write_text(json.dumps(inventory))
                cli = subprocess.run([sys.executable, "-B", str(source / "verify_evidence.py"), "--manifest", str(path),
                        "--transcript", str(root / "transcript.json"), "--inventory", str(root / "inventory.json"),
                        "--observer-source-sha256", source_hash], env=env, capture_output=True, timeout=5)
                if cli.returncode != 0 or json.loads(cli.stdout) != result:
                    raise ValueError("COLLECTOR_VERIFIER_CLI_PIPELINE_FAILED")
                return {"grade": "ACTUAL_LINUX_GUNICORN_PRELOAD_WSGI_CLOSE_SYNTHETIC_NOT_ERP", "result": result,
                        "native_context_destroyed_after_capture": True, "preloaded_master_not_used_as_worker": all(not x["worker"].startswith(str(process.pid) + "-") for x in rows),
                        "all_receipts_mode0600": all(p.stat().st_mode & 0o777 == 0o600 for p in exports.glob("*.json")),
                        "actual_candidate_native_collector_used": True, "unsigned_fixture_admin_identity_GETs": collected["unsigned_admin_identity_GETs"],
                        "native_collector_to_verifier_CLI_pipeline": True,
                        "source_hashes": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source.glob("*.py")},
                        "fixture_manifest_public_key_only": m, "receipts": rows, "transcript": transcript, "inventory": inventory}
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGTERM)
                    try: process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        os.killpg(process.pid, signal.SIGKILL); process.wait(timeout=5)


if __name__ == "__main__":
    print(json.dumps(run()))
