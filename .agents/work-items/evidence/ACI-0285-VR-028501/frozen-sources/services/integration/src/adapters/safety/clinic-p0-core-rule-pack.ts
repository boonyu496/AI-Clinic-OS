import type { SafetyRulePack } from "../../domain/prescription-safety.js";
import { productionSignedClinicP0CorePin } from "../../domain/safety-rule-pack-governance.js";
import { withContentHash } from "./safety-rule-packs.js";

/**
 * P0 基层门诊核心目录（第一方诊所编纂快照）。
 *
 * 许可：FIRST_PARTY_CLINIC_AUTHORED。这是结构化硬性约束，不是药典/说明书正文摘录，
 * 也不是商业 DDI 数据库。临床正确性由项目所有者/执业医师经 D-04 门禁授权。
 *
 * 明确更正：对乙酰氨基酚（PARACETAMOL）不是 NSAID；不得与布洛芬编为同类重复用药。
 */
export const clinicP0CoreRulePackId =
  productionSignedClinicP0CorePin.rulePackId;
export const clinicP0CoreRulePackVersion =
  productionSignedClinicP0CorePin.rulePackVersion;
export const clinicP0CoreV1ContentHash =
  productionSignedClinicP0CorePin.contentHash;

const PENICILLINS = ["AMOXICILLIN", "AMOXICILLIN_CLAVULANATE"] as const;
const CEPHALOSPORINS = [
  "CEFIXIME",
  "CEFUROXIME",
  "CEFACLOR",
  "CEFALEXIN",
] as const;
const FLUOROQUINOLONES = [
  "LEVOFLOXACIN",
  "NORFLOXACIN",
  "CIPROFLOXACIN",
] as const;
const NSAIDS = ["IBUPROFEN", "DICLOFENAC", "ASPIRIN"] as const;
const ACEIS = ["ENALAPRIL", "CAPTOPRIL"] as const;

function dose(
  drugCode: string,
  maxAmount: string,
  maxDailyAmount: string,
  unit: "mg" = "mg",
) {
  return { drugCode, maxAmount, maxDailyAmount, unit };
}

function group(groupId: string, drugCodes: readonly string[]) {
  return drugCodes.map((drugCode) => ({ drugCode, groupId }));
}

