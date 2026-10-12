import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App, DoctorWorkspacePanel } from "./App";
import { BillingPanel } from "./AppBillingPanel";
import { resetEncounterDraftWriteGateForTests } from "./api/encounter-draft-write-gate";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
}

function ignoreDeviceMap(
  mock: (url: string, init?: RequestInit) => ReturnType<typeof fetch>,
) {
  return (url: string, init?: RequestInit) => {
    // The accepted material panel also reads on mount. Keep unrelated read-only
    // page fixtures bound to their own requests rather than consuming their data.
    if (
      String(url).includes("/v1/diagnosis-catalog/material-drafts") &&
      (!init?.method || init.method === "GET")
    ) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "DIAGNOSIS_MATERIAL_SOURCE_UNCONFIGURED",
              message: "资料草稿读取来源尚未配置。",
            },
          },
          false,
        ),
      );
    }
    if (String(url).includes("/v1/clinic-admin/drug-erp-mappings")) {
      return Promise.resolve(jsonResponse({ data: { mappings: [] } }));
    }
    if (
      String(url).includes("/api/v1/clinic-admin/scribe-runtime") ||
      String(url).includes("/api/scribe/custody")
    ) {
      return Promise.resolve(
        jsonResponse({
          data: {
            asrTranscriptionSecretConfigured: false,
            llmNoteDraftSecretConfigured: false,
            consentMaterialApproved: false,
            consentMaterialVersion: null,
            consentMaterialConfirmedBy: null,
            consentMaterialConfirmedAt: null,
            processingRegion: "CN",
            runtimeReady: true,
          },
        }),
      );
    }
    if (String(url).includes("/clinical-scribe/capability")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "UNAVAILABLE_PROVIDER_SECRET",
            mode: "MANUAL_WORKFLOW_ONLY",
            manualDraftAllowed: true,
            material: null,
          },
        }),
      );
    }
    if (String(url).includes("/clinical-scribe/")) {
      return Promise.resolve(jsonResponse({ data: { session: null } }));
    }
    if (String(url).includes("/v1/knowledge/search")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "empty",
            profile: {
              profileId: "clinic.p0.combined-default.v1",
              name: "中西医结合诊所默认",
            },
            items: [],
            abstention: {
              code: "EMPTY_PUBLISHED_KNOWLEDGE",
              message:
                "本诊所还没有已审核发布的知识参考。请先完成知识审核，或继续手工病历和开方。",
            },
            retrievalMode: "KEYWORD_ONLY",
            embedding: {
              available: false,
              model: null,
              syntheticTestOnly: false,
            },
            isPatientRecord: false,
            isL4: false,
            assistanceOnly: true,
          },
        }),
      );
    }
    if (String(url).includes("/v1/knowledge/sources")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "not-configured",
            sources: [],
            abstention: {
              code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
              message:
                "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
            },
            isPatientRecord: false,
          },
        }),
      );
    }
    if (String(url).includes("/v1/knowledge/releases")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            releases: [],
            isPatientRecord: false,
            isL4: false,
          },
        }),
      );
    }
    if (
      String(url).includes("/v1/ops/device-map") ||
      String(url).includes("/v1/ops/print-jobs")
    ) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "DEVICE_MAP_UNCONFIGURED",
              message: "诊所设备映射尚未配置。",
            },
          },
          false,
        ),
      );
    }
    return mock(url, init);
  };
}

function ignoreTodayBoard(
  mock: (url: string, init?: RequestInit) => ReturnType<typeof fetch>,
) {
  return ignoreDeviceMap((url, init) => {
    if (String(url).includes("/v1/clinic/medical-profile")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            profile: {
              configured: false,
              medicineType: null,
              rxModes: [],
              knowledgeDomains: [],
              safetyRulePacks: [],
              knowledgeProfileId: null,
              diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
              unconfiguredBanner:
                "医学类型未配置。当前接诊仍按既有 ICD-10 诊断路径，不猜测中医病证系统。平台管理员配置后才会切换知识域、处方模式与诊断编码。",
              version: 0,
              updatedAt: null,
              updatedBy: null,
            },
          },
        }),
      );
    }
    if (String(url).includes("/v1/appointments")) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "APPOINTMENT_MODULE_DISABLED",
              message: "预约模块未启用。",
            },
          },
          false,
        ),
      );
    }
    if (String(url).includes("/v1/ops/today-board")) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "TODAY_BOARD_UNCONFIGURED",
              message: "今日任务板尚未配置。",
            },
          },
          false,
        ),
      );
    }
    if (String(url).includes("/v1/ops/inventory-reminders")) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "INVENTORY_REMINDERS_UNCONFIGURED",
              message: "库存效期提醒尚未配置。",
            },
          },
          false,
        ),
      );
    }
    if (String(url).includes("/v1/knowledge/search")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "empty",
            profile: {
              profileId: "clinic.p0.combined-default.v1",
              name: "中西医结合诊所默认",
            },
            items: [],
            abstention: {
              code: "EMPTY_PUBLISHED_KNOWLEDGE",
              message:
                "本诊所还没有已审核发布的知识参考。请先完成知识审核，或继续手工病历和开方。",
            },
            retrievalMode: "KEYWORD_ONLY",
            embedding: {
              available: false,
              model: null,
              syntheticTestOnly: false,
            },
            isPatientRecord: false,
            isL4: false,
            assistanceOnly: true,
          },
        }),
      );
    }
    if (String(url).includes("/v1/knowledge/sources")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "not-configured",
            sources: [],
            abstention: {
              code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
              message:
                "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
            },
            isPatientRecord: false,
          },
        }),
      );
    }
    if (String(url).includes("/v1/knowledge/releases")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            releases: [],
            isPatientRecord: false,
            isL4: false,
          },
        }),
      );
    }
    return mock(url, init);
  });
}

function openWorkspaceNav(name: "药品" | "收支" | "诊所管理") {
  if (name === "药品") {
    fireEvent.click(screen.getByRole("button", { name: "药品" }));
    return;
  }
  fireEvent.click(screen.getByRole("button", { name: "诊所设置" }));
  if (name === "收支") {
    fireEvent.click(screen.getByRole("button", { name: "收支" }));
  }
}

function emptyClinicalHistory(
  encounterId = "encounter-current",
  patientId = "patient-7",
) {
  return {
    patientId,
    encounterId,
    overallAvailability: "NO_CONFIRMED_RECORD" as const,
    allergies: { availability: "NO_CONFIRMED_RECORD" as const, items: [] },
    conditions: { availability: "NO_CONFIRMED_RECORD" as const, items: [] },
    vitalSigns: { availability: "NO_CONFIRMED_RECORD" as const, items: [] },
  };
}

function workspaceAndNoteFetch(workspace: unknown) {
  const current = (
    workspace as {
      currentEncounter?: { id: string; patientId: string };
    }
  ).currentEncounter;
  return vi.fn((url: string) =>
    Promise.resolve(
      url.includes("/workspace")
        ? jsonResponse({ data: { workspace } })
        : url.includes("/clinical-history")
          ? jsonResponse({
              data: {
                history: emptyClinicalHistory(current?.id, current?.patientId),
              },
            })
          : jsonResponse({ data: { note: null } }),
    ),
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetEncounterDraftWriteGateForTests();
  vi.unstubAllGlobals();
});

