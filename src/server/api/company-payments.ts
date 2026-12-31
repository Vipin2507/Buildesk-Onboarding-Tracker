import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requirePermission } from "@/server/auth/permissions";
import { requireUser } from "@/server/auth/session";
import { loadCompanies, loadProjects, logActivity } from "@/server/api/mappers";
import {
  deleteCompanyPaymentInstallment,
  deleteCompanyPaymentTransaction,
  getCompanyPaymentsSnapshot,
  getProjectPaymentsSnapshot,
  listErpCompanyPaymentSummaries,
  recordCompanyPaymentTransaction,
  recordCompanySplitPayment,
  addCompanySplitInstallment,
  deleteCompanyPaymentAllocation,
  updateCompanyPaymentTransaction,
  applyErpPaymentsSheetBatch,
  updateProjectDealSize,
  upsertCompanyPaymentInstallment,
} from "@/server/lib/company-payments";
import { COMPANY_PAYMENT_INSTALLMENT_STATUSES } from "@/types/company-payment";

const installmentStatusSchema = z.enum(
  COMPANY_PAYMENT_INSTALLMENT_STATUSES as [
    (typeof COMPANY_PAYMENT_INSTALLMENT_STATUSES)[number],
    ...(typeof COMPANY_PAYMENT_INSTALLMENT_STATUSES)[number][],
  ],
);

export const getCompanyPayments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ companyId: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    requireUser();
    return getCompanyPaymentsSnapshot(data.companyId);
  });

export const listErpCompanyPayments = createServerFn({ method: "GET" }).handler(async () => {
  requireUser();
  return listErpCompanyPaymentSummaries();
});

export const getProjectPayments = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ projectId: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    requireUser();
    return getProjectPaymentsSnapshot(data.projectId);
  });

export const applyErpPaymentsSheet = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        rows: z
          .array(
            z.object({
              companyId: z.string().min(1),
              projectId: z.string().min(1).optional(),
              applyToAllProjects: z.boolean().optional(),
              dealValue: z.number().nullable().optional(),
              dealValueWithGst: z.number().nullable().optional(),
              paidAmount: z.number().nullable().optional(),
              pendingAmount: z.number().nullable().optional(),
              startDate: z.string().nullable().optional(),
              endDate: z.string().nullable().optional(),
              dueDates: z.array(z.string().min(1)).max(40).optional(),
              dueAmounts: z.array(z.number()).max(40).optional(),
              renewalOrNew: z.string().max(80).optional(),
              remarks: z.string().max(2000).optional(),
              sheetKind: z.enum(["legacy", "detailed"]).optional(),
              sheetHasProjectRows: z.boolean().optional(),
              nextDueAmount: z.number().nullable().optional(),
              paymentComplete: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(1000),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = applyErpPaymentsSheetBatch(data.rows);
    logActivity({
      who: user.name,
      what: `Bulk updated ERP payments for ${result.updatedCompanies} companies and ${result.updatedProjects} projects`,
      kind: "info",
    });
    return { ...result, companies: loadCompanies(), projects: loadProjects() };
  });

export const updateProjectPaymentDeal = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ projectId: z.string().min(1), dealSize: z.number().min(0) }).parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const snapshot = updateProjectDealSize(data.projectId, data.dealSize);
    logActivity({
      who: user.name,
      what: `Updated ERP project deal size to ₹${data.dealSize.toLocaleString("en-IN")}`,
      kind: "info",
      companyId: snapshot.companyId,
    });
    return { snapshot, companySnapshot: getCompanyPaymentsSnapshot(snapshot.companyId) };
  });

export const recordCompanyPayment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        projectId: z.string().min(1).optional(),
        amount: z.number().positive(),
        paidDate: z.string().min(1),
        note: z.string().max(2000).optional(),
        method: z.string().max(80).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const tx = recordCompanyPaymentTransaction({
      ...data,
      createdBy: user.name,
    });
    logActivity({
      who: user.name,
      what: `Recorded ERP payment of ₹${data.amount.toLocaleString("en-IN")} for company`,
      kind: "success",
      companyId: data.companyId,
    });
    return {
      transaction: tx,
      snapshot: getCompanyPaymentsSnapshot(data.companyId),
      projectSnapshot: data.projectId ? getProjectPaymentsSnapshot(data.projectId) : undefined,
    };
  });

