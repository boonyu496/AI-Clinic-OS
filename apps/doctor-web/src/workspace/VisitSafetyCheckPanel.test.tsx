import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VisitSafetyCheckPanel } from "./VisitSafetyCheckPanel";

afterEach(() => {
  cleanup();
});

describe("VisitSafetyCheckPanel", () => {
  it("renders the visit safety summary instead of a hardcoded pass", () => {
    render(
      <VisitSafetyCheckPanel
        summary={{
          overallLabel: "未评估或未完成，不会显示安全通过",
          overallTone: "warning",
          dimensions: [
            {
              id: "conflict",
              title: "1. 药物配伍与禁忌核验",
              statusLabel: "未评估",
              detail: "待处方步骤运行确定性检查。",
              tone: "warning",
            },
            {
              id: "dose",
              title: "2. 每日极量与用法核规",
              statusLabel: "未评估",
              detail: "待处方步骤运行确定性用量检查。",
              tone: "warning",
            },
            {
              id: "inventory",
              title: "3. 院内库存核验",
              statusLabel: "待发药核验",
              detail: "库存不参与临床建议。",
              tone: "neutral",
            },
          ],
        }}
      />,
    );
    expect(
      screen.getByText("未评估或未完成，不会显示安全通过"),
    ).toBeInTheDocument();
    expect(screen.queryByText("终审通过")).not.toBeInTheDocument();
    expect(screen.queryByText("头孢克肟胶囊")).not.toBeInTheDocument();
    expect(screen.getAllByText(/库存不参与临床建议/).length).toBeGreaterThan(0);
    const warningPanel = document.getElementById("prescription-safety-panel");
    expect(warningPanel?.getAttribute("data-safety-tone")).toBe("warning");
    expect(warningPanel?.className).toContain("v4-safety-check-panel--warning");
    expect(warningPanel?.className).not.toContain(
      "v4-safety-check-panel--success",
    );
    expect(warningPanel?.className).not.toContain(
      "v4-safety-check-panel--golden",
    );
  });

  it("maps BLOCKED summaries to danger chrome instead of a green pass", () => {
    render(
      <VisitSafetyCheckPanel
        summary={{
          overallLabel: "存在阻断或失败，不能当作安全通过",
          overallTone: "danger",
          dimensions: [
            {
              id: "conflict",
              title: "1. 药物配伍与禁忌核验",
              statusLabel: "已阻断",
              detail: "青霉素过敏禁用。",
              tone: "danger",
            },
            {
              id: "dose",
              title: "2. 每日极量与用法核规",
              statusLabel: "未评估",
              detail: "待处方步骤运行确定性用量检查。",
              tone: "warning",
            },
            {
              id: "inventory",
              title: "3. 院内库存核验",
              statusLabel: "待发药核验",
              detail: "库存不参与临床建议。",
              tone: "neutral",
            },
          ],
        }}
      />,
    );
    const panel = document.getElementById("prescription-safety-panel");
    expect(panel?.getAttribute("data-safety-tone")).toBe("danger");
    expect(panel?.className).toContain("v4-safety-check-panel--danger");
    expect(panel?.className).not.toContain("v4-safety-check-panel--success");
    expect(screen.queryByText("14:12")).not.toBeInTheDocument();
    const header = panel?.querySelector(".v4-safety-check-header");
    expect(header?.parentElement?.className).toContain(
      "v4-safety-check-panel--danger",
    );
    expect(header?.parentElement?.className).not.toContain(
      "v4-safety-check-panel--success",
    );
  });

  it("uses success chrome only when the summary tone is success", () => {
    render(
      <VisitSafetyCheckPanel
        summary={{
          overallLabel: "确定性安全检查通过。库存仍待发药核验。",
          overallTone: "success",
          structuredClearance: "适用规则已覆盖，没有阻断，没有弃答。",
          dimensions: [
            {
              id: "conflict",
              title: "1. 药物配伍与禁忌核验",
              statusLabel: "本维通过",
              detail: "本维未见阻断或弃答。",
              tone: "success",
            },
            {
              id: "dose",
              title: "2. 每日极量与用法核规",
              statusLabel: "本维通过",
              detail: "本维未见阻断或弃答。",
              tone: "success",
            },
            {
              id: "inventory",
              title: "3. 院内库存核验",
              statusLabel: "待发药核验",
              detail: "库存不参与临床建议。",
              tone: "neutral",
            },
          ],
        }}
      />,
    );
    const panel = document.getElementById("prescription-safety-panel");
    expect(panel?.getAttribute("data-safety-tone")).toBe("success");
    expect(panel?.className).toContain("v4-safety-check-panel--success");
    expect(
      screen.getByText("适用规则已覆盖，没有阻断，没有弃答。"),
    ).toBeInTheDocument();
  });
});
