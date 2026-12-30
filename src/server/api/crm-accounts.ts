import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { ApiError, newId, nowIso, requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";
import { canViewCrmAccount, crmSalesManagerNamesMatch } from "@/lib/crm-account-access";
import { sortCrmAccountsByStartDateDesc } from "@/lib/crm-account-sort";
import { CRM_ACCOUNT_COMPANY_MARKER } from "@/lib/design-ticket-portal";
import { isAdminRoleKey, roleHasPermission } from "@/lib/permissions";
import { loadServerRoles } from "@/server/auth/permissions";
import { parseInstallmentsJson, renewalInstallments, roundMoney } from "@/lib/crm-account-commercial";
import {
  ensureInitialPaymentOnAccountCreate,
  getAccountPaymentReceived,
  insertPaymentTransaction,
  replaceAccountPaymentLedgerForImport,
  syncAccountPaymentTotals,
} from "@/server/lib/crm-payments";
import { recordRenewalYearsOnRenew } from "@/server/lib/crm-renewal-years";
import { buildCrmAccountRenewPatch, crmAccountHasRenewalCycle, renewPatchToApiFields } from "@/lib/crm-account-renewal";
import type { CrmAccount } from "@/types/crm-account";
import type { CompanyType } from "@/types/company";

function mapRow(row: typeof t.crmAccounts.$inferSelect): CrmAccount {
  const status = row.status === "churned" ? "closed" : row.status;
  return {
    id: row.id,
    name: row.name,
    userId: row.userId ?? undefined,
    companyType: row.companyType as CompanyType,
    contact: row.contact,
    phone: row.phone,
    email: row.email,
    city: row.city,
    state: row.state ?? undefined,
    country: row.country ?? undefined,
    region: row.region ?? undefined,
    ownerName: row.ownerName ?? undefined,
    ownerPhone: row.ownerPhone ?? undefined,
    ownerEmail: row.ownerEmail ?? undefined,
    pocName: row.pocName ?? undefined,
    pocMobile: row.pocMobile ?? undefined,
    pocEmail: row.pocEmail ?? undefined,
    salesManagerName: row.salesManagerName ?? undefined,
    accountManagerName: row.accountManagerName ?? undefined,
    supportManager1: row.supportManager1 ?? undefined,
    supportManager2: row.supportManager2 ?? undefined,
    startDate: row.startDate ?? undefined,
    endDate: row.endDate ?? undefined,
    cycleStartDate: row.cycleStartDate ?? undefined,
    annualLicense: row.annualLicense ?? undefined,
    dealSize: row.dealSize ?? undefined,
    gstPercent: row.gstPercent ?? undefined,
    usersPurchased: row.usersPurchased ?? undefined,
    valuePerUser: row.valuePerUser ?? undefined,
    totalCost: row.totalCost ?? undefined,
    paymentReceived: row.paymentReceived ?? undefined,
    pendingAmount: row.pendingAmount ?? undefined,
    paymentCycleBaseline: row.paymentCycleBaseline ?? undefined,
    renewalCancelled: row.renewalCancelled ?? undefined,
    renewalWindowNotifiedForEndDate: row.renewalWindowNotifiedForEndDate ?? undefined,
    installmentCount: row.installmentCount ?? undefined,
    installments: parseInstallmentsJson(row.installmentsJson),
    healthScore: row.healthScore ?? undefined,
    status: status as CrmAccount["status"],
    statusRemarks: row.statusRemarks ?? undefined,
    whatsappGroupId: row.whatsappGroupId ?? undefined,
    whatsappGroupName: row.whatsappGroupName ?? undefined,
    signOffUploadedAt: row.signOffUploadedAt ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const accountInput = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  userId: z.string().optional().nullable(),
  companyType: z.string().min(1),
  contact: z.string().min(1),
  phone: z.string().min(1),
  email: z.string().min(1),
  city: z.string().min(1),
  state: z.string().optional().nullable(),
  country: z.string().optional().nullable(),
  region: z.string().optional().nullable(),
  ownerName: z.string().optional().nullable(),
  ownerPhone: z.string().optional().nullable(),
  ownerEmail: z.string().optional().nullable(),
  pocName: z.string().optional().nullable(),
  pocMobile: z.string().optional().nullable(),
  pocEmail: z.string().optional().nullable(),
  salesManagerName: z.string().optional().nullable(),
  accountManagerName: z.string().optional().nullable(),
  supportManager1: z.string().optional().nullable(),
  supportManager2: z.string().optional().nullable(),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  cycleStartDate: z.string().optional().nullable(),
  annualLicense: z.boolean().optional().nullable(),
  dealSize: z.number().optional().nullable(),
  gstPercent: z.number().optional().nullable(),
  usersPurchased: z.number().int().optional().nullable(),
  valuePerUser: z.number().optional().nullable(),
  totalCost: z.number().optional().nullable(),
  paymentReceived: z.number().optional().nullable(),
  pendingAmount: z.number().optional().nullable(),
  paymentCycleBaseline: z.number().optional().nullable(),
  renewalCancelled: z.boolean().optional().nullable(),
  renewalWindowNotifiedForEndDate: z.string().optional().nullable(),
  installmentCount: z.number().int().optional().nullable(),
  installmentsJson: z.string().optional().nullable(),
  healthScore: z.number().int().optional().nullable(),
  status: z
    .enum([
      "active",
      "onboarding",
      "live",
      "suspended",
      "suspend_and_close",
      "inactive",
      "closed",
    ])
    .optional(),
  statusRemarks: z.string().optional().nullable(),
  whatsappGroupId: z.string().optional().nullable(),
  whatsappGroupName: z.string().optional().nullable(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

function toRowValues(
  data: z.infer<typeof accountInput>,
  id: string,
  createdAt: string,
  updatedAt: string,
) {
  return {
    id,
    name: data.name,
    userId: data.userId || null,
    companyType: data.companyType,
    contact: data.contact,
    phone: data.phone,
    email: data.email,
    city: data.city,
    state: data.state || null,
    country: data.country || null,
    region: data.region || null,
    ownerName: data.ownerName || null,
    ownerPhone: data.ownerPhone || null,
    ownerEmail: data.ownerEmail || null,
    pocName: data.pocName || null,
    pocMobile: data.pocMobile || null,
    pocEmail: data.pocEmail || null,
    salesManagerName: data.salesManagerName || null,
    accountManagerName: data.accountManagerName || null,
    supportManager1: data.supportManager1 || null,
    supportManager2: data.supportManager2 || null,
    startDate: data.startDate || null,
    endDate: data.endDate || null,
    cycleStartDate: data.cycleStartDate || null,
    annualLicense: data.annualLicense ?? null,
    dealSize: data.dealSize ?? null,
    gstPercent: data.gstPercent ?? null,
    usersPurchased: data.usersPurchased ?? null,
    valuePerUser: data.valuePerUser ?? null,
    totalCost: data.totalCost ?? null,
    paymentReceived: data.paymentReceived ?? null,
    pendingAmount: data.pendingAmount ?? null,
    paymentCycleBaseline: data.paymentCycleBaseline ?? null,
    renewalCancelled: data.renewalCancelled ?? null,
    renewalWindowNotifiedForEndDate: data.renewalWindowNotifiedForEndDate ?? null,
    installmentCount: data.installmentCount ?? null,
    installmentsJson: data.installmentsJson ?? null,
    healthScore: data.healthScore ?? null,
    status: data.status ?? "onboarding",
    statusRemarks: data.statusRemarks?.trim() || null,
    whatsappGroupId: data.whatsappGroupId?.trim() || null,
    whatsappGroupName: data.whatsappGroupName?.trim() || null,
    createdAt,
    updatedAt,
  };
}

function canManageAllCrmAccounts(user: { role: string; techDesk?: boolean }) {
  if (user.techDesk) return true;
  if (isAdminRoleKey(user.role)) return true;
  const roles = loadServerRoles();
  return roleHasPermission(roles, user.role, "manageCompanies");
}

export const listCrmAccounts = createServerFn({ method: "GET" }).handler(async () => {
  const user = requireUser();
  const db = getDb();
  const rows = sortCrmAccountsByStartDateDesc(
    db.select().from(t.crmAccounts).all().map(mapRow),
  );

  // Admins / company managers see the full book; executives only see assigned accounts.
  if (canManageAllCrmAccounts(user)) return rows;
  return rows.filter((a) => canViewCrmAccount(a, user));
});

function assertCanMutateAccount(
  user: { name: string; role: string },
  existing:
    | {
        salesManagerName: string | null;
        supportManager1: string | null;
        supportManager2: string | null;
      }
    | undefined,
  nextSalesManagerName: string | null | undefined,
) {
  if (canManageAllCrmAccounts(user)) return;
  if (existing) {
    if (
      !canViewCrmAccount(
        {
          salesManagerName: existing.salesManagerName ?? undefined,
          supportManager1: existing.supportManager1 ?? undefined,
          supportManager2: existing.supportManager2 ?? undefined,
        },
        user,
      )
    ) {
      throw new ApiError(403, "You can only manage accounts assigned to you");
    }
    return;
  }
  // Executives may create accounts only when they are the sales manager.
  if (!crmSalesManagerNamesMatch(nextSalesManagerName ?? undefined, user.name)) {
    throw new ApiError(403, "Sales manager must be you for accounts you manage");
  }
}

function assertRenewalInstallmentsFollowRenew(
  existing: { paymentCycleBaseline: number | null; installmentsJson: string | null } | undefined,
  nextJson: string | null | undefined,
) {
  if (nextJson == null) return;
  const nextCount = renewalInstallments(parseInstallmentsJson(nextJson)).length;
  if (nextCount === 0) return;
  if (existing && crmAccountHasRenewalCycle(existing.paymentCycleBaseline)) return;
  const previousCount = existing
    ? renewalInstallments(parseInstallmentsJson(existing.installmentsJson)).length
    : 0;
  if (nextCount > previousCount) {
    throw new ApiError(400, "Renew this account from Payments before adding a renewal installment.");
  }
}

export const upsertCrmAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => accountInput.parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const now = nowIso();
    const id = data.id ?? newId();
    const existing = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, id)).get();

    assertCanMutateAccount(user, existing, data.salesManagerName);
    assertRenewalInstallmentsFollowRenew(existing, data.installmentsJson);

    if (existing) {
      const updatedAt = data.updatedAt ?? now;
      db.update(t.crmAccounts)
        .set({
          ...toRowValues(data, id, existing.createdAt, updatedAt),
          cycleStartDate: data.cycleStartDate || existing.cycleStartDate || null,
          id,
          createdAt: existing.createdAt,
          signOffUploadedAt: existing.signOffUploadedAt,
          updatedAt,
        })
        .where(eq(t.crmAccounts.id, id))
        .run();
      syncAccountPaymentTotals(db, id);
    } else {
      const createdAt = data.createdAt ?? now;
      const updatedAt = data.updatedAt ?? now;
      db.insert(t.crmAccounts)
        .values(toRowValues(data, id, createdAt, updatedAt))
        .run();
      const initialReceived = Math.max(0, Number(data.paymentReceived) || 0);
      ensureInitialPaymentOnAccountCreate(
        db,
        id,
        initialReceived,
        (data.startDate ?? now).slice(0, 10),
        user.id,
      );
    }

    const row = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, id)).get();
    if (!row) throw new ApiError(500, "Failed to save CRM account");
    return mapRow(row);
  });

