"""One delegated existing session copy around the unchanged R6-R7 collector.

No login, renewal, credential search or server-side session revocation. The
operator selects only the fixed previous session file, never an arbitrary path.
The original/shared session is preserved, including after a failed observation.
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import stat
import sys
import permission_execution as execution
from job_contract import canonical, strict_json, private_read, write_new

ORIGINAL_SESSION = Path('/var/lib/clinic-os/aci0411/r4-deployment-a964340d/existing-admin-session.json')


def session_value(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= 16384:
        raise ValueError('SESSION_INPUT_SIZE_LIMIT')
    value = strict_json(raw)
    if (not isinstance(value, dict) or set(value) != {'sid'} or not isinstance(value['sid'], str)
            or not re.fullmatch(r'[A-Za-z0-9_-]{16,128}', value['sid'])):
        raise ValueError('EXACT_EXISTING_SESSION_INPUT_REQUIRED')
    return value


def selected_host_session():
    """Existing host operator reads only this original private file, no search."""
    if os.geteuid() != 0 or ORIGINAL_SESSION.resolve() != ORIGINAL_SESSION:
        raise ValueError('EXISTING_OPERATOR_AND_FIXED_SESSION_PATH_REQUIRED')
    fd = os.open(ORIGINAL_SESSION, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600
                or info.st_nlink != 1 or not 0 < info.st_size <= 16384):
            raise ValueError('PRIVATE_FIXED_EXISTING_SESSION_REQUIRED')
        raw = stream.read(16385)
    session_value(raw)
    return raw  # private stdin to UID1000 only; never print, log, or write in repo


def run(manifest, approval, envelope_review, delegation, delegation_review, parent, session_raw, items, scope, reference):
    execution.validate(manifest, approval, envelope_review)
    execution.original_inputs(items, scope, reference)
    expected = {'kind': 'ACI0411_SELECTED_EXISTING_SESSION_DELEGATION', 'principal': 'project_owner@ai-clinic-os',
                'decision': 'APPROVED', 'manifest_sha256': execution.digest(manifest),
                'envelope_review_sha256': envelope_review, 'delegation_review_sha256': delegation_review,
                'helper_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                'original_session_path': str(ORIGINAL_SESSION), 'existing_session_reuse_explicit': True,
                'no_login_renewal_or_server_revocation': True, 'remove_only_this_private_copy': True}
    if delegation != expected or not isinstance(delegation_review, str) or not re.fullmatch('[a-f0-9]{64}', delegation_review):
        raise ValueError('REVIEWED_EXACT_SESSION_DELEGATION_REQUIRED')
    parent = Path(parent)
    info = parent.lstat()
    if (os.geteuid() != 1000 or str(parent) != manifest['private_parent'] or parent.resolve() != parent
            or not stat.S_ISDIR(info.st_mode) or info.st_uid != 1000 or info.st_mode & 0o077
            or (parent / (manifest['observation_id'] + '.guard.json')).exists()):
        raise ValueError('UNCONSUMED_UID1000_PRIVATE_PARENT_REQUIRED')
    value = session_value(session_raw)
    directory = parent / 'selected-session'
    directory.mkdir(mode=0o700)  # one preparation only, including failures
    execution._sync_dir(parent)
    write_new(directory / 'started.json', canonical({'manifest_sha256': execution.digest(manifest),
                                                    'delegation_review_sha256': delegation_review}))
    execution._sync_dir(directory)
    copied = canonical(value)
    session_file, created_identity = directory / 'session.json', None
    completed, removed, result = False, False, None
    try:
        write_new(session_file, copied)
        created_identity = (session_file.stat().st_dev, session_file.stat().st_ino)
        execution._sync_dir(directory)
        if private_read(session_file) != copied:
            raise ValueError('SESSION_COPY_READBACK_FAILED')
        result = execution.execute_guarded(manifest, approval, envelope_review, parent, session_file, items, scope, reference)
        completed = True
    finally:
        if created_identity is not None:
            try:
                info = session_file.lstat()
                if (stat.S_ISREG(info.st_mode) and info.st_uid == 1000 and info.st_nlink == 1
                        and (info.st_dev, info.st_ino) == created_identity and private_read(session_file) == copied):
                    session_file.unlink()
                    execution._sync_dir(directory)
                    removed = True
            except Exception:
                removed = False  # retain a stable failed cleanup audit, never exception text
        summary = {'status': 'PRIVATE_COPY_REMOVED_AWAITING_EXTERNAL_WITNESS_AND_INDEPENDENT_REVIEW' if completed and removed else 'FAILED_CLOSED_NO_RETRY',
                   'manifest_sha256': execution.digest(manifest), 'collector_completed': completed,
                   'private_copy_removed': removed, 'shared_session_deleted_or_revoked': False,
                   'new_login_or_renewal': False, 'server_session_expiry_proven': False, 'history_read_authorized': False}
        write_new(directory / 'result.json', canonical(summary))
        execution._sync_dir(directory)
    if not completed or not removed:
        raise ValueError('OBSERVATION_OR_PRIVATE_COPY_CLEANUP_FAILED')
    return {'session_copy_lifecycle': summary, 'container_observation': result}


def main():
    parser = argparse.ArgumentParser(description='One separately approved existing session copy; private stdin only')
    for name in ('manifest', 'manifest-sha256', 'approval', 'approval-sha256', 'review-sha256',
                 'delegation', 'delegation-sha256', 'delegation-review-sha256', 'parent',
                 'original-items', 'scope-source', 'reference-configuration'):
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    try:
        parsed = []
        for path, expected_hash in [(args.manifest, args.manifest_sha256), (args.approval, args.approval_sha256), (args.delegation, args.delegation_sha256)]:
            raw = private_read(path)
            if hashlib.sha256(raw).hexdigest() != expected_hash:
                raise ValueError('PINNED_OPERATOR_INPUT_REQUIRED')
            parsed.append(strict_json(raw))
        raw = sys.stdin.buffer.read(16385)
        if len(raw) > 16384:
            raise ValueError('SESSION_STDIN_SIZE_LIMIT')
        result = run(parsed[0], parsed[1], args.review_sha256, parsed[2], args.delegation_review_sha256,
                     args.parent, raw, private_read(args.original_items), private_read(args.scope_source),
                     private_read(args.reference_configuration))
        print(canonical(result).decode())
    except Exception:
        print('{"status":"FAILED_CLOSED_NO_RETRY"}')
        raise SystemExit(1) from None


if __name__ == '__main__':
    main()
