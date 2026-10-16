"""UID1000 POSIX receipt tests and simulated HTTP boundary, never a live ERP."""
import copy
import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile
import time
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs, unquote
import permission_execution as execution
import permission_native_reader as transport

SCOPE = {'tenant': 'synthetic-tenant', 'clinic': 'synthetic-clinic', 'user': 'synthetic-user'}
ITEMS = [{'item_code': 'synthetic-' + str(i), 'stock_uom': 'unit'} for i in range(3)]
CONTEXT = {'uid': 1000, 'native_sources': {'frappe/source_' + str(i) + '.py': 'a' * 64 for i in range(19)},
           'gunicorn_processes': [{'identity': str(i + 1) + '-100', 'ppid': 1, 'command_sha256': 'b' * 64} for i in range(3)]}
SID = 'SYNTHETIC_PRIVATE_SESSION_123456'


class API:
    def __init__(self):
        self.calls, self.closed, self.user_reads = [], 0, 0
        self.status, self.content_type, self.raw_override, self.drift = 200, 'application/json', None, False

    def body(self, target):
        url = urlsplit(target)
        query = parse_qs(url.query)
        path = unquote(url.path)
        if path == transport.IDENTITY:
            return {'message': 'Administrator'}
        if path == transport.APPS:
            return {'message': ['frappe', 'erpnext']}
        if path == transport.COUNT:
            return {'message': 0}
        if path == '/api/resource/User Permission':
            return {'data': []}
        if path == '/api/resource/User/' + SCOPE['user']:
            self.user_reads += 1
            return {'data': {'doctype': 'User', 'name': SCOPE['user'], 'enabled': 1, 'user_type': 'System User',
                             'roles': [{'role': 'Synthetic Private Role'}], 'role_profile_name': None, 'role_profiles': [],
                             'modified': 'changed' if self.drift and self.user_reads >= 3 else 'fixed'}}
        if path.startswith('/api/resource/Item/'):
            item = next(x for x in ITEMS if x['item_code'] == path.rsplit('/', 1)[1])
            return {'data': {'doctype': 'Item', 'name': item['item_code'], **item, 'disabled': 0,
                             'custom_ai_clinic_tenant_id': SCOPE['tenant'], 'custom_ai_clinic_clinic_id': SCOPE['clinic'], 'modified': 'fixed'}}
        if path in (transport.METADATA, transport.CONFIGURATION):
            dt = query['doctype'][0]
            rows = [{'role': 'Synthetic Private Role', 'permlevel': 0, 'read': 1, 'select': None,
                     'if_owner': 0, 'report': 0, 'parent': dt, 'extra_permission': None}]
            return {'docs': [{'doctype': 'DocType', 'name': dt, 'permissions': rows}]} if path == transport.METADATA else {'message': rows}
        raise AssertionError('UNEXPECTED_SYNTHETIC_ENDPOINT')

    def connection(self, host, port, timeout):
        assert (host, port) == ('127.0.0.1', 8000) and 0 < timeout <= 8
        api = self
        class Connection:
            def request(self, method, target, headers):
                assert method == 'GET' and headers['Host'] == 'erp.internal'
                assert headers['Cookie'] == 'sid=' + SID
                self.target = target
                api.calls.append(target)
            def getresponse(self):
                self.status = api.status
                return self
            def getheader(self, name):
                return api.content_type
            def read(self, limit):
                raw = api.raw_override if api.raw_override is not None else execution.canonical(api.body(self.target))
                return raw[:limit]
            def close(self):
                api.closed += 1
        return Connection()


class PermissionExecutionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 1000:
            raise RuntimeError('Run this file as Linux UID1000; do not substitute root or skip its receipt tests')

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.parent = Path(self.temp.name)
        self.parent.chmod(0o700)
        self.session = self.parent / 'existing-session.json'
        self.session.write_bytes(execution.canonical({'sid': SID}))
        self.session.chmod(0o600)
        self.api = API()
        self.addCleanup(patch.stopall)
        patch.object(transport.http.client, 'HTTPConnection', side_effect=self.api.connection).start()
        self.items_raw = execution.canonical({'scope': {k: SCOPE[k] for k in ('tenant', 'clinic')}, 'items': ITEMS})
        self.scope_raw = execution.canonical({'manifest_without_key': {'scope': SCOPE}})
        inputs = {'scope': {k: SCOPE[k] for k in ('tenant', 'clinic')}, 'subject_user': SCOPE['user'], 'items': ITEMS}
        reference_reader = transport.PermissionNativeReader(inputs, SID, 'aci0411_permission_' + '0' * 24, time.time() + 120)
        reference = execution.configuration_window(inputs, reference_reader)
        self.reference_raw = execution.canonical(reference)
        self.api.calls.clear()
        self.api.closed, self.api.user_reads = 0, 0
        for key, raw in [('ITEMS_RAW_HASH', self.items_raw), ('SCOPE_SOURCE_HASH', self.scope_raw), ('REFERENCE_RAW_HASH', self.reference_raw)]:
            patch.object(execution, key, hashlib.sha256(raw).hexdigest()).start()
        patch.object(execution, 'SCOPE_HASH', execution.digest(SCOPE)).start()
        self.context_mock = patch.object(execution, 'container_context', return_value=copy.deepcopy(CONTEXT)).start()
        self.manifest = {'kind': 'ACI0411_NATIVE_PERMISSION_OBSERVATION_V1', 'observation_id': 'aci0411_permission_' + '1' * 24,
                         'source_sha': 'c' * 40, 'collector_review_sha256': 'd' * 64,
                         'not_after_epoch': int(time.time()) + 600, 'scope_sha256': execution.digest(SCOPE),
                         'private_parent': str(self.parent),
                         'source_files': execution.sources(), 'container_context': copy.deepcopy(CONTEXT),
                         'max_seconds': 120, 'max_requests': 64, 'max_total_bytes': 32 * 1024 * 1024}
        self.review_hash = 'e' * 64
        self.approval = {'kind': 'ACI0411_PERMISSION_EXECUTION_OWNER_APPROVAL', 'principal': 'project_owner@ai-clinic-os',
                         'decision': 'APPROVED', 'manifest_sha256': execution.digest(self.manifest),
                         'source_sha': self.manifest['source_sha'], 'envelope_review_sha256': self.review_hash,
                         'one_attempt_only': True, 'existing_uid1000_and_admin_session_only': True,
                         'native_get_side_effects_acknowledged': True, 'private_receipt_and_session_lifecycle_acknowledged': True,
                         'no_history_or_business_write_authorization': True}

    def run_observation(self):
        return execution.execute(self.manifest, self.approval, self.review_hash, self.parent, self.session,
                                 self.items_raw, self.scope_raw, self.reference_raw)

    def run_folder(self):
        return self.parent / self.manifest['observation_id']

    def test_complete_54_request_chain_and_real_private_receipt(self):
        result = self.run_observation()
        self.assertEqual(result['request_count'], 54)
        self.assertFalse(result['host_services_verified_by_this_module'])
        self.assertFalse(result['history_read_authorized'])
        raw = (self.run_folder() / 'receipt.json').read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), result['private_receipt_sha256'])
        self.assertNotIn(SID.encode(), raw)
        self.assertNotIn('Synthetic Private Role', execution.canonical(result).decode())
        self.assertEqual(stat.S_IMODE(self.run_folder().stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((self.run_folder() / 'receipt.json').stat().st_mode), 0o600)
        self.assertEqual((self.run_folder() / 'receipt.json').stat().st_uid, 1000)
        self.assertEqual(self.api.closed, 54)

    def test_attempt_cannot_be_reused_after_success(self):
        self.run_observation()
        count = len(self.api.calls)
        with self.assertRaises(FileExistsError):
            self.run_observation()
        self.assertEqual(len(self.api.calls), count)

    def test_same_approval_cannot_change_private_parent_to_retry(self):
        self.run_observation()
        original_calls = len(self.api.calls)
        elsewhere = self.parent / 'elsewhere'
        elsewhere.mkdir(mode=0o700)
        args = (self.manifest, self.approval, self.review_hash, elsewhere, self.session,
                self.items_raw, self.scope_raw, self.reference_raw)
        with self.assertRaisesRegex(ValueError, 'PARENT_REQUIRED'):
            execution.execute_guarded(*args)
        self.assertEqual(len(self.api.calls), original_calls)
        self.assertEqual(list(elsewhere.iterdir()), [])

    def test_redirect_fails_once_without_following_or_zero(self):
        self.api.status = 302
        with self.assertRaisesRegex(ValueError, '^PERMISSION_OBSERVATION_FAILED_CLOSED$'):
            self.run_observation()
        failed = execution.strict_json((self.run_folder() / 'failed.json').read_bytes())
        self.assertEqual(failed['native_requests'][0]['status'], 302)
        self.assertEqual(len(self.api.calls), 1)
        with self.assertRaises(FileExistsError):
            self.run_observation()

    def test_before_context_drift_makes_no_http_calls(self):
        self.context_mock.return_value = {**CONTEXT, 'uid': 0}
        with self.assertRaises(ValueError):
            self.run_observation()
        self.assertEqual(self.api.calls, [])

    def test_after_context_drift_keeps_failed_attempt(self):
        self.context_mock.side_effect = [CONTEXT, {**CONTEXT, 'uid': 0}]
        with self.assertRaises(ValueError):
            self.run_observation()
        self.assertEqual(len(self.api.calls), 54)
        self.assertTrue((self.run_folder() / 'failed.json').exists())
        self.assertFalse((self.run_folder() / 'receipt.json').exists())

    def test_original_user_configuration_drift_is_not_accepted(self):
        self.api.drift = True
        with self.assertRaises(ValueError):
            self.run_observation()
        self.assertFalse((self.run_folder() / 'receipt.json').exists())

    def test_wrong_input_raw_fails_before_attempt_or_http(self):
        self.items_raw += b' '
        with self.assertRaisesRegex(ValueError, 'INPUT_RAW_REQUIRED'):
            self.run_observation()
        self.assertFalse(self.run_folder().exists())
        self.assertEqual(self.api.calls, [])

    def test_wrong_approval_and_source_fail_before_http(self):
        for mutate in [lambda: self.approval.__setitem__('decision', 'PENDING'),
                       lambda: self.manifest['source_files'].__setitem__('r6/native_permission_metadata.py', '0' * 64)]:
            old_m, old_a = copy.deepcopy(self.manifest), copy.deepcopy(self.approval)
            mutate()
            with self.assertRaises(ValueError):
                self.run_observation()
            self.manifest, self.approval = old_m, old_a
        self.assertEqual(self.api.calls, [])

    def test_expired_manifest_and_extra_fields_rejected(self):
        for key, value in [('not_after_epoch', int(time.time()) - 1), ('unknown', True), ('source_sha', None)]:
            old = copy.deepcopy(self.manifest)
            self.manifest[key] = value
            with self.assertRaises(ValueError):
                self.run_observation()
            self.manifest = old
        self.assertEqual(self.api.calls, [])

    def test_wide_private_parent_or_session_fails_closed(self):
        self.parent.chmod(0o755)
        with self.assertRaisesRegex(ValueError, 'PARENT_REQUIRED'):
            self.run_observation()
        self.parent.chmod(0o700)
        self.session.chmod(0o644)
        with self.assertRaises(ValueError):
            self.run_observation()
        self.assertEqual(self.api.calls, [])

    def test_private_receipt_write_failure_is_not_success(self):
        original = execution.write_new
        def fail_receipt(path, raw):
            if path.name == 'receipt.json':
                raise OSError('synthetic write failure')
            return original(path, raw)
        with patch.object(execution, 'write_new', side_effect=fail_receipt), self.assertRaises(ValueError):
            self.run_observation()
        self.assertTrue((self.run_folder() / 'failed.json').exists())

    def test_started_audit_failure_makes_no_http_calls(self):
        original = execution.write_new
        def fail_start(path, raw):
            if path.name == 'started.json':
                raise OSError('synthetic journal failure')
            return original(path, raw)
        with patch.object(execution, 'write_new', side_effect=fail_start), self.assertRaises(ValueError):
            self.run_observation()
        self.assertEqual(self.api.calls, [])

    def test_source_drift_after_capture_rejects_receipt(self):
        real_sources = execution.sources()
        with patch.object(execution, 'sources', side_effect=[real_sources, {}]), self.assertRaises(ValueError):
            self.run_observation()
        self.assertFalse((self.run_folder() / 'receipt.json').exists())

    def test_session_header_injection_is_rejected_before_http(self):
        with self.assertRaisesRegex(ValueError, 'BINDING_INVALID'):
            transport.PermissionNativeReader({'subject_user': SCOPE['user'], 'items': ITEMS}, SID + '\r\nHost: elsewhere',
                                             self.manifest['observation_id'], time.time() + 120)
        self.assertEqual(self.api.calls, [])

    def test_nonempty_user_permission_never_expands_scope(self):
        original = self.api.body
        def nonempty(target):
            if urlsplit(target).path == transport.COUNT:
                return {'message': 1}
            return original(target)
        self.api.body = nonempty
        with self.assertRaises(ValueError):
            self.run_observation()
        self.assertFalse(any('limit_start' in target for target in self.api.calls))

    def test_real_reader_rejects_arbitrary_path_and_query(self):
        reader = transport.PermissionNativeReader({'subject_user': SCOPE['user'], 'items': ITEMS}, SID,
                                                  self.manifest['observation_id'], time.time() + 120)
        for path, params in [('/api/method/login', None), ('https://example.invalid/', None),
                             (transport.METADATA, {'doctype': 'Patient'}), (transport.IDENTITY, {'cmd': 'x'})]:
            with self.assertRaisesRegex(ValueError, 'ALLOWLISTED'):
                reader.read(path, params)
        self.assertEqual(self.api.calls, [])

    def test_response_json_and_byte_failures_are_sanitized(self):
        for raw in [b'{"message":0,"message":1}', b'{"message":NaN}', b'not-json', b'x' * (2 * 1024 * 1024 + 1)]:
            reader = transport.PermissionNativeReader({'subject_user': SCOPE['user'], 'items': ITEMS}, SID,
                                                      self.manifest['observation_id'], time.time() + 120)
            self.api.raw_override = raw
            with self.assertRaisesRegex(ValueError, '^PERMISSION_NATIVE_READ_FAILED$'):
                reader.read(transport.IDENTITY)

    def test_request_total_byte_and_wallclock_budgets(self):
        reader = transport.PermissionNativeReader({'subject_user': SCOPE['user'], 'items': ITEMS}, SID,
                                                  self.manifest['observation_id'], time.time() + 120)
        reader.requests = [{}] * 64
        with self.assertRaisesRegex(ValueError, 'REQUEST_BUDGET'):
            reader.read(transport.IDENTITY)
        reader.requests = []
        reader.total_bytes = transport.MAX_TOTAL_BYTES
        with self.assertRaisesRegex(ValueError, 'READ_FAILED'):
            reader.read(transport.IDENTITY)
        reader.started = time.monotonic() - 121
        with self.assertRaisesRegex(ValueError, 'DEADLINE'):
            reader.read(transport.IDENTITY)

    def test_guarded_child_success_and_once_only_parent_claim(self):
        args = (self.manifest, self.approval, self.review_hash, self.parent, self.session,
                self.items_raw, self.scope_raw, self.reference_raw)
        result = execution.execute_guarded(*args)
        self.assertEqual(result['request_count'], 54)
        guard = execution.strict_json((self.parent / (self.manifest['observation_id'] + '.guard-result.json')).read_bytes())
        self.assertTrue(guard['child_stopped'])
        self.assertFalse(guard['watchdog_expired'])
        with self.assertRaises(FileExistsError):
            execution.execute_guarded(*args)

    def test_watchdog_stops_own_child_during_a_stalled_http_read(self):
        original = self.api.body
        def stall(target):
            time.sleep(30)
            return original(target)
        self.api.body = stall
        args = (self.manifest, self.approval, self.review_hash, self.parent, self.session,
                self.items_raw, self.scope_raw, self.reference_raw)
        started = time.monotonic()
        with patch.object(execution, 'WATCHDOG_SECONDS', 0.05), self.assertRaisesRegex(ValueError, 'WATCHDOG_EXPIRED'):
            execution.execute_guarded(*args)
        self.assertLess(time.monotonic() - started, 4)
        guard = execution.strict_json((self.parent / (self.manifest['observation_id'] + '.guard-result.json')).read_bytes())
        self.assertTrue(guard['child_stopped'])
        self.assertTrue(guard['watchdog_expired'])
        self.assertFalse((self.run_folder() / 'receipt.json').exists())


if __name__ == '__main__':
    unittest.main()
