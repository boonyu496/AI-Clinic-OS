import type { ResourceScope } from "../../domain/authorization.js";
import type { SafetyRulePack } from "../../domain/prescription-safety.js";
import type { SafetyRulePackProvider } from "../../ports/safety-rule-pack-provider.js";
import { createEmptyClinicRulePack } from "./safety-rule-packs.js";

/**
 * P0 默认规则包由调用方注入。生产 server 加载已签名第一方快照并哈希强校验；
 * 测试可注入空包或 SYNTHETIC_TEST_ONLY 夹具。空包不得作为生产默认。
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
