import { createHash } from "node:crypto";
import type { ConditionDto } from "./clinical-history.js";
import {
  isConfirmedAllergyFact,
  isConfirmedConditionFact,
} from "./clinical-history.js";
import type { AllergyDto } from "./clinical-records.js";
import type { MedicationRequestDto } from "./medication-record.js";
import {
  isConfirmedActiveMedicationFact,
  isUncodedActiveMedicationFact,
} from "./medication-record.js";
import { ageYearsAt } from "./prescription-print.js";
import type {
  PatientSafetyContext,
  PrescriptionSafetyEvaluation,
  SafetyCheckKind,
} from "./prescription-safety.js";

export const safetyFactFamilyIds = [
  "AGE",
  "ALLERGY",
  "PREGNANCY_LACTATION",
  "HEPATIC",
  "RENAL",
  "CONDITION",
  "CURRENT_MEDICATION",
  "RED_FLAG",
] as const;

export type SafetyFactFamilyId = (typeof safetyFactFamilyIds)[number];

export const safetyFactFamilyStatuses = [
  "CONFIRMED",
  "NOT_ESTABLISHED",
  "CONFLICT",
  "EXPIRED",
] as const;

export type SafetyFactFamilyStatus = (typeof safetyFactFamilyStatuses)[number];

export interface SafetyFactSourceRef {
  resourceType:
    | "Patient"
    | "AllergyIntolerance"
    | "Condition"
    | "Observation"
    | "MedicationRequest";
  id: string;
  version?: string;
}

export interface SafetyFactFamily {
  id: SafetyFactFamilyId;
  label: string;
  status: SafetyFactFamilyStatus;
  statusLabel: string;
  detail: string;
}

export interface SafetyFactSnapshot {
  capturedAt: string;
  timeZone: string;
  patientId: string;
  encounterId: string;
  birthDate?: string;
  ageYears?: number;
  families: SafetyFactFamily[];
  incompleteFamilies: SafetyFactFamilyId[];
  coverageComplete: boolean;
  sourceRefs: SafetyFactSourceRef[];
  patientContext: PatientSafetyContext;
  inputHash: string;
}

export const safetyFactFamilyLabels: Record<SafetyFactFamilyId, string> = {
  AGE: "年龄",
  ALLERGY: "过敏",
  PREGNANCY_LACTATION: "妊娠/哺乳",
  HEPATIC: "肝功能",
  RENAL: "肾功能",
  CONDITION: "诊断",
  CURRENT_MEDICATION: "当前用药",
  RED_FLAG: "红旗风险",
};

export const safetyFactFamilyStatusLabels: Record<
  SafetyFactFamilyStatus,
  string
> = {
  CONFIRMED: "已确认",
  NOT_ESTABLISHED: "未建立",
  CONFLICT: "冲突",
  EXPIRED: "过期",
};

const SNOMED = "http://snomed.info/sct";
export const SAFETY_FACT_REVIEW_SYSTEM =
  "http://ai-clinic-os.local/safety-fact";
export const safetyFactReviewCodes = {
  PREGNANCY_LACTATION: "NOT_PREGNANT_OR_LACTATING",
  HEPATIC: "HEPATIC_NOT_IMPAIRED",
  RENAL: "RENAL_NOT_IMPAIRED",
  RED_FLAG: "RED_FLAG_REVIEWED_NONE",
} as const;

const PREGNANCY_CODES = new Set(["77386006"]);
const LACTATION_CODES = new Set(["69840006", "413712001"]);
const HEPATIC_IMPAIRED_CODES = new Set(["235856003", "19943007"]);
const RENAL_IMPAIRED_CODES = new Set(["42399005", "709044004"]);
const RED_FLAG_CODE_MAP: Record<string, string> = {
  "27942005": "SHOCK",
  "48867003": "SEVERE_BRADYCARDIA",
};

export interface SafetyObservationDto {
  id: string;
  version?: string;
  status: string;
  code: Array<{ system: string; code: string; display?: string }>;
  effectiveDateTime?: string;
}

export interface AssembleSafetyFactSnapshotInput {
  capturedAt: string;
  timeZone: string;
  patientId: string;
  encounterId: string;
  birthDate?: string;
  allergies: readonly AllergyDto[];
  conditions: readonly ConditionDto[];
  medications?: readonly MedicationRequestDto[];
  observations?: readonly SafetyObservationDto[] | null;
  clinicalNoteText?: string;
  clinicalNoteContentHash?: string;
}

