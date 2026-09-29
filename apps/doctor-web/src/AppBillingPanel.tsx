import { useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  createBillingCharge,
  getBillableServiceItems,
  getBillingDailySummary,
  getBillingExpenses,
  getEncounterBillingStatus,
  postBillingCharge,
  recordBillingExpense,
  recordBillingPayment,
  recordBillingRefund,
  reconcileBillingExpenseByKey,
  voidBillingCharge,
  voidBillingExpense,
  importOpeningReceivable,
  type BillableServiceItem,
  type BillingCharge,
  type BillingDailySummary,
  type BillingExpense,
  type BillingExpenseCategory,
  type BillingExpenseReconciliation,
} from "./api/clinic-api";
import {
  billingDisplayState,
  errorMessage,
  type BillingWorkflowDisplayState,
} from "./workspace/ui-helpers";

function formatMinor(amountMinor: number, currency: string): string {
  const major = (amountMinor / 100).toFixed(2);
  return currency === "CNY" ? `¥${major}` : `${currency} ${major}`;
}

function chargeStatusLabel(status: BillingCharge["status"]): string {
  return {
    DRAFT: "草稿未过账",
    POSTED: "已过账",
    VOIDED: "已作废",
  }[status];
}

function settlementStatusLabel(
  status: BillingCharge["settlementStatus"],
): string {
  return {
    DRAFT_UNPOSTED: "未过账",
    UNPAID: "未收款",
    PARTIALLY_PAID: "部分收款",
    PAID: "已结清",
    VOIDED: "已作废",
  }[status];
}

function paymentMethodLabel(method: "CASH" | "EXTERNAL_CONFIRMED"): string {
  return method === "CASH" ? "现金" : "外部已确认";
}

function expenseCategoryLabel(category: BillingExpenseCategory): string {
  return {
    OFFICE_SUPPLIES: "办公用品",
    UTILITIES: "水电通信",
    COURIER: "快递物流",
    MEDICAL_SUPPLIES: "诊所耗材",
    MISCELLANEOUS: "零星杂费",
  }[category];
}

const pendingBillingKeyStorage = "clinic-billing-pending-operation-key";

function readPendingBillingKey(): string | undefined {
  try {
    return sessionStorage.getItem(pendingBillingKeyStorage) ?? undefined;
  } catch {
    return "STORAGE_UNAVAILABLE";
  }
}

function clearPendingBillingKey(): void {
  try {
    sessionStorage.removeItem(pendingBillingKeyStorage);
  } catch {
    // A failed clear keeps the write gate closed on the next read.
  }
}

function newKey(): string {
  if (readPendingBillingKey()) {
    throw new Error("上一笔经营写入尚未核对，不能生成新的操作键。");
  }
  const key = crypto.randomUUID();
  try {
    sessionStorage.setItem(pendingBillingKeyStorage, key);
    if (sessionStorage.getItem(pendingBillingKeyStorage) !== key) {
      throw new Error("操作键未保存");
    }
  } catch {
    throw new Error("无法保存经营操作键，已阻止写入。请检查浏览器存储。");
  }
  return key;
}

function isKnownBillingNoWrite(error: unknown): boolean {
  if (!(error instanceof ClinicApiError)) return false;
  if (
    error.code === "BILLING_WRITE_OUTCOME_UNKNOWN" ||
    error.code === "IDEMPOTENCY_CONFLICT"
  ) {
    return false;
  }
  return (
    (error.status !== undefined && error.status >= 400 && error.status < 500) ||
    [
      "BILLING_AUDIT_FAILED",
      "BILLING_EXPENSE_LEDGER_UNAVAILABLE",
      "BILLING_PROVIDER_UNCONFIGURED",
      // VR-029303 修复 #3：writer 层确定性"未写入"错误（配置缺失/鉴权失败/参数无效），
      // 后端已映射为 503 + 原 code；前端视为已知未写，清键不锁板。
      // 注意 ERPNEXT_BILLING_WRITE_INVALID_RESPONSE 不在此列（可能已写入，必须锁板核对）。
      "ERPNEXT_BILLING_WRITE_UNAVAILABLE",
      "ERPNEXT_BILLING_WRITE_UNAUTHORIZED",
      "ERPNEXT_BILLING_WRITE_INVALID_INPUT",
    ].includes(error.code)
  );
}

