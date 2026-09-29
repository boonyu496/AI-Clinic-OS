import type {
  BillingCharge,
  DailySummary,
  EncounterBillingStatus,
  BillableServiceItem,
} from "../../domain/billing.js";
import { AppError } from "../../errors.js";
import type { BillingProvider } from "../../ports/billing-provider.js";

const BILLING_PROVIDER_UNCONFIGURED = "BILLING_PROVIDER_UNCONFIGURED";
const MESSAGE = "经营收费来源尚未配置。";

function unavailable(): never {
  throw new AppError(503, BILLING_PROVIDER_UNCONFIGURED, MESSAGE, false);
}

export class UnconfiguredBillingProvider implements BillingProvider {
  async searchServiceItems(): Promise<BillableServiceItem[]> {
    return unavailable();
  }

  async createCharge(): Promise<BillingCharge> {
    return unavailable();
  }

  async importOpeningReceivable(): Promise<BillingCharge> {
    return unavailable();
  }

  async getCharge(): Promise<BillingCharge | undefined> {
    return unavailable();
  }

  async getEncounterStatus(): Promise<EncounterBillingStatus> {
    return unavailable();
  }

  async postCharge(): Promise<BillingCharge> {
    return unavailable();
  }

  async recordPayment(): Promise<BillingCharge> {
    return unavailable();
  }

  async recordRefund(): Promise<BillingCharge> {
    return unavailable();
  }

  async voidCharge(): Promise<BillingCharge> {
    return unavailable();
  }

  async getDailySummary(): Promise<DailySummary> {
    return unavailable();
  }

  async recordExpense(): Promise<never> {
    return unavailable();
  }

  async listExpenses(): Promise<never> {
    return unavailable();
  }

  async voidExpense(): Promise<never> {
    return unavailable();
  }

  async reconcileExpenseByOperationKey(): Promise<never> {
    return unavailable();
  }
}
