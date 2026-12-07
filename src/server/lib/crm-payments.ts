import { desc, eq, sql } from "drizzle-orm";

import {
  originalInstallments,
  parseInstallmentsJson,
  roundMoney,
  serializeInstallments,
} from "@/lib/crm-account-commercial";
import { crmAccountHasRenewalCycle, isCrmAccountInRenewalWindow } from "@/lib/crm-account-renewal";
import type { CrmPaymentSortField } from "@/lib/crm-payments-search";
import {
  financialYearLabel,
  financialYearStartFromYmd,
  financialYearStartYear,
  summarizeAccountRenewals,
} from "@/lib/crm-renewal-years";
import {
  buildCycleAwarePaymentAllocation,
  classifyPaymentTransactionRenewal,
  classifyCrmPaymentsLostOutcome,
  isInactiveCrmAccountForPayments,
  isLegacyInactiveCrmAccountForPayments,
  isSuspendedCrmAccountForPayments,
  isRenewalPaymentAccount,
  matchesPaymentDueFilter,
  PAYMENT_BACKFILL_NOTE,
  YEAR_FULL_PAYMENT_NOTE_PREFIX,
  isYearFullPaymentNote,
  sumPaymentTransactions,
  type PaymentAllocationResult,
  type PaymentListFilterStatus,
  type PaymentStatus,
} from "@/lib/crm-payment-allocation";
import type { CrmAccount } from "@/types/crm-account";
import type { PaymentRemark, PaymentRemarkImage } from "@/types/payment-remark";
import {
  deletePaymentRemarkImageFromDisk,
  decodePaymentRemarkImagePayload,
  decodePaymentTransactionImagePayload,
  savePaymentRemarkImage,
  savePaymentTransactionImage,
  deletePaymentTransactionImageFromDisk,
} from "@/server/lib/crm-payment-remark-storage";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";
import { newId, nowIso } from "@/types";
import type { CrmAccountInstallment } from "@/types/crm-account";

export type PaymentTransactionRow = {
  id: string;
  accountId: string;
  amount: number;
  paidDate: string;
  note?: string;
  createdBy?: string;
  image?: PaymentRemarkImage;
  createdAt: string;
  updatedAt: string;
  /** Portion of this payment that applies to the original deal. */
  dealAmount?: number;
  /** Portion beyond deal value (renewal). */
  renewalAmount?: number;
  /** True when any part of this payment is beyond deal value. */
  isRenewal?: boolean;
};

export function getAccountPaymentReceived(db: ReturnType<typeof getDb>, accountId: string): number {
  const rows = db
    .select({ amount: t.paymentTransactions.amount, note: t.paymentTransactions.note })
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.accountId, accountId))
    .all();
  // Sheet-year settlements belong to past contracts. They stay in history and
  // do not change what is still due on the deal open now.
  return sumPaymentTransactions(rows.filter((row) => !isYearFullPaymentNote(row.note)));
}

/**
 * Each filled renewal-sheet year is one full payment for that year.
 * If that financial year already has any payment, leave it alone.
 * The year of the open deal is left alone when its amount is still the live deal.
 */
export function syncAccountRenewalYearPayments(db: ReturnType<typeof getDb>, accountId: string) {
  const account = db
    .select({
      startDate: t.crmAccounts.startDate,
      dealSize: t.crmAccounts.dealSize,
    })
    .from(t.crmAccounts)
    .where(eq(t.crmAccounts.id, accountId))
    .get();
  if (!account) return 0;

  const years = db
    .select({
      fyStartYear: t.crmAccountRenewalYears.fyStartYear,
      dealValue: t.crmAccountRenewalYears.dealValue,
    })
    .from(t.crmAccountRenewalYears)
    .where(eq(t.crmAccountRenewalYears.accountId, accountId))
    .all();
  if (years.length === 0) return 0;

  const existing = db
    .select({ paidDate: t.paymentTransactions.paidDate })
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.accountId, accountId))
    .all();
  const occupied = new Set<number>();
  for (const txn of existing) {
    const fy = financialYearStartFromYmd(txn.paidDate);
    if (fy != null) occupied.add(fy);
  }

  const openFy = financialYearStartFromYmd(account.startDate);
  const openDeal = roundMoney(Number(account.dealSize) || 0);
  let inserted = 0;

  for (const year of years) {
    const amount = roundMoney(Number(year.dealValue) || 0);
    if (amount <= 0.01) continue;
    if (occupied.has(year.fyStartYear)) continue;
    if (openFy != null && year.fyStartYear === openFy && Math.abs(openDeal - amount) <= 0.01) continue;

    insertPaymentTransaction(db, {
      accountId,
      amount,
      paidDate: `${year.fyStartYear}-04-01`,
      note: `${YEAR_FULL_PAYMENT_NOTE_PREFIX}${financialYearLabel(year.fyStartYear)}`,
    });
    occupied.add(year.fyStartYear);
    inserted += 1;
  }

  return inserted;
}

/** Denormalize payment_received + pending_amount from the ledger (respects renewal cycle baseline). */
export function syncAccountPaymentTotals(db: ReturnType<typeof getDb>, accountId: string) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) return;

  const lifetime = getAccountPaymentReceived(db, accountId);
  const baseline = roundMoney(Number(account.paymentCycleBaseline) || 0);
  const cycleReceived = roundMoney(Math.max(0, lifetime - baseline));
  const dealSize = roundMoney(Number(account.dealSize) || 0);
  const pending = roundMoney(Math.max(0, dealSize - cycleReceived));

  db.update(t.crmAccounts)
    .set({
      paymentReceived: cycleReceived,
      pendingAmount: pending,
      updatedAt: nowIso(),
    })
    .where(eq(t.crmAccounts.id, accountId))
    .run();
}

