import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { canViewCrmAccount } from "@/lib/crm-account-access";
import type { PaymentListFilterStatus } from "@/lib/crm-payment-allocation";
import { CRM_PAYMENT_SORT_FIELDS } from "@/lib/crm-payments-search";
import { isAdminRoleKey } from "@/lib/permissions";
import { ApiError, requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";
import {
  buildExecutiveOverdueDigestPreview,
  sendExecutiveOverdueDigest,
} from "@/server/crm-payment-executive-digest";
import {
  dispatchServerPaymentClientReminder,
  dispatchServerPaymentExecutiveReminder,
  previewServerPaymentClientReminder,
} from "@/server/crm-payment-reminder-automation";
import {
  buildAccountPaymentSnapshot,
  getAccountPaymentReceived,
  insertPaymentRemark,
  insertPaymentTransaction,
  updatePaymentTransaction,
  deletePaymentTransaction,
  listAccountInstallmentsWithStatus,
  addAccountInstallment,
  updateAccountInstallment,
  deleteAccountInstallment,
  listAccountPaymentRemarks,
  listAccountPaymentTransactions,
  deletePaymentRemark,
  queryPaymentListItems,
  summarizePaymentList,
  type PaymentsListFilters,
} from "@/server/lib/crm-payments";

const paymentStatusSchema = z.enum([
  "all",
  "overdue",
  "due_this_week",
  "due_this_month",
  "due_in_45_days",
  "due_in_90_days",
  "upcoming",
  "upcoming_renewal",
  "fully_paid",
  "not_started",
  "lost",
  "renewal",
  "suspended",
  "suspend_and_close",
  "inactive",
]);

const listFiltersSchema = z.object({
  status: z.union([paymentStatusSchema, z.string()]).optional(),
  salesManagerName: z.string().optional(),
  supportManager1: z.string().optional(),
  supportManager2: z.string().optional(),
  dueDateFrom: z.string().optional(),
  dueDateTo: z.string().optional(),
  installmentFrom: z.string().optional(),
  installmentTo: z.string().optional(),
  renewalFrom: z.string().optional(),
  renewalTo: z.string().optional(),
  startFrom: z.string().optional(),
  startTo: z.string().optional(),
  scenario: z.enum(["installment", "renewal"]).optional(),
  collection: z.enum(["under_50", "50_to_90", "over_90"]).optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  sortBy: z.enum(CRM_PAYMENT_SORT_FIELDS).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

function allowedAccountIdsForUser(user: { name: string; role: string }) {
  if (isAdminRoleKey(user.role)) return null;
  const db = getDb();
  const accounts = db.select().from(t.crmAccounts).all();
  return new Set(
    accounts
      .filter((row) =>
        canViewCrmAccount(
          {
            salesManagerName: row.salesManagerName ?? undefined,
            supportManager1: row.supportManager1 ?? undefined,
            supportManager2: row.supportManager2 ?? undefined,
          },
          user,
        ),
      )
      .map((row) => row.id),
  );
}

function assertCanViewAccountId(user: { name: string; role: string }, accountId: string) {
  const db = getDb();
  const row = db.select().from(t.crmAccounts).where(eq(t.crmAccounts.id, accountId)).get();
  if (!row) throw new ApiError(404, "CRM account not found");
  if (
    !isAdminRoleKey(user.role) &&
    !canViewCrmAccount(
      {
        salesManagerName: row.salesManagerName ?? undefined,
        supportManager1: row.supportManager1 ?? undefined,
        supportManager2: row.supportManager2 ?? undefined,
      },
      user,
    )
  ) {
    throw new ApiError(403, "You do not have permission to view this account");
  }
  return row;
}

function toListFilters(data: z.infer<typeof listFiltersSchema>): PaymentsListFilters {
  return {
    status: (data.status?.trim() || "all") as PaymentListFilterStatus,
    salesManagerName: data.salesManagerName,
    supportManager1: data.supportManager1,
    supportManager2: data.supportManager2,
    dueDateFrom: data.dueDateFrom,
    dueDateTo: data.dueDateTo,
    installmentFrom: data.installmentFrom,
    installmentTo: data.installmentTo,
    renewalFrom: data.renewalFrom,
    renewalTo: data.renewalTo,
    startFrom: data.startFrom,
    startTo: data.startTo,
    scenario: data.scenario,
    collection: data.collection,
    search: data.search,
    page: data.page,
    pageSize: data.pageSize,
    sortBy: data.sortBy,
    sortDir: data.sortDir,
  };
}

export const listCrmPayments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => listFiltersSchema.optional().parse(data ?? {}))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const filters = toListFilters(data ?? {});
    const allowed = allowedAccountIdsForUser(user);
    const { rows, total } = queryPaymentListItems(db, filters, allowed);
    return { rows, total, page: filters.page ?? 1, pageSize: filters.pageSize ?? 15 };
  });

