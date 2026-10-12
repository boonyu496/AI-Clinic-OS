import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DiagnosisMaterialDraftPanel } from "./DiagnosisMaterialDraftPanel";
const { get, submit } = vi.hoisted(() => ({ get: vi.fn(), submit: vi.fn() }));
vi.mock("../api/clinic-api", () => ({
  getDiagnosisMaterialContext: get,
  submitDiagnosisMaterialDraft: submit,
}));
const ctx = {
  actorId: "SYNTHETIC-doctor",
  actorDisplayName: "合成医师",
  scope: { tenantId: "SYNTHETIC-t", clinicId: "SYNTHETIC-c" },
  allowedKinds: ["QUALIFICATION", "PHYSICIAN_SUITABILITY", "SOURCE_USE"],
  drafts: [],
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
async function setup() {
  get.mockResolvedValue(ctx);
  const v = render(<DiagnosisMaterialDraftPanel />);
  await screen.findByText("合成医师");
  return v;
}
function fill() {
  fireEvent.change(screen.getByLabelText("材料说明"), {
    target: { value: "合成资格资料说明" },
  });
  fireEvent.change(screen.getByLabelText("已有记录的受控位置"), {
    target: { value: "secure://synthetic/evidence" },
  });
  fireEvent.change(screen.getByLabelText("建议复核日期"), {
    target: { value: "2099-01-01" },
  });
}
it("explicit draft submit records current context and displays pending, never clinical approval", async () => {
  submit.mockImplementation(async (c, input) => ({
    draft: { id: "fixture", input, submittedAt: "2026-10-12T00:00:00Z" },
    replayed: false,
  }));
  await setup();
  fill();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "提交材料草稿" }));
  await screen.findByText(/材料草稿已提交/);
  expect(submit.mock.calls[0]?.[0]).toEqual(ctx);
  expect(screen.getByText("合成资格资料说明")).toBeInTheDocument();
  expect(screen.getAllByText(/待核验/).length).toBeGreaterThan(0);
});
it("keeps separate unsaved content per kind instead of carrying source text into physician statement", async () => {
  await setup();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医师适用性说明" }));
  expect(screen.getByLabelText("适用范围")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "执业核验资料" }));
  expect(screen.getByLabelText("材料说明")).toHaveValue("合成资格资料说明");
});
it("unknown outcome locks new submissions and recovers exact original key/body", async () => {
  submit
    .mockRejectedValueOnce(Error("unknown result"))
    .mockImplementationOnce(async (c, input) => ({
      draft: { id: "fixture", input, submittedAt: "2026-10-12T00:00:00Z" },
      replayed: true,
    }));
  await setup();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "提交材料草稿" }));
  await screen.findByText("原资料提交结果待核实");
  expect(screen.getByLabelText("材料说明")).toBeDisabled();
  expect(screen.getByRole("button", { name: "医师适用性说明" })).toBeDisabled();
  const first = submit.mock.calls[0];
  fireEvent.click(screen.getByRole("button", { name: "核对原资料提交" }));
  await screen.findByText(/材料草稿已提交/);
  expect(submit.mock.calls[1]).toEqual(first);
});
it("a second pre-write refusal never releases an earlier unknown result", async () => {
  submit.mockRejectedValueOnce(Error("unknown")).mockRejectedValueOnce(
    Object.assign(Error("account changed"), {
      code: "DIAGNOSIS_MATERIAL_ACCOUNT_CHANGED",
    }),
  );
  await setup();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "提交材料草稿" }));
  await screen.findByText("原资料提交结果待核实");
  fireEvent.click(screen.getByRole("button", { name: "核对原资料提交" }));
  await screen.findByText("account changed");
  expect(screen.getByLabelText("材料说明")).toBeDisabled();
});
it("admin is visibly unable to submit physician material", async () => {
  get.mockResolvedValue({
    ...ctx,
    actorDisplayName: "合成管理员",
    allowedKinds: ["QUALIFICATION", "SOURCE_USE"],
  });
  render(<DiagnosisMaterialDraftPanel />);
  await screen.findByText("合成管理员");
  expect(screen.getByRole("button", { name: "医师适用性说明" })).toBeDisabled();
  expect(screen.getByText(/当前账户不能代填/)).toBeInTheDocument();
});
it("unavailable backend never presents a saved form", async () => {
  get.mockRejectedValue(Error("资料收集尚未配置"));
  render(<DiagnosisMaterialDraftPanel />);
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "提交材料草稿" })).toBeNull();
});
it("late completion from an unmounted view cannot contaminate next account", async () => {
  let finish!: (x: unknown) => void;
  submit.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const v = await setup();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "提交材料草稿" }));
  v.unmount();
  get.mockResolvedValue({ ...ctx, actorDisplayName: "新合成账户" });
  render(<DiagnosisMaterialDraftPanel />);
  await screen.findByText("新合成账户");
  await act(async () =>
    finish({
      draft: { id: "old", input: { statement: "old-private" } },
      replayed: false,
    }),
  );
  expect(screen.queryByText("old-private")).toBeNull();
});
