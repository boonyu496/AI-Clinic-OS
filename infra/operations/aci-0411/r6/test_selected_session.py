"""UID1000 real private copies and fork, synthetic fixed ERP reader only."""
import hashlib
import os
from pathlib import Path
import stat
import unittest
from unittest.mock import patch
import selected_session as selected
import permission_execution as execution
import test_permission_execution as previous


class SelectedSessionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 1000:
            raise RuntimeError('Run as actual Linux UID1000; no root substitution or skipped receipt tests')

    def setUp(self):
        self.fixture = previous.PermissionExecutionTests('test_complete_54_request_chain_and_real_private_receipt')
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.review = 'f' * 64
        f = self.fixture
        self.delegation = {'kind': 'ACI0411_SELECTED_EXISTING_SESSION_DELEGATION', 'principal': 'project_owner@ai-clinic-os',
            'decision': 'APPROVED', 'manifest_sha256': execution.digest(f.manifest), 'envelope_review_sha256': f.review_hash,
            'delegation_review_sha256': self.review, 'helper_sha256': hashlib.sha256(Path(selected.__file__).read_bytes()).hexdigest(),
            'original_session_path': str(selected.ORIGINAL_SESSION), 'existing_session_reuse_explicit': True,
            'no_login_renewal_or_server_revocation': True, 'remove_only_this_private_copy': True}
        self.raw = f.session.read_bytes()

    def run_once(self, raw=None):
        f = self.fixture
        return selected.run(f.manifest, f.approval, f.review_hash, self.delegation, self.review, f.parent,
                            self.raw if raw is None else raw, f.items_raw, f.scope_raw, f.reference_raw)

    def record(self):
        return execution.strict_json((self.fixture.parent / 'selected-session/result.json').read_bytes())

    def test_real_private_copy_54_GETs_receipt_cleanup_and_original_preserved(self):
        result = self.run_once()
        self.assertEqual(result['container_observation']['request_count'], 54)
        self.assertTrue(self.record()['private_copy_removed'])
        self.assertFalse(self.record()['server_session_expiry_proven'])
        self.assertEqual(self.fixture.session.read_bytes(), self.raw)
        for path in self.fixture.parent.rglob('*'):
            if path.is_file() and path != self.fixture.session:
                self.assertNotIn(previous.SID.encode(), path.read_bytes())
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
                self.assertEqual(path.stat().st_uid, 1000)
        self.assertEqual(stat.S_IMODE((self.fixture.parent / 'selected-session').stat().st_mode), 0o700)

    def test_missing_new_delegation_zero_HTTP(self):
        self.delegation['decision'] = 'PENDING'
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.fixture.api.calls, [])

    def test_wrong_source_hash_zero_HTTP(self):
        self.delegation['helper_sha256'] = '0' * 64
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.fixture.api.calls, [])

    def test_another_selected_origin_zero_HTTP(self):
        self.delegation['original_session_path'] = '/tmp/unapproved-session.json'
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.fixture.api.calls, [])

    def test_copy_cannot_reuse_consumed_attempt(self):
        self.run_once()
        with self.assertRaises(ValueError): self.run_once()

    def test_failed_preparation_also_cannot_repeat_login_or_copy(self):
        with patch.object(selected, 'write_new', side_effect=OSError('synthetic-audit-failure')):
            with self.assertRaises(OSError): self.run_once()
        with self.assertRaises(FileExistsError): self.run_once()
        self.assertEqual(self.fixture.api.calls, [])

    def test_failed_native_403_removes_copy_preserves_original_and_failure(self):
        self.fixture.api.status = 403
        with self.assertRaises(ValueError): self.run_once()
        self.assertTrue(self.record()['private_copy_removed'])
        self.assertFalse(self.record()['collector_completed'])
        self.assertTrue((self.fixture.run_folder() / 'failed.json').exists())
        self.assertEqual(self.fixture.session.read_bytes(), self.raw)

    def test_guest_refused_then_copy_removed(self):
        body = self.fixture.api.body
        self.fixture.api.body = lambda path: {'message': 'Guest'} if path == previous.transport.IDENTITY else body(path)
        with self.assertRaises(ValueError): self.run_once()
        self.assertTrue(self.record()['private_copy_removed'])
        self.assertFalse(self.record()['collector_completed'])

    def test_cleanup_error_audited_without_false_success(self):
        with patch.object(Path, 'unlink', side_effect=OSError('synthetic-cleanup-failure')):
            with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.record()['status'], 'FAILED_CLOSED_NO_RETRY')
        self.assertFalse(self.record()['private_copy_removed'])
        self.assertTrue((self.fixture.parent / 'selected-session/session.json').exists())

    def test_foreign_file_or_hardlink_never_unlinked(self):
        def tamper(*args):
            path = Path(args[4])
            os.link(path, path.with_name('unexpected-hardlink.json'))
            return {'status': 'SYNTHETIC_COMPLETE'}
        with patch.object(execution, 'execute_guarded', side_effect=tamper):
            with self.assertRaises(ValueError): self.run_once()
        self.assertFalse(self.record()['private_copy_removed'])
        self.assertTrue((self.fixture.parent / 'selected-session/session.json').exists())

    def test_context_drift_zero_HTTP_and_copy_removed(self):
        self.fixture.context_mock.return_value = {}
        with self.assertRaises(ValueError): self.run_once()
        self.assertTrue(self.record()['private_copy_removed'])
        self.assertEqual(self.fixture.api.calls, [])

    def test_same_approval_wrong_parent_zero_HTTP(self):
        elsewhere = self.fixture.parent / 'elsewhere'
        elsewhere.mkdir(mode=0o700)
        original = self.fixture.parent
        self.fixture.parent = elsewhere
        try:
            with self.assertRaises(ValueError): self.run_once()
        finally:
            self.fixture.parent = original
        self.assertEqual(self.fixture.api.calls, [])

    def test_invalid_size_duplicate_keys_extra_field_and_invalid_sid_zero_HTTP(self):
        for raw in [b' ' * 16385, b'{"sid":"one","sid":"two"}', b'{"sid":"a","password":"b"}', b'{"sid":"Guest"}']:
            with self.subTest(raw_length=len(raw)):
                with self.assertRaises(ValueError): self.run_once(raw)
        self.assertEqual(self.fixture.api.calls, [])

    def test_expired_manifest_zero_HTTP(self):
        self.fixture.manifest['not_after_epoch'] = 1
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.fixture.api.calls, [])

    def test_completed_receipt_audit_failure_cannot_return_success(self):
        real = selected.write_new
        def fail_result(path, raw):
            if Path(path).name == 'result.json': raise OSError('synthetic-completion-audit-failure')
            return real(path, raw)
        with patch.object(selected, 'write_new', side_effect=fail_result):
            with self.assertRaises(OSError): self.run_once()
        self.assertFalse((self.fixture.parent / 'selected-session/session.json').exists())


if __name__ == '__main__': unittest.main()
