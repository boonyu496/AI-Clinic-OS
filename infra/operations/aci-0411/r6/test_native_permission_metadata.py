"""Synthetic adapter contracts only; no ERP, network, credentials or live access."""
import copy
import unittest
from job_contract import canonical
from native_permission_metadata import collect_native_permission_metadata, IDENTITY, METADATA, CONFIGURATION
from permission_projection import CONTRACT_DOCTYPES, CONTRACT_RAW_SHA256
import hashlib

CONTRACT = {'contract_raw_sha256': CONTRACT_RAW_SHA256, 'target_doctypes': list(CONTRACT_DOCTYPES)}
SCOPE = {'tenant': 'synthetic-tenant', 'clinic': 'synthetic-clinic', 'user': 'synthetic-subject'}
SCOPE_HASH = hashlib.sha256(canonical(SCOPE)).hexdigest()
ROW = {'role': 'SYNTHETIC_PRIVATE_ROLE', 'permlevel': 0, 'read': 1, 'select': None, 'if_owner': 0, 'report': 0,
       'name': 'SYNTHETIC_PRIVATE_ROW', 'write': 0, 'create': 0, 'export': None,
       'custom_additional_permission': {'explicit': [None, False, 1]}}


class Reader:
    def __init__(self, mutate=None):
        self.calls = []
        self.mutate = mutate

    def read(self, path, params, operation):
        self.calls.append((path, copy.deepcopy(params)))
        if path == IDENTITY:
            body = {'message': 'Administrator'}
        elif path == METADATA:
            body = {'docs': [{'doctype': 'DocType', 'name': params['doctype'], 'permissions': [copy.deepcopy(ROW)]}]}
        elif path == CONFIGURATION:
            body = {'message': [copy.deepcopy(ROW)]}
        else:
            raise AssertionError('UNAPPROVED_PATH')
        result = {'status': 200, 'body': body}
        if self.mutate:
            self.mutate(self, path, result)
        return result