describe("Doctor Web patient slice", () => {
  it("shows readiness only after the clinical platform probe succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn((url: string) =>
          Promise.resolve(
            url.includes("/platform-admin/tenants")
              ? jsonResponse({ data: { clinics: [] } })
              : jsonResponse({
                  status: "ok",
                  checks: { clinicalPlatform: "ok" },
                }),
          ),
        ),
      ),
    );

    render(<App />);

    expect(await screen.findByText("● 临床平台连接正常")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "早上好，医生" }),
    ).toBeInTheDocument();
  });

  it("keeps manual clinical entry available when only an unrelated readiness check is degraded", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn((url: string) =>
          Promise.resolve(
            String(url).includes("/health/ready")
              ? jsonResponse({
                  status: "not_ready",
                  checks: { clinicalPlatform: "ok" },
                })
              : jsonResponse({ data: {} }),
          ),
        ),
      ),
    );
    render(<App />);
    expect(await screen.findByText("● 临床平台连接正常")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    expect(screen.queryByText("临床平台尚未就绪")).not.toBeInTheDocument();
  });

  it("keeps Quick Visit closed to data entry when Medplum is unconfigured", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn().mockResolvedValue(
          jsonResponse(
            {
              status: "not_ready",
              checks: { clinicalPlatform: "unconfigured" },
            },
            false,
          ),
        ),
      ),
    );

    render(<App />);
    expect(await screen.findByText("○ 临床平台未配置")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));

    expect(
      screen.getByRole("dialog", { name: "直接接诊" }),
    ).toBeInTheDocument();
    expect(screen.getByText("临床平台尚未就绪")).toBeInTheDocument();
    expect(screen.queryByLabelText("姓名")).not.toBeInTheDocument();
  });

  it("requires a human click before starting an existing patient encounter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            candidates: [
              {
                id: "patient-1",
                displayName: "张三",
                maskedPhone: "138****8821",
                gender: "male",
                matchedBy: ["name", "phone"],
                requiresHumanConfirmation: true,
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            confirmation: {
              id: "123e4567-e89b-42d3-a456-426614174000",
              patientId: "patient-1",
              expiresAt: "2026-08-13T00:05:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-1",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-1",
                displayName: "张三",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-1",
                patientId: "patient-1",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: { history: emptyClinicalHistory("encounter-1", "patient-1") },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            status: {
              encounterId: "encounter-1",
              status: "NOT_STARTED",
              chargeCount: 0,
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "张三" },
    });
    fireEvent.change(screen.getByLabelText("手机号"), {
      target: { value: "13800008821" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));

    expect(await screen.findByText("手机号：138****8821")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "确认并接诊" }));

    expect(
      await screen.findByRole("heading", { name: "医生草稿" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("已进入接诊")).not.toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(11));
    const confirmationRequest = fetchMock.mock.calls[2];
    expect(confirmationRequest?.[0]).toBe("/api/v1/patients/patient-1/confirm");
    const encounterRequest = fetchMock.mock.calls[3];
    expect(encounterRequest?.[0]).toBe("/api/v1/encounters");
    expect(encounterRequest?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^encounter-/),
      }),
      body: JSON.stringify({
        patientId: "patient-1",
        confirmationId: "123e4567-e89b-42d3-a456-426614174000",
      }),
    });
  });

  it("creates a minimal patient and direct encounter when no match exists", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { candidates: [] } }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            patient: {
              id: "patient-new",
              displayName: "李四",
              maskedPhone: "139****1234",
              matchedBy: [],
              requiresHumanConfirmation: true,
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            confirmation: {
              id: "123e4567-e89b-42d3-a456-426614174001",
              patientId: "patient-new",
              expiresAt: "2026-08-13T00:05:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-new",
              patientId: "patient-new",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-new",
                displayName: "李四",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-new",
                patientId: "patient-new",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            history: emptyClinicalHistory("encounter-new", "patient-new"),
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            status: {
              encounterId: "encounter-new",
              status: "NOT_STARTED",
              chargeCount: 0,
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "李四" },
    });
    fireEvent.change(screen.getByLabelText("手机号"), {
      target: { value: "13900001234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));

    expect(await screen.findByText("未找到历史患者")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "创建新患者并接诊" }));

    expect(
      await screen.findByRole("heading", { name: "医生草稿" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("已进入接诊")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "直接接诊" }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(12));
    const patientRequest = fetchMock.mock.calls[2];
    expect(patientRequest?.[0]).toBe("/api/v1/patients");
    expect(patientRequest?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^patient-/),
      }),
      body: JSON.stringify({ name: "李四", phone: "13900001234" }),
    });
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "/api/v1/patients/patient-new/confirm",
    );
  });

  it("renders the confirmed workspace safety information, scoped history, and only supported task states", async () => {
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [
        {
          id: "encounter-history",
          status: "finished",
          startedAt: "2026-08-18T01:00:00.000Z",
          encounterType: "ambulatory",
          draftStatus: "draft-present",
        },
      ],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    expect(
      screen.getByText("正在加载当前患者、接诊信息与历史记录…"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("MRN-7").length).toBeGreaterThan(0);
    expect(screen.getByText("身份待人工确认")).toBeInTheDocument();
    expect(screen.queryByText("当前诊所")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Encounter/encounter-history"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByText("技术详情")[0]!);
    expect(screen.getByText("encounter-history")).toBeInTheDocument();
    expect(
      screen.getByText("工作层草稿：存在（非正式病历）"),
    ).toBeInTheDocument();
    expect(screen.getByText("尚未保存可确认的草稿")).toBeInTheDocument();
    expect(screen.getByText("尚未保存可签署的处方草稿")).toBeInTheDocument();
    const saveNoteButton = screen.getByRole("button", {
      name: "保存医生草稿",
    });
    const confirmNoteButton = screen.getByRole("button", {
      name: "确认正式病历",
    });
    expect(saveNoteButton).toBeInTheDocument();
    expect(confirmNoteButton).toBeInTheDocument();
    expect(saveNoteButton.closest(".visit-action-bar")).not.toHaveClass(
      "visually-hidden",
    );
    expect(confirmNoteButton.closest(".visit-action-bar")).not.toHaveClass(
      "visually-hidden",
    );
    expect(saveNoteButton).not.toHaveAttribute("tabindex", "-1");
    expect(confirmNoteButton).not.toHaveAttribute("tabindex", "-1");
    expect(
      screen.getByText("仅草稿 · 保存不会成为正式病历"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("本接诊未记录确认诊断；不代表无疾病"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Not available / Pending implementation"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("临床安全引擎")).toBeInTheDocument();
    expect(
      screen.getByText("未建立已确认过敏记录。这不是无已知过敏。"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("未建立已确认记录").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: "AI 辅助病历" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "定位到 AI 辅助病历" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("合成测试叙述")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成 AI 候选" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("患者档案与历史")).toBeInTheDocument();
    expect(screen.queryByText("诊断、历史与录音工具")).not.toBeInTheDocument();
  });

  it("shows a confirmed diagnosis only for a Condition bound to the active encounter", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
                overallAvailability: "PARTIAL_DATA",
                conditions: {
                  availability: "CONFIRMED_FACT",
                  items: [
                    {
                      id: "condition-current",
                      encounterId: "encounter-current",
                      clinicalStatus: "active",
                      verificationStatus: "confirmed",
                      code: [
                        {
                          system: "http://snomed.info/sct",
                          code: "38341003",
                          display: "合成高血压诊断",
                        },
                      ],
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect(await screen.findByText("已记录本接诊确认诊断")).toBeInTheDocument();
    expect(screen.getAllByText("合成高血压诊断")).toHaveLength(2);
  });

  it("allows a doctor to confirm an encounter condition and refreshes diagnosis state", async () => {
    let historyRequested = 0;
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/conditions") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              item: {
                id: "condition-new",
                version: "1",
                encounterId: "encounter-current",
                verificationStatus: "confirmed",
                clinicalStatus: "active",
                code: [
                  {
                    system: "http://hl7.org/fhir/sid/icd-10",
                    code: "J06.9",
                    display: "急性上呼吸道感染",
                  },
                ],
                recordedDate: "2026-09-11T12:00:00.000Z",
              },
            },
          }),
        );
      }
      if (url.includes("/clinical-history")) {
        historyRequested += 1;
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
                overallAvailability:
                  historyRequested > 1
                    ? "CONFIRMED_FACT"
                    : "NO_CONFIRMED_RECORD",
                conditions: {
                  availability:
                    historyRequested > 1
                      ? "CONFIRMED_FACT"
                      : "NO_CONFIRMED_RECORD",
                  items:
                    historyRequested > 1
                      ? [
                          {
                            id: "condition-new",
                            encounterId: "encounter-current",
                            clinicalStatus: "active",
                            verificationStatus: "confirmed",
                            code: [
                              {
                                system: "http://hl7.org/fhir/sid/icd-10",
                                code: "J06.9",
                                display: "急性上呼吸道感染",
                              },
                            ],
                          },
                        ]
                      : [],
                },
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect(await screen.findByText("接诊临床诊断签署")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "确认签署当前诊断" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("选择常用诊断"), {
      target: { value: "J06.9" },
    });
    const confirmButton = screen.getByRole("button", {
      name: "确认签署当前诊断",
    });
    fireEvent.click(confirmButton);

    expect(await screen.findByText("已记录本接诊确认诊断")).toBeInTheDocument();
  });

  it("shows recorded identity confirmation for this encounter without exposing a receipt id", async () => {
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    expect(await screen.findByText("✓ 身份已人工确认")).toBeInTheDocument();
    expect(screen.getByText("MRN-7")).toBeInTheDocument();
    expect(screen.getByText("医保状态未知")).toBeInTheDocument();
    expect(screen.queryByText("医保已核验")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "当前数据来自受范围保护的临床来源；本接诊已通过服务端人工确认门禁。确认回执不是 Patient 临床事实。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("已记录（本接诊）；确认回执不是 Patient 临床事实"),
    ).toBeInTheDocument();
    expect(screen.queryByText("身份待人工确认")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });

  it("shows no-history and workspace error states without retaining patient details", async () => {
    const noHistoryFetch = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(noHistoryFetch));
    const { rerender } = render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    expect(await screen.findByText("暂无既往就诊记录")).toBeInTheDocument();
    expect(screen.getByText("病历号:").parentElement).toHaveTextContent(
      "未登记",
    );
    expect(screen.queryByText("DEMO-202609-068")).not.toBeInTheDocument();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.includes("/workspace")
            ? jsonResponse(
                { error: { code: "FORBIDDEN", message: "无权读取该患者。" } },
                false,
              )
            : jsonResponse({ data: { note: null } }),
        ),
      ),
    );
    rerender(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-error",
          patientId: "patient-8",
          status: "in-progress",
          startedAt: "2026-08-19T02:00:00.000Z",
        }}
      />,
    );

    expect(
      await screen.findByText("无法读取当前患者工作台"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "张三" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("无权读取该患者。")).toBeInTheDocument();
  });

  it("clears stale workspace data when the active encounter changes before an earlier read resolves", async () => {
    let resolveFirstWorkspace: ((response: Response) => void) | undefined;
    const firstWorkspace = new Promise<Response>((resolve) => {
      resolveFirstWorkspace = resolve;
    });
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("encounter-first/workspace")) return firstWorkspace;
      if (url.includes("encounter-second/workspace")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              workspace: {
                patient: {
                  id: "patient-2",
                  displayName: "李四",
                  identityConfirmation: "not-recorded",
                },
                currentEncounter: {
                  id: "encounter-second",
                  patientId: "patient-2",
                  status: "in-progress",
                  startedAt: "2026-08-19T02:00:00.000Z",
                },
                clinicId: "clinic-a",
                history: [],
              },
            },
          }),
        );
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));
    const { rerender } = render(
      <DoctorWorkspacePanel
        key="encounter-first"
        encounter={{
          id: "encounter-first",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    rerender(
      <DoctorWorkspacePanel
        key="encounter-second"
        encounter={{
          id: "encounter-second",
          patientId: "patient-2",
          status: "in-progress",
          startedAt: "2026-08-19T02:00:00.000Z",
        }}
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "李四" }),
    ).toBeInTheDocument();
    resolveFirstWorkspace?.(
      jsonResponse({
        data: {
          workspace: {
            patient: {
              id: "patient-1",
              displayName: "张三",
              identityConfirmation: "not-recorded",
            },
            currentEncounter: {
              id: "encounter-first",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-19T01:00:00.000Z",
            },
            clinicId: "clinic-a",
            history: [],
          },
        },
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "张三" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("heading", { name: "李四" })).toBeInTheDocument();
  });

  it("lets a clinician save a manual note draft only after a human-confirmed encounter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            candidates: [
              {
                id: "patient-1",
                displayName: "张三",
                matchedBy: ["name"],
                requiresHumanConfirmation: true,
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            confirmation: {
              id: "123e4567-e89b-42d3-a456-426614174002",
              patientId: "patient-1",
              expiresAt: "2026-08-13T00:05:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-1",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-1",
                displayName: "张三",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-1",
                patientId: "patient-1",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: { history: emptyClinicalHistory("encounter-1", "patient-1") },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            status: {
              encounterId: "encounter-1",
              status: "NOT_STARTED",
              chargeCount: 0,
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: { prescription: null, uiCopy: {} } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            note: {
              id: "note-1",
              encounterId: "encounter-1",
              patientId: "patient-1",
              status: "draft",
              version: 1,
              updatedAt: "2026-08-13T00:01:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            note: {
              id: "note-1",
              encounterId: "encounter-1",
              patientId: "patient-1",
              status: "draft",
              version: 2,
              updatedAt: "2026-08-13T00:02:00.000Z",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "张三" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));
    fireEvent.click(await screen.findByRole("button", { name: "确认并接诊" }));

    expect(
      await screen.findByRole("heading", { name: "医生草稿" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽两天" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存医生草稿" }));

    expect(await screen.findByText(/当前草稿版本：1/)).toBeInTheDocument();
    const notePuts = fetchMock.mock.calls.filter(
      (call) =>
        String(call[0]).includes("/note-draft") && call[1]?.method === "PUT",
    );
    expect(notePuts[0]?.[0]).toBe("/api/v1/encounters/encounter-1/note-draft");
    expect(notePuts[0]?.[1]).toMatchObject({
      method: "PUT",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^note-draft-/),
      }),
      body: JSON.stringify({ subjective: "咳嗽两天" }),
    });

    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽明显好转" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存医生草稿" }));
    expect(await screen.findByText(/当前草稿版本：2/)).toBeInTheDocument();
    const updatePuts = fetchMock.mock.calls.filter(
      (call) =>
        String(call[0]).includes("/note-draft") && call[1]?.method === "PUT",
    );
    expect(updatePuts[1]?.[1]).toMatchObject({
      body: JSON.stringify({ subjective: "咳嗽明显好转", expectedVersion: 1 }),
    });
    expect(
      screen.getByRole("button", { name: "确认正式病历" }),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/note-confirm"),
      ),
    ).toBe(false);
  });

  it("does not post note-confirm until the doctor explicitly confirms a saved draft", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft") && options?.method !== "PUT") {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.endsWith("/ai-drafts/pending")) {
        return Promise.resolve(jsonResponse({ data: { draft: null } }));
      }
      if (url.endsWith("/note-draft") && options?.method === "PUT") {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-saved",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "draft",
                formalState: "blocked",
                version: 1,
                updatedAt: "2026-08-22T00:01:00.000Z",
                subjective: "咳嗽两天",
              },
            },
          }),
        );
      }
      if (url.endsWith("/note-confirm") && options?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-saved",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "draft",
                formalState: "confirmed",
                confirmation: { currentRevisionNo: 0 },
                version: 1,
                updatedAt: "2026-08-22T00:02:00.000Z",
                subjective: "咳嗽两天",
              },
              revision: { revisionNo: 0 },
              replayed: false,
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    expect(screen.getByText("尚未保存可确认的草稿")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "确认正式病历" })).toBeDisabled();
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/note-confirm"),
      ),
    ).toBe(false);

    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽两天" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存医生草稿" }));
    expect(await screen.findByText(/当前草稿版本：1/)).toBeInTheDocument();
    expect(
      screen.getByText("草稿未确认；保存不会成为正式病历"),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/note-confirm") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "确认正式病历" }));
    expect(
      await screen.findByRole("heading", { name: "医生草稿（已确认）" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已医生确认（正式病历）")).toBeInTheDocument();
    expect(screen.getByText("已医生确认（本接诊）")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认正式病历" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "保存医生草稿" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("主诉与现病史")).toBeDisabled();

    const confirmCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/note-confirm"),
    );
    expect(confirmCall?.[0]).toBe(
      "/api/v1/encounters/encounter-current/note-confirm",
    );
    expect(confirmCall?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^note-confirm-/),
      }),
    });
  });

  it("loads a confirmed note as read-only formal documentation", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-confirmed",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "draft",
                formalState: "confirmed",
                confirmation: { currentRevisionNo: 0 },
                version: 1,
                updatedAt: "2026-08-22T00:02:00.000Z",
                subjective: "咳嗽两天",
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { draft: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    expect(
      await screen.findByRole("heading", { name: "医生草稿（已确认）" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已医生确认（正式病历）")).toBeInTheDocument();
    expect(screen.getByText("已医生确认（本接诊）")).toBeInTheDocument();
    expect(screen.getByLabelText("主诉与现病史")).toBeDisabled();
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue("咳嗽两天");
    expect(
      screen.queryByRole("button", { name: "确认正式病历" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "保存医生草稿" }),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/note-confirm"),
      ),
    ).toBe(false);
  });

  it("loads a signed prescription without posting a new sign request", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      void init;
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: {
                id: "rx-signed",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "SIGNED",
                version: 2,
                lines: [],
                signGate: {
                  allowed: false,
                  code: "ALREADY_SIGNED",
                  message: "处方已签署。",
                },
                updatedAt: "2026-08-22T00:03:00.000Z",
              },
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                signedStatus: "已签署正式处方",
                saveAction: "保存处方草稿",
                signAction: "签署正式处方",
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { draft: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    fireEvent.click(await screen.findByRole("button", { name: /^处方/ }));
    expect(
      (await screen.findAllByText("已签署正式处方")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "确认发药核验" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认库存扣减" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^收费与发药/ }));
    fireEvent.click(screen.getByRole("tab", { name: "发药" }));
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "检索本诊所药品目录" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText("已医生签署（本接诊）").length).toBeGreaterThan(
      0,
    );
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/prescription-sign") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
  });

  it("restores paid billing and posted dispense facts in separate encounter task rows", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
                overallAvailability: "CONFIRMED_FACT",
                conditions: {
                  availability: "CONFIRMED_FACT",
                  items: [
                    {
                      id: "cond-1",
                      encounterId: "encounter-current",
                      summary: "急性上呼吸道感染",
                      statusLabel: "已确认",
                      verificationStatus: "confirmed",
                      clinicalStatus: "active",
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      if (url.endsWith("/billing-status")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              status: {
                encounterId: "encounter-current",
                status: "PAID",
                chargeCount: 1,
              },
            },
          }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-1",
                encounterId: "encounter-current",
                formalState: "confirmed",
                version: 1,
                subjective: "咳嗽两天",
              },
            },
          }),
        );
      }
      if (url.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: {
                id: "rx-signed",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "SIGNED",
                version: 2,
                lines: [],
                updatedAt: "2026-08-22T00:03:00.000Z",
              },
              uiCopy: {},
            },
          }),
        );
      }
      if (url.endsWith("/dispense-verification")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              verification: {
                id: "dispense-1",
                encounterId: "encounter-current",
                patientId: "patient-7",
                verificationKind: "SELF_DISPENSE_VERIFIED",
                actorRole: "DOCTOR",
                stockPostingStatus: "POSTED",
                stockMutated: true,
                verifiedAt: "2026-08-22T00:04:00.000Z",
              },
              uiCopy: {},
              gate: {
                allowed: false,
                code: "ALREADY_VERIFIED",
                message: "done",
              },
            },
          }),
        );
      }
      if (url.endsWith("/stock-postings")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              postings: [],
              stockPostingStatus: "POSTED",
              stockMutated: true,
              uiCopy: {},
            },
          }),
        );
      }
      if (url.endsWith("/complete") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              encounter: {
                ...workspace.currentEncounter,
                status: "finished",
                endedAt: "2026-08-22T01:00:00.000Z",
                version: "8",
              },
              replayed: false,
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { draft: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect(await screen.findByText("本接诊收费已结清")).toBeInTheDocument();
    expect(
      await screen.findByText("发药已核验，ERP 库存已扣减"),
    ).toBeInTheDocument();
    expect(
      (await screen.findAllByText("已医生签署（本接诊）")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("未完成；仅医生显式操作且服务端全部前置核验通过后更新"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /处理阻断后结束接诊/ }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "完成接诊" }));
    expect(await screen.findByText(/已由医生显式完成/)).toBeInTheDocument();
    const completionCall = fetchMock.mock.calls.find(([url, init]) => {
      const request = init as RequestInit | undefined;
      return String(url).endsWith("/complete") && request?.method === "POST";
    });
    expect(completionCall).toBeDefined();
    expect((completionCall?.[1] as RequestInit).body).toBe(
      JSON.stringify({ acknowledged: true }),
    );
    expect(
      ((completionCall?.[1] as RequestInit).headers as Record<string, string>)[
        "Idempotency-Key"
      ],
    ).toMatch(/^encounter-complete-/);
  });

  it("allows a doctor to expand the billing panel, create a charge, post and record full cash payment, and complete the encounter", async () => {
    let billingStatusState = "NOT_STARTED";
    interface TestCharge {
      id: string;
      encounterId: string;
      businessDate: string;
      currency: string;
      status: string;
      settlementStatus: string;
      chargeTotalMinor: number;
      paidTotalMinor: number;
      refundedTotalMinor: number;
      outstandingMinor: number;
      lines: Array<{
        lineId: string;
        serviceItemId: string;
        serviceCodeSnapshot: string;
        serviceNameSnapshot: string;
        erpItemCode: string;
        priceListVersion: string;
        priceSource: string;
        quantityDecimal: string;
        unitAmountMinor: number;
        lineAmountMinor: number;
      }>;
      payments?: Array<{
        paymentId: string;
        method: "CASH" | "EXTERNAL_CONFIRMED";
        amountMinor: number;
        receivedAt: string;
      }>;
      refunds?: unknown[];
    }
    let currentCharge: TestCharge | null = null;

    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                encounterId: "encounter-current",
                patientId: "patient-7",
                overallAvailability: "CONFIRMED_FACT",
                allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
                conditions: {
                  availability: "CONFIRMED_FACT",
                  items: [
                    {
                      id: "cond-1",
                      encounterId: "encounter-current",
                      statusLabel: "已确认",
                      summary: "J06.9 急性上呼吸道感染",
                      verificationStatus: "confirmed",
                      clinicalStatus: "active",
                    },
                  ],
                },
                vitalSigns: { availability: "NO_CONFIRMED_RECORD", items: [] },
              },
            },
          }),
        );
      }
      if (url.endsWith("/billing-status")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              status: {
                encounterId: "encounter-current",
                status: billingStatusState,
                chargeCount: currentCharge ? 1 : 0,
              },
            },
          }),
        );
      }
      if (url.includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              serviceItems: [
                {
                  id: "item-consultation",
                  code: "CONSULT-01",
                  displayName: "普通门诊诊查费",
                  defaultUnitAmountMinor: 3000,
                  currency: "CNY",
                },
              ],
            },
          }),
        );
      }
      if (url.endsWith("/billing/charges") && init?.method === "POST") {
        currentCharge = {
          id: "charge-1",
          encounterId: "encounter-current",
          businessDate: "2026-08-22",
          currency: "CNY",
          status: "DRAFT",
          settlementStatus: "UNPAID",
          chargeTotalMinor: 3000,
          paidTotalMinor: 0,
          refundedTotalMinor: 0,
          outstandingMinor: 3000,
          lines: [
            {
              lineId: "line-consultation",
              serviceItemId: "item-consultation",
              serviceCodeSnapshot: "CONSULT-01",
              serviceNameSnapshot: "普通门诊诊查费",
              erpItemCode: "CONSULT-01",
              priceListVersion: "v1",
              priceSource: "ERPNEXT_ITEM_PRICE",
              quantityDecimal: "1",
              unitAmountMinor: 3000,
              lineAmountMinor: 3000,
            },
          ],
          payments: [],
          refunds: [],
        };
        billingStatusState = "DRAFT";
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      if (url.includes("/post") && init?.method === "POST") {
        currentCharge = {
          ...currentCharge!,
          status: "POSTED",
          settlementStatus: "UNPAID",
        };
        billingStatusState = "PAYMENT_DUE";
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      if (url.includes("/payments") && init?.method === "POST") {
        currentCharge = {
          ...currentCharge!,
          status: "POSTED",
          settlementStatus: "PAID",
          paidTotalMinor: 3000,
          outstandingMinor: 0,
          payments: [
            {
              paymentId: "pay-1",
              method: "CASH",
              amountMinor: 3000,
              receivedAt: "2026-08-22T00:30:00.000Z",
            },
          ],
        };
        billingStatusState = "PAID";
        return Promise.resolve(
          jsonResponse({ data: { charge: currentCharge } }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-1",
                encounterId: "encounter-current",
                formalState: "confirmed",
                version: 1,
              },
            },
          }),
        );
      }
      if (url.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: {
                id: "rx-signed",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "SIGNED",
                version: 2,
                lines: [],
              },
            },
          }),
        );
      }
      if (url.endsWith("/dispense-verification")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              verification: {
                id: "dispense-1",
                encounterId: "encounter-current",
                patientId: "patient-7",
                verificationKind: "SELF_DISPENSE_VERIFIED",
                actorRole: "DOCTOR",
                stockPostingStatus: "POSTED",
                stockMutated: true,
              },
              uiCopy: {},
            },
          }),
        );
      }
      if (url.endsWith("/stock-postings")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              postings: [],
              stockPostingStatus: "POSTED",
              stockMutated: true,
              uiCopy: {},
            },
          }),
        );
      }
      if (url.endsWith("/complete") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              encounter: {
                ...workspace.currentEncounter,
                status: "finished",
                endedAt: "2026-08-22T01:00:00.000Z",
                version: "9",
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { draft: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect(await screen.findByText("尚未建立本接诊收费单")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^收费与发药/ }));
    expect(await screen.findByText("经营收费来源已就绪")).toBeInTheDocument();

    // 创建收费单
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    expect(await screen.findByText(/状态 草稿未过账/)).toBeInTheDocument();

    // 过账收费单
    fireEvent.click(screen.getByRole("button", { name: "过账收费单" }));
    expect(
      await screen.findByRole("button", { name: /全额现金结清（¥30.00）/ }),
    ).toBeInTheDocument();

    // 全额现金收款结清
    fireEvent.click(
      screen.getByRole("button", { name: /全额现金结清（¥30.00）/ }),
    );

    // 任务状态自动变绿为已结清
    expect(await screen.findByText("本接诊收费已结清")).toBeInTheDocument();
    expect(
      (await screen.findAllByText("已医生签署（本接诊）")).length,
    ).toBeGreaterThan(0);
    expect(
      await screen.findByText("发药已核验，ERP 库存已扣减"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /处理阻断后结束接诊/ }));
    // 满足全部前置条件后完成接诊
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "完成接诊" }));

    expect(await screen.findByText(/已由医生显式完成/)).toBeInTheDocument();
  });

  it("surfaces completion blockers, opens billing immediately, and does not skip missing contracts", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      void init;
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.includes("/v1/billing/service-items")) {
        return Promise.resolve(jsonResponse({ data: { serviceItems: [] } }));
      }
      if (url.endsWith("/billing-status")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              status: {
                encounterId: "encounter-current",
                status: "NOT_STARTED",
                chargeCount: 0,
              },
            },
          }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({ data: { prescription: null, uiCopy: {} } }),
        );
      }
      return Promise.resolve(jsonResponse({ data: {} }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    fireEvent.click(
      await screen.findByRole("button", { name: /处理阻断后结束接诊/ }),
    );
    expect(
      await screen.findByText("本接诊正式病历尚未由医生确认。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("本接诊缺少已确认的正式诊断。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("本接诊处方尚未完成签署或明确拒绝决策。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/无费用须先按收费契约形成明确结算状态，本页不能跳过/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/本页不能用跳过、假处方或假账单完成接诊/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "完成接诊" })).toBeDisabled();
    expect(
      fetchMock.mock.calls.some(
        ([url, request]) =>
          String(url).endsWith("/complete") &&
          (request as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "去收费" }));
    expect(await screen.findByText("经营收费来源已就绪")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "办理接诊收费 / 查看单据" }),
    ).not.toBeInTheDocument();
  });

  it("uses a single AI charting card and does not expose synthetic generation in the daily workspace", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-21T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-21T00:00:00.000Z",
        }}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "AI 辅助病历" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("合成测试叙述")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成 AI 候选" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("主诉与现病史")).toBeInTheDocument();
  });

  it("restores a pending manual note after remount without synthetic AI generation", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/workspace"))
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-existing",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "draft",
                version: 3,
                updatedAt: "2026-08-22T00:00:00.000Z",
                subjective: "Existing manual note.",
                assessment: "Manual assessment remains separate.",
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    const encounter = {
      id: "encounter-current",
      patientId: "patient-7",
      status: "in-progress" as const,
      startedAt: "2026-08-22T00:00:00.000Z",
    };
    const firstMount = render(<DoctorWorkspacePanel encounter={encounter} />);
    await screen.findByDisplayValue("Existing manual note.");
    expect(screen.queryByLabelText("合成测试叙述")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成 AI 候选" }),
    ).not.toBeInTheDocument();
    firstMount.unmount();

    render(<DoctorWorkspacePanel encounter={encounter} />);
    expect(
      await screen.findByDisplayValue("Existing manual note."),
    ).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Manual assessment remains separate."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "AI 辅助病历" }),
    ).toBeInTheDocument();
  });

  it("keeps the visit usable when the AI candidate workflow is not assembled", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "王琦",
        identityConfirmation: "not-recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft") && options?.method !== "PUT") {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.endsWith("/ai-drafts/pending")) {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "AI_DRAFT_WORKFLOW_UNCONFIGURED",
                message: "AI 候选工作流尚未配置。",
              },
            },
            false,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    expect(screen.queryByText("AI 候选工作流尚未配置")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/未能恢复当前接诊的 AI 候选/),
    ).not.toBeInTheDocument();
  });

  it("keeps manual note recovery and saving available when pending recovery is forbidden or generation provider fails", async () => {
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-22T00:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.includes("/workspace"))
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({ data: { history: emptyClinicalHistory() } }),
        );
      }
      if (url.endsWith("/note-draft") && options?.method !== "PUT") {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.endsWith("/ai-drafts/pending")) {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "CLINICAL_ACCESS_FORBIDDEN",
                message: "无权执行当前临床操作。",
              },
            },
            false,
          ),
        );
      }
      if (url.endsWith("/ai-drafts") && options?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "AI_PROVIDER_UNAVAILABLE",
                message: "AI 助手暂时不可用，请继续使用手工病历草稿。",
              },
            },
            false,
          ),
        );
      }
      if (url.endsWith("/note-draft") && options?.method === "PUT") {
        return Promise.resolve(
          jsonResponse({
            data: {
              note: {
                id: "note-saved",
                encounterId: "encounter-current",
                patientId: "patient-7",
                status: "draft",
                version: 1,
                updatedAt: "2026-08-22T00:00:00.000Z",
                subjective: "Manual note remains available.",
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    expect(
      screen.queryByText(/未能恢复当前接诊的 AI 候选/),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("合成测试叙述")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成 AI 候选" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "Manual note remains available." },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存医生草稿" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/encounters/encounter-current/note-draft",
        expect.objectContaining({ method: "PUT" }),
      ),
    );
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/note-confirm"),
      ),
    ).toBe(false);
  });
});

