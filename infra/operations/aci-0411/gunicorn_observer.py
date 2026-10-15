"""Gunicorn's supported hooks. Imported only through a reviewed configuration.

Compose with existing hooks explicitly; never silently replace another hook.
No endpoint, framework import, module monkeypatch, debugger or process dump.
"""
import os
from worker_snapshot import Observer, load_manifest, loaded_cache

_observer = None


def post_worker_init(worker):
    global _observer
    _observer = None
    try:
        candidate = Observer(load_manifest(os.environ["ACI0411_MANIFEST"]))
        candidate.register()
        _observer = candidate
    except Exception:
        # Diagnostic failure must not prevent native manual clinic reads. No
        # registration means no valid coverage and no evidence success.
        worker.log.warning("ACI0411_DIAGNOSTIC_INIT_FAILED")


def post_request(worker, req, environ, resp):
    if _observer is None:
        return
    try:
        _observer.observe(environ, resp.status, loaded_cache())
    except Exception:
        # Native read is already finished. Missing/failed receipts fail evidence
        # verification; never report a successful snapshot from the HTTP status.
        worker.log.warning("ACI0411_DIAGNOSTIC_RECEIPT_FAILED")
