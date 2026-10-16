"""Explicit new owner gate for one native session and the frozen GET collector."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
import time
sys.path.insert(0, str(Path(__file__).resolve().parent))
import permission_execution as execution
import native_authentication as authentication
from r6.job_contract import canonical, private_read, strict_json, write_new

PLAN_REVIEW = 'd093557bad1325a4864531ec22493b7a44f3a1f346ba3de318d87bc1a8688bcd'
ENVELOPE_REVIEW = '7208dbc99fae4eb268d8967e9c2a0340c9f527961f964f10020306f412648943'
COLLECTOR_REVIEW = '3887a249c09e19b987d42ff5f49a03fd8721ac7f16543282f3a799831ae08be6'
# These reports remain provenance only; changed source requires a fresh review.
HISTORIC_REVIEWS = frozenset({PLAN_REVIEW, ENVELOPE_REVIEW, COLLECTOR_REVIEW,
    '14a49126888eeb571de8053ca4a47c45d751b62625dfaee7ff4122423a18d558'})
COLLECTOR_SOURCE = '5f69be14a50a5afc9c351bcbc517d1a59baea56f'
HOST_CONTEXT = 'c4b090e3df615502f4b16953bdf2033f82cf659006afccd6eadb6df1cf7f9131'
STOPPED_ID = 'aci0411_permission_6daf82c6a64443909ce6e7eb'
STOPPED_PARENT = '/tmp/aci0411-permission-evidence-' + STOPPED_ID
FAILED_AUTH_ID = 'aci0411_permission_4f3d6fc834021f7c0b1930c8'
FAILED_AUTH_PARENT = '/tmp/aci0411-auth-evidence-' + FAILED_AUTH_ID
SOURCE_FILES = ('native_authentication.py', 'authenticated_observation.py')
NATIVE_SOURCES = {
    'frappe/auth.py': '30783d5da46d0b6f2cfc1cede2b6de15463c3a173cbdf88e998801979462309d',
    'frappe/sessions.py': '6bf965d99cd9dd03d9bd212d38e9f48724d6f649c4ce1d6ad491144c8ca2c894',
    'frappe/handler.py': 'e6b9eca77668a8715629db50d16067a6cb731f12d4386ad46949e0042ad5e4f8',
    'frappe/__init__.py': '37c71569cc11c8b4dde82a58fa8277640680e69c3de0460b66a162025fde36fe',
    'frappe/core/doctype/user/user.py': 'a6b021144b88230779f66d0b23c6ec9944ad2bff07722cd69141feb4fe9221d0',
    'frappe/core/doctype/system_settings/system_settings.json': '025b9ca0b8f9635f20f49ea9972d5283d7b7f2d7a62956bc0a04ecbb773e3ae1'}
SUCCESS = 'SESSION_CLOSED_AWAITING_EXTERNAL_WITNESS_AND_INDEPENDENT_REVIEW'


def source_files():
    return {p: hashlib.sha256(Path(__file__).with_name(p).read_bytes()).hexdigest() for p in SOURCE_FILES}


def validate(manifest, approval):
    keys = {'kind', 'source_sha', 'plan_review_sha256', 'software_review_sha256', 'collector_manifest',
            'collector_approval', 'envelope_review_sha256', 'source_files', 'native_auth_sources',
            'host_context_sha256', 'owner_decision_epoch', 'not_after_epoch', 'auth_http_seconds',
            'auth_max_requests', 'cleanup_seconds'}
    if not isinstance(manifest, dict) or set(manifest) != keys:
        raise ValueError('EXACT_NEW_AUTHENTICATION_MANIFEST_REQUIRED')
    collector = manifest['collector_manifest']
    execution.validate(collector, manifest['collector_approval'], manifest['envelope_review_sha256'])
    if (manifest['kind'] != 'ACI0411_NATIVE_AUTHENTICATED_OBSERVATION_V1'
            or not isinstance(manifest['source_sha'], str) or not re.fullmatch('[a-f0-9]{40}', manifest['source_sha'])
            or manifest['plan_review_sha256'] != PLAN_REVIEW
            or not isinstance(manifest['software_review_sha256'], str) or not re.fullmatch('[a-f0-9]{64}', manifest['software_review_sha256'])
            or manifest['software_review_sha256'] in HISTORIC_REVIEWS
            or manifest['envelope_review_sha256'] != manifest['software_review_sha256']
            or manifest['source_files'] != source_files() or manifest['native_auth_sources'] != NATIVE_SOURCES
            or manifest['host_context_sha256'] != HOST_CONTEXT or collector['source_sha'] != COLLECTOR_SOURCE
            or collector['collector_review_sha256'] != manifest['software_review_sha256']
            or collector['observation_id'] in (STOPPED_ID, FAILED_AUTH_ID)
            or collector['private_parent'] == STOPPED_PARENT or collector['private_parent'].startswith(STOPPED_PARENT + '/')
            or collector['private_parent'] == FAILED_AUTH_PARENT or collector['private_parent'].startswith(FAILED_AUTH_PARENT + '/')
            or type(manifest['owner_decision_epoch']) is not int or type(manifest['not_after_epoch']) is not int
            or not manifest['owner_decision_epoch'] <= time.time() < manifest['not_after_epoch']
            or manifest['not_after_epoch'] != manifest['owner_decision_epoch'] + 1800
            or collector['not_after_epoch'] != manifest['not_after_epoch']
            or type(manifest['auth_http_seconds']) is not int or manifest['auth_http_seconds'] != 12
            or type(manifest['auth_max_requests']) is not int or manifest['auth_max_requests'] != 4
            or type(manifest['cleanup_seconds']) is not int or manifest['cleanup_seconds'] != 24):
        raise ValueError('EXACT_REVIEWED_NEW_AUTHENTICATION_SCOPE_REQUIRED')
    expected = {'kind': 'ACI0411_NATIVE_AUTHENTICATION_OWNER_APPROVAL', 'principal': 'project_owner@ai-clinic-os',
                'decision': 'APPROVED', 'manifest_sha256': execution.digest(manifest),
                'software_review_sha256': manifest['software_review_sha256'],
                'exclusive_admin_window_confirmed': True, 'no_shared_admin_sessions_to_preserve_confirmed': True,
                'native_cache_session_hooks_and_auth_audit_side_effects_acknowledged': True,
                'server_ttl_and_unknown_session_cleanup_risks_acknowledged': True,
                'no_history_or_business_write_authorization': True}
    if approval != expected or any(approval.get(k) is not True for k, v in expected.items() if v is True):
        raise ValueError('NEW_OWNER_APPROVAL_AND_EXCLUSIVE_ADMIN_WINDOW_REQUIRED')


def authorized_password(manifest, approval):
    """Existing host operator uses this only after exact gate validation.

    Return only to private stdin of the UID1000 CLI, never stdout/argv/env.
    Host source installation and before/after service witness remain external.
    """
    validate(manifest, approval)
    return authentication.read_declared_password()


def verify_runtime(manifest):
    collector = manifest['collector_manifest']
    if execution.container_context(sorted(collector['container_context']['native_sources'])) != collector['container_context']:
        raise ValueError('NATIVE_AUTH_RUNTIME_CONTEXT_DRIFT')
    base = Path('/home/frappe/frappe-bench/apps/frappe')
    if {p: hashlib.sha256((base / p).read_bytes()).hexdigest() for p in NATIVE_SOURCES} != NATIVE_SOURCES:
        raise ValueError('INSTALLED_AUTH_IMPLEMENTATION_DRIFT')
    if execution.sources() != collector['source_files'] or source_files() != manifest['source_files']:
        raise ValueError('AUTHENTICATION_OR_COLLECTOR_SOURCE_DRIFT')


def run(manifest, approval, password, items, scope, reference):
    validate(manifest, approval)
    execution.original_inputs(items, scope, reference)
    collector = manifest['collector_manifest']
    parent = Path(collector['private_parent'])
    info = parent.lstat()
    if (os.geteuid() != 1000 or parent.resolve() != parent or not stat.S_ISDIR(info.st_mode)
            or info.st_uid != 1000 or info.st_mode & 0o077
            or (parent / (collector['observation_id'] + '.guard.json')).exists()):
        raise ValueError('UNCONSUMED_EXISTING_UID1000_PRIVATE_PARENT_REQUIRED')
    authentication.password_value(password)
    verify_runtime(manifest)
    directory = parent / 'native-authentication'
    directory.mkdir(mode=0o700)  # consumed preparation cannot be renamed/retried
    execution._sync_dir(parent)
    binding = execution.digest(manifest)
    write_new(directory / 'started.json', canonical({'manifest_sha256': binding, 'started_at_epoch': time.time()}))
    execution._sync_dir(directory)
    auth = authentication.NativeAuthentication(directory, collector['observation_id'])
    observation, closed, removed, runtime_ok = None, False, False, False
    try:
        auth.call('login', manifest['not_after_epoch'], password)
        password = None
        auth.call('identity', manifest['not_after_epoch'])
        observation = execution.execute_guarded(collector, manifest['collector_approval'], manifest['envelope_review_sha256'],
                                                parent, auth.session_file, items, scope, reference)
    except Exception:
        # Native exception text, error body, credential and cookie are never logged.
        pass
    finally:
        password = None
        if auth.sid:
            cleanup_deadline = time.time() + manifest['cleanup_seconds']
            try:
                auth.call('logout', cleanup_deadline)
                auth.call('verify', cleanup_deadline)
                closed = True
                removed = auth.remove_own_copy()
            except Exception:
                pass  # known SID and failed cleanup remain private; never retry
        try:
            verify_runtime(manifest)
            runtime_ok = True
        except Exception:
            runtime_ok = False
        login_sent = any(r['operation'] == 'login' and r['request_may_have_reached_server'] for r in auth.requests)
        if auth.sid is None and login_sent:
            status = 'SESSION_CREATION_OUTCOME_UNKNOWN'
        elif auth.sid is not None and not (closed and removed):
            status = 'SESSION_CLEANUP_UNCONFIRMED'
        elif observation is not None and closed and removed and runtime_ok:
            status = SUCCESS
        else:
            status = 'FAILED_CLOSED_SESSION_CLOSED' if closed and removed else 'FAILED_CLOSED_NO_RETRY'
        summary = {'status': status, 'manifest_sha256': binding, 'observation_id': collector['observation_id'],
                   'authentication_requests': auth.requests, 'collector_completed': observation is not None,
                   'collector_request_count': observation['request_count'] if observation else None,
                   'collector_private_receipt_sha256': observation['private_receipt_sha256'] if observation else None,
                   'owned_logout_verified': closed, 'owned_private_copy_removed': removed,
                   'runtime_after_matches': runtime_ok, 'server_session_expiry_proven': False,
                   'shared_session_effects_verified': False, 'host_services_verified_by_this_module': False,
                   'history_read_authorized': False, 'whole411_closed': False}
        write_new(directory / 'result.json', canonical(summary))
        execution._sync_dir(directory)
    return summary


def main():
    parser = argparse.ArgumentParser(description='Separately approved native authentication; private password stdin only')
    for name in ('manifest', 'manifest-sha256', 'approval', 'approval-sha256', 'original-items', 'scope-source', 'reference-configuration'):
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    try:
        objects = []
        for path, expected in [(args.manifest, args.manifest_sha256), (args.approval, args.approval_sha256)]:
            raw = private_read(path)
            if hashlib.sha256(raw).hexdigest() != expected:
                raise ValueError('PINNED_NEW_AUTH_CONTROL_REQUIRED')
            objects.append(strict_json(raw))
        validate(*objects)
        raw = sys.stdin.buffer.read(8193)
        if len(raw) > 8192:
            raise ValueError('PRIVATE_PASSWORD_STDIN_LIMIT')
        secret = strict_json(raw)
        if not isinstance(secret, dict) or set(secret) != {'password'}:
            raise ValueError('PRIVATE_PASSWORD_STDIN_REQUIRED')
        summary = run(*objects, secret.pop('password'), private_read(args.original_items),
                      private_read(args.scope_source), private_read(args.reference_configuration))
    except Exception:
        print('{"status":"FAILED_CLOSED_NO_RETRY"}')
        raise SystemExit(1) from None
    print(canonical(summary).decode())
    if summary['status'] != SUCCESS:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