function reconcileResultText(result: BillingExpenseReconciliation): string {
  switch (result.status) {
    case "RECORDED":
      return `本地已确认：支出 ${result.expense?.id ?? ""} 已入账并审计成功，可以解除锁定。`;
    case "ERP_POSTED":
      return `ERP 侧已查到凭证 ${result.erpDocumentId ?? ""}（操作键 ${result.writerKey ?? ""}），支出已落账，可以解除锁定。`;
    case "ERP_OUTCOME_UNKNOWN":
      return "ERP 侧查询本身未决，请稍后重试，或人工登录 ERP 按操作键核对后再决定。";
    case "NOT_FOUND":
      return "本地与 ERP 侧均未找到该操作键的记录——这不能证明未写入，请人工登录 ERP 按操作键核对后再决定是否解锁。";
  }
}

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function BillingPanel({
  encounterId,
  onBillingStateChange,
  embedded = false,
}: {
  encounterId?: string | undefined;
  onBillingStateChange?:
    ((state: BillingWorkflowDisplayState) => void) | undefined;
  embedded?: boolean;
}) {
  const [state, setState] = useState<
    "loading" | "unconfigured" | "configured" | "error"
  >("loading");
  const [error, setError] = useState<string>();
  const [items, setItems] = useState<BillableServiceItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const [quantity, setQuantity] = useState("1");
  const [chargePatientId, setChargePatientId] = useState("");
  const [chargeCreditNote, setChargeCreditNote] = useState("");
  const [charge, setCharge] = useState<BillingCharge>();
  const [paymentMethod, setPaymentMethod] = useState<
    "CASH" | "EXTERNAL_CONFIRMED"
  >("CASH");
  const [paymentChannel, setPaymentChannel] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentMinor, setPaymentMinor] = useState("");
  const [refundMinor, setRefundMinor] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [dailySummary, setDailySummary] = useState<BillingDailySummary>();
  const [openingSourceSystem, setOpeningSourceSystem] = useState("LEGACY_HIS");
  const [openingSourceId, setOpeningSourceId] = useState("");
  const [openingAmountMinor, setOpeningAmountMinor] = useState("");
  const [expenseCategory, setExpenseCategory] =
    useState<BillingExpenseCategory>("OFFICE_SUPPLIES");
  const [expensePaymentMethod, setExpensePaymentMethod] = useState<
    "CASH" | "EXTERNAL_CONFIRMED"
  >("CASH");
  const [expenseAmountMinor, setExpenseAmountMinor] = useState("");
  const [expensePayee, setExpensePayee] = useState("");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseExternalChannel, setExpenseExternalChannel] = useState("");
  const [expenseExternalReference, setExpenseExternalReference] = useState("");
  const [expenses, setExpenses] = useState<BillingExpense[]>([]);
  const [expenseVoidReasons, setExpenseVoidReasons] = useState<
    Record<string, string>
  >({});
  const [busy, setBusy] = useState(false);
  const [pendingWriteKey, setPendingWriteKey] = useState<string | undefined>(
    readPendingBillingKey,
  );
  // VR-029303 修复 #6：未决锁的可达解锁路径（只读核对结果 + 人工核对二次确认解锁）。
  const [reconcileText, setReconcileText] = useState<string>();
  const [reconcileBusy, setReconcileBusy] = useState(false);

  async function refreshBillingStatus() {
    if (!encounterId) return;
    try {
      const res = await getEncounterBillingStatus(encounterId);
      onBillingStateChange?.(billingDisplayState(res.status));
    } catch {
      // 外部收费接口异常时不阻断UI
    }
  }

  useEffect(() => {
    let active = true;
    getBillableServiceItems()
      .then((serviceItems) => {
        if (!active) return;
        setItems(serviceItems);
        setSelectedItemId(serviceItems[0]?.id);
        setState("configured");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
        setState(
          requestError instanceof ClinicApiError &&
            requestError.code === "BILLING_PROVIDER_UNCONFIGURED"
            ? "unconfigured"
            : "error",
        );
      });

    if (encounterId) {
      void getEncounterBillingStatus(encounterId)
        .then((res) => {
          if (!active) return;
          onBillingStateChange?.(billingDisplayState(res.status));
        })
        .catch(() => {
          // ignore
        });
    }

    return () => {
      active = false;
    };
  }, [encounterId, onBillingStateChange]);

  /**
   * VR-029303 修复 #6：按原操作键只读核对支出写入状态。
   * 纯只读查询（后端已审计为 BILLING_EXPENSE_READ），不产生任何写入。
   */
  async function reconcilePendingExpense(): Promise<void> {
    if (!pendingWriteKey) return;
    setReconcileBusy(true);
    setReconcileText(undefined);
    try {
      const result = await reconcileBillingExpenseByKey(pendingWriteKey);
      setReconcileText(reconcileResultText(result));
    } catch (requestError) {
      setReconcileText(`核对查询失败：${errorMessage(requestError)}`);
    } finally {
      setReconcileBusy(false);
    }
  }

  /**
   * VR-029303 修复 #6：人工核对后的解锁路径。
   * 双重确认；解锁本身是本地 UI 门释放，核对动作的审计记录在只读核对查询中。
   */
  function unlockAfterManualVerification(): void {
    if (
      window.confirm(
        "请确认已通过只读核对或人工方式（登录 ERP）确认该笔写入的实际状态。解除锁定后本标签页将允许新的经营写入。",
      ) &&
      window.confirm("再次确认：该笔未决写入已核实，可以解除锁定？")
    ) {
      clearPendingBillingKey();
      setPendingWriteKey(undefined);
      setReconcileText(undefined);
    }
  }

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      clearPendingBillingKey();
    } catch (requestError) {
      if (isKnownBillingNoWrite(requestError)) {
        clearPendingBillingKey();
      } else {
        setPendingWriteKey(readPendingBillingKey());
      }
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  const canVoid =
    charge &&
    charge.status !== "VOIDED" &&
    (charge.status === "DRAFT" || charge.paidTotalMinor === 0);
  const canRefund =
    charge && charge.status === "POSTED" && charge.paidTotalMinor > 0;

  if (pendingWriteKey) {
    return (
      <section aria-label="经营写入待核对" className="billing-shell-page">
        <Card title="经营写入待核对">
          <p>
            上一笔经营写入结果未确定。请保留原操作键，由有权限人员只读核对账目；核实前不要换键重试。
          </p>
          <p>
            原操作键：<code>{pendingWriteKey}</code>
          </p>
          <p>本标签页的经营写入已暂停；临床接诊与手工记录不受影响。</p>
          {encounterId && (
            <p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void refreshBillingStatus()}
              >
                只读核对收费状态
              </button>
            </p>
          )}
          <p>
            <button
              type="button"
              className="btn-secondary"
              disabled={reconcileBusy}
              onClick={() => void reconcilePendingExpense()}
            >
              只读核对支出状态（按原操作键）
            </button>
          </p>
          {reconcileText && <p role="status">{reconcileText}</p>}
          <p>
            <button
              type="button"
              className="btn-secondary"
              onClick={unlockAfterManualVerification}
            >
              已人工核对，解除锁定
            </button>
          </p>
        </Card>
      </section>
    );
  }

  return (
    <section
      aria-label={embedded ? "收费单据" : "经营收费"}
      className={embedded ? "billing-embedded" : "billing-shell-page"}
    >
      {embedded ? (
        <header className="billing-card__header">
          <h3>收费单据</h3>
          <StatusBadge tone={state === "configured" ? "success" : "neutral"}>
            {state === "configured" ? "收费单据" : "仅查看"}
          </StatusBadge>
        </header>
      ) : (
        <header className="page-heading">
          <div>
            <p className="eyebrow">经营信息参考</p>
            <h2>经营收费</h2>
            <p>
              {state === "configured"
                ? "服务项目价目来自 ERP 快照；付款只登记现金或外部已确认结果。作废与退款保留原单，日结差异只显示不改账。"
                : "服务项目、收费记录和日报由独立经营来源提供。"}
            </p>
          </div>
          <StatusBadge tone={state === "configured" ? "success" : "neutral"}>
            {state === "configured" ? "收费单据" : "仅查看"}
          </StatusBadge>
        </header>
      )}

      <Card title="经营收费来源状态">
        <div className="empty-state empty-state--compact">
          {state === "loading" && <strong>正在检查经营收费来源…</strong>}
          {state === "unconfigured" && (
            <>
              <strong>经营收费来源尚未配置</strong>
              <p>
                当前不显示服务项目、收费记录或日报数据。临床接诊、病历和处方流程不受影响。
              </p>
            </>
          )}
          {state === "configured" && (
            <>
              <strong>经营收费来源已就绪</strong>
              <p>
                单价由 ERP
                价目快照写入收费单。此页面不是第二套账。作废/退款保留历史；日结差异不会被自动调整。
              </p>
            </>
          )}
          {state === "error" && (
            <>
              <strong>经营收费来源暂不可用</strong>
              <p>{error}</p>
              <p>不会显示估算收费或经营金额；请继续使用独立的临床流程。</p>
            </>
          )}
        </div>
      </Card>

      {state === "configured" && (
        <>
          <Card title="创建收费单">
            <label>
              服务项目
              <select
                aria-label="服务项目"
                value={selectedItemId ?? ""}
                onChange={(event) => setSelectedItemId(event.target.value)}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName} ·{" "}
                    {formatMinor(item.defaultUnitAmountMinor, item.currency)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              数量
              <input
                aria-label="收费数量"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label>
              患者标识/卡号（选填）
              <input
                aria-label="患者标识"
                value={chargePatientId}
                onChange={(event) => setChargePatientId(event.target.value)}
                placeholder="例如 PAT-1002"
              />
            </label>
            <label>
              挂账说明/欠款原因（选填）
              <input
                aria-label="挂账说明"
                value={chargeCreditNote}
                onChange={(event) => setChargeCreditNote(event.target.value)}
                placeholder="例如 村民农忙后结清 / 医保垫付"
              />
            </label>
            <Button
              disabled={busy || !selectedItemId}
              onClick={() =>
                run(async () => {
                  if (!selectedItemId) return;
                  const created = await createBillingCharge(
                    {
                      ...(encounterId ? { encounterId } : {}),
                      ...(chargePatientId.trim()
                        ? { patientId: chargePatientId.trim() }
                        : {}),
                      ...(chargeCreditNote.trim()
                        ? { creditNote: chargeCreditNote.trim() }
                        : {}),
                      businessDate: todayDate(),
                      currency: "CNY",
                      lines: [
                        {
                          serviceItemId: selectedItemId,
                          quantityDecimal: quantity,
                        },
                      ],
                    },
                    newKey(),
                  );
                  setCharge(created);
                  await refreshBillingStatus();
                })
              }
            >
              创建收费单
            </Button>
          </Card>

          {charge && (
            <Card title="收费单与欠款">
              <p>
                应收 {formatMinor(charge.chargeTotalMinor, charge.currency)} ·
                已收 {formatMinor(charge.paidTotalMinor, charge.currency)} ·
                退款 {formatMinor(charge.refundedTotalMinor, charge.currency)} ·
                欠款 {formatMinor(charge.outstandingMinor, charge.currency)}
              </p>
              <p>
                状态 {chargeStatusLabel(charge.status)} · 结算{" "}
                {settlementStatusLabel(charge.settlementStatus)}
              </p>
              {charge.patientId && <p>关联患者：{charge.patientId}</p>}
              {charge.creditNote && <p>挂账说明：{charge.creditNote}</p>}
              {charge.status === "POSTED" && charge.outstandingMinor > 0 && (
                <div
                  role="note"
                  style={{
                    padding: "8px 12px",
                    margin: "8px 0",
                    backgroundColor: "var(--color-bg-warning, #fffbeb)",
                    border: "1px solid var(--color-border-warning, #f59e0b)",
                    borderRadius: "4px",
                  }}
                >
                  <strong>
                    挂账欠款金额：
                    {formatMinor(charge.outstandingMinor, charge.currency)}
                  </strong>
                  <span style={{ marginLeft: "8px" }}>
                    （结算状态：{settlementStatusLabel(charge.settlementStatus)}
                    ）
                  </span>
                </div>
              )}
              {(charge.lines ?? []).length > 0 ? (
                <table className="billing-summary-table">
                  <caption>收费项目</caption>
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>单价</th>
                      <th>数量</th>
                      <th>小计</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(charge.lines ?? []).map((line) => (
                      <tr key={line.lineId}>
                        <td>{line.serviceNameSnapshot}</td>
                        <td>
                          {formatMinor(line.unitAmountMinor, charge.currency)}
                        </td>
                        <td>{line.quantityDecimal}</td>
                        <td>
                          {formatMinor(line.lineAmountMinor, charge.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {(charge.payments ?? []).length > 0 ? (
                <p>
                  付款方式：
                  {(charge.payments ?? [])
                    .map((payment) =>
                      payment.method === "EXTERNAL_CONFIRMED" &&
                      payment.externalChannel
                        ? `${paymentMethodLabel(payment.method)}(${payment.externalChannel})`
                        : paymentMethodLabel(payment.method),
                    )
                    .join("、")}
                </p>
              ) : (
                <p>付款方式：尚未收款</p>
              )}
              <details className="visit-tech-details">
                <summary>技术详情</summary>
                <p>收费单 {charge.id}</p>
                {charge.encounterId ? (
                  <p>就诊内部标识 {charge.encounterId}</p>
                ) : null}
                {(charge.lines ?? []).map((line) => (
                  <p key={`${line.lineId}-ids`}>
                    {line.serviceNameSnapshot} · 项目 {line.serviceItemId} · ERP{" "}
                    {line.erpItemCode}
                  </p>
                ))}
              </details>
              {charge.voidReason && <p>作废原因 {charge.voidReason}</p>}
              {charge.status === "DRAFT" && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const posted = await postBillingCharge(
                        charge.id,
                        newKey(),
                      );
                      setCharge(posted);
                      if (posted.outstandingMinor > 0) {
                        setPaymentMinor(String(posted.outstandingMinor));
                      }
                      await refreshBillingStatus();
                    })
                  }
                >
                  过账收费单
                </Button>
              )}
              {charge.status === "POSTED" && charge.outstandingMinor > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.5rem",
                  }}
                >
                  <label>
                    收款方式
                    <select
                      aria-label="收款方式"
                      value={paymentMethod}
                      onChange={(event) =>
                        setPaymentMethod(
                          event.target.value as "CASH" | "EXTERNAL_CONFIRMED",
                        )
                      }
                    >
                      <option value="CASH">现金收款</option>
                      <option value="EXTERNAL_CONFIRMED">
                        外部已确认收款（转账/微信/POS）
                      </option>
                    </select>
                  </label>
                  {paymentMethod === "EXTERNAL_CONFIRMED" && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "8px",
                      }}
                    >
                      <label>
                        支付渠道
                        <input
                          aria-label="支付渠道"
                          value={paymentChannel}
                          onChange={(event) =>
                            setPaymentChannel(event.target.value)
                          }
                          placeholder="例如 微信收款码 / 银行转账"
                        />
                      </label>
                      <label>
                        外部交易流水号
                        <input
                          aria-label="外部流水号"
                          value={paymentReference}
                          onChange={(event) =>
                            setPaymentReference(event.target.value)
                          }
                          placeholder="例如 20260929112233"
                        />
                      </label>
                    </div>
                  )}
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const paid = await recordBillingPayment(
                          charge.id,
                          {
                            method: paymentMethod,
                            amountMinor: charge.outstandingMinor,
                            ...(paymentMethod === "EXTERNAL_CONFIRMED"
                              ? {
                                  externalChannel:
                                    paymentChannel.trim() || undefined,
                                  externalReference:
                                    paymentReference.trim() || undefined,
                                }
                              : {}),
                          },
                          newKey(),
                        );
                        setCharge(paid);
                        setPaymentMinor("");
                        await refreshBillingStatus();
                      })
                    }
                  >
                    {paymentMethod === "CASH"
                      ? "全额现金结清（"
                      : "全额结清欠款（"}
                    {formatMinor(charge.outstandingMinor, charge.currency)}）
                  </Button>
                  <label>
                    自定义付款金额（分）
                    <input
                      aria-label="付款金额"
                      inputMode="numeric"
                      value={paymentMinor}
                      onChange={(event) => setPaymentMinor(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !paymentMinor}
                    onClick={() =>
                      run(async () => {
                        const paid = await recordBillingPayment(
                          charge.id,
                          {
                            method: paymentMethod,
                            amountMinor: Number(paymentMinor),
                            ...(paymentMethod === "EXTERNAL_CONFIRMED"
                              ? {
                                  externalChannel:
                                    paymentChannel.trim() || undefined,
                                  externalReference:
                                    paymentReference.trim() || undefined,
                                }
                              : {}),
                          },
                          newKey(),
                        );
                        setCharge(paid);
                        setPaymentMinor(
                          paid.outstandingMinor > 0
                            ? String(paid.outstandingMinor)
                            : "",
                        );
                        await refreshBillingStatus();
                      })
                    }
                  >
                    登记付款
                  </Button>
                </div>
              )}
              {canRefund && (
                <>
                  <label>
                    退款金额（分）
                    <input
                      aria-label="退款金额"
                      inputMode="numeric"
                      value={refundMinor}
                      onChange={(event) => setRefundMinor(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !refundMinor}
                    onClick={() =>
                      run(async () => {
                        const refunded = await recordBillingRefund(
                          charge.id,
                          {
                            method: "CASH",
                            amountMinor: Number(refundMinor),
                            reason: "页面登记退款",
                          },
                          newKey(),
                        );
                        setCharge(refunded);
                        setRefundMinor("");
                        await refreshBillingStatus();
                      })
                    }
                  >
                    登记退款
                  </Button>
                </>
              )}
              {canVoid && (
                <>
                  <label>
                    作废原因
                    <input
                      aria-label="作废原因"
                      value={voidReason}
                      onChange={(event) => setVoidReason(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !voidReason}
                    onClick={() =>
                      run(async () => {
                        const voided = await voidBillingCharge(
                          charge.id,
                          { reason: voidReason },
                          newKey(),
                        );
                        setCharge(voided);
                        setVoidReason("");
                        await refreshBillingStatus();
                      })
                    }
                  >
                    作废收费单
                  </Button>
                </>
              )}
            </Card>
          )}

          {!encounterId && (
            <>
              <Card title="期初应收导入">
                <p>
                  导入历史欠款，保留来源系统与来源标识。这不是普通就诊收费，不能手填单价绕过
                  Item Price。
                </p>
                <label>
                  来源系统
                  <input
                    aria-label="期初来源系统"
                    value={openingSourceSystem}
                    onChange={(event) =>
                      setOpeningSourceSystem(event.target.value)
                    }
                  />
                </label>
                <label>
                  来源标识
                  <input
                    aria-label="期初来源标识"
                    value={openingSourceId}
                    onChange={(event) => setOpeningSourceId(event.target.value)}
                  />
                </label>
                <label>
                  金额（分）
                  <input
                    aria-label="期初应收金额"
                    inputMode="numeric"
                    value={openingAmountMinor}
                    onChange={(event) =>
                      setOpeningAmountMinor(event.target.value)
                    }
                  />
                </label>
                <Button
                  disabled={busy || !openingSourceId || !openingAmountMinor}
                  onClick={() =>
                    run(async () => {
                      setCharge(
                        await importOpeningReceivable(
                          {
                            sourceSystem: openingSourceSystem,
                            sourceId: openingSourceId,
                            amountMinor: Number(openingAmountMinor),
                            currency: "CNY",
                            businessDate: todayDate(),
                          },
                          newKey(),
                        ),
                      );
                      setOpeningSourceId("");
                      setOpeningAmountMinor("");
                    })
                  }
                >
                  导入期初应收
                </Button>
              </Card>

              <Card title="门诊日常支出管理">
                <p>
                  登记门诊日常零星采购与公用支出（办公、水电、快递、耗材、杂费）。作废保留原单历史，杜绝硬删。
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "8px",
                  }}
                >
                  <label>
                    支出类别
                    <select
                      aria-label="支出类别"
                      value={expenseCategory}
                      onChange={(event) =>
                        setExpenseCategory(
                          event.target.value as BillingExpenseCategory,
                        )
                      }
                    >
                      <option value="OFFICE_SUPPLIES">办公用品</option>
                      <option value="UTILITIES">水电通信</option>
                      <option value="COURIER">快递物流</option>
                      <option value="MEDICAL_SUPPLIES">诊所耗材</option>
                      <option value="MISCELLANEOUS">零星杂费</option>
                    </select>
                  </label>
                  <label>
                    支出方式
                    <select
                      aria-label="支出支付方式"
                      value={expensePaymentMethod}
                      onChange={(event) =>
                        setExpensePaymentMethod(
                          event.target.value as "CASH" | "EXTERNAL_CONFIRMED",
                        )
                      }
                    >
                      <option value="CASH">现金支出（扣减钱箱）</option>
                      <option value="EXTERNAL_CONFIRMED">
                        外部已确认支付（转账/微信）
                      </option>
                    </select>
                  </label>
                </div>
                {expensePaymentMethod === "EXTERNAL_CONFIRMED" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "8px",
                    }}
                  >
                    <label>
                      支付渠道
                      <input
                        aria-label="支出支付渠道"
                        value={expenseExternalChannel}
                        onChange={(event) =>
                          setExpenseExternalChannel(event.target.value)
                        }
                        placeholder="例如 微信对公转账 / 银行汇款"
                      />
                    </label>
                    <label>
                      外部交易流水号
                      <input
                        aria-label="支出流水号"
                        value={expenseExternalReference}
                        onChange={(event) =>
                          setExpenseExternalReference(event.target.value)
                        }
                        placeholder="外部凭证流水号"
                      />
                    </label>
                  </div>
                )}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "8px",
                  }}
                >
                  <label>
                    支出金额（分）
                    <input
                      aria-label="支出金额"
                      inputMode="numeric"
                      value={expenseAmountMinor}
                      onChange={(event) =>
                        setExpenseAmountMinor(event.target.value)
                      }
                      placeholder="例如 1500 代表 15.00 元"
                    />
                  </label>
                  <label>
                    经手/收款人
                    <input
                      aria-label="经手收款人"
                      value={expensePayee}
                      onChange={(event) => setExpensePayee(event.target.value)}
                      placeholder="经手人或收款方姓名"
                    />
                  </label>
                </div>
                <label>
                  支出事由
                  <input
                    aria-label="支出事由"
                    value={expenseDescription}
                    onChange={(event) =>
                      setExpenseDescription(event.target.value)
                    }
                    placeholder="例如 购买打印纸与处方笺两包"
                  />
                </label>
                <Button
                  disabled={
                    busy ||
                    !expenseAmountMinor ||
                    !expensePayee.trim() ||
                    !expenseDescription.trim()
                  }
                  onClick={() =>
                    run(async () => {
                      await recordBillingExpense(
                        {
                          businessDate: todayDate(),
                          category: expenseCategory,
                          amountMinor: Number(expenseAmountMinor),
                          currency: "CNY",
                          paymentMethod: expensePaymentMethod,
                          payee: expensePayee.trim(),
                          description: expenseDescription.trim(),
                          ...(expensePaymentMethod === "EXTERNAL_CONFIRMED"
                            ? {
                                externalChannel:
                                  expenseExternalChannel.trim() || undefined,
                                externalReference:
                                  expenseExternalReference.trim() || undefined,
                              }
                            : {}),
                        },
                        newKey(),
                      );
                      setExpenseAmountMinor("");
                      setExpensePayee("");
                      setExpenseDescription("");
                      setExpenseExternalChannel("");
                      setExpenseExternalReference("");
                      const list = await getBillingExpenses({
                        date: todayDate(),
                      });
                      setExpenses(list);
                    })
                  }
                >
                  登记日常支出
                </Button>

                <div style={{ marginTop: "1rem" }}>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const list = await getBillingExpenses({
                          date: todayDate(),
                        });
                        setExpenses(list);
                      })
                    }
                  >
                    刷新今日支出列表
                  </Button>
                </div>

                {expenses.length > 0 && (
                  <table
                    className="billing-summary-table"
                    style={{ marginTop: "8px" }}
                  >
                    <caption>今日支出记录</caption>
                    <thead>
                      <tr>
                        <th>类别</th>
                        <th>金额</th>
                        <th>方式</th>
                        <th>经办人</th>
                        <th>事由</th>
                        <th>流水/渠道</th>
                        <th>状态</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.map((exp) => (
                        <tr key={exp.id}>
                          <td>{expenseCategoryLabel(exp.category)}</td>
                          <td>{formatMinor(exp.amountMinor, exp.currency)}</td>
                          <td>{paymentMethodLabel(exp.paymentMethod)}</td>
                          <td>{exp.payee}</td>
                          <td>{exp.description}</td>
                          <td>
                            {exp.externalReference
                              ? `${exp.externalChannel ?? "外部"}:${exp.externalReference}`
                              : "-"}
                          </td>
                          <td>
                            {exp.status === "RECORDED"
                              ? "正常"
                              : `已作废(${exp.voidReason ?? ""})`}
                          </td>
                          <td>
                            {exp.status === "RECORDED" && (
                              <div style={{ display: "flex", gap: "4px" }}>
                                <input
                                  aria-label={`作废原因-${exp.id}`}
                                  placeholder="作废原因"
                                  value={expenseVoidReasons[exp.id] ?? ""}
                                  onChange={(event) =>
                                    setExpenseVoidReasons((prev) => ({
                                      ...prev,
                                      [exp.id]: event.target.value,
                                    }))
                                  }
                                  style={{ width: "90px", fontSize: "12px" }}
                                />
                                <Button
                                  disabled={
                                    busy || !expenseVoidReasons[exp.id]?.trim()
                                  }
                                  onClick={() =>
                                    run(async () => {
                                      await voidBillingExpense(
                                        exp.id,
                                        {
                                          reason:
                                            expenseVoidReasons[exp.id]!.trim(),
                                        },
                                        newKey(),
                                      );
                                      const list = await getBillingExpenses({
                                        date: todayDate(),
                                      });
                                      setExpenses(list);
                                    })
                                  }
                                >
                                  作废
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>

              <Card title="日结汇总">
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setDailySummary(
                        await getBillingDailySummary(todayDate()),
                      );
                    })
                  }
                >
                  查看今日日结
                </Button>
                {dailySummary && (
                  <>
                    <p>
                      已过账 {dailySummary.postedChargeCount} 笔 · 实收{" "}
                      {formatMinor(
                        dailySummary.receivedTotalMinor,
                        dailySummary.currency,
                      )}{" "}
                      · 欠款{" "}
                      {formatMinor(
                        dailySummary.outstandingTotalMinor,
                        dailySummary.currency,
                      )}{" "}
                      · 退款{" "}
                      {formatMinor(
                        dailySummary.refundTotalMinor,
                        dailySummary.currency,
                      )}
                    </p>
                    <p>
                      门诊支出{" "}
                      {formatMinor(
                        dailySummary.expenseTotalMinor ?? 0,
                        dailySummary.currency,
                      )}{" "}
                      · 现金钱箱净变动{" "}
                      <strong>
                        {formatMinor(
                          dailySummary.netCashDrawerMinor ?? 0,
                          dailySummary.currency,
                        )}
                      </strong>
                      {(dailySummary.netCashDrawerMinor ?? 0) < 0
                        ? "（净支出）"
                        : "（净收入）"}
                    </p>
                    <p>
                      差异{" "}
                      {formatMinor(
                        Math.abs(dailySummary.varianceMinor),
                        dailySummary.currency,
                      )}
                      {dailySummary.varianceMinor < 0 ? "（少）" : ""} ·
                      系统不会自动改账
                    </p>
                    {(dailySummary.byExpenseCategory ?? []).length > 0 && (
                      <table
                        className="billing-summary-table"
                        style={{ marginTop: "8px" }}
                      >
                        <caption>支出分类汇总</caption>
                        <thead>
                          <tr>
                            <th>分类</th>
                            <th>笔数</th>
                            <th>金额</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dailySummary.byExpenseCategory!.map((cat) => (
                            <tr key={cat.category}>
                              <td>{expenseCategoryLabel(cat.category)}</td>
                              <td>{cat.count} 笔</td>
                              <td>
                                {formatMinor(
                                  cat.totalMinor,
                                  dailySummary.currency,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </Card>
            </>
          )}
        </>
      )}

      {error && state === "configured" && <p role="alert">{error}</p>}

      <p className="billing-shell-page__notice">
        {encounterId
          ? "当前收费单绑定本次就诊。切换工作台后可按本接诊恢复收费状态。 "
          : ""}
        {state === "configured"
          ? "收费是经营记录，不是临床记录、处方或发药确认。单价不得手填；作废与退款保留原单，日结差异只显示。"
          : "收费是经营记录，不是临床记录、处方、支付、发药确认或财务报表。此页面不提供收费、作废、支付、退款、发票、税务或库存操作。"}
      </p>
    </section>
  );
}
