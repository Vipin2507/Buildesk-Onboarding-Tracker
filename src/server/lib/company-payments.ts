import { and, asc, desc, eq, isNull } from "drizzle-orm";

import { splitCompanyAmountAcrossProjects } from "@/lib/erp-company-payment-split";
import {
  combineErpPaymentsSheetRows,
  ERP_PAYMENTS_SHEET_INSTALLMENT_NOTE,
  projectSharesForDeal,
  type ErpPaymentsSheetRawRow,
} from "@/lib/erp-payments-sheet-import";
import type {
  CompanyPaymentHistoryEntry,
  CompanyPaymentStatus,
} from "@/types/company";
import type { Company } from "@/types";
import type {
  CompanyPaymentInstallment,
  CompanyPaymentInstallmentStatus,
  CompanyPaymentMethod,
  CompanyPaymentTransaction,
  CompanyPaymentsSnapshot,
  ErpCompanyPaymentListItem,
  ErpCompanyPaymentsSummary,
  ErpProjectPaymentListItem,
  ProjectPaymentsSnapshot,
} from "@/types/company-payment";
import { loadCompanies } from "@/server/api/mappers";
import { ApiError, newId, nowIso } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";

function num(value: string | number | null | undefined): number {
  if (value == null || value === "") return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function mapTransaction(row: typeof t.companyPaymentTransactions.$inferSelect): CompanyPaymentTransaction {
  return {
    id: row.id,
    companyId: row.companyId,
    projectId: row.projectId ?? undefined,
    allocationGroupId: row.allocationGroupId ?? undefined,
    amount: row.amount,
    paidDate: row.paidDate,
    note: row.note ?? undefined,
    method: (row.method as CompanyPaymentMethod | undefined) ?? undefined,
    createdBy: row.createdBy ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapInstallment(row: typeof t.companyPaymentInstallments.$inferSelect): CompanyPaymentInstallment {
  return {
    id: row.id,
    companyId: row.companyId,
    projectId: row.projectId ?? undefined,
    allocationGroupId: row.allocationGroupId ?? undefined,
    sequence: row.sequence,
    label: row.label ?? undefined,
    amount: row.amount,
    dueDate: row.dueDate,
    status: (row.status as CompanyPaymentInstallmentStatus) || "pending",
    notes: row.notes ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Keep the original account start. A later renewal-period start must not replace it. */
function earlierStartDate(existing: string | null | undefined, incoming: string | null | undefined) {
  const current = existing?.slice(0, 10) || "";
  const next = incoming?.slice(0, 10) || "";
  if (!next) return current || null;
  if (!current) return next;
  return next < current ? next : current;
}

function requireCompany(companyId: string) {
  const db = getDb();
  const row = db.select().from(t.companies).where(eq(t.companies.id, companyId)).get();
  if (!row) throw new ApiError(404, "Company not found");
  return row;
}

function requireProject(projectId: string) {
  const db = getDb();
  const row = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get();
  if (!row) throw new ApiError(404, "Project not found");
  return row;
}

function companyProjects(companyId: string) {
  return getDb()
    .select()
    .from(t.projects)
    .where(eq(t.projects.companyId, companyId))
    .orderBy(asc(t.projects.name))
    .all();
}

/** Existing company-only ledger rows move onto the project when the company has exactly one. */
function attachLegacyPaymentsToSoleProject(companyId: string) {
  const projects = companyProjects(companyId);
  if (projects.length !== 1) return;
  const projectId = projects[0].id;
  const db = getDb();
  const now = nowIso();
  db.update(t.companyPaymentTransactions)
    .set({ projectId, updatedAt: now })
    .where(
      and(
        eq(t.companyPaymentTransactions.companyId, companyId),
        isNull(t.companyPaymentTransactions.projectId),
      ),
    )
    .run();
  db.update(t.companyPaymentInstallments)
    .set({ projectId, updatedAt: now })
    .where(
      and(
        eq(t.companyPaymentInstallments.companyId, companyId),
        isNull(t.companyPaymentInstallments.projectId),
      ),
    )
    .run();
}

function projectDealSize(
  project: typeof t.projects.$inferSelect,
  company: typeof t.companies.$inferSelect,
  projectCount: number,
) {
  if (project.dealSize != null) return num(project.dealSize);
  if (projectCount === 1) return dealSizeFromCompany(company);
  return num(project.agreementValue);
}

function dealSizeFromCompany(row: typeof t.companies.$inferSelect): number {
  return (
    num(row.dealSize) ||
    num(row.totalCost) ||
    num(row.amountWithGst) ||
    num(row.taxableAmount) ||
    0
  );
}

function derivePaymentStatus(received: number, dealSize: number): CompanyPaymentStatus {
  if (dealSize <= 0 && received <= 0) return "NA";
  if (received <= 0) return "Pending";
  if (dealSize > 0 && received >= dealSize) return "Fully paid";
  return "Partially paid";
}

function syncProjectPaymentRollups(projectId: string) {
  const db = getDb();
  const project = requireProject(projectId);
  const company = requireCompany(project.companyId);
  const projects = companyProjects(project.companyId);
  const txs = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.projectId, projectId))
    .all();
  const dealSize = projectDealSize(project, company, projects.length);
  const ledgerReceived = txs.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const storedStatus = (project.paymentStatus as CompanyPaymentStatus | null) ?? null;
  const received =
    txs.length > 0
      ? ledgerReceived
      : storedStatus === "Fully paid"
        ? dealSize
        : num(project.paymentReceived);
  const pending = Math.max(0, dealSize - received);
  const status =
    txs.length === 0 && storedStatus
      ? storedStatus
      : derivePaymentStatus(received, dealSize);
  db.update(t.projects)
    .set({
      paymentReceived: received,
      pendingAmount: pending,
      paymentStatus: status,
      updatedAt: nowIso(),
    })
    .where(eq(t.projects.id, projectId))
    .run();
  return { received, pending, status, dealSize };
}

function syncCompanyPaymentRollups(companyId: string) {
  const db = getDb();
  attachLegacyPaymentsToSoleProject(companyId);
  const company = requireCompany(companyId);
  const projects = companyProjects(companyId);
  for (const project of projects) syncProjectPaymentRollups(project.id);
  const freshProjects = companyProjects(companyId);

  const txs = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.companyId, companyId))
    .all();
  const dealSize =
    freshProjects.length > 0
      ? freshProjects.reduce(
          (sum, project) => sum + projectDealSize(project, company, freshProjects.length),
          0,
        )
      : dealSizeFromCompany(company);
  const ledgerReceived = txs.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const received =
    txs.length > 0 || freshProjects.length === 0
      ? ledgerReceived
      : freshProjects.reduce((sum, project) => sum + num(project.paymentReceived), 0);
  const pending = Math.max(0, dealSize - received);
  const projectStatuses = freshProjects.map((project) => project.paymentStatus);
  const status =
    txs.length === 0 && freshProjects.length > 0
      ? projectStatuses.every((value) => value === "Fully paid")
        ? "Fully paid"
        : projectStatuses.some(
              (value) => value === "Partially paid" || value === "Part payment subscription",
            )
          ? "Partially paid"
          : projectStatuses.every((value) => value === "NA")
            ? "NA"
            : derivePaymentStatus(received, dealSize)
      : derivePaymentStatus(received, dealSize);
  const now = nowIso();

  db.update(t.companies)
    .set({
      paymentReceived: String(received),
      pendingAmount: String(pending),
      paymentStatus: status,
      updatedAt: now,
    })
    .where(eq(t.companies.id, companyId))
    .run();

  return { received, pending, status, dealSize };
}

function migrateLegacyPaymentHistory(companyId: string) {
  const db = getDb();
  const existing = db
    .select({ id: t.companyPaymentTransactions.id })
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.companyId, companyId))
    .all();
  if (existing.length > 0) return;

  const company = requireCompany(companyId);
  if (!company.paymentHistoryJson) return;

  let history: CompanyPaymentHistoryEntry[] = [];
  try {
    const parsed = JSON.parse(company.paymentHistoryJson) as unknown;
    if (Array.isArray(parsed)) history = parsed as CompanyPaymentHistoryEntry[];
  } catch {
    return;
  }
  if (history.length === 0) return;

  const now = nowIso();
  for (const entry of history) {
    const amount = Number(entry.amount) || 0;
    if (amount <= 0) continue;
    db.insert(t.companyPaymentTransactions)
      .values({
        id: entry.id || newId(),
        companyId,
        amount,
        paidDate: (entry.date || now).slice(0, 10),
        note: entry.note ?? null,
        method: entry.method ?? null,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
}

function seedInstallmentsFromCompanyScalars(companyId: string) {
  const db = getDb();
  const existing = db
    .select({ id: t.companyPaymentInstallments.id })
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, companyId))
    .all();
  if (existing.length > 0) return;

  const company = requireCompany(companyId);
  const count = company.installmentCount ?? 0;
  const amount = num(company.installmentAmount);
  const dueDate = company.installmentDueDate?.slice(0, 10);
  if (count <= 0 || amount <= 0 || !dueDate) return;

  const now = nowIso();
  for (let i = 0; i < count; i += 1) {
    const due = new Date(`${dueDate}T00:00:00`);
    if (Number.isNaN(due.getTime())) break;
    due.setMonth(due.getMonth() + i);
    db.insert(t.companyPaymentInstallments)
      .values({
        id: newId(),
        companyId,
        sequence: i + 1,
        label: `Installment ${i + 1}`,
        amount,
        dueDate: due.toISOString().slice(0, 10),
        status: "pending",
        notes: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
}

export function listCompanyPaymentTransactions(companyId: string): CompanyPaymentTransaction[] {
  migrateLegacyPaymentHistory(companyId);
  const db = getDb();
  return db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.companyId, companyId))
    .orderBy(desc(t.companyPaymentTransactions.paidDate), desc(t.companyPaymentTransactions.createdAt))
    .all()
    .map(mapTransaction);
}

export function listCompanyPaymentInstallments(companyId: string): CompanyPaymentInstallment[] {
  seedInstallmentsFromCompanyScalars(companyId);
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const rows = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, companyId))
    .orderBy(asc(t.companyPaymentInstallments.sequence), asc(t.companyPaymentInstallments.dueDate))
    .all();

  // Mark pending past-due as overdue for display (persist lightly).
  for (const row of rows) {
    if (row.status === "pending" && row.dueDate < today) {
      db.update(t.companyPaymentInstallments)
        .set({ status: "overdue", updatedAt: nowIso() })
        .where(eq(t.companyPaymentInstallments.id, row.id))
        .run();
      row.status = "overdue";
    }
  }

  return rows.map(mapInstallment);
}

