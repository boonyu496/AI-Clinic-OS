import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import { tcmProcessingCatalogVersion } from "../../domain/tcm-processing.js";
import {
  parseValidatedTcmSafetyRulePack,
  tcmSafetyCheckKinds,
  TcmSafetyRulePackIntegrityError,
  type TcmSafetyRulePack,
} from "../../domain/tcm-prescription-safety.js";

/**
 * First-party TCM core safety snapshot.
 *
 * License: FIRST_PARTY_CLINIC_AUTHORED. Structured hard constraints from
 * publicly known 十八反 / 十九畏 / 药典毒性与妊娠禁忌，not label prose and
 * not a commercial DDI database.
 *
 * NOT production-pinned. clinic.p0.core v1 remains the only signed
 * production pack. This pack stays a clinic-doctor sign-off candidate.
 */
export const clinicP0TcmCoreRulePackId = "clinic.p0.tcm-core";
export const clinicP0TcmCoreRulePackVersion = "1";
export const clinicP0TcmCoreV1ContentHash =
  "e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3";

function covered(): TcmSafetyRulePack["coverage"] {
  return Object.fromEntries(
    tcmSafetyCheckKinds.map((kind) => [kind, "COVERED"]),
  ) as TcmSafetyRulePack["coverage"];
}

function withTcmContentHash(
  pack: Omit<TcmSafetyRulePack, "contentHash">,
): TcmSafetyRulePack {
  return parseValidatedTcmSafetyRulePack({
    ...pack,
    contentHash: hashCanonicalJson(pack),
  });
}

function pair(
  herbCodeA: string,
  herbCodeB: string,
  nameA: string,
  nameB: string,
  group: string,
) {
  return { herbCodeA, herbCodeB, nameA, nameB, group };
}

function fear(
  herbCodeA: string,
  herbCodeB: string,
  nameA: string,
  nameB: string,
) {
  return { herbCodeA, herbCodeB, nameA, nameB };
}

