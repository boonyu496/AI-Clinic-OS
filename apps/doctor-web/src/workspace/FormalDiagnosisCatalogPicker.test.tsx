import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FormalDiagnosisCatalogPicker } from "./FormalDiagnosisCatalogPicker";
const { list, search } = vi.hoisted(() => ({ list: vi.fn(), search: vi.fn() }));
vi.mock("../api/clinic-api", () => ({
  listDiagnosisCatalogVersions: list,
  searchFormalDiagnosisCatalog: search,
}));
const release = {
  id: "fixture-release",
  version: 2,
  datasetVersion: "SYNTHETIC-2022",
  reviewStatus: "APPROVED",
};
const entry = {
  system: "urn:ai-clinic:nhc-icd10-clinical:2.0",
  code: "K04.000",
  display: "合成测试诊断",
  catalogSelection: { medicalProfileVersion: 3, sourceRow: 120 },
};
const result = () => ({
  entries: [entry],
  validUntil: new Date(Date.now() + 60000).toISOString(),
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
async function setup() {
  list.mockResolvedValue([release]);
  search.mockResolvedValue(result());
  const onSelect = vi.fn();
  const view = render(
    <FormalDiagnosisCatalogPicker
      disabled={false}
      medicalProfileVersion={3}
      onSelect={onSelect}
    />,
  );
  await screen.findByRole("option", { name: /SYNTHETIC-2022/ });
  fireEvent.change(screen.getByLabelText("诊断目录版本"), {
    target: { value: release.id },
  });
  fireEvent.change(screen.getByLabelText("完整目录名称或编码"), {
    target: { value: "K04" },
  });
  return { onSelect, view };
}
async function choose() {
  fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
  fireEvent.click(await screen.findByRole("button", { name: /合成测试诊断/ }));
}
it("clears the selected row when its server validity window expires", async () => {
  const f = await setup();
  await choose();
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61000);
  await waitFor(() => expect(f.onSelect).toHaveBeenLastCalledWith(undefined), {
    timeout: 2500,
  });
  expect(screen.queryByRole("button", { name: /合成测试诊断/ })).toBeNull();
  expect(screen.getByText(/目录核验已到期/)).toBeInTheDocument();
});
it("only offers formal search results for explicit choice and clears selection on query/refresh", async () => {
  const f = await setup();
  await choose();
  expect(f.onSelect).toHaveBeenLastCalledWith(entry);
  fireEvent.change(screen.getByLabelText("完整目录名称或编码"), {
    target: { value: "new" },
  });
  expect(f.onSelect).toHaveBeenLastCalledWith(undefined);
  expect(screen.queryByRole("button", { name: /合成测试诊断/ })).toBeNull();
  await choose();
  fireEvent.click(screen.getByRole("button", { name: "刷新目录" }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(f.onSelect).toHaveBeenLastCalledWith(undefined);
});
it.each(["expired", "profile"])(
  "blocks %s result without offering a confirmation choice",
  async (mode) => {
    const f = await setup();
    const data = structuredClone(result());
    if (mode === "expired") data.validUntil = "2000-01-01T00:00:00Z";
    else data.entries[0]!.catalogSelection.medicalProfileVersion = 9;
    search.mockResolvedValue(data);
    fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: /合成测试诊断/ })).toBeNull();
    expect(f.onSelect).toHaveBeenLastCalledWith(undefined);
  },
);
it("discards a late search after query change", async () => {
  await setup();
  let resolve!: (v: unknown) => void;
  search.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
  fireEvent.change(screen.getByLabelText("完整目录名称或编码"), {
    target: { value: "different" },
  });
  await act(async () => resolve(result()));
  expect(screen.queryByRole("button", { name: /合成测试诊断/ })).toBeNull();
});
it("does not show a late failure from an unmounted encounter's picker", async () => {
  const f = await setup();
  let fail!: (e: Error) => void;
  search.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
  f.view.unmount();
  list.mockResolvedValue([]);
  render(
    <FormalDiagnosisCatalogPicker
      disabled={false}
      medicalProfileVersion={4}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByText(/暂无已审核版本/);
  await act(async () => fail(Error("old patient error")));
  expect(screen.queryByRole("alert")).toBeNull();
});
it("shows unavailable materials and locks all picker controls while an original operation is unknown", async () => {
  const f = await setup();
  search.mockRejectedValue(Error("医师会签缺失"));
  fireEvent.click(screen.getByRole("button", { name: "检索目录" }));
  await screen.findByText("医师会签缺失");
  f.view.rerender(
    <FormalDiagnosisCatalogPicker
      disabled={true}
      medicalProfileVersion={3}
      onSelect={f.onSelect}
    />,
  );
  expect(screen.getByLabelText("诊断目录版本")).toBeDisabled();
  expect(screen.getByRole("button", { name: "刷新目录" })).toBeDisabled();
});
