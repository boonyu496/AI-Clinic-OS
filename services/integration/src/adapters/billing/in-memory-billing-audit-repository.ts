import type {
  BillingAuditInput,
  BillingAuditRepository,
} from "../../ports/billing-audit-repository.js";

export class InMemoryBillingAuditRepository implements BillingAuditRepository {
  readonly records: BillingAuditInput[] = [];

  async append(input: BillingAuditInput): Promise<void> {
    this.records.push({ ...input });
  }
}

export class FailingBillingAuditRepository implements BillingAuditRepository {
  async append(): Promise<void> {
    throw new Error("billing audit unavailable");
  }
}