export const ALLERGY_KEYWORD_REGEX = /(?:过敏|allerg(?:y|ies|ic))/iu;

// A bounded grammar for explicit generic denials, not a clinical NLP classifier.
// Match the WHOLE clause: uncertain, historical, double-negative and mixed
// statements must not inherit a denial from a substring. Text never creates NKA.
const EXPLICIT_ALLERGY_DENIAL =
  /^(?:(?:患者(?:自述|诉)?\s*)?(?:否认|无(?:已知)?|没有)(?:(?:食物|药物)(?:[及和、](?:食物|药物))*)?过敏(?:史)?|(?:食物|药物)?过敏(?:史)?\s*[:：]\s*(?:否认|无|无已知|没有)|(?:patient\s+)?(?:denies\s+(?:any\s+)?(?:(?:drug|food)\s+)?allerg(?:y|ies)|no\s+known\s+(?:(?:drug|food)\s+)?allerg(?:y|ies)|allerg(?:y|ies)\s*:\s*(?:none|denied)))$/iu;

function hasUnresolvedAllergyMention(text: string | undefined): boolean {
  return (text ?? "").split(/[，,。！？!?；;\r\n]+/u).some((clause) => {
    const statement = clause.trim().replace(/\.+$/u, "");
    return (
      ALLERGY_KEYWORD_REGEX.test(statement) &&
      !EXPLICIT_ALLERGY_DENIAL.test(statement)
    );
  });
}

function family(
  id: SafetyFactFamilyId,
  status: SafetyFactFamilyStatus,
  detail: string,
): SafetyFactFamily {
  return {
    id,
    label: safetyFactFamilyLabels[id],
    status,
    statusLabel: safetyFactFamilyStatusLabels[status],
    detail,
  };
}

function conditionCodesOf(items: readonly ConditionDto[]): string[] {
  return [
    ...new Set(items.flatMap((item) => item.code.map((coding) => coding.code))),
  ];
}

const CONFIRMED_OBSERVATION_STATUSES = new Set([
  "final",
  "amended",
  "corrected",
]);

const EFFECTIVE_TIME_FUTURE_SKEW_MS = 5 * 60_000;

function isCurrentObservation(
  observation: SafetyObservationDto,
  capturedAt: Date,
): boolean {
  if (!observation.effectiveDateTime) {
    return false;
  }
  const timestamp = Date.parse(observation.effectiveDateTime);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  return timestamp <= capturedAt.getTime() + EFFECTIVE_TIME_FUTURE_SKEW_MS;
}

function hasCurrentReview(
  observations: readonly SafetyObservationDto[],
  code: string,
  capturedAt: Date,
): boolean {
  return observations.some(
    (item) =>
      CONFIRMED_OBSERVATION_STATUSES.has(item.status) &&
      isCurrentObservation(item, capturedAt) &&
      item.code.some(
        (coding) =>
          coding.system === SAFETY_FACT_REVIEW_SYSTEM && coding.code === code,
      ),
  );
}

function hasMappedCode(
  items: readonly { code: Array<{ system: string; code: string }> }[],
  codes: ReadonlySet<string>,
): boolean {
  return items.some((item) =>
    item.code.some(
      (coding) => coding.system === SNOMED && codes.has(coding.code),
    ),
  );
}

function classifyMappedObservation(
  observations: readonly SafetyObservationDto[],
  codes: ReadonlySet<string>,
  capturedAt: Date,
): "CURRENT" | "EXPIRED" | "NONE" {
  const mapped = observations.filter((item) => hasMappedCode([item], codes));
  if (mapped.some((item) => isCurrentObservation(item, capturedAt))) {
    return "CURRENT";
  }
  if (mapped.length > 0) {
    return "EXPIRED";
  }
  return "NONE";
}

function confirmedObservations(
  observations: readonly SafetyObservationDto[] | null | undefined,
): SafetyObservationDto[] {
  if (!observations) {
    return [];
  }
  return observations.filter((item) =>
    CONFIRMED_OBSERVATION_STATUSES.has(item.status),
  );
}