function listProjectPaymentRows(companyId: string): ErpProjectPaymentListItem[] {
  const company = requireCompany(companyId);
  attachLegacyPaymentsToSoleProject(companyId);
  const projects = companyProjects(companyId);
  const db = getDb();
  const txs = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.companyId, companyId))
    .all();
  const installments = listCompanyPaymentInstallments(companyId);
  attachLegacyPaymentsToSoleProject(companyId);

  return projects.map((project) => {
    const rollups = syncProjectPaymentRollups(project.id);
    const projectTx = txs.filter((row) => row.projectId === project.id);
    const projectInstallments = installments.filter((row) => row.projectId === project.id);
    const companyInstallments = installments.filter((row) => !row.projectId);
    const dueSource =
      projectInstallments.length > 0
        ? projectInstallments
        : companyInstallments.map((row) => ({
            ...row,
            amount: projects.length > 0 ? row.amount / projects.length : row.amount,
          }));
    const due = computeInstallmentDueInfo(dueSource);
    const collectionPercent =
      rollups.dealSize > 0 ? Math.min(100, Math.round((rollups.received / rollups.dealSize) * 100)) : 0;
    return {
      projectId: project.id,
      projectName: project.name,
      companyId,
      companyName: company.name,
      status: project.status,
      city: project.city || company.city,
      dealSize: rollups.dealSize,
      paymentReceived: rollups.received,
      pendingAmount: rollups.pending,
      paymentStatus: rollups.status,
      nextDueDate: due.nextDueDate,
      nextDueAmount: due.nextDueAmount,
      overdueAmount: due.overdueAmount,
      overdueInstallmentCount: due.overdueInstallmentCount,
      dueBucket: due.dueBucket,
      transactionCount: projectTx.length,
      collectionPercent,
    };
  });
}

