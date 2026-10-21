import { describe, expect, it } from "vitest";
import { InMemoryClinicPlatformSourceAdoptionStore } from "../adapters/construction/in-memory-clinic-platform-source-adoption-store.js";
import type { PlatformKnowledgeSourceVersion } from "../domain/platform-knowledge-source.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresClinicPlatformSourceAdoptionStore } from "./clinic-platform-source-adoption-store.js";

const SHA = "a".repeat(64);
const NOW = new Date("2026-10-21T12:00:00.000Z");

function readySource(
  overrides: Partial<PlatformKnowledgeSourceVersion> = {},
): PlatformKnowledgeSourceVersion {
  return {
    sourceId: "src-pharma-1",
    versionId: "ver-pharma-1",
    sourceKind: "PHARMACOPOEIA",
    title: "假设药典元数据（单元测试）",
    publisher: "AI Clinic OS assumed first-party unit fixture",
    versionLabel: "aci0482-assumed-v1",
    effectiveDate: "2026-01-01",
    validUntil: "2027-01-01T00:00:00.000Z",
    applicability: "假设单元测试出处元数据，不替代法定正文或剂量",
    contentSha256: SHA,
    chapter: "通则",
    pageOrParagraph: "p.1",
    sourceUrl: "https://example.invalid/docs/pharmacopoeia-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/v1",
    licenseStatus: "AUTHORIZED",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    isSyntheticTestOnly: false,
    ...overrides,
  };
}

function decideInput(
  overrides: Partial<
    Parameters<InMemoryClinicPlatformSourceAdoptionStore["decide"]>[0]
  > = {},
) {
  return {
    operationId: "op-adopt-1",
    tenantId: "ten-a",
    clinicId: "cli-a",
    actorId: "doctor-1",
    practitionerReference: "PractitionerRole/doctor-1",
    correlationId: "corr-1",
    catalogKind: "PLATFORM_PHARMACOPOEIA" as const,
    sourceId: "src-pharma-1",
    versionId: "ver-pharma-1",
    contentSha256: SHA,
    decision: "ADOPT" as const,
    expectedStatus: "PENDING" as const,
    expectedRevision: 0,
    applicability: "成人门诊参考",
    decisionNote: null,
    now: NOW,
    ...overrides,
  };
}

describe("InMemoryClinicPlatformSourceAdoptionStore", () => {
  it("CAS/ABA, idempotent replay, payload/actor conflict, revoke replay not usable", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);

    const first = await store.decide(decideInput());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.replayed).toBe(false);
    expect(first.currentDecision.status).toBe("ADOPTED");
    expect(first.currentDecision.revision).toBe(1);
    expect(first.currentDecision.clinicalSuggestionsEnabled).toBe(false);
    expect(first.currentDecision.effectiveForClinic).toBe(true);

    const casConflict = await store.decide(
      decideInput({
        operationId: "op-adopt-2",
        expectedStatus: "PENDING",
        expectedRevision: 0,
      }),
    );
    expect(casConflict).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
    });

    const replay = await store.decide(decideInput());
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.replayed).toBe(true);
    expect(replay.decisionReceipt.toStatus).toBe("ADOPTED");
    expect(replay.currentDecision.status).toBe("ADOPTED");

    const payloadConflict = await store.decide(
      decideInput({ applicability: "不同适用范围" }),
    );
    expect(payloadConflict).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_OPERATION_CONFLICT",
    });

    const actorConflict = await store.decide(
      decideInput({ actorId: "doctor-other" }),
    );
    expect(actorConflict).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_OPERATION_CONFLICT",
    });

    const revoked = await store.decide(
      decideInput({
        operationId: "op-revoke-1",
        decision: "REVOKE",
        expectedStatus: "ADOPTED",
        expectedRevision: 1,
        applicability: "撤回纳入",
      }),
    );
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.currentDecision.status).toBe("REVOKED");

    const oldAdoptReplay = await store.decide(decideInput());
    expect(oldAdoptReplay.ok).toBe(true);
    if (!oldAdoptReplay.ok) return;
    expect(oldAdoptReplay.replayed).toBe(true);
    expect(oldAdoptReplay.decisionReceipt.toStatus).toBe("ADOPTED");
    expect(oldAdoptReplay.currentDecision.status).toBe("REVOKED");
    expect(oldAdoptReplay.currentDecision.effectiveForClinic).toBe(false);
  });

  it("rejects ADOPT when platform expired; REJECT still proceeds; audit rollback", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([
      readySource({ validUntil: "2026-01-01T00:00:00.000Z" }),
    ]);
    const denied = await store.decide(decideInput());
    expect(denied).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
    });

    const rejected = await store.decide(
      decideInput({
        operationId: "op-reject-1",
        decision: "REJECT",
        applicability: "平台已失效仍可拒绝",
      }),
    );
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.currentDecision.status).toBe("REJECTED");
    expect(rejected.currentDecision.effectiveForClinic).toBe(false);

    const failing = new InMemoryClinicPlatformSourceAdoptionStore();
    failing.seedPlatformSources([readySource()]);
    failing.setAuditFailure(true);
    await expect(
      failing.decide(decideInput({ operationId: "op-audit-fail" })),
    ).rejects.toThrow(/AUDIT_WRITE_FAILED/);
    // Disarm write-fault only after rejection; list still requires read audit.
    failing.setAuditFailure(false);
    const listed = await failing.listAdoptions({
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      correlationId: "corr-list",
      now: NOW,
    });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.adoptions).toHaveLength(0);
  });

  it("handles concurrent first adoption with serialized critical section", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    let release!: () => void;
    store.holdFirstCriticalSection = new Promise<void>((resolve) => {
      release = resolve;
    });
    const firstPromise = store.decide(decideInput({ operationId: "op-c1" }));
    await Promise.resolve();
    store.holdFirstCriticalSection = null;
    const secondPromise = store.decide(
      decideInput({
        operationId: "op-c2",
        expectedStatus: "PENDING",
        expectedRevision: 0,
      }),
    );
    release();
    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    const outcomes = [first, second];
    expect(outcomes.filter((item) => item.ok).length).toBe(1);
    expect(
      outcomes.some(
        (item) =>
          !item.ok && item.code === "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
      ),
    ).toBe(true);
  });

  it("returns OUTCOME_UNKNOWN without mutating", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    store.setCommitUnknown(true);
    const result = await store.decide(decideInput());
    expect(result).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
    });
  });

  it("after ADOPT then platform expiry, old ADOPT replay is not currently usable", async () => {
    const store = new InMemoryClinicPlatformSourceAdoptionStore();
    store.seedPlatformSources([readySource()]);
    const adopted = await store.decide(decideInput());
    expect(adopted.ok).toBe(true);
    store.seedPlatformSources([
      readySource({ validUntil: "2026-01-01T00:00:00.000Z" }),
    ]);
    const replay = await store.decide(decideInput());
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.replayed).toBe(true);
    expect(replay.decisionReceipt.toStatus).toBe("ADOPTED");
    expect(replay.currentDecision.status).toBe("ADOPTED");
    expect(replay.currentDecision.effectiveForClinic).toBe(false);
    expect(replay.currentDecision.clinicalSuggestionsEnabled).toBe(false);
  });
});

