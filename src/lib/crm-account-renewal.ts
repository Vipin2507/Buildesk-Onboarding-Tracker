import { addDaysYmd } from "@/lib/crm-payment-allocation";
import {
  addMonthsYmd,
  buildInstallmentSchedule,
  calcValuePerUserExGst,
  originalInstallments,
  renewalInstallments,
  roundMoney,
  serializeInstallments,
} from "@/lib/crm-account-commercial";
import type { CrmAccount, CrmAccountInstallment } from "@/types/crm-account";

/** Reminder / highlight opens this many days before the next renewal start. */
export const CRM_RENEWAL_REMINDER_DAYS = 30;

/** True after Payments → Renew has started a cycle (baseline is stored, including 0). */
export function crmAccountHasRenewalCycle(
  paymentCycleBaseline: number | null | undefined,
): boolean {
  return typeof paymentCycleBaseline === "number" && Number.isFinite(paymentCycleBaseline);
}

/**
 * Money already collected above the deal being closed.
 * A renewal installment paid before Renew belongs to the new cycle, not the baseline.
 */
export function renewalCollectionCarryover(input: {
  cycleReceived: number;
  previousDeal: number;
}): number {
  const collected = roundMoney(Math.max(0, input.cycleReceived));
  const previousDeal = roundMoney(Math.max(0, input.previousDeal));
  return roundMoney(Math.max(0, collected - previousDeal));
}

/** Baseline freezes only the closed deal. Surplus stays available for the new cycle. */
export function renewalBaselineAfterClose(input: {
  lifetimeReceived: number;
  existingBaseline: number;
  previousDeal: number;
}): number {
  const lifetime = roundMoney(Math.max(0, input.lifetimeReceived));
  const existingBaseline = roundMoney(Math.max(0, input.existingBaseline));
  const collectedThisCycle = roundMoney(Math.max(0, lifetime - existingBaseline));
  const previousDeal = roundMoney(Math.max(0, input.previousDeal));
  const closed =
    previousDeal > 0 ? roundMoney(Math.min(collectedThisCycle, previousDeal)) : collectedThisCycle;
  return roundMoney(existingBaseline + closed);
}