/** Full filtered list for CSV export (no pageSize cap). */
export const exportCrmPayments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => listFiltersSchema.optional().parse(data ?? {}))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const filters = { ...toListFilters(data ?? {}), unpaged: true as const };
    const allowed = allowedAccountIdsForUser(user);
    const { rows, total } = queryPaymentListItems(db, filters, allowed);
    return { rows, total };
  });

export const getCrmPaymentsSummary = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => listFiltersSchema.optional().parse(data ?? {}))
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const filters = toListFilters(data ?? {});
    const allowed = allowedAccountIdsForUser(user);
    return summarizePaymentList(db, filters, allowed);
  });

export const getCrmPaymentInstallments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ accountId: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    const rows = listAccountInstallmentsWithStatus(db, data.accountId);
    if (!rows) throw new ApiError(404, "CRM account not found");
    return rows;
  });

export const addCrmPaymentInstallment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        amount: z.coerce.number().positive(),
        dueDate: z.string().min(1),
        kind: z.enum(["deal", "renewal"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return addAccountInstallment(db, data.accountId, {
      amount: data.amount,
      dueDate: data.dueDate,
      kind: data.kind,
    });
  });

export const updateCrmPaymentInstallment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        installmentId: z.string().min(1),
        amount: z.coerce.number().positive(),
        dueDate: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return updateAccountInstallment(db, data.accountId, {
      installmentId: data.installmentId,
      amount: data.amount,
      dueDate: data.dueDate,
    });
  });

export const deleteCrmPaymentInstallment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        installmentId: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return deleteAccountInstallment(db, data.accountId, data.installmentId);
  });

export const listCrmPaymentTransactions = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ accountId: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return listAccountPaymentTransactions(db, data.accountId);
  });

export const listCrmPaymentRemarks = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ accountId: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return listAccountPaymentRemarks(db, data.accountId);
  });

export const createCrmPaymentRemark = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        body: z.string().min(1).max(4000),
        image: z
          .object({
            fileName: z.string().min(1).max(255),
            mimeType: z.string().min(1).max(200),
            dataBase64: z.string().min(1),
          })
          .optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    return insertPaymentRemark(db, {
      accountId: data.accountId,
      body: data.body,
      createdByUserId: user.id,
      createdByName: user.name,
      image: data.image,
    });
  });

export const deleteCrmPaymentRemark = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().min(1), accountId: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    const row = db.select().from(t.paymentRemarks).where(eq(t.paymentRemarks.id, data.id)).get();
    if (!row || row.accountId !== data.accountId) {
      throw new ApiError(404, "Remark not found");
    }
    deletePaymentRemark(db, data.id);
    return { ok: true as const };
  });

export const recordCrmPaymentTransaction = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string(),
        amount: z.coerce.number().positive(),
        paidDate: z.string().min(1),
        note: z.string().optional(),
        image: z
          .object({
            fileName: z.string().min(1).max(255),
            mimeType: z.string().min(1).max(200),
            dataBase64: z.string().min(1),
          })
          .optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    const txn = insertPaymentTransaction(db, {
      accountId: data.accountId,
      amount: data.amount,
      paidDate: data.paidDate,
      note: data.note,
      createdBy: user.id,
      image: data.image,
    });
    const account = db
      .select()
      .from(t.crmAccounts)
      .where(eq(t.crmAccounts.id, data.accountId))
      .get()!;
    const received = getAccountPaymentReceived(db, data.accountId);
    const snapshot = buildAccountPaymentSnapshot(account, received);
    return { transaction: txn, snapshot };
  });

export const updateCrmPaymentTransaction = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        accountId: z.string().min(1),
        amount: z.coerce.number().positive(),
        paidDate: z.string().min(1),
        note: z.string().optional().nullable(),
        image: z
          .object({
            fileName: z.string().min(1).max(255),
            mimeType: z.string().min(1).max(200),
            dataBase64: z.string().min(1),
          })
          .optional(),
        clearImage: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    try {
      const txn = updatePaymentTransaction(db, {
        id: data.id,
        accountId: data.accountId,
        amount: data.amount,
        paidDate: data.paidDate,
        note: data.note,
        image: data.image,
        clearImage: data.clearImage,
      });
      const account = db
        .select()
        .from(t.crmAccounts)
        .where(eq(t.crmAccounts.id, data.accountId))
        .get()!;
      const received = getAccountPaymentReceived(db, data.accountId);
      const snapshot = buildAccountPaymentSnapshot(account, received);
      return { transaction: txn, snapshot };
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to update payment";
      if (message === "Payment not found") throw new ApiError(404, message);
      throw new ApiError(400, message);
    }
  });

