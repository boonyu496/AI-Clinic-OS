import { z } from "zod";

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;
const optionalString = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional(),
);
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());
const developmentWriteFlag = z
  .enum(["true", "false"])
  .optional()
  .default("false")
  .transform((value) => value === "true");

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    INTEGRATION_HOST: z.string().min(1).default("127.0.0.1"),
    INTEGRATION_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(5_000),
    DATABASE_QUERY_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(10_000),
    DATABASE_URL: optionalUrl,
    DEVELOPMENT_CLINICAL_WRITES: developmentWriteFlag,
    DEVELOPMENT_TEST_CLINICAL_GATEWAY: developmentWriteFlag,
    DEVELOPMENT_CLINICIAN_ID: optionalString,
    DEVELOPMENT_TENANT_ID: optionalString,
    DEVELOPMENT_CLINIC_ID: optionalString,
    MEDPLUM_BASE_URL: optionalUrl,
    MEDPLUM_CLIENT_ID: optionalString,
    MEDPLUM_CLIENT_SECRET: optionalString,
    MEDPLUM_PATIENT_NUMBER_SYSTEM: z
      .string()
      .url()
      .default("https://ai-clinic.local/fhir/identifier/patient-number"),
  })
  .superRefine((value, context) => {
    const medplumConfigured = [
      value.MEDPLUM_BASE_URL,
      value.MEDPLUM_CLIENT_ID,
      value.MEDPLUM_CLIENT_SECRET,
    ].filter(Boolean).length;
    if (medplumConfigured !== 0 && medplumConfigured !== 3) {
      context.addIssue({
        code: "custom",
        message:
          "MEDPLUM_BASE_URL, MEDPLUM_CLIENT_ID and MEDPLUM_CLIENT_SECRET must be configured together.",
      });
    }
    if (value.DEVELOPMENT_TEST_CLINICAL_GATEWAY) {
      if (value.NODE_ENV === "production") {
        context.addIssue({
          code: "custom",
          message: "DEVELOPMENT_TEST_CLINICAL_GATEWAY is forbidden in production.",
        });
      }
      if (!value.DEVELOPMENT_CLINICAL_WRITES) {
        context.addIssue({
          code: "custom",
          message: "DEVELOPMENT_TEST_CLINICAL_GATEWAY requires DEVELOPMENT_CLINICAL_WRITES.",
        });
      }
    }
    if (value.DEVELOPMENT_CLINICAL_WRITES) {
      if (value.NODE_ENV !== "development") {
        context.addIssue({
          code: "custom",
          message:
            "DEVELOPMENT_CLINICAL_WRITES may only be enabled when NODE_ENV=development.",
        });
      }
      if (
        !value.DATABASE_URL ||
        !value.DEVELOPMENT_CLINICIAN_ID ||
        !value.DEVELOPMENT_TENANT_ID ||
        !value.DEVELOPMENT_CLINIC_ID
      ) {
        context.addIssue({
          code: "custom",
          message:
            "DEVELOPMENT_CLINICAL_WRITES requires DATABASE_URL, DEVELOPMENT_CLINICIAN_ID, DEVELOPMENT_TENANT_ID and DEVELOPMENT_CLINIC_ID.",
        });
      }
    }
  });

export type Environment = z.infer<typeof environmentSchema>;
export function parseEnvironment(input: NodeJS.ProcessEnv): Environment {
  return environmentSchema.parse(input);
}


