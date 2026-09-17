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
  });
});
