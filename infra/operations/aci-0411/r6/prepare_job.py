"""Prepare one gated private job. Never connects to ERP/DB or runs a backup."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
from job_contract import (PROTOCOL, TABLES, LIMIT, FROZEN_R2, SOURCE_FILES, canonical, digest,
                         source_hash, validate_gate, write_new, strict_json, execution_context, validate_plan)

INPUT_NAMES = {'owner-approval.json', 'independent-review.md', 'original-items.json', 'r4-configuration.json'}

def make_manifest(plan, run):
    validate_plan(plan, plan['inputs']['owner-approval.json']['sha256'], plan['inputs']['independent-review.md']['sha256'])
    run = Path(run)
    if (run.resolve() != run or run.exists() or run.parent != Path('/tmp')
            or run.name != 'aci0411-r5-job-' + plan['run_id'] or not re.fullmatch(r'aci0411_r5_[a-f0-9]{24}', plan['run_id'])):
        raise ValueError('NEW_FIXED_PRIVATE_JOB_ROOT_REQUIRED')
    if set(plan['inputs']) != INPUT_NAMES:
        raise ValueError('CLOSED_PRIVATE_INPUT_SET_REQUIRED')
    if set(plan['bundle_files']) != {'r5/' + n for n in SOURCE_FILES} | set(FROZEN_R2):
        raise ValueError('CLOSED_SOURCE_BUNDLE_REQUIRED')
    if any(plan['bundle_files'][n]['sha256'] != h for n, h in FROZEN_R2.items()):
        raise ValueError('FROZEN_R2_BUNDLE_REQUIRED')
    decoded = {n: base64.b64decode(v['base64'], validate=True) for n, v in plan['inputs'].items()}
    for name, raw in decoded.items():
        if len(raw) > 1048576 or hashlib.sha256(raw).hexdigest() != plan['inputs'][name]['sha256']:
            raise ValueError('PRIVATE_INPUT_HASH_OR_BOUND_INVALID')
    approval = strict_json(decoded['owner-approval.json'])
    if approval.get('bundle_sha256') != digest({k: v['sha256'] for k, v in plan['bundle_files'].items()}):
        raise ValueError('OWNER_APPROVAL_BUNDLE_BINDING_REQUIRED')
    original = strict_json(decoded['original-items.json'])
    if original.get('scope') != {k: v for k, v in plan['scope'].items() if k != 'user'}:
        raise ValueError('ORIGINAL_SCOPE_MISMATCH')
    now = int(time.time())
    layout = plan['layout']
    m = {'protocol': PROTOCOL, 'run_id': plan['run_id'], 'source_sha': plan['source_sha'],
         'scope': plan['scope'], 'created_at': now, 'expires_at': now + 900, 'key_hex': secrets.token_hex(32),
         'execution_context': execution_context(plan),
         'uid': layout['uid'], 'gid': layout['gid'], 'max_seconds': 30, 'max_bytes': LIMIT,
         'required_tables': sorted(TABLES), 'site_host': layout['site_host'],
         'database_identity_sha256': layout['database_identity_sha256'],
         'native_binary_path': layout['native_binary_path'], 'native_binary_sha256': layout['native_binary_sha256'],
         'native_binary_version': layout['native_binary_version'], 'native_sources': plan['native_sources'],
         'sources': {k.removeprefix('r5/'): v['sha256'] for k, v in plan['bundle_files'].items() if k.startswith('r5/')},
         'frozen_r2_sources': {k: v['sha256'] for k, v in plan['bundle_files'].items() if not k.startswith('r5/')},
         'owner_approval_file': str(run / 'owner-approval.json'),
         'owner_approval_sha256': plan['inputs']['owner-approval.json']['sha256'],
         'review_sha256': plan['inputs']['independent-review.md']['sha256'],
         'original_items_file': str(run / 'original-items.json'),
         'original_items_sha256': plan['inputs']['original-items.json']['sha256'],
         'r4_configuration_file': str(run / 'r4-configuration.json'),
         'r4_configuration_sha256': plan['inputs']['r4-configuration.json']['sha256'],
         'r4_manifest_file': '/var/lib/clinic-os/aci0411/r2-run-a964340d/manifest.json',
         'r4_manifest_sha256': layout['r4_manifest_sha256'],
         'r4_capture_file': '/var/lib/clinic-os/aci0411/r2-run-a964340d/capture-result-private.json',
         'r4_capture_sha256': layout['r4_capture_sha256']}
    if (m['site_host'] != 'erp.internal' or m['uid'] != os.geteuid() or m['gid'] != os.getegid()
            or m['uid'] == 0 or not re.fullmatch(r'[a-f0-9]{64}', m['native_binary_sha256'])):
        raise ValueError('BOUND_EXISTING_ERP_USER_AND_SITE_REQUIRED')
    validate_gate(m, approval, m['owner_approval_sha256'], m['review_sha256'])
    run.mkdir(mode=0o700)
    for name, raw in decoded.items():
        write_new(run / name, raw)
    write_new(run / 'manifest.json', canonical(m) + b'\n')
    return {'manifest_path': str(run / 'manifest.json'), 'manifest_sha256': source_hash(run / 'manifest.json'),
            'owner_approval_sha256': m['owner_approval_sha256'], 'review_sha256': m['review_sha256']}

def build_plan(repo, source, input_index, input_index_hash, out):
    from job_contract import private_read
    if not re.fullmatch(r'[a-f0-9]{40}', source):
        raise ValueError('FULL_REVIEWED_SOURCE_SHA_REQUIRED')
    raw = private_read(input_index)
    if hashlib.sha256(raw).hexdigest() != input_index_hash:
        raise ValueError('PINNED_PRIVATE_INPUT_INDEX_REQUIRED')
    index = strict_json(raw)
    names = {'native-layout.json', 'config-loader-source.json', 'r4-deployment.json', *INPUT_NAMES}
    if set(index) != names:
        raise ValueError('CLOSED_PREPARATION_INPUT_SET_REQUIRED')
    inputs = {}
    for name, ref in index.items():
        data = private_read(ref['path'])
        if hashlib.sha256(data).hexdigest() != ref['sha256']:
            raise ValueError('PINNED_PREPARATION_INPUT_MISMATCH')
        inputs[name] = data
    layout = strict_json(inputs['native-layout.json'])
    config_source = strict_json(inputs['config-loader-source.json'])
    native_sources = {r['path']: r['raw_sha256'] for r in layout['native_sources']}
    native_sources[config_source['path']] = config_source['raw_sha256']
    files = {}
    def get(revision, relative):
        source_relative = 'r6/' + relative.removeprefix('r5/') if relative.startswith('r5/') else relative
        return subprocess.check_output(['git', '-C', str(repo), 'show', revision + ':infra/operations/aci-0411/' + source_relative])
    for name in ['r5/' + n for n in SOURCE_FILES] + list(FROZEN_R2):
        data = get(source if name.startswith('r5/') else 'a964340dee534a3a5cf7301471764f3e0d145065', name)
        hashed = hashlib.sha256(data).hexdigest()
        if name in FROZEN_R2 and FROZEN_R2[name] != hashed:
            raise ValueError('FROZEN_R2_BUNDLE_HASH_CHANGED')
        files[name] = {'sha256': hashed, 'base64': base64.b64encode(data).decode()}
    approval = strict_json(inputs['owner-approval.json'])
    if (approval.get('source_sha') != source or approval.get('bundle_sha256') != digest({k: v['sha256'] for k, v in files.items()})
            or approval.get('review_sha256') != hashlib.sha256(inputs['independent-review.md']).hexdigest()):
        raise ValueError('OWNER_REVIEW_AND_BUNDLE_BINDING_REQUIRED')
    original = strict_json(inputs['original-items.json'])
    configuration = strict_json(inputs['r4-configuration.json'])
    scope = configuration['scope']
    if original['scope'] != {k: v for k, v in scope.items() if k != 'user'}:
        raise ValueError('ORIGINAL_SCOPE_CHANGED')
    deployment = strict_json(inputs['r4-deployment.json'])
    plan = {'consistency_protocol': PROTOCOL, 'kind': 'ACI0411_R5_REVIEWED_NATIVE_JOB_PLAN', 'source_sha': source, 'run_id': approval['run_id'],
            'layout': {k: layout[k] for k in ['uid', 'gid', 'site_host', 'database_identity_sha256',
                'native_binary_path', 'native_binary_sha256', 'native_binary_version', 'r4_manifest_sha256', 'r4_capture_sha256']},
            'native_sources': native_sources, 'scope': scope, 'bundle_files': files,
            'expected_services': deployment['after_services'], 'expected_image': deployment['image_ID'],
            'inputs': {n: {'sha256': hashlib.sha256(inputs[n]).hexdigest(), 'base64': base64.b64encode(inputs[n]).decode()} for n in INPUT_NAMES}}
    validate_plan(plan, plan['inputs']['owner-approval.json']['sha256'], plan['inputs']['independent-review.md']['sha256'])
    write_new(out, canonical(plan) + b'\n')
    return {'plan_sha256': source_hash(out), 'bundle_sha256': digest({k: v['sha256'] for k, v in files.items()}),
            'native_job_executed': False}

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    for name in ['repo', 'source', 'input-index', 'input-index-sha256', 'out']:
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    print(json.dumps(build_plan(args.repo, args.source, args.input_index, args.input_index_sha256, args.out)))