export function getCompanyPaymentsSnapshot(companyId: string): CompanyPaymentsSnapshot {
  const company = requireCompany(companyId);
  attachLegacyPaymentsToSoleProject(companyId);
  listCompanyPaymentTransactions(companyId);
  listCompanyPaymentInstallments(companyId);
  attachLegacyPaymentsToSoleProject(companyId);
  const transactions = listCompanyPaymentTransactions(companyId);
  const installments = listCompanyPaymentInstallments(companyId);
  const rollups = syncCompanyPaymentRollups(companyId);
  const projects = listProjectPaymentRows(companyId);

  return {
    companyId,
    companyName: company.name,
    dealSize: rollups.dealSize,
    paymentReceived: rollups.received,
    pendingAmount: rollups.pending,
    paymentStatus: rollups.status,
    installmentCount: installments.length,
    transactions,
    installments,
    projects,
    unassignedTransactionCount: transactions.filter((tx) => !tx.projectId).length,
    unassignedInstallmentCount: installments.filter((row) => !row.projectId).length,
  };
}

export function getProjectPaymentsSnapshot(projectId: string): ProjectPaymentsSnapshot {
  const project = requireProject(projectId);
  const company = requireCompany(project.companyId);
  attachLegacyPaymentsToSoleProject(project.companyId);
  listCompanyPaymentInstallments(project.companyId);
  attachLegacyPaymentsToSoleProject(project.companyId);
  const rollups = syncProjectPaymentRollups(projectId);
  syncCompanyPaymentRollups(project.companyId);
  const transactions = listCompanyPaymentTransactions(project.companyId).filter(
    (tx) => tx.projectId === projectId,
  );
  const companyInstallments = listCompanyPaymentInstallments(project.companyId);
  const projectInstallments = companyInstallments.filter((row) => row.projectId === projectId);
  const installments =
    projectInstallments.length > 0
      ? projectInstallments
      : companyInstallments.filter((row) => !row.projectId);
  return {
    projectId,
    projectName: project.name,
    companyId: project.companyId,
    companyName: company.name,
    dealSize: rollups.dealSize,
    paymentReceived: rollups.received,
    pendingAmount: rollups.pending,
    paymentStatus: rollups.status,
    installmentCount: installments.length,
    transactions,
    installments,
  };
}

export type ErpPaymentsSheetApplyRow = {
  companyId: string;
  projectId?: string;
  applyToAllProjects?: boolean;
  dealValue?: number | null;
  dealValueWithGst?: number | null;
  paidAmount?: number | null;
  pendingAmount?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  dueDates?: string[];
  dueAmounts?: number[];
  renewalOrNew?: string;
  remarks?: string;
  sheetKind?: "legacy" | "detailed";
  sheetHasProjectRows?: boolean;
  nextDueAmount?: number | null;
  paymentComplete?: boolean;
};

function sheetRowsForCompany(rows: ErpPaymentsSheetApplyRow[]): ErpPaymentsSheetRawRow[] {
  return rows.map((row, index) => ({
    rowNumber: index + 1,
    client: "",
    projectName: null,
    renewalOrNew: row.renewalOrNew ?? "",
    startDate: row.startDate ?? null,
    endDate: row.endDate ?? null,
    dealValue: row.dealValue ?? null,
    dealValueWithGst: row.dealValueWithGst ?? null,
    paidAmount: row.paidAmount ?? null,
    pendingAmount: row.pendingAmount ?? null,
    dueDates: row.dueDates ?? [],
    dueAmounts: row.dueAmounts ?? [],
    nextDueAmount: row.nextDueAmount ?? null,
    remarks: row.remarks ?? "",
    parseErrors: [],
    sheetKind: row.sheetKind ?? "legacy",
    cycle: "unknown",
    fyPreviousReceived: null,
    fyCurrentReceived: null,
    paymentComplete: Boolean(row.paymentComplete),
    subscription: "",
  }));
}

function installmentAmountAt(amount: number | number[], index: number) {
  if (Array.isArray(amount)) return amount[index] ?? amount[0] ?? 0;
  return amount;
}

function replaceSheetInstallments(
  companyId: string,
  dueDates: string[],
  amount: number | number[],
  pendingAmount: number,
  multiYear: boolean,
  projectId?: string | null,
) {
  const db = getDb();
  const now = nowIso();
  const today = todayDateIso();
  const existing = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, companyId))
    .all();
  for (const row of existing) {
    if (row.notes !== ERP_PAYMENTS_SHEET_INSTALLMENT_NOTE) continue;
    if (projectId) {
      if (row.projectId !== projectId) continue;
    }
    db.delete(t.companyPaymentInstallments).where(eq(t.companyPaymentInstallments.id, row.id)).run();
  }
  const dates = dueDates.length > 0 ? dueDates : [];
  dates.forEach((dueDate, index) => {
    const paid = pendingAmount <= 0;
    db.insert(t.companyPaymentInstallments)
      .values({
        id: newId(),
        companyId,
        projectId: projectId ?? null,
        sequence: index + 1,
        label: paid ? "Renewal" : multiYear ? `Year ${index + 1} payment` : "Installment",
        amount: paid ? 0 : installmentAmountAt(amount, index),
        dueDate: dueDate.slice(0, 10),
        status: paid ? "paid" : dueDate < today ? "overdue" : "pending",
        notes: ERP_PAYMENTS_SHEET_INSTALLMENT_NOTE,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });
  if (!projectId) {
    db.update(t.companies)
      .set({
        installmentCount: dates.length,
        installmentAmount:
          dates.length > 0
            ? String(
                installmentAmountAt(
                  amount,
                  (() => {
                    const nextIndex = dates.findIndex((date) => date >= today);
                    return nextIndex >= 0 ? nextIndex : dates.length - 1;
                  })(),
                ),
              )
            : null,
        installmentDueDate:
          dates.find((date) => date >= today) ?? dates.at(-1) ?? null,
        updatedAt: now,
      })
      .where(eq(t.companies.id, companyId))
      .run();
  }
}

function projectLedgerCount(projectId: string) {
  return getDb()
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.projectId, projectId))
    .all().length;
}

