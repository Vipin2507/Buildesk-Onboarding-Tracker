import { isRenewalInstallment, originalInstallments, roundMoney } from "@/lib/crm-account-commercial";
import type { CrmAccountInstallment } from "@/types/crm-account";

export const PAYMENT_BACKFILL_NOTE = "migration:initial-backfill";

/** One ledger row for a sheet year that was already paid in full. */
export const YEAR_FULL_PAYMENT_NOTE_PREFIX = "Full year payment ";

export function isYearFullPaymentNote(note: string | null | undefined) {
  return (note ?? "").startsWith(YEAR_FULL_PAYMENT_NOTE_PREFIX);
}

export type PaymentStatus =
  | "overdue"
  | "due_this_week"
  | "upcoming"
  | "fully_paid"
  | "renewal"
  | "not_started";

export type InstallmentDerivedStatus = "paid" | "partially_paid" | "pending" | "overdue";

export type AllocatedInstallment = CrmAccountInstallment & {
  index: number;
  status: InstallmentDerivedStatus;
  paidAmount: number;
  remainingAmount: number;
};

export type NextDueInstallment = {
  amount: number;
  remainingAmount: number;
  dueDate: string;
};

export type PaymentAllocationResult = {
  installments: AllocatedInstallment[];
  nextDueInstallment: NextDueInstallment | null;
  paymentStatus: PaymentStatus;
  overdueDays: number | null;
  overdueAmount: number;
  collectionPercent: number;
  /** Amount collected beyond deal value (renewal). */
  renewalAmount: number;
};

function daysBetween(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd.slice(0, 10)}T12:00:00`);
  const b = new Date(`${toYmd.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.floor((b.getTime() - a.getTime()) / 86400000);
}

