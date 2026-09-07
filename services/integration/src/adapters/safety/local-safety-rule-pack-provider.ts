import type { ResourceScope } from "../../domain/authorization.js";
import type { SafetyRulePack } from "../../domain/prescription-safety.js";
import type { SafetyRulePackProvider } from "../../ports/safety-rule-pack-provider.js";
import { createEmptyClinicRulePack } from "./safety-rule-packs.js";

/**
 * P0 默认规则包为空快照：全部检查族 NOT_COVERED，评估只能弃答。
 * 合成夹具仅由测试注入，不得作为生产默认。
 */
export class LocalSafetyRulePackProvider implements SafetyRulePackProvider {
  constructor(
    private readonly pack: SafetyRulePack = createEmptyClinicRulePack(),
  ) {}

  async getActivePack(scope: ResourceScope): Promise<SafetyRulePack> {
    void scope;
    return this.pack;
  }
}