function assembleAge(input: AssembleSafetyFactSnapshotInput): {
  family: SafetyFactFamily;
  ageYears?: number;
} {
  if (!input.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate)) {
    return {
      family: family(
        "AGE",
        "NOT_ESTABLISHED",
        "患者出生日期未登记，年龄不能从病历自动带入。",
      ),
    };
  }
  const captured = new Date(input.capturedAt);
  if (Number.isNaN(captured.getTime())) {
    return {
      family: family("AGE", "NOT_ESTABLISHED", "采集时间无效，不能计算年龄。"),
    };
  }
  const ageYears = ageYearsAt(input.birthDate, captured, input.timeZone);
  if (ageYears === undefined) {
    return {
      family: family("AGE", "NOT_ESTABLISHED", "出生日期无法换算为有效年龄。"),
    };
  }
  return {
    family: family(
      "AGE",
      "CONFIRMED",
      `按出生日期 ${input.birthDate} 在 ${input.timeZone} 计算为 ${ageYears} 岁。`,
    ),
    ageYears,
  };
}

function assembleAllergy(
  allergies: readonly AllergyDto[],
  clinicalNoteText?: string,
): {
  family: SafetyFactFamily;
  establishment: PatientSafetyContext["allergyEstablishment"];
  items: PatientSafetyContext["allergies"];
} {
  const confirmed = allergies.filter(isConfirmedAllergyFact);
  const confirmedNka = confirmed.filter((item) => item.noKnownAllergy);
  const confirmedActive = confirmed.filter(
    (item) => item.clinicalStatus === "active" && !item.noKnownAllergy,
  );
  if (confirmedNka.length > 0 && confirmedActive.length > 0) {
    return {
      family: family(
        "ALLERGY",
        "CONFLICT",
        "同时存在已确认无已知过敏与已确认活动过敏，不能选用任一侧。",
      ),
      establishment: "NOT_ESTABLISHED",
      items: [],
    };
  }
  if (confirmedNka.length > 0) {
    if (hasUnresolvedAllergyMention(clinicalNoteText)) {
      return {
        family: family(
          "ALLERGY",
          "CONFLICT",
          "病历自由文本提及潜在过敏事实，但系统声明为无已知过敏，存在严重事实冲突。禁止签署用药处方。",
        ),
        establishment: "NOT_ESTABLISHED",
        items: [],
      };
    }
    return {
      family: family(
        "ALLERGY",
        "CONFIRMED",
        "已确认无已知过敏。空过敏史不得替代本状态。",
      ),
      establishment: "NO_KNOWN_ALLERGY",
      items: [],
    };
  }
  if (confirmedActive.length > 0) {
    return {
      family: family(
        "ALLERGY",
        "CONFIRMED",
        `已确认 ${confirmedActive.length} 条活动过敏。`,
      ),
      establishment: "HAS_ALLERGIES",
      items: confirmedActive.flatMap((item) => {
        const substanceCode = item.code[0]?.code;
        if (!substanceCode) return [];
        return [{ substanceCode, clinicalStatus: "active" as const }];
      }),
    };
  }
  if (hasUnresolvedAllergyMention(clinicalNoteText)) {
    return {
      family: family(
        "ALLERGY",
        "CONFLICT",
        "病历自由文本提及潜在过敏事实（如青霉素过敏等），但尚未建立结构化过敏事实。存在事实冲突，禁止签署处方。",
      ),
      establishment: "NOT_ESTABLISHED",
      items: [],
    };
  }
  return {
    family: family(
      "ALLERGY",
      "NOT_ESTABLISHED",
      "过敏史未建立。空列表不是无已知过敏。",
    ),
    establishment: "NOT_ESTABLISHED",
    items: [],
  };
}