export const upsertCrmAccountsBatch = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ accounts: z.array(accountInput) }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const now = nowIso();
    const saved: CrmAccount[] = [];

    for (const item of data.accounts) {
      const id = item.id ?? newId();
      const existing = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, id)).get();
      assertCanMutateAccount(user, existing, item.salesManagerName);
      assertRenewalInstallmentsFollowRenew(existing, item.installmentsJson);
      if (existing) {
        const updatedAt = item.updatedAt ?? now;
        db.update(t.crmAccounts)
          .set({
            ...toRowValues(item, id, existing.createdAt, updatedAt),
            cycleStartDate: item.cycleStartDate || existing.cycleStartDate || null,
            id,
            createdAt: existing.createdAt,
            signOffUploadedAt: existing.signOffUploadedAt,
            updatedAt,
          })
          .where(eq(t.crmAccounts.id, id))
          .run();
        syncAccountPaymentTotals(db, id);
      } else {
        const createdAt = item.createdAt ?? now;
        const updatedAt = item.updatedAt ?? now;
        db.insert(t.crmAccounts)
          .values(toRowValues(item, id, createdAt, updatedAt))
          .run();
        ensureInitialPaymentOnAccountCreate(
          db,
          id,
          item.paymentReceived ?? 0,
          (item.startDate ?? now).slice(0, 10),
        );
      }
      const row = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, id)).get();
      if (row) saved.push(mapRow(row));
    }

    return saved;
  });

