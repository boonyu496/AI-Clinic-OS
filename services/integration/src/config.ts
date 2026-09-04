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
const runtimeMode = z
  .enum(["development_fixed", "production_verified", "disabled"])
  .optional();
const clinicalGatewayMode = z
  .enum(["medplum", "synthetic"])
  .optional()
  .default("medplum");

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    INTEGRATION_HOST: z.string().min(1).default("127.0.0.1"),
    INTEGRATION_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    DATABASE_URL: optionalUrl,
    DEVELOPMENT_CLINICAL_WRITES: developmentWriteFlag,
    AI_SYNTHETIC_PROVIDER_ENABLED: developmentWriteFlag,
    DEEPSEEK_API_KEY: optionalString,
    DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
    DEEPSEEK_MODEL: z.string().trim().min(1).default("deepseek-chat"),
    AI_PROVIDER_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(60_000)
      .default(15_000),
    IAM_RUNTIME_MODE: runtimeMode,
    CLINICAL_GATEWAY_MODE: clinicalGatewayMode,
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
    if (
      value.IAM_RUNTIME_MODE === "production_verified" &&
      (value.DEVELOPMENT_CLINICAL_WRITES ||
        value.DEVELOPMENT_CLINICIAN_ID ||
        value.DEVELOPMENT_TENANT_ID ||
        value.DEVELOPMENT_CLINIC_ID)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "production_verified cannot be combined with development runtime settings.",
      });
    }
    if (
      value.IAM_RUNTIME_MODE === "development_fixed" &&
      value.NODE_ENV !== "development"
    ) {
      context.addIssue({
        code: "custom",
        message:
          "development_fixed may only be selected when NODE_ENV=development.",
      });
    }
    if (value.CLINICAL_GATEWAY_MODE === "synthetic") {
      if (!(value.NODE_ENV === "development" || value.NODE_ENV === "test")) {
        context.addIssue({
          code: "custom",
          message:
            "CLINICAL_GATEWAY_MODE=synthetic may only be selected in development or test.",
        });
      }
      if (medplumConfigured !== 0) {
        context.addIssue({
          code: "custom",
          message:
            "CLINICAL_GATEWAY_MODE=synthetic cannot be combined with Medplum configuration.",
        });
      }
      if (value.IAM_RUNTIME_MODE === "production_verified") {
        context.addIssue({
          code: "custom",
          message:
            "CLINICAL_GATEWAY_MODE=synthetic cannot be combined with production_verified IAM.",
        });
      }
    }
    if (value.AI_SYNTHETIC_PROVIDER_ENABLED) {
      if (!(value.NODE_ENV === "development" || value.NODE_ENV === "test")) {
        context.addIssue({
          code: "custom",
          message:
            "AI_SYNTHETIC_PROVIDER_ENABLED may only be enabled in development or test.",
        });
      }
      if (!value.DEEPSEEK_API_KEY) {
        context.addIssue({
          code: "custom",
          message: "AI_SYNTHETIC_PROVIDER_ENABLED requires DEEPSEEK_API_KEY.",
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