function applyDetailedProjectPayment(
  project: typeof t.projects.$inferSelect,
  row: ErpPaymentsSheetApplyRow,
  now: string,
) {
  const db = getDb();
  const deal = row.dealValueWithGst ?? row.dealValue ?? 0;
  const paid = row.paidAmount ?? 0;
  const pending = row.pendingAmount ?? Math.max(0, deal - paid);
  const ledgerCount = projectLedgerCount(project.id);
  db.update(t.projects)
    .set({
      dealSize: deal,
      startDate: earlierStartDate(project.startDate, row.startDate),
      paymentReceived: ledgerCount > 0 ? project.paymentReceived : paid,
      pendingAmount: ledgerCount > 0 ? project.pendingAmount : pending,
      paymentStatus: ledgerCount > 0 ? project.paymentStatus : derivePaymentStatus(paid, deal),
      updatedAt: now,
    })
    .where(eq(t.projects.id, project.id))
    .run();
  const dueDates = row.dueDates ?? [];
  const installmentAmount =
    row.paymentComplete || pending <= 0
      ? 0
      : row.dueAmounts && row.dueAmounts.length > 0
        ? row.dueAmounts
        : (row.nextDueAmount ?? pending);
  replaceSheetInstallments(
    project.companyId,
    dueDates,
    installmentAmount,
    pending,
    false,
    project.id,
  );
}

function applyDetailedErpPaymentsSheet(
  companyId: string,
  companyRows: ErpPaymentsSheetApplyRow[],
) {
  const db = getDb();
  const company = requireCompany(companyId);
  const now = nowIso();
  const projects = companyProjects(company.id);
  const projectRows = companyRows.filter((row) => row.projectId);
  const sheetHasProjectRows =
    projectRows.length > 0 || companyRows.some((row) => row.sheetHasProjectRows);
  let updatedProjects = 0;

  if (sheetHasProjectRows) {
    if (projectRows.length === 0) return 0;
    const existing = db
      .select()
      .from(t.companyPaymentInstallments)
      .where(eq(t.companyPaymentInstallments.companyId, company.id))
      .all();
    for (const row of existing) {
      if (row.notes === ERP_PAYMENTS_SHEET_INSTALLMENT_NOTE && !row.projectId) {
        db.delete(t.companyPaymentInstallments).where(eq(t.companyPaymentInstallments.id, row.id)).run();
      }
    }
    for (const row of projectRows) {
      const project = projects.find((item) => item.id === row.projectId);
      if (!project) continue;
      applyDetailedProjectPayment(project, row, now);
      updatedProjects += 1;
    }
  } else {
    const combined = combineErpPaymentsSheetRows(sheetRowsForCompany(companyRows));
    const shares = projectSharesForDeal(combined, projects.length);
    const ledgerCount = db
      .select()
      .from(t.companyPaymentTransactions)
      .where(eq(t.companyPaymentTransactions.companyId, company.id))
      .all().length;
    projects.forEach((project, index) => {
      const deal = shares.deal[index] ?? 0;
      const paid = shares.paid[index] ?? 0;
      const pending = shares.pending[index] ?? Math.max(0, deal - paid);
      db.update(t.projects)
        .set({
          dealSize: deal,
          startDate: earlierStartDate(project.startDate, combined.startDate),
          paymentReceived: ledgerCount > 0 ? project.paymentReceived : paid,
          pendingAmount: ledgerCount > 0 ? project.pendingAmount : pending,
          paymentStatus: ledgerCount > 0 ? project.paymentStatus : derivePaymentStatus(paid, deal),
          updatedAt: now,
        })
        .where(eq(t.projects.id, project.id))
        .run();
      updatedProjects += 1;
    });
    const source = companyRows[0];
    replaceSheetInstallments(
      company.id,
      combined.dueDates,
      source?.paymentComplete
        ? 0
        : source?.dueAmounts && source.dueAmounts.length > 0
          ? source.dueAmounts
          : (source?.nextDueAmount ?? combined.annualPendingAmount),
      combined.annualPendingAmount,
      false,
    );
  }

  const renewalDates = companyRows
    .filter((row) => row.paymentComplete)
    .flatMap((row) => row.dueDates ?? [])
    .sort();
  const startDates = companyRows.map((row) => row.startDate).filter((value): value is string => Boolean(value));
  const companySet: Record<string, unknown> = { updatedAt: now };
  if (startDates[0]) companySet.startDate = earlierStartDate(company.startDate, startDates.sort()[0]);
  if (renewalDates[0]) {
    companySet.endDate = renewalDates.at(-1);
    companySet.planExpiry = renewalDates.at(-1);
  }
  const canceled = companyRows.some((row) => /cancel/i.test(row.remarks ?? ""));
  if (canceled) companySet.commercialStatus = "Canceled";
  const openDue = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, company.id))
    .all()
    .filter((row) => row.status !== "paid" && row.status !== "waived")
    .map((row) => row.dueDate.slice(0, 10))
    .sort();
  if (openDue[0]) companySet.installmentDueDate = openDue[0];
  db.update(t.companies).set(companySet).where(eq(t.companies.id, company.id)).run();

  if (projects.length > 0) {
    const deal = companyProjects(company.id).reduce((sum, project) => sum + num(project.dealSize), 0);
    db.update(t.companies)
      .set({
        dealSize: String(deal),
        updatedAt: nowIso(),
      })
      .where(eq(t.companies.id, company.id))
      .run();
  } else {
    const combined = combineErpPaymentsSheetRows(sheetRowsForCompany(companyRows));
    db.update(t.companies)
      .set({
        dealSize: String(combined.annualDealWithGst),
        amountWithGst: String(combined.dealValueWithGst ?? combined.annualDealWithGst),
        updatedAt: nowIso(),
      })
      .where(eq(t.companies.id, company.id))
      .run();
  }
  syncCompanyPaymentRollups(company.id);
  return updatedProjects;
}

