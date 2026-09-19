import { clinicP0TcmCoreCandidatePin } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";

/**
 * TCM rule-pack co-sign is a clinic-doctor human gate.
 * Software flags, implementer action, and engine PASS cannot pin production.
 */
export const tcmRulePackCoSignStatus = "BLOCKED" as const;

export function tcmProductionEnablement(input?: {
  softwareFlag?: boolean;
  unsignedEnginePass?: boolean;
}): {
  signed: false;
  productionPinned: false;
  coSignStatus: typeof tcmRulePackCoSignStatus;
} {
  const pin = clinicP0TcmCoreCandidatePin();
  const softwareTriedToEnable = Boolean(
    input?.softwareFlag || input?.unsignedEnginePass,
  );
  return {
    signed: false,
    productionPinned: softwareTriedToEnable ? false : pin.productionPinned,
    coSignStatus: tcmRulePackCoSignStatus,
  };
}