export function insertPaymentTransaction(
  db: ReturnType<typeof getDb>,
  input: {
    accountId: string;
    amount: number;
    paidDate: string;
    note?: string;
    createdBy?: string;
    image?: {
      fileName: string;
      mimeType: string;
      dataBase64: string;
    };
  },
): PaymentTransactionRow {
  const now = nowIso();
  const id = newId();
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("Payment amount must be greater than zero");

  let imageFileName: string | null = null;
  let imageMimeType: string | null = null;
  let imageSizeBytes: number | null = null;
  let imageStorageKey: string | null = null;

  if (input.image) {
    const buffer = decodePaymentTransactionImagePayload(input.image.dataBase64);
    const saved = savePaymentTransactionImage({
      accountId: input.accountId,
      transactionId: id,
      fileName: input.image.fileName,
      mimeType: input.image.mimeType,
      buffer,
    });
    imageFileName = input.image.fileName.trim();
    imageMimeType = input.image.mimeType.trim();
    imageSizeBytes = buffer.length;
    imageStorageKey = saved.storageKey;
  }

  db.insert(t.paymentTransactions)
    .values({
      id,
      accountId: input.accountId,
      amount,
      paidDate: input.paidDate.slice(0, 10),
      note: input.note?.trim() || null,
      createdBy: input.createdBy ?? null,
      imageFileName,
      imageMimeType,
      imageSizeBytes,
      imageStorageKey,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  syncAccountPaymentTotals(db, input.accountId);

  const row = db.select().from(t.paymentTransactions).where(eq(t.paymentTransactions.id, id)).get();
  if (!row) throw new Error("Failed to save payment transaction");
  return mapTransactionRow(row);
}

export function updatePaymentTransaction(
  db: ReturnType<typeof getDb>,
  input: {
    id: string;
    accountId: string;
    amount: number;
    paidDate: string;
    note?: string | null;
    image?: {
      fileName: string;
      mimeType: string;
      dataBase64: string;
    };
    /** Clear existing receipt image when no new image is provided. */
    clearImage?: boolean;
  },
): PaymentTransactionRow {
  const existing = db
    .select()
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.id, input.id))
    .get();
  if (!existing || existing.accountId !== input.accountId) {
    throw new Error("Payment not found");
  }

  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("Payment amount must be greater than zero");

  let imageFileName = existing.imageFileName;
  let imageMimeType = existing.imageMimeType;
  let imageSizeBytes = existing.imageSizeBytes;
  let imageStorageKey = existing.imageStorageKey;

  if (input.image) {
    if (existing.imageStorageKey) {
      deletePaymentTransactionImageFromDisk(existing.imageStorageKey);
    }
    const buffer = decodePaymentTransactionImagePayload(input.image.dataBase64);
    const saved = savePaymentTransactionImage({
      accountId: input.accountId,
      transactionId: input.id,
      fileName: input.image.fileName,
      mimeType: input.image.mimeType,
      buffer,
    });
    imageFileName = input.image.fileName.trim();
    imageMimeType = input.image.mimeType.trim();
    imageSizeBytes = buffer.length;
    imageStorageKey = saved.storageKey;
  } else if (input.clearImage) {
    if (existing.imageStorageKey) {
      deletePaymentTransactionImageFromDisk(existing.imageStorageKey);
    }
    imageFileName = null;
    imageMimeType = null;
    imageSizeBytes = null;
    imageStorageKey = null;
  }

  db.update(t.paymentTransactions)
    .set({
      amount,
      paidDate: input.paidDate.slice(0, 10),
      note: input.note?.trim() || null,
      imageFileName,
      imageMimeType,
      imageSizeBytes,
      imageStorageKey,
      updatedAt: nowIso(),
    })
    .where(eq(t.paymentTransactions.id, input.id))
    .run();

  syncAccountPaymentTotals(db, input.accountId);

  const row = db
    .select()
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.id, input.id))
    .get();
  if (!row) throw new Error("Failed to update payment transaction");
  return mapTransactionRow(row);
}

export function deletePaymentTransaction(
  db: ReturnType<typeof getDb>,
  id: string,
  accountId: string,
): void {
  const existing = db
    .select()
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.id, id))
    .get();
  if (!existing || existing.accountId !== accountId) {
    throw new Error("Payment not found");
  }
  if (existing.imageStorageKey) {
    deletePaymentTransactionImageFromDisk(existing.imageStorageKey);
  }
  db.delete(t.paymentTransactions).where(eq(t.paymentTransactions.id, id)).run();
  syncAccountPaymentTotals(db, accountId);
}

function publicTransactionImageUrl(storageKey: string) {
  return `/api/crm-payment-transaction-files/${encodeURIComponent(storageKey).replace(/%2F/g, "/")}`;
}

export function mapTransactionRow(
  row: typeof t.paymentTransactions.$inferSelect,
): PaymentTransactionRow {
  const image =
    row.imageStorageKey && row.imageFileName && row.imageMimeType
      ? {
          fileName: row.imageFileName,
          mimeType: row.imageMimeType,
          sizeBytes: row.imageSizeBytes ?? 0,
          storageKey: row.imageStorageKey,
          url: publicTransactionImageUrl(row.imageStorageKey),
        }
      : undefined;

  return {
    id: row.id,
    accountId: row.accountId,
    amount: row.amount ?? 0,
    paidDate: row.paidDate,
    note: row.note ?? undefined,
    createdBy: row.createdBy ?? undefined,
    image,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function buildAccountPaymentSnapshot(
  account: typeof t.crmAccounts.$inferSelect,
  totalReceived: number,
  todayYmd?: string,
): PaymentAllocationResult & {
  totalDealValue: number;
  paymentReceived: number;
  pendingAmount: number;
} {
  const installments = parseInstallmentsJson(account.installmentsJson);
  const view = buildCycleAwarePaymentAllocation({
    installments,
    lifetimeReceived: totalReceived,
    totalDealValue: Number(account.dealSize) || 0,
    paymentCycleBaseline: account.paymentCycleBaseline,
    todayYmd,
  });
  return {
    installments: view.installments,
    nextDueInstallment: view.nextDueInstallment,
    paymentStatus: view.paymentStatus,
    overdueDays: view.overdueDays,
    overdueAmount: view.overdueAmount,
    collectionPercent: view.collectionPercent,
    renewalAmount: view.renewalAmount,
    totalDealValue: view.totalDealValue,
    paymentReceived: view.paymentReceived,
    pendingAmount: view.pendingAmount,
  };
}

export function ensureInitialPaymentOnAccountCreate(
  db: ReturnType<typeof getDb>,
  accountId: string,
  initialReceived: number,
  paidDate: string,
  createdBy?: string,
) {
  const amount = roundMoney(initialReceived);
  if (amount <= 0) {
    syncAccountPaymentTotals(db, accountId);
    return;
  }

  const existing = db
    .select({ id: t.paymentTransactions.id })
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.accountId, accountId))
    .get();
  if (existing) {
    syncAccountPaymentTotals(db, accountId);
    return;
  }

  insertPaymentTransaction(db, {
    accountId,
    amount,
    paidDate,
    note: "Initial payment (account creation)",
    createdBy,
  });
}

export const PAYMENT_SHEET_IMPORT_NOTE = "Bulk payment sheet import";

