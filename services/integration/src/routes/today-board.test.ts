import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FailingTodayTaskBoardAuditRepository,
  InMemoryTodayTaskBoardAuditRepository,
} from "../adapters/today-board/in-memory-today-task-board-audit-repository.js";
import {
  InMemoryTodayTaskBoardProvider,
  InMemoryTodayTaskProjectionRepository,
} from "../adapters/today-board/in-memory-today-task-board.js";
import { UnconfiguredTodayTaskBoardProvider } from "../adapters/construction/unconfigured-today-task-board-provider.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { projectTodayTask } from "../domain/today-task-board.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const headers = {
  "x-tenant-id": "tenant-a",
  "x-clinic-id": "clinic-a",
  "x-correlation-id": "today-board-1",
};

interface BoardResponseBody {
  data: {
    board: {
      sourceOfTruth: string;
      counts: {
        waitingIntake: number;
        noteUnsigned: number;
        rxUnsigned: number;
        chargePending: number;
        dispensePending: number;
        exception: number;
      };
      reconciliationHealth?: {
        status: string;
        isBalanced: boolean;
        varianceMinor?: number;
        netCashDrawerMinor?: number;
        postedChargeCount?: number;
      };
    };
  };
}

function doctorPrincipal(
  overrides: Partial<AuthenticatedPrincipal> = {},
): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "doctor-1",
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
    ...overrides,
  };
}

function nursePrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "nurse-1",
    roleAssignments: [{ role: "NURSE", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function adminPrincipal(): AuthenticatedPrincipal {
  const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
  return {
    id: "admin-1",
    roleAssignments: [{ role: "CLINIC_ADMIN", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [],
  };
}

function aiPrincipal(): AuthenticatedPrincipal {
  return {
    id: "ai-1",
    roleAssignments: [],
    clinicMemberships: [],
    clinicalQualifications: [],
  };
}

function resolverOf(principal: AuthenticatedPrincipal): PrincipalResolver {
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function memoryApp(
  principal: AuthenticatedPrincipal = doctorPrincipal(),
  reconciliationGateway?: {
    getReconciliationSummary: () => Promise<{
      varianceMinor: number;
      postedChargeCount: number;
      netCashDrawerMinor: number;
    }>;
  },
) {
  const repository = new InMemoryTodayTaskProjectionRepository();
  const audit = new InMemoryTodayTaskBoardAuditRepository();
  repository.seed(
    projectTodayTask({
      id: "task-note",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "NOTE_UNSIGNED",
      sourceKind: "NOTE",
      sourceId: "note-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      status: "OPEN",
      openedAt: "2026-09-08T01:00:00.000Z",
    }),
  );
  repository.seed(
    projectTodayTask({
      id: "task-rx",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "RX_UNSIGNED",
      sourceKind: "PRESCRIPTION",
      sourceId: "rx-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      status: "OPEN",
      openedAt: "2026-09-08T01:05:00.000Z",
    }),
  );
  repository.seed(
    projectTodayTask({
      id: "task-charge",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "CHARGE_PENDING",
      sourceKind: "CHARGE",
      sourceId: "chg-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      status: "OPEN",
      openedAt: "2026-09-08T01:10:00.000Z",
    }),
  );
  repository.seed(
    projectTodayTask({
      id: "task-dispense",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "DISPENSE_PENDING",
      sourceKind: "DISPENSE",
      sourceId: "disp-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      status: "OPEN",
      openedAt: "2026-09-08T01:15:00.000Z",
    }),
  );
  repository.seed(
    projectTodayTask({
      id: "task-ex",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "EXCEPTION",
      sourceKind: "PRINT",
      sourceId: "print-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      exceptionCode: "PRINT_FAILED",
      status: "OPEN",
      openedAt: "2026-09-08T01:20:00.000Z",
    }),
  );
  repository.seed(
    projectTodayTask({
      id: "task-closed",
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      kind: "WAITING_INTAKE",
      sourceKind: "ENCOUNTER",
      sourceId: "enc-closed",
      encounterId: "enc-closed",
      patientId: "pat-2",
      status: "CLOSED",
      openedAt: "2026-09-08T00:00:00.000Z",
      closedAt: "2026-09-08T00:30:00.000Z",
    }),
  );
  const gateway = reconciliationGateway ?? {
    getReconciliationSummary: vi.fn().mockResolvedValue({
      varianceMinor: 0,
      postedChargeCount: 0,
      netCashDrawerMinor: 0,
    }),
  };
  const app = buildApp({
    principalResolver: resolverOf(principal),
    todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
      repository,
      undefined,
      undefined,
      gateway,
    ),
    todayTaskBoardAuditRepository: audit,
  });
  apps.push(app);
  return { app, audit, repository, gateway };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("today board routes", () => {
  it("aggregates open waiting, unsigned, charge, dispense and exception refs", async () => {
    const { app, audit } = memoryApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      data: {
        board: {
          sourceOfTruth: string;
          counts: Record<string, number>;
          buckets: { exceptions: Array<{ exceptionCode: string }> };
        };
      };
    };
    expect(body.data.board.sourceOfTruth).toBe(
      "PROJECTION_NOT_SYSTEM_OF_RECORD",
    );
    expect(body.data.board.counts).toEqual({
      waitingIntake: 0,
      noteUnsigned: 1,
      rxUnsigned: 1,
      chargePending: 1,
      dispensePending: 1,
      followUp: 0,
      exceptions: 1,
    });
    expect(body.data.board.buckets.exceptions[0]?.exceptionCode).toBe(
      "PRINT_FAILED",
    );
    expect(JSON.stringify(body)).not.toMatch(/主诉|amountMinor|阿莫西林/);
    expect(audit.records.map((record) => record.outcome)).toEqual([
      "ATTEMPTED",
      "ATTEMPTED",
      "SUCCEEDED",
      "SUCCEEDED",
    ]);
    expect(audit.records.map((record) => record.action)).toEqual([
      "TODAY_BOARD_READ",
      "BILLING_DAILY_SUMMARY_READ",
      "BILLING_DAILY_SUMMARY_READ",
      "TODAY_BOARD_READ",
    ]);
    expect(JSON.stringify(audit.records)).not.toMatch(/主诉|amountMinor/);
  });

  it("lets a nurse and clinic admin read the board", async () => {
    for (const principal of [nursePrincipal(), adminPrincipal()]) {
      const { app } = memoryApp(principal);
      const response = await app.inject({
        method: "GET",
        url: "/v1/ops/today-board?date=2026-09-08",
        headers,
      });
      expect(response.statusCode).toBe(200);
    }
  });

  it("rejects AI and fails closed when the board or audit is unconfigured", async () => {
    const aiApp = memoryApp(aiPrincipal()).app;
    const aiResponse = await aiApp.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(aiResponse.statusCode).toBe(403);
    expect(aiResponse.json()).toMatchObject({
      error: { code: "TODAY_BOARD_ACCESS_FORBIDDEN" },
    });

    const unconfigured = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new UnconfiguredTodayTaskBoardProvider(),
      todayTaskBoardAuditRepository:
        new InMemoryTodayTaskBoardAuditRepository(),
    });
    apps.push(unconfigured);
    const missing = await unconfigured.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(missing.statusCode).toBe(503);
    expect(missing.json()).toMatchObject({
      error: { code: "TODAY_BOARD_UNCONFIGURED" },
    });
    expect(JSON.stringify(missing.json().error)).not.toContain("enc-1");

    const failingAudit = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        new InMemoryTodayTaskProjectionRepository(),
      ),
      todayTaskBoardAuditRepository: new FailingTodayTaskBoardAuditRepository(),
    });
    apps.push(failingAudit);
    const audited = await failingAudit.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(audited.statusCode).toBe(503);
    expect(audited.json()).toMatchObject({
      error: { code: "TODAY_BOARD_AUDIT_FAILED" },
    });
    expect(audited.json().data).toBeUndefined();
  });

  it("overlays requested follow-up tasks without failing the board when overlay throws", async () => {
    const repository = new InMemoryTodayTaskProjectionRepository();
    const audit = new InMemoryTodayTaskBoardAuditRepository();
    repository.seed(
      projectTodayTask({
        id: "task-note",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-08",
        kind: "NOTE_UNSIGNED",
        sourceKind: "NOTE",
        sourceId: "note-1",
        encounterId: "enc-1",
        patientId: "pat-1",
        status: "OPEN",
        openedAt: "2026-09-08T01:00:00.000Z",
      }),
    );
    const overlay = vi
      .fn()
      .mockResolvedValueOnce([
        projectTodayTask({
          id: "follow-up-1",
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          businessDate: "2026-09-08",
          kind: "FOLLOW_UP",
          sourceKind: "FOLLOW_UP_TASK",
          sourceId: "follow-up-1",
          encounterId: "enc-1",
          patientId: "pat-1",
          status: "OPEN",
          openedAt: "2026-09-08T02:00:00.000Z",
        }),
      ])
      .mockRejectedValueOnce(new Error("gateway down"));
    const overlayApp = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        repository,
        () => new Date("2026-09-08T01:00:00.000Z"),
        overlay,
      ),
      todayTaskBoardAuditRepository: audit,
    });
    apps.push(overlayApp);

    const success = await overlayApp.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(success.statusCode).toBe(200);
    const successBody = success.json() as {
      data: { board: { counts: Record<string, number> } };
    };
    expect(successBody.data.board.counts.followUp).toBe(1);
    expect(JSON.stringify(success.json())).not.toMatch(/合成患者|主诉/);

    const degraded = await overlayApp.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(degraded.statusCode).toBe(200);
    const degradedBody = degraded.json() as {
      data: { board: { counts: Record<string, number> } };
    };
    expect(degradedBody.data.board.counts.followUp).toBe(0);
    expect(degradedBody.data.board.counts.noteUnsigned).toBe(1);
  });

  it("carries prior-day open visit work onto the requested board date", async () => {
    const repository = new InMemoryTodayTaskProjectionRepository();
    const audit = new InMemoryTodayTaskBoardAuditRepository();
    repository.seed(
      projectTodayTask({
        id: "task-prior-intake",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-21",
        kind: "WAITING_INTAKE",
        sourceKind: "ENCOUNTER",
        sourceId: "enc-prior",
        encounterId: "enc-prior",
        patientId: "pat-prior",
        status: "OPEN",
        openedAt: "2026-09-21T08:00:00.000Z",
      }),
    );
    repository.seed(
      projectTodayTask({
        id: "task-prior-follow",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-21",
        kind: "FOLLOW_UP",
        sourceKind: "FOLLOW_UP_TASK",
        sourceId: "follow-old",
        encounterId: "enc-prior",
        patientId: "pat-prior",
        status: "OPEN",
        openedAt: "2026-09-21T09:00:00.000Z",
      }),
    );
    repository.seed(
      projectTodayTask({
        id: "task-closed-prior",
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        businessDate: "2026-09-21",
        kind: "WAITING_INTAKE",
        sourceKind: "ENCOUNTER",
        sourceId: "enc-closed-prior",
        encounterId: "enc-closed-prior",
        patientId: "pat-closed",
        status: "CLOSED",
        openedAt: "2026-09-21T01:00:00.000Z",
        closedAt: "2026-09-21T02:00:00.000Z",
      }),
    );
    const gateway = {
      getReconciliationSummary: vi.fn().mockResolvedValue({
        varianceMinor: 0,
        postedChargeCount: 0,
        netCashDrawerMinor: 0,
      }),
    };
    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        repository,
        undefined,
        undefined,
        gateway,
      ),
      todayTaskBoardAuditRepository: audit,
    });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-22",
      headers,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      data: {
        board: {
          counts: Record<string, number>;
          buckets: { waitingIntake: Array<{ encounterId: string }> };
        };
      };
    };
    expect(body.data.board.counts).toEqual({
      waitingIntake: 1,
      noteUnsigned: 0,
      rxUnsigned: 0,
      chargePending: 0,
      dispensePending: 0,
      followUp: 0,
      exceptions: 0,
    });
    expect(body.data.board.buckets.waitingIntake[0]?.encounterId).toBe(
      "enc-prior",
    );
    expect(JSON.stringify(body)).not.toMatch(/主诉|amountMinor|阿莫西林/);
  });

  it("rejects malformed dates before reading projections", async () => {
    const { app, audit } = memoryApp();
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=not-a-date",
      headers,
    });
    expect(response.statusCode).toBe(400);
    expect(audit.records).toEqual([]);
  });

  it("returns reconciliationHealth on today board and exposes /v1/ops/today-board/reconciliation", async () => {
    const repository = new InMemoryTodayTaskProjectionRepository();
    const audit = new InMemoryTodayTaskBoardAuditRepository();
    const reconciliationGateway = {
      getReconciliationSummary: vi.fn().mockResolvedValue({
        varianceMinor: 0,
        postedChargeCount: 4,
        netCashDrawerMinor: 12000,
      }),
    };
    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        repository,
        () => new Date("2026-09-08T01:00:00.000Z"),
        undefined,
        reconciliationGateway,
      ),
      todayTaskBoardAuditRepository: audit,
    });
    apps.push(app);

    const boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(boardRes.statusCode).toBe(200);
    const boardBody = boardRes.json() as {
      data: {
        board: {
          reconciliationHealth?: {
            isBalanced: boolean;
            varianceMinor: number;
            postedChargeCount: number;
            netCashDrawerMinor: number;
            unresolvedExceptionCount: number;
          };
        };
      };
    };
    expect(boardBody.data.board.reconciliationHealth).toEqual({
      businessDate: "2026-09-08",
      status: "BALANCED",
      isBalanced: true,
      unresolvedExceptionCount: 0,
    });
    expect(JSON.stringify(boardBody)).not.toMatch(
      /varianceMinor|netCashDrawerMinor|postedChargeCount/,
    );
    expect(
      audit.records.some(
        (record) =>
          record.action === "BILLING_DAILY_SUMMARY_READ" &&
          record.outcome === "SUCCEEDED",
      ),
    ).toBe(true);

    const reconRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(reconRes.statusCode).toBe(200);
    const reconBody = reconRes.json() as {
      data: {
        reconciliationHealth: {
          isBalanced: boolean;
          varianceMinor: number;
        };
      };
    };
    expect(reconBody.data.reconciliationHealth.isBalanced).toBe(true);
    expect(reconBody.data.reconciliationHealth.varianceMinor).toBe(0);
    expect(reconBody.data.reconciliationHealth).toMatchObject({
      netCashDrawerMinor: 12000,
      postedChargeCount: 4,
    });
  });

  it("injects RECONCILIATION_FAILED exception into today board on reconciliation imbalance", async () => {
    const repository = new InMemoryTodayTaskProjectionRepository();
    const audit = new InMemoryTodayTaskBoardAuditRepository();
    const reconciliationGateway = {
      getReconciliationSummary: vi.fn().mockResolvedValue({
        varianceMinor: 4500,
        postedChargeCount: 3,
        netCashDrawerMinor: 9500,
      }),
    };
    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        repository,
        () => new Date("2026-09-08T01:00:00.000Z"),
        undefined,
        reconciliationGateway,
      ),
      todayTaskBoardAuditRepository: audit,
    });
    apps.push(app);

    const boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(boardRes.statusCode).toBe(200);
    const boardBody = boardRes.json() as {
      data: {
        board: {
          counts: { exceptions: number };
          buckets: { exceptions: Array<{ exceptionCode?: string }> };
          reconciliationHealth?: { isBalanced: boolean; varianceMinor: number };
        };
      };
    };
    expect(boardBody.data.board.counts.exceptions).toBe(1);
    expect(boardBody.data.board.buckets.exceptions[0]?.exceptionCode).toBe(
      "RECONCILIATION_FAILED",
    );
    expect(boardBody.data.board.reconciliationHealth?.isBalanced).toBe(false);
    expect(
      boardBody.data.board.reconciliationHealth?.varianceMinor,
    ).toBeUndefined();
    expect(JSON.stringify(boardBody)).not.toMatch(
      /4500|9500|varianceMinor|netCashDrawerMinor/,
    );
  });

  it("enforces RBAC and audit fail-closed on /v1/ops/today-board/reconciliation", async () => {
    // 1. AI principal is rejected (403) before provider
    const aiApp = memoryApp(aiPrincipal()).app;
    const aiResponse = await aiApp.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(aiResponse.statusCode).toBe(403);
    expect(aiResponse.json()).toMatchObject({
      error: { code: "TODAY_BOARD_ACCESS_FORBIDDEN" },
    });

    // 2. Cross-clinic principal is rejected (403) before provider
    const crossClinicApp = memoryApp(
      doctorPrincipal({
        roleAssignments: [
          {
            role: "DOCTOR",
            tenantId: "tenant-other",
            clinicId: "clinic-other",
            active: true,
          },
        ],
        clinicMemberships: [
          { tenantId: "tenant-other", clinicId: "clinic-other", active: true },
        ],
      }),
    ).app;
    const crossClinicRes = await crossClinicApp.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(crossClinicRes.statusCode).toBe(403);
    expect(crossClinicRes.json()).toMatchObject({
      error: { code: "TODAY_BOARD_ACCESS_FORBIDDEN" },
    });

    // 3. Nurse is forbidden from dedicated financial reconciliation endpoint and provider is NOT called
    const nurseSetup = memoryApp(nursePrincipal());
    const nurseReconRes = await nurseSetup.app.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(nurseReconRes.statusCode).toBe(403);
    expect(nurseReconRes.json()).toMatchObject({
      error: { code: "TODAY_BOARD_ACCESS_FORBIDDEN" },
    });
    expect(nurseSetup.gateway.getReconciliationSummary).not.toHaveBeenCalled();

    // 4. Nurse CAN read general today board; provider is NOT called and reconciliationHealth is undefined
    const nurseBoardRes = await nurseSetup.app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(nurseBoardRes.statusCode).toBe(200);
    const nurseBoard = (nurseBoardRes.json() as BoardResponseBody).data.board;
    expect(nurseBoard.reconciliationHealth).toBeUndefined();
    expect(nurseSetup.gateway.getReconciliationSummary).not.toHaveBeenCalled();

    // 5. Doctor can read dedicated financial reconciliation endpoint, audits BILLING_DAILY_SUMMARY_READ SUCCEEDED
    const doctorSetup = memoryApp(doctorPrincipal());
    const doctorReconRes = await doctorSetup.app.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(doctorReconRes.statusCode).toBe(200);
    expect(doctorSetup.gateway.getReconciliationSummary).toHaveBeenCalledTimes(
      1,
    );
    expect(
      doctorSetup.audit.records.some(
        (r) =>
          r.action === "BILLING_DAILY_SUMMARY_READ" &&
          r.outcome === "SUCCEEDED",
      ),
    ).toBe(true);

    // 6. Admin can read dedicated financial reconciliation endpoint, audits BILLING_DAILY_SUMMARY_READ SUCCEEDED
    const adminSetup = memoryApp(adminPrincipal());
    const adminReconRes = await adminSetup.app.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(adminReconRes.statusCode).toBe(200);
    expect(
      adminSetup.audit.records.some(
        (r) =>
          r.action === "BILLING_DAILY_SUMMARY_READ" &&
          r.outcome === "SUCCEEDED",
      ),
    ).toBe(true);

    // 7. Gateway failure returns 503, audits BILLING_DAILY_SUMMARY_READ FAILED (never SUCCEEDED)
    const failingGatewayAudit = new InMemoryTodayTaskBoardAuditRepository();
    const failingGateway = {
      getReconciliationSummary: vi
        .fn()
        .mockRejectedValue(new Error("Gateway down")),
    };
    const failingGatewayApp = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        new InMemoryTodayTaskProjectionRepository(),
        () => new Date("2026-09-08T01:00:00.000Z"),
        undefined,
        failingGateway,
      ),
      todayTaskBoardAuditRepository: failingGatewayAudit,
    });
    apps.push(failingGatewayApp);
    const missingReconRes = await failingGatewayApp.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(missingReconRes.statusCode).toBe(503);
    expect(missingReconRes.json()).toMatchObject({
      error: { code: "TODAY_BOARD_RECONCILIATION_UNAVAILABLE" },
    });
    expect(
      failingGatewayAudit.records.some(
        (r) =>
          r.action === "BILLING_DAILY_SUMMARY_READ" && r.outcome === "FAILED",
      ),
    ).toBe(true);
    expect(
      failingGatewayAudit.records.some((r) => r.outcome === "SUCCEEDED"),
    ).toBe(false);

    // A failed finance source remains visible as status while the manual board stays usable.
    const degradedBoardRes = await failingGatewayApp.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(degradedBoardRes.statusCode).toBe(200);
    expect(
      (degradedBoardRes.json() as BoardResponseBody).data.board
        .reconciliationHealth,
    ).toMatchObject({
      status: "UNAVAILABLE",
    });
    expect(
      failingGatewayAudit.records.filter(
        (r) =>
          r.action === "BILLING_DAILY_SUMMARY_READ" && r.outcome === "FAILED",
      ),
    ).toHaveLength(2);
    expect(JSON.stringify(degradedBoardRes.json())).not.toMatch(
      /varianceMinor|netCashDrawerMinor/,
    );

    // 8. Audit failure returns 503 fail-closed
    const failingAudit = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        new InMemoryTodayTaskProjectionRepository(),
      ),
      todayTaskBoardAuditRepository: new FailingTodayTaskBoardAuditRepository(),
    });
    apps.push(failingAudit);
    const audited = await failingAudit.inject({
      method: "GET",
      url: "/v1/ops/today-board/reconciliation?date=2026-09-08",
      headers,
    });
    expect(audited.statusCode).toBe(503);
    expect(audited.json()).toMatchObject({
      error: { code: "TODAY_BOARD_AUDIT_FAILED" },
    });
  });

  it("fails closed before a general board finance read if its billing audit is unavailable", async () => {
    const getReconciliationSummary = vi.fn().mockResolvedValue({
      varianceMinor: 0,
      postedChargeCount: 1,
      netCashDrawerMinor: 100,
    });
    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(
        new InMemoryTodayTaskProjectionRepository(),
        () => new Date("2026-09-08T01:00:00.000Z"),
        undefined,
        { getReconciliationSummary },
      ),
      todayTaskBoardAuditRepository: {
        append: vi.fn(async (record) => {
          if (record.action === "BILLING_DAILY_SUMMARY_READ") {
            throw new Error("billing audit unavailable");
          }
        }),
      },
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-08",
      headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: { code: "TODAY_BOARD_AUDIT_FAILED" },
    });
    expect(getReconciliationSummary).not.toHaveBeenCalled();
  });

  it("verifies projection domain lifecycle with an HTTP encounter start", async () => {
    const repository = new InMemoryTodayTaskProjectionRepository();
    const audit = new InMemoryTodayTaskBoardAuditRepository();
    const reconciliationGateway = {
      getReconciliationSummary: vi.fn().mockResolvedValue({
        varianceMinor: 0,
        postedChargeCount: 1,
        netCashDrawerMinor: 5000,
      }),
    };
    const boardProvider = new InMemoryTodayTaskBoardProvider(
      repository,
      () => new Date("2026-09-29T10:00:00.000Z"),
      undefined,
      reconciliationGateway,
    );
    const clinicalGateway = {
      checkReady: vi.fn().mockResolvedValue(undefined),
      searchPatientCandidates: vi.fn().mockResolvedValue([]),
      getPatientCandidate: vi.fn().mockResolvedValue({
        id: "pat-e2e-1",
        displayName: "测试患者",
        matchedBy: [],
        requiresHumanConfirmation: true,
      }),
      registerPatient: vi.fn(),
      startEncounter: vi.fn().mockResolvedValue({
        id: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "in-progress",
        startedAt: "2026-09-29T10:01:00.000Z",
      }),
      getEncounter: vi.fn().mockResolvedValue({
        id: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "in-progress",
        startedAt: "2026-09-29T10:01:00.000Z",
      }),
      getDoctorWorkspace: vi.fn(),
    };
    const patientConfirmationGate = {
      issue: vi.fn().mockResolvedValue({
        id: "123e4567-e89b-42d3-a456-426614174000",
        patientId: "pat-e2e-1",
        expiresAt: "2026-09-29T10:10:00.000Z",
      }),
      bindToEncounter: vi.fn().mockResolvedValue(undefined),
      attachBoundEncounter: vi.fn().mockResolvedValue(undefined),
      findBoundEncounter: vi.fn().mockResolvedValue(false),
    };
    const patientConfirmationAuditRepository = {
      recordCandidateIssued: vi.fn().mockResolvedValue(undefined),
      recordEncounterBinding: vi.fn().mockResolvedValue(undefined),
    };

    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: boardProvider,
      todayTaskBoardAuditRepository: audit,
      todayTaskProjectionRepository: repository,
      clinicalGateway,
      patientConfirmationGate,
      patientConfirmationAuditRepository,
      now: () => new Date("2026-09-29T10:00:00.000Z"),
    });
    apps.push(app);

    // Initial empty state
    let boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    expect(boardRes.statusCode).toBe(200);
    let board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.waitingIntake).toBe(0);
    expect(board.counts.noteUnsigned).toBe(0);
    expect(board.counts.rxUnsigned).toBe(0);
    expect(board.counts.chargePending).toBe(0);
    expect(board.counts.dispensePending).toBe(0);

    // 1. Encounter start via REAL HTTP ROUTE -> WAITING_INTAKE open
    const startEncounterRes = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "enc-create-e2e-1" },
      payload: {
        patientId: "pat-e2e-1",
        confirmationId: "123e4567-e89b-42d3-a456-426614174000",
      },
    });
    expect(startEncounterRes.statusCode).toBe(200);

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.waitingIntake).toBe(1);

    // 1b. Replay encounter start with same idempotency key -> idempotent projection, count stays 1
    const replayEncounterRes = await app.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: { ...headers, "idempotency-key": "enc-create-e2e-1" },
      payload: {
        patientId: "pat-e2e-1",
        confirmationId: "123e4567-e89b-42d3-a456-426614174000",
      },
    });
    expect(replayEncounterRes.statusCode).toBe(200);

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.waitingIntake).toBe(1);

    // 2. Note draft -> NOTE_UNSIGNED open
    const { tryProjectNoteUnsigned } =
      await import("../application/today-task-projection.js");
    await tryProjectNoteUnsigned({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      note: {
        id: "note-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "DRAFT_AI_GENERATED",
      },
      now: new Date("2026-09-29T10:02:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.noteUnsigned).toBe(1);

    // 3. Note confirm -> NOTE_UNSIGNED closed
    await tryProjectNoteUnsigned({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      note: {
        id: "note-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now: new Date("2026-09-29T10:03:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.noteUnsigned).toBe(0);

    // 4. Prescription draft -> RX_UNSIGNED open
    const { tryProjectRxUnsigned, tryProjectDispensePending } =
      await import("../application/today-task-projection.js");
    await tryProjectRxUnsigned({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      prescription: {
        id: "rx-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "DRAFT",
      },
      now: new Date("2026-09-29T10:04:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.rxUnsigned).toBe(1);

    // 5. Prescription sign -> RX_UNSIGNED closed, DISPENSE_PENDING open
    await tryProjectRxUnsigned({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      prescription: {
        id: "rx-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now: new Date("2026-09-29T10:05:00.000Z"),
    });
    await tryProjectDispensePending({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      dispense: {
        id: "dispense-rx-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "PENDING",
      },
      now: new Date("2026-09-29T10:05:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.rxUnsigned).toBe(0);
    expect(board.counts.dispensePending).toBe(1);

    // 6. Charge create/post -> CHARGE_PENDING open
    const { tryProjectChargePending } =
      await import("../application/today-task-projection.js");
    await tryProjectChargePending({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      charge: {
        id: "chg-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "POSTED",
        outstandingMinor: 5000,
      },
      now: new Date("2026-09-29T10:06:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.chargePending).toBe(1);

    // 7. Charge payment in full -> CHARGE_PENDING closed
    await tryProjectChargePending({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      charge: {
        id: "chg-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "POSTED",
        outstandingMinor: 0,
      },
      now: new Date("2026-09-29T10:07:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.chargePending).toBe(0);

    // 8. Dispense verification -> DISPENSE_PENDING closed
    await tryProjectDispensePending({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      dispense: {
        id: "dispense-rx-e2e-1",
        encounterId: "enc-e2e-1",
        patientId: "pat-e2e-1",
        status: "VERIFIED",
      },
      now: new Date("2026-09-29T10:08:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.dispensePending).toBe(0);

    // 9. Encounter complete -> WAITING_INTAKE closed
    const { tryCloseWaitingIntake } =
      await import("../application/today-task-projection.js");
    await tryCloseWaitingIntake({
      repository,
      context: { tenantId: "tenant-a", clinicId: "clinic-a" },
      encounter: { id: "enc-e2e-1", patientId: "pat-e2e-1" },
      now: new Date("2026-09-29T10:09:00.000Z"),
    });

    boardRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-29",
      headers,
    });
    board = (boardRes.json() as BoardResponseBody).data.board;
    expect(board.counts.waitingIntake).toBe(0);
    expect(board.counts.noteUnsigned).toBe(0);
    expect(board.counts.rxUnsigned).toBe(0);
    expect(board.counts.chargePending).toBe(0);
    expect(board.counts.dispensePending).toBe(0);

    // 10. Next day carry forward: closed tasks are NOT carried forward!
    const nextDayRes = await app.inject({
      method: "GET",
      url: "/v1/ops/today-board?date=2026-09-30",
      headers,
    });
    const nextDayBoard = (nextDayRes.json() as BoardResponseBody).data.board;
    expect(nextDayBoard.counts.waitingIntake).toBe(0);
    expect(nextDayBoard.counts.noteUnsigned).toBe(0);
    expect(nextDayBoard.counts.rxUnsigned).toBe(0);
    expect(nextDayBoard.counts.chargePending).toBe(0);
    expect(nextDayBoard.counts.dispensePending).toBe(0);
  });
});