export function todayYmd(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Next service period starts the day after current end date. */
export function nextRenewalStartDate(endDate: string | undefined | null): string | null {
  const end = endDate?.trim().slice(0, 10);
  if (!end) return null;
  return addDaysYmd(end, 1);
}

/** First day the renewal window / reminder is active. */
export function renewalReminderStartDate(endDate: string | undefined | null): string | null {
  const nextStart = nextRenewalStartDate(endDate);
  if (!nextStart) return null;
  return addDaysYmd(nextStart, -CRM_RENEWAL_REMINDER_DAYS);
}

export function daysUntilYmd(targetYmd: string, today = todayYmd()): number {
  const a = new Date(`${today}T12:00:00`);
  const b = new Date(`${targetYmd.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.floor((b.getTime() - a.getTime()) / 86400000);
}

/** Account is in the 30-day (or overdue) renewal follow-up window. */
export function isCrmAccountInRenewalWindow(
  account: Pick<CrmAccount, "endDate">,
  today = todayYmd(),
): boolean {
  const reminderFrom = renewalReminderStartDate(account.endDate);
  if (!reminderFrom) return false;
  return today >= reminderFrom;
}

export function crmRenewalWindowLabel(
  account: Pick<CrmAccount, "endDate">,
  today = todayYmd(),
): string | null {
  if (!isCrmAccountInRenewalWindow(account, today)) return null;
  const end = account.endDate?.slice(0, 10);
  if (!end) return null;
  const days = daysUntilYmd(end, today);
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return "Expires today";
  return `Renewal in ${days}d`;
}

export function defaultRenewalEndDate(previousEndDate: string, termMonths = 12): string {
  const nextStart = nextRenewalStartDate(previousEndDate) ?? previousEndDate.slice(0, 10);
  // End of term: day before (start + termMonths), so period is inclusive of start.
  const afterTerm = addMonthsYmd(nextStart, termMonths);
  return addDaysYmd(afterTerm, -1);
}

export type CrmAccountRenewInput = {
  dealSize: number;
  usersPurchased: number;
  gstPercent: number;
  /** New service end date (editable term). */
  endDate: string;
  /** Amount already collected toward this renewal deal (creates a ledger entry). */
  initialPaymentReceived?: number;
  /** Remaining for this renewal deal (defaults to deal − initial received). */
  pendingAmount?: number;
  /** Renewal installment plan (will be tagged kind: "renewal"). */
  renewalInstallments: CrmAccountInstallment[];
  /** Lifetime ledger total at renew time (sets payment cycle baseline). */
  lifetimePaymentReceived: number;
};

/** Current service-period start. Original account start stays on `startDate`. */
export function accountCycleStartDate(
  account: Pick<CrmAccount, "startDate" | "cycleStartDate">,
): string | null {
  const cycle = account.cycleStartDate?.trim().slice(0, 10);
  if (cycle) return cycle;
  return account.startDate?.trim().slice(0, 10) || null;
}

/** Build account patch for a successful renew. Keeps old installments; appends renewal rows. */
export function buildCrmAccountRenewPatch(
  account: CrmAccount,
  input: CrmAccountRenewInput,
): Partial<CrmAccount> {
  const previousEnd = account.endDate?.slice(0, 10) || todayYmd();
  const cycleStartDate = nextRenewalStartDate(previousEnd) ?? addDaysYmd(previousEnd, 1);
  const startDate = account.startDate?.trim().slice(0, 10) || cycleStartDate;
  const endDate = input.endDate.slice(0, 10);
  const dealSize = roundMoney(Math.max(0, input.dealSize));
  const usersPurchased = Math.max(0, Math.floor(input.usersPurchased));
  const gstPercent = Math.max(0, input.gstPercent);
  const valuePerUser = calcValuePerUserExGst(dealSize, gstPercent, usersPurchased);
  const lifetime = roundMoney(Math.max(0, input.lifetimePaymentReceived));
  const existingBaseline = roundMoney(Number(account.paymentCycleBaseline) || 0);
  const previousDeal = roundMoney(Math.max(0, Number(account.dealSize) || 0));
  const paymentCycleBaseline = renewalBaselineAfterClose({
    lifetimeReceived: lifetime,
    existingBaseline,
    previousDeal,
  });

  const initialReceived = roundMoney(
    Math.min(dealSize, Math.max(0, Number(input.initialPaymentReceived) || 0)),
  );
  const pendingAmount = roundMoney(
    input.pendingAmount != null
      ? Math.max(0, Math.min(dealSize, Number(input.pendingAmount) || 0))
      : Math.max(0, dealSize - initialReceived),
  );

  const originals = originalInstallments(account.installments ?? []);
  const existingRenewals = renewalInstallments(account.installments ?? []);
  const firstRenewal = !crmAccountHasRenewalCycle(account.paymentCycleBaseline);
  const freshRenewalRows = input.renewalInstallments.map((row) => ({
    ...row,
    amount: roundMoney(Math.max(0, Number(row.amount) || 0)),
    dueDate: row.dueDate.slice(0, 10),
    kind: "renewal" as const,
  }));
  // The installment created before the first Renew is that cycle's schedule.
  // Confirming Renew must not add a second copy on top of it.
  const renewalSchedule =
    freshRenewalRows.length > 0 ? freshRenewalRows : firstRenewal ? existingRenewals : [];
  const renewalHistory = firstRenewal ? [] : existingRenewals;
  const kept = [...originals, ...renewalHistory, ...renewalSchedule];

  return {
    startDate,
    cycleStartDate,
    endDate,
    dealSize,
    totalCost: dealSize,
    usersPurchased,
    gstPercent,
    valuePerUser,
    paymentReceived: initialReceived,
    pendingAmount,
    paymentCycleBaseline,
    installments: kept,
    annualLicense: true,
    renewalWindowNotifiedForEndDate: undefined,
  };
}

export function buildEqualRenewalInstallments(input: {
  /** Amount to schedule (usually pending for the new deal). */
  totalAmount: number;
  count: number;
  startDate: string;
}): CrmAccountInstallment[] {
  return buildInstallmentSchedule({
    totalAmount: input.totalAmount,
    count: input.count,
    startDate: input.startDate,
  }).map((row) => ({ ...row, kind: "renewal" as const }));
}

export function renewPatchToApiFields(patch: Partial<CrmAccount>) {
  return {
    startDate: patch.startDate ?? null,
    cycleStartDate: patch.cycleStartDate ?? null,
    endDate: patch.endDate ?? null,
    dealSize: patch.dealSize ?? null,
    totalCost: patch.totalCost ?? null,
    usersPurchased: patch.usersPurchased ?? null,
    gstPercent: patch.gstPercent ?? null,
    valuePerUser: patch.valuePerUser ?? null,
    paymentReceived: patch.paymentReceived ?? null,
    pendingAmount: patch.pendingAmount ?? null,
    paymentCycleBaseline: patch.paymentCycleBaseline ?? null,
    annualLicense: patch.annualLicense ?? null,
    renewalWindowNotifiedForEndDate: patch.renewalWindowNotifiedForEndDate ?? null,
    installmentsJson:
      patch.installments && patch.installments.length > 0
        ? serializeInstallments(patch.installments)
        : null,
  };
}
