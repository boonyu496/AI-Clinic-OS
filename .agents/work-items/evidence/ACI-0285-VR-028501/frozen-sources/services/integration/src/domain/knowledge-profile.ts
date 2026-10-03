export const knowledgeDomains = [
  "KB-OFFICIAL-CLINICAL",
  "KB-DRUG-OFFICIAL",
  "KB-PHARMACOPOEIA-CN",
  "KB-TCM-OFFICIAL",
  "KB-TCM-CLASSICS",
  "KB-TCM-SCHOOL",
  "KB-CLINIC-INTERNAL",
  "KB-SYNTHETIC-TEST",
] as const;

const OFFICIAL_SOURCE_KINDS = new Set(["OFFICIAL"]);

export type KnowledgeDomain = (typeof knowledgeDomains)[number];

export type ClassicPosition = "AFTER_OFFICIAL";

export interface KnowledgeProfileDisplayRules {
  maxClassicResults: number;
  classicPosition: ClassicPosition;
  classicLabel: string;
  schoolLabel: string;
  conflictDisplay: "SIDE_BY_SIDE";
}

export interface KnowledgeProfile {
  profileId: string;
  name: string;
  domainWeights: Record<KnowledgeDomain, number>;
  displayRules: KnowledgeProfileDisplayRules;
}

const defaultDisplayRules: KnowledgeProfileDisplayRules = {
  maxClassicResults: 2,
  classicPosition: "AFTER_OFFICIAL",
  classicLabel: "经典参考",
  schoolLabel: "流派观点（非官方指南）",
  conflictDisplay: "SIDE_BY_SIDE",
};

export const defaultClinicKnowledgeProfile: KnowledgeProfile = {
  profileId: "clinic.p0.combined-default.v1",
  name: "中西医结合诊所默认",
  domainWeights: {
    "KB-OFFICIAL-CLINICAL": 1,
    "KB-DRUG-OFFICIAL": 1,
    "KB-PHARMACOPOEIA-CN": 0.9,
    "KB-TCM-OFFICIAL": 0.9,
    "KB-TCM-CLASSICS": 0.3,
    "KB-TCM-SCHOOL": 0.2,
    "KB-CLINIC-INTERNAL": 0.8,
    "KB-SYNTHETIC-TEST": 0.1,
  },
  displayRules: defaultDisplayRules,
};

export const westernClinicKnowledgeProfile: KnowledgeProfile = {
  profileId: "clinic.p0.western-default.v1",
  name: "西医诊所默认",
  domainWeights: {
    "KB-OFFICIAL-CLINICAL": 1,
    "KB-DRUG-OFFICIAL": 1,
    "KB-PHARMACOPOEIA-CN": 0.9,
    "KB-TCM-OFFICIAL": 0,
    "KB-TCM-CLASSICS": 0,
    "KB-TCM-SCHOOL": 0,
    "KB-CLINIC-INTERNAL": 0.8,
    "KB-SYNTHETIC-TEST": 0.1,
  },
  displayRules: defaultDisplayRules,
};

export const tcmClinicKnowledgeProfile: KnowledgeProfile = {
  profileId: "clinic.p0.tcm-default.v1",
  name: "中医诊所默认",
  domainWeights: {
    "KB-OFFICIAL-CLINICAL": 0,
    "KB-DRUG-OFFICIAL": 0,
    "KB-PHARMACOPOEIA-CN": 0.9,
    "KB-TCM-OFFICIAL": 1,
    "KB-TCM-CLASSICS": 0.4,
    "KB-TCM-SCHOOL": 0.2,
    "KB-CLINIC-INTERNAL": 0.8,
    "KB-SYNTHETIC-TEST": 0.1,
  },
  displayRules: defaultDisplayRules,
};

const knowledgeProfiles: Record<string, KnowledgeProfile> = {
  [defaultClinicKnowledgeProfile.profileId]: defaultClinicKnowledgeProfile,
  [westernClinicKnowledgeProfile.profileId]: westernClinicKnowledgeProfile,
  [tcmClinicKnowledgeProfile.profileId]: tcmClinicKnowledgeProfile,
};

export function isKnowledgeDomain(value: string): value is KnowledgeDomain {
  return (knowledgeDomains as readonly string[]).includes(value);
}

export function resolveKnowledgeProfile(
  profileId: string | undefined,
): KnowledgeProfile | null {
  if (!profileId) {
    return defaultClinicKnowledgeProfile;
  }
  return knowledgeProfiles[profileId] ?? null;
}

export function isOfficialKnowledgeSourceKind(sourceKind: string): boolean {
  return OFFICIAL_SOURCE_KINDS.has(sourceKind);
}

export function resolveKnowledgeDomain(input: {
  identityKind:
    "drug" | "herb" | "formula" | "classic" | "diagnosis" | "acupoint";
  sourceKind: string;
}): KnowledgeDomain {
  if (
    input.sourceKind === "SCHOOL_OF_THOUGHT" ||
    input.sourceKind.includes("SCHOOL")
  ) {
    return "KB-TCM-SCHOOL";
  }
  if (input.sourceKind === "INTERNAL") {
    return "KB-CLINIC-INTERNAL";
  }
  if (input.identityKind === "classic" || input.sourceKind === "CLASSIC") {
    return "KB-TCM-CLASSICS";
  }
  if (!isOfficialKnowledgeSourceKind(input.sourceKind)) {
    return "KB-SYNTHETIC-TEST";
  }
  if (input.identityKind === "drug") {
    return "KB-DRUG-OFFICIAL";
  }
  if (
    input.identityKind === "herb" ||
    input.identityKind === "formula" ||
    input.identityKind === "diagnosis" ||
    input.identityKind === "acupoint"
  ) {
    return "KB-TCM-OFFICIAL";
  }
  return "KB-OFFICIAL-CLINICAL";
}

export function domainDisplayLabel(
  domain: KnowledgeDomain,
  profile: KnowledgeProfile = defaultClinicKnowledgeProfile,
  sourceKind?: string,
): string {
  if (domain === "KB-TCM-CLASSICS") {
    return profile.displayRules.classicLabel;
  }
  if (domain === "KB-TCM-SCHOOL") {
    return profile.displayRules.schoolLabel;
  }
  if (domain === "KB-SYNTHETIC-TEST") {
    if (sourceKind === "SYNTHETIC_TEST_ONLY") {
      return "合成夹具（非官方出处）";
    }
    return "非官方参考（未核验）";
  }
  if (domain === "KB-DRUG-OFFICIAL" || domain === "KB-PHARMACOPOEIA-CN") {
    return "药品说明书/药典标准";
  }
  if (domain === "KB-TCM-OFFICIAL") {
    return "中医官方规范";
  }
  if (domain === "KB-CLINIC-INTERNAL") {
    return "诊所内部知识";
  }
  return "官方/现行规范";
}