export function createClinicP0TcmCoreRulePack(): TcmSafetyRulePack {
  const sameSubstanceAliasGroups = [
    {
      canonicalCode: "puxiao",
      canonicalName: "朴硝",
      aliases: [{ herbCode: "mangxiao", name: "芒硝" }],
    },
    {
      canonicalCode: "guangui",
      canonicalName: "官桂",
      aliases: [{ herbCode: "rougui", name: "肉桂" }],
    },
  ];

  const incompatibilityIdentityGroups = [
    {
      canonicalCode: "wutou",
      canonicalName: "乌头",
      aliases: [
        { herbCode: "chuanwu", name: "川乌" },
        { herbCode: "caowu", name: "草乌" },
        { herbCode: "fuzi", name: "附子" },
      ],
    },
    {
      canonicalCode: "beimu",
      canonicalName: "贝母",
      aliases: [
        { herbCode: "chuanbeimu", name: "川贝母" },
        { herbCode: "zhebeimu", name: "浙贝母" },
      ],
    },
    {
      canonicalCode: "gualou",
      canonicalName: "瓜蒌",
      aliases: [
        { herbCode: "gualoupi", name: "瓜蒌皮" },
        { herbCode: "gualouren", name: "瓜蒌仁" },
        { herbCode: "tianhuafen", name: "天花粉" },
      ],
    },
    {
      canonicalCode: "shaoyao",
      canonicalName: "芍药",
      aliases: [
        { herbCode: "baishao", name: "白芍" },
        { herbCode: "chishao", name: "赤芍" },
      ],
    },
    {
      canonicalCode: "shashen",
      canonicalName: "沙参",
      aliases: [
        { herbCode: "beishashen", name: "北沙参" },
        { herbCode: "nanshashen", name: "南沙参" },
      ],
    },
    {
      canonicalCode: "puxiao",
      canonicalName: "朴硝",
      aliases: [{ herbCode: "mangxiao", name: "芒硝" }],
    },
    {
      canonicalCode: "guangui",
      canonicalName: "官桂",
      aliases: [{ herbCode: "rougui", name: "肉桂" }],
    },
  ];

  const eighteenIncompatibleRules = [
    pair("gancao", "gansui", "甘草", "甘遂", "甘草组"),
    pair("gancao", "daji", "甘草", "大戟", "甘草组"),
    pair("gancao", "haizao", "甘草", "海藻", "甘草组"),
    pair("gancao", "yuanhua", "甘草", "芫花", "甘草组"),
    pair("wutou", "beimu", "乌头", "贝母", "乌头组"),
    pair("wutou", "gualou", "乌头", "瓜蒌", "乌头组"),
    pair("wutou", "banxia", "乌头", "半夏", "乌头组"),
    pair("wutou", "bailian", "乌头", "白蔹", "乌头组"),
    pair("wutou", "baiji", "乌头", "白及", "乌头组"),
    pair("lilu", "renshen", "藜芦", "人参", "藜芦组"),
    pair("lilu", "shashen", "藜芦", "沙参", "藜芦组"),
    pair("lilu", "danshen", "藜芦", "丹参", "藜芦组"),
    pair("lilu", "xuanshen", "藜芦", "玄参", "藜芦组"),
    pair("lilu", "kushen", "藜芦", "苦参", "藜芦组"),
    pair("lilu", "xixin", "藜芦", "细辛", "藜芦组"),
    pair("lilu", "shaoyao", "藜芦", "芍药", "藜芦组"),
  ];

  const nineteenFearRules = [
    fear("liuhuang", "puxiao", "硫黄", "朴硝"),
    fear("shuiyin", "pishuang", "水银", "砒霜"),
    fear("langdu", "mituoseng", "狼毒", "密陀僧"),
    fear("badou", "qianniuzi", "巴豆", "牵牛子"),
    fear("dingxiang", "yujin", "丁香", "郁金"),
    fear("chuanwu", "xijiao", "川乌", "犀角"),
    fear("yaxiao", "sanleng", "牙硝", "三棱"),
    fear("guangui", "chishizhi", "官桂", "赤石脂"),
    fear("renshen", "wulingzhi", "人参", "五灵脂"),
  ];

  const pregnancyForbiddenHerbs = [
    { herbCode: "banxia", name: "半夏", level: "FORBIDDEN" as const },
    { herbCode: "fuzi", name: "附子", level: "FORBIDDEN" as const },
    { herbCode: "chuanwu", name: "川乌", level: "FORBIDDEN" as const },
    { herbCode: "caowu", name: "草乌", level: "FORBIDDEN" as const },
    { herbCode: "shexiang", name: "麝香", level: "FORBIDDEN" as const },
    { herbCode: "sanleng", name: "三棱", level: "FORBIDDEN" as const },
    { herbCode: "ezhu", name: "莪术", level: "FORBIDDEN" as const },
    { herbCode: "yuanhua", name: "芫花", level: "FORBIDDEN" as const },
    { herbCode: "gansui", name: "甘遂", level: "FORBIDDEN" as const },
    { herbCode: "badou", name: "巴豆", level: "FORBIDDEN" as const },
    { herbCode: "banmao", name: "斑蝥", level: "FORBIDDEN" as const },
    { herbCode: "maqianzi", name: "马钱子", level: "FORBIDDEN" as const },
    { herbCode: "dahuang", name: "大黄", level: "CAUTION" as const },
    { herbCode: "mangxiao", name: "芒硝", level: "CAUTION" as const },
    { herbCode: "taoren", name: "桃仁", level: "CAUTION" as const },
    { herbCode: "honghua", name: "红花", level: "CAUTION" as const },
  ];

  const toxicHerbs = [
    {
      herbCode: "fuzi",
      name: "附子",
      toxicity: "TOXIC" as const,
      maxDoseG: "15",
    },
    {
      herbCode: "chuanwu",
      name: "川乌",
      toxicity: "TOXIC" as const,
      maxDoseG: "3",
    },
    {
      herbCode: "caowu",
      name: "草乌",
      toxicity: "TOXIC" as const,
      maxDoseG: "3",
    },
    {
      herbCode: "banmao",
      name: "斑蝥",
      toxicity: "GREATLY_TOXIC" as const,
      maxDoseG: "0.06",
    },
    {
      herbCode: "maqianzi",
      name: "马钱子",
      toxicity: "GREATLY_TOXIC" as const,
      maxDoseG: "0.6",
    },
    {
      herbCode: "chansu",
      name: "蟾酥",
      toxicity: "TOXIC" as const,
      maxDoseG: "0.03",
    },
    {
      herbCode: "quanxie",
      name: "全蝎",
      toxicity: "TOXIC" as const,
      maxDoseG: "5",
    },
    {
      herbCode: "wugong",
      name: "蜈蚣",
      toxicity: "TOXIC" as const,
      maxDoseG: "3",
    },
  ];

  const herbDoseRanges = [
    { herbCode: "gancao", minDoseG: "2", maxDoseG: "10", unit: "g" as const },
    { herbCode: "fuzi", minDoseG: "3", maxDoseG: "15", unit: "g" as const },
    { herbCode: "chuanwu", maxDoseG: "3", unit: "g" as const },
    { herbCode: "caowu", maxDoseG: "3", unit: "g" as const },
    { herbCode: "banmao", maxDoseG: "0.06", unit: "g" as const },
    { herbCode: "maqianzi", maxDoseG: "0.6", unit: "g" as const },
    { herbCode: "chansu", maxDoseG: "0.03", unit: "g" as const },
    { herbCode: "quanxie", maxDoseG: "5", unit: "g" as const },
    { herbCode: "wugong", maxDoseG: "3", unit: "g" as const },
  ];

  const coreHerbCodes = [
    ...new Set([
      "gancao",
      ...eighteenIncompatibleRules.flatMap((rule) => [
        rule.herbCodeA,
        rule.herbCodeB,
      ]),
      ...nineteenFearRules.flatMap((rule) => [rule.herbCodeA, rule.herbCodeB]),
      ...pregnancyForbiddenHerbs.map((rule) => rule.herbCode),
      ...toxicHerbs.map((rule) => rule.herbCode),
      ...sameSubstanceAliasGroups.flatMap((group) => [
        group.canonicalCode,
        ...group.aliases.map((alias) => alias.herbCode),
      ]),
      ...incompatibilityIdentityGroups.flatMap((group) => [
        group.canonicalCode,
        ...group.aliases.map((alias) => alias.herbCode),
      ]),
    ]),
  ].sort((left, right) => left.localeCompare(right));

  const doseCodes = new Set(herbDoseRanges.map((rule) => rule.herbCode));
  const toxicCodes = new Set(toxicHerbs.map((rule) => rule.herbCode));
  const pregnancyCodes = new Set(
    pregnancyForbiddenHerbs.map((rule) => rule.herbCode),
  );
  const sameSubstanceCanonical = new Map<string, string>();
  for (const group of sameSubstanceAliasGroups) {
    sameSubstanceCanonical.set(group.canonicalCode, group.canonicalCode);
    for (const alias of group.aliases) {
      sameSubstanceCanonical.set(alias.herbCode, group.canonicalCode);
    }
  }

  const listedFor = (codes: Set<string>, herbCode: string): boolean => {
    const identity = sameSubstanceCanonical.get(herbCode) ?? herbCode;
    if (codes.has(herbCode) || codes.has(identity)) return true;
    for (const listed of codes) {
      if ((sameSubstanceCanonical.get(listed) ?? listed) === identity) {
        return true;
      }
    }
    return false;
  };

  const herbFamilyApplicability = coreHerbCodes.map((herbCode) => {
    const doseListed = listedFor(doseCodes, herbCode);
    const toxicListed = listedFor(toxicCodes, herbCode);
    const pregnancyListed = listedFor(pregnancyCodes, herbCode);
    return {
      herbCode,
      TCM_DOSE_RANGE: doseListed ? ("RULE" as const) : ("UNWRITTEN" as const),
      TCM_TOXIC_HERB: toxicListed
        ? ("RULE" as const)
        : ("NOT_APPLICABLE" as const),
      TCM_PREGNANCY_FORBIDDEN: pregnancyListed
        ? ("RULE" as const)
        : ("UNWRITTEN" as const),
      TCM_PROCESSING: "RULE" as const,
    };
  });

  const processingRules = coreHerbCodes.map((herbCode) => ({
    herbCode,
    allowedCodes: ["RAW", "PREPARED"] as Array<"RAW" | "PREPARED">,
  }));

  return withTcmContentHash({
    rulePackId: clinicP0TcmCoreRulePackId,
    rulePackVersion: clinicP0TcmCoreRulePackVersion,
    license: "FIRST_PARTY_CLINIC_AUTHORED",
    coverage: covered(),
    coreHerbCodes,
    sameSubstanceAliasGroups,
    incompatibilityIdentityGroups,
    herbFamilyApplicability,
    eighteenIncompatibleRules,
    nineteenFearRules,
    pregnancyForbiddenHerbs,
    toxicHerbs,
    herbDoseRanges,
    processingCatalogVersion: tcmProcessingCatalogVersion,
    processingRules,
  });
}

