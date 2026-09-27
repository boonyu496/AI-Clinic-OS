from pathlib import Path
p=Path('infra/operations/pre-pilot-gates/verify-clin-core-e2e.test.mjs');s=p.read_text(encoding='utf-8').replace('SYNTHETIC_AND_CONTRACT_VERIFIED','MODEL_SELF_TEST_ONLY').replace('/CLIN_CORE_E2E_VERIFICATION=PASS/u','/CLIN_CORE_MODEL_SELF_TEST=PASS/u');p.write_text(s,encoding='utf-8')
