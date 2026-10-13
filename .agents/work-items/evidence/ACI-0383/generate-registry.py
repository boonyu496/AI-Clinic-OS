"""Regenerate the formal candidate from the immutable accepted preparation."""
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[4]
SOURCE = '93b8c67f3ddea246a551cba88d3aaf7faf2d196d'

def reference(relative):
    return {'uri': 'repo://' + relative, 'integrity_sha256': hashlib.sha256((ROOT / relative).read_bytes()).hexdigest()}

def generate():
    prep = json.loads((ROOT / '.agents/work-items/evidence/ACI-0382/registry-preparation.json').read_text(encoding='utf-8-sig'))
    git = lambda *args: subprocess.check_output(['git', '-C', str(ROOT), *args])
    paths = [p for p in git('ls-tree', '-r', '--name-only', SOURCE).decode().splitlines() if p.startswith(('.agents/scripts/', '.agents/schemas/', 'infra/', '.github/')) or p == 'package.json']
    buf = subprocess.check_output(['git', '-C', str(ROOT), 'cat-file', '--batch'], input=('\n'.join(SOURCE + ':' + p for p in paths) + '\n').encode())
    offset, controls = 0, {}
    for p in paths:
        end = buf.index(b'\n', offset)
        size = int(buf[offset:end].split()[2])
        offset = end + 1
        controls[p] = hashlib.sha256(buf[offset:offset + size]).hexdigest()
        offset += size + 1
    registry = {
        'schema_version': '3.0.0', 'scope_id': 'ACI0383_ACCEPTED_EVIDENCE_FORMAL_SCOPE',
        'scope_work_item_id': 'ACI-0383', 'status': 'AWAITING_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE',
        'candidate_sha': SOURCE, 'tree_sha': git('rev-parse', SOURCE + '^{tree}').decode().strip(),
        'contract_ref': reference('.agents/schemas/formal-scope-registry.schema.json'),
        'source_acceptance_ref': reference('.agents/work-items/approvals/ACI-0382-owner-final-acceptance.json'),
        'preparation_ref': reference('.agents/work-items/evidence/ACI-0382/registry-preparation.json'),
        'predecessor_registry_ref': prep['predecessor_registry_ref'],
        'original_records': prep['accepted_records'], 'additional_records': prep['additional_accepted_records'],
        'required_items': sorted(prep['required_items'] + ['ACI-0383']), 'files': prep['files'], 'controls': controls,
        'supplemental_witnesses': prep['supplemental_path_witnesses'],
        'custody_root': '.agents/work-items/evidence/ACI-0382/custody', 'authority_materials': prep['authority_materials'],
        'historical_reconciliations': [{
            'work_item_id': 'ACI-0305', 'implementation_principal_status': 'DISPUTED', 'owner_corrective_receipt_ref': None,
            'independent_reconciliation_ref': reference('.agents/work-items/evidence/ACI-0382-VR-038201/aci0305-reconciliation.md'),
            'correction_draft_ref': reference('.agents/work-items/evidence/ACI-0382/AP-030501-correction-draft.json'),
        }],
        'activation_acceptance_ref': None, 'activation_authorized': False, 'clinical_activation_authorized': False,
        'go_live': 'WITHHELD',
    }
    registry['integrity_sha256'] = hashlib.sha256(json.dumps(registry, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    output = ROOT / '.agents/work-items/evidence/ACI-0383/formal-registry.json'
    output.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    return output

if __name__ == '__main__':
    print('FORMAL_REGISTRY_CANDIDATE_GENERATED ' + str(generate()))
