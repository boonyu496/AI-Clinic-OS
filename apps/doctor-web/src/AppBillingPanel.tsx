import { useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  createBillingCharge,
  getBillableServiceItems,
  getBillingDailySummary,
  getEncounterBillingStatus,
  postBillingCharge,
  recordBillingPayment,
  recordBillingRefund,
  voidBillingCharge,
  importOpeningReceivable,
  type BillableServiceItem,
  type BillingCharge,
  type BillingDailySummary,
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

function newKey(): string {
  return crypto.randomUUID();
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
  const [charge, setCharge] = useState<BillingCharge>();
  const [paymentMinor, setPaymentMinor] = useState("");
  const [refundMinor, setRefundMinor] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [dailySummary, setDailySummary] = useState<BillingDailySummary>();
  const [openingSourceSystem, setOpeningSourceSystem] = useState("LEGACY_HIS");
  const [openingSourceId, setOpeningSourceId] = useState("");
  const [openingAmountMinor, setOpeningAmountMinor] = useState("");
  const [busy, setBusy] = useState(false);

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

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (requestError) {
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
            <Button
              disabled={busy || !selectedItemId}
              onClick={() =>
                run(async () => {
                  if (!selectedItemId) return;
                  const created = await createBillingCharge(
                    {
                      ...(encounterId ? { encounterId } : {}),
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
                    .map((payment) => paymentMethodLabel(payment.method))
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
                  <Button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const paid = await recordBillingPayment(
                          charge.id,
                          {
                            method: "CASH",
                            amountMinor: charge.outstandingMinor,
                          },
                          newKey(),
                        );
                        setCharge(paid);
                        setPaymentMinor("");
                        await refreshBillingStatus();
                      })
                    }
                  >
                    全额现金结清（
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
                            method: "CASH",
                            amountMinor: Number(paymentMinor),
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
                      差异{" "}
                      {formatMinor(
                        Math.abs(dailySummary.varianceMinor),
                        dailySummary.currency,
                      )}
                      {dailySummary.varianceMinor < 0 ? "（少）" : ""} ·
                      系统不会自动改账
                    </p>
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
