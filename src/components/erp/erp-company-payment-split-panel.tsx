import { CalendarClock, Plus, Trash2, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { ConfirmDeleteDialog, EntityFormModal } from "@/components/entity-form-modal";
import { Pill } from "@/components/status-pill";
import {
  useAddCompanySplitInstallment,
  useCompanyPayments,
  useDeleteCompanyPaymentAllocation,
  useRecordCompanySplitPayment,
} from "@/hooks/use-company-payments";
import { usePermissions } from "@/hooks/use-permissions";
import {
  companyPaymentSplitUsesDealSize,
  splitCompanyAmountAcrossProjects,
} from "@/lib/erp-company-payment-split";
import { formatDate, formatInr } from "@/lib/utils";
import {
  COMPANY_PAYMENT_INSTALLMENT_STATUSES,
  COMPANY_PAYMENT_METHODS,
  type CompanyPaymentInstallment,
  type CompanyPaymentInstallmentStatus,
  type CompanyPaymentTransaction,
} from "@/types/company-payment";

type AllocationGroup<T extends { allocationGroupId?: string; amount: number; projectId?: string }> = {
  allocationGroupId: string;
  amount: number;
  rows: T[];
};

function groupByAllocation<T extends { allocationGroupId?: string; amount: number; projectId?: string }>(
  rows: T[],
): AllocationGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (!row.allocationGroupId) continue;
    const list = groups.get(row.allocationGroupId) ?? [];
    list.push(row);
    groups.set(row.allocationGroupId, list);
  }
  return Array.from(groups.entries()).map(([allocationGroupId, groupRows]) => ({
    allocationGroupId,
    amount: groupRows.reduce((sum, row) => sum + row.amount, 0),
    rows: groupRows,
  }));
}

function installmentTone(status: CompanyPaymentInstallmentStatus) {
  if (status === "paid") return "success" as const;
  if (status === "overdue") return "danger" as const;
  if (status === "waived") return "muted" as const;
  return "warning" as const;
}