function assemblePregnancy(
  confirmed: readonly ConditionDto[],
  observations: readonly SafetyObservationDto[],
  capturedAt: Date,
): {
  family: SafetyFactFamily;
  value: PatientSafetyContext["pregnancyLactation"];
} {
  const pregnantCondition = hasMappedCode(confirmed, PREGNANCY_CODES);
  const lactatingCondition = hasMappedCode(confirmed, LACTATION_CODES);
  const pregnantObservation = classifyMappedObservation(
    observations,
    PREGNANCY_CODES,
    capturedAt,
  );
  const lactatingObservation = classifyMappedObservation(
    observations,
    LACTATION_CODES,
    capturedAt,
  );
  const pregnant = pregnantCondition || pregnantObservation === "CURRENT";
  const lactating = lactatingCondition || lactatingObservation === "CURRENT";
  const reviewedAbsent = hasCurrentReview(
    observations,
    safetyFactReviewCodes.PREGNANCY_LACTATION,
    capturedAt,
  );
  if ((pregnant || lactating) && reviewedAbsent) {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "CONFLICT",
        "已确认妊娠或哺乳，同时又有医生显式确认未见妊娠或哺乳，不能选用任一侧。",
      ),
      value: "NOT_ESTABLISHED",
    };
  }
  if (pregnant && lactating) {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "CONFLICT",
        "已确认诊断同时匹配妊娠与哺乳，不能自动选用。",
      ),
      value: "NOT_ESTABLISHED",
    };
  }
  if (pregnant) {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "CONFIRMED",
        "已确认诊断匹配妊娠。",
      ),
      value: "PREGNANT",
    };
  }
  if (lactating) {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "CONFIRMED",
        "已确认诊断匹配哺乳。",
      ),
      value: "LACTATING",
    };
  }
  if (pregnantObservation === "EXPIRED" || lactatingObservation === "EXPIRED") {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "EXPIRED",
        "妊娠/哺乳 Observation 缺少可解析的有效时间，或晚于采集时间超过已批准的五分钟时钟偏差，不能视为当前事实。",
      ),
      value: "NOT_ESTABLISHED",
    };
  }
  if (reviewedAbsent) {
    return {
      family: family(
        "PREGNANCY_LACTATION",
        "CONFIRMED",
        "医生已显式确认本次未见妊娠或哺乳。空诊断不能替代本记录。",
      ),
      value: "NOT_PREGNANT_OR_LACTATING",
    };
  }
  return {
    family: family(
      "PREGNANCY_LACTATION",
      "NOT_ESTABLISHED",
      "妊娠/哺乳未建立。不得从性别或空诊断推断非妊娠。",
    ),
    value: "NOT_ESTABLISHED",
  };
}

function assembleOrgan(
  id: "HEPATIC" | "RENAL",
  confirmed: readonly ConditionDto[],
  observations: readonly SafetyObservationDto[],
  capturedAt: Date,
): {
  family: SafetyFactFamily;
  value: PatientSafetyContext["hepaticFunction"];
} {
  const codes =
    id === "HEPATIC" ? HEPATIC_IMPAIRED_CODES : RENAL_IMPAIRED_CODES;
  const organLabel = id === "HEPATIC" ? "肝功能" : "肾功能";
  const observationState = classifyMappedObservation(
    observations,
    codes,
    capturedAt,
  );
  const impaired =
    hasMappedCode(confirmed, codes) || observationState === "CURRENT";
  const reviewedNormal = hasCurrentReview(
    observations,
    safetyFactReviewCodes[id],
    capturedAt,
  );
  if (impaired && reviewedNormal) {
    return {
      family: family(
        id,
        "CONFLICT",
        `已确认${organLabel}受损，同时又有医生显式确认未见受损，不能选用任一侧。`,
      ),
      value: "NOT_ESTABLISHED",
    };
  }
  if (reviewedNormal) {
    return {
      family: family(
        id,
        "CONFIRMED",
        `医生已显式确认${organLabel}未见受损。空诊断不能替代本记录。`,
      ),
      value: "NORMAL",
    };
  }
  if (impaired) {
    return {
      family: family(id, "CONFIRMED", `已确认诊断匹配${organLabel}受损。`),
      value: "IMPAIRED",
    };
  }
  if (observationState === "EXPIRED") {
    return {
      family: family(
        id,
        "EXPIRED",
        `${organLabel} Observation 缺少可解析的有效时间，或晚于采集时间超过已批准的五分钟时钟偏差，不能视为当前事实。`,
      ),
      value: "NOT_ESTABLISHED",
    };
  }
  return {
    family: family(
      id,
      "NOT_ESTABLISHED",
      `${organLabel}未建立。空诊断不得视为正常。`,
    ),
    value: "NOT_ESTABLISHED",
  };
}

