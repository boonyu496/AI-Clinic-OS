import type {
  BarcodeScanCreateInput,
  BarcodeScanResult,
  ClinicDeviceMap,
  DeviceMapUpsertInput,
  PrintAttemptCreateInput,
  PrintJob,
} from "../domain/clinic-ops-devices.js";
import type { RequestContext } from "../domain/patient.js";

export interface ClinicOpsOperationContext extends RequestContext {
  correlationId: string;
  sourceOperationId: string;
  idempotencyKey?: string;
}

export interface PrintJobQuery {
  outcome?: PrintJob["outcome"];
}

export interface ClinicOpsDeviceProvider {
  getDeviceMap(context: RequestContext): Promise<ClinicDeviceMap>;
  upsertDeviceMap(
    context: ClinicOpsOperationContext,
    input: DeviceMapUpsertInput,
  ): Promise<ClinicDeviceMap>;
  listPrintJobs(
    context: RequestContext,
    query?: PrintJobQuery,
  ): Promise<PrintJob[]>;
  recordPrintAttempt(
    context: ClinicOpsOperationContext,
    input: PrintAttemptCreateInput,
  ): Promise<PrintJob>;
  retryPrint(
    context: ClinicOpsOperationContext,
    jobId: string,
  ): Promise<PrintJob>;
  scanBarcode(
    context: ClinicOpsOperationContext,
    input: BarcodeScanCreateInput,
  ): Promise<BarcodeScanResult>;
}
