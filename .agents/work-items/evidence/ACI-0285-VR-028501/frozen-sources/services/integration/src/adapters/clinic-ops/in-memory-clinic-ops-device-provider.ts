import { randomUUID } from "node:crypto";
import {
  assembleDeviceMap,
  decodeHidWedge,
  recordPrintAttempt,
  requireMappedChannel,
  resolveCatalogScan,
  retryPrintJob,
  type BarcodeScanCreateInput,
  type BarcodeScanResult,
  type ClinicDeviceMap,
  type DeviceMapUpsertInput,
  type PrintAttemptCreateInput,
  type PrintJob,
} from "../../domain/clinic-ops-devices.js";
import { AppError } from "../../errors.js";
import type { RequestContext } from "../../domain/patient.js";
import type { DrugCatalogReader } from "../../ports/drug-catalog-reader.js";
import type {
  ClinicOpsDeviceProvider,
  ClinicOpsOperationContext,
  PrintJobQuery,
} from "../../ports/clinic-ops-device-provider.js";

function scopedPrefix(context: RequestContext): string {
  return `${context.tenantId}:${context.clinicId}`;
}

export class InMemoryClinicOpsDeviceProvider implements ClinicOpsDeviceProvider {
  private readonly maps = new Map<string, ClinicDeviceMap>();
  private readonly jobs = new Map<string, PrintJob>();
  private readonly idempotency = new Map<string, string>();

  constructor(private readonly drugCatalogReader?: DrugCatalogReader) {}

  seedDeviceMap(deviceMap: ClinicDeviceMap): void {
    this.maps.set(`${deviceMap.tenantId}:${deviceMap.clinicId}`, deviceMap);
  }

  seedPrintJob(job: PrintJob): void {
    this.jobs.set(`${job.tenantId}:${job.clinicId}:${job.id}`, job);
  }

  async getDeviceMap(context: RequestContext): Promise<ClinicDeviceMap> {
    return (
      this.maps.get(scopedPrefix(context)) ??
      assembleDeviceMap({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        mappings: [],
      })
    );
  }

  async upsertDeviceMap(
    context: ClinicOpsOperationContext,
    input: DeviceMapUpsertInput,
  ): Promise<ClinicDeviceMap> {
    const replay = this.replayMap(context);
    if (replay) return replay;
    const deviceMap = assembleDeviceMap({
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      mappings: input.mappings,
    });
    this.maps.set(scopedPrefix(context), deviceMap);
    if (context.idempotencyKey) {
      this.idempotency.set(
        `${scopedPrefix(context)}:map:${context.idempotencyKey}`,
        scopedPrefix(context),
      );
    }
    return deviceMap;
  }

  async listPrintJobs(
    context: RequestContext,
    query?: PrintJobQuery,
  ): Promise<PrintJob[]> {
    const prefix = `${scopedPrefix(context)}:`;
    return [...this.jobs.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, job]) => job)
      .filter((job) => (query?.outcome ? job.outcome === query.outcome : true))
      .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt));
  }

  async recordPrintAttempt(
    context: ClinicOpsOperationContext,
    input: PrintAttemptCreateInput,
  ): Promise<PrintJob> {
    const replay = this.replayJob(context, "print-create");
    if (replay) return replay;
    const deviceMap = await this.getDeviceMap(context);
    const job = recordPrintAttempt({
      jobId: randomUUID(),
      tenantId: context.tenantId,
      clinicId: context.clinicId,
      deviceMap,
      createInput: input,
      recordedAt: new Date().toISOString(),
    });
    this.storeJob(context, "print-create", job);
    return job;
  }

  async retryPrint(
    context: ClinicOpsOperationContext,
    jobId: string,
  ): Promise<PrintJob> {
    const replay = this.replayJob(context, `print-retry:${jobId}`);
    if (replay) return replay;
    const existing = this.jobs.get(`${scopedPrefix(context)}:${jobId}`);
    if (!existing) {
      throw new AppError(
        404,
        "PRINT_JOB_NOT_FOUND",
        "当前诊所未找到该打印任务。",
        false,
      );
    }
    const deviceMap = await this.getDeviceMap(context);
    const retried = retryPrintJob({
      job: existing,
      deviceMap,
      recordedAt: new Date().toISOString(),
    });
    this.storeJob(context, `print-retry:${jobId}`, retried);
    return retried;
  }

  async scanBarcode(
    context: ClinicOpsOperationContext,
    input: BarcodeScanCreateInput,
  ): Promise<BarcodeScanResult> {
    const deviceMap = await this.getDeviceMap(context);
    requireMappedChannel(deviceMap, "BARCODE_SCANNER");
    const payload = decodeHidWedge(input.rawInput);
    const items = this.drugCatalogReader
      ? await this.drugCatalogReader.search({
          scope: context,
          query: payload,
        })
      : [];
    return resolveCatalogScan({
      scanId: randomUUID(),
      purpose: input.purpose,
      payload,
      items,
    });
  }

  private replayMap(
    context: ClinicOpsOperationContext,
  ): ClinicDeviceMap | undefined {
    if (!context.idempotencyKey) return undefined;
    const key = this.idempotency.get(
      `${scopedPrefix(context)}:map:${context.idempotencyKey}`,
    );
    return key ? this.maps.get(key) : undefined;
  }

  private replayJob(
    context: ClinicOpsOperationContext,
    operation: string,
  ): PrintJob | undefined {
    if (!context.idempotencyKey) return undefined;
    const jobId = this.idempotency.get(
      `${scopedPrefix(context)}:${operation}:${context.idempotencyKey}`,
    );
    return jobId
      ? this.jobs.get(`${scopedPrefix(context)}:${jobId}`)
      : undefined;
  }

  private storeJob(
    context: ClinicOpsOperationContext,
    operation: string,
    job: PrintJob,
  ): void {
    this.jobs.set(`${scopedPrefix(context)}:${job.id}`, job);
    if (context.idempotencyKey) {
      this.idempotency.set(
        `${scopedPrefix(context)}:${operation}:${context.idempotencyKey}`,
        job.id,
      );
    }
  }
}
