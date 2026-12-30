import { Link } from "@tanstack/react-router";
import { CalendarClock, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { ConfirmDeleteDialog, EntityFormModal } from "@/components/entity-form-modal";
import { EmptyState } from "@/components/empty-state";
import { erpPayStatusClass } from "@/components/erp/erp-payments-visual";
import { Pill } from "@/components/status-pill";
import {
  useCompanyPayments,
  useDeleteCompanyPayment,
  useDeleteCompanyPaymentInstallment,
  useProjectPayments,
  useRecordCompanyPayment,
  useUpdateCompanyPayment,
  useUpdateProjectDealSize,
  useUpsertCompanyPaymentInstallment,
} from "@/hooks/use-company-payments";
import { usePermissions } from "@/hooks/use-permissions";
import { formatDate, formatInr } from "@/lib/utils";
import {
  COMPANY_PAYMENT_INSTALLMENT_STATUSES,
  COMPANY_PAYMENT_METHODS,
  type CompanyPaymentInstallment,
  type CompanyPaymentInstallmentStatus,
  type CompanyPaymentTransaction,
} from "@/types/company-payment";

function installmentTone(status: CompanyPaymentInstallmentStatus) {
  if (status === "paid") return "success" as const;
  if (status === "overdue") return "danger" as const;
  if (status === "waived") return "muted" as const;
  return "warning" as const;
}

export function ErpProjectPaymentLedger({
  companyId,
  projectId,
  title,
  compact = false,
}: {
  companyId: string;
  projectId?: string;
  title: string;
  compact?: boolean;
}) {
  const { isAdmin, can } = usePermissions();
  const canManage = isAdmin || can("manageCompanies");
  const projectQuery = useProjectPayments(projectId ?? "", Boolean(projectId));
  const companyQuery = useCompanyPayments(companyId, !projectId);
  const data = projectId
    ? projectQuery.data
    : companyQuery.data
      ? {
          ...companyQuery.data,
          transactions: companyQuery.data.transactions.filter((tx) => !tx.projectId),
          installments: companyQuery.data.installments.filter((row) => !row.projectId),
        }
      : undefined;
  const isLoading = projectId ? projectQuery.isLoading : companyQuery.isLoading;
  const isError = projectId ? projectQuery.isError : companyQuery.isError;
  const refetch = projectId ? projectQuery.refetch : companyQuery.refetch;

  const recordPayment = useRecordCompanyPayment(companyId);
  const updatePayment = useUpdateCompanyPayment(companyId);
  const deletePayment = useDeleteCompanyPayment(companyId);
  const upsertInstallment = useUpsertCompanyPaymentInstallment(companyId);
  const deleteInstallment = useDeleteCompanyPaymentInstallment(companyId);
  const updateDeal = useUpdateProjectDealSize(projectId ?? "", companyId);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<CompanyPaymentTransaction | null>(null);
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);
  const [installmentOpen, setInstallmentOpen] = useState(false);
  const [editingInstallment, setEditingInstallment] = useState<CompanyPaymentInstallment | null>(null);
  const [deleteInstallmentId, setDeleteInstallmentId] = useState<string | null>(null);
  const [dealOpen, setDealOpen] = useState(false);
  const [dealValue, setDealValue] = useState("");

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
  const [savingDeal, setSavingDeal] = useState(false);

  function openCreatePayment() {
    setEditingPayment(null);
    setAmount("");
    setPaidDate(new Date().toISOString().slice(0, 10));
    setMethod(COMPANY_PAYMENT_METHODS[0]);
    setNote("");
    setPaymentOpen(true);
  }

  function openEditPayment(tx: CompanyPaymentTransaction) {
    setEditingPayment(tx);
    setAmount(String(tx.amount));
    setPaidDate(tx.paidDate.slice(0, 10));
    setMethod(
      COMPANY_PAYMENT_METHODS.includes(tx.method as (typeof COMPANY_PAYMENT_METHODS)[number])
        ? (tx.method as (typeof COMPANY_PAYMENT_METHODS)[number])
        : "Other",
    );
    setNote(tx.note ?? "");
    setPaymentOpen(true);
  }

  function openCreateInstallment() {
    setEditingInstallment(null);
    setInstAmount("");
    setInstDueDate(new Date().toISOString().slice(0, 10));
    setInstLabel("");
    setInstStatus("pending");
    setInstNotes("");
    setInstallmentOpen(true);
  }

  function openEditInstallment(row: CompanyPaymentInstallment) {
    setEditingInstallment(row);
    setInstAmount(String(row.amount));
    setInstDueDate(row.dueDate.slice(0, 10));
    setInstLabel(row.label ?? "");
    setInstStatus(row.status);
    setInstNotes(row.notes ?? "");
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
      if (editingPayment) {
        await updatePayment.mutateAsync({
          id: editingPayment.id,
          amount: value,
          paidDate,
          method,
          note: note.trim() || null,
        });
        toast.success("Payment updated");
      } else {
        await recordPayment.mutateAsync({
          amount: value,
          paidDate,
          method,
          note: note.trim() || undefined,
          projectId,
        });
        toast.success("Payment recorded");
      }
      setPaymentOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save payment");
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
      await upsertInstallment.mutateAsync({
        id: editingInstallment?.id,
        amount: value,
        dueDate: instDueDate,
        label: instLabel.trim() || undefined,
        status: instStatus,
        notes: instNotes.trim() || undefined,
        projectId,
      });
      toast.success(editingInstallment ? "Installment updated" : "Installment added");
      setInstallmentOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save installment");
    } finally {
      setSavingInstallment(false);
    }
  }

  async function saveDeal() {
    const value = Number(dealValue);
    if (!Number.isFinite(value) || value < 0) {
      toast.error("Enter a deal size");
      return;
    }
    setSavingDeal(true);
    try {
      await updateDeal.mutateAsync(value);
      toast.success("Deal size updated");
      setDealOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update deal size");
    } finally {
      setSavingDeal(false);
    }
  }

  if (isLoading) return <p className="erp-pay-ledger erp-pay-empty">Loading project payments…</p>;
  if (isError || !data) {
    return (
      <div className="erp-pay-ledger">
        <EmptyState
          title="Could not load payments"
          description="Try again. This ledger is separate from CRM payments."
          actionLabel="Retry"
          onAction={() => void refetch()}
        />
      </div>
    );
  }

  return (
    <div className={compact ? "erp-pay-ledger is-compact" : "erp-pay-ledger"}>
      <div className="erp-pay-ledger-head">
        {compact ? (
          <div className="erp-pay-ledger-kicker">{projectId ? "Project ledger" : "Company ledger"}</div>
        ) : (
          <div>
            <div className="erp-pay-ledger-title">{title}</div>
            <div className="erp-pay-ledger-pills">
              <span className="erp-pay-chip">Deal {formatInr(data.dealSize)}</span>
              <span className="erp-pay-chip">Received {formatInr(data.paymentReceived)}</span>
              <span className="erp-pay-chip">Pending {formatInr(data.pendingAmount)}</span>
              <span className={erpPayStatusClass(data.paymentStatus)}>{data.paymentStatus}</span>
            </div>
          </div>
        )}
        <div className="erp-pay-ledger-actions">
          {projectId ? (
            <Link
              to="/projects/$projectId"
              params={{ projectId }}
              search={{ tab: "payments" }}
              className="erp-pay-linkbtn"
            >
              Open project
            </Link>
          ) : null}
          <Link
            to="/companies/$companyId"
            params={{ companyId }}
            search={{ tab: "Payments" }}
            className="erp-pay-linkbtn"
          >
            Company payments
          </Link>
          {canManage && projectId ? (
            <button
              type="button"
              className="erp-pay-linkbtn"
              onClick={() => {
                setDealValue(String(data.dealSize || ""));
                setDealOpen(true);
              }}
            >
              Edit deal
            </button>
          ) : null}
        </div>
      </div>

      <div className="erp-pay-ledger-grid">
        <section className="erp-pay-panel">
          <div className="erp-pay-panel-head">
            <h3>Installment schedule</h3>
            {canManage ? (
              <button type="button" className="erp-pay-cta" onClick={openCreateInstallment}>
                <Plus className="h-3.5 w-3.5" />
                Add installment
              </button>
            ) : null}
          </div>
          {data.installments.length === 0 ? (
            <div className="erp-pay-empty">
              <CalendarClock className="h-4 w-4" />
              No installments on this ledger yet.
            </div>
          ) : (
            <ul>
              {data.installments.map((row) => (
                <li key={row.id} className="erp-pay-item">
                  <div className="min-w-0 flex-1">
                    <strong>{row.label || `Installment ${row.sequence}`}</strong>
                    <div>
                      <span>
                        Due {formatDate(row.dueDate)} · {formatInr(row.amount)}
                        {row.allocationGroupId ? " · Company split" : ""}
                      </span>
                    </div>
                  </div>
                  <Pill tone={installmentTone(row.status)}>{row.status}</Pill>
                  {canManage ? (
                    <>
                      <button type="button" className="erp-pay-iconbtn" onClick={() => openEditInstallment(row)} aria-label="Edit installment">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="erp-pay-iconbtn is-danger"
                        onClick={() => setDeleteInstallmentId(row.id)}
                        aria-label="Delete installment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="erp-pay-panel">
          <div className="erp-pay-panel-head">
            <h3>Payment history</h3>
            {canManage ? (
              <button type="button" className="erp-pay-cta" onClick={openCreatePayment}>
                <Plus className="h-3.5 w-3.5" />
                Record payment
              </button>
            ) : null}
          </div>
          {data.transactions.length === 0 ? (
            <div className="erp-pay-empty">
              <Wallet className="h-4 w-4" />
              No payments recorded on this ledger yet.
            </div>
          ) : (
            <ul>
              {data.transactions.map((tx) => (
                <li key={tx.id} className="erp-pay-item">
                  <div className="min-w-0 flex-1">
                    <strong className="tabular-nums">{formatInr(tx.amount)}</strong>
                    <div>
                      <span>
                        {formatDate(tx.paidDate)}
                        {tx.method ? ` · ${tx.method}` : ""}
                        {tx.createdBy ? ` · ${tx.createdBy}` : ""}
                        {tx.allocationGroupId ? " · Company split" : ""}
                      </span>
                    </div>
                    {tx.note ? <div className="truncate"><span>{tx.note}</span></div> : null}
                  </div>
                  {canManage ? (
                    <>
                      <button type="button" className="erp-pay-iconbtn" onClick={() => openEditPayment(tx)} aria-label="Edit payment">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="erp-pay-iconbtn is-danger"
                        onClick={() => setDeletePaymentId(tx.id)}
                        aria-label="Delete payment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <EntityFormModal
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        title={editingPayment ? "Edit payment" : "Record payment"}
        submitLabel={savingPayment ? "Saving…" : "Save"}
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
              <DatePickerField value={paidDate} onChange={setPaidDate} />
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
        </div>
      </EntityFormModal>

      <EntityFormModal
        open={installmentOpen}
        onOpenChange={setInstallmentOpen}
        title={editingInstallment ? "Edit installment" : "Add installment"}
        submitLabel={savingInstallment ? "Saving…" : "Save"}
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
              <DatePickerField value={instDueDate} onChange={setInstDueDate} />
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
        </div>
      </EntityFormModal>

      <EntityFormModal
        open={dealOpen}
        onOpenChange={setDealOpen}
        title="Edit project deal size"
        submitLabel={savingDeal ? "Saving…" : "Save"}
        onSubmit={() => void saveDeal()}
      >
        <label className="text-xs font-medium">
          Deal size
          <input
            className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={dealValue}
            onChange={(e) => setDealValue(e.target.value)}
            inputMode="decimal"
          />
        </label>
      </EntityFormModal>

      <ConfirmDeleteDialog
        open={Boolean(deletePaymentId)}
        onOpenChange={(open) => {
          if (!open) setDeletePaymentId(null);
        }}
        title="Delete payment?"
        description="This removes the payment from this project ledger."
        onConfirm={() => {
          if (!deletePaymentId) return;
          void deletePayment.mutateAsync(deletePaymentId).then(() => {
            toast.success("Payment deleted");
            setDeletePaymentId(null);
          });
        }}
      />
      <ConfirmDeleteDialog
        open={Boolean(deleteInstallmentId)}
        onOpenChange={(open) => {
          if (!open) setDeleteInstallmentId(null);
        }}
        title="Delete installment?"
        description="This removes the installment from this project schedule."
        onConfirm={() => {
          if (!deleteInstallmentId) return;
          void deleteInstallment.mutateAsync(deleteInstallmentId).then(() => {
            toast.success("Installment deleted");
            setDeleteInstallmentId(null);
          });
        }}
      />
    </div>
  );
}
