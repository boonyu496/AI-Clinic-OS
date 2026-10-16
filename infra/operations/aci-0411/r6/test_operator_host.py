"""Exercise the complete operator exception/finally path with synthetic Docker.

The host filesystem is real; UID, Docker, credential selection and HTTP are
simulated here. Existing Linux UID1000 tests cover the collector's POSIX seam.
"""
import base64
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
import operator_host as operator


PASSWORD = 'SYNTHETIC_OPERATOR_PASSWORD'
SUCCESS = 'SESSION_CLOSED_AWAITING_EXTERNAL_WITNESS_AND_INDEPENDENT_REVIEW'


class OperatorHostTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='aci0411-host-'))
        self.calls = []
        self.password_reads = 0
        self.mode = 'success'
        self.summary = {'status': SUCCESS, 'collector_private_receipt_sha256': 'a' * 64}
        source = Path(__file__).resolve().parent.parent
        files = {name: (source / name).read_bytes() for name in operator.RUNTIME_FILES}
        raw_manifest, raw_approval = b'{"synthetic":true}', b'{"approved":"fixture"}'
        self.config = {
            'source': str(self.root / 'source'), 'parent': str(self.root / 'private'),
            'backend': operator.BACKEND, 'expected_sources': {k: operator.sha(v) for k, v in files.items()},
            'expected_services': {'synthetic-service': 'unchanged'}, 'context': {'synthetic': 'unchanged'},
            'auth_sources': {}, 'manifest_sha256': operator.sha(raw_manifest),
            'approval_sha256': operator.sha(raw_approval), 'deadline': 4102444800,
            'observation': 'aci0411_permission_' + '1' * 24,
            'original_witness': "import json\ndef service_state():return {'synthetic-service':'unchanged'}\ndef context():return {'synthetic':'unchanged'}\nprint(json.dumps({'services':service_state(),'container_context':context()}))",
        }
        private = {'manifest.json': raw_manifest, 'owner-approval.json': raw_approval,
                   'original-items.json': b'{}', 'scope-source.json': b'{}', 'reference-configuration.json': b'{}'}
        self.payload = {label: {k: base64.b64encode(v).decode() for k, v in values.items()}
                        for label, values in [('source_files', files), ('private_files', private)]}

    def docker(self, argv, input=b'', **kwargs):
        if '-c' in argv:
            code = argv[-1]
            # Check the exact argument crossing the Docker boundary. Returning a
            # synthetic result alone previously hid invalid embedded programs.
            compile(code, '<actual-docker-python-c>', 'exec')
            step = 'staging' if 'STAGING_FAILED_CLOSED' in code else (
                'predispatch' if 'runtime_and_control_and_original_inputs' in code else 'readback')
            self.calls.append(step)
            if self.mode == step + '-timeout':
                raise subprocess.TimeoutExpired('synthetic', 30, output=b'partial', stderr=b'partial-error')
            if self.mode == step + '-failure':
                return types.SimpleNamespace(returncode=1, stdout=b'{"status":"fixture_failure"}', stderr=b'fixture-error')
            if step == 'staging':
                result = {'source_files': 11, 'private_files': 5, 'parent_uid': 1000, 'parent_mode': '0o700'}
            elif step == 'predispatch':
                result = {'uid': 1000, 'runtime_and_control_and_original_inputs': 'PASS'}
            else:
                result = {'auth_sources_match': True, 'authentication_result': self.summary,
                          'private_files': {
                              self.config['observation'] + '/receipt.json': {'sha256': 'a' * 64},
                              'native-authentication/session.json': {'exists': False}}}
            return types.SimpleNamespace(returncode=0, stdout=json.dumps(result).encode(), stderr=b'')
        self.calls.append('authentication')
        self.assertNotIn(PASSWORD, repr(argv))
        self.assertEqual(json.loads(input), {'password': PASSWORD})
        if self.mode == 'authentication-timeout':
            raise subprocess.TimeoutExpired('synthetic', 240, output=b'partial-result', stderr=b'partial-error')
        return types.SimpleNamespace(returncode=1 if self.mode == 'authentication-nonzero' else 0,
                                     stdout=json.dumps(self.summary).encode(),
                                     stderr=b'warning' if self.mode == 'authentication-stderr' else b'')

    def run_operator(self, write_failure=None):
        def password(*args):
            self.password_reads += 1
            return PASSWORD
        auth = types.SimpleNamespace(validate=lambda *args: None, authorized_password=password)
        original_put = operator.write_private
        def put(path, raw, uid=None):
            if path.name == write_failure:
                raise OSError('synthetic private write failure')
            return original_put(path, raw, uid)
        with patch.object(operator, '_check_scope'), patch.object(operator.os, 'geteuid', return_value=0, create=True), \
                patch.object(operator.os, 'O_NOFOLLOW', getattr(os, 'O_NOFOLLOW', 0), create=True), \
                patch.object(operator.subprocess, 'run', side_effect=self.docker), \
                patch.object(operator, 'write_private', side_effect=put), \
                patch.dict(sys.modules, {'authenticated_observation': auth}):
            result = operator.run(self.config, self.payload)
        self.assertNotIn(PASSWORD, json.dumps(result))
        return result

    def test_staging_failure_preserved_after_final_readback(self):
        self.mode = 'staging-failure'
        result = self.run_operator()
        self.assertEqual(result['operator_failure_phase'], 'CONTAINER_STAGING')
        self.assertEqual(result['phase'], 'CONTAINER_READBACK')
        self.assertEqual(self.password_reads, 0)
        self.assertNotIn('authentication', self.calls)
        self.assertEqual(result['status'], 'FAILED_CLOSED_NO_RETRY')

    def test_predispatch_failure_preserved_after_final_readback(self):
        self.mode = 'predispatch-failure'
        result = self.run_operator()
        self.assertEqual(result['operator_failure_phase'], 'CONTAINER_PREDISPATCH')
        self.assertEqual(result['container_steps']['predispatch']['exit_code'], 1)
        self.assertEqual(self.password_reads, 0)
        self.assertEqual(result['authentication_executor_dispatches'], 0)

    def test_predispatch_timeout_records_partial_logs_without_password_read(self):
        self.mode = 'predispatch-timeout'
        result = self.run_operator()
        self.assertTrue(result['container_steps']['predispatch']['timed_out'])
        self.assertEqual((self.root / 'private/container-predispatch.stdout').read_bytes(), b'partial')
        self.assertEqual(self.password_reads, 0)

    def test_authentication_timeout_remains_unknown_after_finally(self):
        self.mode = 'authentication-timeout'
        result = self.run_operator()
        self.assertEqual(result['status'], 'AUTHENTICATION_OUTCOME_UNKNOWN_NO_RETRY')
        self.assertEqual(result['operator_failure_phase'], 'ONE_AUTHENTICATION_EXECUTOR_DISPATCH')
        self.assertEqual(self.calls.count('authentication'), 1)

    def test_timeout_diagnostic_write_failure_cannot_erase_unknown(self):
        self.mode = 'authentication-timeout'
        result = self.run_operator(write_failure='executor.stdout')
        self.assertTrue(result['executor_timed_out'])
        self.assertEqual(result['authentication_outcome'], 'UNKNOWN_AFTER_DISPATCH_NO_RETRY')
        self.assertEqual(result['status'], 'AUTHENTICATION_OUTCOME_UNKNOWN_NO_RETRY')
        self.assertEqual(self.calls.count('authentication'), 1)

    def test_success_style_stdout_does_not_override_nonzero_exit(self):
        self.mode = 'authentication-nonzero'
        self.assertEqual(self.run_operator()['status'], 'FAILED_CLOSED_NO_RETRY')

    def test_success_style_stdout_does_not_override_stderr(self):
        self.mode = 'authentication-stderr'
        self.assertEqual(self.run_operator()['status'], 'FAILED_CLOSED_NO_RETRY')

    def test_required_host_audit_failure_cannot_report_success(self):
        result = self.run_operator(write_failure='external-runtime-witness.json')
        self.assertEqual(result['status'], 'AUDIT_READBACK_FAILED_NO_RETRY')

    def test_success_requires_readback_and_private_audit(self):
        result = self.run_operator()
        self.assertEqual(result['status'], 'EXECUTION_COMPLETE_AWAITING_INDEPENDENT_RUNTIME_REVIEW')
        self.assertTrue((self.root / 'private/external-runtime-witness.json').is_file())
        self.assertEqual(self.password_reads, 1)
        self.assertEqual(self.calls.count('authentication'), 1)

    def test_scope_rejects_stopped_ids_arbitrary_backend_paths_and_witness(self):
        config = {**self.config, 'source': '/tmp/aci0411-auth-source-' + 'a' * 40,
                  'parent': '/tmp/aci0411-auth-evidence-' + self.config['observation']}
        with patch.object(operator, 'WITNESS_SHA256', operator.sha(config['original_witness'].encode())):
            operator._check_scope(config, self.payload)
            for change in ({'backend': 'other-container'}, {'source': '/etc'},
                           {'original_witness': 'arbitrary-code'},
                           {'observation': next(iter(operator.STOPPED_OBSERVATIONS))}):
                with self.assertRaises(ValueError):
                    operator._check_scope({**config, **change}, self.payload)
            payload = copy.deepcopy(self.payload)
            payload['source_files']['../../outside'] = 'eA=='
            with self.assertRaises(ValueError):
                operator._check_scope(config, payload)


if __name__ == '__main__':
    unittest.main(verbosity=2)