/** Replace ledger with a single entry matching imported Paid (bulk sheet only). */
export function replaceAccountPaymentLedgerForImport(
  db: ReturnType<typeof getDb>,
  accountId: string,
  targetPaid: number,
  paidDate: string,
  createdBy?: string,
) {
  const target = roundMoney(Math.max(0, targetPaid));
  db.delete(t.paymentTransactions).where(eq(t.paymentTransactions.accountId, accountId)).run();

  if (target > 0) {
    const now = nowIso();
    db.insert(t.paymentTransactions)
      .values({
        id: newId(),
        accountId,
        amount: target,
        paidDate: paidDate.slice(0, 10),
        note: PAYMENT_SHEET_IMPORT_NOTE,
        createdBy: createdBy ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  syncAccountPaymentTotals(db, accountId);
}

export const PAYMENTS_BACKFILL_CONFIG_KEY = "payments-backfill-v1";

export function runPaymentsBackfillIfNeeded(db: ReturnType<typeof getDb>) {
  const marker = db
    .select()
    .from(t.appConfig)
    .where(eq(t.appConfig.key, PAYMENTS_BACKFILL_CONFIG_KEY))
    .get();
  if (marker) return;

  const accounts = db
    .select({
      id: t.crmAccounts.id,
      paymentReceived: t.crmAccounts.paymentReceived,
      startDate: t.crmAccounts.startDate,
    })
    .from(t.crmAccounts)
    .all();

  let inserted = 0;
  let skippedZero = 0;

  for (const account of accounts) {
    const received = roundMoney(Number(account.paymentReceived) || 0);
    if (received <= 0) {
      skippedZero += 1;
      continue;
    }

    const already = db
      .select({ id: t.paymentTransactions.id })
      .from(t.paymentTransactions)
      .where(eq(t.paymentTransactions.accountId, account.id))
      .get();
    if (already) continue;

    const now = nowIso();
    db.insert(t.paymentTransactions)
      .values({
        id: newId(),
        accountId: account.id,
        amount: received,
        paidDate: (account.startDate ?? now).slice(0, 10),
        note: PAYMENT_BACKFILL_NOTE,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    inserted += 1;
    syncAccountPaymentTotals(db, account.id);
  }

  const now = nowIso();
  db.insert(t.appConfig)
    .values({
      key: PAYMENTS_BACKFILL_CONFIG_KEY,
      valueJson: JSON.stringify({ inserted, skippedZero, ranAt: now }),
      updatedAt: now,
    })
    .run();

  console.log(`[payments-backfill] inserted=${inserted} skippedZeroPaymentReceived=${skippedZero}`);
}

export type PaymentsListFilters = {
  status?: PaymentListFilterStatus;
  salesManagerName?: string;
  supportManager1?: string;
  supportManager2?: string;
  dueDateFrom?: string;
  dueDateTo?: string;
  installmentFrom?: string;
  installmentTo?: string;
  renewalFrom?: string;
  renewalTo?: string;
  startFrom?: string;
  startTo?: string;
  scenario?: "installment" | "renewal";
  collection?: "under_50" | "50_to_90" | "over_90";
  search?: string;
  page?: number;
  pageSize?: number;
  /** Skip pagination — used for CSV export and summary rollups. */
  unpaged?: boolean;
  sortBy?: CrmPaymentSortField;
  sortDir?: "asc" | "desc";
};

function matchesNamedManagerFilter(value: string | undefined, filter: string | undefined): boolean {
  if (!filter || filter === "all") return true;
  if (filter === "unassigned") return !value?.trim();
  return value === filter;
}

function applyPaymentsToolbarFilters(
  items: PaymentListItem[],
  filters: PaymentsListFilters,
): PaymentListItem[] {
  let rows = items;

  const search = filters.search?.trim().toLowerCase();
  if (search) {
    rows = rows.filter(
      (row) =>
        row.accountName.toLowerCase().includes(search) ||
        (row.salesManager ?? "").toLowerCase().includes(search) ||
        (row.supportManager1 ?? "").toLowerCase().includes(search) ||
        (row.supportManager2 ?? "").toLowerCase().includes(search),
    );
  }

  if (filters.salesManagerName) {
    rows = rows.filter((row) =>
      matchesNamedManagerFilter(row.salesManager, filters.salesManagerName),
    );
  }
  if (filters.supportManager1) {
    rows = rows.filter((row) =>
      matchesNamedManagerFilter(row.supportManager1, filters.supportManager1),
    );
  }
  if (filters.supportManager2) {
    rows = rows.filter((row) =>
      matchesNamedManagerFilter(row.supportManager2, filters.supportManager2),
    );
  }

  if (filters.scenario === "installment") {
    rows = rows.filter(
      (row) => Boolean(row.nextDueInstallment) && row.paymentStatus !== "fully_paid",
    );
  }
  if (filters.scenario === "renewal") {
    rows = rows.filter((row) => Boolean(row.renewalDate));
  }

  const legacyIsRenewal = filters.status === "renewal";
  const installmentFrom =
    filters.installmentFrom ?? (legacyIsRenewal ? undefined : filters.dueDateFrom);
  const installmentTo = filters.installmentTo ?? (legacyIsRenewal ? undefined : filters.dueDateTo);
  const renewalFrom = filters.renewalFrom ?? (legacyIsRenewal ? filters.dueDateFrom : undefined);
  const renewalTo = filters.renewalTo ?? (legacyIsRenewal ? filters.dueDateTo : undefined);

  const startFrom = filters.startFrom;
  const startTo = filters.startTo;
  const hasInstallmentWindow = Boolean(installmentFrom || installmentTo);
  const hasRenewalWindow = Boolean(renewalFrom || renewalTo);
  const hasStartWindow = Boolean(startFrom || startTo);
  const dateWindows = [hasInstallmentWindow, hasRenewalWindow, hasStartWindow].filter(Boolean).length;
  if (dateWindows > 1) {
    rows = rows.filter(
      (row) =>
        (hasInstallmentWindow &&
          dateInRange(row.nextDueInstallment?.dueDate, installmentFrom, installmentTo)) ||
        (hasRenewalWindow && dateInRange(row.renewalDate, renewalFrom, renewalTo)) ||
        (hasStartWindow && dateInRange(row.dealDate, startFrom, startTo)),
    );
  } else if (hasInstallmentWindow) {
    rows = rows.filter((row) =>
      dateInRange(row.nextDueInstallment?.dueDate, installmentFrom, installmentTo),
    );
  } else if (hasRenewalWindow) {
    rows = rows.filter((row) => dateInRange(row.renewalDate, renewalFrom, renewalTo));
  } else if (hasStartWindow) {
    rows = rows.filter((row) => dateInRange(row.dealDate, startFrom, startTo));
  }

  if (filters.collection === "under_50") {
    rows = rows.filter((row) => row.collectionPercent < 50);
  } else if (filters.collection === "50_to_90") {
    rows = rows.filter((row) => row.collectionPercent >= 50 && row.collectionPercent < 90);
  } else if (filters.collection === "over_90") {
    rows = rows.filter((row) => row.collectionPercent >= 90);
  }

  return rows;
}

function dateInRange(value: string | undefined, from?: string, to?: string) {
  if (!from && !to) return true;
  if (!value) return false;
  const day = value.slice(0, 10);
  if (from && day < from.slice(0, 10)) return false;
  if (to && day > to.slice(0, 10)) return false;
  return true;
}

function applyPaymentsStatusFilter(
  items: PaymentListItem[],
  status: PaymentListFilterStatus,
  today: string,
): PaymentListItem[] {
  if (status === "suspended") {
    return items.filter((row) => isSuspendedCrmAccountForPayments(row.accountStatus));
  }
  if (status === "suspend_and_close") {
    return items.filter((row) => row.accountStatus === "suspend_and_close");
  }
  if (status === "inactive") {
    return items.filter((row) => isLegacyInactiveCrmAccountForPayments(row.accountStatus));
  }
  if (status === "lost") {
    return items.filter((row) => isInactiveCrmAccountForPayments(row.accountStatus));
  }
  if (status === "all") {
    return items;
  }

  // Due / collection tabs stay on active accounts (exclude inactive, suspend and close, and suspended).
  const active = items.filter(
    (row) =>
      !isInactiveCrmAccountForPayments(row.accountStatus) &&
      !isSuspendedCrmAccountForPayments(row.accountStatus) &&
      row.accountStatus !== "closed",
  );
  if (status === "renewal") {
    return active.filter((row) => isRenewalPaymentAccount(row));
  }
  if (status === "upcoming_renewal") {
    return active.filter((row) => isCrmAccountInRenewalWindow({ endDate: row.renewalDate }, today));
  }
  if (status === "fully_paid") {
    return active.filter((row) => row.paymentStatus === "fully_paid");
  }
  return active.filter((row) => matchesPaymentDueFilter(row, status, today));
}

function applyPaymentsListFilters(
  items: PaymentListItem[],
  filters: PaymentsListFilters,
  today: string,
): PaymentListItem[] {
  const rows = applyPaymentsToolbarFilters(items, filters);
  const status = filters.status ?? "all";
  return applyPaymentsStatusFilter(rows, status, today);
}

export type PaymentListItem = {
  id: string;
  accountName: string;
  accountStatus: CrmAccount["status"];
  supportManager1?: string;
  supportManager2?: string;
  salesManager?: string;
  /** Account start / deal date (YYYY-MM-DD). */
  dealDate?: string;
  /** Users purchased on the account. */
  usersPurchased?: number;
  totalDealValue: number;
  paymentReceived: number;
  pendingAmount: number;
  nextDueInstallment: {
    amount: number;
    remainingAmount: number;
    dueDate: string;
  } | null;
  /** Account end date — used as renewal date for fully paid accounts. */
  renewalDate?: string;
  overdueAmount: number;
  overdueDays: number | null;
  collectionPercent: number;
  paymentStatus: PaymentStatus;
  /** Collections beyond deal value. */
  renewalAmount: number;
  /** Lifetime received before current deal cycle (renewal marker). */
  paymentCycleBaseline?: number;
  /** Sales Lost / Customer Lost when Suspend and Close (or inactive). */
  lostKind?: "sales_lost" | "customer_lost";
  lostValue?: number;
  /** Payments action: full deal value is Customer Lost. */
  renewalCancelled?: boolean;
  /** Times the account has been renewed. First year is the original deal. */
  renewalCount: number;
  /** Sum of yearly deal values, or the current deal when no year history exists. */
  lifetimeValue: number;
  /** Current financial year has a deal value on file. */
  renewedThisYear: boolean;
  /** Year history was imported or recorded, so a missing current year means not renewed. */
  renewalYearsKnown: boolean;
};

function renewalYearsByAccount(db: ReturnType<typeof getDb>) {
  const grouped = new Map<string, { fyStartYear: number; dealValue: number }[]>();
  const rows = db
    .select({
      accountId: t.crmAccountRenewalYears.accountId,
      fyStartYear: t.crmAccountRenewalYears.fyStartYear,
      dealValue: t.crmAccountRenewalYears.dealValue,
    })
    .from(t.crmAccountRenewalYears)
    .all();
  for (const row of rows) {
    const list = grouped.get(row.accountId) ?? [];
    list.push({ fyStartYear: row.fyStartYear, dealValue: row.dealValue });
    grouped.set(row.accountId, list);
  }
  return grouped;
}

function mapAccountsToPaymentListItems(
  accounts: (typeof t.crmAccounts.$inferSelect)[],
  receivedByAccount: Map<string, number>,
  yearsByAccount: Map<string, { fyStartYear: number; dealValue: number }[]>,
  today: string,
): PaymentListItem[] {
  return accounts.map((account) => {
    const received = receivedByAccount.get(account.id) ?? 0;
    const snap = buildAccountPaymentSnapshot(account, received, today);
    const renewal = summarizeAccountRenewals({
      years: yearsByAccount.get(account.id) ?? [],
      currentDeal: account.dealSize,
      hasRenewalCycle: crmAccountHasRenewalCycle(account.paymentCycleBaseline),
      cycleStartDate: account.startDate,
    });
    const endDate = account.endDate?.slice(0, 10) || undefined;
    const paymentCycleBaseline =
      typeof account.paymentCycleBaseline === "number" &&
      Number.isFinite(account.paymentCycleBaseline)
        ? account.paymentCycleBaseline
        : undefined;
    const base = {
      id: account.id,
      accountName: account.name,
      accountStatus: account.status as CrmAccount["status"],
      supportManager1: account.supportManager1 ?? undefined,
      supportManager2: account.supportManager2 ?? undefined,
      salesManager: account.salesManagerName ?? undefined,
      dealDate: account.startDate?.slice(0, 10) || undefined,
      usersPurchased:
        typeof account.usersPurchased === "number" && Number.isFinite(account.usersPurchased)
          ? Math.max(0, Math.round(account.usersPurchased))
          : undefined,
      totalDealValue: snap.totalDealValue,
      paymentReceived: snap.paymentReceived,
      pendingAmount: snap.pendingAmount,
      nextDueInstallment: snap.nextDueInstallment,
      renewalDate: endDate,
      overdueAmount: snap.overdueAmount,
      overdueDays: snap.overdueDays,
      collectionPercent: snap.collectionPercent,
      paymentStatus: snap.paymentStatus,
      renewalAmount: snap.renewalAmount,
      paymentCycleBaseline,
      renewalCancelled: account.renewalCancelled === true,
      renewalCount: renewal.renewalCount,
      lifetimeValue: renewal.lifetimeValue,
      renewedThisYear: renewal.renewedThisYear,
      renewalYearsKnown: renewal.yearsKnown,
    };
    const lost = classifyCrmPaymentsLostOutcome(base);
    return {
      ...base,
      lostKind: lost?.kind,
      lostValue: lost?.value,
    };
  });
}

function paymentReceivedByAccount(db: ReturnType<typeof getDb>): Map<string, number> {
  const receivedByAccount = new Map<string, number>();
  const txnRows = db
    .select({
      accountId: t.paymentTransactions.accountId,
      amount: t.paymentTransactions.amount,
    })
    .from(t.paymentTransactions)
    .all();
  for (const row of txnRows) {
    receivedByAccount.set(
      row.accountId,
      roundMoney((receivedByAccount.get(row.accountId) ?? 0) + (Number(row.amount) || 0)),
    );
  }
  return receivedByAccount;
}

export function queryPaymentListItems(
  db: ReturnType<typeof getDb>,
  filters: PaymentsListFilters,
  allowedAccountIds?: Set<string> | null,
): { rows: PaymentListItem[]; total: number } {
  runPaymentsBackfillIfNeeded(db);

  const today = new Date().toISOString().slice(0, 10);
  let accounts = db.select().from(t.crmAccounts).all();

  if (allowedAccountIds) {
    accounts = accounts.filter((a) => allowedAccountIds.has(a.id));
  }

  const receivedByAccount = paymentReceivedByAccount(db);
  const yearsByAccount = renewalYearsByAccount(db);

  let items = mapAccountsToPaymentListItems(accounts, receivedByAccount, yearsByAccount, today);

  items = applyPaymentsListFilters(items, filters, today);

  const sortBy =
    filters.sortBy &&
    !((filters.status === "renewal" || filters.status === "upcoming_renewal") &&
      filters.sortBy === "nextDueDate")
      ? filters.sortBy
      : filters.status === "renewal" || filters.status === "upcoming_renewal"
        ? "renewalDate"
        : (filters.sortBy ?? "nextDueDate");
  const dir = filters.sortDir === "desc" ? -1 : 1;

  items.sort((a, b) => comparePaymentRows(a, b, sortBy, dir));

  const total = items.length;
  if (filters.unpaged) {
    return { rows: items, total };
  }
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 15));
  const start = (page - 1) * pageSize;
  items = items.slice(start, start + pageSize);

  return { rows: items, total };
}

function paymentSortValue(row: PaymentListItem, sortBy: CrmPaymentSortField): string | number | null {
  switch (sortBy) {
    case "accountName":
      return row.accountName;
    case "supportManager1":
      return row.supportManager1?.trim() || null;
    case "supportManager2":
      return row.supportManager2?.trim() || null;
    case "salesManager":
      return row.salesManager?.trim() || null;
    case "totalDealValue":
      return row.totalDealValue;
    case "renewalCount":
      return row.renewalCount;
    case "lifetimeValue":
      return row.lifetimeValue;
    case "paymentReceived":
      return row.paymentReceived;
    case "pendingAmount":
      return row.pendingAmount;
    case "nextDueDate":
      return row.nextDueInstallment?.dueDate ?? null;
    case "renewalDate":
      return row.renewalDate ?? null;
    case "overdueAmount":
      return row.overdueAmount;
    case "collectionPercent":
      return row.collectionPercent;
    case "paymentStatus":
      return row.paymentStatus;
  }
}

function comparePaymentRows(
  a: PaymentListItem,
  b: PaymentListItem,
  sortBy: CrmPaymentSortField,
  dir: 1 | -1,
) {
  const av = paymentSortValue(a, sortBy);
  const bv = paymentSortValue(b, sortBy);
  const aMissing = av == null || av === "";
  const bMissing = bv == null || bv === "";
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
  return (
    String(av).localeCompare(String(bv), undefined, { sensitivity: "base", numeric: true }) * dir
  );
}

function sumDueAmount(rows: PaymentListItem[]) {
  return roundMoney(rows.reduce((s, r) => s + (r.nextDueInstallment?.remainingAmount ?? 0), 0));
}

function countByStatusTab(rows: PaymentListItem[], filter: PaymentListFilterStatus, today: string) {
  return applyPaymentsStatusFilter(rows, filter, today).length;
}

/** Last 6 calendar months of collected amounts from payment_transactions (real ledger only). */
function buildCollectionTrend(db: ReturnType<typeof getDb>) {
  const now = new Date();
  const months: { month: string; label: string; collected: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleString("en-IN", { month: "short", year: "2-digit" });
    months.push({ month, label, collected: 0 });
  }
  const monthSet = new Set(months.map((m) => m.month));
  const txs = db
    .select({
      paidDate: t.paymentTransactions.paidDate,
      amount: t.paymentTransactions.amount,
    })
    .from(t.paymentTransactions)
    .all();
  let any = false;
  for (const tx of txs) {
    const key = (tx.paidDate ?? "").slice(0, 7);
    if (!monthSet.has(key)) continue;
    const bucket = months.find((m) => m.month === key);
    if (!bucket) continue;
    bucket.collected = roundMoney(bucket.collected + (Number(tx.amount) || 0));
    any = true;
  }
  return any ? months : [];
}

export type PaymentsAnalysis = {
  installmentCount: number;
  paidCount: number;
  partialCount: number;
  pendingCount: number;
  overdueInstallmentCount: number;
  scheduledAmount: number;
  paidOnInstallments: number;
  remainingAmount: number;
  renewalInstallmentRemaining: number;
  renewalAccountCount: number;
  renewalCollected: number;
  avgCollectionPercent: number;
  schedule: {
    month: string;
    label: string;
    dealRemaining: number;
    renewalRemaining: number;
    count: number;
  }[];
  renewalsByMonth: { month: string; label: string; count: number; dealValue: number }[];
  collectionBands: { key: string; label: string; count: number; pending: number }[];
  bySupport: { name: string; accounts: number; received: number; pending: number; rate: number }[];
  renewalPerformance: RenewalPerformance;
  largestPending: {
    id: string;
    name: string;
    pending: number;
    received: number;
    deal: number;
    percent: number;
  }[];
  largestOverdue: { id: string; name: string; overdue: number; days: number | null }[];
};

export type RenewalPerformanceAccount = {
  id: string;
  name: string;
  lastYearValue: number;
  thisYearValue: number;
};

export type RenewalPerformancePerson = {
  name: string;
  assigned: number;
  renewed: number;
  lost: number;
  /** Null when the person has no account with a deal value last financial year. */
  rate: number | null;
  lastYearSales: number;
  renewedSales: number;
  lostSales: number;
  renewedAccounts: RenewalPerformanceAccount[];
  lostAccounts: RenewalPerformanceAccount[];
};

export type RenewalPerformanceSide = {
  people: RenewalPerformancePerson[];
  assigned: number;
  renewed: number;
  lost: number;
  rate: number | null;
  lastYearSales: number;
  renewedSales: number;
  lostSales: number;
};

export type RenewalPerformance = {
  currentFyLabel: string;
  lastFyLabel: string;
  sales: RenewalPerformanceSide;
  support: RenewalPerformanceSide;
};

function renewalRate(renewed: number, lost: number): number | null {
  const eligible = renewed + lost;
  if (eligible <= 0) return null;
  return Math.round((renewed / eligible) * 1000) / 10;
}

function emptyRenewalPerson(name: string): RenewalPerformancePerson {
  return {
    name,
    assigned: 0,
    renewed: 0,
    lost: 0,
    rate: null,
    lastYearSales: 0,
    renewedSales: 0,
    lostSales: 0,
    renewedAccounts: [],
    lostAccounts: [],
  };
}

function finishRenewalPeople(people: Map<string, RenewalPerformancePerson>): RenewalPerformancePerson[] {
  return [...people.values()]
    .map((person) => ({
      ...person,
      lastYearSales: roundMoney(person.lastYearSales),
      renewedSales: roundMoney(person.renewedSales),
      lostSales: roundMoney(person.lostSales),
      rate: renewalRate(person.renewed, person.lost),
      renewedAccounts: person.renewedAccounts.sort((a, b) => b.lastYearValue - a.lastYearValue),
      lostAccounts: person.lostAccounts.sort((a, b) => b.lastYearValue - a.lastYearValue),
    }))
    .sort((a, b) => {
      const aEligible = a.renewed + a.lost;
      const bEligible = b.renewed + b.lost;
      if (aEligible === 0 && bEligible === 0) return b.assigned - a.assigned || a.name.localeCompare(b.name);
      if (aEligible === 0) return 1;
      if (bEligible === 0) return -1;
      const rateDelta = (b.rate ?? 0) - (a.rate ?? 0);
      if (rateDelta !== 0) return rateDelta;
      return b.lastYearSales - a.lastYearSales || a.name.localeCompare(b.name);
    });
}

function renewalSide(
  people: RenewalPerformancePerson[],
  accounts: {
    assigned: boolean;
    renewed: boolean;
    lost: boolean;
    lastYearValue: number;
    thisYearValue: number;
  }[],
): RenewalPerformanceSide {
  let renewed = 0;
  let lost = 0;
  let lastYearSales = 0;
  let renewedSales = 0;
  let lostSales = 0;
  for (const account of accounts) {
    if (account.renewed) {
      renewed += 1;
      lastYearSales += account.lastYearValue;
      renewedSales += account.thisYearValue;
    } else if (account.lost) {
      lost += 1;
      lastYearSales += account.lastYearValue;
      lostSales += account.lastYearValue;
    }
  }
  return {
    people,
    assigned: accounts.length,
    renewed,
    lost,
    rate: renewalRate(renewed, lost),
    lastYearSales: roundMoney(lastYearSales),
    renewedSales: roundMoney(renewedSales),
    lostSales: roundMoney(lostSales),
  };
}

function buildRenewalPerformance(
  db: ReturnType<typeof getDb>,
  rows: PaymentListItem[],
): RenewalPerformance {
  const currentFy = financialYearStartYear(new Date());
  const lastFy = currentFy - 1;
  const yearsByAccount = renewalYearsByAccount(db);
  const accounts = db
    .select({
      id: t.crmAccounts.id,
      dealSize: t.crmAccounts.dealSize,
      paymentCycleBaseline: t.crmAccounts.paymentCycleBaseline,
      startDate: t.crmAccounts.startDate,
    })
    .from(t.crmAccounts)
    .all();
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const salesPeople = new Map<string, RenewalPerformancePerson>();
  const supportPeople = new Map<string, RenewalPerformancePerson>();
  const cohort: {
    assigned: boolean;
    renewed: boolean;
    lost: boolean;
    lastYearValue: number;
    thisYearValue: number;
  }[] = [];

  function person(map: Map<string, RenewalPerformancePerson>, name: string) {
    const existing = map.get(name);
    if (existing) return existing;
    const created = emptyRenewalPerson(name);
    map.set(name, created);
    return created;
  }

  function credit(target: RenewalPerformancePerson, outcome: (typeof cohort)[number], account: RenewalPerformanceAccount) {
    target.assigned += 1;
    if (!outcome.renewed && !outcome.lost) return;
    target.lastYearSales += outcome.lastYearValue;
    if (outcome.renewed) {
      target.renewed += 1;
      target.renewedSales += outcome.thisYearValue;
      target.renewedAccounts.push(account);
    } else {
      target.lost += 1;
      target.lostSales += outcome.lastYearValue;
      target.lostAccounts.push(account);
    }
  }

  for (const row of rows) {
    const stored = accountById.get(row.id);
    const summary = summarizeAccountRenewals({
      years: yearsByAccount.get(row.id) ?? [],
      currentDeal: stored?.dealSize ?? row.totalDealValue,
      hasRenewalCycle: crmAccountHasRenewalCycle(stored?.paymentCycleBaseline),
      cycleStartDate: stored?.startDate,
    });
    const lastYear = summary.years.find((year) => year.fyStartYear === lastFy);
    const thisYear = summary.years.find((year) => year.fyStartYear === currentFy);
    const lastYearValue = lastYear && lastYear.dealValue > 0.01 ? lastYear.dealValue : 0;
    const thisYearValue = thisYear && thisYear.dealValue > 0.01 ? thisYear.dealValue : 0;
    const eligible = summary.yearsKnown && lastYearValue > 0;
    const renewed = eligible && thisYearValue > 0;
    const lost = eligible && !renewed;
    const outcome = {
      assigned: true,
      renewed,
      lost,
      lastYearValue,
      thisYearValue: renewed ? thisYearValue : 0,
    };
    cohort.push(outcome);
    const account: RenewalPerformanceAccount = {
      id: row.id,
      name: row.accountName,
      lastYearValue,
      thisYearValue: outcome.thisYearValue,
    };
    credit(person(salesPeople, row.salesManager?.trim() || "Unassigned"), outcome, account);
    const supportNames = [
      ...new Set(
        [row.supportManager1, row.supportManager2].map((name) => name?.trim()).filter((name): name is string => Boolean(name)),
      ),
    ];
    const supportBook = supportNames.length > 0 ? supportNames : ["Unassigned"];
    for (const name of supportBook) {
      credit(person(supportPeople, name), outcome, account);
    }
  }

  return {
    currentFyLabel: financialYearLabel(currentFy),
    lastFyLabel: financialYearLabel(lastFy),
    sales: renewalSide(finishRenewalPeople(salesPeople), cohort),
    support: renewalSide(finishRenewalPeople(supportPeople), cohort),
  };
}

function monthKey(ymd: string) {
  return ymd.slice(0, 7);
}

function shiftMonth(ym: string, delta: number) {
  const [year, month] = ym.split("-").map(Number);
  const date = new Date(year, (month || 1) - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(ym: string) {
  if (ym === "earlier") return "Earlier";
  if (ym === "later") return "Later";
  const [year, month] = ym.split("-").map(Number);
  return new Date(year, (month || 1) - 1, 1).toLocaleString("en-IN", {
    month: "short",
    year: "2-digit",
  });
}

function buildPaymentsAnalysis(
  db: ReturnType<typeof getDb>,
  rows: PaymentListItem[],
): PaymentsAnalysis {
  const today = new Date().toISOString().slice(0, 10);
  const windowStart = shiftMonth(today.slice(0, 7), -1);
  const windowEnd = shiftMonth(today.slice(0, 7), 8);
  const ids = new Set(rows.map((row) => row.id));
  const receivedByAccount = paymentReceivedByAccount(db);
  const accounts = db
    .select()
    .from(t.crmAccounts)
    .all()
    .filter((account) => ids.has(account.id));

  let installmentCount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let pendingCount = 0;
  let overdueInstallmentCount = 0;
  let scheduledAmount = 0;
  let paidOnInstallments = 0;
  let remainingAmount = 0;
  let renewalInstallmentRemaining = 0;
  const schedule = new Map<
    string,
    { dealRemaining: number; renewalRemaining: number; count: number }
  >();

  function addSchedule(due: string, renewal: boolean, remaining: number) {
    const key = monthKey(due);
    const bucketKey = key < windowStart ? "earlier" : key > windowEnd ? "later" : key;
    const bucket = schedule.get(bucketKey) ?? { dealRemaining: 0, renewalRemaining: 0, count: 0 };
    if (renewal) bucket.renewalRemaining = roundMoney(bucket.renewalRemaining + remaining);
    else bucket.dealRemaining = roundMoney(bucket.dealRemaining + remaining);
    bucket.count += 1;
    schedule.set(bucketKey, bucket);
  }

  for (const account of accounts) {
    const snap = buildAccountPaymentSnapshot(
      account,
      receivedByAccount.get(account.id) ?? 0,
      today,
    );
    for (const installment of snap.installments) {
      installmentCount += 1;
      scheduledAmount = roundMoney(scheduledAmount + installment.amount);
      paidOnInstallments = roundMoney(paidOnInstallments + installment.paidAmount);
      remainingAmount = roundMoney(remainingAmount + installment.remainingAmount);
      const renewal = installment.kind === "renewal";
      if (renewal) {
        renewalInstallmentRemaining = roundMoney(
          renewalInstallmentRemaining + installment.remainingAmount,
        );
      }
      if (installment.status === "paid") paidCount += 1;
      else if (installment.status === "partially_paid") partialCount += 1;
      else if (installment.status === "overdue") overdueInstallmentCount += 1;
      else pendingCount += 1;
      if (installment.remainingAmount > 0.01) {
        addSchedule(installment.dueDate, renewal, installment.remainingAmount);
      }
    }
  }

  const scheduleRows = [...schedule.entries()]
    .sort((a, b) => {
      const rank = (key: string) => (key === "earlier" ? "0000" : key === "later" ? "9999" : key);
      return rank(a[0]).localeCompare(rank(b[0]));
    })
    .map(([month, bucket]) => ({
      month,
      label: monthLabel(month),
      ...bucket,
    }));

  const renewalMonths = new Map<string, { count: number; dealValue: number }>();
  for (const row of rows) {
    if (!row.renewalDate) continue;
    const key = monthKey(row.renewalDate);
    const bucketKey = key < windowStart ? "earlier" : key > windowEnd ? "later" : key;
    const bucket = renewalMonths.get(bucketKey) ?? { count: 0, dealValue: 0 };
    bucket.count += 1;
    bucket.dealValue = roundMoney(bucket.dealValue + row.totalDealValue);
    renewalMonths.set(bucketKey, bucket);
  }
  const renewalsByMonth = [...renewalMonths.entries()]
    .sort((a, b) => {
      const rank = (key: string) => (key === "earlier" ? "0000" : key === "later" ? "9999" : key);
      return rank(a[0]).localeCompare(rank(b[0]));
    })
    .map(([month, bucket]) => ({ month, label: monthLabel(month), ...bucket }));

  const bands = [
    { key: "under_50", label: "Under 50%", test: (n: number) => n < 50 },
    { key: "50_to_90", label: "50–90%", test: (n: number) => n >= 50 && n < 90 },
    { key: "over_90", label: "90% and above", test: (n: number) => n >= 90 },
  ];
  const collectionBands = bands.map((band) => {
    const matched = rows.filter((row) => band.test(row.collectionPercent));
    return {
      key: band.key,
      label: band.label,
      count: matched.length,
      pending: roundMoney(matched.reduce((sum, row) => sum + row.pendingAmount, 0)),
    };
  });

  const support = new Map<
    string,
    { accounts: number; received: number; pending: number; deal: number }
  >();
  for (const row of rows) {
    const name = row.supportManager1?.trim() || "Unassigned";
    const bucket = support.get(name) ?? { accounts: 0, received: 0, pending: 0, deal: 0 };
    bucket.accounts += 1;
    bucket.received = roundMoney(bucket.received + row.paymentReceived);
    bucket.pending = roundMoney(bucket.pending + row.pendingAmount);
    bucket.deal = roundMoney(bucket.deal + row.totalDealValue);
    support.set(name, bucket);
  }
  const bySupport = [...support.entries()]
    .map(([name, bucket]) => ({
      name,
      accounts: bucket.accounts,
      received: bucket.received,
      pending: bucket.pending,
      rate: bucket.deal > 0 ? roundMoney((bucket.received / bucket.deal) * 100) : 0,
    }))
    .sort((a, b) => b.pending - a.pending)
    .slice(0, 6);

  const avgCollectionPercent =
    rows.length > 0
      ? roundMoney(rows.reduce((sum, row) => sum + row.collectionPercent, 0) / rows.length)
      : 0;

  return {
    installmentCount,
    paidCount,
    partialCount,
    pendingCount,
    overdueInstallmentCount,
    scheduledAmount,
    paidOnInstallments,
    remainingAmount,
    renewalInstallmentRemaining,
    renewalAccountCount: rows.filter((row) => Boolean(row.renewalDate)).length,
    renewalCollected: roundMoney(rows.reduce((sum, row) => sum + row.renewalAmount, 0)),
    avgCollectionPercent,
    schedule: scheduleRows,
    renewalsByMonth,
    collectionBands,
    bySupport,
    renewalPerformance: buildRenewalPerformance(db, rows),
    largestPending: [...rows]
      .sort((a, b) => b.pendingAmount - a.pendingAmount)
      .slice(0, 6)
      .filter((row) => row.pendingAmount > 0.01)
      .map((row) => ({
        id: row.id,
        name: row.accountName,
        pending: row.pendingAmount,
        received: row.paymentReceived,
        deal: row.totalDealValue,
        percent: row.collectionPercent,
      })),
    largestOverdue: [...rows]
      .filter((row) => row.overdueAmount > 0.01)
      .sort((a, b) => b.overdueAmount - a.overdueAmount)
      .slice(0, 6)
      .map((row) => ({
        id: row.id,
        name: row.accountName,
        overdue: row.overdueAmount,
        days: row.overdueDays,
      })),
  };
}

export function summarizePaymentList(
  db: ReturnType<typeof getDb>,
  filters: PaymentsListFilters,
  allowedAccountIds?: Set<string> | null,
) {
  const today = new Date().toISOString().slice(0, 10);
  const { rows: tableRows } = queryPaymentListItems(
    db,
    { ...filters, unpaged: true },
    allowedAccountIds,
  );

  // Tab counts: same toolbar filters, but ignore active status tab.
  runPaymentsBackfillIfNeeded(db);
  let countAccounts = db.select().from(t.crmAccounts).all();
  if (allowedAccountIds) {
    countAccounts = countAccounts.filter((a) => allowedAccountIds.has(a.id));
  }
  const countScope = applyPaymentsToolbarFilters(
    mapAccountsToPaymentListItems(
      countAccounts,
      paymentReceivedByAccount(db),
      renewalYearsByAccount(db),
      today,
    ),
    filters,
  );

  const totalContractValue = roundMoney(tableRows.reduce((s, r) => s + r.totalDealValue, 0));
  const totalReceived = roundMoney(tableRows.reduce((s, r) => s + r.paymentReceived, 0));
  const totalPending = roundMoney(tableRows.reduce((s, r) => s + r.pendingAmount, 0));
  const overdueRows = applyPaymentsStatusFilter(tableRows, "overdue", today);
  const totalOverdueAmount = roundMoney(overdueRows.reduce((s, r) => s + r.overdueAmount, 0));
  const overdueAccountCount = overdueRows.length;
  const dueThisWeekRows = applyPaymentsStatusFilter(tableRows, "due_this_week", today);
  const dueThisMonthRows = applyPaymentsStatusFilter(tableRows, "due_this_month", today);
  const dueIn45Rows = applyPaymentsStatusFilter(tableRows, "due_in_45_days", today);
  const dueThisWeekAmount = sumDueAmount(dueThisWeekRows);
  const dueThisWeekCount = dueThisWeekRows.length;
  const dueThisMonthAmount = sumDueAmount(dueThisMonthRows);
  const dueThisMonthCount = dueThisMonthRows.length;
  const dueIn45DaysAmount = sumDueAmount(dueIn45Rows);
  const dueIn45DaysCount = dueIn45Rows.length;
  const collectionRatePercent =
    totalContractValue > 0 ? roundMoney((totalReceived / totalContractValue) * 100) : 0;

  const suspendedRows = countScope.filter((row) =>
    isSuspendedCrmAccountForPayments(row.accountStatus),
  );
  const suspendAndCloseRows = countScope.filter((row) => row.accountStatus === "suspend_and_close");
  const inactiveRows = countScope.filter((row) =>
    isLegacyInactiveCrmAccountForPayments(row.accountStatus),
  );
  const salesLostRows = suspendAndCloseRows.filter(
    (row) => classifyCrmPaymentsLostOutcome(row)?.kind === "sales_lost",
  );
  const customerLostRows = suspendAndCloseRows.filter(
    (row) => classifyCrmPaymentsLostOutcome(row)?.kind === "customer_lost",
  );
  const salesLostAmount = roundMoney(salesLostRows.reduce((s, r) => s + (r.lostValue ?? 0), 0));
  const customerLostAmount = roundMoney(
    customerLostRows.reduce((s, r) => s + (r.lostValue ?? 0), 0),
  );
  const suspendedDealValue = roundMoney(suspendedRows.reduce((s, r) => s + r.totalDealValue, 0));
  const salesLostDealValue = roundMoney(salesLostRows.reduce((s, r) => s + r.totalDealValue, 0));
  const salesLostPaidAmount = roundMoney(salesLostRows.reduce((s, r) => s + r.paymentReceived, 0));
  const customerLostDealValue = roundMoney(
    customerLostRows.reduce((s, r) => s + r.totalDealValue, 0),
  );
  const customerLostPaidAmount = roundMoney(
    customerLostRows.reduce((s, r) => s + r.paymentReceived, 0),
  );

  const statusCounts = {
    all: countByStatusTab(countScope, "all", today),
    overdue: countByStatusTab(countScope, "overdue", today),
    due_this_week: countByStatusTab(countScope, "due_this_week", today),
    due_this_month: countByStatusTab(countScope, "due_this_month", today),
    due_in_45_days: countByStatusTab(countScope, "due_in_45_days", today),
    due_in_90_days: countByStatusTab(countScope, "due_in_90_days", today),
    upcoming_renewal: countByStatusTab(countScope, "upcoming_renewal", today),
    upcoming: countByStatusTab(countScope, "upcoming", today),
    fully_paid: countByStatusTab(countScope, "fully_paid", today),
    not_started: countByStatusTab(countScope, "not_started", today),
    lost: countByStatusTab(countScope, "lost", today),
    renewal: countByStatusTab(countScope, "renewal", today),
    suspended: countByStatusTab(countScope, "suspended", today),
    suspend_and_close: countByStatusTab(countScope, "suspend_and_close", today),
    inactive: countByStatusTab(countScope, "inactive", today),
  };

  return {
    totalContractValue,
    totalReceived,
    totalPending,
    totalOverdueAmount,
    overdueAccountCount,
    dueThisWeekAmount,
    dueThisWeekCount,
    dueThisMonthAmount,
    dueThisMonthCount,
    dueIn45DaysAmount,
    dueIn45DaysCount,
    collectionRatePercent,
    accountCount: statusCounts.all,
    suspendedCount: suspendedRows.length,
    suspendedDealValue,
    suspendAndCloseCount: suspendAndCloseRows.length,
    inactiveCount: inactiveRows.length,
    salesLostCount: salesLostRows.length,
    salesLostAmount,
    salesLostDealValue,
    salesLostPaidAmount,
    customerLostCount: customerLostRows.length,
    customerLostAmount,
    customerLostDealValue,
    customerLostPaidAmount,
    collectionTrend: buildCollectionTrend(db),
    statusCounts,
    analysis: buildPaymentsAnalysis(db, tableRows),
  };
}

export function listAccountInstallmentsWithStatus(db: ReturnType<typeof getDb>, accountId: string) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) return null;
  const received = getAccountPaymentReceived(db, accountId);
  const snap = buildAccountPaymentSnapshot(account, received);
  return snap.installments;
}

function persistAccountInstallments(
  db: ReturnType<typeof getDb>,
  accountId: string,
  installments: CrmAccountInstallment[],
) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) throw new Error("CRM account not found");
  db.update(t.crmAccounts)
    .set({
      installmentsJson: serializeInstallments(installments),
      installmentCount: originalInstallments(installments).length || null,
      updatedAt: nowIso(),
    })
    .where(eq(t.crmAccounts.id, accountId))
    .run();
  syncAccountPaymentTotals(db, accountId);
  return listAccountInstallmentsWithStatus(db, accountId) ?? [];
}

export function addAccountRenewalInstallment(
  db: ReturnType<typeof getDb>,
  accountId: string,
  input: { amount: number; dueDate: string },
) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) throw new Error("CRM account not found");
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("Installment amount must be greater than zero");
  const dueDate = input.dueDate.slice(0, 10);
  if (!dueDate) throw new Error("Due date is required");
  if (!crmAccountHasRenewalCycle(account.paymentCycleBaseline)) {
    throw new Error("Renew this account from Payments before adding a renewal installment.");
  }
  const existing = parseInstallmentsJson(account.installmentsJson);
  return persistAccountInstallments(db, accountId, [
    ...existing,
    { id: newId(), amount, dueDate, kind: "renewal" },
  ]);
}