export function applyErpPaymentsSheetBatch(rows: ErpPaymentsSheetApplyRow[]) {
  const db = getDb();
  const grouped = new Map<string, ErpPaymentsSheetApplyRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.companyId) ?? [];
    list.push(row);
    grouped.set(row.companyId, list);
  }

  let updatedProjects = 0;
  let updatedCompanies = 0;

  for (const [companyId, companyRows] of grouped) {
    if (companyRows.some((row) => row.sheetKind === "detailed")) {
      updatedProjects += applyDetailedErpPaymentsSheet(companyId, companyRows);
      updatedCompanies += 1;
      continue;
    }
    const company = requireCompany(companyId);
    const now = nowIso();
    const combined = combineErpPaymentsSheetRows(sheetRowsForCompany(companyRows));
    const projects = companyProjects(company.id);
    const shares = projectSharesForDeal(combined, projects.length);
    const ledgerCount = db
      .select()
      .from(t.companyPaymentTransactions)
      .where(eq(t.companyPaymentTransactions.companyId, company.id))
      .all().length;

    projects.forEach((project, index) => {
      const deal = shares.deal[index] ?? 0;
      const paid = shares.paid[index] ?? 0;
      const pending = shares.pending[index] ?? Math.max(0, deal - paid);
      const status = derivePaymentStatus(paid, deal);
      db.update(t.projects)
        .set({
          dealSize: deal,
          startDate: earlierStartDate(project.startDate, combined.startDate),
          paymentReceived: ledgerCount > 0 ? project.paymentReceived : paid,
          pendingAmount: ledgerCount > 0 ? project.pendingAmount : pending,
          paymentStatus: ledgerCount > 0 ? project.paymentStatus : status,
          updatedAt: now,
        })
        .where(eq(t.projects.id, project.id))
        .run();
      updatedProjects += 1;
    });

    const companySet: Record<string, unknown> = { updatedAt: now };
    if (combined.dealValue != null) {
      companySet.taxableAmount = String(combined.dealValue);
      companySet.totalCost = String(combined.dealValue);
    }
    if (combined.dealValueWithGst != null) {
      companySet.amountWithGst = String(combined.dealValueWithGst);
    }
    if (combined.dealValue != null && combined.dealValueWithGst != null) {
      companySet.gstAmount = String(Math.max(0, combined.dealValueWithGst - combined.dealValue));
    }
    if (combined.startDate) {
      companySet.startDate = earlierStartDate(company.startDate, combined.startDate);
    }
    if (combined.endDate) companySet.endDate = combined.endDate;
    const expiry = combined.multiYear ? combined.endDate : (combined.renewalDate ?? combined.endDate);
    if (expiry) companySet.planExpiry = expiry;
    companySet.dealSize = String(
      projects.length > 0 ? shares.deal.reduce((sum, value) => sum + value, 0) : combined.annualDealWithGst,
    );
    if (ledgerCount === 0) {
      companySet.paymentReceived = String(combined.annualPaidAmount);
      companySet.pendingAmount = String(combined.annualPendingAmount);
      companySet.paymentStatus = derivePaymentStatus(combined.annualPaidAmount, combined.annualDealWithGst);
    }
    db.update(t.companies).set(companySet).where(eq(t.companies.id, company.id)).run();

    const installmentDates = combined.multiYear
      ? combined.dueDates
      : combined.renewalDate
        ? [combined.renewalDate]
        : [];
    const installmentAmount =
      combined.multiYear && combined.dueDates.length === combined.years
        ? combined.annualDealWithGst
        : combined.annualPendingAmount > 0
          ? combined.multiYear && combined.dueDates.length > 1
            ? Math.round((combined.annualPendingAmount / combined.dueDates.length) * 100) / 100
            : combined.annualPendingAmount
          : combined.annualDealWithGst;
    replaceSheetInstallments(
      company.id,
      installmentDates,
      installmentAmount,
      combined.annualPendingAmount,
      combined.multiYear,
    );

    if (projects.length > 0) {
      const deal = companyProjects(company.id).reduce((sum, project) => sum + num(project.dealSize), 0);
      db.update(t.companies)
        .set({
          dealSize: String(deal),
          updatedAt: nowIso(),
        })
        .where(eq(t.companies.id, company.id))
        .run();
    }
    syncCompanyPaymentRollups(company.id);
    updatedCompanies += 1;
  }

  return { updatedCompanies, updatedProjects };
}

export function updateProjectDealSize(projectId: string, dealSize: number) {
  const project = requireProject(projectId);
  if (!Number.isFinite(dealSize) || dealSize < 0) {
    throw new ApiError(400, "Deal size must be zero or more");
  }
  getDb()
    .update(t.projects)
    .set({ dealSize, updatedAt: nowIso() })
    .where(eq(t.projects.id, projectId))
    .run();
  syncCompanyPaymentRollups(project.companyId);
  return getProjectPaymentsSnapshot(projectId);
}

export function recordCompanyPaymentTransaction(input: {
  companyId: string;
  projectId?: string;
  amount: number;
  paidDate: string;
  note?: string;
  method?: string;
  createdBy?: string;
}): CompanyPaymentTransaction {
  requireCompany(input.companyId);
  if (input.projectId) {
    const project = requireProject(input.projectId);
    if (project.companyId !== input.companyId) throw new ApiError(400, "Project does not belong to this company");
  }
  const db = getDb();
  const id = newId();
  const now = nowIso();
  db.insert(t.companyPaymentTransactions)
    .values({
      id,
      companyId: input.companyId,
      projectId: input.projectId ?? null,
      amount: input.amount,
      paidDate: input.paidDate.slice(0, 10),
      note: input.note?.trim() || null,
      method: input.method?.trim() || null,
      createdBy: input.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  syncCompanyPaymentRollups(input.companyId);
  const row = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.id, id))
    .get();
  if (!row) throw new ApiError(500, "Failed to record payment");
  return mapTransaction(row);
}

function companyProjectSplitTargets(companyId: string) {
  const company = requireCompany(companyId);
  const projects = companyProjects(companyId);
  return projects.map((project) => ({
    projectId: project.id,
    projectName: project.name,
    dealSize: projectDealSize(project, company, projects.length),
  }));
}

