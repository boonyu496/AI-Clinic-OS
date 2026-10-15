"""Read an already produced native backup; never execute SQL or connect to DB.

The independently approved native-job receipt is a required input, not a claim
this reader can manufacture. Permission rows are projected; business rows are
only committed by hash for reproducible later scope review, never exported here.
"""
import argparse
import gzip
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import stat
import sys

sys.path.append(str(Path(__file__).resolve().parent.parent))
from worker_snapshot import canonical, digest

LIMIT = 128 * 1024 * 1024
STATEMENT_LIMIT = 8 * 1024 * 1024
CONFIG_TABLES = {"tabUser", "tabHas Role", "tabUser Permission", "tabDefaultValue", "tabItem"}
HISTORY_TABLES = {"tabStock Ledger Entry", "tabStock Reservation Entry", "tabSales Order",
                  "tabSales Order Item", "tabPurchase Order", "tabPurchase Order Item",
                  "tabMaterial Request", "tabMaterial Request Item"}


def statements(stream):
    """Conservative mysqldump splitter: quote/escape aware, bounded, no eval."""
    quote, escaped, line_comment, block_comment = None, False, False, False
    buffer, total, size, comment = [], 0, 0, []
    # Native dumps use -- comments, /* version comments */, and quoted literals.
    for line in iter(lambda: stream.readline(STATEMENT_LIMIT + 1), ""):
        line_bytes = len(line.encode("utf-8"))
        if line_bytes > STATEMENT_LIMIT:
            raise ValueError("BACKUP_LINE_LIMIT")
        if quote is None and line.lstrip().startswith("--") and re.search(r"Partial Backup of Frappe Site|Backup (?:contains|excludes):", line, re.I):
            raise ValueError("PARTIAL_NATIVE_BACKUP_UNSUPPORTED")
        total += line_bytes
        if total > LIMIT:
            raise ValueError("BACKUP_DECOMPRESSED_LIMIT")
        i = 0
        while i < len(line):
            ch = line[i]
            if line_comment:
                if ch == "\n":
                    line_comment = False
                i += 1
                continue
            if block_comment:
                if line[i:i + 2] == "*/":
                    content = "".join(comment)
                    if content.startswith("!") or content.startswith("M!"):
                        payload = re.sub(r"^(?:M)?![0-9]*\s*", "", content).strip()
                        safe = (re.match(r"SET\s+", payload, re.I) or re.fullmatch(r"ALTER TABLE `[^`]+` (?:ENABLE|DISABLE) KEYS", payload, re.I)
                                or payload in ("\\- enable the sandbox mode", "\\- enable sandbox mode"))
                        if not safe or ";" in payload or re.search(r"\b(?:INSERT|UPDATE|DELETE|REPLACE|TRUNCATE|CALL|SELECT|NO_BACKSLASH_ESCAPES)\b", payload, re.I):
                            raise ValueError("EXECUTABLE_DUMP_COMMENT_UNSUPPORTED")
                    block_comment = False
                    comment = []
                    i += 2
                else:
                    comment.append(ch)
                    if len(comment) > 65536:
                        raise ValueError("DUMP_COMMENT_TOO_LARGE")
                    i += 1
                continue
            if quote:
                buffer.append(ch)
                size += len(ch.encode("utf-8"))
                if escaped:
                    escaped = False
                elif ch == "\\" and quote != "`":
                    escaped = True
                elif ch == quote:
                    # Doubled SQL quote is a literal quote.
                    if i + 1 < len(line) and line[i + 1] == quote:
                        buffer.append(quote)
                        size += 1
                        i += 1
                    else:
                        quote = None
            elif line[i:i + 2] == "/*":
                block_comment = True
                comment = []
                buffer.append(" ")
                size += 1
                i += 1
            elif line[i:i + 2] == "--" and (i + 2 == len(line) or line[i + 2].isspace()):
                line_comment = True
            elif ch == "#":
                line_comment = True
            elif ch in "'\"`":
                quote = ch
                buffer.append(ch)
                size += 1
            elif ch == ";":
                text = "".join(buffer).strip()
                if text:
                    yield text
                buffer, size = [], 0
            else:
                buffer.append(ch)
                size += len(ch.encode("utf-8"))
            if size > STATEMENT_LIMIT:
                raise ValueError("BACKUP_STATEMENT_LIMIT")
            i += 1
    if quote or block_comment or "".join(buffer).strip():
        raise ValueError("BACKUP_TRUNCATED_OR_UNSUPPORTED")


