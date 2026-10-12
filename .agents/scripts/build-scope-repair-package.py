"""Bind missing acceptance witnesses to exact source for cumulative independent review."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def build(root, source, output):
    root, output = Path(root), Path(output)
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=root)
    sha = lambda b: hashlib.sha256(b).hexdigest()
    inventory_path = '.agents/work-items/evidence/ACI-0378/inventory.json'
    original = git('show', source + ':' + inventory_path)
    inventory = json.loads(original)
    required = list(inventory['required_items'])
    required += ['ACI-0305', 'ACI-0379']
    paths = []
    for missing in inventory['unaccepted_current_paths']:
        p = missing['path']
        raw = git('show', source + ':' + p)
        if sha(raw) != missing['current_sha256']:
            raise ValueError('SOURCE_DRIFT:' + p)
        origin = git('log', '-1', '--format=%H', source, '--', p).decode().strip()
        paths.append({**missing, 'group': 'CATALOG' if any(s in p for s in ('catalog', 'clinical-record', 'clinical-history')) else 'SCRIBE_AND_NOTE', 'last_change_commit': origin, 'source_blob': git('rev-parse', source + ':' + p).decode().strip(), 'review_status': 'REQUIRED_CUMULATIVE_REVIEW', 'owner_acceptance_status': 'PENDING'})
    baseline = json.loads(git('show', source + ':.agents/work-items/evidence/ACI-0353-accepted-scope-v2.json'))
    all_files = inventory['files']
    # AP0305 has an old placeholder self hash. Preserve it, expose the discrepancy;
    # do not rewrite it or import it as a new machine-valid AP.
    legacy_path = '.agents/work-items/approvals/ACI-0305-owner-final-acceptance.json'
    legacy_raw = git('show', source + ':' + legacy_path)
    legacy = json.loads(legacy_raw)
    supplied = legacy.pop('integrity_sha256')
    calculated = sha(json.dumps(legacy, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())
    ledger = {
        'schema_version': '1.0.0', 'work_item_id': 'ACI-0379',
        'status': 'DRAFT_PENDING_INDEPENDENT_REVIEW_AND_OWNER',
        'source_sha': source, 'source_tree': git('rev-parse', source + '^{tree}').decode().strip(),
        'inventory_ref': {'uri': 'repo://' + inventory_path, 'integrity_sha256': sha(original)},
        'baseline_business_paths': len(baseline['files']), 'business_paths': len(all_files),
        'files': all_files, 'required_items': sorted(set(required)),
        'accepted_records': inventory['records'], 'cumulative_review_paths': paths,
        'controls': {p: sha(git('show', source + ':' + p)) for p in git('ls-tree', '-r', '--name-only', source).decode().splitlines() if p.startswith(('.agents/scripts/', '.agents/schemas/', '.github/', 'infra/')) or p == 'package.json'},
        'historical_reconciliations': [
            {'work_item_id': 'ACI-0305', 'original_raw_sha256': sha(legacy_raw), 'supplied_self_hash': supplied, 'calculated_self_hash': calculated, 'self_hash_valid': supplied == calculated, 'action': 'Independent preservation/inclusion review and new owner reconciliation receipt; never edit original AP.'},
            *inventory['contract_reconciliation_required'],
        ],
        'activation_authorized': False, 'clinical_activation_authorized': False,
        'boundary': 'Review package only. These bytes are not accepted by generating this file. Existing selector/registry/strict rejection remain in force.'
    }
    ledger['integrity_sha256'] = sha(json.dumps(ledger, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(json.dumps(ledger, ensure_ascii=False, indent=2).encode() + b'\n')
    print(json.dumps({'source': source, 'business_paths': len(all_files), 'cumulative_review_paths': len(paths), 'controls': len(ledger['controls']), 'required_items': len(ledger['required_items']), 'legacy_ap0305_hash_valid': supplied == calculated, 'activation_authorized': False}))


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit('Usage: build-scope-repair-package.py <repository> <exact-source-sha> <output-json>')
    build(*sys.argv[1:])
