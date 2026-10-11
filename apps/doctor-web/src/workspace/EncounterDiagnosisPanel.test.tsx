import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EncounterDiagnosisPanel } from "./EncounterDiagnosisPanel";

const confirmEncounterCondition = vi.fn();
const listDiagnosisCatalogVersions = vi.fn();
const searchFormalDiagnosisCatalog = vi.fn();

vi.mock("../api/clinic-api", () => ({
  confirmEncounterCondition: (...args: unknown[]) =>
    confirmEncounterCondition(...args),
  listDiagnosisCatalogVersions: (...args: unknown[]) =>
    listDiagnosisCatalogVersions(...args),
  searchFormalDiagnosisCatalog: (...args: unknown[]) =>
    searchFormalDiagnosisCatalog(...args),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("official catalog choice and original confirmation recovery", () => {
  const release = {
    id: "fixture-release",
    version: 2,
    datasetVersion: "SYNTHETIC-2022",
    reviewStatus: "APPROVED",
  };
  const selection = {
    releaseId: release.id,
    releaseVersion: 2,
    sourceSha256: "a".repeat(64),
    previewSha256: "b".repeat(64),
    datasetVersion: release.datasetVersion,
    medicalProfileVersion: 3,
    sourceRow: 120,
    cosignId: "fixture-cosign",
  };
  const entry = {
    system: "urn:ai-clinic:nhc-icd10-clinical:2.0",
    code: "K04.000",
    display: "合成完整目录诊断",
    catalogSelection: selection,
  };
  const profile = {
    configured: true,
    medicineType: "WESTERN" as const,
    rxModes: [],
    knowledgeDomains: [],
    safetyRulePacks: [],
    knowledgeProfileId: "fixture",
    diagnosisSystems: [entry.system],
    unconfiguredBanner: null,
    version: 3,
    updatedAt: "2026-10-12T00:00:00Z",
    updatedBy: "fixture-doctor",
  };
  async function choose() {
    await screen.findByRole("option", { name: /SYNTHETIC-2022/ });
    fireEvent.change(screen.getByLabelText("诊断目录版本"), {
      target: { value: release.id },
    });
    fireEvent.change(screen.getByLabelText("完整目录名称或编码"), {
      target: { value: "K04" },
    });
    fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /合成完整目录诊断/ }),
    );
  }
  function setup() {
    window.confirm = vi.fn(() => true);
    listDiagnosisCatalogVersions.mockResolvedValue([release]);
    searchFormalDiagnosisCatalog.mockResolvedValue({
      entries: [entry],
      validUntil: "2099-01-01T00:00:00Z",
    });
    const onReadback = vi.fn();
    const props = {
      currentConfirmedConditions: [],
      onConditionConfirmed: onReadback,
      medicalProfile: profile,
    };
    const view = render(
      <EncounterDiagnosisPanel {...props} encounterId="enc-a" />,
    );
    return { props, view, onReadback };
  }
  it("does not confirm on choice; explicit signature carries exact selection and unknown retry keeps it", async () => {
    confirmEncounterCondition
      .mockRejectedValueOnce(Error("unknown outcome"))
      .mockResolvedValueOnce({});
    const f = setup();
    await choose();
    expect(confirmEncounterCondition).not.toHaveBeenCalled();
    fireEvent.click(
      screen
        .getAllByRole("button", { name: /合成完整目录诊断/ })
        .find((b) => b.classList.contains("v4-dx-golden-pill"))!,
    );
    await screen.findByText(/原诊断确认结果待核实/);
    expect(confirmEncounterCondition.mock.calls[0]?.[1]).toEqual({
      code: [
        { system: entry.system, code: entry.code, display: entry.display },
      ],
      catalogSelection: selection,
    });
    fireEvent.click(screen.getByRole("button", { name: "重新核对原确认" }));
    await waitFor(() => expect(f.onReadback).toHaveBeenCalledOnce());
    expect(confirmEncounterCondition.mock.calls[1]).toEqual(
      confirmEncounterCondition.mock.calls[0],
    );
  });
  it("refresh or encounter switch clears the selected complete-catalog row", async () => {
    const f = setup();
    await choose();
    fireEvent.click(screen.getByRole("button", { name: "刷新目录" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "请先选择诊断" }),
      ).toBeDisabled(),
    );
    await choose();
    f.view.rerender(
      <EncounterDiagnosisPanel {...f.props} encounterId="enc-b" />,
    );
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
  });
  it("medical profile revision clears the complete-catalog selection", async () => {
    const f = setup();
    await choose();
    f.view.rerender(
      <EncounterDiagnosisPanel
        {...f.props}
        encounterId="enc-a"
        medicalProfile={{ ...profile, version: 4 }}
      />,
    );
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
  });
  it("drops a late catalog confirmation after changing encounters", async () => {
    let complete!: () => void;
    confirmEncounterCondition.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    const f = setup();
    await choose();
    fireEvent.click(
      screen
        .getAllByRole("button", { name: /合成完整目录诊断/ })
        .find((b) => b.classList.contains("v4-dx-golden-pill"))!,
    );
    f.view.rerender(
      <EncounterDiagnosisPanel {...f.props} encounterId="enc-b" />,
    );
    await act(async () => complete());
    expect(f.onReadback).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
  });
  it("shows a definite wrong-version refusal, clears the choice and allows a new search", async () => {
    confirmEncounterCondition.mockRejectedValueOnce(
      Object.assign(Error("目录版本已变更"), {
        code: "DIAGNOSIS_CATALOG_SELECTION_CONFLICT",
      }),
    );
    setup();
    await choose();
    fireEvent.click(
      screen
        .getAllByRole("button", { name: /合成完整目录诊断/ })
        .find((b) => b.classList.contains("v4-dx-golden-pill"))!,
    );
    await screen.findByText("目录版本已变更");
    expect(screen.queryByText(/原诊断确认结果待核实/)).toBeNull();
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "刷新目录" })).not.toBeDisabled();
  });
});