export const recordCompanySplitPaymentApi = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        amount: z.number().positive(),
        paidDate: z.string().min(1),
        note: z.string().max(2000).optional(),
        method: z.string().max(80).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = recordCompanySplitPayment({
      ...data,
      createdBy: user.name,
    });
    logActivity({
      who: user.name,
      what: `Recorded ERP company payment of ₹${data.amount.toLocaleString("en-IN")} split across projects`,
      kind: "success",
      companyId: data.companyId,
    });
    return {
      ...result,
      snapshot: getCompanyPaymentsSnapshot(data.companyId),
    };
  });

export const addCompanySplitInstallmentApi = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        amount: z.number().positive(),
        dueDate: z.string().min(1),
        label: z.string().max(120).optional(),
        status: installmentStatusSchema.optional(),
        notes: z.string().max(2000).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = addCompanySplitInstallment(data);
    logActivity({
      who: user.name,
      what: `Added ERP company installment of ₹${data.amount.toLocaleString("en-IN")} split across projects`,
      kind: "info",
      companyId: data.companyId,
    });
    return {
      ...result,
      snapshot: getCompanyPaymentsSnapshot(data.companyId),
    };
  });

export const deleteCompanyPaymentAllocationApi = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        companyId: z.string().min(1),
        allocationGroupId: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = deleteCompanyPaymentAllocation(data.companyId, data.allocationGroupId);
    logActivity({
      who: user.name,
      what: `Deleted ERP company payment split ${data.allocationGroupId}`,
      kind: "warning",
      companyId: data.companyId,
    });
    return {
      ...result,
      snapshot: getCompanyPaymentsSnapshot(data.companyId),
    };
  });

export const updateCompanyPayment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        amount: z.number().positive().optional(),
        paidDate: z.string().min(1).optional(),
        note: z.string().max(2000).nullable().optional(),
        method: z.string().max(80).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const tx = updateCompanyPaymentTransaction(data);
    logActivity({
      who: user.name,
      what: `Updated ERP payment ${data.id}`,
      kind: "info",
      companyId: tx.companyId,
    });
    return {
      transaction: tx,
      snapshot: getCompanyPaymentsSnapshot(tx.companyId),
      projectSnapshot: tx.projectId ? getProjectPaymentsSnapshot(tx.projectId) : undefined,
    };
  });

export const deleteCompanyPayment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = deleteCompanyPaymentTransaction(data.id);
    logActivity({
      who: user.name,
      what: `Deleted ERP payment ${data.id}`,
      kind: "warning",
      companyId: result.companyId,
    });
    return {
      ...result,
      snapshot: getCompanyPaymentsSnapshot(result.companyId),
    };
  });

export const upsertCompanyPaymentInstallmentApi = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1).optional(),
        companyId: z.string().min(1),
        projectId: z.string().min(1).optional(),
        sequence: z.number().int().positive().optional(),
        label: z.string().max(120).optional(),
        amount: z.number().positive(),
        dueDate: z.string().min(1),
        status: installmentStatusSchema.optional(),
        notes: z.string().max(2000).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const installment = upsertCompanyPaymentInstallment(data);
    logActivity({
      who: user.name,
      what: `${data.id ? "Updated" : "Added"} ERP installment for company`,
      kind: "info",
      companyId: data.companyId,
    });
    return {
      installment,
      snapshot: getCompanyPaymentsSnapshot(data.companyId),
      projectSnapshot: data.projectId ? getProjectPaymentsSnapshot(data.projectId) : undefined,
    };
  });

export const deleteCompanyPaymentInstallmentApi = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const user = requirePermission("manageCompanies");
    const result = deleteCompanyPaymentInstallment(data.id);
    logActivity({
      who: user.name,
      what: `Deleted ERP installment ${data.id}`,
      kind: "warning",
      companyId: result.companyId,
    });
    return { ...result, snapshot: getCompanyPaymentsSnapshot(result.companyId) };
  });
