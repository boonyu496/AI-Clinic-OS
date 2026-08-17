import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  idempotencyKeySchema,
  minimalPatientSchema,
  patientSearchSchema,
  requestContextSchema,
  startEncounterSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";

export interface PatientRouteOptions {
  clinicalGateway?: ClinicalGateway;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function idempotencyKey(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
}

function requireGateway(gateway: ClinicalGateway | undefined): ClinicalGateway {
  if (!gateway) {
    throw new AppError(
      503,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
      false,
    );
  }

  return gateway;
}

export function registerPatientRoutes(
  app: FastifyInstance,
  options: PatientRouteOptions,
): void {
  app.get("/v1/patients/search", async (request) => {
    const context = requestContext(request);
    const criteria = patientSearchSchema.parse(request.query);
    const candidates = await requireGateway(
      options.clinicalGateway,
    ).searchPatientCandidates(context, criteria);

    return {
      data: {
        candidates,
        requiresHumanConfirmation: true as const,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/patients", async (request) => {
    const context = requestContext(request);
    const input = minimalPatientSchema.parse(request.body);
    const patient = await requireGateway(
      options.clinicalGateway,
    ).registerPatient(context, input, idempotencyKey(request));

    return {
      data: { patient },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters", async (request) => {
    const context = requestContext(request);
    const input = startEncounterSchema.parse(request.body);
    const encounter = await requireGateway(
      options.clinicalGateway,
    ).startEncounter(context, input.patientId, idempotencyKey(request));

    return {
      data: { encounter },
      correlationId: request.id,
    };
  });
}
