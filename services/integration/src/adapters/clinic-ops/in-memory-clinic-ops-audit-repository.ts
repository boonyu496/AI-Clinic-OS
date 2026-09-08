import type {
  ClinicOpsAuditInput,
  ClinicOpsAuditRepository,
} from "../../ports/clinic-ops-audit-repository.js";

export class InMemoryClinicOpsAuditRepository implements ClinicOpsAuditRepository {
  readonly records: ClinicOpsAuditInput[] = [];

  async append(input: ClinicOpsAuditInput): Promise<void> {
    this.records.push({ ...input });
  }
}

export class FailingClinicOpsAuditRepository implements ClinicOpsAuditRepository {
  async append(): Promise<void> {
    throw new Error("clinic ops audit unavailable");
  }
}
