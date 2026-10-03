import type { ResourceScope } from "../domain/authorization.js";
import type { SafetyRulePack } from "../domain/prescription-safety.js";

export interface SafetyRulePackProvider {
  getActivePack(scope: ResourceScope): Promise<SafetyRulePack>;
}
