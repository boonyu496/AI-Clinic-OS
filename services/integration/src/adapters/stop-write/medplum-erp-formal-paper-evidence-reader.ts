import { MedplumClient } from "@medplum/core";
import type { FormalPaperEvidenceReader } from "../../ports/formal-paper-evidence-reader.js";
import {
  MappedFormalPaperEvidenceReader,
  type FormalPaperDocumentSource,
} from "./mapped-formal-paper-evidence-reader.js";

export interface MedplumFormalPaperClientConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
}

export interface ErpFormalPaperClientConfig {
  baseUrl: string;
  siteHost: string;
  billingAuthorization: string;
  inventoryAuthorization: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface FhirJsonClient {
  read(resourceType: string, id: string): Promise<unknown>;
  search(
    resourceType: string,
    query: Record<string, string>,
  ): Promise<readonly unknown[]>;
}

export function createMedplumErpFormalPaperEvidenceReader(options: {
  medplum?: MedplumFormalPaperClientConfig;
  erp?: ErpFormalPaperClientConfig;
  fhirClient?: FhirJsonClient;
}): FormalPaperEvidenceReader | undefined {
  const fhir = options.fhirClient
    ? options.fhirClient
    : options.medplum
      ? new MedplumFormalJsonClient(options.medplum)
      : undefined;
  const erp = options.erp
    ? new ErpFormalDocumentClient(options.erp)
    : undefined;
  if (!fhir && !erp) return undefined;
  const source: FormalPaperDocumentSource = {
    ...(fhir
      ? {
          readFhir: (resourceType, id) =>
            readFhirOrAbsent(fhir, resourceType, id),
          searchFhir: (resourceType, query) => fhir.search(resourceType, query),
        }
      : {}),
    ...(erp
      ? {
          readErp: (doctype, name) => erp.read(doctype, name),
        }
      : {}),
  };
  return new MappedFormalPaperEvidenceReader(source);
}

class MedplumFormalJsonClient implements FhirJsonClient {
  private loginPromise: Promise<void> | undefined;
  private readonly client: MedplumClient;

  constructor(private readonly config: MedplumFormalPaperClientConfig) {
    this.client = new MedplumClient({
      authCredentialsMethod: "header",
      baseUrl: config.baseUrl,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
  }

  async read(resourceType: string, id: string): Promise<unknown> {
    await this.authenticate();
    return this.client.readResource(resourceType as "Encounter", id);
  }

  async search(
    resourceType: string,
    query: Record<string, string>,
  ): Promise<readonly unknown[]> {
    await this.authenticate();
    return this.client.searchResources(resourceType as "Encounter", query);
  }

  private authenticate(): Promise<void> {
    if (!this.loginPromise) {
      this.loginPromise = this.client
        .startClientLogin(this.config.clientId, this.config.clientSecret)
        .then(() => undefined)
        .catch((error: unknown) => {
          this.loginPromise = undefined;
          throw error;
        });
    }
    return this.loginPromise;
  }
}

class ErpFormalDocumentClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly config: ErpFormalPaperClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  async read(doctype: string, name: string): Promise<unknown | undefined> {
    const authorization =
      doctype === "Sales Invoice"
        ? this.config.billingAuthorization
        : this.config.inventoryAuthorization;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
        {
          method: "GET",
          headers: {
            Host: this.config.siteHost,
            Authorization: authorization,
            Accept: "application/json",
          },
          signal: controller.signal,
        },
      );
      if (response.status === 404) return undefined;
      if (!response.ok) {
        throw new Error(`ERP_FORMAL_DOCUMENT_HTTP_${response.status}`);
      }
      const body = (await response.json()) as { data?: unknown };
      return body.data;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function readFhirOrAbsent(
  fhir: FhirJsonClient,
  resourceType: string,
  id: string,
): Promise<unknown | undefined> {
  try {
    return await fhir.read(resourceType, id);
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = "status" in error ? Number(error.status) : undefined;
  if (status === 404) return true;
  const outcome =
    "outcome" in error
      ? (error.outcome as { issue?: { code?: string }[] } | undefined)
      : undefined;
  return outcome?.issue?.some((issue) => issue.code === "not-found") === true;
}
