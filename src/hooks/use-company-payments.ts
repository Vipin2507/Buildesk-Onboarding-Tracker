import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addCompanySplitInstallmentApi,
  deleteCompanyPayment,
  deleteCompanyPaymentAllocationApi,
  deleteCompanyPaymentInstallmentApi,
  getCompanyPayments,
  getProjectPayments,
  recordCompanyPayment,
  recordCompanySplitPaymentApi,
  updateCompanyPayment,
  updateProjectPaymentDeal,
  upsertCompanyPaymentInstallmentApi,
} from "@/lib/api";
import { erpPaymentsKeys } from "@/hooks/use-erp-payments";
import type { CompanyPaymentInstallmentStatus } from "@/types/company-payment";
import { useCompanyStore } from "@/stores/useCompanyStore";

export const companyPaymentsKeys = {
  all: ["company-payments"] as const,
  detail: (companyId: string) => [...companyPaymentsKeys.all, companyId] as const,
  project: (projectId: string) => [...companyPaymentsKeys.all, "project", projectId] as const,
};

function invalidatePaymentQueries(queryClient: ReturnType<typeof useQueryClient>, companyId: string) {
  void queryClient.invalidateQueries({ queryKey: companyPaymentsKeys.detail(companyId) });
  void queryClient.invalidateQueries({ queryKey: companyPaymentsKeys.all });
  void queryClient.invalidateQueries({ queryKey: erpPaymentsKeys.list() });
}

function applySnapshotRollups(
  companyId: string,
  snapshot: {
    paymentReceived: number;
    pendingAmount: number;
    paymentStatus: string;
    installmentCount: number;
  },
) {
  useCompanyStore.setState((s) => ({
    companies: s.companies.map((c) =>
      c.id === companyId
        ? {
            ...c,
            paymentReceived: snapshot.paymentReceived,
            pendingAmount: snapshot.pendingAmount,
            paymentStatus: snapshot.paymentStatus as typeof c.paymentStatus,
            installmentCount: snapshot.installmentCount,
          }
        : c,
    ),
  }));
}

export function useCompanyPayments(companyId: string, enabled = true) {
  return useQuery({
    queryKey: companyPaymentsKeys.detail(companyId),
    queryFn: () => getCompanyPayments({ data: { companyId } }),
    enabled: enabled && !!companyId,
    staleTime: 10_000,
  });
}

export function useRecordCompanyPayment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      amount: number;
      paidDate: string;
      note?: string;
      method?: string;
      projectId?: string;
    }) => recordCompanyPayment({ data: { companyId, ...input } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useRecordCompanySplitPayment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      amount: number;
      paidDate: string;
      note?: string;
      method?: string;
    }) => recordCompanySplitPaymentApi({ data: { companyId, ...input } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useAddCompanySplitInstallment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      amount: number;
      dueDate: string;
      label?: string;
      status?: CompanyPaymentInstallmentStatus;
      notes?: string;
    }) => addCompanySplitInstallmentApi({ data: { companyId, ...input } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useDeleteCompanyPaymentAllocation(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (allocationGroupId: string) =>
      deleteCompanyPaymentAllocationApi({ data: { companyId, allocationGroupId } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useUpdateCompanyPayment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      amount?: number;
      paidDate?: string;
      note?: string | null;
      method?: string | null;
    }) => updateCompanyPayment({ data: input }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useDeleteCompanyPayment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCompanyPayment({ data: { id } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useUpsertCompanyPaymentInstallment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id?: string;
      sequence?: number;
      label?: string;
      amount: number;
      dueDate: string;
      status?: CompanyPaymentInstallmentStatus;
      notes?: string;
      projectId?: string;
    }) => upsertCompanyPaymentInstallmentApi({ data: { companyId, ...input } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useDeleteCompanyPaymentInstallment(companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCompanyPaymentInstallmentApi({ data: { id } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.snapshot);
      applySnapshotRollups(companyId, result.snapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}

export function useProjectPayments(projectId: string, enabled = true) {
  return useQuery({
    queryKey: companyPaymentsKeys.project(projectId),
    queryFn: () => getProjectPayments({ data: { projectId } }),
    enabled: enabled && !!projectId,
    staleTime: 10_000,
  });
}

export function useUpdateProjectDealSize(projectId: string, companyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dealSize: number) => updateProjectPaymentDeal({ data: { projectId, dealSize } }),
    onSuccess: (result) => {
      queryClient.setQueryData(companyPaymentsKeys.project(projectId), result.snapshot);
      queryClient.setQueryData(companyPaymentsKeys.detail(companyId), result.companySnapshot);
      applySnapshotRollups(companyId, result.companySnapshot);
      invalidatePaymentQueries(queryClient, companyId);
    },
  });
}