function SplitPreview({
  amount,
  projects,
}: {
  amount: number;
  projects: { projectId: string; projectName: string; dealSize: number }[];
}) {
  if (!Number.isFinite(amount) || amount <= 0 || projects.length === 0) return null;
  const shares = splitCompanyAmountAcrossProjects(amount, projects);
  const byDeal = companyPaymentSplitUsesDealSize(projects);
  return (
    <div className="rounded-md border border-border/80 bg-muted/30 px-2.5 py-2">
      <div className="text-[11px] font-medium text-muted-foreground">
        {byDeal
          ? `Divided across ${projects.length} projects by deal size`
          : `Divided equally across ${projects.length} projects`}
      </div>
      <ul className="mt-1.5 space-y-1">
        {shares.map((share) => (
          <li key={share.projectId} className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate">{share.projectName}</span>
            <span className="shrink-0 tabular-nums">{formatInr(share.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ErpCompanyPaymentSplitPanel({
  companyId,
  compact = false,
}: {
  companyId: string;
  compact?: boolean;
}) {
  const { isAdmin, can } = usePermissions();
  const canManage = isAdmin || can("manageCompanies");
  const { data, isLoading } = useCompanyPayments(companyId);
  const recordPayment = useRecordCompanySplitPayment(companyId);
  const addInstallment = useAddCompanySplitInstallment(companyId);
  const deleteAllocation = useDeleteCompanyPaymentAllocation(companyId);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [installmentOpen, setInstallmentOpen] = useState(false);
  const [deleteGroupId, setDeleteGroupId] = useState<string | null>(null);
  const [deleteKind, setDeleteKind] = useState<"payment" | "installment">("payment");

  const [amount, setAmount] = useState("");
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<(typeof COMPANY_PAYMENT_METHODS)[number]>(COMPANY_PAYMENT_METHODS[0]);
  const [note, setNote] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  const [instAmount, setInstAmount] = useState("");
  const [instDueDate, setInstDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [instLabel, setInstLabel] = useState("");
  const [instStatus, setInstStatus] = useState<CompanyPaymentInstallmentStatus>("pending");
  const [instNotes, setInstNotes] = useState("");
  const [savingInstallment, setSavingInstallment] = useState(false);

  const projects = useMemo(
    () =>
      (data?.projects ?? []).map((project) => ({
        projectId: project.projectId,
        projectName: project.projectName,
        dealSize: project.dealSize,
      })),
    [data?.projects],
  );
  const paymentGroups = useMemo(
    () => groupByAllocation<CompanyPaymentTransaction>(data?.transactions ?? []),
    [data?.transactions],
  );
  const installmentGroups = useMemo(
    () => groupByAllocation<CompanyPaymentInstallment>(data?.installments ?? []),
    [data?.installments],
  );

  if (isLoading || !data || data.projects.length === 0) return null;

  function openPayment() {
    setAmount("");
    setPaidDate(new Date().toISOString().slice(0, 10));
    setMethod(COMPANY_PAYMENT_METHODS[0]);
    setNote("");
    setPaymentOpen(true);
  }

  function openInstallment() {
    setInstAmount("");
    setInstDueDate(new Date().toISOString().slice(0, 10));
    setInstLabel("");
    setInstStatus("pending");
    setInstNotes("");
    setInstallmentOpen(true);
  }

  async function savePayment() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter a payment amount");
      return;
    }
    if (!paidDate) {
      toast.error("Paid date is required");
      return;
    }
    setSavingPayment(true);
    try {
      await recordPayment.mutateAsync({
        amount: value,
        paidDate,
        method,
        note: note.trim() || undefined,
      });
      toast.success("Company payment recorded and divided across projects");
      setPaymentOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save company payment");
    } finally {
      setSavingPayment(false);
    }
  }

  async function saveInstallment() {
    const value = Number(instAmount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter an installment amount");
      return;
    }
    if (!instDueDate) {
      toast.error("Due date is required");
      return;
    }
    setSavingInstallment(true);
    try {
      await addInstallment.mutateAsync({
        amount: value,
        dueDate: instDueDate,
        label: instLabel.trim() || undefined,
        status: instStatus,
        notes: instNotes.trim() || undefined,
      });
      toast.success("Company installment added and divided across projects");
      setInstallmentOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save company installment");
    } finally {
      setSavingInstallment(false);
    }
  }

  return (
    <div className={compact ? "erp-pay-ledger is-compact" : "erp-pay-ledger"}>
      <div className="erp-pay-ledger-head">
        <div>
          <div className="erp-pay-ledger-kicker">Company payment</div>
          <div className="erp-pay-ledger-title">Pay or schedule once for the whole company</div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            The amount is divided across this company’s projects and written to each project ledger.
          </p>
        </div>
        {canManage ? (
          <div className="erp-pay-ledger-actions">
            <button type="button" className="erp-pay-cta" onClick={openInstallment}>
              <Plus className="h-3.5 w-3.5" />
              Add company installment
            </button>
            <button type="button" className="erp-pay-cta" onClick={openPayment}>
              <Plus className="h-3.5 w-3.5" />
              Record company payment
            </button>
          </div>
        ) : null}
      </div>

      {paymentGroups.length > 0 || installmentGroups.length > 0 ? (
        <div className="erp-pay-ledger-grid">
          <section className="erp-pay-panel">
            <div className="erp-pay-panel-head">
              <h3>Company installments</h3>
            </div>
            {installmentGroups.length === 0 ? (
              <div className="erp-pay-empty">
                <CalendarClock className="h-4 w-4" />
                No company installments yet.
              </div>
            ) : (
              <ul>
                {installmentGroups.map((group) => {
                  const first = group.rows[0];
                  return (
                    <li key={group.allocationGroupId} className="erp-pay-item">
                      <div className="min-w-0 flex-1">
                        <strong>{first?.label || "Company installment"}</strong>
                        <div>
                          <span>
                            Due {first ? formatDate(first.dueDate) : "—"} · {formatInr(group.amount)} ·{" "}
                            {group.rows.length} projects
                          </span>
                        </div>
                      </div>
                      {first ? <Pill tone={installmentTone(first.status)}>{first.status}</Pill> : null}
                      {canManage ? (
                        <button
                          type="button"
                          className="erp-pay-iconbtn is-danger"
                          onClick={() => {
                            setDeleteKind("installment");
                            setDeleteGroupId(group.allocationGroupId);
                          }}
                          aria-label="Delete company installment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="erp-pay-panel">
            <div className="erp-pay-panel-head">
              <h3>Company payments</h3>
            </div>
            {paymentGroups.length === 0 ? (
              <div className="erp-pay-empty">
                <Wallet className="h-4 w-4" />
                No company payments yet.
              </div>
            ) : (
              <ul>
                {paymentGroups.map((group) => {
                  const first = group.rows[0];
                  return (
                    <li key={group.allocationGroupId} className="erp-pay-item">
                      <div className="min-w-0 flex-1">
                        <strong className="tabular-nums">{formatInr(group.amount)}</strong>
                        <div>
                          <span>
                            {first ? formatDate(first.paidDate) : "—"}
                            {first?.method ? ` · ${first.method}` : ""}
                            {` · ${group.rows.length} projects`}
                          </span>
                        </div>
                        {first?.note ? (
                          <div className="truncate">
                            <span>{first.note}</span>
                          </div>
                        ) : null}
                      </div>
                      {canManage ? (
                        <button
                          type="button"
                          className="erp-pay-iconbtn is-danger"
                          onClick={() => {
                            setDeleteKind("payment");
                            setDeleteGroupId(group.allocationGroupId);
                          }}
                          aria-label="Delete company payment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      ) : null}

      <EntityFormModal
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        title="Record company payment"
        submitLabel={savingPayment ? "Saving…" : "Record and divide"}
        onSubmit={() => void savePayment()}
      >
        <div className="grid gap-2">
          <label className="text-xs font-medium">
            Amount
            <input
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
            />
          </label>
          <label className="text-xs font-medium">
            Paid date
            <div className="mt-1">
              <DatePickerField value={paidDate} onChange={setPaidDate} modal />
            </div>
          </label>
          <label className="text-xs font-medium">
            Method
            <select
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={method}
              onChange={(e) => setMethod(e.target.value as (typeof COMPANY_PAYMENT_METHODS)[number])}
            >
              {COMPANY_PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Note
            <input
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <SplitPreview amount={Number(amount)} projects={projects} />
        </div>
      </EntityFormModal>

      <EntityFormModal
        open={installmentOpen}
        onOpenChange={setInstallmentOpen}
        title="Add company installment"
        submitLabel={savingInstallment ? "Saving…" : "Add and divide"}
        onSubmit={() => void saveInstallment()}
      >
        <div className="grid gap-2">
          <label className="text-xs font-medium">
            Label
            <input
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={instLabel}
              onChange={(e) => setInstLabel(e.target.value)}
            />
          </label>
          <label className="text-xs font-medium">
            Amount
            <input
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={instAmount}
              onChange={(e) => setInstAmount(e.target.value)}
              inputMode="decimal"
            />
          </label>
          <label className="text-xs font-medium">
            Due date
            <div className="mt-1">
              <DatePickerField value={instDueDate} onChange={setInstDueDate} modal />
            </div>
          </label>
          <label className="text-xs font-medium">
            Status
            <select
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={instStatus}
              onChange={(e) => setInstStatus(e.target.value as CompanyPaymentInstallmentStatus)}
            >
              {COMPANY_PAYMENT_INSTALLMENT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Notes
            <input
              className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={instNotes}
              onChange={(e) => setInstNotes(e.target.value)}
            />
          </label>
          <SplitPreview amount={Number(instAmount)} projects={projects} />
        </div>
      </EntityFormModal>

      <ConfirmDeleteDialog
        open={Boolean(deleteGroupId)}
        onOpenChange={(open) => {
          if (!open) setDeleteGroupId(null);
        }}
        title={deleteKind === "payment" ? "Delete company payment?" : "Delete company installment?"}
        description="This removes the company entry and every project share that was created from it."
        onConfirm={() => {
          if (!deleteGroupId) return;
          void deleteAllocation.mutateAsync(deleteGroupId).then(() => {
            toast.success(deleteKind === "payment" ? "Company payment deleted" : "Company installment deleted");
            setDeleteGroupId(null);
          });
        }}
      />
    </div>
  );
}