function assembleRedFlag(
  confirmed: readonly ConditionDto[],
  observations: readonly SafetyObservationDto[],
  capturedAt: Date,
): {
  family: SafetyFactFamily;
  establishment: PatientSafetyContext["redFlagEstablishment"];
  codes: string[];
} {
  const codes = [
    ...new Set(
      confirmed.flatMap((item) =>
        item.code.flatMap((coding) => {
          const mapped = RED_FLAG_CODE_MAP[coding.code];
          return mapped ? [mapped] : [];
        }),
      ),
    ),
  ];
  const reviewedNone = hasCurrentReview(
    observations,
    safetyFactReviewCodes.RED_FLAG,
    capturedAt,
  );
  if (codes.length > 0 && reviewedNone) {
    return {
      family: family(
        "RED_FLAG",
        "CONFLICT",
        "已确认红旗诊断，同时又有医生显式确认本次未见红旗，不能选用任一侧。",
      ),
      establishment: "NOT_ESTABLISHED",
      codes: [],
    };
  }
  if (codes.length > 0) {
    return {
      family: family(
        "RED_FLAG",
        "CONFIRMED",
        `已确认红旗编码：${codes.join("、")}。`,
      ),
      establishment: "ESTABLISHED",
      codes,
    };
  }
  if (reviewedNone) {
    return {
      family: family(
        "RED_FLAG",
        "CONFIRMED",
        "医生已显式确认本次未见红旗。空诊断不能替代本记录。",
      ),
      establishment: "ESTABLISHED",
      codes: [],
    };
  }
  return {
    family: family(
      "RED_FLAG",
      "NOT_ESTABLISHED",
      "红旗风险未建立。处方页不得临时勾选冒充已确认事实。",
    ),
    establishment: "NOT_ESTABLISHED",
    codes: [],
  };
}

