"""Offline source discovery only; no capability or runtime-completeness grant."""
import ast
import hashlib

TERMS = ("get_hooks", "get_server_script_map", "app_hooks", "server_script_enabled")


def index_sources(entries):
    if not isinstance(entries, list) or len(entries) > 3000:
        raise ValueError("BOUNDED_SOURCE_ENTRIES_REQUIRED")
    paths = set()
    files, candidates = [], []
    for path, raw in entries:
        if (not isinstance(path, str) or not path.startswith("apps/frappe/frappe/")
                or not path.endswith(".py") or ".." in path.split("/")
                or path in paths or not isinstance(raw, bytes) or len(raw) > 2_000_000):
            raise ValueError("SOURCE_PATH_BYTES_OR_DUPLICATE_INVALID")
        paths.add(path)
        digest = hashlib.sha256(raw).hexdigest()
        try:
            tree = ast.parse(raw)
        except (SyntaxError, ValueError):
            files.append({"path": path, "raw_sha256": digest, "parser_status": "PARSE_FAILED_NO_INFERENCE"})
            continue
        declarations = []
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            decorators = [ast.unparse(d) for d in node.decorator_list]
            white = any((isinstance(d.func if isinstance(d, ast.Call) else d, ast.Attribute)
                         and (d.func if isinstance(d, ast.Call) else d).attr == "whitelist")
                        or (isinstance(d.func if isinstance(d, ast.Call) else d, ast.Name)
                            and (d.func if isinstance(d, ast.Call) else d).id == "whitelist")
                        for d in node.decorator_list)
            if not white:
                continue
            start = min([node.lineno] + [d.lineno for d in node.decorator_list])
            sliced = b"".join(raw.splitlines(keepends=True)[start - 1:node.end_lineno])
            declaration = {"function": node.name, "start_line": start, "end_line": node.end_lineno,
                           "decorators": decorators, "raw_sha256": hashlib.sha256(sliced).hexdigest()}
            declarations.append(declaration)
            terms = [term for term in TERMS if term in ast.unparse(node)]
            if terms:
                candidates.append({"path": path, "file_raw_sha256": digest, **declaration,
                                   "matched_terms": terms,
                                   "status": "REQUIRES_MANUAL_CALL_CHAIN_REVIEW_NO_EXECUTION"})
        files.append({"path": path, "raw_sha256": digest, "parser_status": "OK",
                      "whitelisted_declarations": declarations})
    return {"operation": "BOUNDED_DEPLOYED_SOURCE_ONLY_EXPORT_DISCOVERY", "files": files,
            "candidates": candidates, "terms": list(TERMS),
            "limitations": ["Lexical direct-decorator candidates only; aliases, dynamic registration and transitive calls are not exhaustive",
                            "Source bytes are not loaded process, merged hooks, cache values or runtime API availability"],
            "runtime_HTTP_performed": False, "framework_imported": False,
            "DB_Redis_connected": False, "history_read_authorized": False}
