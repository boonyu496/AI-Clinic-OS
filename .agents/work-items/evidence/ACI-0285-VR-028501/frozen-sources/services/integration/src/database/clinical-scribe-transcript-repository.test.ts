import { describe, expect, it, vi } from "vitest";
import { PostgresClinicalScribeTranscriptRepository } from "./clinical-scribe-transcript-repository.js";
import type {
  SqlExecutor,
  TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import type { ScribeTranscript } from "../domain/clinical-scribe-transcript.js";

const transcript: ScribeTranscript = {
  id: "11111111-1111-4111-8111-111111111111",
  sessionId: "22222222-2222-4222-8222-222222222222",
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  version: 1,
  provider: "SYNTHETIC_TEST_ONLY",
  model: "synthetic-contract-fixture",
  modelVersion: "1",
  language: "zh-CN",
  spans: [
    {
      id: "span-1",
      startMs: 0,
      endMs: 1_500,
      originalText: "患者陈述合成测试内容。",
      revisedText: "患者陈述合成测试内容。",
      speaker: "UNKNOWN",
      speakerLabeledByClinician: false,
      asrConfidence: 0.96,
      uncertainty: "NONE",
      reviewStatus: "UNREVIEWED",
    },
  ],
  createdAt: "2026-09-07T02:00:00.000Z",
  updatedAt: "2026-09-07T02:00:00.000Z",
};

function database(
  responses: Array<{ rows: unknown[] } | Error>,
): TransactionalSqlExecutor & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn(async () => {
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response ?? { rows: [] };
  });
  return {
    query,
    async transaction<T>(work: (transaction: SqlExecutor) => Promise<T>) {
      return work({ query });
    },
  };
}

describe("PostgresClinicalScribeTranscriptRepository", () => {
  it("audits transcript ingest without storing span text in the audit insert", async () => {
    const db = database([
      { rows: [] },
      { rows: [] },
      {
        rows: [
          {
            id: transcript.id,
            tenant_id: transcript.tenantId,
            clinic_id: transcript.clinicId,
            encounter_id: transcript.encounterId,
            session_id: transcript.sessionId,
            version: 1,
            provider: transcript.provider,
            model: transcript.model,
            model_version: transcript.modelVersion,
            language: transcript.language,
            spans_json: transcript.spans,
            created_at: new Date(transcript.createdAt),
            updated_at: new Date(transcript.updatedAt),
          },
        ],
      },
    ]);
    const repository = new PostgresClinicalScribeTranscriptRepository(db);
    await repository.create({
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      encounterId: "enc-1",
      sessionId: transcript.sessionId,
      actor: { id: "doctor-1", role: "DOCTOR" },
      correlationId: "corr-1",
      idempotencyKey: "ingest-1",
      transcript,
    });
    expect(db.query.mock.calls[1]?.[0]).toContain(
      "INSERT INTO clinical_scribe_audit_event",
    );
    expect(JSON.stringify(db.query.mock.calls[1]?.[1])).not.toContain(
      "患者陈述合成测试内容",
    );
  });
});