describe("Drug Catalog page", () => {
  it("lets a doctor search the local catalog and inspect read-only details", async () => {
    const catalogItem = {
      id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      name: "阿莫西林胶囊",
      genericName: "阿莫西林",
      specification: "0.25 g × 24 粒",
      dosageForm: "胶囊剂",
      category: "抗感染药",
      baseStockUnit: "盒",
      status: "ACTIVE",
      sourceSystem: "LOCAL_MVP",
      createdAt: "2026-08-21T00:00:00.000Z",
      updatedAt: "2026-08-21T01:00:00.000Z",
    };
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/health/ready")) {
        return Promise.resolve(
          jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
        );
      }
      if (url.includes(`/v1/drugs/${catalogItem.id}/inventory-status`)) {
        return Promise.resolve(
          jsonResponse({
            data: {
              inventoryStatus: {
                drugId: catalogItem.id,
                status: "IN_STOCK",
                source: {
                  system: "LOCAL_MVP_STATUS",
                  label: "本地 MVP 库存状态快照",
                },
                sourceUpdatedAt: "2026-08-24T02:00:00.000Z",
                validUntil: "2026-08-24T06:00:00.000Z",
                evaluatedAt: "2026-08-24T03:00:00.000Z",
              },
            },
          }),
        );
      }
      if (url.includes(`/v1/drugs/${catalogItem.id}`)) {
        return Promise.resolve(jsonResponse({ data: { drug: catalogItem } }));
      }
      if (url.includes("/v1/drugs")) {
        return Promise.resolve(
          jsonResponse({ data: { drugs: [catalogItem] } }),
        );
      }
      return Promise.resolve(
        jsonResponse(
          { error: { code: "UNCONFIGURED", message: "未配置" } },
          false,
        ),
      );
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("药品");

    expect(
      await screen.findByRole("heading", { name: "药品目录" }),
    ).toBeInTheDocument();
    expect(screen.getByText("阿莫西林胶囊")).toBeInTheDocument();
    expect(screen.getByText(/0.25 g × 24 粒/)).toBeInTheDocument();
    expect(screen.getByText(/来源：本地 MVP 目录/)).toBeInTheDocument();
    expect(screen.getByText(/更新于：/)).toBeInTheDocument();
    expect(screen.getByText("在用")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("药品名称、通用名或别名"), {
      target: { value: "阿莫西林" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索药品" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (call) =>
            String(call[0]) ===
            "/api/v1/drugs?q=%E9%98%BF%E8%8E%AB%E8%A5%BF%E6%9E%97",
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole("button", { name: "查看详情" }));
    expect(
      await screen.findByRole("region", { name: "阿莫西林胶囊详情" }),
    ).toBeInTheDocument();
    expect(screen.getByText("状态：在用")).toBeInTheDocument();
    expect(screen.getByText("胶囊剂")).toBeInTheDocument();
    expect(screen.getByText("本地 MVP 目录")).toBeInTheDocument();
    expect(
      screen.getByText(
        "目录状态仅供药品识别，不构成患者适用性、处方、发药或库存可用性判断。",
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "库存状态（信息参考）" }),
    ).toBeInTheDocument();
    expect(screen.getByText("有库存（仅状态参考）")).toBeInTheDocument();
    expect(screen.getByText("本地 MVP 库存状态快照")).toBeInTheDocument();
    expect(screen.getByText("源数据更新时间")).toBeInTheDocument();
    expect(
      screen.getByText(
        "库存状态仅说明是否存在可读的运营状态信息，不构成临床建议、患者适用性判断、处方依据、发药确认、库存预留或实时库存承诺。请按独立的临床与发药流程完成确认。",
      ),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        (call) =>
          String(call[0]) ===
          `/api/v1/drugs/${catalogItem.id}/inventory-status`,
      ),
    ).toBe(true);
    expect(
      screen.queryByRole("button", {
        name: /预留|入库|出库|调整库存|发药确认/,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows an explicit catalog read failure without suggesting inventory or a prescription", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "DRUG_CATALOG_UNCONFIGURED",
              message: "药品目录读取服务尚未配置。",
            },
          },
          false,
        ),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("药品");

    expect(await screen.findByText("药品目录暂不可用")).toBeInTheDocument();
    expect(screen.getByText("药品目录读取服务尚未配置。")).toBeInTheDocument();
    expect(screen.queryByText("库存可用")).not.toBeInTheDocument();
    expect(screen.queryByText("生成处方")).not.toBeInTheDocument();
  });
});