export function updateAccountInstallment(
  db: ReturnType<typeof getDb>,
  accountId: string,
  input: { installmentId: string; amount: number; dueDate: string },
) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) throw new Error("CRM account not found");
  const existing = parseInstallmentsJson(account.installmentsJson);
  const idx = existing.findIndex((row) => row.id === input.installmentId);
  if (idx < 0) throw new Error("Installment not found");
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("Installment amount must be greater than zero");
  const dueDate = input.dueDate.slice(0, 10);
  if (!dueDate) throw new Error("Due date is required");
  const next = [...existing];
  next[idx] = { ...next[idx], amount, dueDate };
  return persistAccountInstallments(db, accountId, next);
}

export function deleteAccountInstallment(
  db: ReturnType<typeof getDb>,
  accountId: string,
  installmentId: string,
) {
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!account) throw new Error("CRM account not found");
  const existing = parseInstallmentsJson(account.installmentsJson);
  const target = existing.find((row) => row.id === installmentId);
  if (!target) throw new Error("Installment not found");
  return persistAccountInstallments(
    db,
    accountId,
    existing.filter((row) => row.id !== installmentId),
  );
}

export function listAccountPaymentTransactions(
  db: ReturnType<typeof getDb>,
  accountId: string,
): PaymentTransactionRow[] {
  syncAccountRenewalYearPayments(db, accountId);
  const account = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  const dealValue = roundMoney(Number(account?.dealSize) || 0);
  const rows = db
    .select()
    .from(t.paymentTransactions)
    .where(eq(t.paymentTransactions.accountId, accountId))
    .orderBy(sql`${t.paymentTransactions.paidDate} DESC, ${t.paymentTransactions.createdAt} DESC`)
    .all()
    .map(mapTransactionRow);

  const classification = classifyPaymentTransactionRenewal(rows, dealValue);
  return rows.map((row) => {
    const parts = classification.get(row.id);
    const renewalAmount = parts?.renewalAmount ?? 0;
    return {
      ...row,
      dealAmount: parts?.dealAmount ?? row.amount,
      renewalAmount,
      isRenewal: renewalAmount > 0.01,
    };
  });
}

