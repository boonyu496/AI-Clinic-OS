"""Offline, source-bound packaging candidates. Never creates a business record."""
import argparse
import copy
import hashlib
import html
import json
import re
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

CONTENT = r"片|粒|支|袋"
NUMBER = r"(?:0|[1-9]\d*)(?:\.\d+)?"


def raw_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def extract(specification, purchase_unit, outer_count=None):
    """Quantities describe packaging evidence, not dosage or approved conversion."""
    text = specification.replace("×", "*").replace("x", "*").replace("X", "*").replace("：", ":")
    text = re.sub(r"\s+", "", text)
    result = {"status": "UNRESOLVED", "purchaseUnit": purchase_unit,
              "contentUnit": None, "contentCount": None, "volumeMlPerContainer": None,
              "sourceSpans": [], "assumptions": [], "reason": "PACKAGING_RELATION_NOT_EXPLICIT"}
    # Strength (mg/g/%) is never a packaging count. Volume belongs to one container.
    volume = re.match(rf"({NUMBER})(?:ml|mL)(?:[:/*]|$)", text)
    if volume and Decimal(volume[1]) > 0:
        result["volumeMlPerContainer"] = volume[1]
        result["sourceSpans"].append(volume[0])
    # A purchased ampoule/tube is one container regardless of outer carton count.
    if purchase_unit == "支":
        result.update(status="SOURCE_CONTEXT", contentUnit="支", contentCount="1",
                      reason="PURCHASE_UNIT_IS_CONTAINER")
        result["assumptions"].append("采购单位列为支；外盒支数不乘到一支上")
        return result
    if purchase_unit == "瓶" and re.search(r"ml|mL", text):
        if result["volumeMlPerContainer"] is not None:
            result.update(status="SOURCE_CONTEXT", contentUnit="瓶", contentCount="1", reason="PURCHASE_UNIT_IS_CONTAINER")
            result["assumptions"].append("容量按一瓶候选，需核产品身份/规格")
            return result
    # Fully labelled nesting, e.g. 10 tablets/board * 3 boards/box.
    nested = re.search(rf"([1-9]\d*)({CONTENT})/板\*([1-9]\d*)板/{re.escape(purchase_unit)}", text)
    if nested:
        result.update(status="SOURCE_EXPLICIT", contentUnit=nested[2],
                      contentCount=str(int(nested[1]) * int(nested[3])), reason="LABELLED_NESTED_COUNT")
        result["sourceSpans"].append(nested[0])
        return result
    # An unspecified number of bottles/tubes per carton is not implicitly one.
    if purchase_unit == "盒" and re.search(r"/(?:瓶|支)/盒", text):
        if outer_count is not None:
            if not isinstance(outer_count, str) or not re.fullmatch(r"[1-9]\d*", outer_count):
                raise ValueError("INVALID_OWNER_OUTER_COUNT")
            inner = re.search(rf"([1-9]\d*)({CONTENT})/(瓶|支)/盒", text)
            container = re.search(rf"({NUMBER})g/支/盒", text)
            if inner:
                result.update(status="SOURCE_AND_OWNER_FACT", contentUnit=inner[2],
                              contentCount=str(int(inner[1]) * int(outer_count)), reason="INNER_COUNT_AND_OWNER_OUTER_COUNT")
                result["sourceSpans"].append(inner[0])
            elif container:
                result.update(status="SOURCE_AND_OWNER_FACT", contentUnit="支", contentCount=outer_count,
                              containerContentLabel=container[1]+"g", reason="OWNER_TUBES_PER_CARTON")
                result["sourceSpans"].append(container[0])
            else:
                raise ValueError("OWNER_FACT_SOURCE_RELATION_UNSUPPORTED")
            result["ownerOuterContainerCount"] = outer_count
            return result
        result["reason"] = "INNER_CONTAINERS_PER_CARTON_MISSING"
        return result
    direct_matches = list(re.finditer(rf"([1-9]\d*)({CONTENT})/{re.escape(purchase_unit)}", text))
    if len({(m[1], m[2]) for m in direct_matches}) > 1:
        result["reason"] = "CONFLICTING_LABELLED_COUNTS"
        return result
    direct = direct_matches[0] if direct_matches else None
    if direct:
        result.update(status="SOURCE_EXPLICIT", contentUnit=direct[2], contentCount=direct[1], reason="LABELLED_DIRECT_COUNT")
        result["sourceSpans"].append(direct[0])
        return result
    # Some invoices omit /box: keep that relationship as an explicit draft assumption.
    compact = re.search(rf"([1-9]\d*)({CONTENT})\*([1-9]\d*)板(?:纸盒|$)", text)
    if compact and purchase_unit == "盒":
        result.update(status="SOURCE_CONTEXT", contentUnit=compact[2],
                      contentCount=str(int(compact[1]) * int(compact[3])), reason="COMPACT_NESTING_REQUIRES_REVIEW")
        result["sourceSpans"].append(compact[0])
        result["assumptions"].append("省略每板/每盒分隔，乘积只是待核候选")
        return result
    trailing = re.search(rf"\*([1-9]\d*)({CONTENT})(?:[（(]|$)", text)
    if trailing and purchase_unit in {"盒", "瓶"}:
        result.update(status="SOURCE_CONTEXT", contentUnit=trailing[2], contentCount=trailing[1], reason="OUTER_UNIT_FROM_PURCHASE_COLUMN")
        result["sourceSpans"].append(trailing[0])
        result["assumptions"].append("规格省略外包装单位，外层来自采购单位列")
    return result


