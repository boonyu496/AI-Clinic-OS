export const medicationCandidateCopy = {
  title: "用药方案候选",
  kicker: "须显式请求。仅草稿，不是已通过推荐，不能代替签方。",
  signedKicker: "正式处方已签署",
  signedNote: "用药候选已由医生签署为正式处方。候选不能代替或改写该签署。",
  idle: "尚未请求。系统不会自动推荐用药。",
  requestAction: "请求用药候选",
  applyAction: "写入处方草稿",
  blockedAction: "已阻断，不可点选",
  draftOnly: "仅草稿，不是正式处方，不能代替签方。",
  tcmNotL4Pass: "中药规则包尚未会签。引擎 PASS 不能构成 L4 安全通过。",
  formulaDraft:
    "方剂候选按目录身份写入单行草稿，不是整方组成编辑器，非正式处方，须医生签署。",
  manualEntryAction: "前往手工开方（处方签署）",
  manualEntryHint:
    "知识或用药候选不可用时，请到处方签署页手工开方。AI 失败不阻断手工路径。",
  wholePrescriptionBlocked: "整方安全检查已阻断，不能把该候选写入处方草稿。",
  westernKind: "西药候选",
  herbKind: "中药饮片候选",
  formulaKind: "中药方剂候选",
  notPassed: "不是已通过",
  acupunctureTitle: "针灸 / 艾灸记录",
  acupunctureUnavailable:
    "正式针灸/艾灸操作属于 Medplum Procedure。本切片未接线写路径，不得另建临床记录表。请继续手工病历。",
} as const;

export function medicationCandidateKindLabel(
  kind: "WESTERN_DRUG" | "TCM_HERB" | "TCM_FORMULA",
): string {
  if (kind === "TCM_FORMULA") return medicationCandidateCopy.formulaKind;
  if (kind === "TCM_HERB") return medicationCandidateCopy.herbKind;
  return medicationCandidateCopy.westernKind;
}
