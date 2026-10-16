"""Offline projection using the frozen R2 SQL lexer, never the R2 job attestation."""
import gzip
import hashlib
import io
import os
from pathlib import Path
import re
import stat
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'r2'))
from snapshot_evidence import statements, tuples
from job_contract import TABLES, NON_SNAPSHOT_TABLES, LIMIT, canonical, strict_json, PROOF_BOUNDARY

def validate_engine(statement, columns_start):
    """Read actual options after the balanced column list, never COMMENT text."""
    quote, depth, end, masked, i = None, 1, None, list(statement), columns_start
    while i < len(statement):
        ch = statement[i]
        if quote:
            masked[i] = ' '
            if ch == '\\' and quote != '`':
                if i + 1 >= len(statement):
                    raise ValueError('UNSUPPORTED_CREATE_ESCAPE')
                masked[i + 1] = ' '; i += 2; continue
            if ch == quote:
                if i + 1 < len(statement) and statement[i + 1] == quote:
                    masked[i + 1] = ' '; i += 2; continue
                quote = None
        elif ch in "'\"`":
            quote = ch; masked[i] = ' '
        elif end is None:
            if ch == '(':
                depth += 1
            elif ch == ')':
                depth -= 1
                if depth == 0:
                    end = i + 1
        i += 1
    if quote or end is None:
        raise ValueError('UNSUPPORTED_CREATE_LAYOUT')
    options = ''.join(masked[end:])
    engines = re.findall(r'\bENGINE\s*=\s*([A-Za-z0-9_]+)', options, re.I)
    first = re.match(r'\s*ENGINE\s*=\s*([A-Za-z0-9_]+)\b', options, re.I)
    if len(engines) != 1 or not first:
        raise ValueError('DUPLICATE_OR_NON_INNODB_SCHEMA')
    return first[1]

def table_engine(table, engine):
    """InnoDB is in the snapshot; only the fixed allowlist may be MyISAM, outside it."""
    if engine.lower() == 'innodb':
        return 'InnoDB'
    if table not in TABLES and NON_SNAPSHOT_TABLES.get(table) == engine:
        return engine
    raise ValueError('DUPLICATE_OR_NON_INNODB_SCHEMA')

SEQUENCE_CREATE = re.compile(r'CREATE SEQUENCE `([^`]+)` start with -?\d+ minvalue -?\d+ maxvalue -?\d+ '
                             r'increment by -?\d+ (?:nocache|cache \d+) (?:nocycle|cycle) ENGINE=([A-Za-z0-9_]+)', re.I)
SEQUENCE_SETVAL = re.compile(r'DO SETVAL\(`([^`]+)`, (-?\d+), ([01])\)', re.I)

