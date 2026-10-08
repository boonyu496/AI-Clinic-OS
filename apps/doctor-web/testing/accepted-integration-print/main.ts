import { openPrescriptionPrintWindow } from "../../src/workspace/prescription-print-window";
import fixtures from "./fixtures.json";

let epoch = 0;
document.querySelector<HTMLButtonElement>("#stale")!.onclick = () => {
  epoch += 1;
};
for (const [id, mode] of [
  ["standard", "standard"],
  ["large", "large_font"],
] as const) {
  document.querySelector<HTMLButtonElement>(`#${id}`)!.onclick = () => {
    const current = epoch;
    void openPrescriptionPrintWindow(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return { html: fixtures[mode] };
      },
      { previewOnly: true, isCurrent: () => current === epoch },
    ).then(() => {
      document.querySelector("#state")!.textContent = "合成走查完成";
    });
  };
}
