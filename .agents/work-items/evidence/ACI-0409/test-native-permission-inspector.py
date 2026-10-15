import copy
import importlib.util
import json
import pathlib
import sys
import unittest
from urllib.parse import quote

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("inspector", pathlib.Path(__file__).with_name("native-permission-inspector.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
INPUT = {"scope": {"tenant": "test-tenant", "clinic": "test-clinic"},
         "items": [{"item_code": "test-item-" + str(i), "stock_uom": "box"} for i in range(3)],
         "subject_user": "test-inventory", "company": "test-company", "warehouse": "test-warehouse"}


def output(roles=None, permissions=None, result=True):
    return "\n==============================\n".join([
        "User has following roles: " + repr(roles or ["Stock User", "All", "Guest", "Desk User"]),
        "User has following permissions using role permission system: " + json.dumps(permissions or {"read": 1, "select": 1, "write": 0, "if_owner": {}}),
        "unselected-sensitive-data-must-not-persist",
    ]) + "\n\nOuput of has_permission: " + str(result)


class FakeReader:
    def __init__(self, mutate=None):
        self.requests = []
        self.mutate = mutate or (lambda p, q, r: None)

    @staticmethod
    def quote(value):
        return quote(value, safe="")

    def read(self, path, params, operation=None, login_body=None):
        self.requests.append({"operation": operation, "method": "POST" if login_body else "GET", "status": 200})
        response = {"status": 200, "body": {}}
        if path == "/api/method/login":
            self.password = login_body["pwd"]
        elif path == module.IDENTITY:
            response["body"] = {"message": "Administrator"}
        elif "/Item/" in path:
            item = next(x for x in INPUT["items"] if path.endswith(self.quote(x["item_code"])))
            response["body"] = {"data": {**item, "doctype": "Item", "name": item["item_code"], "disabled": 0,
                "custom_ai_clinic_tenant_id": INPUT["scope"]["tenant"], "custom_ai_clinic_clinic_id": INPUT["scope"]["clinic"],
                "item_defaults": [{"company": INPUT["company"]}], "secret": "unselected-sensitive-data-must-not-persist"}}
        elif "/Company/" in path:
            response["body"] = {"data": {"doctype": "Company", "name": INPUT["company"]}}
        elif "/Warehouse/" in path:
            response["body"] = {"data": {"doctype": "Warehouse", "name": INPUT["warehouse"], "company": INPUT["company"], "disabled": 0, "is_group": 0}}
        elif path == module.GET_VALUE:
            self.assert_user_query(params)
            response["body"] = {"message": {"name": INPUT["subject_user"], "enabled": 1, "user_type": "System User"}}
        elif path == module.HAS_PERMISSION:
            assert params == {"doctype": "Permission Inspector", "docname": "", "perm_type": "read"}
            response["body"] = {"message": {"has_permission": True}}
        elif path == module.RPC:
            assert params["method"] == "debug"
            doc = json.loads(params["docs"])
            assert doc["permission_type"] == "read" and doc["ref_doctype"] == "Item" and doc["user"] == INPUT["subject_user"]
            response["body"] = {"docs": [{**doc, "output": output()}]}
        else:
            raise AssertionError("UNEXPECTED_NATIVE_PATH")
        self.mutate(path, params, response)
        return response

    @staticmethod
    def assert_user_query(params):
        assert params["doctype"] == "User" and json.loads(params["filters"]) == {"name": INPUT["subject_user"]}
        assert json.loads(params["fieldname"]) == ["name", "enabled", "user_type"]


class InspectorTests(unittest.TestCase):
    def test_fixed_read_only_native_diagnostic(self):
        value = module.collect_native_inspector(copy.deepcopy(INPUT), "existing-password-must-not-persist", FakeReader())
        self.assertTrue(value["completed"])
        self.assertEqual(len(value["requests"]), 18)
        self.assertEqual(sum(x["method"] == "GET" for x in value["requests"]), 17)
        self.assertEqual(len(value["diagnostics"]), 3)
        self.assertTrue(all(x["native_read_result"] for x in value["diagnostics"]))
        self.assertFalse(value["merged_hook_cache_or_role_cache_freshness_proven"])
        text = json.dumps(value)
        self.assertNotIn("existing-password-must-not-persist", text)
        self.assertNotIn("unselected-sensitive-data-must-not-persist", text)

    def test_negative_native_read_is_a_retained_observation(self):
        reader = FakeReader(lambda p, q, r: r["body"]["docs"][0].update(output=output(result=False)) if p == module.RPC else None)
        value = module.collect_native_inspector(copy.deepcopy(INPUT), "password", reader)
        self.assertTrue(value["completed"])
        self.assertTrue(all(x["native_read_result"] is False for x in value["diagnostics"]))

    def test_scope_auth_and_transport_fail_closed(self):
        mutations = {
            "login-refused": lambda p, q, r: r.update(error="NATIVE_READ_REFUSED") if p.endswith("login") else None,
            "wrong-actor": lambda p, q, r: r["body"].update(message="other") if p == module.IDENTITY else None,
            "wrong-item-scope": lambda p, q, r: r["body"]["data"].update(custom_ai_clinic_tenant_id="other") if "/Item/" in p else None,
            "wrong-unit": lambda p, q, r: r["body"]["data"].update(stock_uom="tablet") if "/Item/" in p else None,
            "default-company-missing": lambda p, q, r: r["body"]["data"].update(item_defaults=[]) if "/Item/" in p else None,
            "warehouse-company-drift": lambda p, q, r: r["body"]["data"].update(company="other") if "/Warehouse/" in p else None,
            "disabled-subject": lambda p, q, r: r["body"]["message"].update(enabled=0) if p == module.GET_VALUE else None,
            "inspector-denied": lambda p, q, r: r["body"]["message"].update(has_permission=False) if p == module.HAS_PERMISSION else None,
            "RPC-refused": lambda p, q, r: r.update(error="NATIVE_READ_REFUSED") if p == module.RPC else None,
            "RPC-wrong-user": lambda p, q, r: r["body"]["docs"][0].update(user="other") if p == module.RPC else None,
            "RPC-wrong-target": lambda p, q, r: r["body"]["docs"][0].update(docname="other") if p == module.RPC else None,
            "RPC-missing-output": lambda p, q, r: r["body"]["docs"][0].pop("output") if p == module.RPC else None,
        }
        for name, mutate in mutations.items():
            with self.subTest(name=name):
                value = module.collect_native_inspector(copy.deepcopy(INPUT), "password", FakeReader(mutate))
                self.assertFalse(value["completed"])
                self.assertIn("error", value)

    def test_parser_rejects_missing_or_hostile_entries(self):
        for value in ["not a diagnostic", "x" * 200_001,
                      output().replace("['Stock User', 'All', 'Guest', 'Desk User']", "__import__('os')"),
                      output().replace('"read": 1', '"read": "yes"'),
                      output().replace('"if_owner": {}', '"if_owner": {"read": "yes"}'),
                      output().replace("Ouput of has_permission: True", "Output of has_permission: True")]:
            with self.subTest(value_length=len(value)):
                with self.assertRaises(ValueError):
                    module.extract_minimal_debug(value)

    def test_input_subject_and_scope_guards(self):
        for subject in ["Administrator", "Guest", ""]:
            data = copy.deepcopy(INPUT)
            data["subject_user"] = subject
            with self.assertRaises(ValueError):
                module.collect_native_inspector(data, "password", FakeReader())
        data = copy.deepcopy(INPUT)
        data["items"].append(data["items"][0])
        with self.assertRaises(ValueError):
            module.collect_native_inspector(data, "password", FakeReader())


if __name__ == "__main__":
    unittest.main()