describe("PostgresClinicPlatformSourceAdoptionStore unit seams", () => {
  it("maps unknown commit to typed OUTCOME_UNKNOWN", async () => {
    const database: TransactionalSqlExecutor = {
      query: async () => ({ rows: [] }),
      transaction: async () => {
        throw new SqlTransactionCommitUnknownError("lost commit ack");
      },
    };
    const store = new PostgresClinicPlatformSourceAdoptionStore(database);
    const result = await store.decide(decideInput());
    expect(result).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
    });
  });

  it("fails closed when adoption relation missing", async () => {
    const executor: SqlExecutor = {
      query: async () => {
        const error = Object.assign(
          new Error(
            'relation "clinic_platform_source_adoption" does not exist',
          ),
          {
            code: "42P01",
          },
        );
        throw error;
      },
    };
    const database: TransactionalSqlExecutor = {
      query: executor.query,
      transaction: async (work) => work(executor),
    };
    const store = new PostgresClinicPlatformSourceAdoptionStore(database);
    const result = await store.listAdoptions({
      tenantId: "ten-a",
      clinicId: "cli-a",
      actorId: "doctor-1",
      correlationId: "corr-1",
    });
    expect(result).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
    });
  });

  it("allows REJECT when platform catalog relation missing; still denies ADOPT", async () => {
    const executor: SqlExecutor = {
      query: async <Row>(text: string) => {
        if (text.includes("pg_advisory_xact_lock")) {
          return { rows: [] as Row[] };
        }
        if (
          text.includes(
            "FROM clinic_platform_source_adoption_operation_receipt",
          )
        ) {
          return { rows: [] as Row[] };
        }
        if (
          text.includes("FROM clinic_platform_source_adoption") &&
          text.includes("FOR UPDATE")
        ) {
          return { rows: [] as Row[] };
        }
        if (text.includes("platform_knowledge_source_version")) {
          const error = Object.assign(
            new Error(
              'relation "platform_knowledge_source_version" does not exist',
            ),
            { code: "42P01" },
          );
          throw error;
        }
        return { rows: [] as Row[] };
      },
    };
    const database: TransactionalSqlExecutor = {
      query: executor.query,
      transaction: async (work) => work(executor),
    };
    const store = new PostgresClinicPlatformSourceAdoptionStore(database);
    const adoptDenied = await store.decide(decideInput());
    expect(adoptDenied).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
    });
    const rejected = await store.decide(
      decideInput({
        operationId: "op-reject-platform-down",
        decision: "REJECT",
        applicability: "平台目录不可用仍可拒绝",
      }),
    );
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.currentDecision.status).toBe("REJECTED");
    expect(rejected.currentDecision.effectiveForClinic).toBe(false);
  });
});
