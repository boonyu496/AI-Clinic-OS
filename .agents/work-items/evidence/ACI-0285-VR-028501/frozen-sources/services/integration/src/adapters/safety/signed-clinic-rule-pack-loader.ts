import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  safetyRulePackSchema,
  type SafetyRulePack,
} from "../../domain/prescription-safety.js";
import { productionSignedClinicP0CorePin } from "../../domain/safety-rule-pack-governance.js";
import {
  clinicP0CoreRulePackId,
  clinicP0CoreRulePackVersion,
} from "./clinic-p0-core-rule-pack.js";
import { hashRulePackPayload } from "./safety-rule-packs.js";

export class SafetyRulePackIntegrityError extends Error {
  readonly code = "SAFETY_RULE_PACK_INTEGRITY_FAILED" as const;

  constructor(message: string) {
    super(message);
    this.name = "SafetyRulePackIntegrityError";
  }
}

const PACK_FILE_NAME = "clinic-p0-core-v1.json";

export function clinicP0CoreRulePackPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../resources/safety",
    PACK_FILE_NAME,
  );
}

export function verifySignedClinicRulePack(
  raw: unknown,
  expectedContentHash?: string,
): SafetyRulePack {
  const parsed = safetyRulePackSchema.parse(raw);
  const { contentHash, ...payload } = parsed;
  const recomputed = hashRulePackPayload(payload);
  if (recomputed !== contentHash) {
    throw new SafetyRulePackIntegrityError(
      "安全规则包内容哈希与正文不一致，已拒绝加载。",
    );
  }
  if (expectedContentHash && recomputed !== expectedContentHash) {
    throw new SafetyRulePackIntegrityError(
      "安全规则包内容哈希与锁定指纹不符，已拒绝加载。",
    );
  }
  if (parsed.license !== "FIRST_PARTY_CLINIC_AUTHORED") {
    throw new SafetyRulePackIntegrityError(
      "生产规则包许可必须是 FIRST_PARTY_CLINIC_AUTHORED。",
    );
  }
  if (
    parsed.rulePackId !== clinicP0CoreRulePackId ||
    parsed.rulePackVersion !== clinicP0CoreRulePackVersion
  ) {
    throw new SafetyRulePackIntegrityError(
      "安全规则包标识或版本与锁定版本不符，已拒绝加载。",
    );
  }
  return parsed;
}

export function loadSignedClinicP0CoreRulePack(options?: {
  filePath?: string;
  expectedContentHash?: string;
}): SafetyRulePack {
  const filePath = options?.filePath ?? clinicP0CoreRulePackPath();
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    throw new SafetyRulePackIntegrityError(
      "未找到已签名的第一方安全规则包，已失败关闭。",
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SafetyRulePackIntegrityError(
      "安全规则包 JSON 无法解析，已拒绝加载。",
    );
  }
  return verifySignedClinicRulePack(
    raw,
    options?.expectedContentHash ?? productionSignedClinicP0CorePin.contentHash,
  );
}