def tuples(text):
    """Only literal INSERT values. Unknown expressions fail instead of executing."""
    i, length = 0, len(text)
    escapes = {"0": "\0", "n": "\n", "r": "\r", "t": "\t", "b": "\b", "Z": "\x1a",
               "\\": "\\", "'": "'", '"': '"', "%": "\\%", "_": "\\_"}
    while i < length:
        while i < length and text[i].isspace():
            i += 1
        if i == length:
            return
        if text[i] != "(":
            raise ValueError("LITERAL_ROW_REQUIRED")
        i += 1
        row = []
        while True:
            while i < length and text[i].isspace():
                i += 1
            if i >= length:
                raise ValueError("ROW_TRUNCATED")
            if text[i] == "'":
                i += 1
                value = []
                while i < length:
                    ch = text[i]
                    i += 1
                    if ch == "\\":
                        if i >= length or text[i] not in escapes:
                            raise ValueError("SQL_ESCAPE_UNSUPPORTED")
                        value.append(escapes[text[i]])
                        i += 1
                    elif ch == "'":
                        if i < length and text[i] == "'":
                            value.append("'")
                            i += 1
                        else:
                            break
                    else:
                        value.append(ch)
                else:
                    raise ValueError("STRING_TRUNCATED")
                row.append("".join(value))
            else:
                end = i
                while end < length and text[end] not in ",)":
                    end += 1
                token = text[i:end].strip()
                if token.upper() == "NULL":
                    row.append(None)
                elif re.fullmatch(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?", token):
                    # Preserve decimal text; do not introduce binary floats.
                    row.append(token)
                else:
                    raise ValueError("NON_LITERAL_INSERT_VALUE")
                i = end
            while i < length and text[i].isspace():
                i += 1
            if i >= length or text[i] not in ",)":
                raise ValueError("ROW_DELIMITER_INVALID")
            sep = text[i]
            i += 1
            if sep == ")":
                break
        yield row
        while i < length and text[i].isspace():
            i += 1
        if i < length:
            if text[i] != ",":
                raise ValueError("TRAILING_INSERT_EXPRESSION")
            i += 1
            if not text[i:].strip():
                raise ValueError("TRAILING_INSERT_COMMA")


def private_file(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077 or info.st_size > limit
                or info.st_uid not in (0, os.geteuid())):
            raise ValueError("PRIVATE_ARTIFACT_LAYOUT_OR_SIZE_INVALID")
        return os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise


def read_snapshot(archive, receipt, expected_archive_sha256, expected_receipt_sha256, scope, original_items):
    if (len(original_items) != 3 or len({x["item_code"] for x in original_items}) != 3
            or any(set(x) != {"item_code", "stock_uom"} or not all(isinstance(v, str) and v for v in x.values()) for x in original_items)):
        raise ValueError("ORIGINAL_THREE_ITEM_BASES_REQUIRED")
    with private_file(archive, LIMIT) as source, private_file(receipt, 65536) as audit:
        return _read_snapshot(source, audit.read(65537), expected_archive_sha256, expected_receipt_sha256, scope, original_items)


def _read_snapshot(archive, raw_receipt, expected_archive_sha256, expected_receipt_sha256, scope, original_items):
    info = os.fstat(archive.fileno())
    if hashlib.sha256(raw_receipt).hexdigest() != expected_receipt_sha256:
        raise ValueError("APPROVED_NATIVE_JOB_RECEIPT_MISMATCH")
    job = json.loads(raw_receipt)
    # These statements must come from the separately reviewed native-job audit.
    # An unsigned/self-authored declaration is never promoted by this module.
    if (job.get("kind") != "NATIVE_BACKUP_JOB_AUDIT" or job.get("scope") != scope
            or job.get("items") != [x["item_code"] for x in original_items]
            or job.get("item_bases") != original_items
            or job.get("archive_sha256") != expected_archive_sha256
            or job.get("status") != "COMPLETED" or job.get("engine") != "MARIADB_INNODB"
            or job.get("single_transaction") is not True or job.get("ddl_excluded") is not True
            or job.get("nontransactional_tables") != [] or job.get("all_tables_complete") is not True
            or not re.fullmatch(r"[a-f0-9]{64}", job.get("producer_source_sha256", ""))
            or not isinstance(job.get("snapshot_id"), str) or not job["snapshot_id"]
            or type(job.get("started_at_epoch")) not in (int, float)
            or type(job.get("finished_at_epoch")) not in (int, float)
            or not math.isfinite(job["started_at_epoch"]) or not math.isfinite(job["finished_at_epoch"])
            or job["started_at_epoch"] > job["finished_at_epoch"]):
        raise ValueError("NATIVE_BACKUP_CONSISTENCY_NOT_ATTESTED")
    archive_hash = hashlib.sha256()
    for chunk in iter(lambda: archive.read(65536), b""):
        archive_hash.update(chunk)
    if archive_hash.hexdigest() != expected_archive_sha256:
        raise ValueError("BACKUP_RAW_HASH_MISMATCH")
    schemas, counts, hashes = {}, {}, {}
    selected = {"user": [], "roles": [], "user_permissions": [], "installed_apps": [], "items": []}
    item_bases = {x["item_code"]: x["stock_uom"] for x in original_items}
    needed = CONFIG_TABLES | HISTORY_TABLES
    archive.seek(0)
    with io.TextIOWrapper(gzip.GzipFile(fileobj=archive, mode="rb"), encoding="utf-8", errors="strict", newline="") as stream:
        for statement in statements(stream):
            if re.match(r"SET\b", statement, re.I) and re.search(r"\bNO_BACKSLASH_ESCAPES\b", statement, re.I):
                raise ValueError("DUMP_SQL_MODE_UNSUPPORTED")
            create = re.match(r"CREATE TABLE `([^`]+)`\s*\(", statement, re.I)
            if create:
                table = create[1]
                if not re.search(r"\bENGINE\s*=\s*InnoDB\b", statement, re.I):
                    raise ValueError("NONTRANSACTIONAL_OR_UNKNOWN_TABLE_ENGINE")
                if table in needed:
                    if table in schemas:
                        raise ValueError("DUPLICATE_TABLE_SCHEMA")
                    columns = re.findall(r"^\s*`([^`]+)`\s+", statement, re.M)
                    if not columns or len(columns) != len(set(columns)):
                        raise ValueError("TABLE_SCHEMA_UNSUPPORTED")
                    schemas[table], counts[table], hashes[table] = columns, 0, hashlib.sha256()
                continue
            insert = re.match(r"INSERT INTO `([^`]+)`\s*(?:\(([^)]*)\))?\s+VALUES\s*(.*)\Z", statement, re.I | re.S)
            if insert:
                table = insert[1]
                if table not in needed:
                    continue
                if table not in schemas:
                    raise ValueError("INSERT_WITHOUT_SCHEMA")
                columns = re.findall(r"`([^`]+)`", insert[2]) if insert[2] else schemas[table]
                if columns != schemas[table]:
                    raise ValueError("PARTIAL_OR_REORDERED_INSERT_UNSUPPORTED")
                for values in tuples(insert[3]):
                    if len(values) != len(columns):
                        raise ValueError("ROW_WIDTH_MISMATCH")
                    row = dict(zip(columns, values))
                    counts[table] += 1
                    hashes[table].update(canonical(values) + b"\n")
                    if table == "tabUser" and row.get("name") == scope["user"]:
                        selected["user"].append({k: row.get(k) for k in ("name", "enabled", "user_type", "modified", "role_profile_name")})
                    elif table == "tabHas Role" and row.get("parenttype") == "User" and row.get("parent") == scope["user"]:
                        selected["roles"].append(row.get("role"))
                    elif table == "tabUser Permission" and row.get("user") == scope["user"]:
                        selected["user_permissions"].append({k: row.get(k) for k in ("allow", "for_value", "applicable_for", "is_default", "hide_descendants", "modified")})
                    elif table == "tabDefaultValue" and row.get("parent") == "__global" and row.get("defkey") == "installed_apps":
                        selected["installed_apps"].append(json.loads(row["defvalue"]))
                    elif table == "tabItem" and row.get("item_code") in item_bases:
                        if (row.get("name") != row["item_code"] or row.get("stock_uom") != item_bases[row["item_code"]]
                                or row.get("disabled") != "0" or row.get("custom_ai_clinic_tenant_id") != scope["tenant"]
                                or row.get("custom_ai_clinic_clinic_id") != scope["clinic"] or not row.get("modified")):
                            raise ValueError("SNAPSHOT_ITEM_SCOPE_OR_BASIS_MISMATCH")
                        selected["items"].append({"item_code": row["item_code"], "modified": row["modified"]})
                continue
            # Only known native dump scaffolding can surround supported inserts.
            if not (re.match(r"(?:SET |USE |DROP TABLE IF EXISTS |LOCK TABLES |UNLOCK TABLES)", statement, re.I)
                    or re.fullmatch(r"ALTER TABLE `[^`]+` (?:ENABLE|DISABLE) KEYS", statement, re.I)):
                raise ValueError("DUMP_STATEMENT_UNSUPPORTED")
    if (set(schemas) != needed or len(selected["user"]) != 1 or len(selected["installed_apps"]) != 1
            or len(selected["items"]) != 3 or {x["item_code"] for x in selected["items"]} != set(item_bases)):
        raise ValueError("SNAPSHOT_TABLE_OR_SUBJECT_COVERAGE_INCOMPLETE")
    final = os.fstat(archive.fileno())
    if (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns) != (final.st_dev, final.st_ino, final.st_size, final.st_mtime_ns):
        raise ValueError("ARCHIVE_CHANGED_DURING_READ")
    # Re-hash after parsing to reject changes even if metadata was restored.
    archive.seek(0)
    after_hash = hashlib.file_digest(archive, "sha256").hexdigest()
    if after_hash != expected_archive_sha256:
        raise ValueError("ARCHIVE_CHANGED_DURING_READ")
    return {"kind": "IMMUTABLE_NATIVE_BACKUP_PERMISSION_SLICE", "scope": scope,
            "snapshot_id": job["snapshot_id"], "archive_sha256": expected_archive_sha256,
            "approved_native_job_receipt_sha256": expected_receipt_sha256,
            "started_at_epoch": job["started_at_epoch"], "finished_at_epoch": job["finished_at_epoch"],
            "selected_configuration": selected,
            "table_commitments": {k: {"rows": counts[k], "sha256": hashes[k].hexdigest()} for k in sorted(needed)},
            "history_rows_exported": 0, "live_database_freshness_proven": False,
            "native_job_audit_requires_independent_validation": True, "history_read_authorized": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for key in ("archive", "job-receipt", "archive-sha256", "job-receipt-sha256", "manifest", "original-items-file", "out"):
        parser.add_argument("--" + key, required=True)
    args = parser.parse_args()
    from request_evidence import load
    manifest = load(args.manifest, historic=True)
    original_raw = Path(args.original_items_file).read_bytes()
    if hashlib.sha256(original_raw).hexdigest() != manifest["original_items_sha256"]:
        raise ValueError("FROZEN_ORIGINAL_ITEM_INPUT_MISMATCH")
    original = json.loads(original_raw)
    if original["scope"] != {k: v for k, v in manifest["scope"].items() if k != "user"}:
        raise ValueError("ORIGINAL_ITEM_SCOPE_MISMATCH")
    bases = [{"item_code": x["item_code"], "stock_uom": x["stock_uom"]} for x in original["items"]]
    result = read_snapshot(args.archive, args.job_receipt, args.archive_sha256, args.job_receipt_sha256, manifest["scope"], bases)
    import os
    fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(canonical(result) + b"\n")
    print(json.dumps({"state": "NATIVE_BACKUP_SLICE_WRITTEN_AUDIT_REVIEW_REQUIRED", "history_rows_exported": 0}))
