import { randomUUID } from "node:crypto";
import type {
  StopWriteAuditEntry,
  StopWriteAuditRepository,
} from "../../ports/stop-write-audit-repository.js";

export class InMemoryStopWriteAuditRepository implements StopWriteAuditRepository {
  public entries: StopWriteAuditEntry[] = [];
  public shouldFailOnAppend = false;

  async append(entry: StopWriteAuditEntry): Promise<void> {
    if (this.shouldFailOnAppend) {
      throw new Error("Simulated stop-write audit repository storage failure");
    }
    this.entries.push({
      ...entry,
      id: entry.id ?? randomUUID(),
    });
  }

  async list(scope: {
    tenantId: string;
    clinicId: string;
  }): Promise<readonly StopWriteAuditEntry[]> {
    return this.entries.filter(
      (e) => e.tenantId === scope.tenantId && e.clinicId === scope.clinicId,
    );
  }
}