class NativePermissionMetadataTests(unittest.TestCase):
    def collect(self, reader=None, contract=None, scope=None, scope_hash=SCOPE_HASH):
        return collect_native_permission_metadata(CONTRACT if contract is None else contract,
                                                  SCOPE if scope is None else scope, scope_hash, reader or Reader())

    def test_fixed_native_request_allowlist_and_exact_ten_targets(self):
        reader = Reader()
        result = self.collect(reader)
        self.assertEqual(reader.calls, [(IDENTITY, None)] + [(path, {'doctype': dt}) for dt in CONTRACT_DOCTYPES for path in (METADATA, CONFIGURATION)] + [(IDENTITY, None)])
        self.assertEqual(result['summary']['request_count'], 22)

    def test_all_returned_fields_and_null_preserved_privately_only(self):
        result = self.collect()
        self.assertEqual(result['private_evidence']['targets']['Item']['native_metadata_rows'], [ROW])
        self.assertNotIn('SYNTHETIC_PRIVATE', canonical(result['summary']).decode())
        self.assertNotIn('synthetic-subject', canonical(result['summary']).decode())
        self.assertIsNone(result['private_evidence']['targets']['Item']['native_metadata_rows'][0]['select'])

    def test_no_permission_grant_or_proof_upgrade(self):
        proof = self.collect()['summary']['proof_boundary']
        self.assertEqual(proof.pop('authorization_decision'), 'NOT_PERFORMED')
        self.assertTrue(all(v is False for v in proof.values()))

    def test_null_and_zero_have_different_commitments(self):
        def mutate(reader, path, result):
            if path == METADATA:
                result['body']['docs'][0]['permissions'][0]['select'] = 0
        a = self.collect()['summary']['targets']['Item']['native_metadata_rows']
        b = self.collect(Reader(mutate))['summary']['targets']['Item']['native_metadata_rows']
        self.assertNotEqual(a['ordered_rows_sha256'], b['ordered_rows_sha256'])

    def test_duplicate_rows_are_retained(self):
        def mutate(reader, path, result):
            if path == CONFIGURATION:
                result['body']['message'].append(copy.deepcopy(ROW))
        result = self.collect(Reader(mutate))
        self.assertEqual(result['summary']['targets']['Item']['native_configuration_rows']['rows'], 2)

    def test_observed_empty_array_is_distinct_from_missing(self):
        def empty(reader, path, result):
            if path == CONFIGURATION:
                result['body']['message'] = []
        self.assertEqual(self.collect(Reader(empty))['summary']['targets']['Item']['native_configuration_rows']['rows'], 0)
        def missing(reader, path, result):
            if path == CONFIGURATION:
                result['body'].pop('message')
        with self.assertRaisesRegex(ValueError, 'ROWS_REQUIRED'):
            self.collect(Reader(missing))

    def test_contract_and_scope_fail_before_requests(self):
        bad = copy.deepcopy(CONTRACT)
        bad['target_doctypes'][0] = 'Patient'
        for kwargs in ({'contract': bad}, {'scope_hash': '0' * 64}, {'scope': {**SCOPE, 'user': 'Guest'}}, {'scope': {**SCOPE, 'tenant': 'wrong'}}):
            with self.subTest(kwargs=kwargs):
                reader = Reader()
                with self.assertRaises(ValueError):
                    self.collect(reader, **kwargs)
                self.assertEqual(reader.calls, [])

    def test_refusals_are_never_zero(self):
        for status in (403, 401, 302, 500):
            def mutate(reader, path, result):
                if path == METADATA:
                    result['status'] = status
            with self.subTest(status=status), self.assertRaisesRegex(ValueError, 'READ_REFUSED'):
                self.collect(Reader(mutate))

    def test_identity_must_match_before_and_after(self):
        for at in (1, 22):
            def mutate(reader, path, result):
                if len(reader.calls) == at:
                    result['body']['message'] = 'Guest'
            with self.subTest(at=at), self.assertRaisesRegex(ValueError, 'IDENTITY_REQUIRED'):
                self.collect(Reader(mutate))

    def test_missing_or_duplicate_native_target_rejected(self):
        for duplicate in (False, True):
            def mutate(reader, path, result):
                if path == METADATA:
                    docs = result['body']['docs']
                    docs.append(copy.deepcopy(docs[0])) if duplicate else docs.clear()
            with self.subTest(duplicate=duplicate), self.assertRaisesRegex(ValueError, 'TARGET_REQUIRED'):
                self.collect(Reader(mutate))

    def test_missing_permission_field_rejected(self):
        def mutate(reader, path, result):
            if path == CONFIGURATION:
                del result['body']['message'][0]['read']
        with self.assertRaisesRegex(ValueError, 'SCOPE_OR_FIELDS'):
            self.collect(Reader(mutate))

    def test_wrong_parent_and_invalid_flag_rejected(self):
        for field, value in [('parent', 'Patient'), ('read', 'unknown'), ('permlevel', True)]:
            def mutate(reader, path, result):
                if path == CONFIGURATION:
                    result['body']['message'][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.collect(Reader(mutate))

    def test_response_bounds_and_nonjson_rejected(self):
        for value in (object(), float('nan'), 'x' * (2 * 1024 * 1024 + 1), [[[[[[[[[1]]]]]]]]]):
            def mutate(reader, path, result):
                if path == CONFIGURATION:
                    result['body']['message'][0]['unexpected'] = value
            with self.subTest(kind=type(value).__name__), self.assertRaises(ValueError):
                self.collect(Reader(mutate))

    def test_large_row_list_rejected(self):
        def mutate(reader, path, result):
            if path == CONFIGURATION:
                result['body']['message'] *= 257
        with self.assertRaisesRegex(ValueError, 'ROWS_REQUIRED'):
            self.collect(Reader(mutate))

    def test_native_linked_doctype_keys_with_spaces_are_preserved(self):
        def mutate(reader, path, result):
            if path == CONFIGURATION:
                result['body']['message'][0]['linked_doctypes'] = {'Stock Ledger Entry': {'fieldname': 'item_code'}}
        result = self.collect(Reader(mutate))
        self.assertEqual(result['private_evidence']['targets']['Item']['native_configuration_rows'][0]['linked_doctypes'],
                         {'Stock Ledger Entry': {'fieldname': 'item_code'}})

    def test_total_response_byte_bound(self):
        def mutate(reader, path, result):
            if path == METADATA:
                result['body']['large'] = {str(i): 'x' * 16384 for i in range(129)}
        with self.assertRaisesRegex(ValueError, 'RESPONSE_TOO_LARGE'):
            self.collect(Reader(mutate))

    def test_native_form_asset_above_16kb_is_not_mistaken_for_permission_data(self):
        def mutate(reader, path, result):
            if path == METADATA:
                result['body']['docs'][0]['__js'] = 'synthetic-native-form-asset;' * 1000
        result = self.collect(Reader(mutate))
        self.assertNotIn('__js', result['private_evidence']['targets']['Item']['native_metadata_rows'][0])
        self.assertEqual(result['summary']['request_count'], 22)

    def test_transport_exception_does_not_leak_sensitive_details(self):
        class Broken:
            def read(self, *args):
                raise RuntimeError('SYNTHETIC_SECRET_OR_SQL')
        with self.assertRaisesRegex(ValueError, '^NATIVE_PERMISSION_TRANSPORT_FAILED$') as caught:
            self.collect(Broken())
        self.assertIsNone(caught.exception.__cause__)


if __name__ == '__main__':
    unittest.main()