export const deleteCrmAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const existing = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, data.id)).get();
    if (!existing) throw new ApiError(404, "CRM account not found");
    if (
      !isAdminRoleKey(user.role) &&
      !canViewCrmAccount(
        {
          salesManagerName: existing.salesManagerName ?? undefined,
          supportManager1: existing.supportManager1 ?? undefined,
          supportManager2: existing.supportManager2 ?? undefined,
        },
        user,
      )
    ) {
      throw new ApiError(403, "You can only delete accounts assigned to you");
    }
    db.delete(t.crmOnboardingRecords).where(eq(t.crmOnboardingRecords.companyId, data.id)).run();
    db.delete(t.companyPortalAccess).where(eq(t.companyPortalAccess.companyId, data.id)).run();
    const companyStub = db
      .select({ id: t.companies.id, billingInfo: t.companies.billingInfo })
      .from(t.companies)
      .where(eq(t.companies.id, data.id))
      .get();
    if (companyStub?.billingInfo === CRM_ACCOUNT_COMPANY_MARKER) {
      db.delete(t.companies).where(eq(t.companies.id, data.id)).run();
    }
    db.delete(t.crmAccounts).where(eq(t.crmAccounts.id, data.id)).run();
    return mapRow(existing);
  });

const paymentBulkPatchSchema = z.object({
  accountId: z.string(),
  userId: z.string().optional().nullable(),
  dealSize: z.number().optional().nullable(),
  gstPercent: z.number().optional().nullable(),
  targetPaid: z.number().optional().nullable(),
  pendingAmount: z.number().optional().nullable(),
  installmentCount: z.number().int().optional().nullable(),
  installmentsJson: z.string().optional().nullable(),
});

