import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoctorWorkspacePanel } from "./App";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

const workspace = {
  patient: {
    id: "patient-prescription",
    displayName: "合成患者",
    identityConfirmation: "not-recorded" as const,
  },
  currentEncounter: {
    id: "encounter-prescription",
    patientId: "patient-prescription",
    status: "in-progress" as const,
    startedAt: "2026-08-19T00:00:00.000Z",
  },
  clinicId: "clinic-a",
  history: [],
};

const noDraftSafety = {
  ruleSetVersion: "prescription-structural-v1" as const,
  findings: [],
  blockingFindings: [],
  warnings: [],
  notAvailableChecks: [
    {
      code: "ALLERGY_CHECK_NOT_AVAILABLE",
      title: "过敏检查",
      message: "当前没有可用于本草稿的可靠患者过敏数据入口；系统未执行该检查。",
    },
    {
      code: "DRUG_INTERACTION_CHECK_NOT_AVAILABLE",
      title: "药物相互作用检查",
      message: "当前没有已治理的权威药物相互作用数据服务；系统未执行该检查。",
    },
  ],
};

function prescriptionResponse(
  prescription: unknown = null,
  safety: unknown = noDraftSafety,
): Response {
  return jsonResponse({
    data: {
      prescription,
      safety,
      formalSigning: {
        state: "FORMAL_PRESCRIPTION_SIGNING_BLOCKED",
        message:
          "Formal prescription signing is not available in the current environment.",
        reasons: ["PRODUCTION_IDENTITY_UNAVAILABLE"],
      },
    },
  });
}

function diagnosisResponse(): Response {
  return jsonResponse({
    data: {
      diagnosis: null,
      formalConfirmation: {
        state: "FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED",
        message:
          "Formal diagnosis confirmation is not available in the current environment.",
      },
    },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PrescriptionDraft", () => {
  it("edits items, shows explicit deterministic blockers and unavailable checks, and keeps signing disabled", async () => {
    const blockerSafety = {
      ...noDraftSafety,
      findings: [
        {
          code: "MISSING_DOSE",
          severity: "BLOCKER" as const,
          title: "缺少剂量",
          message: "该药品项目尚未填写剂量。",
          itemId: "item-1",
          blocking: true,
          source: "DETERMINISTIC_STRUCTURE_RULE" as const,
        },
        {
          code: "MISSING_FREQUENCY",
          severity: "BLOCKER" as const,
          title: "缺少给药频次",
          message: "该药品项目尚未选择给药频次。",
          itemId: "item-1",
          blocking: true,
          source: "DETERMINISTIC_STRUCTURE_RULE" as const,
        },
        {
          code: "INCOMPLETE_CODING",
          severity: "WARNING" as const,
          title: "药品未编码",
          message: "当前药品项目未关联可靠的药品编码；此警告不阻止保存草稿。",
          itemId: "item-1",
          blocking: false,
          source: "DETERMINISTIC_STRUCTURE_RULE" as const,
        },
      ],
      blockingFindings: [] as unknown[],
      warnings: [] as unknown[],
    };
    blockerSafety.blockingFindings = blockerSafety.findings.filter(
      (finding) => finding.blocking,
    );
    blockerSafety.warnings = blockerSafety.findings.filter(
      (finding) => finding.severity === "WARNING",
    );

    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.includes("/workspace"))
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      if (url.includes("/diagnosis-draft"))
        return Promise.resolve(diagnosisResponse());
      if (url.includes("/prescription-draft")) {
        if (options?.method === "PUT") {
          const payload = JSON.parse(String(options.body));
          return Promise.resolve(
            prescriptionResponse(
              {
                id: "prescription-1",
                encounterId: "encounter-prescription",
                patientId: "patient-prescription",
                status: "draft",
                version: 1,
                items: payload.items,
                updatedAt: "2026-08-19T00:01:00.000Z",
              },
              blockerSafety,
            ),
          );
        }
        return Promise.resolve(prescriptionResponse());
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    await screen.findByLabelText("药品名称");
    fireEvent.click(screen.getByRole("button", { name: "添加药品" }));
    expect(screen.getAllByLabelText("药品名称")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "移除项目" })[1]!);
    expect(screen.getAllByLabelText("药品名称")).toHaveLength(1);
    const remainingMedicationName = screen.getByLabelText("药品名称");
    fireEvent.change(remainingMedicationName, {
      target: { value: "合成药品 A" },
    });
    expect(remainingMedicationName).toHaveValue("合成药品 A");
    fireEvent.click(
      screen.getByRole("button", { name: "保存处方草稿并运行结构检查" }),
    );

    expect(await screen.findByText("缺少剂量")).toBeInTheDocument();
    expect(screen.getByText("缺少给药频次")).toBeInTheDocument();
    expect(screen.getByText("药品未编码")).toBeInTheDocument();
    expect(screen.getByText("药物相互作用检查")).toBeInTheDocument();
    expect(screen.getByText("过敏检查")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign Prescription" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Prescription safety — Action required"),
    ).toBeInTheDocument();

    const saveCall = fetchMock.mock.calls.find(
      ([url, options]) =>
        String(url).includes("/prescription-draft") &&
        (options as RequestInit | undefined)?.method === "PUT",
    );
    const savedPayload = JSON.parse(
      String((saveCall?.[1] as RequestInit | undefined)?.body),
    ) as { items: Array<Record<string, unknown>>; patientId?: string };
    expect(savedPayload.items).toEqual([
      expect.objectContaining({ medicationName: "合成药品 A" }),
    ]);
    expect(savedPayload.patientId).toBeUndefined();
  });

  it("shows a version conflict and provides a reload-latest path instead of silent overwrite", async () => {
    let saves = 0;
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.includes("/workspace"))
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      if (url.includes("/diagnosis-draft"))
        return Promise.resolve(diagnosisResponse());
      if (url.includes("/prescription-draft")) {
        if (options?.method === "PUT") {
          saves += 1;
          if (saves === 2) {
            return Promise.resolve(
              jsonResponse(
                {
                  error: {
                    code: "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
                    message: "处方草稿已被更新，请恢复最新版本后再保存。",
                  },
                },
                false,
              ),
            );
          }
          const payload = JSON.parse(String(options.body));
          return Promise.resolve(
            prescriptionResponse({
              id: "prescription-1",
              encounterId: "encounter-prescription",
              patientId: "patient-prescription",
              status: "draft",
              version: 1,
              items: payload.items,
              updatedAt: "2026-08-19T00:01:00.000Z",
            }),
          );
        }
        return Promise.resolve(prescriptionResponse());
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    const medicationName = await screen.findByLabelText("药品名称");
    fireEvent.change(medicationName, { target: { value: "合成药品 A" } });
    fireEvent.click(
      screen.getByRole("button", { name: "保存处方草稿并运行结构检查" }),
    );
    await screen.findByText(/当前处方草稿版本：1/);
    fireEvent.change(medicationName, { target: { value: "合成药品 B" } });
    fireEvent.click(
      screen.getByRole("button", { name: "保存处方草稿并运行结构检查" }),
    );

    expect(
      await screen.findByText(
        /处方草稿已被更新，请恢复最新版本后再保存。.*错误代码：PRESCRIPTION_DRAFT_VERSION_CONFLICT.*追踪编号：未获取/,
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText("草稿版本冲突").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "重新加载最新草稿" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重新加载最新草稿" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(
          ([url, options]) =>
            String(url).includes("/prescription-draft") && !options?.method,
        ).length,
      ).toBeGreaterThan(1),
    );
  });
});