describe("W04 diagnosis confirmation context isolation", () => {
  function selectDiagnosis() {
    fireEvent.change(screen.getByLabelText("选择常用诊断"), {
      target: { value: "J06.9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /急性上呼吸道感染/ }));
  }
  it("drops a late success after encounter A to B to A without invoking old readback", async () => {
    window.confirm = vi.fn(() => true);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    confirmEncounterCondition.mockImplementationOnce(() => pending);
    const oldReadback = vi.fn();
    const newReadback = vi.fn();
    const props = {
      currentConfirmedConditions: [],
      profileStatus: "ready" as const,
    };
    const view = render(
      <EncounterDiagnosisPanel
        {...props}
        encounterId="enc-a"
        onConditionConfirmed={oldReadback}
      />,
    );
    selectDiagnosis();
    view.rerender(
      <EncounterDiagnosisPanel
        {...props}
        encounterId="enc-b"
        onConditionConfirmed={newReadback}
      />,
    );
    view.rerender(
      <EncounterDiagnosisPanel
        {...props}
        encounterId="enc-a"
        onConditionConfirmed={newReadback}
      />,
    );
    await act(async () => {
      release();
      await pending;
    });
    expect(oldReadback).not.toHaveBeenCalled();
    expect(newReadback).not.toHaveBeenCalled();
  });
  it("a late failure cannot show an old patient's error or hold the new diagnosis button", async () => {
    window.confirm = vi.fn(() => true);
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((_, fail) => {
      reject = fail;
    });
    confirmEncounterCondition.mockImplementationOnce(() => pending);
    const props = {
      currentConfirmedConditions: [],
      profileStatus: "ready" as const,
      onConditionConfirmed: vi.fn(),
    };
    const view = render(
      <EncounterDiagnosisPanel {...props} encounterId="enc-a" />,
    );
    selectDiagnosis();
    view.rerender(<EncounterDiagnosisPanel {...props} encounterId="enc-b" />);
    fireEvent.change(screen.getByLabelText("选择常用诊断"), {
      target: { value: "J06.9" },
    });
    expect(
      screen.getByRole("button", { name: /急性上呼吸道感染/ }),
    ).not.toBeDisabled();
    await act(async () => {
      reject(new Error("old encounter readback failed"));
      await pending.catch(() => {});
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("a profile loading transition invalidates a pending success and retains original recovery", async () => {
    window.confirm = vi.fn(() => true);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    confirmEncounterCondition.mockImplementationOnce(() => pending);
    const onReadback = vi.fn();
    const props = {
      encounterId: "enc-a",
      currentConfirmedConditions: [],
      onConditionConfirmed: onReadback,
    };
    const view = render(
      <EncounterDiagnosisPanel {...props} profileStatus="ready" />,
    );
    selectDiagnosis();
    view.rerender(
      <EncounterDiagnosisPanel {...props} profileStatus="loading" />,
    );
    expect(
      screen.getByRole("button", { name: "重新核对原确认" }),
    ).toBeDisabled();
    await act(async () => {
      release();
      await pending;
    });
    expect(onReadback).not.toHaveBeenCalled();
    view.rerender(<EncounterDiagnosisPanel {...props} profileStatus="ready" />);
    confirmEncounterCondition.mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole("button", { name: "重新核对原确认" }));
    await waitFor(() => expect(onReadback).toHaveBeenCalledTimes(1));
    expect(confirmEncounterCondition.mock.calls[1]).toEqual(
      confirmEncounterCondition.mock.calls[0],
    );
  });
});

describe("EncounterDiagnosisPanel", () => {
  it("shows the unconfigured banner and still confirms with ICD-10", async () => {
    window.confirm = vi.fn(() => true);
    confirmEncounterCondition.mockResolvedValue({});
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="ready"
        medicalProfile={{
          configured: false,
          medicineType: null,
          rxModes: [],
          knowledgeDomains: [],
          safetyRulePacks: [],
          knowledgeProfileId: null,
          diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
          unconfiguredBanner:
            "医学类型未配置。当前接诊仍按既有 ICD-10 诊断路径。",
          version: 0,
          updatedAt: null,
          updatedBy: null,
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("医学类型未配置");
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
    expect(confirmEncounterCondition).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("选择常用诊断"), {
      target: { value: "J06.9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /急性上呼吸道感染/ }));
    await waitFor(() =>
      expect(confirmEncounterCondition).toHaveBeenCalledWith(
        "enc-1",
        expect.objectContaining({
          code: [
            expect.objectContaining({
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
            }),
          ],
        }),
        expect.stringMatching(/^cond-/),
      ),
    );
  });

  it("disables TCM formal signing and never posts synthetic GB/T codes", async () => {
    window.confirm = vi.fn(() => true);
    confirmEncounterCondition.mockResolvedValue({});
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="ready"
        medicalProfile={{
          configured: true,
          medicineType: "TCM",
          rxModes: [
            "TCM_HERBAL_RX",
            "TCM_PATENT_RX",
            "ACUPUNCTURE",
            "MOXIBUSTION",
          ],
          knowledgeDomains: ["KB-TCM-OFFICIAL"],
          safetyRulePacks: [
            {
              packId: "clinic.p0.tcm-core",
              signed: false,
              productionPinned: false,
            },
          ],
          knowledgeProfileId: "clinic.p0.tcm-default.v1",
          diagnosisSystems: ["urn:cn:gb-t-15657:2021"],
          unconfiguredBanner: null,
          version: 1,
          updatedAt: "2026-09-18T00:00:00.000Z",
          updatedBy: "platform-admin-1",
        }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: /GB\/T 正式目录未导入/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "正式诊断签署入口已停用",
    );
    expect(
      screen.getByRole("button", { name: /正式签署不可用/ }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /正式签署不可用/ }));
    expect(confirmEncounterCondition).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /感冒病/ }),
    ).not.toBeInTheDocument();
  });

  it("does not assume ICD-10 when medical profile loading fails", () => {
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="error"
        profileError="诊所医学类型读取失败"
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("读取失败");
    expect(
      screen.getByRole("button", { name: /正式签署不可用/ }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /急性上呼吸道感染/ }),
    ).not.toBeInTheDocument();
  });
});

it("W04 an uncertain confirmation blocks a new signature and retries the original payload/key", async () => {
  window.confirm = vi.fn(() => true);
  const onReadback = vi.fn();
  confirmEncounterCondition
    .mockRejectedValueOnce(new Error("timeout after possible success"))
    .mockResolvedValueOnce({});
  render(
    <EncounterDiagnosisPanel
      encounterId="enc-1"
      currentConfirmedConditions={[]}
      onConditionConfirmed={onReadback}
    />,
  );
  fireEvent.change(screen.getByLabelText("选择常用诊断"), {
    target: { value: "J06.9" },
  });
  fireEvent.click(screen.getByRole("button", { name: /急性上呼吸道感染/ }));
  const blockedNotice = await screen.findByText(/原诊断确认结果待核实/);
  expect(blockedNotice.closest("details")).toBeNull();
  expect(
    screen.getByRole("button", { name: "重新核对原确认" }).closest("details"),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: /急性上呼吸道感染/ }),
  ).toBeDisabled();
  expect(screen.getByLabelText("选择常用诊断")).toBeDisabled();
  expect(onReadback).not.toHaveBeenCalled();
  const first = confirmEncounterCondition.mock.calls[0];
  fireEvent.click(screen.getByRole("button", { name: "重新核对原确认" }));
  await waitFor(() => expect(onReadback).toHaveBeenCalledTimes(1));
  expect(confirmEncounterCondition.mock.calls[1]).toEqual(first);
  expect(window.confirm).toHaveBeenCalledTimes(2);
});

it("a pre-write rejection during original recovery cannot clear an earlier uncertain result", async () => {
  window.confirm = vi.fn(() => true);
  confirmEncounterCondition
    .mockRejectedValueOnce(new Error("network outcome unknown"))
    .mockRejectedValueOnce(
      Object.assign(new Error("catalog temporarily unavailable"), {
        code: "DIAGNOSIS_CATALOG_UNAVAILABLE",
      }),
    );
  render(
    <EncounterDiagnosisPanel
      encounterId="enc-a"
      currentConfirmedConditions={[]}
      onConditionConfirmed={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("选择常用诊断"), {
    target: { value: "J06.9" },
  });
  fireEvent.click(screen.getByRole("button", { name: /急性上呼吸道感染/ }));
  await screen.findByText(/原诊断确认结果待核实/);
  fireEvent.click(screen.getByRole("button", { name: "重新核对原确认" }));
  await screen.findByText("catalog temporarily unavailable");
  expect(screen.getByLabelText("选择常用诊断")).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "重新核对原确认" }),
  ).not.toBeDisabled();
  expect(confirmEncounterCondition.mock.calls[1]).toEqual(
    confirmEncounterCondition.mock.calls[0],
  );
});