describe("Billing Contract Shell page", () => {
  it("binds a newly created charge to the active encounter", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/billing/service-items")) {
        return jsonResponse({
          data: {
            serviceItems: [
              {
                id: "consultation",
                code: "CONSULT",
                displayName: "普通门诊",
                active: true,
                currency: "CNY",
                defaultUnitAmountMinor: 3000,
                providerReference: "erpnext:item-price:synthetic",
              },
            ],
          },
        });
      }
      if (url.endsWith("/v1/billing/charges") && init?.method === "POST") {
        return jsonResponse({
          data: {
            charge: {
              id: "chg-encounter",
              encounterId: "encounter-current",
              status: "DRAFT",
              settlementStatus: "DRAFT_UNPOSTED",
              currency: "CNY",
              chargeTotalMinor: 3000,
              postedChargeTotalMinor: 0,
              paidTotalMinor: 0,
              refundedTotalMinor: 0,
              outstandingMinor: 3000,
              businessDate: "2026-09-11",
              lines: [
                {
                  lineId: "line-1",
                  serviceItemId: "consultation",
                  serviceCodeSnapshot: "CONSULT",
                  serviceNameSnapshot: "普通门诊",
                  erpItemCode: "ERP-CONSULT",
                  priceListVersion: "v1",
                  priceSource: "ERPNEXT_ITEM_PRICE",
                  quantityDecimal: "1",
                  unitAmountMinor: 3000,
                  lineAmountMinor: 3000,
                },
              ],
              payments: [],
              refunds: [],
            },
          },
        });
      }
      return jsonResponse({ error: { code: "NOT_FOUND" } }, false);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<BillingPanel encounterId="encounter-current" />);
    await screen.findByText("经营收费来源已就绪");
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    await screen.findByText(/欠款 ¥30.00/);
    expect(screen.getByText("普通门诊")).toBeInTheDocument();
    expect(screen.getByText(/草稿未过账/)).toBeInTheDocument();
    expect(screen.queryByText("consultation")).not.toBeInTheDocument();

    const createCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/v1/billing/charges") && init?.method === "POST",
    );
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      encounterId: "encounter-current",
    });
  });

  it("shows the explicit unconfigured source state without billing data or actions", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes("/health/ready")) {
        return Promise.resolve(
          jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
        );
      }
      if (String(url).includes("/v1/billing/service-items")) {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "BILLING_PROVIDER_UNCONFIGURED",
                message: "经营收费来源尚未配置。",
              },
            },
            false,
          ),
        );
      }
      return Promise.resolve(
        jsonResponse(
          {
            error: { code: "UNCONFIGURED", message: "未配置" },
          },
          false,
        ),
      );
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("收支");

    expect(
      await screen.findByRole("region", { name: "经营收费" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "经营收费" }),
    ).toBeInTheDocument();
    expect(screen.getByText("经营收费来源尚未配置")).toBeInTheDocument();
    expect(
      screen.getByText(
        "当前不显示服务项目、收费记录或日报数据。临床接诊、病历和处方流程不受影响。",
      ),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/v1/billing/service-items"),
      ),
    ).toBe(true);
    expect(screen.queryByText("今日收入")).not.toBeInTheDocument();
    expect(screen.queryByText(/现金/)).not.toBeInTheDocument();
    expect(screen.queryByText(/利润/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /记入收费|确认收费|作废|支付|退款/,
      }),
    ).not.toBeInTheDocument();
  });

  it("creates a charge from ERP prices and records a cash payment", async () => {
    const charge = {
      id: "chg-1",
      status: "DRAFT",
      settlementStatus: "DRAFT_UNPOSTED",
      currency: "CNY",
      chargeTotalMinor: 3000,
      postedChargeTotalMinor: 0,
      paidTotalMinor: 0,
      outstandingMinor: 3000,
      businessDate: "2026-09-08",
      refundedTotalMinor: 0,
      lines: [
        {
          lineId: "line-1",
          serviceItemId: "consultation",
          serviceCodeSnapshot: "CONSULT",
          serviceNameSnapshot: "普通门诊",
          erpItemCode: "ITEM-CONSULT",
          priceListVersion: "aci0129-erpnext-item-price-v1",
          priceSource: "ERPNEXT_ITEM_PRICE",
          quantityDecimal: "1",
          unitAmountMinor: 3000,
          lineAmountMinor: 3000,
        },
      ],
      payments: [],
      refunds: [],
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/health/")) {
        return jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        });
      }
      if (String(url).includes("/billing/service-items")) {
        return jsonResponse({
          data: {
            serviceItems: [
              {
                id: "consultation",
                code: "CONSULT",
                displayName: "普通门诊",
                active: true,
                currency: "CNY",
                defaultUnitAmountMinor: 3000,
                providerReference: "erpnext:item-price:ITEM-CONSULT:v1",
              },
            ],
          },
        });
      }
      if (
        String(url).endsWith("/v1/billing/charges") &&
        init?.method === "POST"
      ) {
        return jsonResponse({ data: { charge } });
      }
      if (String(url).includes("/post")) {
        return jsonResponse({
          data: {
            charge: {
              ...charge,
              status: "POSTED",
              settlementStatus: "UNPAID",
              postedChargeTotalMinor: 3000,
            },
          },
        });
      }
      if (String(url).includes("/payments")) {
        return jsonResponse({
          data: {
            charge: {
              ...charge,
              status: "POSTED",
              settlementStatus: "PAID",
              postedChargeTotalMinor: 3000,
              paidTotalMinor: 3000,
              outstandingMinor: 0,
              payments: [
                {
                  paymentId: "pay-1",
                  method: "CASH",
                  amountMinor: 3000,
                  receivedAt: "2026-09-08T02:00:00.000Z",
                },
              ],
            },
          },
        });
      }
      return jsonResponse({ error: { code: "NOT_FOUND" } }, false);
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("收支");

    expect(await screen.findByText("经营收费来源已就绪")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "创建收费单" }));
    expect(await screen.findByText(/欠款 ¥30.00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "过账收费单" }));
    expect(
      await screen.findByRole("button", { name: "登记付款" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "付款金额" }), {
      target: { value: "3000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登记付款" }));
    expect(await screen.findByText(/欠款 ¥0.00/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "登记退款" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "查看今日日结" }),
    ).toBeInTheDocument();
  });
});

