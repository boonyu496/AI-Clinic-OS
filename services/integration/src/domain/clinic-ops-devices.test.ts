import { describe, expect, it } from "vitest";
import {
  assembleDeviceMap,
  clinicOpsDeviceContractVersion,
  clinicOpsDeviceCopy,
  ClinicOpsDeviceRuleError,
  decodeHidWedge,
  recordPrintAttempt,
  resolveCatalogScan,
  retryPrintJob,
} from "./clinic-ops-devices.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };

const licensedMap = assembleDeviceMap({
  ...scope,
  mappings: [
    { deviceRole: "PRESCRIPTION_PRINTER", channel: "BROWSER_OS_PRINT" },
    { deviceRole: "RECEIPT_PRINTER", channel: "BROWSER_OS_PRINT" },
    { deviceRole: "LABEL_PRINTER", channel: "BROWSER_OS_PRINT" },
    { deviceRole: "BARCODE_SCANNER", channel: "HID_KEYBOARD_WEDGE" },
  ],
});

describe("clinic device map", () => {
  it("accepts device-agnostic licensed channels and leaves D-06B open", () => {
    expect(licensedMap.contractVersion).toBe(clinicOpsDeviceContractVersion);
    expect(licensedMap.inventoryStrategy).toBe("DEVICE_AGNOSTIC");
    expect(licensedMap.d06bClosed).toBe(false);
    expect(licensedMap.unmappedRoles).toEqual([]);
  });

  it("rejects vendor SDK channels", () => {
    expect(() =>
      assembleDeviceMap({
        ...scope,
        mappings: [{ deviceRole: "LABEL_PRINTER", channel: "ZEBRA_SDK" }],
      }),
    ).toThrow(ClinicOpsDeviceRuleError);
    try {
      assembleDeviceMap({
        ...scope,
        mappings: [{ deviceRole: "LABEL_PRINTER", channel: "ZEBRA_SDK" }],
      });
    } catch (error) {
      expect(error).toMatchObject({ code: "DEVICE_CHANNEL_NOT_LICENSED" });
    }
  });

  it("rejects mapping a scanner to print or a printer to HID", () => {
    expect(() =>
      assembleDeviceMap({
        ...scope,
        mappings: [
          { deviceRole: "BARCODE_SCANNER", channel: "BROWSER_OS_PRINT" },
        ],
      }),
    ).toThrow(clinicOpsDeviceCopy.channelRoleMismatch);
  });
});

describe("print retry", () => {
  it("records a failed attempt and retries without changing the source id", () => {
    const failed = recordPrintAttempt({
      jobId: "job-1",
      ...scope,
      deviceMap: licensedMap,
      createInput: {
        documentKind: "FORMAL_PRESCRIPTION",
        sourceKind: "PRESCRIPTION",
        sourceId: "rx-signed-1",
        encounterId: "enc-1",
        outcome: "FAILED",
        failureCode: "PRINTER_OFFLINE",
      },
      recordedAt: "2026-09-08T04:00:00.000Z",
    });
    expect(failed.mutatesSource).toBe(false);
    expect(failed.channel).toBe("BROWSER_OS_PRINT");
    const retried = retryPrintJob({
      job: failed,
      deviceMap: licensedMap,
      recordedAt: "2026-09-08T04:01:00.000Z",
    });
    expect(retried.id).toBe("job-1");
    expect(retried.sourceId).toBe("rx-signed-1");
    expect(retried.attemptNo).toBe(2);
    expect(retried.outcome).toBe("ATTEMPTED");
    expect(retried.mutatesSource).toBe(false);
    expect(retried.reprintAuthorized).toBe(true);
  });

  it("does not retry a succeeded print as if the source changed", () => {
    const succeeded = recordPrintAttempt({
      jobId: "job-2",
      ...scope,
      deviceMap: licensedMap,
      createInput: {
        documentKind: "RECEIPT",
        sourceKind: "CHARGE",
        sourceId: "chg-1",
        outcome: "SUCCEEDED",
      },
      recordedAt: "2026-09-08T04:00:00.000Z",
    });
    expect(() =>
      retryPrintJob({
        job: succeeded,
        deviceMap: licensedMap,
        recordedAt: "2026-09-08T04:02:00.000Z",
      }),
    ).toThrow(clinicOpsDeviceCopy.alreadySucceeded);
  });

  it("uses the computer print interface when no dedicated printer is registered", () => {
    const empty = assembleDeviceMap({ ...scope, mappings: [] });
    const job = recordPrintAttempt({
      jobId: "job-3",
      ...scope,
      deviceMap: empty,
      createInput: {
        documentKind: "DISPENSE_LABEL",
        sourceKind: "DISPENSE",
        sourceId: "disp-1",
        outcome: "FAILED",
        failureCode: "OS_PRINTER_ABSENT",
      },
      recordedAt: "2026-09-08T04:00:00.000Z",
    });
    expect(job.channel).toBe("BROWSER_OS_PRINT");
    expect(job.mutatesSource).toBe(false);
    expect(job.failureCode).toBe("OS_PRINTER_ABSENT");
    expect(empty.unmappedRoles).toContain("LABEL_PRINTER");
  });
});

describe("barcode scan", () => {
  it("returns a lookup candidate without auto-dispense or auto-charge", () => {
    const result = resolveCatalogScan({
      scanId: "scan-1",
      purpose: "DRUG_LOOKUP",
      payload: decodeHidWedge("amox-500\r"),
      items: [{ id: "drug-1", name: "Amoxicillin", genericName: "amox-500" }],
    });
    expect(result.outcome).toBe("MATCHED");
    expect(result.autoDispense).toBe(false);
    expect(result.autoCharge).toBe(false);
    expect(result.candidates).toEqual([
      { drugId: "drug-1", displayName: "Amoxicillin" },
    ]);
  });

  it("marks unrecognized scans retryable", () => {
    const result = resolveCatalogScan({
      scanId: "scan-2",
      purpose: "BATCH_LOOKUP",
      payload: decodeHidWedge("UNKNOWN-BARCODE"),
      items: [{ id: "drug-1", name: "Amoxicillin" }],
    });
    expect(result.outcome).toBe("UNRECOGNIZED");
    expect(result.retryable).toBe(true);
    expect(result.autoDispense).toBe(false);
  });

  it("requires a human choice when the barcode is ambiguous", () => {
    const result = resolveCatalogScan({
      scanId: "scan-3",
      purpose: "DRUG_LOOKUP",
      payload: "same-name",
      items: [
        { id: "drug-1", name: "same-name" },
        { id: "drug-2", name: "same-name" },
      ],
    });
    expect(result.outcome).toBe("AMBIGUOUS");
    expect(result.retryable).toBe(true);
    expect(result.autoCharge).toBe(false);
  });
});
