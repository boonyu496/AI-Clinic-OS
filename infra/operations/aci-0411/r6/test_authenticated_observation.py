"""Real Linux UID1000 files/fork/signals; synthetic native HTTP and context."""
import copy
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import signal
import sys
import time
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout
from urllib.parse import parse_qs
import authenticated_observation as runner
import native_authentication as auth
import permission_execution as execution
import test_permission_execution as previous

PASSWORD = 'SYNTHETIC_PRIVATE_PASSWORD'
NEW_SID = 'SYNTHETIC_OWNED_LOGIN_SESSION_123456'
REAL_VERIFY_RUNTIME = runner.verify_runtime


class API(previous.API):
    def __init__(self):
        super().__init__()
        self.events, self.logged_out, self.admin = [], False, 'Administrator'
        self.login_status, self.logout_status, self.verify_status = 200, 200, 403
        self.login_body = {'message': 'Logged In'}
        self.cookies = [('Set-Cookie', 'sid=' + NEW_SID + '; HttpOnly; Path=/')]
        self.verify_cookie, self.verify_type = 'Guest', 'PermissionError'
        self.verify_message = None
        self.block_headers, self.block_body, self.collector_failure = False, False, False

    def connection(self, host, port, timeout):
        assert (host, port) == ('127.0.0.1', 8000) and 0 < timeout <= 8
        api = self
        class Connection:
            def request(self, method, target, body=None, headers=None):
                assert headers['Host'] == 'erp.internal'
                assert not {'Origin', 'Referer', 'X-Frappe-CSRF-Token'} & set(headers)
                self.method, self.target = method, target
                api.events.append((method, target))
                if target.endswith('/login'):
                    assert method == 'POST' and 'Cookie' not in headers
                    assert parse_qs(body.decode()) == {'usr': ['Administrator'], 'pwd': [PASSWORD]}
                else:
                    assert headers['Cookie'] == 'sid=' + NEW_SID
                    if target.endswith('/logout'):
                        assert method == 'POST' and body == b''
                    else:
                        assert method == 'GET'
                if not target.endswith(('/login', '/logout')):
                    api.calls.append(target)
            def getresponse(self):
                target = self.target
                login, logout = target.endswith('/login'), target.endswith('/logout')
                if login and api.block_headers: time.sleep(100)
                if logout and api.logout_status == 200: api.logged_out = True
                verify = target == auth.IDENTITY and api.logged_out
                class Response:
                    status = api.login_status if login else (api.logout_status if logout else (api.verify_status if verify else (403 if api.collector_failure and '/api/resource/' in target else 200)))
                    def getheaders(self):
                        if login: return api.cookies
                        return [('Set-Cookie', 'sid=' + api.verify_cookie)] if verify else []
                    def getheader(self, name): return 'application/json'
                    def read(self, limit):
                        if login:
                            if api.block_body: time.sleep(100)
                            return api.login_body if isinstance(api.login_body, bytes) else json.dumps(api.login_body).encode()
                        if logout: return b'{}'
                        if verify:
                            payload={'exc_type':api.verify_type}
                            if api.verify_message is not None:payload['message']=api.verify_message
                            return json.dumps(payload).encode()
                        if target == auth.IDENTITY: return json.dumps({'message': api.admin}).encode()
                        return json.dumps(api.body(target)).encode()
                return Response()
            def close(self): api.closed += 1
        return Connection()


class AuthenticatedObservationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.geteuid() != 1000:
            raise RuntimeError('Actual Linux UID1000 required; no skipped receipt/signal tests or root substitution')

    def setUp(self):
        self.fixture = previous.PermissionExecutionTests('test_complete_54_request_chain_and_real_private_receipt')
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        f = self.fixture
        f.manifest['source_sha'] = runner.COLLECTOR_SOURCE
        f.manifest['collector_review_sha256'] = 'f' * 64
        decision = int(time.time())
        f.manifest['not_after_epoch'] = decision + 1800
        f.approval['source_sha'] = runner.COLLECTOR_SOURCE
        f.approval['envelope_review_sha256'] = 'f' * 64
        f.approval['manifest_sha256'] = execution.digest(f.manifest)
        self.manifest = {'kind': 'ACI0411_NATIVE_AUTHENTICATED_OBSERVATION_V1', 'source_sha': 'b' * 40,
            'plan_review_sha256': runner.PLAN_REVIEW, 'software_review_sha256': 'f' * 64,
            'collector_manifest': f.manifest, 'collector_approval': f.approval, 'envelope_review_sha256': 'f' * 64,
            'source_files': runner.source_files(), 'native_auth_sources': copy.deepcopy(runner.NATIVE_SOURCES),
            'host_context_sha256': runner.HOST_CONTEXT, 'owner_decision_epoch': decision, 'not_after_epoch': decision + 1800,
            'auth_http_seconds': 12, 'auth_max_requests': 4, 'cleanup_seconds': 24}
        self.approval = {'kind': 'ACI0411_NATIVE_AUTHENTICATION_OWNER_APPROVAL', 'principal': 'project_owner@ai-clinic-os',
            'decision': 'APPROVED', 'manifest_sha256': execution.digest(self.manifest), 'software_review_sha256': 'f' * 64,
            'exclusive_admin_window_confirmed': True, 'no_shared_admin_sessions_to_preserve_confirmed': True,
            'native_cache_session_hooks_and_auth_audit_side_effects_acknowledged': True,
            'server_ttl_and_unknown_session_cleanup_risks_acknowledged': True, 'no_history_or_business_write_authorization': True}
        self.api = API()
        patch.object(auth.http.client, 'HTTPConnection', side_effect=self.api.connection).start()
        self.runtime = patch.object(runner, 'verify_runtime', return_value=None).start()

    def rebind(self):
        self.fixture.approval['manifest_sha256'] = execution.digest(self.fixture.manifest)
        self.approval['manifest_sha256'] = execution.digest(self.manifest)

    def test_historic_reviews_cannot_approve_changed_source_even_when_rebound(self):
        for review in runner.HISTORIC_REVIEWS:
            self.manifest['software_review_sha256'] = review
            self.manifest['envelope_review_sha256'] = review
            self.fixture.manifest['collector_review_sha256'] = review
            self.fixture.approval['envelope_review_sha256'] = review
            self.approval['software_review_sha256'] = review
            self.rebind()
            with self.assertRaises(ValueError):
                runner.validate(self.manifest, self.approval)
        self.assertEqual(self.api.events, [])

    def test_fresh_review_must_cover_both_collector_and_envelope(self):
        self.fixture.manifest['collector_review_sha256'] = 'e' * 64
        self.rebind()
        with self.assertRaises(ValueError):
            runner.validate(self.manifest, self.approval)
        self.fixture.manifest['collector_review_sha256'] = 'f' * 64
        self.fixture.approval['envelope_review_sha256'] = 'e' * 64
        self.manifest['envelope_review_sha256'] = 'e' * 64
        self.rebind()
        with self.assertRaises(ValueError):
            runner.validate(self.manifest, self.approval)
        self.assertEqual(self.api.events, [])

    def test_failed_authentication_observation_and_parent_cannot_be_reused(self):
        original_id = self.fixture.manifest['observation_id']
        self.fixture.manifest['observation_id'] = runner.FAILED_AUTH_ID
        self.rebind()
        with self.assertRaises(ValueError):
            runner.validate(self.manifest, self.approval)
        self.fixture.manifest['observation_id'] = original_id
        self.fixture.manifest['private_parent'] = runner.FAILED_AUTH_PARENT
        self.rebind()
        with self.assertRaises(ValueError):
            runner.validate(self.manifest, self.approval)
        self.assertEqual(self.api.events, [])

    def run_once(self):
        f = self.fixture
        return runner.run(self.manifest, self.approval, PASSWORD, f.items_raw, f.scope_raw, f.reference_raw)

    def folder(self): return self.fixture.parent / 'native-authentication'

    def test_normal_58_contract_real_private_receipt_and_only_owned_copy_deleted(self):
        result = self.run_once()
        self.assertEqual(result['status'], runner.SUCCESS)
        self.assertEqual(result['collector_request_count'], 54)
        self.assertEqual(len(result['authentication_requests']), 4)
        self.assertEqual([r['method'] for r in result['authentication_requests']], ['POST', 'GET', 'POST', 'GET'])
        self.assertTrue(result['owned_logout_verified'])
        self.assertTrue(result['owned_private_copy_removed'])
        self.assertFalse(result['server_session_expiry_proven'])
        self.assertFalse(result['host_services_verified_by_this_module'])
        self.assertTrue(self.fixture.session.exists())
        self.assertEqual(stat.S_IMODE(self.folder().stat().st_mode), 0o700)
        for path in self.folder().iterdir():
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(path.stat().st_uid, 1000)
            self.assertNotIn(previous.SID.encode(), path.read_bytes())
            self.assertNotIn(NEW_SID.encode(), path.read_bytes())
            self.assertNotIn(PASSWORD.encode(), path.read_bytes())
        self.assertNotIn('Synthetic Private Role', execution.canonical(result).decode())

    def test_missing_exclusive_window_and_integer_one_are_not_approval(self):
        for value in (False, None, 1):
            self.approval['exclusive_admin_window_confirmed'] = value
            with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_authorized_host_selector_validates_gate_before_secret_read(self):
        self.approval['decision'] = 'PENDING'
        with patch.object(auth, 'read_declared_password') as reader:
            with self.assertRaises(ValueError): runner.authorized_password(self.manifest, self.approval)
            reader.assert_not_called()

    def test_old_approval_and_changed_source_binding_refused_before_http(self):
        self.manifest['source_files']['native_authentication.py'] = '0' * 64
        self.rebind()
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_stopped_nonce_rejected_even_with_new_owner_hash(self):
        self.fixture.manifest['observation_id'] = runner.STOPPED_ID
        self.rebind()
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_stopped_parent_or_subdirectory_rejected(self):
        self.fixture.manifest['private_parent'] = runner.STOPPED_PARENT + '/different-name'
        self.rebind()
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_expired_or_extended_window_rejected(self):
        self.manifest['not_after_epoch'] += 1
        self.fixture.manifest['not_after_epoch'] += 1
        self.rebind()
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_runtime_drift_before_login_zero_http(self):
        self.runtime.side_effect = ValueError('SYNTHETIC_CONTEXT_DRIFT')
        with self.assertRaises(ValueError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_claim_and_start_failure_zero_http_and_no_retry(self):
        with patch.object(runner, 'write_new', side_effect=OSError('synthetic-start-failure')):
            with self.assertRaises(OSError): self.run_once()
        with self.assertRaises(FileExistsError): self.run_once()
        self.assertEqual(self.api.events, [])

    def test_successful_or_unknown_attempt_cannot_repeat(self):
        self.api.cookies = []
        result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CREATION_OUTCOME_UNKNOWN')
        count = len(self.api.events)
        with self.assertRaises(FileExistsError): self.run_once()
        self.assertEqual(len(self.api.events), count)

    def test_200_mfa_challenge_with_known_sid_is_not_login_success(self):
        self.api.login_body = {'message': 'Verification', 'verification': {'prompt': 'synthetic'}}
        result = self.run_once()
        self.assertFalse(result['collector_completed'])
        self.assertTrue(result['owned_logout_verified'])
        self.assertEqual(result['status'], 'FAILED_CLOSED_SESSION_CLOSED')

    def test_redirect_not_followed_but_known_sid_cleaned(self):
        self.api.login_status = 302
        result = self.run_once()
        self.assertEqual(len(self.api.events), 3)
        self.assertEqual(result['authentication_requests'][0]['status'], 302)
        self.assertTrue(result['owned_logout_verified'])

    def test_duplicate_sid_cookie_never_guessed_or_revoked(self):
        self.api.cookies = [('Set-Cookie', 'sid=' + NEW_SID + '; sid=OTHER_SYNTHETIC_SESSION_123')]
        result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CREATION_OUTCOME_UNKNOWN')
        self.assertEqual(len(self.api.events), 1)

    def test_invalid_login_json_still_closes_cookie_saved_before_body(self):
        self.api.login_body = b'{invalid'
        result = self.run_once()
        self.assertTrue(result['owned_logout_verified'])
        self.assertTrue(result['owned_private_copy_removed'])
        self.assertFalse(result['collector_completed'])

    def test_guest_identity_never_runs_collector(self):
        self.api.admin = 'Guest'
        result = self.run_once()
        self.assertFalse(result['collector_completed'])
        self.assertTrue(result['owned_logout_verified'])

    def test_failed_collector_closes_sid_and_preserves_original_failure(self):
        self.api.collector_failure = True
        result = self.run_once()
        self.assertEqual(result['status'], 'FAILED_CLOSED_SESSION_CLOSED')
        self.assertTrue((self.fixture.run_folder() / 'failed.json').exists())
        self.assertTrue(self.fixture.session.exists())

    def test_logout_csrf_refusal_retains_owned_private_sid(self):
        self.api.logout_status = 403
        result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CLEANUP_UNCONFIRMED')
        self.assertTrue((self.folder() / 'session.json').exists())
        self.assertEqual(stat.S_IMODE((self.folder() / 'session.json').stat().st_mode), 0o600)
        self.assertFalse(result['owned_logout_verified'])

    def test_arbitrary_403_without_guest_cookie_not_logout_proof(self):
        self.api.verify_cookie = NEW_SID
        result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CLEANUP_UNCONFIRMED')
        self.assertTrue((self.folder() / 'session.json').exists())

    def test_wrong_error_contract_not_logout_proof(self):
        self.api.verify_type = 'CSRFTokenError'
        result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CLEANUP_UNCONFIRMED')

    def test_login_headers_watchdog_leaves_unknown_result_without_retry(self):
        self.api.block_headers = True
        start = time.monotonic()
        with patch.object(auth, 'HTTP_SECONDS', 0.05): result = self.run_once()
        self.assertLess(time.monotonic() - start, 2)
        self.assertEqual(result['status'], 'SESSION_CREATION_OUTCOME_UNKNOWN')
        self.assertEqual(len(self.api.events), 1)

    def test_body_watchdog_retains_known_sid_for_bounded_cleanup(self):
        self.api.block_body = True
        with patch.object(auth, 'HTTP_SECONDS', 0.05): result = self.run_once()
        self.assertEqual(result['status'], 'FAILED_CLOSED_SESSION_CLOSED')
        self.assertTrue(result['owned_logout_verified'])

    def test_partial_sid_audit_failure_does_not_report_complete_cleanup(self):
        real = auth.write_new
        def partial(path, raw):
            real(path, raw)
            raise OSError('synthetic-partial-durable-write-failure')
        with patch.object(auth, 'write_new', side_effect=partial): result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CLEANUP_UNCONFIRMED')
        self.assertTrue(result['owned_logout_verified'])
        self.assertTrue((self.folder() / 'session.json').exists())

    def test_cleanup_inode_or_hardlink_mismatch_not_deleted(self):
        def observed(*args):
            path = Path(args[4]);os.link(path, path.with_name('unapproved-hardlink.json'))
            return {'request_count': 54, 'private_receipt_sha256': '1' * 64}
        with patch.object(execution, 'execute_guarded', side_effect=observed): result = self.run_once()
        self.assertEqual(result['status'], 'SESSION_CLEANUP_UNCONFIRMED')
        self.assertTrue((self.folder() / 'session.json').exists())

    def test_result_audit_failure_never_returns_success(self):
        real = runner.write_new
        def fail_result(path, raw):
            if Path(path).name == 'result.json': raise OSError('synthetic-completion-audit-failure')
            return real(path, raw)
        with patch.object(runner, 'write_new', side_effect=fail_result):
            with self.assertRaises(OSError): self.run_once()
        self.assertFalse((self.folder() / 'session.json').exists())

    def test_post_runtime_drift_is_failed_even_after_successful_logout(self):
        self.runtime.side_effect = [None, ValueError('synthetic-after-drift')]
        result = self.run_once()
        self.assertEqual(result['status'], 'FAILED_CLOSED_SESSION_CLOSED')
        self.assertFalse(result['runtime_after_matches'])

    def test_oversized_auth_body_does_not_escape_or_skip_known_sid_cleanup(self):
        self.api.login_body = b'x' * 16385
        result = self.run_once()
        self.assertFalse(result['collector_completed'])
        self.assertTrue(result['owned_logout_verified'])
        self.assertEqual(result['authentication_requests'][0]['response_bytes'], 16385)

    def test_real_runtime_validator_rejects_changed_installed_source(self):
        with patch.object(Path, 'read_bytes', return_value=b'synthetic-drifted-installed-source'):
            with self.assertRaisesRegex(ValueError, 'INSTALLED_AUTH_IMPLEMENTATION_DRIFT'):
                REAL_VERIFY_RUNTIME(self.manifest)

    def test_cleanup_has_separate_tail_after_observation_window(self):
        def completed(*args):
            clock = patch.object(time, 'time', return_value=self.manifest['not_after_epoch'] + 1)
            clock.start();self.addCleanup(clock.stop)
            return {'request_count': 54, 'private_receipt_sha256': '2' * 64}
        with patch.object(execution, 'execute_guarded', side_effect=completed): result = self.run_once()
        self.assertTrue(result['owned_logout_verified'])
        self.assertEqual(len(result['authentication_requests']), 4)

    def test_dedicated_auth_timer_does_not_override_active_alarm(self):
        signal.setitimer(signal.ITIMER_REAL, 10)
        try:
            result = self.run_once()
            self.assertGreater(signal.getitimer(signal.ITIMER_REAL)[0], 0)
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
        self.assertEqual(result['status'], 'FAILED_CLOSED_NO_RETRY')
        self.assertEqual(self.api.events, [])

    def cli_arguments(self, bad_hash=False):
        f=self.fixture
        values={'manifest':execution.canonical(self.manifest),'approval':execution.canonical(self.approval),
                'original-items':f.items_raw,'scope-source':f.scope_raw,'reference-configuration':f.reference_raw}
        args=['authenticated_observation.py']
        for name,raw in values.items():
            path=f.parent/(name+'.json');path.write_bytes(raw);path.chmod(0o600)
            args+=['--'+name,str(path)]
            if name in ('manifest','approval'):
                args+=['--'+name+'-sha256','0'*64 if bad_hash and name=='manifest' else hashlib.sha256(raw).hexdigest()]
        return args

    def test_cli_normal_contract_without_password_or_sid_in_output(self):
        output=io.StringIO()
        with patch.object(sys,'argv',self.cli_arguments()),patch.object(sys,'stdin',io.TextIOWrapper(io.BytesIO(execution.canonical({'password':PASSWORD})))),redirect_stdout(output):
            runner.main()
        self.assertEqual(json.loads(output.getvalue())['status'],runner.SUCCESS)
        self.assertNotIn(PASSWORD,output.getvalue());self.assertNotIn(NEW_SID,output.getvalue())

    def test_cli_wrong_raw_hash_does_not_even_read_password_stdin(self):
        class ForbiddenInput:
            @property
            def buffer(self):raise AssertionError('PASSWORD_STDIN_MUST_NOT_BE_READ')
        output=io.StringIO()
        with patch.object(sys,'argv',self.cli_arguments(True)),patch.object(sys,'stdin',ForbiddenInput()),redirect_stdout(output):
            with self.assertRaises(SystemExit)as caught:runner.main()
        self.assertEqual(caught.exception.code,1)
        self.assertEqual(json.loads(output.getvalue()),{'status':'FAILED_CLOSED_NO_RETRY'})
        self.assertEqual(self.api.events,[])

    def test_cli_invalid_password_envelope_is_stable_zero_http(self):
        output=io.StringIO()
        with patch.object(sys,'argv',self.cli_arguments()),patch.object(sys,'stdin',io.TextIOWrapper(io.BytesIO(b'{"wrong":"SYNTHETIC_SECRET"}'))),redirect_stdout(output):
            with self.assertRaises(SystemExit):runner.main()
        self.assertNotIn('SYNTHETIC_SECRET',output.getvalue());self.assertEqual(self.api.events,[])

    def test_500_is_not_logout_proof(self):
        self.api.verify_status=500
        result=self.run_once()
        self.assertEqual(result['status'],'SESSION_CLEANUP_UNCONFIRMED')

    def test_200_guest_is_not_the_installed_protected_identity_contract(self):
        self.api.verify_status=200
        self.api.verify_message='Guest'
        result=self.run_once()
        self.assertEqual(result['status'],'SESSION_CLEANUP_UNCONFIRMED')

    def test_contradictory_admin_identity_cannot_be_hidden_by_guest_cookie(self):
        self.api.verify_message='Administrator'
        result=self.run_once()
        self.assertEqual(result['status'],'SESSION_CLEANUP_UNCONFIRMED')


if __name__ == '__main__': unittest.main()
