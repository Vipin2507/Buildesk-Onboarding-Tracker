import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { EntityFormModal } from "@/components/entity-form-modal";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type InstallmentDialogInitial = {
  id: string;
  amount: number;
  dueDate: string;
};

type InstallmentKind = "deal" | "renewal";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountName: string;
  initial?: InstallmentDialogInitial | null;
  /** Renewal installments are only available after the account is renewed. */
  renewalAllowed?: boolean;
  onSubmit: (input: { amount: number; dueDate: string; kind: InstallmentKind }) => Promise<void>;
};

export function CrmPaymentInstallmentDialog({
  open,
  onOpenChange,
  accountName,
  initial,
  renewalAllowed = false,
  onSubmit,
}: Props) {
  const isEdit = Boolean(initial);
  const today = new Date().toISOString().slice(0, 10);
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [kind, setKind] = useState<InstallmentKind>("deal");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setAmount(String(initial.amount));
      setDueDate(initial.dueDate.slice(0, 10));
    } else {
      setAmount("");
      setDueDate(today);
      setKind(renewalAllowed ? "renewal" : "deal");
    }
  }, [open, initial, today, renewalAllowed]);

  async function handleSubmit() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter a valid installment amount");
      return;
    }
    if (!dueDate) {
      toast.error("Choose a due date");
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ amount: value, dueDate, kind: isEdit ? "deal" : kind });
      onOpenChange(false);
      toast.success(isEdit ? "Installment updated" : "Installment added");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save installment");
    } finally {
      setSaving(false);
    }
  }

  return (
    <EntityFormModal
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? `Edit installment · ${accountName}` : `Add installment · ${accountName}`}
      submitLabel={saving ? "Saving…" : isEdit ? "Save" : "Add installment"}
      submitDisabled={saving}
      onSubmit={() => void handleSubmit()}
    >
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {isEdit
            ? "Update this installment amount or due date."
            : "Add a deal installment against the current contract, or a renewal installment for the next cycle."}
        </p>
        {isEdit ? null : (
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setKind("deal")}
              className={`rounded-lg border px-3 py-2 text-left ${
                kind === "deal" ? "border-primary bg-primary/5" : "border-border"
              }`}
            >
              <span className="block text-sm font-medium">Deal installment</span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                Counts against the current deal.
              </span>
            </button>
            <button
              type="button"
              disabled={!renewalAllowed}
              onClick={() => setKind("renewal")}
              className={`rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
                kind === "renewal" ? "border-primary bg-primary/5" : "border-border"
              }`}
            >
              <span className="block text-sm font-medium">Renewal installment</span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                {renewalAllowed
                  ? "Extra due after the original deal."
                  : "Renew the account before adding this."}
              </span>
            </button>
          </div>
        )}
        <div>
          <Label htmlFor="renewal-installment-amount">Amount (₹)</Label>
          <Input
            id="renewal-installment-amount"
            type="number"
            min={0}
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-1.5"
            autoFocus
          />
        </div>
        <div>
          <Label>Due date</Label>
          <DatePickerField modal className="mt-1.5" value={dueDate} onChange={setDueDate} />
        </div>
      </div>
    </EntityFormModal>
  );
}