/** Bulk-update CRM account commercial + installment schedule from payments Excel sheet. */
export const bulkUpdateCrmAccountPayments = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ updates: z.array(paymentBulkPatchSchema).min(1).max(500) }).parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const now = nowIso();
    const saved: CrmAccount[] = [];

    for (const patch of data.updates) {
      const existing = db
        .select()
        .from(t.crmAccounts)
        .where(eq(t.crmAccounts.id, patch.accountId))
        .get();
      if (!existing) continue;

      assertCanMutateAccount(user, existing, existing.salesManagerName);
      if (patch.installmentsJson !== undefined) {
        assertRenewalInstallmentsFollowRenew(existing, patch.installmentsJson);
      }

      const set: Record<string, unknown> = { updatedAt: now };
      if (patch.userId !== undefined) set.userId = patch.userId?.trim() || null;
      if (patch.dealSize != null) {
        set.dealSize = patch.dealSize;
        set.totalCost = patch.dealSize;
      }
      if (patch.gstPercent != null) set.gstPercent = patch.gstPercent;
      if (patch.installmentCount !== undefined) set.installmentCount = patch.installmentCount;
      if (patch.installmentsJson !== undefined) set.installmentsJson = patch.installmentsJson;

      db.update(t.crmAccounts).set(set).where(eq(t.crmAccounts.id, patch.accountId)).run();

      if (patch.targetPaid != null) {
        const paidDate = (existing.startDate ?? now).slice(0, 10);
        replaceAccountPaymentLedgerForImport(db, patch.accountId, patch.targetPaid, paidDate, user.id);
      } else {
        syncAccountPaymentTotals(db, patch.accountId);
      }

      const row = db
        .select()
        .from(t.crmAccounts)
        .where(eq(t.crmAccounts.id, patch.accountId))
        .get();
      if (row) saved.push(mapRow(row));
    }

    return { updated: saved.length, accounts: saved };
  });

