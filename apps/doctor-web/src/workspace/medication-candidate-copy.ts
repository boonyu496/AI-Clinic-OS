export const demoAiRecommendationDisclaimer =
  "演示占位，不是 L4 候选，未经 Safety Engine";

export const medicationCandidateCopy = {
  title: "请求用药候选",
  idle: "尚未请求。系统不会自动推荐用药。",
  requestAction: "请求用药候选",
  applyAction: "写入处方草稿",
  blockedAction: "已阻断，不可点选",
  draftOnly: "仅草稿，不是正式处方，不能代替签方。",
  tcmNotL4Pass: "中药规则包尚未会签。引擎 PASS 不能构成 L4 安全通过。",
} as const;
