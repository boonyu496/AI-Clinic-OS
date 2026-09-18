# AI On-Duty Lock

- status: ACTIVE
- principal: cursor@host
- claimed_at: 2026-09-18T18:12:00+08:00
- last_activity_at: 2026-09-18T18:45:00+08:00
- current_task: ACI-0236 official NEDL/NMPA identity DRAFT ingest software slice
- allowed_paths: .agents/work-items/**; AI-ONDUTY.md; AI-HANDOFF.md; docs/06-KNOWLEDGE-ARCHITECTURE.md; docs/README.md; docs/implementation_plan.md; docs/adr/ADR-INDEX.md; docs/adr/ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md; docs/governance/NEXT-TASK-ROADMAP.md; tools/knowledge-ingestion/**; services/integration/src/domain/**; services/integration/src/ports/**; services/integration/src/adapters/construction/**; services/integration/src/database/**; services/integration/migrations/**
- initial_sha: 4ded989b054b60a1cc73e2c2847ee878437933e2
- takeover_note: Lock was FREE. Owner selected official NEDL identity DRAFT ingest (ACI-0236). Isolated branch candidate/knowledge-phase2-wp21-official. Not TCM countersign, not 794-row git dump, not PRODUCTION-READY.
- result_pointer: .agents/work-items/agent-outputs/ACI-0236.json
- remaining_risks: Real Postgres persist UNVERIFIED without TEST_DATABASE_URL; 794-row fill and clinic-doctor review not in this slice; implementer must not self-accept.
- next_action: freeze exact SHA then independent review by non-cursor@host
- next_claimable_task: ACI-0236 independent review