function publicRemarkImageUrl(storageKey: string) {
  return `/api/crm-payment-remark-files/${encodeURIComponent(storageKey).replace(/%2F/g, "/")}`;
}

function mapRemarkRow(row: typeof t.paymentRemarks.$inferSelect): PaymentRemark {
  const image =
    row.imageStorageKey && row.imageFileName && row.imageMimeType
      ? {
          fileName: row.imageFileName,
          mimeType: row.imageMimeType,
          sizeBytes: row.imageSizeBytes ?? 0,
          storageKey: row.imageStorageKey,
          url: publicRemarkImageUrl(row.imageStorageKey),
        }
      : undefined;

  return {
    id: row.id,
    accountId: row.accountId,
    body: row.body,
    image,
    createdByUserId: row.createdByUserId ?? undefined,
    createdByName: row.createdByName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listAccountPaymentRemarks(
  db: ReturnType<typeof getDb>,
  accountId: string,
): PaymentRemark[] {
  return db
    .select()
    .from(t.paymentRemarks)
    .where(eq(t.paymentRemarks.accountId, accountId))
    .orderBy(desc(t.paymentRemarks.createdAt))
    .all()
    .map(mapRemarkRow);
}

export function insertPaymentRemark(
  db: ReturnType<typeof getDb>,
  input: {
    accountId: string;
    body: string;
    createdByUserId?: string;
    createdByName: string;
    image?: {
      fileName: string;
      mimeType: string;
      dataBase64: string;
    };
  },
): PaymentRemark {
  const body = input.body.trim();
  if (!body) throw new Error("Remark cannot be empty");

  const account = db
    .select({ id: t.crmAccounts.id })
    .from(t.crmAccounts)
    .where(eq(t.crmAccounts.id, input.accountId))
    .get();
  if (!account) throw new Error("CRM account not found");

  const id = newId();
  const now = nowIso();
  let imageFileName: string | null = null;
  let imageMimeType: string | null = null;
  let imageSizeBytes: number | null = null;
  let imageStorageKey: string | null = null;

  if (input.image) {
    const buffer = decodePaymentRemarkImagePayload(input.image.dataBase64);
    const saved = savePaymentRemarkImage({
      accountId: input.accountId,
      remarkId: id,
      fileName: input.image.fileName,
      mimeType: input.image.mimeType,
      buffer,
    });
    imageFileName = input.image.fileName.trim();
    imageMimeType = input.image.mimeType.trim();
    imageSizeBytes = buffer.length;
    imageStorageKey = saved.storageKey;
  }

  db.insert(t.paymentRemarks)
    .values({
      id,
      accountId: input.accountId,
      body,
      imageFileName,
      imageMimeType,
      imageSizeBytes,
      imageStorageKey,
      createdByUserId: input.createdByUserId ?? null,
      createdByName: input.createdByName.trim() || "Unknown",
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const row = db.select().from(t.paymentRemarks).where(eq(t.paymentRemarks.id, id)).get();
  if (!row) throw new Error("Failed to save payment remark");
  return mapRemarkRow(row);
}

export function deletePaymentRemark(db: ReturnType<typeof getDb>, remarkId: string) {
  const existing = db
    .select()
    .from(t.paymentRemarks)
    .where(eq(t.paymentRemarks.id, remarkId))
    .get();
  if (!existing) return false;
  db.delete(t.paymentRemarks).where(eq(t.paymentRemarks.id, remarkId)).run();
  if (existing.imageStorageKey) {
    deletePaymentRemarkImageFromDisk(existing.imageStorageKey);
  }
  return true;
}