describe("Clinic Admin read-only page", () => {
  it("shows configured clinic data, existing staff projections, and UI-only capability scope", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            profile: {
              state: "configured",
              profile: {
                displayName: "春和诊所",
                timezone: "Asia/Shanghai",
                phone: "010-12345678",
                addressText: "北京市朝阳区示例路 1 号",
              },
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            staff: {
              state: "available",
              staff: [
                {
                  membershipId: "membership-doctor-1",
                  displayName: "张医生",
                  roles: ["DOCTOR"],
                  qualificationSummary: "physician-confirmed",
                  status: "active",
                },
                {
                  membershipId: "membership-nurse-1",
                  displayName: "李护士",
                  roles: ["NURSE"],
                  qualificationSummary: "not-confirmed",
                  status: "active",
                },
              ],
              asOf: "2026-08-24T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            capabilityScope: {
              state: "configured",
              scope: {
                drugCatalogVisible: true,
                inventoryStatusVisible: false,
                billingShellVisible: true,
              },
            },
          },
        }),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("诊所管理");

    expect(
      await screen.findByRole("heading", { name: "诊所管理" }),
    ).toBeInTheDocument();
    expect(screen.getByText("春和诊所")).toBeInTheDocument();
    expect(
      await screen.findByText("资料草稿读取来源尚未配置。"),
    ).toBeInTheDocument();
    expect(screen.getByText("Asia/Shanghai")).toBeInTheDocument();
    expect(screen.getByText("张医生")).toBeInTheDocument();
    expect(screen.getByText("李护士")).toBeInTheDocument();
    expect(screen.getByText("资格：医师资格已确认")).toBeInTheDocument();
    expect(screen.getByText("资格：未确认医师资格")).toBeInTheDocument();
    expect(screen.getByText("configured")).toBeInTheDocument();
    expect(screen.getByText("药品目录")).toBeInTheDocument();
    expect(screen.getAllByText("可见")).toHaveLength(2);
    expect(screen.getByText("隐藏")).toBeInTheDocument();
    expect(
      screen.getByText(
        "此范围只决定 UI 模块是否显示；不会授予权限、改变临床资格，或影响 AI 安全、审计和人工确认。",
      ),
    ).toBeInTheDocument();
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/clinic-admin/profile");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/clinic-admin/staff");
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "/api/v1/clinic-admin/capability-scope",
    );
    expect(
      screen.queryByRole("button", {
        name: /编辑诊所|保存资料|新增人员|邀请用户|角色管理|修改资格|保存范围/,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows not-configured and unavailable states without inventing staff or write actions", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: { profile: { state: "not-configured", profile: null } },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "STAFF_ROSTER_READER_UNCONFIGURED",
              message: "工作人员名单读取来源尚未配置。",
            },
          },
          false,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            capabilityScope: {
              state: "implicit-default",
              scope: {
                drugCatalogVisible: false,
                inventoryStatusVisible: false,
                billingShellVisible: false,
              },
            },
          },
        }),
      );
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<App />);
    await screen.findByText("● 临床平台连接正常");
    openWorkspaceNav("诊所管理");

    expect(await screen.findByText("诊所资料尚未配置")).toBeInTheDocument();
    expect(
      await screen.findByText("资料草稿读取来源尚未配置。"),
    ).toBeInTheDocument();
    expect(screen.getByText("工作人员名单暂不可用")).toBeInTheDocument();
    expect(
      screen.getByText("工作人员名单读取来源尚未配置。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("不会以空名单替代未知的人员来源状态。"),
    ).toBeInTheDocument();
    expect(screen.getByText("implicit-default")).toBeInTheDocument();
    expect(screen.getAllByText("隐藏")).toHaveLength(3);
    expect(screen.queryByText("张医生")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /编辑诊所|保存资料|新增人员|邀请用户|角色管理|修改资格|保存范围/,
      }),
    ).not.toBeInTheDocument();
  });
});