def fraction_in_existing_stock_unit(count, stock_unit, purchase_unit, content_unit):
    if not count or not stock_unit:
        return {"status": "NOT_EVALUATED"}
    if stock_unit == content_unit:
        ratio = Fraction(1)
    elif stock_unit == purchase_unit:
        ratio = Fraction(1, int(count))
    else:
        return {"status": "UNIT_RELATION_UNRESOLVED"}
    denominator = ratio.denominator
    for divisor in (2, 5):
        while denominator % divisor == 0:
            denominator //= divisor
    return {"numerator": str(ratio.numerator), "denominator": str(ratio.denominator),
            "status": "EXACT_FINITE_DECIMAL" if denominator == 1 else "NON_TERMINATING_DECIMAL",
            "approved": False, "postingAuthorized": False}


def build(private, units, source_sha, owner_facts=None):
    owner_facts = owner_facts or {"source_sha256": source_sha, "outer_counts": {}}
    if owner_facts["source_sha256"] != source_sha:
        raise ValueError("OWNER_FACT_SOURCE_HASH_MISMATCH")
    source_ids = {r["intake_row_id"] for r in private["products"]}
    if set(owner_facts["outer_counts"]) - source_ids:
        raise ValueError("OWNER_FACT_UNKNOWN_ROW")
    items = {r["item_code"]: r for r in units["items"]}
    seen = set()
    rows = []
    for row in private["products"]:
        row_id = row["intake_row_id"]
        if row_id in seen:
            raise ValueError("DUPLICATE_SOURCE_ROW")
        seen.add(row_id)
        identity = row["original_identity"]
        outer_count = owner_facts["outer_counts"].get(row_id)
        if outer_count is not None and extract(identity["商品规格"], identity["单位"])["reason"] != "INNER_CONTAINERS_PER_CARTON_MISSING":
            raise ValueError("OWNER_FACT_CANNOT_OVERRIDE_SOURCE_COUNT")
        evidence = extract(identity["商品规格"], identity["单位"], outer_count)
        item = items.get(row["existing_erp_item_code"])
        stock_unit = item["stock_uom"] if item else None
        ratio = fraction_in_existing_stock_unit(evidence["contentCount"], stock_unit,
                                               identity["单位"], evidence["contentUnit"])
        rows.append({"intake_row_id": row_id, "product_id": row["product_id"],
                     "original_identity": copy.deepcopy(identity), "original_issues": copy.deepcopy(row["original_issues"]),
                     "classification": row["classification"], "source_rows": copy.deepcopy(row["source_rows"]),
                     "packaging_evidence_draft": evidence, "existing_stock_unit": stock_unit,
                     "existing_stock_fraction_draft": ratio,
                     "create_body_draft": copy.deepcopy(row["create_body_draft"]),
                     "mapping_body_incomplete": copy.deepcopy(row.get("mapping_body_incomplete")),
                     "kind": row["kind"], "technical_code_reused": row["existing_erp_item_code"],
                     "clinical_dispensing_unit": None, "unit_conversion_version": None,
                     "formal_confirmation": False, "submission_authorized": False})
    return {"work_item_id": "ACI-0393", "claim_status": "DRAFT", "source_sha256": source_sha,
            "products": rows, "fixed_split_product_list": False, "business_writes": 0,
            "clinical_or_release_authorized": False}


