import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformDiagnosisCodeCatalogPanel } from "./PlatformDiagnosisCodeCatalogPanel";

const api = vi.hoisted(() => ({
  getDiagnosisCodeReleases: vi.fn(),
  importDiagnosisCodeRelease: vi.fn(),
  activateDiagnosisCodeRelease: vi.fn(),
  revokeDiagnosisCodeRelease: vi.fn(),
}));

vi.mock("../api/clinic-api", async () => {
  const actual = await vi.importActual<typeof import("../api/clinic-api")>(
    "../api/clinic-api",
  );
  return { ...actual, ...api };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PlatformDiagnosisCodeCatalogPanel", () => {
  it("lists staged releases without patient data and can activate", async () => {
    api.getDiagnosisCodeReleases.mockResolvedValue([
      {
        id: "release-1",
        publisher: "国家卫生健康委统计信息中心",
        title: "疾病分类与代码国家临床版2.0（2022汇总版）",
        versionLabel: "2.0-2022-summary",
        codingSystem: "urn:ai-clinic:nhc-icd10-clinical:2.0",
        codingVersion: "2022-summary",
        sourceFilename: "synthetic.xlsx",
        contentSha256: "a".repeat(64),
        rowCount: 3,
        status: "STAGED",
        importedAt: "2026-09-16T00:00:00.000Z",
        activatedAt: null,
      },
    ]);
    api.activateDiagnosisCodeRelease.mockResolvedValue({
      id: "release-1",
      status: "ACTIVE",
    });

    render(<PlatformDiagnosisCodeCatalogPanel />);

    expect(
      await screen.findByRole("heading", { name: "国家临床版诊断编码" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 条/)).toBeInTheDocument();
    expect(screen.getByText(/不接触患者/)).toBeInTheDocument();
    screen.getByRole("button", { name: "启用" }).click();
    await waitFor(() => {
      expect(api.activateDiagnosisCodeRelease).toHaveBeenCalledWith("release-1");
    });
  });
});