describe("Today task board", () => {
  it("shows unconfigured empty copy until a projection source is available", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn().mockResolvedValue(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        ),
      ),
    );

    render(<App />);
    expect(await screen.findByText("待确认病历")).toBeInTheDocument();
    expect(screen.getAllByText("未配置").length).toBeGreaterThan(0);
    expect(await screen.findByText("今天还没有接诊记录")).toBeInTheDocument();
  });

  it("renders aggregated open work without clinical or financial bodies", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/api/health/ready")) {
        return Promise.resolve(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        );
      }
      if (url.includes("/v1/ops/today-board")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              board: {
                contractVersion: "aci0183-today-board-v2",
                clinicTimezone: "Asia/Shanghai",
                sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
                businessDate: "2026-09-08",
                counts: {
                  waitingIntake: 1,
                  noteUnsigned: 1,
                  rxUnsigned: 0,
                  chargePending: 1,
                  dispensePending: 1,
                  followUp: 1,
                  exceptions: 1,
                },
                buckets: {
                  waitingIntake: [
                    {
                      id: "t-in",
                      kind: "WAITING_INTAKE",
                      sourceKind: "ENCOUNTER",
                      sourceId: "enc-open",
                      encounterId: "enc-open",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:00:00.000Z",
                    },
                  ],
                  noteUnsigned: [
                    {
                      id: "t-note",
                      kind: "NOTE_UNSIGNED",
                      sourceKind: "NOTE",
                      sourceId: "note-1",
                      encounterId: "enc-1",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:01:00.000Z",
                    },
                  ],
                  rxUnsigned: [],
                  chargePending: [
                    {
                      id: "t-ch",
                      kind: "CHARGE_PENDING",
                      sourceKind: "CHARGE",
                      sourceId: "chg-1",
                      encounterId: "enc-1",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:02:00.000Z",
                    },
                  ],
                  dispensePending: [
                    {
                      id: "t-d",
                      kind: "DISPENSE_PENDING",
                      sourceKind: "DISPENSE",
                      sourceId: "disp-1",
                      encounterId: "enc-1",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:03:00.000Z",
                    },
                  ],
                  followUp: [
                    {
                      id: "t-fu",
                      kind: "FOLLOW_UP",
                      sourceKind: "FOLLOW_UP_TASK",
                      sourceId: "follow-up-1",
                      encounterId: "enc-1",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:03:30.000Z",
                    },
                  ],
                  exceptions: [
                    {
                      id: "t-ex",
                      kind: "EXCEPTION",
                      exceptionCode: "PRINT_FAILED",
                      sourceKind: "PRINT",
                      sourceId: "print-1",
                      encounterId: "enc-1",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:04:00.000Z",
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      if (url.includes("/v1/ops/inventory-reminders")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              board: {
                contractVersion: "aci0184-inventory-reminders-v1",
                clinicTimezone: "Asia/Shanghai",
                sourceOfTruth: "ERPNEXT_MARLEY",
                informationalOnly: true,
                nearExpiryWindowDays: 30,
                asOfDate: "2026-09-08",
                catalogStatus: "CONFIGURED",
                counts: {
                  nearExpiry: 1,
                  expiredAvailable: 0,
                  quarantined: 0,
                },
                reminders: [
                  {
                    kind: "NEAR_EXPIRY",
                    erpItemCode: "SYNTH-DRUG-A",
                    batchId: "batch-near",
                    batchNumber: "LOT-NEAR",
                    warehouseCode: "WH-A",
                    expiryDate: "2026-09-20",
                  },
                ],
              },
            },
          }),
        );
      }
      if (url.includes("/v1/doctor-workspace/visit-headers")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              headers: ["enc-open", "enc-1"].map((encounterId) => ({
                encounterId,
                patient: {
                  id: "pat-1",
                  displayName: "张三",
                  identityConfirmation: "not-recorded",
                },
                encounter: {
                  id: encounterId,
                  patientId: "pat-1",
                  status: "in-progress",
                  startedAt: "2026-09-08T01:00:00.000Z",
                },
              })),
            },
          }),
        );
      }
      const workspaceMatch = String(url).match(
        /\/v1\/encounters\/([^/]+)\/workspace/,
      );
      if (workspaceMatch) {
        const encounterId = workspaceMatch[1] ?? "enc-open";
        return Promise.resolve(
          jsonResponse({
            data: {
              workspace: {
                patient: {
                  id: "pat-1",
                  displayName: "张三",
                  identityConfirmation: "not-recorded",
                },
                currentEncounter: {
                  id: encounterId,
                  patientId: "pat-1",
                  status: "in-progress",
                  startedAt: "2026-09-08T01:00:00.000Z",
                },
                clinicId: "clinic-local",
                history: [],
              },
            },
          }),
        );
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: { history: emptyClinicalHistory("enc-1", "pat-1") },
          }),
        );
      }
      if (url.includes("/billing-status")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              status: {
                encounterId: "enc-1",
                status: "NOT_STARTED",
                chargeCount: 0,
              },
            },
          }),
        );
      }
      if (url.includes("/note-draft")) {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.includes("/ai-drafts")) {
        return Promise.resolve(jsonResponse({ data: { draft: null } }));
      }
      if (url.includes("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({ data: { prescription: null, uiCopy: {} } }),
        );
      }
      return Promise.resolve(jsonResponse({ data: {} }));
    });
    vi.stubGlobal("fetch", ignoreDeviceMap(fetchMock));

    render(<App />);
    expect(await screen.findByText("待处理患者")).toBeInTheDocument();
    expect(screen.getAllByText("1 人").length).toBeGreaterThan(0);
    expect((await screen.findAllByText("待确认病历")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("1 份")).toBeInTheDocument();
    expect((await screen.findAllByText("张三")).length).toBeGreaterThan(0);
    expect(screen.queryByText("pat-1")).not.toBeInTheDocument();
    expect(screen.queryByText(/患者 pat-1/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "＋ 直接接诊" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /继续接诊 张三/ }).length,
    ).toBeGreaterThan(0);
    expect(await screen.findByText("打印失败")).toBeInTheDocument();
    expect(screen.getByText("待随访")).toBeInTheDocument();
    expect(screen.getByText("工作视图，不是病历事实源")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("按任务类型筛选"), {
      target: { value: "rxUnsigned" },
    });
    expect(
      screen.getByText("当前筛选条件下没有待处理任务"),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("按任务类型筛选"), {
      target: { value: "all" },
    });
    expect(screen.queryByText("主诉发热")).not.toBeInTheDocument();
    expect(screen.queryByText("¥30.00")).not.toBeInTheDocument();
    expect(
      await screen.findByText(
        "近效期 · SYNTH-DRUG-A · 批次 LOT-NEAR · 效期 2026-09-20",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "库存效期提醒是经营只读信息，不是发药、处方或安全检查。",
      ),
    ).toBeInTheDocument();
  });

  it("opens the existing encounter from the today table instead of Quick Visit", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/api/health/ready")) {
        return Promise.resolve(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        );
      }
      if (url.includes("/v1/ops/today-board")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              board: {
                contractVersion: "aci0183-today-board-v2",
                clinicTimezone: "Asia/Shanghai",
                sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
                businessDate: "2026-09-08",
                counts: {
                  waitingIntake: 1,
                  noteUnsigned: 0,
                  rxUnsigned: 0,
                  chargePending: 0,
                  dispensePending: 0,
                  followUp: 0,
                  exceptions: 0,
                },
                buckets: {
                  waitingIntake: [
                    {
                      id: "t-in",
                      kind: "WAITING_INTAKE",
                      sourceKind: "ENCOUNTER",
                      sourceId: "enc-open",
                      encounterId: "enc-open",
                      patientId: "pat-1",
                      openedAt: "2026-09-08T01:00:00.000Z",
                    },
                  ],
                  noteUnsigned: [],
                  rxUnsigned: [],
                  chargePending: [],
                  dispensePending: [],
                  followUp: [],
                  exceptions: [],
                },
              },
            },
          }),
        );
      }
      if (url.includes("/v1/ops/inventory-reminders")) {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "INVENTORY_REMINDERS_UNCONFIGURED",
                message: "库存效期提醒尚未配置。",
              },
            },
            false,
          ),
        );
      }
      if (url.includes("/v1/doctor-workspace/visit-headers")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              headers: ["enc-open"].map((encounterId) => ({
                encounterId,
                patient: {
                  id: "pat-1",
                  displayName: "张三",
                  identityConfirmation: "not-recorded",
                },
                encounter: {
                  id: encounterId,
                  patientId: "pat-1",
                  status: "in-progress",
                  startedAt: "2026-09-08T01:00:00.000Z",
                },
              })),
            },
          }),
        );
      }
      const workspaceMatch = String(url).match(
        /\/v1\/encounters\/([^/]+)\/workspace/,
      );
      if (workspaceMatch) {
        const encounterId = workspaceMatch[1] ?? "enc-open";
        return Promise.resolve(
          jsonResponse({
            data: {
              workspace: {
                patient: {
                  id: "pat-1",
                  displayName: "张三",
                  identityConfirmation: "not-recorded",
                },
                currentEncounter: {
                  id: encounterId,
                  patientId: "pat-1",
                  status: "in-progress",
                  startedAt: "2026-09-08T01:00:00.000Z",
                },
                clinicId: "clinic-local",
                history: [],
              },
            },
          }),
        );
      }
      if (url.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: { history: emptyClinicalHistory("enc-open", "pat-1") },
          }),
        );
      }
      if (url.includes("/billing-status")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              status: {
                encounterId: "enc-open",
                status: "NOT_STARTED",
                chargeCount: 0,
              },
            },
          }),
        );
      }
      if (url.includes("/note-draft")) {
        return Promise.resolve(jsonResponse({ data: { note: null } }));
      }
      if (url.includes("/ai-drafts")) {
        return Promise.resolve(jsonResponse({ data: { draft: null } }));
      }
      if (url.includes("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({ data: { prescription: null, uiCopy: {} } }),
        );
      }
      return Promise.resolve(jsonResponse({ data: {} }));
    });
    vi.stubGlobal("fetch", ignoreDeviceMap(fetchMock));

    render(<App />);
    expect(
      (await screen.findAllByRole("button", { name: /继续接诊 张三/ })).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "＋ 直接接诊" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole("button", { name: /继续接诊 张三/ })[0]!,
    );
    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "直接接诊" }),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("病历与诊断")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^病历与诊断/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^处方/ })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^收费与发药/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /处理阻断后结束接诊/ }),
    ).toBeInTheDocument();
    const returnToBoard = screen.getByRole("button", {
      name: "← 返回接诊看板",
    });
    expect(returnToBoard.closest(".visit-patient-strip")).not.toBeNull();
    expect(screen.getByText("过敏史待核实")).toBeInTheDocument();
    expect(screen.getByText("诊断待确认")).toBeInTheDocument();
    expect(screen.queryByText("无过敏")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "生命体征" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "过敏史" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "临床安全引擎" }),
    ).toBeInTheDocument();
    expect(document.querySelector(".visit-action-bar")).not.toBeNull();
    expect(document.querySelector(".visit-workflow-details")).not.toBeNull();
    expect(screen.queryByText("pat-1")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "开始接诊 张三" }),
    ).not.toBeInTheDocument();
    fireEvent.click(returnToBoard);
    expect(
      await screen.findByRole("button", { name: "＋ 直接接诊" }),
    ).toBeInTheDocument();
    expect(screen.getByText("待处理患者")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "完成接诊" }),
    ).not.toBeInTheDocument();
  });

  it("asks to confirm leaving when the visit note is unsaved and does not store the draft locally", async () => {
    const onLeaveVisit = vi.fn();
    const leavePrompt =
      "有未保存的病历或处方草稿。返回看板不会自动保存，是否离开？";
    const leaveAnswers = [false, true];
    const confirm = vi.spyOn(window, "confirm");
    confirm.mockImplementation((message?: string) => {
      if (message === leavePrompt) {
        return leaveAnswers.shift() ?? false;
      }
      return true;
    });
    confirm.mockClear();
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
        onLeaveVisit={onLeaveVisit}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "← 返回接诊看板" }));
    expect(confirm).not.toHaveBeenCalledWith(leavePrompt);
    expect(onLeaveVisit).toHaveBeenCalledTimes(1);
    onLeaveVisit.mockClear();

    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽两天" },
    });
    fireEvent.click(screen.getByRole("button", { name: "← 返回接诊看板" }));
    expect(confirm).toHaveBeenCalledWith(leavePrompt);
    expect(onLeaveVisit).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "← 返回接诊看板" }));
    expect(onLeaveVisit).toHaveBeenCalledTimes(1);
  });

  it("asks to confirm before opening Quick Visit when the visit note is unsaved", async () => {
    const onOpenQuickVisit = vi.fn();
    const prompt =
      "有未保存的病历或处方草稿。开始另一位患者不会自动保存，是否继续？";
    const confirm = vi.spyOn(window, "confirm");
    confirm.mockImplementation((message?: string) => {
      if (message === prompt) return false;
      return true;
    });
    confirm.mockClear();
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
        onOpenQuickVisit={onOpenQuickVisit}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽两天" },
    });
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    expect(confirm).toHaveBeenCalledWith(prompt);
    expect(onOpenQuickVisit).not.toHaveBeenCalled();
  });

  it("binds V4 visit chrome to real facts instead of decorative demo content", async () => {
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    const onOpenManualPrescription = vi.fn();
    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
        onOpenManualPrescription={onOpenManualPrescription}
      />,
    );

    expect(await screen.findByText("未建立已确认生命体征")).toBeInTheDocument();
    expect(screen.queryByText("132/85")).not.toBeInTheDocument();
    expect(
      screen.queryByText("盐酸氨溴索口服溶液 (100ml:0.3g)"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("全部检测通过 (3/3)")).not.toBeInTheDocument();
    expect(
      screen.queryByText("云端实时同步 · 草稿就绪"),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText("未评估或未完成，不会显示安全通过").length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText("查体 / 客观检查")).toBeInTheDocument();
    expect(
      screen.getByLabelText("诊断评估（草稿，非正式诊断确认）"),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByLabelText("查体 / 客观检查")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "＋ 一键填常规阴性" }));
    expect(screen.getByLabelText("查体 / 客观检查")).toHaveValue(
      "咽部充血(-)，双肺呼吸音清，未闻及干湿性啰音，心律齐，腹软无压痛。",
    );

    fireEvent.click(screen.getByRole("button", { name: "前往处方开立" }));
    expect(screen.getByText("当前接诊处方")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "✍️ 就地开具/修改处方" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("其他处方查看方式"));
    expect(
      screen.queryByPlaceholderText(/输入药品拼音首字母/),
    ).not.toBeInTheDocument();
    const manualButtons = screen.getAllByRole("button", {
      name: "前往手工开方（处方签署）",
    });
    const manual = manualButtons[0];
    if (!manual) {
      throw new Error("missing visible manual prescription entry");
    }
    fireEvent.click(manual);
    expect(onOpenManualPrescription).toHaveBeenCalledTimes(1);
  });
});

