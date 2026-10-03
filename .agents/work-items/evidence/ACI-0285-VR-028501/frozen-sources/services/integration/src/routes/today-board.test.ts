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

function memoryApp(principal: AuthenticatedPrincipal = doctorPrincipal()) {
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
  const app = buildApp({
    principalResolver: resolverOf(principal),
    todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(repository),
    todayTaskBoardAuditRepository: audit,
  });
  apps.push(app);
  return { app, audit };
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
      "SUCCEEDED",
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
    const app = buildApp({
      principalResolver: resolverOf(doctorPrincipal()),
      todayTaskBoardProvider: new InMemoryTodayTaskBoardProvider(repository),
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
});
