# ACI-0118 R2 governance validators

Recorded 2026-09-07 on review branch `cursor/aci-0118-candidate-review-721f` after work-item integrity hashes were filled. These commands validate construction registration, not ASR runtime.

```
$ node .agents/scripts/check-work-items.mjs
CONSTRUCTION_WORK_ITEMS=PASS
mode=CONTROLLED_WORK_ITEMS_AND_CI
automatic_runtime=DISABLED

$ node .agents/scripts/check-handoffs.mjs
HANDOFF_CONTINUITY=PASS
tasks=9

$ node .agents/scripts/check-governance.mjs
AGENT_GOVERNANCE_CONSTRUCTION=PASS
agents=13
schemas=5
mode=CONTROLLED_WORK_ITEMS_AND_CI
automatic_runtime=DEFERRED
```

Does not prove network ASR, audio decode, HTTP authorization, or D-03.
