"""Mutation regressions against the real ACI-0382 evidence and Git objects."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest
import sys

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('scope_evidence', ROOT / '.agents/scripts/scope-evidence-package.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
PACKAGE = json.loads((ROOT / module.PACKAGE).read_text(encoding='utf-8-sig'))

class ScopeEvidenceTests(unittest.TestCase):
    def rejected(self, mutate, error):
        value = copy.deepcopy(PACKAGE)
        mutate(value)
        value['integrity_sha256'] = module.canonical(value)
        with self.assertRaisesRegex(ValueError, error):
            module.validate(value)

    def test_actual_package_binds_real_git_and_retains_authority_boundary(self):
        result = module.validate(PACKAGE)
        self.assertEqual(result['witnesses'], 50)
        self.assertEqual(result['paths'], 937)
        self.assertFalse(result['release_authorized'])

    def test_mandatory_accepted_version_cannot_be_omitted(self):
        self.rejected(lambda p:p['required_items'].remove('ACI-0381'), 'MANDATORY_ITEM_OMISSION')

    def test_business_path_cannot_be_removed(self):
        self.rejected(lambda p:p['files'].pop('apps/doctor-web/package.json'), 'SOURCE_BYTES_OR_PATH_OMISSION')

    def test_source_byte_drift_cannot_be_hidden_by_rehashing_package(self):
        self.rejected(lambda p:p['files'].update({'apps/doctor-web/package.json':'0'*64}), 'SOURCE_BYTES_OR_PATH_OMISSION')

    def test_supplemental_path_cannot_be_omitted(self):
        self.rejected(lambda p:p['supplemental_path_witnesses'].pop(), 'SUPPLEMENTAL_PATH_OMISSION')

    def test_hash_of_a_different_accepted_tree_is_not_a_path_witness(self):
        self.rejected(lambda p:p['supplemental_path_witnesses'][0].update({'accepted_candidate':'3879847cc0545f626b802b8841f406da545f1d23'}), 'EXACT_REVIEW_CANDIDATE')

    def test_byte_mapping_cannot_claim_new_acceptance(self):
        self.rejected(lambda p:p['supplemental_path_witnesses'][0].update({'supplemental_status':'ACCEPTED'}), 'WITNESS_CANNOT_SELF_ACCEPT')

    def test_preparation_cannot_enable_release(self):
        self.rejected(lambda p:p.update({'activation_authorized':True}), 'PREPARATION_CANNOT_AUTHORIZE')

    def test_custody_cannot_escape_into_another_directory(self):
        self.rejected(lambda p:p['authority_materials'][0].update({'custody_filename':'../original.json'}), 'CUSTODY_ESCAPE')

    def test_accepted_record_cannot_be_omitted_while_keeping_denominator(self):
        self.rejected(lambda p:p['additional_accepted_records'].pop(), 'ADDITIONAL_ACCEPTED_RECORD_OMISSION')

    def test_parallel_sha_cannot_be_reported_as_already_merged(self):
        self.rejected(lambda p:next(r for r in p['additional_accepted_records'] if r['work_item_id']=='ACI-0381').update({'inclusion':'MERGED'}), 'PARALLEL_BRANCH_FALSE_MERGE')

    def test_host_custody_cannot_be_relabelled_independently_verified(self):
        def mutate(value):
            entry = next(e for e in value['authority_materials'] if e['origin']['kind']=='HOST_CUSTODY_ORIGINAL')
            entry['origin']['remote_original_independence'] = 'VERIFIED'
        self.rejected(mutate, 'ORIGINAL_CUSTODY_GRADE_CHANGED|HOST_CUSTODY_GRADE')

if __name__ == '__main__':
    unittest.main()
