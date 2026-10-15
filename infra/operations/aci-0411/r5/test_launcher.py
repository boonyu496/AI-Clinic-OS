"""Offline launcher regressions: no Docker, ERP, database or native dump."""
import ast
import base64
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

import launch_job
from job_contract import FROZEN_R2, SOURCE_FILES


def payload_plan():
    root = Path(__file__).resolve().parent
    files = {**{'r5/' + n: root / n for n in SOURCE_FILES},
             **{n: root.parent / n for n in FROZEN_R2}}
    bundle = {n: {'base64': base64.b64encode(p.read_bytes()).decode(),
                  'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for n, p in files.items()}
    # These are valid base64 bytes containing every former placeholder, plus
    # quotes/newlines in plain data. They must survive insertion unchanged.
    collision = 'PLANBUNDLERUNPREPARED' * 4
    base64.b64decode(collision, validate=True)
    return {'bundle_files': bundle, 'inputs': {'fixture': {'base64': collision}},
            'scope': {'clinic': "PLAN BUNDLE RUN PREPARED ' \\ \n 医院"},
            'layout': {'uid': 1000, 'gid': 1000, 'native_binary_sha256': 'e' * 64}}


def assignments(code):
    values = {}
    for node in ast.parse(code).body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            try:
                values[node.targets[0].id] = ast.literal_eval(node.value)
            except (ValueError, TypeError):
                pass
    return values


class LauncherTests(unittest.TestCase):
    def test_full_bundle_and_collision_payload_reaches_stage_unchanged(self):
        plan = payload_plan()
        captured = []
        class StopBeforeDocker(Exception):
            pass
        def stop(*args, **kwargs):
            captured.append(kwargs['input'].decode())
            raise StopBeforeDocker()
        with patch('launch_job.subprocess.run', side_effect=stop):
            with self.assertRaises(StopBeforeDocker):
                launch_job.execute_job(plan, '/tmp/BUNDLE-RUN', '/tmp/RUN-PREPARED', Path('/unused'), {})
        code = captured[0]
        compile(code, '<captured-real-stage>', 'exec')
        self.assertEqual(assignments(code)['p'], plan)
        for name, row in assignments(code)['p']['bundle_files'].items():
            self.assertEqual(hashlib.sha256(base64.b64decode(row['base64'], validate=True)).hexdigest(), row['sha256'], name)

    def test_execute_probe_and_postcheck_preserve_literals(self):
        plan = payload_plan(); captured = []; child_scripts = []
        prepared = {'manifest_path': "/tmp/RUN-BUNDLE-'\\\n/manifest.json", 'manifest_sha256': 'a' * 64,
                    'owner_approval_sha256': 'b' * 64, 'review_sha256': 'c' * 64,
                    'collision': 'PLAN BUNDLE RUN PREPARED'}
        class Input(io.BytesIO):
            def close(self):
                child_scripts.append(self.getvalue().decode()); super().close()
        class Child:
            def __init__(self, *a, **kw): self.stdin = Input(); self.polls = 0
            def poll(self):
                self.polls += 1
                return None if self.polls == 1 else 2
            def wait(self, **kw): return 2
            def kill(self): raise AssertionError('unexpected kill')
        def boundary(argv, **kw):
            code = kw['input'].decode(); captured.append(code)
            compile(code, '<actual-generated-script>', 'exec')
            return types.SimpleNamespace(returncode=0, stderr=b'', stdout=json.dumps(prepared if len(captured) == 1 else {'state': 'WAIT'}).encode())
        run = "/tmp/RUN-EXPECTED_EXE-'\\\n"
        with tempfile.TemporaryDirectory() as temp, patch('launch_job.subprocess.run', side_effect=boundary), \
                patch('launch_job.subprocess.Popen', Child), patch('launch_job.time.sleep'):
            result = launch_job.execute_job(plan, '/tmp/BUNDLE-PREPARED', run, Path(temp), {})
        self.assertEqual(result, (2, None))
        self.assertEqual(len(child_scripts), 1)
        compile(child_scripts[0], '<actual-execute>', 'exec')
        self.assertEqual(assignments(child_scripts[0])['p'], prepared)
        probe = captured[1]
        self.assertEqual(assignments(probe)['run_path'], run)
        with patch('launch_job.subprocess.run', return_value=types.SimpleNamespace(returncode=0, stdout=b'{"native_processes_remaining":0}')) as boundary:
            self.assertEqual(launch_job.confirm_native_exit(run, 'e' * 64), {'native_processes_remaining': 0})
        postcheck = boundary.call_args.kwargs['input'].decode()
        compile(postcheck, '<actual-postcheck>', 'exec')
        self.assertEqual(assignments(postcheck)['target'], '--defaults-file=' + run + '/native-client.cnf')

    def test_actual_cli_missing_plan_has_typed_failure_and_exit_two(self):
        with tempfile.TemporaryDirectory() as temp:
            command = [sys.executable, '-B', str(Path(launch_job.__file__)), '--plan', str(Path(temp) / 'absent.json'),
                       '--plan-sha256', 'a' * 64, '--owner-approval-sha256', 'b' * 64, '--review-sha256', 'c' * 64]
            result = subprocess.run(command, capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertEqual(result.stderr, '')
        self.assertEqual(json.loads(result.stdout), {'state': 'FAILED_CLOSED_PRIVATE_EVIDENCE_RETAINED', 'history_read_authorized': False})

    def test_execute_script_result_and_reconciliation_exit(self):
        captured = []
        # Obtain the actual script passed to child.stdin, without running it.
        class Input(io.BytesIO):
            def close(self): captured.append(self.getvalue().decode()); super().close()
        class Done:
            def __init__(self, *a, **kw): self.stdin = Input()
            def poll(self): return 0
            def wait(self, **kw): return 0
        prepared = {'manifest_path': '/fixture/manifest.json', 'manifest_sha256': 'a',
                    'owner_approval_sha256': 'b', 'review_sha256': 'c'}
        with tempfile.TemporaryDirectory() as temp, \
                patch('launch_job.subprocess.run', return_value=types.SimpleNamespace(returncode=0, stderr=b'', stdout=json.dumps(prepared).encode())), \
                patch('launch_job.subprocess.Popen', Done):
            launch_job.execute_job(payload_plan(), '/tmp/BUNDLE', '/tmp/RUN', Path(temp), {})
        code = captured[-1]
        for failure in (False, True):
            native = types.ModuleType('native_job'); native.run = lambda *a: {'status': 'NATIVE_JOB_COMPLETED_REVIEW_REQUIRED'}
            reconcile = types.ModuleType('reconcile')
            def compare(*a):
                if failure: raise ValueError('SYNTHETIC_RECONCILIATION_REFUSAL')
                return {'synthetic': True}
            reconcile.reconcile = compare
            with self.subTest(failure=failure), patch.dict(sys.modules, {'native_job': native, 'reconcile': reconcile}), \
                    patch('job_contract.write_new'), patch('sys.stdout', new_callable=io.StringIO) as output, \
                    patch.object(sys, 'path', sys.path.copy()):
                with self.assertRaises(SystemExit) as exited:
                    exec(compile(code, '<actual-execute>', 'exec'), {})
                self.assertEqual(exited.exception.code, 2 if failure else 0)
                self.assertEqual(json.loads(output.getvalue())['reconciliation'],
                                 'FAILED_NEEDS_REVIEW' if failure else 'PRIOR_R4_VALUE_EQUIVALENCE_VERIFIED')

    def test_cli_success_and_refusal_exit_codes_at_launch_boundary(self):
        args = ['--plan', '/fixture', '--plan-sha256', 'a' * 64,
                '--owner-approval-sha256', 'b' * 64, '--review-sha256', 'c' * 64]
        for state, expected in [('NATIVE_JOB_AND_VALUE_RECONCILIATION_COMPLETED_REVIEW_REQUIRED', 0),
                                ('FAILED_CLOSED_PRIVATE_EVIDENCE_RETAINED', 2)]:
            with self.subTest(state=state):
                runner = ('import sys,json;from unittest.mock import patch;import launch_job;'
                          'result={"state":' + repr(state) + ',"history_read_authorized":False};'
                          'p=patch("launch_job.launch",return_value=result);p.start();'
                          'sys.exit(launch_job.main(' + repr(args) + '))')
                result = subprocess.run([sys.executable, '-B', '-c', runner], cwd=Path(launch_job.__file__).parent,
                                        capture_output=True, text=True, timeout=5)
                self.assertEqual(result.returncode, expected, result.stderr)
                self.assertEqual(result.stderr, '')
                self.assertEqual(json.loads(result.stdout)['state'], state)


if __name__ == '__main__':
    unittest.main()
