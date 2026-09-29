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
const serverBooleanFlag = z
  .enum(["true", "false"])
  .optional()
  .default("false")
  .transform((value) => value === "true");
const runtimeMode = z
  .enum(["development_fixed", "production_verified", "disabled"])
  .optional();
const optionalHostname = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/,
    )
    .optional(),
);
const FORBIDDEN_ERP_HOSTNAMES = new Set([
  "clinic.boonai.cn",
  "www.boonai.cn",
  "boonai.cn",
  "clinic-preview.boonai.cn",
]);
const ERP_CONNECTION_KEYS = [
  "ERPNEXT_BASE_URL",
  "ERPNEXT_SITE_HOST",
  "ERPNEXT_COMPANY",
  "ERPNEXT_RECEIVABLE_ACCOUNT",
  "ERPNEXT_INCOME_ACCOUNT",
  "ERPNEXT_CASH_ACCOUNT",
] as const;
const ERP_SHARED_CREDENTIAL_KEYS = [
  "ERPNEXT_API_KEY",
  "ERPNEXT_API_SECRET",
] as const;
const ERP_SPLIT_CREDENTIAL_KEYS = [
  "ERPNEXT_INVENTORY_API_KEY",
  "ERPNEXT_INVENTORY_API_SECRET",
  "ERPNEXT_BILLING_API_KEY",
  "ERPNEXT_BILLING_API_SECRET",
] as const;
const CLINIC_ERP_MAPPING_KEYS = [
  "CLINIC_ERP_TENANT_ID",
  "CLINIC_ERP_CLINIC_ID",
  "ERPNEXT_WAREHOUSE",
  "ERPNEXT_CUSTOMER",
  "CLINIC_TIMEZONE",
] as const;
const scopedClinicId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const erpReminderItemCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/);
const inventoryReminderItemCodes = z.preprocess((value) => {
  if (typeof value !== "string" || value.trim() === "") return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    ),
  ];
}, z.array(erpReminderItemCode).max(32));
const ianaTimezone = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => {
    try {
      Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
      return value.includes("/");
    } catch {
      return false;
    }
  }, "CLINIC_TIMEZONE must be a valid IANA timezone such as Asia/Shanghai.");

function hostnameOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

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
    OIDC_ISSUER: optionalUrl,
    OIDC_AUDIENCE: optionalString,
    MFA_ENFORCEMENT_ENABLED: serverBooleanFlag,
    IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED: serverBooleanFlag,
    APPOINTMENT_MODULE_ENABLED: serverBooleanFlag,
    FOLLOW_UP_MODULE_ENABLED: serverBooleanFlag,
    INVENTORY_REMINDER_ERP_ITEM_CODES: inventoryReminderItemCodes,
    MFA_ENCRYPTION_KEY_HEX: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/u)
        .optional(),
    ),
    PROVIDER_SECRET_ENCRYPTION_KEY_HEX: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/u)
        .optional(),
    ),
    SCRIBE_AUDIO_ENCRYPTION_KEY_HEX: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/u)
        .optional(),
    ),
    SCRIBE_PROVIDER_ALLOWED_HOSTS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean),
      ),
    SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED: serverBooleanFlag,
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
    ERPNEXT_BASE_URL: optionalUrl,
    ERPNEXT_SITE_HOST: optionalHostname,
    ERPNEXT_API_KEY: optionalString,
    ERPNEXT_API_SECRET: optionalString,
    ERPNEXT_INVENTORY_API_KEY: optionalString,
    ERPNEXT_INVENTORY_API_SECRET: optionalString,
    ERPNEXT_BILLING_API_KEY: optionalString,
    ERPNEXT_BILLING_API_SECRET: optionalString,
    ERPNEXT_COMPANY: optionalString,
    ERPNEXT_RECEIVABLE_ACCOUNT: optionalString,
    ERPNEXT_INCOME_ACCOUNT: optionalString,
    ERPNEXT_CASH_ACCOUNT: optionalString,
    // 支出凭证借方科目（可选）。未配置时支出写入在 writer 层严格 fail-closed，
    // 不影响发票/付款/日结维度一；配置后方可登记与作废支出凭证。
    ERPNEXT_EXPENSE_ACCOUNT: optionalString,
    ERPNEXT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(60_000)
      .default(10_000),
    CLINIC_ERP_TENANT_ID: z.preprocess(
      emptyToUndefined,
      scopedClinicId.optional(),
    ),
    CLINIC_ERP_CLINIC_ID: z.preprocess(
      emptyToUndefined,
      scopedClinicId.optional(),
    ),
    ERPNEXT_WAREHOUSE: optionalString,
    ERPNEXT_CUSTOMER: optionalString,
    CLINIC_TIMEZONE: z.preprocess(emptyToUndefined, ianaTimezone.optional()),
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
    const erpConnectionConfigured = ERP_CONNECTION_KEYS.filter(
      (key) => value[key],
    ).length;
    const sharedCredentialsConfigured = ERP_SHARED_CREDENTIAL_KEYS.filter(
      (key) => value[key],
    ).length;
    const splitCredentialsConfigured = ERP_SPLIT_CREDENTIAL_KEYS.filter(
      (key) => value[key],
    ).length;
    if (
      erpConnectionConfigured !== 0 &&
      erpConnectionConfigured !== ERP_CONNECTION_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERPNEXT_BASE_URL, ERPNEXT_SITE_HOST, ERPNEXT_COMPANY, ERPNEXT_RECEIVABLE_ACCOUNT, ERPNEXT_INCOME_ACCOUNT and ERPNEXT_CASH_ACCOUNT must be configured together.",
      });
    }
    if (
      sharedCredentialsConfigured !== 0 &&
      sharedCredentialsConfigured !== ERP_SHARED_CREDENTIAL_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERPNEXT_API_KEY and ERPNEXT_API_SECRET must be configured together.",
      });
    }
    if (
      splitCredentialsConfigured !== 0 &&
      splitCredentialsConfigured !== ERP_SPLIT_CREDENTIAL_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERPNEXT_INVENTORY_API_KEY, ERPNEXT_INVENTORY_API_SECRET, ERPNEXT_BILLING_API_KEY and ERPNEXT_BILLING_API_SECRET must be configured together.",
      });
    }
    if (
      sharedCredentialsConfigured === ERP_SHARED_CREDENTIAL_KEYS.length &&
      splitCredentialsConfigured === ERP_SPLIT_CREDENTIAL_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERP shared credentials and split inventory/billing credentials cannot be configured together.",
      });
    }
    if (
      erpConnectionConfigured === ERP_CONNECTION_KEYS.length &&
      sharedCredentialsConfigured !== ERP_SHARED_CREDENTIAL_KEYS.length &&
      splitCredentialsConfigured !== ERP_SPLIT_CREDENTIAL_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERP connection settings require either a complete shared credential pair or complete split inventory/billing credential pairs.",
      });
    }
    if (
      erpConnectionConfigured === 0 &&
      (sharedCredentialsConfigured !== 0 || splitCredentialsConfigured !== 0)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERP credentials require ERPNEXT_BASE_URL, ERPNEXT_SITE_HOST, ERPNEXT_COMPANY and account settings.",
      });
    }
    const mappingConfigured = CLINIC_ERP_MAPPING_KEYS.filter(
      (key) => value[key],
    ).length;
    if (
      mappingConfigured !== 0 &&
      mappingConfigured !== CLINIC_ERP_MAPPING_KEYS.length
    ) {
      context.addIssue({
        code: "custom",
        message:
          "CLINIC_ERP_TENANT_ID, CLINIC_ERP_CLINIC_ID, ERPNEXT_WAREHOUSE, ERPNEXT_CUSTOMER and CLINIC_TIMEZONE must be configured together.",
      });
    }
    if (
      mappingConfigured === CLINIC_ERP_MAPPING_KEYS.length &&
      !value.ERPNEXT_COMPANY
    ) {
      context.addIssue({
        code: "custom",
        message:
          "Clinic ERP mapping requires ERPNEXT_COMPANY and the remaining ERP REST variables.",
      });
    }
    const erpHostname = hostnameOf(value.ERPNEXT_BASE_URL);
    const erpSite = value.ERPNEXT_SITE_HOST?.toLowerCase();
    if (
      (erpHostname && FORBIDDEN_ERP_HOSTNAMES.has(erpHostname)) ||
      (erpSite && FORBIDDEN_ERP_HOSTNAMES.has(erpSite))
    ) {
      context.addIssue({
        code: "custom",
        message:
          "ERPNEXT_BASE_URL and ERPNEXT_SITE_HOST cannot target clinic.boonai.cn or other production public hostnames.",
      });
    }
    if (
      value.IAM_RUNTIME_MODE === "production_verified" &&
      (!value.OIDC_ISSUER ||
        !value.OIDC_AUDIENCE ||
        value.DEVELOPMENT_CLINICAL_WRITES ||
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
    if (
      value.SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED &&
      value.NODE_ENV === "production"
    ) {
      context.addIssue({
        code: "custom",
        message:
          "SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED is forbidden in production.",
      });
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
