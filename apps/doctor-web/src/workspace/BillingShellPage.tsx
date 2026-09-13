import { useEffect, useState } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import { ClinicApiError, getBillableServiceItems } from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

export function BillingShellPage() {
  const [state, setState] = useState<
    "loading" | "unconfigured" | "configured" | "error"
  >("loading");
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    getBillableServiceItems()
      .then(() => {
        if (!active) return;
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

    return () => {
      active = false;
    };
  }, []);

  const chargeStepDetail =
    state === "loading"
      ? "正在检查来源…"
      : state === "configured"
        ? "目录契约已就绪"
        : state === "unconfigured"
          ? "来源尚未配置"
          : "来源暂不可用";
  const chargeStepTone =
    state === "configured"
      ? ("info" as const)
      : state === "loading"
        ? ("neutral" as const)
        : ("warning" as const);

  const billingSteps = [
    {
      label: "确认处方",
      detail: "未接入本页",
      tone: "neutral" as const,
    },
    {
      label: "收费",
      detail: chargeStepDetail,
      tone: chargeStepTone,
    },
    {
      label: "核对批次",
      detail: "待处理",
      tone: "neutral" as const,
    },
    {
      label: "发药确认",
      detail: "已阻断",
      tone: "danger" as const,
    },
  ];

  return (
    <section aria-label="经营收费" className="billing-shell-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">收费与发药</p>
          <h2>经营收费</h2>
          <p>先完成收费，再依据已确认处方核对患者、批次与数量后发药。</p>
        </div>
        <StatusBadge tone="neutral">仅查看</StatusBadge>
      </header>

      <ol className="billing-stepper" aria-label="收费发药流程">
        {billingSteps.map((step, index) => (
          <li
            className={`billing-stepper__item billing-stepper__item--${step.tone}`}
            key={step.label}
          >
            <span aria-hidden="true" className="billing-stepper__index">
              {index + 1}
            </span>
            <div>
              <strong>{step.label}</strong>
              <span>{step.detail}</span>
            </div>
          </li>
        ))}
      </ol>

      <div className="billing-stage">
        <div className="billing-stage__main">
          <section className="billing-card">
            <h3>当前就诊与处方</h3>
            <p className="billing-card__lede">
              暂无绑定到本页的就诊、处方或收费单。
            </p>
            <p>收费单与处方项目绑定，不能由前端替换其他处方或患者。</p>
          </section>

          <section className="billing-card">
            <header className="billing-card__header">
              <h3>收费项目</h3>
              <StatusBadge tone="neutral">未出示金额</StatusBadge>
            </header>
            <div className="billing-table" role="table" aria-label="收费项目">
              <div className="billing-table__head" role="row">
                <span role="columnheader">项目</span>
                <span role="columnheader">数量</span>
                <span role="columnheader">单价</span>
                <span role="columnheader">小计</span>
                <span role="columnheader">发药状态</span>
              </div>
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
                      服务项目读取契约已就绪；收费记录、日报与支付能力仅在获批准的经营来源接入后显示。
                    </p>
                  </>
                )}
                {state === "error" && (
                  <>
                    <strong>经营收费来源暂不可用</strong>
                    <p>{error}</p>
                    <p>
                      不会显示估算收费或经营金额；请继续使用独立的临床流程。
                    </p>
                  </>
                )}
              </div>
            </div>
          </section>

          <section className="billing-card billing-card--actions">
            <strong>收费与发药过账未在此页开放</strong>
            <p>
              下一步仍须在获批准的经营来源中完成收费，再核对发药批次与实际数量。
            </p>
          </section>
        </div>

        <aside className="billing-stage__rail" aria-label="发药核对">
          <section className="billing-card">
            <h3>发药批次核对</h3>
            <p className="billing-card__lede">FEFO 推荐</p>
            <div className="empty-state empty-state--compact">
              <strong>批次推荐未接入</strong>
              <p>
                批次和实际数量仍需工作人员核对。不会在此页出示演示批次或库存数量。
              </p>
            </div>
            <StatusBadge tone="warning">尚未完成核对</StatusBadge>
          </section>

          <section className="billing-card">
            <h3>发药安全检查</h3>
            <ul className="billing-check-list">
              <li>
                <span>患者与处方绑定</span>
                <StatusBadge tone="neutral">待绑定</StatusBadge>
              </li>
              <li>
                <span>收费状态</span>
                <StatusBadge tone={chargeStepTone}>
                  {chargeStepDetail}
                </StatusBadge>
              </li>
              <li>
                <span>批次与数量</span>
                <StatusBadge tone="warning">待核对</StatusBadge>
              </li>
              <li>
                <span>发药确认</span>
                <StatusBadge tone="danger">已阻断</StatusBadge>
              </li>
            </ul>
          </section>

          <section className="billing-blocked" role="status">
            <strong>无法确认发药</strong>
            <p>
              请先完成收费来源接入，并在独立发药流程中核对批次与实际发药数量。
            </p>
            <StatusBadge tone="danger">操作已阻断</StatusBadge>
          </section>
        </aside>
      </div>

      <section
        aria-labelledby="dispense-result-title"
        className="dispense-result"
      >
        <header className="dispense-result__header">
          <div>
            <h3 id="dispense-result-title">发药结果</h3>
            <p>
              发药完成后，打印失败作为可重试任务，不回滚库存事务或
              MedicationDispense。当前尚未完成发药，本区不展示演示结果。
            </p>
          </div>
          <StatusBadge tone="neutral">尚未发药</StatusBadge>
        </header>

        <section className="dispense-summary" role="status">
          <div>
            <strong>尚未完成发药确认</strong>
            <p>暂无绑定到本页的就诊、处方、发药人或发药结果编号。</p>
            <p>无已完成的库存扣减或临床发药记录可同步。</p>
          </div>
          <div className="dispense-summary__badges">
            <StatusBadge tone="neutral">库存未扣减</StatusBadge>
            <StatusBadge tone="neutral">临床记录未同步</StatusBadge>
          </div>
        </section>

        <div className="dispense-result__stage">
          <section className="billing-card">
            <h3>已发药项目</h3>
            <div
              className="billing-table dispense-items-table"
              role="table"
              aria-label="已发药项目"
            >
              <div className="dispense-items-table__head" role="row">
                <span role="columnheader">药品</span>
                <span role="columnheader">批号 / 效期</span>
                <span role="columnheader">实际数量</span>
                <span role="columnheader">状态</span>
              </div>
              <div className="empty-state empty-state--compact">
                <strong>暂无已发药项目</strong>
                <p>
                  不会在此页出示演示药品、批号、效期或实际数量。发药确认仍被阻断。
                </p>
              </div>
            </div>
            <p className="drug-integrity-note">
              <strong>事务与审计</strong>
              同一 idempotency_key 用于协调 ERP 库存扣减与 FHIR
              MedicationDispense。如发生超时，应先查询结果，不重复扣减库存。本页没有已完成发药事务，因此不展示
              correlation_id。
            </p>
          </section>

          <aside className="dispense-result__rail" aria-label="打印与归档">
            <section className="billing-card">
              <h3>打印任务</h3>
              <ul className="billing-check-list">
                <li>
                  <span>用药标签</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
                <li>
                  <span>用药清单</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
                <li>
                  <span>收费收据</span>
                  <StatusBadge tone="neutral">未开放</StatusBadge>
                </li>
              </ul>
              <Button
                aria-describedby="retry-print-blocked"
                disabled
                type="button"
                variant="primary"
              >
                重打用药标签
              </Button>
              <p id="retry-print-blocked">
                无法重打。打印是可降级能力，且当前没有已完成的发药记录可打印。
              </p>
            </section>

            <section className="dispense-print-policy">
              <strong>！ 打印失败不会回滚发药</strong>
              <p>
                患者药品、库存和发药记录一旦生效，不得因打印失败而撤销。请使用手写标签连续性流程，并在获批准的打印路径稍后重打。
              </p>
              <StatusBadge tone="neutral">无待重试打印任务</StatusBadge>
            </section>
          </aside>
        </div>

        <section className="billing-card dispense-visit-complete">
          <div>
            <h3>完成本次就诊</h3>
            <p>
              确认已向患者说明用药并处理打印替代流程后，可归档本次就诊。当前没有已完成发药或可归档就诊。
            </p>
            <StatusBadge tone="neutral">随访任务未接入</StatusBadge>
          </div>
          <div className="dispense-visit-complete__actions">
            <Button
              aria-describedby="visit-complete-blocked"
              disabled
              type="button"
              variant="primary"
            >
              完成并归档就诊
            </Button>
            <p id="visit-complete-blocked">无法归档就诊。发药确认仍被阻断。</p>
          </div>
        </section>
      </section>

      <section
        aria-labelledby="receipt-review-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="receipt-review-title">收款与冲正</h3>
          <StatusBadge tone="neutral">经营来源未接入</StatusBadge>
        </header>
        <p className="billing-card__lede">
          只复核已过账经营记录。本页不展示演示金额，也不开放收款过账或冲正过账。
        </p>
        <div className="empty-state empty-state--compact">
          <strong>暂无已过账收款记录</strong>
          <p>
            不出示待核金额或到账方式样例。线下或已核实的外部到账须在获批准经营来源中处理。
          </p>
        </div>
        <div className="pending-feature__actions">
          <Button
            aria-describedby="receipt-review-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核收款记录
          </Button>
          <Button
            aria-describedby="receipt-review-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核冲正申请
          </Button>
        </div>
        <p id="receipt-review-blocked">
          无法复核。没有已过账收款或冲正申请可绑定到本页。
        </p>
      </section>

      <section
        aria-labelledby="dispense-verify-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="dispense-verify-title">发药核验与退药</h3>
          <StatusBadge tone="warning">发药确认仍被阻断</StatusBadge>
        </header>
        <p className="billing-card__lede">
          核验患者、处方状态、批次与实际数量。过期或隔离库存不得正常发出。
        </p>
        <div className="billing-table" role="table" aria-label="发药核验">
          <div className="billing-table__head" role="row">
            <span role="columnheader">处方</span>
            <span role="columnheader">药品</span>
            <span role="columnheader">批次 / 效期</span>
            <span role="columnheader">核验结果</span>
          </div>
          <div className="empty-state empty-state--compact">
            <strong>暂无可核验发药</strong>
            <p>不出示演示处方、药品或批次。负库存发药不是默认策略。</p>
          </div>
        </div>
        <div className="pending-feature__actions">
          <Button
            aria-describedby="dispense-verify-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            复核本次发药
          </Button>
          <Button
            aria-describedby="dispense-verify-blocked"
            disabled
            type="button"
            variant="secondary"
          >
            提交退药复核
          </Button>
        </div>
        <p id="dispense-verify-blocked">
          无法核验或退药。没有已确认发药记录，退药须走可审计库存事务。
        </p>
      </section>

      <section
        aria-labelledby="expense-audit-title"
        className="billing-card pending-feature"
      >
        <header className="billing-card__header">
          <h3 id="expense-audit-title">支出与审计查询</h3>
          <StatusBadge tone="neutral">授权范围内只读</StatusBadge>
        </header>
        <p className="billing-card__lede">
          查询授权范围内的经营支出与审计事件。导出本身也要被审计，本页不提供下载全部。
        </p>
        <div className="empty-state empty-state--compact">
          <strong>暂无已过账支出或可展示审计事件</strong>
          <p>不估算经营支出，也不在普通界面展示未脱敏患者对象。</p>
        </div>
        <Button
          aria-describedby="expense-audit-blocked"
          disabled
          type="button"
          variant="secondary"
        >
          查询授权范围内的记录
        </Button>
        <p id="expense-audit-blocked">无法查询。支出与审计检索来源未接入。</p>
      </section>

      <p className="billing-shell-page__notice">
        收费是经营记录，不是临床记录、处方、支付、发药确认或财务报表。此页面不提供收费、作废、支付、退款、发票、税务或库存操作。
      </p>
    </section>
  );
}

