import { describe, expect, it, vi } from "vitest";
import { PostgresPatientConfirmationAuditRepository } from "./database/patient-confirmation-audit-repository.js";
import { PostgresPatientConfirmationGate } from "./database/patient-confirmation-gate.js";
import { resolvePatientConfirmationRuntime } from "./patient-confirmation-runtime.js";

describe("resolvePatientConfirmationRuntime", () => {
  it("stays unconfigured without a database", () => {
    expect(resolvePatientConfirmationRuntime({})).toBeUndefined();
  });

  it("wires the durable gate and audit repository together", () => {
    const runtime = resolvePatientConfirmationRuntime({
      database: {
        query: vi.fn(),
        transaction: vi.fn(),
      },
    });

    expect(runtime?.patientConfirmationGate).toBeInstanceOf(
      PostgresPatientConfirmationGate,
    );
    expect(runtime?.patientConfirmationAuditRepository).toBeInstanceOf(
      PostgresPatientConfirmationAuditRepository,
    );
  });
});
