import React, { useEffect, useState } from "react";
import {
  getPaperReconciliationSummary,
  getStopWriteStatus,
  latchStopWrite,
  listPaperReconciliationRecords,
  recordPaperReconciliation,
  releaseStopWrite,
  signOffPaperReconciliation,
  transitionStopWriteToReadOnly,
  type PaperBusinessDetails,
  type PaperVisitDetails,
  type PaperRxDetails,
  type PaperChargeDetails,
  type PaperDispenseDetails,
  type PaperReconcileDetails,
  type PaperDocType,
  type PaperReconciliationRecord,
  type PaperReconciliationStatus,
  type PaperReconciliationSummary,
  type StopWriteLatchState,
} from "../api/clinic-api";

export interface PaperContinuityPanelProps {
  userRole?: string;
  onStatusChange?: (mode: string) => void;
}

const templateTitles: Record<PaperDocType, string> = {
  "PAPER-VISIT": "手工接诊与病历单（PAPER-VISIT）",
  "PAPER-RX": "手工处方笺（PAPER-RX）",
  "PAPER-CHARGE": "手工门诊收费收据（PAPER-CHARGE）",
  "PAPER-DISPENSE": "手工发药复核单（PAPER-DISPENSE）",
  "PAPER-RECONCILE": "停写恢复对账总单（PAPER-RECONCILE）",
};

const numberInputValue = (value: number | undefined): number | "" =>
  typeof value === "number" && Number.isFinite(value) ? value : "";
const parseNumberInput = (value: string): number =>
  value.trim() === "" ? Number.NaN : Number(value);

