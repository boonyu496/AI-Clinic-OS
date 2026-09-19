import { useEffect, useState } from "react";
import { Card } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getInventoryReminders,
  type InventoryReminderBoard,
  type InventoryReminderItem,
  type InventoryReminderKind,
} from "./api/clinic-api";
import { errorMessage } from "./workspace/ui-helpers";

const kindCopy: Record<InventoryReminderKind, string> = {
  NEAR_EXPIRY: "近效期",
  EXPIRED_AVAILABLE: "过期在库",
  QUARANTINED: "已隔离",
};

export type InventoryReminderViewState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "error"; message: string }
  | { status: "ready"; board: InventoryReminderBoard };

export function useInventoryReminders(): InventoryReminderViewState {
  const [state, setState] = useState<InventoryReminderViewState>({
    status: "loading",
  });

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    getInventoryReminders()
      .then((board) => {
        if (!active) return;
        setState({ status: "ready", board });
      })
      .catch((requestError) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          (requestError.code === "INVENTORY_REMINDERS_UNCONFIGURED" ||
            requestError.code === "INVENTORY_REMINDERS_AUDIT_UNCONFIGURED")
        ) {
          setState({ status: "unconfigured" });
          return;
        }
        setState({
          status: "error",
          message: errorMessage(requestError),
        });
      });
    return () => {
      active = false;
    };
  }, []);

  return state;
}

export function formatInventoryReminderItem(
  item: InventoryReminderItem,
): string {
  return `${kindCopy[item.kind]} · ${item.erpItemCode} · 批次 ${item.batchNumber} · 效期 ${item.expiryDate}`;
}

export function InventoryRemindersPanel() {
  const state = useInventoryReminders();

  if (state.status === "loading") {
    return (
      <Card title="库存效期提醒">
        <p>正在读取库存效期提醒…</p>
      </Card>
    );
  }

  if (state.status === "unconfigured") {
    return (
      <Card title="库存效期提醒">
        <div className="empty-state empty-state--compact">
          <span aria-hidden="true" className="empty-check">
            ·
          </span>
          <strong>库存效期提醒来源未配置</strong>
          <p>库存效期提醒是经营只读信息，不是发药、处方或安全检查。</p>
        </div>
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card title="库存效期提醒">
        <div className="empty-state empty-state--compact">
          <strong>库存效期提醒暂不可用</strong>
          <p>库存效期提醒是经营只读信息，不是发药、处方或安全检查。</p>
        </div>
      </Card>
    );
  }

  if (state.board.catalogStatus === "UNCONFIGURED_ITEM_LIST") {
    return (
      <Card title="库存效期提醒">
        <div className="empty-state empty-state--compact">
          <span aria-hidden="true" className="empty-check">
            ·
          </span>
          <strong>尚未配置提醒药品清单</strong>
          <p>库存效期提醒是经营只读信息，不是发药、处方或安全检查。</p>
        </div>
      </Card>
    );
  }

  if (state.board.reminders.length === 0) {
    return (
      <Card title="库存效期提醒">
        <div className="empty-state empty-state--compact">
          <span aria-hidden="true" className="empty-check">
            ·
          </span>
          <strong>当前无近效期、过期在库或隔离批次提醒</strong>
          <p>库存效期提醒是经营只读信息，不是发药、处方或安全检查。</p>
        </div>
      </Card>
    );
  }

  return (
    <Card title="库存效期提醒">
      <p>库存效期提醒是经营只读信息，不是发药、处方或安全检查。</p>
      <ul>
        {state.board.reminders.map((item) => (
          <li key={`${item.erpItemCode}:${item.batchId}`}>
            {formatInventoryReminderItem(item)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