export function clinicP0TcmCoreRulePackPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../resources/safety",
    "clinic-p0-tcm-core-v1.json",
  );
}

export function loadCandidateClinicP0TcmCoreRulePack(options?: {
  filePath?: string;
  expectedContentHash?: string;
}): TcmSafetyRulePack {
  const filePath = options?.filePath ?? clinicP0TcmCoreRulePackPath();
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    throw new TcmSafetyRulePackIntegrityError(
      "未找到中药安全规则候选包，已失败关闭。",
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TcmSafetyRulePackIntegrityError(
      "中药安全规则候选包 JSON 无法解析，已拒绝加载。",
    );
  }
  const parsed = parseValidatedTcmSafetyRulePack(raw);
  const expected = options?.expectedContentHash ?? clinicP0TcmCoreV1ContentHash;
  if (parsed.contentHash !== expected) {
    throw new TcmSafetyRulePackIntegrityError(
      "中药安全规则候选包内容哈希与候选指纹不符，已拒绝加载。",
    );
  }
  if (
    parsed.rulePackId !== clinicP0TcmCoreRulePackId ||
    parsed.rulePackVersion !== clinicP0TcmCoreRulePackVersion
  ) {
    throw new TcmSafetyRulePackIntegrityError(
      "中药安全规则候选包标识或版本与锁定版本不符，已拒绝加载。",
    );
  }
  return parsed;
}

export function clinicP0TcmCoreCandidatePin() {
  return {
    rulePackId: clinicP0TcmCoreRulePackId,
    rulePackVersion: clinicP0TcmCoreRulePackVersion,
    contentHash: clinicP0TcmCoreV1ContentHash,
    productionPinned: false as const,
  };
}