export const deleteCrmPaymentTransaction = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().min(1), accountId: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    try {
      deletePaymentTransaction(db, data.id, data.accountId);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to delete payment";
      if (message === "Payment not found") throw new ApiError(404, message);
      throw new ApiError(400, message);
    }
    const account = db
      .select()
      .from(t.crmAccounts)
      .where(eq(t.crmAccounts.id, data.accountId))
      .get();
    const received = account ? getAccountPaymentReceived(db, data.accountId) : 0;
    const snapshot = account ? buildAccountPaymentSnapshot(account, received) : null;
    return { ok: true as const, snapshot };
  });

const paymentClientReminderOverridesSchema = z.object({
  recipientName: z.string().optional(),
  recipientEmail: z.string().email().optional().or(z.literal("")),
  subject: z.string().optional(),
  body: z.string().optional(),
  extraCc: z.array(z.string()).optional(),
});

async function sendPaymentReminderForAccount(
  accountId: string,
  userId: string,
  overrides?: z.infer<typeof paymentClientReminderOverridesSchema>,
) {
  const db = getDb();
  const cleaned = overrides
    ? {
        recipientName: overrides.recipientName?.trim() || undefined,
        recipientEmail: overrides.recipientEmail?.trim() || undefined,
        subject: overrides.subject?.trim() || undefined,
        body: overrides.body?.trim() || undefined,
        extraCc: (overrides.extraCc ?? []).map((e) => e.trim()).filter(Boolean),
      }
    : undefined;
  const result = await dispatchServerPaymentClientReminder(db, accountId, cleaned);
  if (!result.ok) {
    throw new ApiError(502, result.error ?? "Failed to send payment reminder");
  }
  return { ok: true as const, accountId, triggeredBy: userId };
}

async function sendPaymentExecutiveReminderForAccount(accountId: string, userId: string) {
  const db = getDb();
  const result = await dispatchServerPaymentExecutiveReminder(db, accountId);
  if (!result.ok) {
    throw new ApiError(502, result.error ?? "Failed to send executive reminder");
  }
  return {
    ok: true as const,
    accountId,
    triggeredBy: userId,
    recipientCount: result.recipientCount ?? 0,
  };
}

export const previewCrmPaymentClientReminder = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ accountId: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const db = getDb();
    const result = previewServerPaymentClientReminder(db, data.accountId);
    if (!result.ok) {
      throw new ApiError(400, result.error);
    }
    return result.preview;
  });

export const remindCrmPaymentAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        accountId: z.string().min(1),
        recipientName: z.string().optional(),
        recipientEmail: z.string().optional(),
        subject: z.string().optional(),
        body: z.string().optional(),
        extraCc: z.array(z.string()).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    const email = data.recipientEmail?.trim();
    if (email && !z.string().email().safeParse(email).success) {
      throw new ApiError(400, "Invalid recipient email");
    }
    return sendPaymentReminderForAccount(data.accountId, user.id, {
      recipientName: data.recipientName,
      recipientEmail: email,
      subject: data.subject,
      body: data.body,
      extraCc: data.extraCc,
    });
  });

export const remindCrmPaymentExecutive = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ accountId: z.string() }).parse(data))
  .handler(async ({ data }) => {
    const user = requireUser();
    assertCanViewAccountId(user, data.accountId);
    return sendPaymentExecutiveReminderForAccount(data.accountId, user.id);
  });

export const previewCrmExecutivePaymentDigest = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ accountIds: z.array(z.string()).optional() }).parse(data ?? {}),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const allowed = allowedAccountIdsForUser(user);
    const accountIds = data.accountIds?.length ? data.accountIds : undefined;
    return buildExecutiveOverdueDigestPreview(db, allowed, accountIds);
  });

export const sendCrmExecutivePaymentDigest = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        deliveries: z
          .array(
            z.object({
              recipientUserId: z.string().min(1),
              accountIds: z.array(z.string().min(1)).min(1),
            }),
          )
          .min(1)
          .max(100),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    const db = getDb();
    const allowed = allowedAccountIdsForUser(user);
    return sendExecutiveOverdueDigest(db, data.deliveries, allowed);
  });

export const remindCrmPaymentsBulk = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ accountIds: z.array(z.string()).min(1) }).parse(data),
  )
  .handler(async ({ data }) => {
    const user = requireUser();
    const results: { accountId: string; ok: boolean; error?: string }[] = [];
    for (const accountId of data.accountIds) {
      try {
        assertCanViewAccountId(user, accountId);
        await sendPaymentReminderForAccount(accountId, user.id);
        results.push({ accountId, ok: true });
      } catch (e) {
        results.push({
          accountId,
          ok: false,
          error: e instanceof Error ? e.message : "Failed",
        });
      }
    }
    return { results, sent: results.filter((r) => r.ok).length };
  });
