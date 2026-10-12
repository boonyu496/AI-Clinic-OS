import { createHash, randomUUID } from "node:crypto";
import type {
  DiagnosisMaterialActor,
  DiagnosisMaterialOperation,
  DiagnosisMaterialDraftInput,
  DiagnosisMaterialDraft,
  DiagnosisMaterialDraftResult,
} from "../domain/diagnosis-material-draft.js";
import {
  diagnosisMaterialDraftInputSchema,
  diagnosisMaterialSource,
} from "../domain/diagnosis-material-draft.js";
import type { DiagnosisMaterialDraftRepository } from "../ports/diagnosis-material-draft-repository.js";
import {
  SqlTransactionCommitUnknownError,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { AppError } from "../errors.js";
type Row = {
  id: string;
  tenant_id: string;
  clinic_id: string;
  actor_id: string;
  actor_role: "DOCTOR" | "CLINIC_ADMIN";
  practitioner_role_reference: string | null;
  source_snapshot: typeof diagnosisMaterialSource;
  input: DiagnosisMaterialDraftInput;
  state: "DRAFT_ONLY";
  submitted_at: Date;
  fingerprint: string;
};
const scopes = (a: DiagnosisMaterialActor) => [
  a.scope.tenantId,
  a.scope.clinicId,
];
const keyHash = (o: DiagnosisMaterialOperation) =>
  createHash("sha256").update(o.key).digest("hex");
function draft(row: Row): DiagnosisMaterialDraft {
  if (row.state !== "DRAFT_ONLY")
    throw new AppError(
      503,
      "DIAGNOSIS_MATERIAL_UNAVAILABLE",
      "目录资料状态无法核实。",
    );
  return {
    id: row.id,
    scope: { tenantId: row.tenant_id, clinicId: row.clinic_id },
    actorId: row.actor_id,
    actorRole: row.actor_role,
    practitionerRoleReference: row.practitioner_role_reference,
    source: row.source_snapshot,
    input: diagnosisMaterialDraftInputSchema.parse(row.input),
    state: "DRAFT_ONLY",
    usableForFormalDiagnosis: false,
    submittedAt: row.submitted_at.toISOString(),
  };
}
export class PostgresDiagnosisMaterialDraftRepository implements DiagnosisMaterialDraftRepository {
  constructor(private readonly database: TransactionalSqlExecutor) {}
  private async audit(
    sql: SqlExecutor,
    a: DiagnosisMaterialActor,
    action: string,
    id: string | null,
    fingerprint: string | null,
  ) {
    await sql.query(
      "INSERT INTO diagnosis_material_draft_audit (tenant_id,clinic_id,id,actor_id,actor_role,action,draft_id,correlation_id,fingerprint) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [
        ...scopes(a),
        randomUUID(),
        a.id,
        a.role,
        action,
        id,
        a.correlationId,
        fingerprint,
      ],
    );
  }
  private async prior(
    sql: SqlExecutor,
    o: DiagnosisMaterialOperation,
  ): Promise<DiagnosisMaterialDraftResult | undefined> {
    const { rows } = await sql.query<Row>(
      "SELECT * FROM diagnosis_material_drafts WHERE tenant_id=$1 AND clinic_id=$2 AND operation_key_hash=$3",
      [...scopes(o), keyHash(o)],
    );
    const row = rows[0];
    if (!row) return undefined;
    if (row.actor_id !== o.id || row.fingerprint !== o.fingerprint)
      throw new AppError(
        409,
        "DIAGNOSIS_MATERIAL_KEY_CONFLICT",
        "此提交编号已用于其他内容或账户，请核对原提交。",
      );
    await this.audit(sql, o, "REPLAYED", row.id, row.fingerprint);
    return { draft: draft(row), replayed: true };
  }
  async list(a: DiagnosisMaterialActor) {
    try {
      return await this.database.transaction(async (sql) => {
        const { rows } = await sql.query<Row>(
          "SELECT * FROM diagnosis_material_drafts WHERE tenant_id=$1 AND clinic_id=$2 AND actor_id=$3 AND source_sha256=$4 ORDER BY submitted_at DESC,id DESC LIMIT 50",
          [...scopes(a), a.id, diagnosisMaterialSource.sourceSha256],
        );
        await this.audit(sql, a, "READ", null, null);
        return rows.map(draft);
      });
    } catch {
      throw new AppError(
        503,
        "DIAGNOSIS_MATERIAL_UNAVAILABLE",
        "资料读取或必需审计暂不可用。",
      );
    }
  }
  async findOperation(o: DiagnosisMaterialOperation) {
    try {
      return await this.database.transaction((sql) => this.prior(sql, o));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DIAGNOSIS_MATERIAL_UNAVAILABLE",
        "原资料提交读取或必需审计暂不可用。",
      );
    }
  }
  async submit(
    o: DiagnosisMaterialOperation,
    input: DiagnosisMaterialDraftInput,
  ) {
    try {
      return await this.database.transaction(async (sql) => {
        await sql.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [JSON.stringify([...scopes(o), keyHash(o)])],
        );
        const replay = await this.prior(sql, o);
        if (replay) return replay;
        const { rows } = await sql.query<Row>(
          `INSERT INTO diagnosis_material_drafts (tenant_id,clinic_id,id,actor_id,actor_role,practitioner_role_reference,source_sha256,source_snapshot,input,operation_key_hash,fingerprint) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11) RETURNING *`,
          [
            ...scopes(o),
            randomUUID(),
            o.id,
            o.role,
            o.practitionerRoleReference,
            diagnosisMaterialSource.sourceSha256,
            JSON.stringify(diagnosisMaterialSource),
            JSON.stringify(input),
            keyHash(o),
            o.fingerprint,
          ],
        );
        const created = draft(rows[0]!);
        await this.audit(sql, o, "SUBMITTED", created.id, o.fingerprint);
        return { draft: created, replayed: false };
      });
    } catch (error) {
      if (error instanceof SqlTransactionCommitUnknownError) {
        try {
          const found = await this.database.transaction((sql) =>
            this.prior(sql, o),
          );
          if (found) return found;
        } catch {
          /* No trustworthy audited recovery yet. */
        }
        throw new AppError(
          503,
          "DIAGNOSIS_MATERIAL_OUTCOME_UNKNOWN",
          "原资料提交结果待核实，请保留原编号核对。",
          true,
        );
      }
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        "DIAGNOSIS_MATERIAL_UNAVAILABLE",
        "资料提交或必需审计暂不可用，请核对原操作。",
      );
    }
  }
}
