import { useEffect, useRef, useState } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  getDiagnosisMaterialContext,
  submitDiagnosisMaterialDraft,
  type DiagnosisMaterialContext,
  type DiagnosisMaterialInput,
  type DiagnosisMaterialKind,
} from "../api/clinic-api";
const sections: Array<{
  kind: DiagnosisMaterialKind;
  label: string;
  hint: string;
  placeholder: string;
}> = [
  {
    kind: "QUALIFICATION",
    label: "执业核验资料",
    hint: "提供当前诊所执业核验的材料位置。资料提交不会改变系统资格。",
    placeholder: "说明已有核验记录及适用的诊所范围",
  },
  {
    kind: "PHYSICIAN_SUITABILITY",
    label: "医师适用性说明",
    hint: "此部分须由当前诊所的有效医师本人登录提交草稿。",
    placeholder: "例如：内科门诊，适用范围与需要另行核对的内容",
  },
  {
    kind: "SOURCE_USE",
    label: "内部使用依据",
    hint: "说明目录出处及拟用于本诊所内部的具体用途。",
    placeholder: "填写已有出处和实际内部使用依据；未核清的事项请明确说明",
  },
];
export function DiagnosisMaterialDraftPanel() {
  const [context, setContext] = useState<DiagnosisMaterialContext>();
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<DiagnosisMaterialKind>("QUALIFICATION");
  const [statement, setStatement] = useState("");
  const [limitations, setLimitations] = useState("");
  const [location, setLocation] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<
    "idle" | "saving" | "saved" | "error" | "unknown"
  >("idle");
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  const perKind = useRef<
    Partial<
      Record<
        DiagnosisMaterialKind,
        {
          statement: string;
          limitations: string;
          location: string;
          date: string;
        }
      >
    >
  >({});
  const operation = useRef<
    | {
        context: DiagnosisMaterialContext;
        input: DiagnosisMaterialInput;
        key: string;
        uncertain: boolean;
      }
    | undefined
  >(undefined);
  const locked = status === "saving" || status === "unknown";
  const section = sections.find((s) => s.kind === kind)!;
  useEffect(() => {
    let active = true;
    void getDiagnosisMaterialContext()
      .then((c) => {
        if (active) {
          setContext(c);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active) {
          setMessage(e instanceof Error ? e.message : "资料读取暂不可用。");
          setLoading(false);
        }
      });
    return () => {
      active = false;
      epoch.current++;
    };
  }, []);
  async function submit(retry = false) {
    if (!context || status === "saving" || (status === "unknown" && !retry))
      return;
    if (!retry && (!statement.trim() || !location.trim() || !date)) return;
    const input: DiagnosisMaterialInput = {
      kind,
      statement: statement.trim(),
      limitations: limitations.trim(),
      evidenceLocation: location.trim(),
      recheckAt: date ? new Date(date + "T00:00:00.000Z").toISOString() : "",
    };
    const op = retry
      ? operation.current
      : {
          context,
          input,
          key: `material-${crypto.randomUUID()}`,
          uncertain: false,
        };
    if (!op) return;
    operation.current = op;
    setStatus("saving");
    setMessage("");
    const current = epoch.current;
    try {
      const result = await submitDiagnosisMaterialDraft(
        op.context,
        op.input,
        op.key,
      );
      if (current !== epoch.current) return;
      operation.current = undefined;
      setContext((c) =>
        c
          ? {
              ...c,
              drafts: [
                result.draft,
                ...c.drafts.filter((d) => d.id !== result.draft.id),
              ],
            }
          : c,
      );
      setStatus("saved");
      setMessage(
        "材料草稿已提交，仍需本人会签或负责人核验，不自动开启临床使用。",
      );
      setStatement("");
      setLimitations("");
      setLocation("");
      setDate("");
      delete perKind.current[op.input.kind];
    } catch (e) {
      if (current !== epoch.current) return;
      const code =
        e && typeof e === "object" && "code" in e ? String(e.code) : "";
      const definite =
        !op.uncertain &&
        [
          "VALIDATION_ERROR",
          "DIAGNOSIS_MATERIAL_FORBIDDEN",
          "DIAGNOSIS_MATERIAL_PHYSICIAN_REQUIRED",
          "DIAGNOSIS_MATERIAL_RECHECK_REQUIRED",
          "DIAGNOSIS_MATERIAL_ACCOUNT_CHANGED",
          "DIAGNOSIS_MATERIAL_SCOPE_CHANGED",
        ].includes(code);
      op.uncertain = !definite;
      if (definite) operation.current = undefined;
      setStatus(definite ? "error" : "unknown");
      setMessage(e instanceof Error ? e.message : "原资料提交结果待核实。");
    }
  }
  return (
    <section
      className="clinic-materials"
      aria-labelledby="diagnosis-material-title"
    >
      <header className="clinic-materials__heading">
        <div>
          <h2 id="diagnosis-material-title">诊断目录资料</h2>
          <p>填写并提交使用资料，由负责人继续核验。</p>
        </div>
        <StatusBadge tone="neutral">材料草稿</StatusBadge>
      </header>
      {loading ? <p role="status">正在读取当前账户的资料填写权限…</p> : null}
      {!loading && !context ? (
        <div className="clinic-materials__notice" role="alert">
          <strong>资料填写暂不可用</strong>
          <p>{message}</p>
          <span>当前填写未提交；常用诊断和手工病历可继续。</span>
        </div>
      ) : null}
      {context ? (
        <>
          <p className="clinic-materials__account">
            当前登录：<strong>{context.actorDisplayName}</strong>
            <span>资料绑定当前账户与当前诊所</span>
          </p>
          <div className="clinic-materials__grid">
            <form
              className="clinic-materials__form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <header className="clinic-materials__section-heading">
                <h3>资料填写</h3>
                <span>国家临床版 2.0 · 2022 汇总版</span>
              </header>
              <div className="clinic-materials__body">
                <div
                  className="clinic-materials__tabs"
                  role="group"
                  aria-label="资料类型"
                >
                  {sections.map((s) => (
                    <button
                      type="button"
                      key={s.kind}
                      aria-pressed={kind === s.kind}
                      disabled={
                        locked || !context.allowedKinds.includes(s.kind)
                      }
                      onClick={() => {
                        setKind(s.kind);
                        perKind.current[kind] = {
                          statement,
                          limitations,
                          location,
                          date,
                        };
                        const retained = perKind.current[s.kind];
                        setStatement(retained?.statement ?? "");
                        setLimitations(retained?.limitations ?? "");
                        setLocation(retained?.location ?? "");
                        setDate(retained?.date ?? "");
                        setStatus("idle");
                        setMessage("");
                      }}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                {!context.allowedKinds.includes("PHYSICIAN_SUITABILITY") ? (
                  <p className="clinic-materials__hint">
                    医师适用性说明须由具资格医师本人登录，当前账户不能代填。
                  </p>
                ) : null}
                <p className="clinic-materials__hint">{section.hint}</p>
                <label className="clinic-materials__field">
                  {kind === "PHYSICIAN_SUITABILITY" ? "适用范围" : "材料说明"}
                  <textarea
                    rows={3}
                    maxLength={2000}
                    required
                    disabled={locked}
                    value={statement}
                    placeholder={section.placeholder}
                    onChange={(e) => setStatement(e.target.value)}
                  />
                </label>
                <label className="clinic-materials__field">
                  限制或需要核对的事项
                  <textarea
                    rows={2}
                    maxLength={1000}
                    disabled={locked}
                    value={limitations}
                    placeholder="无相关限制可填写“无”；未核清请如实说明"
                    onChange={(e) => setLimitations(e.target.value)}
                  />
                </label>
                <label className="clinic-materials__field">
                  已有记录的受控位置
                  <input
                    required
                    maxLength={1000}
                    disabled={locked}
                    value={location}
                    placeholder="填写材料位置，不填写身份证号或证号"
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </label>
                <label className="clinic-materials__field clinic-materials__date">
                  建议复核日期
                  <input
                    type="date"
                    required
                    disabled={locked}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <div className="clinic-materials__actions">
                  <Button
                    variant="primary"
                    type="submit"
                    disabled={
                      locked ||
                      !context.allowedKinds.includes(kind) ||
                      !statement.trim() ||
                      !location.trim() ||
                      !date
                    }
                  >
                    {status === "saving" ? "正在提交…" : "提交材料草稿"}
                  </Button>
                  <Button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      setStatement("");
                      setLimitations("");
                      setLocation("");
                      setDate("");
                    }}
                  >
                    清空当前填写
                  </Button>
                </div>
                <p className="clinic-materials__hint">
                  提交草稿后仍需核验。目录版本与账户由系统绑定，无需重复填写。
                </p>
              </div>
            </form>
            <aside className="clinic-materials__rail" aria-label="材料收集进度">
              <header className="clinic-materials__section-heading">
                <h3>材料收集进度</h3>
              </header>
              <ol>
                {sections.map((s) => (
                  <li key={s.kind}>
                    <span className="clinic-materials__step" aria-hidden="true">
                      {sections.indexOf(s) + 1}
                    </span>
                    <div>
                      <strong>{s.label}</strong>
                      <p>
                        {context.drafts.some((d) => d.input.kind === s.kind)
                          ? "已提交草稿 · 待核验"
                          : "尚未提交草稿"}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="clinic-materials__notice">
                <strong>提交资料后仍需核验</strong>
                <p>
                  此页不授予执业资格、不代替医师本人会签，也不直接启用目录。
                </p>
              </div>
              <details className="clinic-materials__template">
                <summary>查看填写说明</summary>
                <p>
                  管理员提供当前诊所执业核验记录，医师本人说明适用范围，资料负责人提供实际内部使用依据。小诊所可以兼任负责人；本人说明不能代填。
                </p>
              </details>
            </aside>
          </div>
          {message ? (
            <div
              role={status === "saved" ? "status" : "alert"}
              className="clinic-materials__notice"
            >
              {message}
            </div>
          ) : null}
          {status === "unknown" ? (
            <div className="clinic-materials__recovery" role="status">
              <strong>原资料提交结果待核实</strong>
              <p>保留原编号与填写内容，暂不能新建提交。</p>
              <details>
                <summary>原提交核对编号</summary>
                <code>{operation.current?.key}</code>
              </details>
              <Button onClick={() => void submit(true)}>核对原资料提交</Button>
            </div>
          ) : null}
          <section className="clinic-materials__history">
            <header className="clinic-materials__section-heading">
              <h3>已提交草稿</h3>
              <span>仅当前账户记录</span>
            </header>
            {context.drafts.length ? (
              <ul>
                {context.drafts.map((d) => (
                  <li key={d.id}>
                    <div>
                      <strong>
                        {sections.find((s) => s.kind === d.input.kind)?.label}
                      </strong>
                      <p>{d.input.statement}</p>
                      <span>
                        {new Date(d.submittedAt).toLocaleString("zh-CN")} ·
                        草稿，待核验
                      </span>
                    </div>
                    <details>
                      <summary>查看提交内容</summary>
                      <p>限制：{d.input.limitations || "未填写"}</p>
                      <p>记录位置：{d.input.evidenceLocation}</p>
                      <p>建议复核：{d.input.recheckAt.slice(0, 10)}</p>
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="clinic-materials__empty">
                尚无提交记录。填写后可在这里核对自己的资料草稿。
              </p>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}
