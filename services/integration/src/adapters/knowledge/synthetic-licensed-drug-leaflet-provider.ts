import type { LicensedDrugLeafletProvider } from "../../domain/dispense-leaflet.js";
import {
  dispenseLeafletCopy,
  type LicensedDrugLeafletView,
} from "../../domain/dispense-leaflet.js";

const SYNTHETIC_AMOX = {
  title: "合成阿莫西林 合规说明书摘要（测试许可）",
  usageSummary:
    "遵医嘱口服。本摘要仅供发药核对，不替代完整法定说明书，也不是患者病历。",
  contraindicationSummary: "青霉素类过敏者禁用（合成测试摘要）。",
  cautionSummary: "如出现皮疹、呼吸困难立即停用并就诊（合成测试摘要）。",
  storageSummary: "密封，置干燥处（合成测试摘要）。",
} as const;

const knownCodes = new Set(["SYNTH-DRUG-A", "SYN.AMOX", "AMOX"]);

export class SyntheticLicensedDrugLeafletProvider implements LicensedDrugLeafletProvider {
  constructor(private readonly now: () => Date = () => new Date()) {}

  async readLeaflet(lookup: {
    tenantId: string;
    clinicId: string;
    drugCode: string;
  }): Promise<LicensedDrugLeafletView> {
    if (!knownCodes.has(lookup.drugCode)) {
      return {
        available: false as const,
        drugCode: lookup.drugCode,
        code: "LEAFLET_NOT_LICENSED" as const,
        message: dispenseLeafletCopy.leafletUnavailable,
        isPatientRecord: false as const,
      };
    }
    return {
      available: true as const,
      drugCode: lookup.drugCode,
      title: SYNTHETIC_AMOX.title,
      licenseKind: "SYNTHETIC_TEST_ONLY" as const,
      sourceName: "AI Clinic OS first-party synthetic leaflet pack",
      sourceVersion: "aci0128-leaflet-v1",
      sourceDocumentId: "synth-leaflet-amox-v1",
      publisher: "AI Clinic OS first-party synthetic leaflet pack",
      publicationDate: "2026-09-08",
      applicability: "合成测试发药核对，不替代法定说明书",
      sourceUrl: null,
      archiveReference: "synth-leaflet-amox-v1",
      chapter: "用法",
      pageOrParagraph: "p.1",
      reviewer: "synthetic-reviewer",
      retrievedAt: this.now().toISOString(),
      usageSummary: SYNTHETIC_AMOX.usageSummary,
      contraindicationSummary: SYNTHETIC_AMOX.contraindicationSummary,
      cautionSummary: SYNTHETIC_AMOX.cautionSummary,
      storageSummary: SYNTHETIC_AMOX.storageSummary,
      isPatientRecord: false as const,
    };
  }
}