describe("Doctor Web login and patient-search accessibility", () => {
  it("shows a labeled font-size control and opens patient search from the workspace", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn().mockResolvedValue(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        ),
      ),
    );

    render(<App />);

    expect(await screen.findByText("字号")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "标准 16 像素" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    expect(
      screen.getByRole("dialog", { name: "直接接诊" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("姓名")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "直接接诊" }),
    ).not.toBeInTheDocument();
  });
});

describe("four-role workspace shell", () => {
  it("keeps SOLO doctors on clinical intake and switches perspectives without 7 mixed tabs", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn().mockResolvedValue(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        ),
      ),
    );

    render(<App />);
    expect(await screen.findByText("● 临床平台连接正常")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "今日接诊" }),
    ).toBeInTheDocument();
    expect(document.querySelector(".nav-icon")).not.toBeNull();
    expect(document.querySelector(".nav-dot")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "知识库" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "首页" }),
    ).not.toBeInTheDocument();

    const mobileMenu = screen.getByRole("button", { name: "展开主导航" });
    fireEvent.click(mobileMenu);
    expect(screen.getByRole("button", { name: "收起主导航" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "药品" }));
    expect(screen.getByRole("button", { name: "展开主导航" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(
      await screen.findByRole("heading", { name: "药品目录" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "诊所设置" }));
    expect(
      await screen.findByRole("heading", { name: "诊所管理" }),
    ).toBeInTheDocument();
  });

  it("renders nurse, clinic-admin and platform-admin shells without prescription signing copy as the home view", async () => {
    vi.stubGlobal(
      "fetch",
      ignoreTodayBoard(
        vi.fn().mockResolvedValue(
          jsonResponse({
            status: "ok",
            checks: { clinicalPlatform: "ok" },
          }),
        ),
      ),
    );

    const { rerender } = render(<App workspaceRole="NURSE" />);
    expect(await screen.findByText("早上好，护士")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "候诊排队" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "临床接诊" }),
    ).not.toBeInTheDocument();

    rerender(<App workspaceRole="CLINIC_ADMIN" />);
    expect(
      await screen.findByRole("heading", { name: "诊所管理" }),
    ).toBeInTheDocument();

    rerender(<App workspaceRole="PLATFORM_ADMIN" />);
    expect(
      await screen.findByRole("heading", { name: "诊所管理" }),
    ).toBeInTheDocument();
    expect(screen.getByText("不含患者数据")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "＋ 直接接诊" }),
    ).not.toBeInTheDocument();
  });

  it("automatically triggers prescription safety evaluation when safety facts are confirmed after draft is loaded", async () => {
    let evaluationCalls = 0;
    let evalIdempotencyKey: string | null = null;
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };

    const draftWithDrugs = {
      id: "rx-draft-1",
      encounterId: "encounter-current",
      patientId: "patient-7",
      status: "DRAFT" as const,
      version: 1,
      lines: [
        {
          lineId: "line-1",
          catalogItemId: "catalog-1",
          drugCode: "DRUG-AMO-01",
          drugDisplayName: "阿莫西林胶囊",
          allergenCodes: ["AMOXICILLIN"],
          doseAmount: "0.5",
          doseUnit: "g" as const,
          route: "oral" as const,
          frequency: "tid" as const,
          durationDays: "3",
          totalQuantity: "1",
          dispensingUnit: "capsule" as const,
        },
      ],
      updatedAt: "2026-08-22T00:03:00.000Z",
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (urlStr.includes("/prescription-draft/evaluate")) {
        evaluationCalls++;
        evalIdempotencyKey =
          (init?.headers as Record<string, string>)?.["Idempotency-Key"] ??
          null;
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: draftWithDrugs,
              evaluation: {
                passed: true,
                overallOutcome: "PASSED",
                findings: [],
              },
            },
          }),
        );
      }
      if (urlStr.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: draftWithDrugs,
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                signedStatus: "已签署正式处方",
                saveAction: "保存处方草稿",
                signAction: "签署正式处方",
              },
            },
          }),
        );
      }
      if (urlStr.includes("/safety-observations") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              observations: [{ id: "obs-1", status: "final" }],
              allergy: { id: "al-1", verificationStatus: "confirmed" },
            },
          }),
        );
      }
      if (urlStr.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
                allergies: {
                  availability: "CONFIRMED_FACT",
                  items: [{ id: "al-1", summary: "无已知过敏" }],
                },
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);
    fireEvent.click(await screen.findByRole("button", { name: /^处方/ }));

    expect((await screen.findAllByText("阿莫西林胶囊")).length).toBeGreaterThan(
      0,
    );
    expect(evaluationCalls).toBe(0);

    const allergyCheckbox = screen.getByLabelText("已核实无已知过敏");
    fireEvent.click(allergyCheckbox);
    const confirmFactsBtn = screen.getByRole("button", {
      name: "核实接诊安全事实",
    });
    fireEvent.click(confirmFactsBtn);

    await waitFor(() => {
      expect(evaluationCalls).toBe(1);
    });
    expect(evalIdempotencyKey).toBeTruthy();

    await new Promise((r) => setTimeout(r, 50));
    expect(evaluationCalls).toBe(1);
  });

  it("automatically triggers prescription safety evaluation when safety facts are confirmed first and draft loads after", async () => {
    let evaluationCalls = 0;
    let evalIdempotencyKey: string | null = null;
    let resolveDraft: (() => void) | undefined;
    const draftPromise = new Promise<void>((resolve) => {
      resolveDraft = resolve;
    });

    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };

    const draftWithDrugs = {
      id: "rx-draft-2",
      encounterId: "encounter-current",
      patientId: "patient-7",
      status: "DRAFT" as const,
      version: 1,
      lines: [
        {
          lineId: "line-2",
          catalogItemId: "catalog-2",
          drugCode: "DRUG-CEF-02",
          drugDisplayName: "头孢克肟胶囊",
          allergenCodes: ["CEPHALOSPORIN"],
          doseAmount: "0.1",
          doseUnit: "g" as const,
          route: "oral" as const,
          frequency: "bid" as const,
          durationDays: "3",
          totalQuantity: "1",
          dispensingUnit: "capsule" as const,
        },
      ],
      updatedAt: "2026-08-22T00:03:00.000Z",
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (urlStr.includes("/prescription-draft/evaluate")) {
        evaluationCalls++;
        evalIdempotencyKey =
          (init?.headers as Record<string, string>)?.["Idempotency-Key"] ??
          null;
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: draftWithDrugs,
              evaluation: {
                passed: true,
                overallOutcome: "PASSED",
                findings: [],
              },
            },
          }),
        );
      }
      if (urlStr.endsWith("/prescription-draft")) {
        return draftPromise.then(() =>
          jsonResponse({
            data: {
              prescription: draftWithDrugs,
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                signedStatus: "已签署正式处方",
                saveAction: "保存处方草稿",
                signAction: "签署正式处方",
              },
            },
          }),
        );
      }
      if (urlStr.includes("/safety-observations") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              observations: [{ id: "obs-2", status: "final" }],
              allergy: { id: "al-2", verificationStatus: "confirmed" },
            },
          }),
        );
      }
      if (urlStr.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
                allergies: {
                  availability: "CONFIRMED_FACT",
                  items: [{ id: "al-2", summary: "无已知过敏" }],
                },
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();

    const allergyCheckbox = screen.getByLabelText("已核实无已知过敏");
    fireEvent.click(allergyCheckbox);
    const confirmFactsBtn = screen.getByRole("button", {
      name: "核实接诊安全事实",
    });
    fireEvent.click(confirmFactsBtn);

    await screen.findByText("✓ 已核实本次安全事实");
    expect(evaluationCalls).toBe(0);

    resolveDraft!();

    await waitFor(() => {
      expect(evaluationCalls).toBe(1);
    });
    expect(evalIdempotencyKey).toBeTruthy();

    await new Promise((r) => setTimeout(r, 50));
    expect(evaluationCalls).toBe(1);
  });

  it("keeps prescription unsigned and non-repeatable when safety evaluation fails", async () => {
    let evaluationCalls = 0;
    const workspace = {
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "recorded" as const,
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress" as const,
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    };

    const draftWithDrugs = {
      id: "rx-draft-3",
      encounterId: "encounter-current",
      patientId: "patient-7",
      status: "DRAFT" as const,
      version: 1,
      lines: [
        {
          lineId: "line-3",
          catalogItemId: "catalog-3",
          drugCode: "DRUG-AMO-03",
          drugDisplayName: "阿莫西林胶囊",
          allergenCodes: ["AMOXICILLIN"],
          doseAmount: "0.5",
          doseUnit: "g" as const,
          route: "oral" as const,
          frequency: "tid" as const,
          durationDays: "3",
          totalQuantity: "1",
          dispensingUnit: "capsule" as const,
        },
      ],
      updatedAt: "2026-08-22T00:03:00.000Z",
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes("/workspace")) {
        return Promise.resolve(jsonResponse({ data: { workspace } }));
      }
      if (urlStr.includes("/prescription-draft/evaluate")) {
        evaluationCalls++;
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: "SAFETY_ENGINE_UNAVAILABLE",
                message: "安全核验服务异常，无法放行签署。",
              },
            },
            false,
          ),
        );
      }
      if (urlStr.endsWith("/prescription-draft")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              prescription: draftWithDrugs,
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                signedStatus: "已签署正式处方",
                saveAction: "保存处方草稿",
                signAction: "签署正式处方",
              },
            },
          }),
        );
      }
      if (urlStr.includes("/safety-observations") && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            data: {
              observations: [{ id: "obs-3", status: "final" }],
              allergy: { id: "al-3", verificationStatus: "confirmed" },
            },
          }),
        );
      }
      if (urlStr.includes("/clinical-history")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              history: {
                ...emptyClinicalHistory(),
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", ignoreTodayBoard(fetchMock));

    render(<DoctorWorkspacePanel encounter={workspace.currentEncounter} />);

    expect((await screen.findAllByText("阿莫西林胶囊")).length).toBeGreaterThan(
      0,
    );

    const allergyCheckbox = screen.getByLabelText("已核实无已知过敏");
    fireEvent.click(allergyCheckbox);
    const confirmFactsBtn = screen.getByRole("button", {
      name: "核实接诊安全事实",
    });
    fireEvent.click(confirmFactsBtn);

    await waitFor(() => {
      expect(evaluationCalls).toBe(1);
    });

    expect(
      await screen.findByText("安全核验服务异常，无法放行签署。"),
    ).toBeInTheDocument();

    const signBtn = screen.getByRole("button", { name: "签署正式处方" });
    expect(signBtn).toBeDisabled();

    await new Promise((r) => setTimeout(r, 50));
    expect(evaluationCalls).toBe(1);
  });
});