/** Record one company payment and write a share onto each project ledger. */
export function recordCompanySplitPayment(input: {
  companyId: string;
  amount: number;
  paidDate: string;
  note?: string;
  method?: string;
  createdBy?: string;
}): { allocationGroupId: string; transactions: CompanyPaymentTransaction[] } {
  requireCompany(input.companyId);
  const targets = companyProjectSplitTargets(input.companyId);
  if (targets.length === 0) {
    const tx = recordCompanyPaymentTransaction(input);
    return { allocationGroupId: tx.id, transactions: [tx] };
  }

  const shares = splitCompanyAmountAcrossProjects(input.amount, targets).filter((share) => share.amount > 0);
  if (shares.length === 0) throw new ApiError(400, "Could not divide this payment across projects");

  const db = getDb();
  const now = nowIso();
  const allocationGroupId = newId();
  const paidDate = input.paidDate.slice(0, 10);
  const note = input.note?.trim() || null;
  const method = input.method?.trim() || null;

  for (const share of shares) {
    db.insert(t.companyPaymentTransactions)
      .values({
        id: newId(),
        companyId: input.companyId,
        projectId: share.projectId,
        allocationGroupId,
        amount: share.amount,
        paidDate,
        note,
        method,
        createdBy: input.createdBy ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  syncCompanyPaymentRollups(input.companyId);
  const transactions = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.allocationGroupId, allocationGroupId))
    .all()
    .map(mapTransaction);
  return { allocationGroupId, transactions };
}

/** Add one company installment and write a share onto each project schedule. */
export function addCompanySplitInstallment(input: {
  companyId: string;
  amount: number;
  dueDate: string;
  label?: string;
  status?: CompanyPaymentInstallmentStatus;
  notes?: string;
}): { allocationGroupId: string; installments: CompanyPaymentInstallment[] } {
  requireCompany(input.companyId);
  const targets = companyProjectSplitTargets(input.companyId);
  if (targets.length === 0) {
    const installment = upsertCompanyPaymentInstallment(input);
    return { allocationGroupId: installment.id, installments: [installment] };
  }

  const shares = splitCompanyAmountAcrossProjects(input.amount, targets).filter((share) => share.amount > 0);
  if (shares.length === 0) throw new ApiError(400, "Could not divide this installment across projects");

  const db = getDb();
  const now = nowIso();
  const allocationGroupId = newId();
  const dueDate = input.dueDate.slice(0, 10);
  const status = input.status ?? "pending";
  const notes = input.notes?.trim() || null;

  for (const share of shares) {
    const scoped = db
      .select()
      .from(t.companyPaymentInstallments)
      .where(eq(t.companyPaymentInstallments.companyId, input.companyId))
      .all()
      .filter((row) => row.projectId === share.projectId);
    const maxSeq = scoped.reduce((max, row) => Math.max(max, row.sequence), 0);
    const sequence = maxSeq + 1;
    db.insert(t.companyPaymentInstallments)
      .values({
        id: newId(),
        companyId: input.companyId,
        projectId: share.projectId,
        allocationGroupId,
        sequence,
        label: input.label?.trim() || `Installment ${sequence}`,
        amount: share.amount,
        dueDate,
        status,
        notes,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  const remaining = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, input.companyId))
    .all();
  db.update(t.companies)
    .set({
      installmentCount: remaining.length,
      updatedAt: now,
    })
    .where(eq(t.companies.id, input.companyId))
    .run();

  const installments = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.allocationGroupId, allocationGroupId))
    .all()
    .map(mapInstallment);
  return { allocationGroupId, installments };
}

export function deleteCompanyPaymentAllocation(companyId: string, allocationGroupId: string) {
  requireCompany(companyId);
  const db = getDb();
  const txs = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(
      and(
        eq(t.companyPaymentTransactions.companyId, companyId),
        eq(t.companyPaymentTransactions.allocationGroupId, allocationGroupId),
      ),
    )
    .all();
  const installments = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(
      and(
        eq(t.companyPaymentInstallments.companyId, companyId),
        eq(t.companyPaymentInstallments.allocationGroupId, allocationGroupId),
      ),
    )
    .all();
  if (txs.length === 0 && installments.length === 0) {
    throw new ApiError(404, "Company payment split not found");
  }
  for (const row of txs) {
    db.delete(t.companyPaymentTransactions).where(eq(t.companyPaymentTransactions.id, row.id)).run();
  }
  for (const row of installments) {
    db.delete(t.companyPaymentInstallments).where(eq(t.companyPaymentInstallments.id, row.id)).run();
  }
  const remaining = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, companyId))
    .all();
  db.update(t.companies)
    .set({
      installmentCount: remaining.length,
      updatedAt: nowIso(),
    })
    .where(eq(t.companies.id, companyId))
    .run();
  syncCompanyPaymentRollups(companyId);
  return { ok: true as const, companyId };
}

export function updateCompanyPaymentTransaction(input: {
  id: string;
  amount?: number;
  paidDate?: string;
  note?: string | null;
  method?: string | null;
}): CompanyPaymentTransaction {
  const db = getDb();
  const existing = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.id, input.id))
    .get();
  if (!existing) throw new ApiError(404, "Payment not found");

  db.update(t.companyPaymentTransactions)
    .set({
      amount: input.amount ?? existing.amount,
      paidDate: input.paidDate?.slice(0, 10) ?? existing.paidDate,
      note: input.note === undefined ? existing.note : input.note?.trim() || null,
      method: input.method === undefined ? existing.method : input.method?.trim() || null,
      updatedAt: nowIso(),
    })
    .where(eq(t.companyPaymentTransactions.id, input.id))
    .run();

  syncCompanyPaymentRollups(existing.companyId);
  const row = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.id, input.id))
    .get();
  if (!row) throw new ApiError(500, "Failed to update payment");
  return mapTransaction(row);
}

