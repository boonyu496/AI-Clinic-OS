/** Knowledge provenance is populated by a validated import adapter, never by a review request. */
export interface KnowledgeReleaseProvenance {
  purpose:
    "IDENTITY_ONLY" | "STRUCTURED_DRUG_INSTRUCTION" | "KNOWLEDGE_REFERENCE";
  sourceFileSha256: string;
  sourceUrl: string;
  versionLabel: string;
  licenseReference: string;
  allowedUse: string;
  expiryDate?: string | null;
  productLinks?: readonly {
    genericName: string;
    approvalNumber: string;
    dosageForm: string;
    strength: string;
    manufacturer: string;
  }[];
}

export interface KnowledgeReleaseSource {
  sourceKind: string;
  licenseKind?: string;
  title: string;
  publisher: string;
  versionLabel: string;
  contentSha256: string;
  sourceProvenance?: KnowledgeReleaseProvenance | null;
  importedBy?: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export const isKnowledgeSha256 = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function knowledgeSourceLicenseMatches(
  sourceKind: string,
  licenseKind: string,
): boolean {
  if (licenseKind === "SYNTHETIC_TEST_ONLY")
    return sourceKind === "SYNTHETIC_TEST_ONLY";
  if (licenseKind === "OFFICIAL_PUBLIC_NOTICE")
    return sourceKind === "OFFICIAL";
  if (licenseKind === "FIRST_PARTY_CLINIC_AUTHORED")
    return sourceKind === "INTERNAL";
  return (
    licenseKind === "FIRST_PARTY_LICENSED" &&
    [
      "OFFICIAL",
      "CLASSIC",
      "SCHOOL_OF_THOUGHT",
      "INTERNAL",
      "PATIENT_EDUCATION",
    ].includes(sourceKind)
  );
}

export function hasValidKnowledgeReleaseSource(
  source: KnowledgeReleaseSource,
  now: Date = new Date(),
  requireReview = false,
): boolean {
  if (
    !knowledgeSourceLicenseMatches(
      source.sourceKind,
      source.licenseKind ?? "",
    ) ||
    !isKnowledgeSha256(source.contentSha256) ||
    !source.title.trim() ||
    !source.publisher.trim() ||
    !source.versionLabel.trim()
  )
    return false;
  const authored = source.licenseKind === "FIRST_PARTY_CLINIC_AUTHORED";
  if (
    requireReview &&
    (!source.reviewedBy?.trim() ||
      !source.reviewedAt ||
      !Number.isFinite(Date.parse(source.reviewedAt)) ||
      Date.parse(source.reviewedAt) > now.getTime() ||
      (!authored && source.reviewedBy === source.importedBy))
  )
    return false;
  if (source.licenseKind === "SYNTHETIC_TEST_ONLY" || authored) return true;
  const proof = source.sourceProvenance;
  if (
    !proof ||
    !isKnowledgeSha256(proof.sourceFileSha256) ||
    typeof proof.sourceUrl !== "string" ||
    !proof.sourceUrl.trim() ||
    /unverified|synthetic/i.test(proof.sourceUrl) ||
    typeof proof.licenseReference !== "string" ||
    !proof.licenseReference.trim() ||
    proof.versionLabel !== source.versionLabel
  )
    return false;
  if (
    proof.expiryDate &&
    (!Number.isFinite(Date.parse(proof.expiryDate)) ||
      Date.parse(proof.expiryDate) <= now.getTime())
  )
    return false;
  if (source.licenseKind === "OFFICIAL_PUBLIC_NOTICE") {
    return (
      proof.purpose === "IDENTITY_ONLY" &&
      proof.allowedUse === "clinic-scoped-identity-fields"
    );
  }
  if (proof.purpose === "STRUCTURED_DRUG_INSTRUCTION") {
    return (
      source.sourceKind === "INTERNAL" &&
      proof.allowedUse === "clinic-scoped-structured-fields" &&
      Array.isArray(proof.productLinks) &&
      proof.productLinks.length > 0 &&
      proof.productLinks.every(
        (product) =>
          product &&
          [
            product.genericName,
            product.approvalNumber,
            product.dosageForm,
            product.strength,
            product.manufacturer,
          ].every((value) => typeof value === "string" && !!value.trim()),
      )
    );
  }
  return (
    proof.purpose === "KNOWLEDGE_REFERENCE" &&
    proof.allowedUse === "clinic-scoped-reference"
  );
}

export function canUseDrugInstructionSource(
  source: KnowledgeReleaseSource,
  now = new Date(),
): boolean {
  return (
    hasValidKnowledgeReleaseSource(source, now) &&
    (source.licenseKind === "SYNTHETIC_TEST_ONLY" ||
      (source.licenseKind === "FIRST_PARTY_LICENSED" &&
        source.sourceProvenance?.purpose === "STRUCTURED_DRUG_INSTRUCTION"))
  );
}

export function drugInstructionMatchesSource(
  instruction: {
    drugCode: string;
    genericName: string;
    approvalNumber?: string | null;
    dosageForm?: string | null;
    strength?: string | null;
    manufacturer?: string | null;
    sourceFileSha256?: string | null;
    sourceUrl?: string | null | undefined;
    versionLabel: string;
  },
  release: KnowledgeReleaseSource,
  drugs: readonly {
    id: string;
    nedlCode: string | null;
    genericName: string;
    approvalNumber: string | null;
    dosageForm: string | null;
    strength: string | null;
    manufacturer: string | null;
  }[],
  now = new Date(),
): boolean {
  if (!canUseDrugInstructionSource(release, now)) return false;
  // Synthetic contracts stay explicitly synthetic; they cannot become official or licensed evidence.
  if (release.licenseKind === "SYNTHETIC_TEST_ONLY") return true;
  const proof = release.sourceProvenance!;
  if (
    instruction.sourceFileSha256 !== proof.sourceFileSha256 ||
    instruction.sourceUrl !== proof.sourceUrl ||
    instruction.versionLabel !== proof.versionLabel
  )
    return false;
  const sameProduct = (
    product:
      (typeof drugs)[number] | NonNullable<typeof proof.productLinks>[number],
  ) =>
    product.genericName === instruction.genericName &&
    product.approvalNumber === instruction.approvalNumber &&
    product.dosageForm === instruction.dosageForm &&
    product.strength === instruction.strength &&
    product.manufacturer === instruction.manufacturer;
  return (
    !!proof.productLinks?.some(sameProduct) &&
    drugs.some(
      (drug) =>
        (instruction.drugCode === drug.id ||
          instruction.drugCode === (drug.nedlCode ?? drug.approvalNumber)) &&
        sameProduct(drug),
    )
  );
}

export function hasIndependentDrugInstructionReview(
  instruction: {
    importedBy?: string | null;
    reviewedBy?: string | null;
    reviewedAt?: string | null;
  },
  release: KnowledgeReleaseSource,
  now = new Date(),
): boolean {
  if (release.licenseKind === "SYNTHETIC_TEST_ONLY") return true;
  return (
    !!instruction.importedBy?.trim() &&
    !!instruction.reviewedBy?.trim() &&
    instruction.importedBy !== instruction.reviewedBy &&
    !!instruction.reviewedAt &&
    Number.isFinite(Date.parse(instruction.reviewedAt)) &&
    Date.parse(instruction.reviewedAt) <= now.getTime()
  );
}
