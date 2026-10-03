import { describe, expect, it } from "vitest";
import { authorizationActionIds } from "./authorization-actions.js";
import {
  getInternalWorkspaceShell,
  internalWorkspaceCatalog,
  internalWorkspaceIds,
} from "./authorization-workspace-shell.js";

describe("internal workspace shells", () => {
  it("exposes four protected empty shells that are not a system of record", () => {
    expect([...internalWorkspaceIds]).toEqual([
      "platform-admin",
      "clinic-admin",
      "doctor",
      "nurse",
    ]);

    for (const workspaceId of internalWorkspaceIds) {
      const shell = getInternalWorkspaceShell(workspaceId);
      expect(shell.status).toBe("PROTECTED_SHELL");
      expect(shell.businessPagesReady).toBe(false);
      expect(shell.containsPatientData).toBe(false);
      expect(shell.sourceOfTruth).toBe("NOT_SYSTEM_OF_RECORD");
      expect(shell.route).toBe(`/${workspaceId}`);
      expect(shell.forbiddenActs.length).toBeGreaterThan(0);
    }
  });

  it("binds each shell to a mutually exclusive server-side action", () => {
    expect(internalWorkspaceCatalog["platform-admin"].action).toBe(
      authorizationActionIds.PLATFORM_ADMIN_WORKSPACE_READ,
    );
    expect(internalWorkspaceCatalog["clinic-admin"].action).toBe(
      authorizationActionIds.CLINIC_ADMIN_WORKSPACE_READ,
    );
    expect(internalWorkspaceCatalog.doctor.action).toBe(
      authorizationActionIds.DOCTOR_WORKSPACE_READ,
    );
    expect(internalWorkspaceCatalog.nurse.action).toBe(
      authorizationActionIds.NURSE_WORKSPACE_READ,
    );
    expect(
      internalWorkspaceCatalog["platform-admin"].shell.allowedRoles,
    ).toEqual(["PLATFORM_ADMIN"]);
    expect(internalWorkspaceCatalog.doctor.shell.allowedRoles).toEqual([
      "DOCTOR",
    ]);
  });
});