export function deleteCompanyPaymentTransaction(id: string) {
  const db = getDb();
  const existing = db
    .select()
    .from(t.companyPaymentTransactions)
    .where(eq(t.companyPaymentTransactions.id, id))
    .get();
  if (!existing) throw new ApiError(404, "Payment not found");
  db.delete(t.companyPaymentTransactions).where(eq(t.companyPaymentTransactions.id, id)).run();
  syncCompanyPaymentRollups(existing.companyId);
  return { ok: true as const, companyId: existing.companyId };
}

export function upsertCompanyPaymentInstallment(input: {
  id?: string;
  companyId: string;
  projectId?: string;
  sequence?: number;
  label?: string;
  amount: number;
  dueDate: string;
  status?: CompanyPaymentInstallmentStatus;
  notes?: string;
}): CompanyPaymentInstallment {
  requireCompany(input.companyId);
  if (input.projectId) {
    const project = requireProject(input.projectId);
    if (project.companyId !== input.companyId) throw new ApiError(400, "Project does not belong to this company");
  }
  const db = getDb();
  const now = nowIso();

  if (input.id) {
    const existing = db
      .select()
      .from(t.companyPaymentInstallments)
      .where(eq(t.companyPaymentInstallments.id, input.id))
      .get();
    if (!existing || existing.companyId !== input.companyId) {
      throw new ApiError(404, "Installment not found");
    }
    db.update(t.companyPaymentInstallments)
      .set({
        sequence: input.sequence ?? existing.sequence,
        label: input.label?.trim() || existing.label,
        amount: input.amount,
        dueDate: input.dueDate.slice(0, 10),
        status: input.status ?? existing.status,
        notes: input.notes === undefined ? existing.notes : input.notes?.trim() || null,
        updatedAt: now,
      })
      .where(eq(t.companyPaymentInstallments.id, input.id))
      .run();
    const row = db
      .select()
      .from(t.companyPaymentInstallments)
      .where(eq(t.companyPaymentInstallments.id, input.id))
      .get();
    if (!row) throw new ApiError(500, "Failed to update installment");
    return mapInstallment(row);
  }

  const scoped = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, input.companyId))
    .all()
    .filter((row) => (input.projectId ? row.projectId === input.projectId : !row.projectId));
  const maxSeq = scoped.reduce((max, row) => Math.max(max, row.sequence), 0);
  const id = newId();
  const sequence = input.sequence ?? maxSeq + 1;
  db.insert(t.companyPaymentInstallments)
    .values({
      id,
      companyId: input.companyId,
      projectId: input.projectId ?? null,
      sequence,
      label: input.label?.trim() || `Installment ${sequence}`,
      amount: input.amount,
      dueDate: input.dueDate.slice(0, 10),
      status: input.status ?? "pending",
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.update(t.companies)
    .set({
      installmentCount: maxSeq + 1,
      updatedAt: now,
    })
    .where(eq(t.companies.id, input.companyId))
    .run();

  const row = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.id, id))
    .get();
  if (!row) throw new ApiError(500, "Failed to create installment");
  return mapInstallment(row);
}

export function deleteCompanyPaymentInstallment(id: string) {
  const db = getDb();
  const existing = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.id, id))
    .get();
  if (!existing) throw new ApiError(404, "Installment not found");
  db.delete(t.companyPaymentInstallments).where(eq(t.companyPaymentInstallments.id, id)).run();
  const remaining = db
    .select()
    .from(t.companyPaymentInstallments)
    .where(eq(t.companyPaymentInstallments.companyId, existing.companyId))
    .all();
  db.update(t.companies)
    .set({
      installmentCount: remaining.length,
      updatedAt: nowIso(),
    })
    .where(eq(t.companies.id, existing.companyId))
    .run();
  return { ok: true as const, companyId: existing.companyId };
}

function dealSizeFromCompanyRecord(company: Company): number {
  return (
    company.dealSize ??
    company.totalCost ??
    company.amountWithGst ??
    company.taxableAmount ??
    0
  );
}

function todayDateIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function endOfMonthIso(isoDate: string) {
  const d = new Date(`${isoDate}T12:00:00`);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}

type InstallmentDueInfo = {
  nextDueDate?: string;
  nextDueAmount?: number;
  overdueAmount: number;
  overdueInstallmentCount: number;
  dueBucket: ErpCompanyPaymentListItem["dueBucket"];
};

function computeInstallmentDueInfo(
  installments: { amount: number; dueDate: string; status: string }[],
  companyInstallmentDueDate?: string,
): InstallmentDueInfo {
  const today = todayDateIso();
  const weekEnd = addDaysIso(today, 7);
  const monthEnd = endOfMonthIso(today);

  const open = installments.filter(
    (i) => i.status !== "paid" && i.status !== "waived" && i.dueDate,
  );

  let overdueAmount = 0;
  let overdueInstallmentCount = 0;
  for (const i of open) {
    const due = i.dueDate.slice(0, 10);
    if (i.status === "overdue" || due < today) {
      overdueAmount += Number(i.amount) || 0;
      overdueInstallmentCount += 1;
    }
  }

  const upcoming = open
    .filter((i) => i.dueDate.slice(0, 10) >= today)
    .sort((a, b) => a.dueDate.slice(0, 10).localeCompare(b.dueDate.slice(0, 10)));

  const next = upcoming[0];
  const overdueNext = open
    .filter((item) => item.dueDate.slice(0, 10) < today)
    .sort((a, b) => a.dueDate.slice(0, 10).localeCompare(b.dueDate.slice(0, 10)))[0];
  const renewal = !next && !overdueNext
    ? installments
        .filter((item) => item.status === "paid" && item.dueDate && item.dueDate.slice(0, 10) >= today)
        .sort((a, b) => a.dueDate.slice(0, 10).localeCompare(b.dueDate.slice(0, 10)))[0]
    : undefined;
  const nextDueDate =
    next?.dueDate.slice(0, 10) ??
    overdueNext?.dueDate.slice(0, 10) ??
    renewal?.dueDate.slice(0, 10) ??
    companyInstallmentDueDate?.slice(0, 10);
  const nextDueAmount = next
    ? Number(next.amount) || 0
    : overdueNext
      ? Number(overdueNext.amount) || 0
      : undefined;

  let dueBucket: InstallmentDueInfo["dueBucket"] = "none";
  if (overdueInstallmentCount > 0 || overdueAmount > 0) {
    dueBucket = "overdue";
  } else if (nextDueDate) {
    if (nextDueDate <= weekEnd) dueBucket = "due_this_week";
    else if (nextDueDate <= monthEnd) dueBucket = "due_this_month";
    else dueBucket = "upcoming";
  }

  return {
    nextDueDate,
    nextDueAmount,
    overdueAmount,
    overdueInstallmentCount,
    dueBucket,
  };
}