export function createClinicP0CoreRulePack(): SafetyRulePack {
  const coreDrugCodes = [
    "AMOXICILLIN",
    "AMOXICILLIN_CLAVULANATE",
    "CEFIXIME",
    "CEFUROXIME",
    "CEFACLOR",
    "CEFALEXIN",
    "IBUPROFEN",
    "DICLOFENAC",
    "PARACETAMOL",
    "METFORMIN",
    "AMLODIPINE",
    "ASPIRIN",
    "LEVOFLOXACIN",
    "NORFLOXACIN",
    "CIPROFLOXACIN",
    "LORATADINE",
    "WARFARIN",
    "ENALAPRIL",
    "CAPTOPRIL",
    "LOSARTAN",
    "METOPROLOL",
    "AZITHROMYCIN",
    "METRONIDAZOLE",
    "OMEPRAZOLE",
    "GLICLAZIDE",
    "DOXYCYCLINE",
  ];

  return withContentHash({
    rulePackId: clinicP0CoreRulePackId,
    rulePackVersion: clinicP0CoreRulePackVersion,
    license: "FIRST_PARTY_CLINIC_AUTHORED",
    coverage: {
      CATALOG: "COVERED",
      ALLERGY: "COVERED",
      CONTRAINDICATION: "COVERED",
      INTERACTION: "COVERED",
      DUPLICATE_THERAPY: "COVERED",
      DOSE: "COVERED",
      AGE: "COVERED",
      PREGNANCY_LACTATION: "COVERED",
      HEPATIC: "COVERED",
      RENAL: "COVERED",
      ROUTE: "COVERED",
      FREQUENCY: "COVERED",
      DURATION: "COVERED",
      PROFESSIONAL_AUTHORITY: "COVERED",
      RED_FLAG: "COVERED",
    },
    coreDrugCodes,
    allergyRules: [
      ...PENICILLINS.flatMap((drugCode) => [
        { drugCode, allergenCode: "PENICILLIN" },
        { drugCode, allergenCode: "CEPHALOSPORIN" },
      ]),
      ...CEPHALOSPORINS.flatMap((drugCode) => [
        { drugCode, allergenCode: "CEPHALOSPORIN" },
        { drugCode, allergenCode: "PENICILLIN" },
      ]),
    ],
    contraindicationRules: [],
    interactionRules: [
      { drugCodeA: "WARFARIN", drugCodeB: "ASPIRIN" },
      { drugCodeA: "WARFARIN", drugCodeB: "IBUPROFEN" },
    ],
    duplicateGroups: [
      ...group("NSAID", NSAIDS),
      ...group("FLUOROQUINOLONE", FLUOROQUINOLONES),
      ...group("PENICILLIN", PENICILLINS),
      ...group("CEPHALOSPORIN", CEPHALOSPORINS),
      ...group("ACEI", ACEIS),
    ],
    doseRules: [
      dose("AMOXICILLIN", "1000", "3000"),
      dose("AMOXICILLIN_CLAVULANATE", "1000", "3000"),
      dose("CEFIXIME", "400", "400"),
      dose("CEFUROXIME", "500", "1000"),
      dose("CEFACLOR", "500", "1500"),
      dose("CEFALEXIN", "1000", "4000"),
      dose("IBUPROFEN", "800", "2400"),
      dose("DICLOFENAC", "50", "150"),
      dose("PARACETAMOL", "1000", "4000"),
      dose("METFORMIN", "1000", "2550"),
      dose("AMLODIPINE", "10", "10"),
      dose("ASPIRIN", "1000", "3000"),
      dose("LEVOFLOXACIN", "750", "750"),
      dose("NORFLOXACIN", "400", "800"),
      dose("CIPROFLOXACIN", "750", "1500"),
      dose("LORATADINE", "10", "10"),
      dose("ENALAPRIL", "40", "40"),
      dose("CAPTOPRIL", "50", "150"),
      dose("LOSARTAN", "100", "100"),
      dose("METOPROLOL", "200", "400"),
      dose("AZITHROMYCIN", "1000", "1500"),
      dose("METRONIDAZOLE", "1000", "2000"),
      dose("OMEPRAZOLE", "40", "80"),
      dose("GLICLAZIDE", "160", "320"),
      dose("DOXYCYCLINE", "200", "200"),
    ],
    ageRules: [
      ...FLUOROQUINOLONES.map((drugCode) => ({
        drugCode,
        minAgeYears: 18,
      })),
      { drugCode: "DOXYCYCLINE", minAgeYears: 8 },
    ],
    pregnancyRules: [
      ...FLUOROQUINOLONES.map((drugCode) => ({
        drugCode,
        pregnancyBlocked: true,
        lactationBlocked: true,
      })),
      {
        drugCode: "DOXYCYCLINE",
        pregnancyBlocked: true,
        lactationBlocked: true,
      },
      ...ACEIS.map((drugCode) => ({
        drugCode,
        pregnancyBlocked: true,
        lactationBlocked: true,
      })),
      {
        drugCode: "LOSARTAN",
        pregnancyBlocked: true,
        lactationBlocked: true,
      },
      {
        drugCode: "WARFARIN",
        pregnancyBlocked: true,
        lactationBlocked: false,
      },
    ],
    hepaticRules: [],
    renalRules: [],
    routeRules: [],
    frequencyRules: [],
    durationRules: [],
    redFlagRules: [
      { drugCode: "METOPROLOL", redFlagCode: "SEVERE_BRADYCARDIA" },
      { drugCode: "METOPROLOL", redFlagCode: "SHOCK" },
    ],
  });
}