export const PaperContinuityPanel: React.FC<PaperContinuityPanelProps> = ({
  userRole = "DOCTOR",
  onStatusChange,
}) => {
  const [latchState, setLatchState] = useState<StopWriteLatchState | null>(
    null,
  );
  const [summary, setSummary] = useState<PaperReconciliationSummary | null>(
    null,
  );
  const [records, setRecords] = useState<PaperReconciliationRecord[]>([]);
  const [activeTemplate, setActiveTemplate] =
    useState<PaperDocType>("PAPER-VISIT");
  const [, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form states
  const [latchReason, setLatchReason] = useState<string>("");
  const [transitionNote, setTransitionNote] = useState<string>("");
  const [releaseNote, setReleaseNote] = useState<string>("");
  const [signOffNote, setSignOffNote] = useState<string>("");

  // New reconciliation entry state
  const [newDocType, setNewDocType] = useState<PaperDocType>("PAPER-RX");
  const [newSerialNo, setNewSerialNo] = useState<string>("");
  const [newElectronicRef, setNewElectronicRef] = useState<string>("");
  const [newPatientId, setNewPatientId] = useState<string>("");
  const [newStatus, setNewStatus] = useState<PaperReconciliationStatus>(
    "DISCREPANCY_FLAGGED",
  );
  const [newDiscrepancyNote, setNewDiscrepancyNote] = useState<string>("");
  const [visitDetails, setVisitDetails] = useState<PaperVisitDetails>({
    chiefComplaint: "",
    vitalSignsSummary: "",
    physicianSignature: "",
  });
  const [rxDetails, setRxDetails] = useState<PaperRxDetails>({
    lines: [{ drugCode: "", quantity: Number.NaN, dosageInstruction: "" }],
    physicianSignature: "",
  });
  const [chargeDetails, setChargeDetails] = useState<PaperChargeDetails>({
    items: [{ itemId: "", quantity: Number.NaN, amountCents: Number.NaN }],
    totalAmountCents: Number.NaN,
    settledAmountCents: Number.NaN,
  });
  const [dispenseDetails, setDispenseDetails] = useState<PaperDispenseDetails>({
    lines: [{ drugCode: "", batchNumber: "", quantity: Number.NaN }],
    dispensedAt: "",
    secondaryChecker: "",
  });
  const [reconcileDetails, setReconcileDetails] =
    useState<PaperReconcileDetails>({
      targetDate: "",
      expectedTotalCents: Number.NaN,
      actualSettledCents: Number.NaN,
      reconciledBy: "",
    });

  const refreshData = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const state = await getStopWriteStatus();
      setLatchState(state);
      onStatusChange?.(state.mode);

      const [summaryData, recordsData] = await Promise.all([
        getPaperReconciliationSummary().catch(() => null),
        listPaperReconciliationRecords().catch(() => []),
      ]);
      setSummary(summaryData);
      setRecords(recordsData);
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "获取停写机制状态失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshData();
  }, []);

  const handleLatch = async () => {
    if (!latchReason.trim() || latchReason.trim().length < 3) {
      setErrorMessage("请填写至少3个字符的停写原因");
      return;
    }
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const state = await latchStopWrite(latchReason.trim());
      setLatchState(state);
      setSuccessMessage(
        "已成功触发 RB-STOP-WRITE 停写熔断锁定，全业务写入已拦截。",
      );
      setLatchReason("");
      await refreshData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "触发停写失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleTransitionToReadOnly = async () => {
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const state = await transitionStopWriteToReadOnly(
        transitionNote.trim() || undefined,
      );
      setLatchState(state);
      setSuccessMessage("已转入 READ_ONLY 恢复对账模式，现可录入纸质对账单。");
      setTransitionNote("");
      await refreshData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "切换状态失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleRecordReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !newSerialNo.trim() ||
      !newElectronicRef.trim() ||
      !newPatientId.trim()
    ) {
      setErrorMessage("请完整填写纸质单号、电子记录ID与患者编号");
      return;
    }
    const buildBusinessDetails = (): PaperBusinessDetails => {
      const required = (value: string, label: string) => {
        const trimmed = value.trim();
        if (!trimmed) throw new Error(`请填写纸单上的${label}`);
        return trimmed;
      };
      const positiveInteger = (value: number, label: string) => {
        if (!Number.isSafeInteger(value) || value <= 0)
          throw new Error(`${label}必须为正整数`);
        return value;
      };
      const minorAmount = (value: number, label: string) => {
        if (!Number.isSafeInteger(value) || value < 0)
          throw new Error(`${label}必须为非负整数分`);
        return value;
      };
      switch (newDocType) {
        case "PAPER-VISIT":
          return {
            chiefComplaint: required(visitDetails.chiefComplaint, "主诉"),
            vitalSignsSummary: required(visitDetails.vitalSignsSummary, "体征"),
            physicianSignature: required(
              visitDetails.physicianSignature,
              "医生手签标识",
            ),
          };
        case "PAPER-RX":
          return {
            lines: rxDetails.lines.map((line) => ({
              drugCode: required(line.drugCode, "药品编码"),
              quantity: positiveInteger(line.quantity, "处方数量"),
              dosageInstruction: required(line.dosageInstruction, "剂量与用法"),
            })),
            physicianSignature: required(
              rxDetails.physicianSignature,
              "处方医生手签标识",
            ),
          };
        case "PAPER-CHARGE":
          return {
            items: chargeDetails.items.map((item) => ({
              itemId: required(item.itemId, "收费项目编码"),
              quantity: positiveInteger(item.quantity, "收费项目数量"),
              amountCents: minorAmount(item.amountCents, "收费项目金额"),
            })),
            totalAmountCents: minorAmount(
              chargeDetails.totalAmountCents,
              "纸单总金额",
            ),
            settledAmountCents: minorAmount(
              chargeDetails.settledAmountCents,
              "纸单实收金额",
            ),
          };
        case "PAPER-DISPENSE":
          return {
            lines: dispenseDetails.lines.map((line) => ({
              drugCode: required(line.drugCode, "发药药品编码"),
              batchNumber: required(line.batchNumber, "发药批号"),
              quantity: positiveInteger(line.quantity, "发药基准数量"),
            })),
            dispensedAt: required(dispenseDetails.dispensedAt, "纸单发药时间"),
            secondaryChecker: required(
              dispenseDetails.secondaryChecker,
              "二次核对人",
            ),
          };
        case "PAPER-RECONCILE":
          return {
            targetDate: required(reconcileDetails.targetDate, "业务日期"),
            expectedTotalCents: minorAmount(
              reconcileDetails.expectedTotalCents,
              "应收金额",
            ),
            actualSettledCents: minorAmount(
              reconcileDetails.actualSettledCents,
              "实收金额",
            ),
            reconciledBy: required(reconcileDetails.reconciledBy, "对账人"),
          };
      }
    };

    setActionLoading(true);
    setErrorMessage(null);
    try {
      await recordPaperReconciliation({
        paperDocType: newDocType,
        paperSerialNo: newSerialNo.trim(),
        electronicReferenceId: newElectronicRef.trim(),
        patientIdentifier: newPatientId.trim(),
        businessDetails: buildBusinessDetails(),
        status: newStatus,
        ...(newDiscrepancyNote.trim()
          ? { discrepancyNote: newDiscrepancyNote.trim() }
          : {}),
      });
      setSuccessMessage(
        `已登记纸质单据 [${newSerialNo.trim()}]；最终状态以服务端权威核对结果为准。`,
      );
      setNewSerialNo("");
      setNewElectronicRef("");
      setNewPatientId("");
      setNewDiscrepancyNote("");
      setVisitDetails({
        chiefComplaint: "",
        vitalSignsSummary: "",
        physicianSignature: "",
      });
      setRxDetails({
        lines: [{ drugCode: "", quantity: Number.NaN, dosageInstruction: "" }],
        physicianSignature: "",
      });
      setChargeDetails({
        items: [{ itemId: "", quantity: Number.NaN, amountCents: Number.NaN }],
        totalAmountCents: Number.NaN,
        settledAmountCents: Number.NaN,
      });
      setDispenseDetails({
        lines: [{ drugCode: "", batchNumber: "", quantity: Number.NaN }],
        dispensedAt: "",
        secondaryChecker: "",
      });
      setReconcileDetails({
        targetDate: "",
        expectedTotalCents: Number.NaN,
        actualSettledCents: Number.NaN,
        reconciledBy: "",
      });
      await refreshData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "录入对账条目失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleSignOff = async () => {
    if (!signOffNote.trim() || signOffNote.trim().length < 3) {
      setErrorMessage("请填写至少3个字符的主诊医生会签附言");
      return;
    }
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const updatedSummary = await signOffPaperReconciliation(
        signOffNote.trim(),
      );
      setSummary(updatedSummary);
      setSuccessMessage("主诊医生已签署对账总单，允许解除停写锁定。");
      setSignOffNote("");
      await refreshData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "医生会签失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleRelease = async () => {
    if (!releaseNote.trim() || releaseNote.trim().length < 3) {
      setErrorMessage("请填写至少3个字符的解除锁定说明");
      return;
    }
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const state = await releaseStopWrite(releaseNote.trim());
      setLatchState(state);
      setSuccessMessage("已成功解除停写锁定，系统恢复正常 ACTIVE 运转。");
      setReleaseNote("");
      await refreshData();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "解除停写失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handlePrint = () => {
    setErrorMessage(null);
    if (typeof window.print !== "function") {
      setErrorMessage(
        "这台电脑没有打印接口。单据留在屏幕上，看诊、收费和发药可以继续。",
      );
      return;
    }
    try {
      window.print();
    } catch {
      setErrorMessage(
        "这台电脑的打印接口没有打出单据。单据留在屏幕上，看诊、收费和发药可以继续。",
      );
    }
  };

  const isStopWrite = latchState?.mode === "STOP_WRITE";
  const isReadOnly = latchState?.mode === "READ_ONLY";
  const isActive = latchState?.mode === "ACTIVE";

  return (
    <div
      className="paper-continuity-container"
      data-testid="paper-continuity-panel"
    >
      {/* 1. Global Operating Mode Banner */}
      <div
        className={`paper-mode-banner no-print ${
          isStopWrite
            ? "banner-stop-write"
            : isReadOnly
              ? "banner-read-only"
              : "banner-active"
        }`}
        data-testid="paper-mode-banner"
      >
        <div className="banner-content">
          <span className="banner-badge">
            {isStopWrite
              ? "🔴 RB-STOP-WRITE 熔断生效中"
              : isReadOnly
                ? "🟡 READ_ONLY 恢复对账中"
                : "🟢 ACTIVE 正常运转"}
          </span>
          <span className="banner-text">
            {isStopWrite
              ? "系统全业务写入已阻断（HTTP 423 Fail-Closed）。请立即转入纸质连续性模式，使用下方纸质单据继续就诊。"
              : isReadOnly
                ? "系统处于恢复只读对账状态，常规业务写入仍暂停。请录入并核验纸质单据，经医生会签后解除锁定。"
                : "停写熔断处于待命状态。可随时预览打印 5 类备用纸质单据；演练或突发断网时可一键切入熔断。"}
          </span>
        </div>
      </div>

      {errorMessage && (
        <div className="paper-alert alert-error no-print" role="alert">
          {errorMessage}
        </div>
      )}
      {successMessage && (
        <div className="paper-alert alert-success no-print" role="status">
          {successMessage}
        </div>
      )}

      {/* 2. Control Toolbar (Admin & Doctor Actions) */}
      <div className="paper-toolbar no-print">
        <div className="toolbar-section">
          <h3>应急与停写操作通道</h3>
          <div className="toolbar-actions">
            {isActive && (
              <div className="action-row">
                <input
                  type="text"
                  placeholder="输入触发停写原因（例如：断网断电应急演练）"
                  value={latchReason}
                  onChange={(e) => setLatchReason(e.target.value)}
                  disabled={actionLoading}
                  className="input-reason"
                  data-testid="input-latch-reason"
                />
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void handleLatch()}
                  disabled={actionLoading}
                  data-testid="btn-latch-stop-write"
                >
                  触发 RB-STOP-WRITE 停写熔断
                </button>
              </div>
            )}

            {isStopWrite && (
              <div className="action-row">
                <input
                  type="text"
                  placeholder="转入只读说明（可选）"
                  value={transitionNote}
                  onChange={(e) => setTransitionNote(e.target.value)}
                  disabled={actionLoading}
                  className="input-reason"
                  data-testid="input-transition-note"
                />
                <button
                  type="button"
                  className="btn btn-warning"
                  onClick={() => void handleTransitionToReadOnly()}
                  disabled={actionLoading}
                  data-testid="btn-transition-read-only"
                >
                  切换至 READ_ONLY 恢复对账
                </button>
              </div>
            )}

            {isReadOnly && (
              <div className="action-row">
                {summary?.canReleaseLatch ? (
                  <>
                    <input
                      type="text"
                      placeholder="解除锁定说明（例如：全单对账无误恢复写入）"
                      value={releaseNote}
                      onChange={(e) => setReleaseNote(e.target.value)}
                      disabled={actionLoading}
                      className="input-reason"
                      data-testid="input-release-note"
                    />
                    <button
                      type="button"
                      className="btn btn-success"
                      onClick={() => void handleRelease()}
                      disabled={actionLoading}
                      data-testid="btn-release-stop-write"
                    >
                      解除锁定恢复 ACTIVE
                    </button>
                  </>
                ) : (
                  <span className="text-muted">
                    （须先完成纸质单据补录，并由主诊医生完成无差额对账会签后方可解除锁定）
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="toolbar-print">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePrint}
            data-testid="btn-print-active-template"
          >
            🖨️ 打印当前纸质单据（A4 标准排版）
          </button>
        </div>
      </div>

      {/* 3. Paper Template Tabs */}
      <div className="paper-tabs no-print">
        {(Object.keys(templateTitles) as PaperDocType[]).map((type) => (
          <button
            key={type}
            type="button"
            className={`tab-btn ${activeTemplate === type ? "tab-active" : ""}`}
            onClick={() => setActiveTemplate(type)}
            data-testid={`tab-${type}`}
          >
            {templateTitles[type]}
          </button>
        ))}
      </div>

      {/* 4. The Printable Document Section */}
      <div
        className="paper-printable-document"
        data-testid="paper-printable-view"
      >
        {activeTemplate === "PAPER-VISIT" && <PaperVisitTemplate />}
        {activeTemplate === "PAPER-RX" && <PaperRxTemplate />}
        {activeTemplate === "PAPER-CHARGE" && <PaperChargeTemplate />}
        {activeTemplate === "PAPER-DISPENSE" && <PaperDispenseTemplate />}
        {activeTemplate === "PAPER-RECONCILE" && (
          <PaperReconcileTemplate
            summary={summary}
            isReadOnly={isReadOnly}
            userRole={userRole}
            signOffNote={signOffNote}
            setSignOffNote={setSignOffNote}
            onSignOff={() => void handleSignOff()}
            actionLoading={actionLoading}
          />
        )}
      </div>

      {/* 5. Backlog Catch-Up Form (Visible in READ_ONLY mode) */}
      {isReadOnly && (
        <div
          className="paper-reconciliation-section no-print"
          data-testid="paper-reconciliation-section"
        >
          <h3>纸质单据补录与核验录入（READ_ONLY 模式）</h3>
          <p className="section-tip">
            严格禁止静默覆盖电子事实。补录处方须通过 Safety Engine
            校验与医生手签，补录收费须符合 ERP 官方目录价，发药须遵守 FEFO
            且拒绝负库存。
          </p>
          <form
            onSubmit={handleRecordReconciliation}
            className="reconciliation-form"
          >
            <div className="form-grid">
              <label>
                单据类型
                <select
                  value={newDocType}
                  onChange={(e) =>
                    setNewDocType(e.target.value as PaperDocType)
                  }
                  data-testid="select-doc-type"
                >
                  <option value="PAPER-VISIT">
                    PAPER-VISIT (手工接诊病历单)
                  </option>
                  <option value="PAPER-RX">PAPER-RX (手工处方单)</option>
                  <option value="PAPER-CHARGE">
                    PAPER-CHARGE (手工收费收据)
                  </option>
                  <option value="PAPER-DISPENSE">
                    PAPER-DISPENSE (手工发药核验单)
                  </option>
                  <option value="PAPER-RECONCILE">
                    PAPER-RECONCILE (对账总单)
                  </option>
                </select>
              </label>

              {newDocType === "PAPER-VISIT" && (
                <>
                  <label>
                    纸单主诉要点
                    <textarea
                      required
                      value={visitDetails.chiefComplaint}
                      onChange={(e) =>
                        setVisitDetails({
                          ...visitDetails,
                          chiefComplaint: e.target.value,
                        })
                      }
                      data-testid="paper-visit-complaint"
                    />
                  </label>
                  <label>
                    纸单体征要点
                    <textarea
                      required
                      value={visitDetails.vitalSignsSummary}
                      onChange={(e) =>
                        setVisitDetails({
                          ...visitDetails,
                          vitalSignsSummary: e.target.value,
                        })
                      }
                      data-testid="paper-visit-vitals"
                    />
                  </label>
                  <label>
                    纸单医生手签姓名或编号
                    <input
                      required
                      value={visitDetails.physicianSignature}
                      onChange={(e) =>
                        setVisitDetails({
                          ...visitDetails,
                          physicianSignature: e.target.value,
                        })
                      }
                      data-testid="paper-visit-signature"
                    />
                  </label>
                </>
              )}
              {newDocType === "PAPER-RX" && (
                <>
                  {rxDetails.lines.map((line, index) => (
                    <div className="full-width" key={index}>
                      <label>
                        第 {index + 1} 行药品编码
                        <input
                          required
                          value={line.drugCode}
                          onChange={(e) =>
                            setRxDetails({
                              ...rxDetails,
                              lines: rxDetails.lines.map((item, i) =>
                                i === index
                                  ? { ...item, drugCode: e.target.value }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-rx-code-${index}`}
                        />
                      </label>
                      <label>
                        数量
                        <input
                          required
                          type="number"
                          min="1"
                          step="1"
                          value={numberInputValue(line.quantity)}
                          onChange={(e) =>
                            setRxDetails({
                              ...rxDetails,
                              lines: rxDetails.lines.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      quantity: parseNumberInput(
                                        e.target.value,
                                      ),
                                    }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-rx-quantity-${index}`}
                        />
                      </label>
                      <label>
                        剂量与用法
                        <input
                          required
                          value={line.dosageInstruction}
                          onChange={(e) =>
                            setRxDetails({
                              ...rxDetails,
                              lines: rxDetails.lines.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      dosageInstruction: e.target.value,
                                    }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-rx-dosage-${index}`}
                        />
                      </label>
                      {rxDetails.lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setRxDetails({
                              ...rxDetails,
                              lines: rxDetails.lines.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          移除此药品行
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRxDetails({
                        ...rxDetails,
                        lines: [
                          ...rxDetails.lines,
                          {
                            drugCode: "",
                            quantity: Number.NaN,
                            dosageInstruction: "",
                          },
                        ],
                      })
                    }
                  >
                    添加药品行
                  </button>
                  <label>
                    纸单医生手签姓名或编号
                    <input
                      required
                      value={rxDetails.physicianSignature}
                      onChange={(e) =>
                        setRxDetails({
                          ...rxDetails,
                          physicianSignature: e.target.value,
                        })
                      }
                      data-testid="paper-rx-signature"
                    />
                  </label>
                </>
              )}
              {newDocType === "PAPER-CHARGE" && (
                <>
                  {chargeDetails.items.map((item, index) => (
                    <div className="full-width" key={index}>
                      <label>
                        第 {index + 1} 项编码
                        <input
                          required
                          value={item.itemId}
                          onChange={(e) =>
                            setChargeDetails({
                              ...chargeDetails,
                              items: chargeDetails.items.map((row, i) =>
                                i === index
                                  ? { ...row, itemId: e.target.value }
                                  : row,
                              ),
                            })
                          }
                          data-testid={`paper-charge-code-${index}`}
                        />
                      </label>
                      <label>
                        数量
                        <input
                          required
                          type="number"
                          min="1"
                          step="1"
                          value={numberInputValue(item.quantity)}
                          onChange={(e) =>
                            setChargeDetails({
                              ...chargeDetails,
                              items: chargeDetails.items.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      quantity: parseNumberInput(
                                        e.target.value,
                                      ),
                                    }
                                  : row,
                              ),
                            })
                          }
                          data-testid={`paper-charge-quantity-${index}`}
                        />
                      </label>
                      <label>
                        行金额（分）
                        <input
                          required
                          type="number"
                          min="0"
                          step="1"
                          value={numberInputValue(item.amountCents)}
                          onChange={(e) =>
                            setChargeDetails({
                              ...chargeDetails,
                              items: chargeDetails.items.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      amountCents: parseNumberInput(
                                        e.target.value,
                                      ),
                                    }
                                  : row,
                              ),
                            })
                          }
                          data-testid={`paper-charge-amount-${index}`}
                        />
                      </label>
                      {chargeDetails.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setChargeDetails({
                              ...chargeDetails,
                              items: chargeDetails.items.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          移除此收费项
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setChargeDetails({
                        ...chargeDetails,
                        items: [
                          ...chargeDetails.items,
                          {
                            itemId: "",
                            quantity: Number.NaN,
                            amountCents: Number.NaN,
                          },
                        ],
                      })
                    }
                  >
                    添加收费项
                  </button>
                  <label>
                    纸单总金额（分）
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={numberInputValue(chargeDetails.totalAmountCents)}
                      onChange={(e) =>
                        setChargeDetails({
                          ...chargeDetails,
                          totalAmountCents: parseNumberInput(e.target.value),
                        })
                      }
                      data-testid="paper-charge-total"
                    />
                  </label>
                  <label>
                    纸单实收金额（分）
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={numberInputValue(chargeDetails.settledAmountCents)}
                      onChange={(e) =>
                        setChargeDetails({
                          ...chargeDetails,
                          settledAmountCents: parseNumberInput(e.target.value),
                        })
                      }
                      data-testid="paper-charge-settled"
                    />
                  </label>
                </>
              )}
              {newDocType === "PAPER-DISPENSE" && (
                <>
                  {dispenseDetails.lines.map((line, index) => (
                    <div className="full-width" key={index}>
                      <label>
                        第 {index + 1} 行药品编码
                        <input
                          required
                          value={line.drugCode}
                          onChange={(e) =>
                            setDispenseDetails({
                              ...dispenseDetails,
                              lines: dispenseDetails.lines.map((item, i) =>
                                i === index
                                  ? { ...item, drugCode: e.target.value }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-dispense-code-${index}`}
                        />
                      </label>
                      <label>
                        批号
                        <input
                          required
                          value={line.batchNumber}
                          onChange={(e) =>
                            setDispenseDetails({
                              ...dispenseDetails,
                              lines: dispenseDetails.lines.map((item, i) =>
                                i === index
                                  ? { ...item, batchNumber: e.target.value }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-dispense-batch-${index}`}
                        />
                      </label>
                      <label>
                        基准单位数量
                        <input
                          required
                          type="number"
                          min="1"
                          step="1"
                          value={numberInputValue(line.quantity)}
                          onChange={(e) =>
                            setDispenseDetails({
                              ...dispenseDetails,
                              lines: dispenseDetails.lines.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      quantity: parseNumberInput(
                                        e.target.value,
                                      ),
                                    }
                                  : item,
                              ),
                            })
                          }
                          data-testid={`paper-dispense-quantity-${index}`}
                        />
                      </label>
                      {dispenseDetails.lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDispenseDetails({
                              ...dispenseDetails,
                              lines: dispenseDetails.lines.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                        >
                          移除此发药行
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDispenseDetails({
                        ...dispenseDetails,
                        lines: [
                          ...dispenseDetails.lines,
                          {
                            drugCode: "",
                            batchNumber: "",
                            quantity: Number.NaN,
                          },
                        ],
                      })
                    }
                  >
                    添加发药行
                  </button>
                  <label>
                    纸单发药时间（含时区）
                    <input
                      required
                      placeholder="2026-09-30T10:00:00+08:00"
                      value={dispenseDetails.dispensedAt}
                      onChange={(e) =>
                        setDispenseDetails({
                          ...dispenseDetails,
                          dispensedAt: e.target.value,
                        })
                      }
                      data-testid="paper-dispense-time"
                    />
                  </label>
                  <label>
                    纸单二次核对人
                    <input
                      required
                      value={dispenseDetails.secondaryChecker}
                      onChange={(e) =>
                        setDispenseDetails({
                          ...dispenseDetails,
                          secondaryChecker: e.target.value,
                        })
                      }
                      data-testid="paper-dispense-checker"
                    />
                  </label>
                </>
              )}
              {newDocType === "PAPER-RECONCILE" && (
                <>
                  <label>
                    纸单业务日期
                    <input
                      required
                      type="date"
                      value={reconcileDetails.targetDate}
                      onChange={(e) =>
                        setReconcileDetails({
                          ...reconcileDetails,
                          targetDate: e.target.value,
                        })
                      }
                      data-testid="paper-reconcile-date"
                    />
                  </label>
                  <label>
                    应收金额（分）
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={numberInputValue(
                        reconcileDetails.expectedTotalCents,
                      )}
                      onChange={(e) =>
                        setReconcileDetails({
                          ...reconcileDetails,
                          expectedTotalCents: parseNumberInput(e.target.value),
                        })
                      }
                      data-testid="paper-reconcile-expected"
                    />
                  </label>
                  <label>
                    实收金额（分）
                    <input
                      required
                      type="number"
                      min="0"
                      step="1"
                      value={numberInputValue(
                        reconcileDetails.actualSettledCents,
                      )}
                      onChange={(e) =>
                        setReconcileDetails({
                          ...reconcileDetails,
                          actualSettledCents: parseNumberInput(e.target.value),
                        })
                      }
                      data-testid="paper-reconcile-actual"
                    />
                  </label>
                  <label>
                    纸单对账人
                    <input
                      required
                      value={reconcileDetails.reconciledBy}
                      onChange={(e) =>
                        setReconcileDetails({
                          ...reconcileDetails,
                          reconciledBy: e.target.value,
                        })
                      }
                      data-testid="paper-reconcile-by"
                    />
                  </label>
                </>
              )}

              <label>
                纸质单据编号
                <input
                  type="text"
                  placeholder="例如：PRX-20260929-001"
                  value={newSerialNo}
                  onChange={(e) => setNewSerialNo(e.target.value)}
                  data-testid="input-serial-no"
                  required
                />
              </label>

              <label>
                对应电子记录 ID
                <input
                  type="text"
                  placeholder="例如：enc-001 或 rx-001"
                  value={newElectronicRef}
                  onChange={(e) => setNewElectronicRef(e.target.value)}
                  data-testid="input-electronic-ref"
                  required
                />
              </label>

              <label>
                脱敏患者编号
                <input
                  type="text"
                  placeholder="例如：SYN-PT-001"
                  value={newPatientId}
                  onChange={(e) => setNewPatientId(e.target.value)}
                  data-testid="input-patient-id"
                  required
                />
              </label>

              <label>
                登记/核验请求
                <select
                  value={newStatus}
                  onChange={(e) =>
                    setNewStatus(e.target.value as PaperReconciliationStatus)
                  }
                  data-testid="select-reconciliation-status"
                >
                  <option value="MATCHED">请求权威系统核对</option>
                  <option value="DISCREPANCY_FLAGGED">发现差异或待核实</option>
                </select>
              </label>

              <label className="full-width">
                差异/核验说明
                <input
                  type="text"
                  placeholder="若存在差额、退改记录或核验特殊事项，请在此说明"
                  value={newDiscrepancyNote}
                  onChange={(e) => setNewDiscrepancyNote(e.target.value)}
                  data-testid="input-discrepancy-note"
                />
              </label>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={actionLoading}
              data-testid="btn-submit-reconciliation"
            >
              提交核对条目
            </button>
          </form>

          {/* Records Table */}
          <div className="records-table-container">
            <h4>当前演练/应急周期已录入单据（{records.length} 份）</h4>
            <table
              className="paper-table"
              data-testid="reconciliation-records-table"
            >
              <thead>
                <tr>
                  <th>类型</th>
                  <th>纸质单号</th>
                  <th>电子记录 ID</th>
                  <th>患者编号</th>
                  <th>核对状态</th>
                  <th>说明</th>
                  <th>录入人</th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center">
                      暂无已录入纸质单据
                    </td>
                  </tr>
                ) : (
                  records.map((r) => (
                    <tr key={r.id}>
                      <td>{r.paperDocType}</td>
                      <td>
                        <strong>{r.paperSerialNo}</strong>
                      </td>
                      <td>{r.electronicReferenceId}</td>
                      <td>{r.patientIdentifier}</td>
                      <td>
                        <span
                          className={`badge ${
                            r.status === "MATCHED"
                              ? "badge-success"
                              : r.status === "RESOLVED"
                                ? "badge-info"
                                : "badge-danger"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td>{r.discrepancyNote || "-"}</td>
                      <td>{r.reconciledBy?.name ?? "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------
 * 5 Standard Printable Paper Templates
 * ------------------------------------------------------------- */

export const PaperVisitTemplate: React.FC = () => (
  <div
    className="printable-sheet paper-visit-sheet"
    data-testid="sheet-paper-visit"
  >
    <div className="sheet-header">
      <h2>门诊应急纸质接诊与病历单</h2>
      <p className="sheet-subtitle">
        （系统应急停写连续性专用存根，遵循卫健委门诊病历书写规范）
      </p>
    </div>
    <div className="sheet-meta-grid">
      <div>
        <strong>纸质单号：</strong> PV-____________________
      </div>
      <div>
        <strong>就诊日期：</strong> 2026 年 ___ 月 ___ 日
      </div>
      <div>
        <strong>科室：</strong> 全科门诊
      </div>
      <div>
        <strong>接诊医师：</strong> ____________________
      </div>
    </div>
    <table className="sheet-form-table">
      <tbody>
        <tr>
          <td style={{ width: "15%" }}>
            <strong>患者姓名</strong>
          </td>
          <td style={{ width: "35%" }}></td>
          <td style={{ width: "15%" }}>
            <strong>性别 / 年龄</strong>
          </td>
          <td style={{ width: "35%" }}>
            [ ] 男&nbsp;&nbsp;[ ] 女&nbsp;&nbsp;&nbsp;&nbsp;_____ 岁
          </td>
        </tr>
        <tr>
          <td>
            <strong>患者编号 / 电话</strong>
          </td>
          <td></td>
          <td>
            <strong>过敏史</strong>
          </td>
          <td>[ ] 无&nbsp;&nbsp;[ ] 有：________________________</td>
        </tr>
        <tr>
          <td>
            <strong>主诉</strong>
          </td>
          <td colSpan={3} style={{ height: "60px" }}></td>
        </tr>
        <tr>
          <td>
            <strong>现病史</strong>
          </td>
          <td colSpan={3} style={{ height: "80px" }}></td>
        </tr>
        <tr>
          <td>
            <strong>体格检查</strong>
          </td>
          <td colSpan={3} style={{ height: "60px" }}>
            T: _____ ℃&nbsp;&nbsp;&nbsp;&nbsp;BP: _____ / _____
            mmHg&nbsp;&nbsp;&nbsp;&nbsp;P: _____
            次/分&nbsp;&nbsp;&nbsp;&nbsp;心肺腹查体：
          </td>
        </tr>
        <tr>
          <td>
            <strong>初步诊断</strong>
          </td>
          <td colSpan={3} style={{ height: "50px" }}></td>
        </tr>
        <tr>
          <td>
            <strong>处置与处置意见</strong>
          </td>
          <td colSpan={3} style={{ height: "60px" }}></td>
        </tr>
      </tbody>
    </table>
    <div className="sheet-footer">
      <div>
        <strong>接诊医师签名：</strong> ____________________
      </div>
      <div>
        <strong>就诊时间：</strong> _____ 时 _____ 分
      </div>
      <div>
        <strong>机构盖章区：</strong> [ 门诊印章 ]
      </div>
    </div>
  </div>
);

export const PaperRxTemplate: React.FC = () => (
  <div className="printable-sheet paper-rx-sheet" data-testid="sheet-paper-rx">
    <div className="sheet-header">
      <h2>医疗机构门诊处方笺</h2>
      <p className="sheet-subtitle">
        （停写应急纸质连续性处方，严禁无医师签名直接调剂）
      </p>
    </div>
    <div className="sheet-meta-grid">
      <div>
        <strong>处方编号：</strong> PRX-____________________
      </div>
      <div>
        <strong>费别：</strong> 自费 / 医保
      </div>
      <div>
        <strong>开方日期：</strong> 2026 年 ___ 月 ___ 日
      </div>
      <div>
        <strong>就诊编号：</strong> ____________________
      </div>
    </div>
    <table className="sheet-form-table">
      <tbody>
        <tr>
          <td style={{ width: "15%" }}>
            <strong>患者姓名</strong>
          </td>
          <td style={{ width: "35%" }}></td>
          <td style={{ width: "15%" }}>
            <strong>性别 / 年龄</strong>
          </td>
          <td style={{ width: "35%" }}>
            [ ] 男&nbsp;&nbsp;[ ] 女&nbsp;&nbsp;&nbsp;&nbsp;_____ 岁
          </td>
        </tr>
        <tr>
          <td>
            <strong>临床诊断</strong>
          </td>
          <td colSpan={3}></td>
        </tr>
      </tbody>
    </table>

    <div className="sheet-rx-body">
      <div className="rx-symbol">
        <strong>Rp:</strong>
      </div>
      <table className="rx-table">
        <thead>
          <tr>
            <th style={{ width: "10%" }}>序号</th>
            <th style={{ width: "40%" }}>药品名称及规格</th>
            <th style={{ width: "15%" }}>数量</th>
            <th style={{ width: "35%" }}>用法用量（频次、途径、单次量）</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
          <tr>
            <td>2</td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
          <tr>
            <td>3</td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
          <tr>
            <td>4</td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
          <tr>
            <td>5</td>
            <td></td>
            <td></td>
            <td></td>
          </tr>
        </tbody>
      </table>
      <div className="rx-tail-divider">（以下空白）</div>
    </div>

    <div className="sheet-footer rx-footer">
      <div>
        <strong>医师签名：</strong> ____________________
      </div>
      <div>
        <strong>审方/调配：</strong> ____________________
      </div>
      <div>
        <strong>核对/发药：</strong> ____________________
      </div>
      <div>
        <strong>药费合计：</strong> ¥ ____________
      </div>
    </div>
  </div>
);

export const PaperChargeTemplate: React.FC = () => (
  <div
    className="printable-sheet paper-charge-sheet"
    data-testid="sheet-paper-charge"
  >
    <div className="sheet-header">
      <h2>门诊收费手工收据（患者联/存根联）</h2>
      <p className="sheet-subtitle">
        （停写应急收费凭证，系统恢复后逐笔对账入账）
      </p>
    </div>
    <div className="sheet-meta-grid">
      <div>
        <strong>收据单号：</strong> PCHG-____________________
      </div>
      <div>
        <strong>收费日期：</strong> 2026 年 ___ 月 ___ 日
      </div>
      <div>
        <strong>患者姓名：</strong> ____________________
      </div>
      <div>
        <strong>处方/就诊号：</strong> ____________________
      </div>
    </div>
    <table className="sheet-form-table charge-table">
      <thead>
        <tr>
          <th>序号</th>
          <th>项目名称（药品/诊疗/耗材）</th>
          <th>规格/单位</th>
          <th>单价 (元)</th>
          <th>数量</th>
          <th>金额 (元)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td>2</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td>3</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td>4</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2}>
            <strong>合计金额（大写）</strong>
          </td>
          <td colSpan={4}>
            <strong>人民币：</strong>{" "}
            拾&nbsp;&nbsp;万&nbsp;&nbsp;仟&nbsp;&nbsp;佰&nbsp;&nbsp;拾&nbsp;&nbsp;元&nbsp;&nbsp;角&nbsp;&nbsp;分&nbsp;&nbsp;（¥
            ______________）
          </td>
        </tr>
      </tfoot>
    </table>
    <div className="sheet-footer">
      <div>
        <strong>收款方式：</strong> [ ] 现金&nbsp;&nbsp;[ ] 应急挂账/转账
      </div>
      <div>
        <strong>收款人手签：</strong> ____________________
      </div>
      <div>
        <strong>财务公章区：</strong> [ 收讫章 ]
      </div>
    </div>
  </div>
);

export const PaperDispenseTemplate: React.FC = () => (
  <div
    className="printable-sheet paper-dispense-sheet"
    data-testid="sheet-paper-dispense"
  >
    <div className="sheet-header">
      <h2>门诊药房手工发药核验单</h2>
      <p className="sheet-subtitle">
        （四查十对双人核验手签单，严格执行 FEFO 批次与效期核验）
      </p>
    </div>
    <div className="sheet-meta-grid">
      <div>
        <strong>核验单号：</strong> PDISP-____________________
      </div>
      <div>
        <strong>对应处方编号：</strong> ____________________
      </div>
      <div>
        <strong>患者姓名：</strong> ____________________
      </div>
      <div>
        <strong>发药日期：</strong> 2026 年 ___ 月 ___ 日
      </div>
    </div>
    <table className="sheet-form-table">
      <thead>
        <tr>
          <th>序号</th>
          <th>调配药品名称与规格</th>
          <th>核验药品批号 (FEFO)</th>
          <th>有效期限</th>
          <th>调剂数量</th>
          <th>外观完整核验</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td>[ ] 合格</td>
        </tr>
        <tr>
          <td>2</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td>[ ] 合格</td>
        </tr>
        <tr>
          <td>3</td>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
          <td>[ ] 合格</td>
        </tr>
      </tbody>
    </table>
    <div className="sheet-footer">
      <div>
        <strong>调剂药师：</strong> ____________________
      </div>
      <div>
        <strong>复核/发药药师：</strong> ____________________
      </div>
      <div>
        <strong>患者/领药人签字：</strong> ____________________
      </div>
    </div>
  </div>
);

export interface PaperReconcileTemplateProps {
  summary: PaperReconciliationSummary | null;
  isReadOnly: boolean;
  userRole: string;
  signOffNote: string;
  setSignOffNote: (v: string) => void;
  onSignOff: () => void;
  actionLoading: boolean;
}

export const PaperReconcileTemplate: React.FC<PaperReconcileTemplateProps> = ({
  summary,
  isReadOnly,
  userRole,
  signOffNote,
  setSignOffNote,
  onSignOff,
  actionLoading,
}) => {
  const isPhysician = userRole === "DOCTOR";
  const hasDiscrepancy = (summary?.discrepancyCount ?? 0) > 0;
  const isSignedOff =
    summary?.signOff !== null && summary?.signOff !== undefined;

  return (
    <div
      className="printable-sheet paper-reconcile-sheet"
      data-testid="sheet-paper-reconcile"
    >
      <div className="sheet-header">
        <h2>停写熔断与纸质连续性恢复对账总单</h2>
        <p className="sheet-subtitle">
          （RB-NO-SILENT-OVERWRITE，主治医师逐项签字闭环凭据）
        </p>
      </div>
      <div className="sheet-meta-grid">
        <div>
          <strong>对账生成时间：</strong> {new Date().toLocaleString()}
        </div>
        <div>
          <strong>诊所状态：</strong> {summary?.mode ?? "UNKNOWN"}
        </div>
        <div>
          <strong>纸质单据总张数：</strong> {summary?.totalRecords ?? 0} 份
        </div>
        <div>
          <strong>核对结论：</strong>{" "}
          {isSignedOff ? "✅ 已由主诊医生会签完成" : "⏳ 待主诊医生会签"}
        </div>
      </div>

      <table className="sheet-form-table">
        <thead>
          <tr>
            <th>单据类别</th>
            <th>数量 (份)</th>
            <th>核对一致 (MATCHED)</th>
            <th>存在差异 (FLAGGED)</th>
            <th>差异已处置 (RESOLVED)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>PAPER-VISIT (接诊与病历单)</td>
            <td>{summary?.byDocType["PAPER-VISIT"] ?? 0}</td>
            <td
              rowSpan={5}
              style={{ verticalAlign: "middle", textAlign: "center" }}
            >
              <strong style={{ color: "#166534" }}>
                {summary?.matchedCount ?? 0}
              </strong>
            </td>
            <td
              rowSpan={5}
              style={{ verticalAlign: "middle", textAlign: "center" }}
            >
              <strong style={{ color: "#991b1b" }}>
                {summary?.discrepancyCount ?? 0}
              </strong>
            </td>
            <td
              rowSpan={5}
              style={{ verticalAlign: "middle", textAlign: "center" }}
            >
              <strong style={{ color: "#075985" }}>
                {summary?.resolvedCount ?? 0}
              </strong>
            </td>
          </tr>
          <tr>
            <td>PAPER-RX (手工处方单)</td>
            <td>{summary?.byDocType["PAPER-RX"] ?? 0}</td>
          </tr>
          <tr>
            <td>PAPER-CHARGE (门诊收费收据)</td>
            <td>{summary?.byDocType["PAPER-CHARGE"] ?? 0}</td>
          </tr>
          <tr>
            <td>PAPER-DISPENSE (发药核验单)</td>
            <td>{summary?.byDocType["PAPER-DISPENSE"] ?? 0}</td>
          </tr>
          <tr>
            <td>PAPER-RECONCILE (汇总核对表)</td>
            <td>{summary?.byDocType["PAPER-RECONCILE"] ?? 0}</td>
          </tr>
        </tbody>
      </table>

      {/* Doctor Sign-off Block */}
      <div className="sheet-signoff-block">
        <h3>主治医师对账会签意见</h3>
        {isSignedOff ? (
          <div
            className="signoff-confirmed"
            data-testid="signoff-confirmed-view"
          >
            <p>
              <strong>会签主治医生：</strong>{" "}
              {summary.signOff?.signedDoctorName} (ID:{" "}
              {summary.signOff?.signedDoctorId})
            </p>
            <p>
              <strong>签署时间：</strong> {summary.signOff?.signedAt}
            </p>
            <p>
              <strong>医生签字附言：</strong> {summary.signOff?.signOffNote}
            </p>
            <p className="hash-text">
              <strong>数字对账摘要 (SHA-256)：</strong>{" "}
              <code>{summary.signOff?.summaryHash}</code>
            </p>
          </div>
        ) : (
          <div className="signoff-pending">
            <p>
              经全面核实，上述纸质单据已逐单核验并完成补录，账实相符无遗留差额。主治医生签署确认后允许系统恢复
              ACTIVE 正常写入。
            </p>
            {isReadOnly && isPhysician && (
              <div className="doctor-signoff-controls no-print">
                {hasDiscrepancy ? (
                  <p className="text-danger">
                    ⚠️ 当前存在 {summary?.discrepancyCount}{" "}
                    处未解决差异（FLAGGED），根据医疗与财务安全红线，严禁会签通过。须先核实处置为
                    RESOLVED。
                  </p>
                ) : (
                  <div className="action-row">
                    <input
                      type="text"
                      placeholder="输入医生签署附言（例如：经主治医生核验5份纸质单据无误）"
                      value={signOffNote}
                      onChange={(e) => setSignOffNote(e.target.value)}
                      className="input-reason"
                      disabled={actionLoading}
                      data-testid="input-doctor-signoff-note"
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={onSignOff}
                      disabled={actionLoading}
                      data-testid="btn-doctor-signoff"
                    >
                      主治医生确认签字
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sheet-footer">
        <div>
          <strong>复核药师手签：</strong> ____________________
        </div>
        <div>
          <strong>收费员手签：</strong> ____________________
        </div>
        <div>
          <strong>机构监督章：</strong> [ 医疗质控印章 ]
        </div>
      </div>
    </div>
  );
};