/** ERP hub: all companies with commercial rollups (not CRM payments). */
export function listErpCompanyPaymentSummaries(): {
  rows: ErpCompanyPaymentListItem[];
  summary: ErpCompanyPaymentsSummary;
} {
  const companies = loadCompanies();
  const db = getDb();
  const txCountByCompany = new Map<string, number>();
  const installmentsByCompany = new Map<
    string,
    { amount: number; dueDate: string; status: string }[]
  >();

  try {
    for (const row of db.select().from(t.companyPaymentTransactions).all()) {
      txCountByCompany.set(row.companyId, (txCountByCompany.get(row.companyId) ?? 0) + 1);
    }
  } catch {
    /* table may not exist until db:ensure */
  }

  try {
    for (const row of db.select().from(t.companyPaymentInstallments).all()) {
      const list = installmentsByCompany.get(row.companyId) ?? [];
      list.push({
        amount: Number(row.amount) || 0,
        dueDate: row.dueDate,
        status: row.status || "pending",
      });
      installmentsByCompany.set(row.companyId, list);
    }
  } catch {
    /* table may not exist until db:ensure */
  }

  const rows: ErpCompanyPaymentListItem[] = companies.map((c) => {
    const rollups = syncCompanyPaymentRollups(c.id);
    const projects = listProjectPaymentRows(c.id);
    const dealSize = rollups.dealSize;
    const paymentReceived = rollups.received;
    const pendingAmount = rollups.pending;
    const paymentStatus = rollups.status;
    const collectionPercent =
      dealSize > 0 ? Math.min(100, Math.round((paymentReceived / dealSize) * 100)) : 0;
    const due = computeInstallmentDueInfo(
      installmentsByCompany.get(c.id) ?? [],
      c.installmentDueDate,
    );
    const unassignedTransactionCount = Math.max(
      0,
      (txCountByCompany.get(c.id) ?? 0) - projects.reduce((sum, project) => sum + project.transactionCount, 0),
    );

    return {
      companyId: c.id,
      companyName: c.name,
      city: c.city,
      commercialStatus: c.commercialStatus,
      startDate: c.startDate || undefined,
      endDate: c.endDate || c.planExpiry || undefined,
      csmId: c.csmId || undefined,
      salesAgentId: c.salesAgentId || undefined,
      onboardingManagerId: c.onboardingManagerId || undefined,
      supportManager1Id: c.supportManager1Id || undefined,
      supportManager2Id: c.supportManager2Id || undefined,
      modules: c.modules.filter((module) => module.optedIn).map((module) => module.label),
      dealSize,
      paymentReceived,
      pendingAmount,
      paymentStatus,
      installmentDueDate: due.nextDueDate ?? c.installmentDueDate,
      nextDueDate: due.nextDueDate,
      nextDueAmount: due.nextDueAmount,
      overdueAmount: due.overdueAmount,
      overdueInstallmentCount: due.overdueInstallmentCount,
      dueBucket: due.dueBucket,
      transactionCount: txCountByCompany.get(c.id) ?? 0,
      collectionPercent,
      projectCount: projects.length,
      projects,
      unassignedTransactionCount,
    };
  });

  rows.sort((a, b) => {
    if (b.overdueAmount !== a.overdueAmount) return b.overdueAmount - a.overdueAmount;
    if (b.pendingAmount !== a.pendingAmount) return b.pendingAmount - a.pendingAmount;
    return a.companyName.localeCompare(b.companyName);
  });

  const totalDealSize = rows.reduce((s, r) => s + r.dealSize, 0);
  const totalReceived = rows.reduce((s, r) => s + r.paymentReceived, 0);
  const overdueRows = rows.filter((r) => r.dueBucket === "overdue");
  const weekRows = rows.filter((r) => r.dueBucket === "due_this_week");
  const monthRows = rows.filter((r) => r.dueBucket === "due_this_month");
  const fullyPaidCount = rows.filter((r) => r.paymentStatus === "Fully paid").length;
  const pendingCount = rows.filter((r) => r.paymentStatus === "Pending").length;
  const partiallyPaidCount = rows.filter(
    (r) =>
      r.paymentStatus === "Partially paid" || r.paymentStatus === "Part payment subscription",
  ).length;
  const naCount = rows.filter((r) => r.paymentStatus === "NA").length;

  const summary: ErpCompanyPaymentsSummary = {
    companyCount: rows.length,
    totalDealSize,
    totalReceived,
    totalPending: rows.reduce((s, r) => s + r.pendingAmount, 0),
    totalOverdueAmount: overdueRows.reduce((s, r) => s + r.overdueAmount, 0),
    overdueCompanyCount: overdueRows.length,
    dueThisWeekAmount: weekRows.reduce((s, r) => s + (r.nextDueAmount ?? 0), 0),
    dueThisWeekCount: weekRows.length,
    dueThisMonthAmount: monthRows.reduce((s, r) => s + (r.nextDueAmount ?? 0), 0),
    dueThisMonthCount: monthRows.length,
    collectionRatePercent:
      totalDealSize > 0 ? Math.min(100, Math.round((totalReceived / totalDealSize) * 100)) : 0,
    fullyPaidCount,
    pendingCount,
    partiallyPaidCount,
    naCount,
    statusCounts: {
      all: rows.length,
      overdue: overdueRows.length,
      due_this_week: weekRows.length,
      due_this_month: monthRows.length,
      upcoming: rows.filter((r) => r.dueBucket === "upcoming").length,
      fully_paid: fullyPaidCount,
      pending: pendingCount,
      partially_paid: partiallyPaidCount,
      na: naCount,
    },
  };

  return { rows, summary };
}
