import { ClinicApiError } from "../api/clinic-api";

export async function openPrescriptionPrintWindow(
  load: () => Promise<{ html: string }>,
  options?: { previewOnly?: boolean; isCurrent?: () => boolean },
): Promise<void> {
  // Open during the click gesture, before fetching; detach the opener immediately.
  const popup = window.open("", "_blank");
  if (!popup) {
    throw new ClinicApiError(
      "PRESCRIPTION_PRINT_WINDOW_BLOCKED",
      "无法打开打印窗口。",
    );
  }
  popup.opener = null;
  try {
    const printed = await load();
    if (popup.closed || (options?.isCurrent && !options.isCurrent())) {
      popup.close();
      return;
    }
    popup.document.write(printed.html);
    popup.document.close();
    popup.focus();
    if (!options?.previewOnly) popup.print();
  } catch (error) {
    popup.close();
    throw error;
  }
}