def annotate(original_page, draft):
    page = original_page.replace("<th>需要核实的内容</th>", "<th>需要核实的内容</th><th>从原规格提取的包装候选</th>")
    for row in draft["products"]:
        e = row["packaging_evidence_draft"]
        count = f'每{e["purchaseUnit"]}含{e["contentCount"]}{e["contentUnit"]}' if e["contentCount"] else "内包装与外包装关系尚不完整"
        volume = f'；单容器容量候选{e["volumeMlPerContainer"]}mL' if e["volumeMlPerContainer"] else ""
        note = "；".join(e["assumptions"])
        status = {"SOURCE_EXPLICIT": "原规格明确数量", "SOURCE_CONTEXT": "按来源上下文提取，需核实", "SOURCE_AND_OWNER_FACT": "原规格加所有者包装事实", "UNRESOLVED": "待补包装关系"}[e["status"]]
        ratio = row["existing_stock_fraction_draft"]
        precision = "；现有盒/瓶库存换算会产生循环小数，须先解决库存计量设计" if ratio["status"] == "NON_TERMINATING_DECIMAL" else ""
        cell = f'<td>{html.escape(status)}<br>{html.escape(count + volume)}<br>{html.escape(note + precision)}<br>草稿；未确认换算或临床用途</td>'
        pattern = r'(<tr><td>' + re.escape(html.escape(row["intake_row_id"])) + r'</td>.*?)(</tr>)'
        page, n = re.subn(pattern, lambda m: m[1] + cell + m[2], page, count=1, flags=re.S)
        if n != 1:
            raise ValueError("SOURCE_PAGE_ROW_BINDING_FAILED")
    notice = '<p><strong>拆零按每张已确认处方的发药数量决定，产品没有固定“拆零”开关。</strong>本页新增候选只来自原规格/采购单位，原字段问题仍须核实。用药剂量、领用数量和库存扣减分开；单容器容量不是自动决定的领用/损耗量。技术编码由工程处理。本页不提交业务操作。</p>'
    return page.replace("<h1>诊所产品与单位核对</h1>", "<h1>诊所产品与单位核对</h1>" + notice)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--uoms", required=True)
    parser.add_argument("--page", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--owner-facts")
    args = parser.parse_args()
    out = Path(args.output_dir)
    out.mkdir(parents=True, exist_ok=True)
    draft = build(json.loads(Path(args.source).read_bytes()), json.loads(Path(args.uoms).read_bytes()), raw_hash(args.source),
                  json.loads(Path(args.owner_facts).read_bytes()) if args.owner_facts else None)
    draft["uom_source_sha256"] = raw_hash(args.uoms)
    draft["page_source_sha256"] = raw_hash(args.page)
    draft["tool_source_sha256"] = raw_hash(__file__)
    draft["owner_packaging_facts_sha256"] = raw_hash(args.owner_facts) if args.owner_facts else None
    target = out / "package-evidence-private.json"
    if target.exists():
        raise ValueError("OUTPUT_EXISTS_PRESERVE_ORIGINAL")
    target.write_text(json.dumps(draft, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / "诊所产品与单位核对-包装依据.html").write_text(annotate(Path(args.page).read_text(encoding="utf-8"), draft), encoding="utf-8")
    statuses = {s: sum(r["packaging_evidence_draft"]["status"] == s for r in draft["products"]) for s in ("SOURCE_EXPLICIT", "SOURCE_CONTEXT", "SOURCE_AND_OWNER_FACT", "UNRESOLVED")}
    summary = {"rows": len(draft["products"]), "statuses": statuses,
               "existing_stock_recurring_fraction_candidates": sum(r["existing_stock_fraction_draft"]["status"] == "NON_TERMINATING_DECIMAL" for r in draft["products"]),
               "source_sha256": draft["source_sha256"], "uom_source_sha256": draft["uom_source_sha256"],
               "private_output_sha256": raw_hash(target), "business_writes": 0,
               "clinical_or_release_authorized": False}
    (out / "sanitized-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