def project_archive(path, expected_hash, scope, original_items, collect_tables=()):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as archive:
        before = os.fstat(archive.fileno())
        if not stat.S_ISREG(before.st_mode) or before.st_mode & 0o077 or before.st_uid not in (0, os.geteuid()) or before.st_size > LIMIT:
            raise ValueError('PRIVATE_ARCHIVE_REQUIRED')
        if hashlib.file_digest(archive, 'sha256').hexdigest() != expected_hash:
            raise ValueError('ARCHIVE_HASH_MISMATCH')
        archive.seek(0)
        with gzip.GzipFile(fileobj=archive, mode='rb') as stream:
            size, tail = 0, b''
            for chunk in iter(lambda: stream.read(65536), b''):
                size += len(chunk)
                if size > LIMIT:
                    raise ValueError('ARCHIVE_EXPANDED_BOUND')
                tail = (tail + chunk)[-4096:]
        if not re.search(rb'-- Dump completed on [^\r\n]+\s*\Z', tail):
            raise ValueError('NATIVE_DUMP_COMPLETION_MARKER_MISSING')
        archive.seek(0)
        selected = {'user': [], 'roles': [], 'user_permissions': [], 'installed_apps': [], 'items': []}
        schemas, counts, commitments, engines, sequences = {}, {}, {}, {}, {}
        collected = {table: [] for table in collect_tables}
        bases = {x['item_code']: x['stock_uom'] for x in original_items}
        if len(bases) != 3 or len(original_items) != 3:
            raise ValueError('THREE_ORIGINAL_ITEM_BASES_REQUIRED')
        text = io.TextIOWrapper(gzip.GzipFile(fileobj=archive, mode='rb'), encoding='utf-8', errors='strict', newline='')
        try:
            for statement in statements(text):
                if re.match(r'SET\b', statement, re.I) and re.search(r'\bNO_BACKSLASH_ESCAPES\b', statement, re.I):
                    raise ValueError('UNSUPPORTED_SQL_MODE')
                create = re.match(r'CREATE TABLE `([^`]+)`\s*\(', statement, re.I)
                if create:
                    table = create[1]
                    if table in schemas or table in sequences:
                        raise ValueError('DUPLICATE_OR_NON_INNODB_SCHEMA')
                    engine = table_engine(table, validate_engine(statement, create.end()))
                    columns = re.findall(r'^\s*`([^`]+)`\s+', statement, re.M)
                    if not columns or len(columns) != len(set(columns)) or re.search(r'\bGENERATED\s+ALWAYS\b', statement, re.I):
                        raise ValueError('UNSUPPORTED_SCHEMA_OR_GENERATED_COLUMN')
                    schemas[table], engines[table] = columns, engine
                    counts[table], commitments[table] = 0, hashlib.sha256()
                    continue
                insert = re.match(r'INSERT INTO `([^`]+)`\s*(?:\(([^)]*)\))?\s+VALUES\s*(.*)\Z', statement, re.I | re.S)
                if insert:
                    table = insert[1]
                    if table not in schemas:
                        raise ValueError('INSERT_WITHOUT_SCHEMA')
                    columns = re.findall(r'`([^`]+)`', insert[2]) if insert[2] else schemas[table]
                    if columns != schemas[table]:
                        raise ValueError('PARTIAL_OR_REORDERED_INSERT')
                    for values in tuples(insert[3]):
                        if len(values) != len(columns):
                            raise ValueError('ROW_WIDTH_MISMATCH')
                        counts[table] += 1
                        commitments[table].update(canonical(values) + b'\n')
                        if table in collected:
                            collected[table].append(dict(zip(columns, values)))
                        row = dict(zip(columns, values))
                        if table == 'tabUser' and row.get('name') == scope['user']:
                            selected['user'].append({k: row.get(k) for k in ['name', 'enabled', 'user_type', 'modified', 'role_profile_name']})
                        elif table == 'tabHas Role' and row.get('parenttype') == 'User' and row.get('parent') == scope['user']:
                            selected['roles'].append(row.get('role'))
                        elif table == 'tabUser Permission' and row.get('user') == scope['user']:
                            selected['user_permissions'].append({k: row.get(k) for k in ['allow', 'for_value', 'applicable_for', 'is_default', 'hide_descendants', 'modified']})
                        elif table == 'tabDefaultValue' and row.get('parent') == '__global' and row.get('defkey') == 'installed_apps':
                            selected['installed_apps'].append(strict_json(row['defvalue']))
                        elif table == 'tabItem' and row.get('item_code') in bases:
                            if (row.get('name') != row['item_code'] or row.get('stock_uom') != bases[row['item_code']]
                                    or row.get('disabled') != '0' or row.get('custom_ai_clinic_tenant_id') != scope['tenant']
                                    or row.get('custom_ai_clinic_clinic_id') != scope['clinic'] or not row.get('modified')):
                                raise ValueError('ITEM_SCOPE_OR_BASIS_MISMATCH')
                            selected['items'].append({'item_code': row['item_code'], 'modified': row['modified']})
                    continue
                sequence = SEQUENCE_CREATE.fullmatch(statement)
                if sequence:
                    name = sequence[1]
                    if (name in sequences or name in schemas or name in TABLES or name in NON_SNAPSHOT_TABLES
                            or sequence[2].lower() != 'innodb'):
                        raise ValueError('UNSUPPORTED_SEQUENCE')
                    sequences[name] = {'engine': 'InnoDB', 'definition': statement, 'setval': None}
                    continue
                setval = SEQUENCE_SETVAL.fullmatch(statement)
                if setval:
                    if setval[1] not in sequences or sequences[setval[1]]['setval'] is not None:
                        raise ValueError('UNSUPPORTED_SEQUENCE')
                    sequences[setval[1]]['setval'] = [setval[2], setval[3]]
                    continue
                if re.fullmatch(r'DROP SEQUENCE IF EXISTS `[^`]+`', statement, re.I):
                    continue
                if re.match(r'(?:LOCK TABLES|UNLOCK TABLES|FLUSH )', statement, re.I):
                    raise ValueError('LOCK_OR_FLUSH_STATEMENT_NOT_ALLOWED_IN_TRANSACTION_DUMP')
                if not (re.match(r'(?:SET |USE |DROP TABLE IF EXISTS )', statement, re.I)
                        or re.fullmatch(r'ALTER TABLE `[^`]+` (?:ENABLE|DISABLE) KEYS', statement, re.I)):
                    raise ValueError('UNSUPPORTED_NATIVE_STATEMENT')
        finally:
            text.detach().close()
        if (not TABLES <= set(schemas) or len(selected['user']) != 1 or len(selected['installed_apps']) != 1
                or len(selected['items']) != 3 or {x['item_code'] for x in selected['items']} != set(bases)):
            raise ValueError('CONTRACT_TABLE_OR_SUBJECT_COVERAGE_MISSING')
        if any(v['setval'] is None for v in sequences.values()):
            raise ValueError('UNSUPPORTED_SEQUENCE')
        after = os.fstat(archive.fileno())
        archive.seek(0)
        if ((before.st_ino, before.st_dev, before.st_size, before.st_mtime_ns) != (after.st_ino, after.st_dev, after.st_size, after.st_mtime_ns)
                or hashlib.file_digest(archive, 'sha256').hexdigest() != expected_hash):
            raise ValueError('ARCHIVE_CHANGED')
        return {'kind': 'IMMUTABLE_NATIVE_BACKUP_PERMISSION_SLICE', 'scope': scope,
                'snapshot_id': 'native-innodb-transaction:' + expected_hash, 'archive_sha256': expected_hash,
                'consistency_method': 'NATIVE_INNODB_SINGLE_TRANSACTION', 'single_transaction': True,
                'proof_boundary': dict(PROOF_BOUNDARY),
                'selected_configuration': selected,
                'table_inventory': {k: {'engine': engines[k], 'rows': counts[k], 'sha256': commitments[k].hexdigest()}
                                    for k in sorted(schemas) if engines[k] == 'InnoDB'},
                'non_snapshot_objects': {
                    'tables': {k: {'engine': engines[k], 'rows': counts[k], 'sha256': commitments[k].hexdigest(),
                                   'in_transaction_snapshot': False}
                               for k in sorted(schemas) if engines[k] != 'InnoDB'},
                    'sequences': {k: {'engine': v['engine'], 'value_in_transaction_snapshot': False,
                                      'sha256': hashlib.sha256(canonical([v['definition'], v['setval']])).hexdigest()}
                                  for k, v in sorted(sequences.items())}},
                'required_tables': sorted(TABLES), 'required_tables_complete': True,
                'entire_database_catalog_visibility_proven': False,
                'history_rows_exported': 0, 'historical_cache_freshness_proven': False,
                'history_read_authorized': False,
                **({'collected_rows': {t: {'columns': schemas.get(t, []), 'rows': collected[t]}
                                      for t in collect_tables}} if collect_tables else {})}