function assembleCurrentMedication(
  medications: readonly MedicationRequestDto[] | undefined,
): {
  family: SafetyFactFamily;
  codes: string[];
} {
  if (medications === undefined) {
    return {
      family: family(
        "CURRENT_MEDICATION",
        "NOT_ESTABLISHED",
        "当前在用药清单尚未由临床事实源提供，不能视为无在用药。",
      ),
      codes: [],
    };
  }

  const allActive = medications.filter((item) => item.status === "active");
  const uncodedActive = allActive.filter(isUncodedActiveMedicationFact);

  if (uncodedActive.length > 0) {
    return {
      family: family(
        "CURRENT_MEDICATION",
        "NOT_ESTABLISHED",
        `存在 ${uncodedActive.length} 条编码缺失或无法识别的活动在用药医嘱，无法安全确立在用药事实。`,
      ),
      codes: [],
    };
  }

  const active = allActive.filter(isConfirmedActiveMedicationFact);
  const activeCodes = [
    ...new Set(
      active
        .map((item) => item.drugCode.trim())
        .filter((code) => code.length > 0),
    ),
  ];

  if (active.length > 0) {
    return {
      family: family(
        "CURRENT_MEDICATION",
        "CONFIRMED",
        `已确认 ${active.length} 条活动在用药（${activeCodes.length} 种药品）。`,
      ),
      codes: activeCodes,
    };
  }

  return {
    family: family(
      "CURRENT_MEDICATION",
      "CONFIRMED",
      "已从临床事实源核验，未见活动在用药记录。",
    ),
    codes: [],
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function familyCheckKind(id: SafetyFactFamilyId): SafetyCheckKind {
  switch (id) {
    case "AGE":
      return "AGE";
    case "ALLERGY":
      return "ALLERGY";
    case "PREGNANCY_LACTATION":
      return "PREGNANCY_LACTATION";
    case "HEPATIC":
      return "HEPATIC";
    case "RENAL":
      return "RENAL";
    case "CONDITION":
      return "CONTRAINDICATION";
    case "CURRENT_MEDICATION":
      return "DUPLICATE_THERAPY";
    case "RED_FLAG":
      return "RED_FLAG";
  }
}

export function assembleSafetyFactSnapshot(
  input: AssembleSafetyFactSnapshotInput,
): SafetyFactSnapshot {
  const captured = new Date(input.capturedAt);
  if (Number.isNaN(captured.getTime())) {
    throw new Error("采集时间无效。");
  }
  const confirmedConditions = input.conditions.filter(isConfirmedConditionFact);
  const observations = confirmedObservations(input.observations);
  const age = assembleAge(input);
  const allergy = assembleAllergy(input.allergies, input.clinicalNoteText);
  const pregnancy = assemblePregnancy(
    confirmedConditions,
    observations,
    captured,
  );
  const hepatic = assembleOrgan(
    "HEPATIC",
    confirmedConditions,
    observations,
    captured,
  );
  const renal = assembleOrgan(
    "RENAL",
    confirmedConditions,
    observations,
    captured,
  );
  const redFlag = assembleRedFlag(confirmedConditions, observations, captured);
  const conditionFamily =
    confirmedConditions.length > 0
      ? family(
          "CONDITION",
          "CONFIRMED",
          `已确认 ${confirmedConditions.length} 条当前诊断。`,
        )
      : family(
          "CONDITION",
          "NOT_ESTABLISHED",
          "当前接诊没有已确认诊断。空列表不是无疾病。",
        );
  const currentMedication = assembleCurrentMedication(input.medications);

  const families = [
    age.family,
    allergy.family,
    pregnancy.family,
    hepatic.family,
    renal.family,
    conditionFamily,
    currentMedication.family,
    redFlag.family,
  ];
  const incompleteFamilies = families
    .filter((item) => item.status !== "CONFIRMED")
    .map((item) => item.id);

  const patientContext: PatientSafetyContext = {
    allergyEstablishment: allergy.establishment,
    allergies: allergy.items,
    pregnancyLactation: pregnancy.value,
    hepaticFunction: hepatic.value,
    renalFunction: renal.value,
    conditionEstablishment:
      confirmedConditions.length > 0 ? "ESTABLISHED" : "NOT_ESTABLISHED",
    conditionCodes: conditionCodesOf(confirmedConditions),
    currentMedicationCodes: currentMedication.codes,
    redFlagEstablishment: redFlag.establishment,
    redFlagCodes: redFlag.codes,
    ...(age.ageYears !== undefined ? { ageYears: age.ageYears } : {}),
  };

  const sourceRefs: SafetyFactSourceRef[] = [
    { resourceType: "Patient", id: input.patientId },
    ...input.allergies.map((item) => ({
      resourceType: "AllergyIntolerance" as const,
      id: item.id,
      ...(item.version ? { version: item.version } : {}),
    })),
    ...input.conditions.map((item) => ({
      resourceType: "Condition" as const,
      id: item.id,
      ...(item.version ? { version: item.version } : {}),
    })),
    ...(input.medications ?? []).map((item) => ({
      resourceType: "MedicationRequest" as const,
      id: item.id,
      ...(item.version ? { version: item.version } : {}),
    })),
    ...observations.map((item) => ({
      resourceType: "Observation" as const,
      id: item.id,
      ...(item.version ? { version: item.version } : {}),
    })),
  ];

  const inputHash = createHash("sha256")
    .update(
      canonicalJson({
        patientId: input.patientId,
        encounterId: input.encounterId,
        birthDate: input.birthDate ?? null,
        timeZone: input.timeZone,
        patientContext,
        clinicalNoteContentHash: input.clinicalNoteContentHash ?? null,
        families: families.map((item) => ({
          id: item.id,
          status: item.status,
        })),
        sourceRefs,
      }),
    )
    .digest("hex");

  return {
    capturedAt: captured.toISOString(),
    timeZone: input.timeZone,
    patientId: input.patientId,
    encounterId: input.encounterId,
    families,
    incompleteFamilies,
    coverageComplete: incompleteFamilies.length === 0,
    sourceRefs,
    patientContext,
    inputHash,
    ...(input.birthDate ? { birthDate: input.birthDate } : {}),
    ...(age.ageYears !== undefined ? { ageYears: age.ageYears } : {}),
  };
}

export function applySafetyFactSnapshot(
  evaluation: PrescriptionSafetyEvaluation,
  snapshot: SafetyFactSnapshot,
): PrescriptionSafetyEvaluation {
  if (snapshot.coverageComplete || evaluation.overallOutcome === "BLOCKED") {
    return evaluation;
  }
  const extra = snapshot.families
    .filter((item) => item.status !== "CONFIRMED")
    .flatMap((item) => {
      if (item.id === "CURRENT_MEDICATION") {
        return [
          {
            checkKind: "DUPLICATE_THERAPY" as const,
            outcome: "ABSTAIN" as const,
            code: `SAFETY_FACT_${item.id}_INCOMPLETE`,
            message: `「${item.label}」${item.statusLabel}。${item.detail}不能视为该项已通过。`,
            drugCodes: [],
            lineIds: [],
          },
          {
            checkKind: "INTERACTION" as const,
            outcome: "ABSTAIN" as const,
            code: `SAFETY_FACT_${item.id}_INCOMPLETE`,
            message: `「${item.label}」${item.statusLabel}。${item.detail}不能视为该项已通过。`,
            drugCodes: [],
            lineIds: [],
          },
        ];
      }
      return [
        {
          checkKind: familyCheckKind(item.id),
          outcome: "ABSTAIN" as const,
          code: `SAFETY_FACT_${item.id}_INCOMPLETE`,
          message: `「${item.label}」${item.statusLabel}。${item.detail}不能视为该项已通过。`,
          drugCodes: [],
          lineIds: [],
        },
      ];
    });
  return {
    ...evaluation,
    overallOutcome: "ABSTAINED",
    findings: [...evaluation.findings, ...extra],
  };
}