function startOfWeekMonday(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function endOfWeekSunday(ymd: string): string {
  const mon = startOfWeekMonday(ymd);
  const d = new Date(`${mon}T12:00:00`);
  d.setDate(d.getDate() + 6);
  return d.toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd.slice(0, 10);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function startOfMonthYmd(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd.slice(0, 10);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${month}-01`;
}

export function endOfMonthYmd(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd.slice(0, 10);
  d.setMonth(d.getMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}

/** List filter tabs — includes lost + account-status filters beyond row PaymentStatus. */
export type PaymentListFilterStatus =
  | PaymentStatus
  | "all"
  | "due_this_month"
  | "due_in_45_days"
  | "due_in_90_days"
  | "upcoming_renewal"
  | "lost"
  | "suspended"
  | "suspend_and_close"
  | "inactive";

export type CrmPaymentsLostKind = "sales_lost" | "customer_lost";

/** Legacy inactive + Suspend and Close — out of active collection. */
export function isInactiveCrmAccountForPayments(accountStatus: string): boolean {
  return accountStatus === "inactive" || accountStatus === "suspend_and_close";
}

export function isLegacyInactiveCrmAccountForPayments(accountStatus: string): boolean {
  return accountStatus === "inactive";
}

export function isSuspendedCrmAccountForPayments(accountStatus: string): boolean {
  return accountStatus === "suspended";
}

/**
 * Suspend and Close outcome for Payments:
 * - Renewal cancelled → Customer Lost (complete deal value)
 * - first-time → Sales Lost (remaining deal value)
 * - renewal → Customer Lost (remaining, or original deal when remaining is 0)
 */
export function classifyCrmPaymentsLostOutcome(row: {
  accountStatus: string;
  paymentStatus?: PaymentStatus;
  renewalAmount?: number;
  paymentReceived?: number;
  totalDealValue?: number;
  pendingAmount?: number;
  paymentCycleBaseline?: number;
  renewalCancelled?: boolean;
}): { kind: CrmPaymentsLostKind; value: number } | null {
  if (row.accountStatus !== "suspend_and_close") return null;

  const pending = roundMoney(Math.max(0, row.pendingAmount ?? 0));
  const deal = roundMoney(Math.max(0, row.totalDealValue ?? 0));
  if (row.renewalCancelled) {
    return { kind: "customer_lost", value: deal };
  }
  const isRenewal =
    isRenewalPaymentAccount(row) ||
    (typeof row.paymentCycleBaseline === "number" && row.paymentCycleBaseline > 0.01);

  if (isRenewal) {
    return {
      kind: "customer_lost",
      value: pending > 0.01 ? pending : deal,
    };
  }
  return { kind: "sales_lost", value: pending };
}

/** Accounts with collections beyond deal value (renewal payments). */
export function isRenewalPaymentAccount(row: {
  paymentStatus?: PaymentStatus;
  renewalAmount?: number;
  paymentReceived?: number;
  totalDealValue?: number;
}): boolean {
  if (row.paymentStatus === "renewal") return true;
  if (typeof row.renewalAmount === "number") return row.renewalAmount > 0.01;
  if (
    typeof row.paymentReceived === "number" &&
    typeof row.totalDealValue === "number" &&
    row.totalDealValue > 0
  ) {
    return row.paymentReceived > row.totalDealValue + 0.01;
  }
  return false;
}

export function renewalAmountFromTotals(paymentReceived: number, totalDealValue: number): number {
  const received = roundMoney(Math.max(0, paymentReceived));
  const deal = roundMoney(Math.max(0, totalDealValue));
  return roundMoney(Math.max(0, received - deal));
}

/**
 * Classify ledger rows chronologically: amounts that fill the deal first, then excess = renewal.
 */
export function classifyPaymentTransactionRenewal<
  T extends { id: string; amount: number; paidDate: string; createdAt: string },
>(transactions: T[], totalDealValue: number): Map<string, { dealAmount: number; renewalAmount: number }> {
  const deal = roundMoney(Math.max(0, totalDealValue));
  let remainingDeal = deal;
  const ordered = [...transactions].sort((a, b) => {
    const byDate = a.paidDate.slice(0, 10).localeCompare(b.paidDate.slice(0, 10));
    if (byDate !== 0) return byDate;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const result = new Map<string, { dealAmount: number; renewalAmount: number }>();
  for (const txn of ordered) {
    const amount = roundMoney(Math.max(0, Number(txn.amount) || 0));
    const towardDeal = roundMoney(Math.min(amount, remainingDeal));
    const towardRenewal = roundMoney(amount - towardDeal);
    remainingDeal = roundMoney(Math.max(0, remainingDeal - towardDeal));
    result.set(txn.id, { dealAmount: towardDeal, renewalAmount: towardRenewal });
  }
  return result;
}

export function matchesPaymentDueFilter(
  row: {
    paymentStatus: PaymentStatus;
    nextDueInstallment: { dueDate: string; remainingAmount?: number } | null;
  },
  filter: PaymentListFilterStatus,
  todayYmd?: string,
): boolean {
  if (filter === "all") return true;
  if (
    filter === "lost" ||
    filter === "suspended" ||
    filter === "suspend_and_close" ||
    filter === "inactive"
  ) {
    return false;
  }

  const today = (todayYmd ?? new Date().toISOString()).slice(0, 10);
  const due = row.nextDueInstallment?.dueDate.slice(0, 10);

  if (filter === "fully_paid") return row.paymentStatus === "fully_paid";
  if (filter === "renewal") return row.paymentStatus === "renewal";
  if (filter === "not_started") return row.paymentStatus === "not_started";

  if (!due) return false;

  if (filter === "overdue") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due < today;
  }

  if (filter === "due_this_week") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due >= today && due >= startOfWeekMonday(today) && due <= endOfWeekSunday(today);
  }

  if (filter === "due_this_month") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due >= startOfMonthYmd(today) && due <= endOfMonthYmd(today);
  }

  if (filter === "due_in_45_days") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due >= today && due <= addDaysYmd(today, 45);
  }

  if (filter === "due_in_90_days") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due >= today && due <= addDaysYmd(today, 90);
  }

  if (filter === "upcoming") {
    if (row.paymentStatus === "fully_paid" || row.paymentStatus === "renewal") return false;
    return due > addDaysYmd(today, 90);
  }

  if (filter === "upcoming_renewal") return false;

  return row.paymentStatus === filter;
}

/**
 * Installments are scheduled against pending amount only (see installmentBaseAmount).
 * Upfront payment at account creation (= deal − installment total) must not consume
 * installment #1 — only ledger payments beyond that baseline allocate FIFO.
 */
export function installmentAllocatablePool(
  totalReceived: number,
  totalDealValue: number,
  installments: CrmAccountInstallment[],
): number {
  const received = roundMoney(Math.max(0, totalReceived));
  const deal = roundMoney(Math.max(0, totalDealValue));
  const installmentTotal = roundMoney(
    installments.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
  );
  const upfrontBaseline = roundMoney(Math.max(0, deal - installmentTotal));
  return roundMoney(Math.max(0, received - upfrontBaseline));
}

/** FIFO allocation of post-upfront received amount across ordered installments. */
export function allocateAccountPayments(input: {
  installments: CrmAccountInstallment[];
  totalReceived: number;
  totalDealValue: number;
  todayYmd?: string;
}): PaymentAllocationResult {
  const today = (input.todayYmd ?? new Date().toISOString()).slice(0, 10);
  const totalReceived = roundMoney(Math.max(0, input.totalReceived));
  const totalDealValue = roundMoney(Math.max(0, input.totalDealValue));
  const ordered = [...input.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const originalRows = originalInstallments(ordered);
  const renewalRows = ordered.filter((row) => isRenewalInstallment(row));
  // A renewal cycle's schedule is only renewal rows. Those lines are the new deal,
  // so the payment that covers the deal clears them. Surplus still pays extra
  // renewal rows that sit on top of an original installment plan.
  const payRenewalsFromDeal = originalRows.length === 0 && renewalRows.length > 0;
  const scheduleRows = payRenewalsFromDeal ? renewalRows : originalRows;

  let originalPool = installmentAllocatablePool(totalReceived, totalDealValue, scheduleRows);
  let renewalPool = renewalAmountFromTotals(totalReceived, totalDealValue);
  const allocated: AllocatedInstallment[] = [];
  let overdueAmount = 0;

  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i]!;
    const amount = roundMoney(Number(row.amount) || 0);
    const isRenewal = isRenewalInstallment(row);
    const fromDeal = !isRenewal || payRenewalsFromDeal;
    let pool = fromDeal ? originalPool : renewalPool;
    let paidAmount = 0;
    let remainingAmount = amount;
    let status: InstallmentDerivedStatus = "pending";

    if (pool >= amount && amount > 0) {
      paidAmount = amount;
      remainingAmount = 0;
      pool = roundMoney(pool - amount);
      status = "paid";
    } else if (pool > 0) {
      paidAmount = pool;
      remainingAmount = roundMoney(amount - pool);
      pool = 0;
      status = "partially_paid";
    }

    if (fromDeal) originalPool = pool;
    else renewalPool = pool;

    if (remainingAmount > 0) {
      const isOverdue = row.dueDate.slice(0, 10) < today;
      if (isOverdue) {
        status = pool === 0 && paidAmount === 0 ? "overdue" : status === "partially_paid" ? "partially_paid" : "overdue";
        if (status === "overdue" || status === "partially_paid") {
          overdueAmount = roundMoney(overdueAmount + remainingAmount);
        }
      } else if (status === "pending") {
        status = "pending";
      }
    }

    allocated.push({
      index: i + 1,
      id: row.id,
      kind: row.kind,
      amount,
      dueDate: row.dueDate,
      status,
      paidAmount,
      remainingAmount,
    });
  }

  const nextRow = allocated.find((r) => r.remainingAmount > 0);
  const nextDueInstallment: NextDueInstallment | null = nextRow
    ? {
        amount: nextRow.amount,
        remainingAmount: nextRow.remainingAmount,
        dueDate: nextRow.dueDate,
      }
    : null;

  let overdueDays: number | null = null;
  if (nextDueInstallment && nextDueInstallment.dueDate.slice(0, 10) < today) {
    overdueDays = daysBetween(nextDueInstallment.dueDate, today);
  }

  let paymentStatus: PaymentStatus;
  const renewalAmount = renewalAmountFromTotals(totalReceived, totalDealValue);
  if (renewalAmount > 0.01) {
    paymentStatus = "renewal";
  } else if (totalDealValue > 0 && totalReceived >= totalDealValue - 0.01 && !nextDueInstallment) {
    paymentStatus = "fully_paid";
  } else if (totalReceived <= 0 && !nextDueInstallment) {
    paymentStatus = "not_started";
  } else if (nextDueInstallment && nextDueInstallment.dueDate.slice(0, 10) < today) {
    paymentStatus = "overdue";
  } else if (
    nextDueInstallment &&
    nextDueInstallment.dueDate.slice(0, 10) >= startOfWeekMonday(today) &&
    nextDueInstallment.dueDate.slice(0, 10) <= endOfWeekSunday(today)
  ) {
    paymentStatus = "due_this_week";
  } else if (nextDueInstallment) {
    paymentStatus = "upcoming";
  } else if (totalReceived > 0) {
    paymentStatus = "fully_paid";
  } else {
    paymentStatus = "not_started";
  }

  const collectionPercent =
    totalDealValue > 0 ? roundMoney((totalReceived / totalDealValue) * 100) : 0;

  return {
    installments: allocated,
    nextDueInstallment,
    paymentStatus,
    overdueDays,
    overdueAmount: roundMoney(overdueAmount),
    collectionPercent,
    renewalAmount,
  };
}

/**
 * Same commercial view Payments uses after a renew:
 * - cycle received = lifetime − paymentCycleBaseline
 * - prior-cycle installments stay Paid
 * - only renewal rows are allocated against the new deal
 */
export function buildCycleAwarePaymentAllocation(input: {
  installments: CrmAccountInstallment[];
  /** Lifetime ledger total (or cycle received when baseline already subtracted). */
  lifetimeReceived: number;
  totalDealValue: number;
  paymentCycleBaseline?: number | null;
  /** When true, `lifetimeReceived` is already the cycle amount (account.paymentReceived). */
  receivedIsCycleAmount?: boolean;
  todayYmd?: string;
}): PaymentAllocationResult & {
  totalDealValue: number;
  paymentReceived: number;
  pendingAmount: number;
  lifetimeReceived: number;
} {
  const baseline = roundMoney(Number(input.paymentCycleBaseline) || 0);
  const lifetimeReceived = input.receivedIsCycleAmount
    ? roundMoney(baseline + Math.max(0, input.lifetimeReceived))
    : roundMoney(Math.max(0, input.lifetimeReceived));
  const cycleReceived = input.receivedIsCycleAmount
    ? roundMoney(Math.max(0, input.lifetimeReceived))
    : roundMoney(Math.max(0, lifetimeReceived - baseline));
  const totalDealValue = roundMoney(Math.max(0, input.totalDealValue));
  const pendingAmount = roundMoney(Math.max(0, totalDealValue - cycleReceived));

  const renewals = input.installments.filter((row) => isRenewalInstallment(row));
  const originals = originalInstallments(input.installments);
  const useRenewalCycle = baseline > 0.01 && renewals.length > 0;

  const allocation = allocateAccountPayments({
    installments: useRenewalCycle ? renewals : input.installments,
    totalReceived: cycleReceived,
    totalDealValue,
    todayYmd: input.todayYmd,
  });

  if (useRenewalCycle && originals.length > 0) {
    const paidOriginals: AllocatedInstallment[] = originals
      .slice()
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((row, i) => {
        const amount = roundMoney(Number(row.amount) || 0);
        return {
          index: i + 1,
          id: row.id,
          kind: row.kind,
          amount,
          dueDate: row.dueDate,
          paidAmount: amount,
          remainingAmount: 0,
          status: "paid" as const,
        };
      });
    const renewAllocated = allocation.installments.map((row, i) => ({
      ...row,
      index: paidOriginals.length + i + 1,
    }));
    return {
      ...allocation,
      installments: [...paidOriginals, ...renewAllocated],
      totalDealValue,
      paymentReceived: cycleReceived,
      pendingAmount,
      lifetimeReceived,
      renewalAmount: roundMoney(Math.max(0, cycleReceived - totalDealValue)),
    };
  }

  return {
    ...allocation,
    totalDealValue,
    paymentReceived: cycleReceived,
    pendingAmount,
    lifetimeReceived,
  };
}

export function sumPaymentTransactions(
  rows: { amount: number | null | undefined }[],
): number {
  return roundMoney(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0));
}