/** Start a new renewal commercial cycle — keeps ledger history, fresh pending, appends renewal installments. */
export const renewCrmAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        dealSize: z.number().positive(),
        usersPurchased: z.number().int().nonnegative(),
        gstPercent: z.number().min(0).max(100),
        endDate: z.string().min(8),
        /** Initial collection toward this renewal deal (optional). */
        paymentReceived: z.number().min(0).optional(),
        pendingAmount: z.number().min(0).optional(),
        renewalInstallments: z
          .array(
            z.object({
              amount: z.number(),
              dueDate: z.string().min(8),
              id: z.string().optional(),
            }),
          )
          .max(60),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const existing = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, data.accountId)).get();
    if (!existing) throw new ApiError(404, "Account not found");
    assertCanMutateAccount(user, existing, existing.salesManagerName);
    if (!existing.endDate?.trim()) {
      throw new ApiError(400, "Account has no end date to renew from");
    }

    const dealSize = roundMoney(data.dealSize);
    const initialReceived = roundMoney(
      Math.min(dealSize, Math.max(0, Number(data.paymentReceived) || 0)),
    );
    const pendingAmount = roundMoney(
      data.pendingAmount != null
        ? Math.max(0, Math.min(dealSize, Number(data.pendingAmount) || 0))
        : Math.max(0, dealSize - initialReceived),
    );
    if (roundMoney(initialReceived + pendingAmount) > dealSize + 0.01) {
      throw new ApiError(400, "Payment received + pending cannot exceed deal amount");
    }

    const account = mapRow(existing);
    const lifetimeBefore = getAccountPaymentReceived(db, data.accountId);
    const patch = buildCrmAccountRenewPatch(account, {
      dealSize,
      usersPurchased: data.usersPurchased,
      gstPercent: data.gstPercent,
      endDate: data.endDate,
      initialPaymentReceived: initialReceived,
      pendingAmount,
      renewalInstallments: data.renewalInstallments.map((r) => ({
        ...r,
        kind: "renewal" as const,
      })),
      lifetimePaymentReceived: lifetimeBefore,
    });

    const now = nowIso();
    const apiFields = renewPatchToApiFields(patch);
    db.update(t.crmAccounts)
      .set({
        ...apiFields,
        renewalWindowNotifiedForEndDate: null,
        updatedAt: now,
      })
      .where(eq(t.crmAccounts.id, data.accountId))
      .run();

    // Freeze prior ledger as baseline, then record initial renewal collection if any.
    if (initialReceived > 0) {
      const paidDate =
        (patch.cycleStartDate as string | undefined)?.slice(0, 10) || now.slice(0, 10);
      insertPaymentTransaction(db, {
        accountId: data.accountId,
        amount: initialReceived,
        paidDate,
        note: "Initial renewal payment",
        createdBy: user.id,
      });
    }

    // Cycle totals from ledger − baseline (handles 0 initial received too).
    syncAccountPaymentTotals(db, data.accountId);
    recordRenewalYearsOnRenew(db, {
      accountId: data.accountId,
      previousStart: existing.cycleStartDate || existing.startDate,
      previousDeal: existing.dealSize,
      nextStart: String(patch.cycleStartDate ?? ""),
      nextDeal: dealSize,
    });

    const row = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, data.accountId)).get();
    if (!row) throw new ApiError(500, "Renew failed");
    return mapRow(row);
  });
