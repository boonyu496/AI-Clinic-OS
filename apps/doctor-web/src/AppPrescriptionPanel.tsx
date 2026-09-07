import { Button, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useState } from "react";
import {
  ClinicApiError,
  declinePrescription,
  evaluatePrescriptionDraft,
  getPrescriptionDraft,
  savePrescriptionDraft,
  signPrescription,
  printPrescription,
  type PrescriptionDraft,
  type PrescriptionLineInput,
  type PrescriptionUiCopy,
} from "./api/clinic-api";

const fallbackCopy: PrescriptionUiCopy = {
  draftStatus: "处方草稿（非正式处方）",
  aiDraftStatus: "AI 处方候选（非正式，须医生签署）",
  signedStatus: "已签署正式处方",
  declinedStatus: "医生已拒绝签署",
  saveAction: "保存处方草稿",
  evaluateAction: "运行安全检查",
  signAction: "签署正式处方",
  declineAction: "拒绝签署",
  signConfirmPrompt:
    "签署后将成为正式处方医嘱。此操作不能由保存、安全检查、护士或 AI 完成。请确认这是您本人的签方。",
  blockedCannotSign: "安全检查已阻断，不能签署。当前不允许覆盖阻断结果。",
  abstainAckRequired:
    "安全检查未完成或规则不足。签署不代表安全通过。若仍要签署，必须选择「已知晓检查未完成」并填写说明。",
  nurseCannotSign: "护士不能签署处方。",
  adminCannotSign: "诊所管理员不能签署处方。",
  aiCannotSign: "AI 不能签署处方。",
  qualificationRequired: "签署处方需要有效医师资格。",
  printAction: "打印正式处方",
  previewAction: "预览正式处方",
};

function requestKey(prefix: string): string {
  return `${prefix}:${globalThis.crypto.randomUUID()}`;
}

function emptyLine(): PrescriptionLineInput {
  return {
    lineId: requestKey("line"),
    drugCode: "",
    drugDisplayName: "",
    allergenCodes: [],
    doseAmount: "1",
    doseUnit: "mg",
    route: "oral",
    frequency: "once",
    durationDays: "1",
  };
}

function statusTone(
  status: PrescriptionDraft["status"] | undefined,
): "neutral" | "warning" | "success" | "danger" {
  if (status === "SIGNED") return "success";
  if (status === "DECLINED") return "danger";
  if (status === "DRAFT_AI_GENERATED") return "warning";
  return "neutral";
}

export function PrescriptionPanel({ encounterId }: { encounterId: string }) {
  const [copy, setCopy] = useState<PrescriptionUiCopy>(fallbackCopy);
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [line, setLine] = useState<PrescriptionLineInput>(emptyLine());
  const [ackText, setAckText] = useState("");
  const [error, setError] = useState<string>();
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    void getPrescriptionDraft(encounterId)
      .then((result) => {
        if (!active) return;
        setCopy(result.uiCopy ?? fallbackCopy);
        setDraft(result.prescription);
        if (result.prescription?.lines[0]) {
          setLine(result.prescription.lines[0]);
        }
      })
      .catch((requestError) => {
        if (!active) return;
        setError(
          requestError instanceof ClinicApiError
            ? requestError.message
            : "无法读取处方草稿。",
        );
      });
    return () => {
      active = false;
    };
  }, [encounterId]);

  const signed = draft?.status === "SIGNED";
  const ui = draft?.uiCopy ?? copy;

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    setWorking(true);
    setError(undefined);
    try {
      return await work();
    } catch (requestError) {
      setError(
        requestError instanceof ClinicApiError
          ? requestError.message
          : "处方操作未完成。",
      );
      return undefined;
    } finally {
      setWorking(false);
    }
  }

  return (
    <section
      aria-labelledby="prescription-title"
      className="prescription-panel"
    >
      <header>
        <h2 id="prescription-title">处方</h2>
        <StatusBadge tone={statusTone(draft?.status)}>
          {draft?.status === "SIGNED"
            ? ui.signedStatus
            : draft?.status === "DECLINED"
              ? ui.declinedStatus
              : draft?.status === "DRAFT_AI_GENERATED"
                ? ui.aiDraftStatus
                : ui.draftStatus}
        </StatusBadge>
      </header>
      <p>
        保存不会签方。只有「{ui.signAction}」会生成正式处方。护士或 AI
        不能签署。
      </p>
      <label>
        药品编码
        <input
          value={line.drugCode}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, drugCode: event.target.value })
          }
        />
      </label>
      <label>
        药品名称
        <input
          value={line.drugDisplayName}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, drugDisplayName: event.target.value })
          }
        />
      </label>
      <label>
        剂量
        <input
          value={line.doseAmount}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, doseAmount: event.target.value })
          }
        />
      </label>
      {draft?.signGate && !draft.signGate.allowed ? (
        <p role="status">{draft.signGate.message}</p>
      ) : (
        <p role="note">{ui.signConfirmPrompt}</p>
      )}
      <label>
        已知晓检查未完成（仅弃答时签方需要）
        <input
          value={ackText}
          disabled={signed || working}
          onChange={(event) => setAckText(event.target.value)}
        />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <div>
        <Button
          disabled={signed || working}
          onClick={() =>
            void run(async () => {
              const saved = await savePrescriptionDraft(
                encounterId,
                [{ ...line, allergenCodes: line.allergenCodes ?? [] }],
                requestKey("rx-draft"),
                draft?.version,
              );
              setDraft(saved);
            })
          }
        >
          {ui.saveAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
          onClick={() =>
            void run(async () => {
              const evaluated = await evaluatePrescriptionDraft(
                encounterId,
                requestKey("rx-eval"),
              );
              setDraft(evaluated);
            })
          }
        >
          {ui.evaluateAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
          onClick={() =>
            void run(async () => {
              const signedDraft = await signPrescription(
                encounterId,
                requestKey("rx-sign"),
                ackText.trim()
                  ? {
                      acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
                      acknowledgmentText: ackText.trim(),
                    }
                  : undefined,
              );
              setDraft(signedDraft);
            })
          }
        >
          {ui.signAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
          onClick={() =>
            void run(async () => {
              const declined = await declinePrescription(
                encounterId,
                "CLINICAL_NOT_INDICATED",
                undefined,
                requestKey("rx-decline"),
              );
              setDraft(declined);
            })
          }
        >
          {ui.declineAction}
        </Button>
        <Button
          disabled={!signed || working}
          onClick={() =>
            void run(async () => {
              const printed = await printPrescription(
                encounterId,
                requestKey("rx-print"),
              );
              const popup = window.open("", "_blank", "noopener,noreferrer");
              if (!popup) {
                throw new ClinicApiError(
                  "PRESCRIPTION_PRINT_WINDOW_BLOCKED",
                  "无法打开打印窗口。",
                );
              }
              popup.document.write(printed.html);
              popup.document.close();
              popup.focus();
              popup.print();
            })
          }
        >
          {ui.printAction}
        </Button>
      </div>
    </section>
  );
}
