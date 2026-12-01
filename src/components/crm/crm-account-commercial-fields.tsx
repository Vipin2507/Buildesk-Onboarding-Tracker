import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";

import { DatePickerField } from "@/components/date-picker-field";
import {
  buildInstallmentSchedule,
  calcDealExGst,
  calcDealInclGstFromPerUser,
  calcGstAmount,
  calcInstallmentAmount,
  calcValuePerUserExGst,
  installmentBaseAmount,
  originalInstallments,
  renewalInstallments,
  roundMoney,
  sumInstallments,
  validateInstallmentTotal,
} from "@/lib/crm-account-commercial";
import { cn, formatDate } from "@/lib/utils";
import type { CrmAccountFormValues } from "@/components/crm/crm-account-form";

type CommercialDriver =
  | "dealSize"
  | "gstPercent"
  | "valuePerUser"
  | "usersPurchased"
  | "pendingAmount"
  | "installmentCount"
  | "installmentAmount";

function fieldClass(hasError?: boolean, readOnly?: boolean) {
  return cn(
    "mt-1.5 h-9 w-full rounded-lg border border-border/80 bg-background px-3 text-sm outline-none transition-[box-shadow,border-color] duration-200",
    "focus:border-primary/45 focus:ring-2 focus:ring-primary/20",
    hasError && "border-destructive focus:border-destructive focus:ring-destructive/25",
    readOnly && "cursor-default bg-muted/40 text-muted-foreground",
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-[11px] text-destructive">{message}</p>;
}

function Label({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block min-h-8 text-[11px] font-medium leading-4 text-muted-foreground">
      {children}
      {required ? <span className="text-destructive"> *</span> : null}
    </label>
  );
}

export function CrmAccountCommercialFields({
  form,
  allowRenewalInstallments = true,
}: {
  form: UseFormReturn<CrmAccountFormValues>;
  allowRenewalInstallments?: boolean;
}) {
  const errors = form.formState.errors;
  const driverRef = useRef<CommercialDriver | null>(null);

  const usersPurchased = Number(form.watch("usersPurchased")) || 0;
  const dealSize = Number(form.watch("dealSize")) || 0;
  const gstPercent = Number(form.watch("gstPercent")) || 0;
  const valuePerUser = Number(form.watch("valuePerUser")) || 0;
  const pendingAmount = Number(form.watch("pendingAmount")) || 0;
  const installmentCount = Number(form.watch("installmentCount")) || 0;
  const installmentAmount = Number(form.watch("installmentAmount")) || 0;
  const startDate = form.watch("startDate") ?? "";
  const installments = form.watch("installments") ?? [];
  const paymentReceived = Math.max(0, roundMoney(dealSize - pendingAmount));
  const dealExGst = calcDealExGst(dealSize, gstPercent);
  const gstAmount = calcGstAmount(dealSize, gstPercent);
  const installmentTarget = installmentBaseAmount(dealSize, pendingAmount);
  const originalRows = originalInstallments(installments);
  const renewalRows = renewalInstallments(installments);
  const installmentTotal = sumInstallments(originalRows);
  const installmentCheck =
    originalRows.length > 0 && installmentTarget > 0
      ? validateInstallmentTotal(dealSize, pendingAmount, installments)
      : null;

  function setCommercial(
    patch: Partial<CrmAccountFormValues>,
    opts?: { shouldValidate?: boolean },
  ) {
    const validate = opts?.shouldValidate ?? false;
    for (const [key, value] of Object.entries(patch)) {
      form.setValue(key as keyof CrmAccountFormValues, value as never, {
        shouldDirty: true,
        shouldValidate: validate,
      });
    }
  }

  function syncInstallments(count: number, amountEach?: number) {
    const base = installmentBaseAmount(dealSize, pendingAmount);
    const rows = buildInstallmentSchedule({
      totalAmount: base,
      count,
      startDate,
      amountEach,
    });
    setCommercial({
      installmentCount: count,
      installments: [...rows, ...renewalInstallments(installments)],
      installmentAmount:
        amountEach ?? (rows[0]?.amount ?? calcInstallmentAmount(base, count)),
    });
  }

  useEffect(() => {
    const driver = driverRef.current;
    if (!driver) return;

    if (driver === "dealSize" || driver === "usersPurchased" || driver === "gstPercent") {
      const nextPerUser = calcValuePerUserExGst(dealSize, gstPercent, usersPurchased);
      if (nextPerUser !== valuePerUser) {
        setCommercial({ valuePerUser: nextPerUser });
      }
    }

    if (driver === "valuePerUser") {
      const nextDeal = calcDealInclGstFromPerUser(valuePerUser, usersPurchased, gstPercent);
      if (nextDeal !== dealSize) {
        setCommercial({ dealSize: nextDeal });
      }
    }

    if (
      driver === "dealSize" ||
      driver === "pendingAmount" ||
      driver === "installmentCount" ||
      driver === "installmentAmount"
    ) {
      if (installmentCount > 0) {
        const amountEach = driver === "installmentAmount" ? installmentAmount : undefined;
        syncInstallments(installmentCount, amountEach);
      }
    }

    driverRef.current = null;
  }, [
    dealSize,
    gstPercent,
    usersPurchased,
    valuePerUser,
    pendingAmount,
    installmentCount,
    installmentAmount,
    startDate,
  ]);

  function markDriver(driver: CommercialDriver) {
    driverRef.current = driver;
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 [&>*]:min-w-0">
        <div>
          <Label required>Users purchased</Label>
          <input
            type="number"
            min={1}
            step={1}
            {...form.register("usersPurchased", {
              valueAsNumber: true,
              onChange: () => markDriver("usersPurchased"),
            })}
            className={fieldClass(!!errors.usersPurchased)}
          />
          <FieldError message={errors.usersPurchased?.message} />
        </div>
        <div>
          <Label required>Total deal value incl. GST (₹)</Label>
          <input
            type="number"
            min={0}
            step="any"
            {...form.register("dealSize", {
              valueAsNumber: true,
              onChange: () => markDriver("dealSize"),
            })}
            className={fieldClass(!!errors.dealSize)}
          />
          <FieldError message={errors.dealSize?.message} />
        </div>
        <div>
          <Label required>GST %</Label>
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            {...form.register("gstPercent", {
              valueAsNumber: true,
              onChange: () => markDriver("gstPercent"),
            })}
            className={fieldClass(!!errors.gstPercent)}
          />
          <FieldError message={errors.gstPercent?.message} />
        </div>
        <div>
          <Label>Value per user excl. GST (₹)</Label>
          <input
            type="number"
            min={0}
            step="any"
            {...form.register("valuePerUser", {
              valueAsNumber: true,
              onChange: () => markDriver("valuePerUser"),
            })}
            className={fieldClass(!!errors.valuePerUser)}
          />
          <FieldError message={errors.valuePerUser?.message} />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Based on taxable value (deal excl. GST) ÷ users purchased.
          </p>
        </div>
        <div>
          <Label>Taxable value ex-GST (₹)</Label>
          <input readOnly value={dealExGst} className={fieldClass(false, true)} tabIndex={-1} />
        </div>
        <div>
          <Label>GST amount (₹)</Label>
          <input readOnly value={gstAmount} className={fieldClass(false, true)} tabIndex={-1} />
        </div>
        <div>
          <Label>Pending amount incl. GST (₹)</Label>
          <input
            type="number"
            min={0}
            step="any"
            {...form.register("pendingAmount", {
              valueAsNumber: true,
              onChange: () => markDriver("pendingAmount"),
            })}
            className={fieldClass(!!errors.pendingAmount)}
          />
          <FieldError message={errors.pendingAmount?.message} />
        </div>
        <div>
          <Label>Payment received (₹)</Label>
          <input
            readOnly
            value={paymentReceived}
            className={fieldClass(false, true)}
            tabIndex={-1}
          />
        </div>
        <div>
          <Label required>Start date</Label>
          <DatePickerField
            modal
            className="mt-1.5"
            value={startDate}
            onChange={(v) => {
              form.setValue("startDate", v, { shouldValidate: true, shouldDirty: true });
              if (installmentCount > 0) {
                markDriver("installmentCount");
              }
            }}
          />
          <FieldError message={errors.startDate?.message} />
        </div>
        <div>
          <Label required>End date</Label>
          <DatePickerField
            modal
            className="mt-1.5"
            value={form.watch("endDate") ?? ""}
            onChange={(v) =>
              form.setValue("endDate", v, { shouldValidate: true, shouldDirty: true })
            }
          />
          <FieldError message={errors.endDate?.message} />
        </div>
      </div>

      <div className="rounded-lg border border-dashed bg-muted/10 p-4">
        <div className="mb-3 text-xs font-semibold">Installment plan</div>
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2 [&>*]:min-w-0">
          <div>
            <Label>No. of installments</Label>
            <input
              type="number"
              min={0}
              step={1}
              {...form.register("installmentCount", {
                valueAsNumber: true,
                onChange: (e) => {
                  markDriver("installmentCount");
                  const count = Math.max(0, Math.floor(Number(e.target.value) || 0));
                  if (count === 0) {
                    setCommercial({
                      installments: renewalInstallments(installments),
                      installmentAmount: 0,
                    });
                  }
                },
              })}
              className={fieldClass(!!errors.installmentCount)}
            />
            <FieldError message={errors.installmentCount?.message} />
          </div>
          <div>
            <Label>Installment value (₹)</Label>
            <input
              type="number"
              min={0}
              step="any"
              {...form.register("installmentAmount", {
                valueAsNumber: true,
                onChange: () => markDriver("installmentAmount"),
              })}
              className={fieldClass(!!errors.installmentAmount)}
            />
            <FieldError message={errors.installmentAmount?.message} />
            <p className="mt-1 text-[10px] text-muted-foreground">
              Installments are scheduled against pending amount
              {pendingAmount <= 0 && dealSize > 0 ? " (using full deal value incl. GST)" : ""}.
            </p>
          </div>
        </div>

        {originalRows.length > 0 ? (
          <div className="mt-3 overflow-hidden rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 text-left font-medium">#</th>
                  <th className="px-2 py-1.5 text-left font-medium">Amount (₹)</th>
                  <th className="px-2 py-1.5 text-left font-medium">Due date</th>
                </tr>
              </thead>
              <tbody>
                {originalRows.map((row, index) => (
                  <tr key={row.id ?? `orig-${index}`} className="border-t">
                    <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{index + 1}</td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.amount}
                        onChange={(e) => {
                          const nextOriginal = [...originalRows];
                          nextOriginal[index] = {
                            ...nextOriginal[index],
                            amount: roundMoney(Number(e.target.value) || 0),
                          };
                          setCommercial({ installments: [...nextOriginal, ...renewalRows] });
                          void form.trigger("installments");
                        }}
                        className={cn(fieldClass(), "mt-0 h-8")}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <DatePickerField
                        compact
                        modal
                        value={row.dueDate}
                        onChange={(v) => {
                          const nextOriginal = [...originalRows];
                          nextOriginal[index] = { ...nextOriginal[index], dueDate: v };
                          setCommercial({ installments: [...nextOriginal, ...renewalRows] });
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div
              className={cn(
                "border-t px-2 py-1.5 text-[10px]",
                installmentCheck && !installmentCheck.ok
                  ? "bg-destructive/10 text-destructive"
                  : "bg-muted/20 text-muted-foreground",
              )}
            >
              Total scheduled: ₹{installmentTotal.toLocaleString("en-IN")}
              {installmentTarget > 0 ? (
                <>
                  {" "}
                  / ₹{installmentTarget.toLocaleString("en-IN")} (incl. GST)
                </>
              ) : null}
              {" · "}
              First due {originalRows[0]?.dueDate ? formatDate(originalRows[0].dueDate) : "—"}
              {installmentCheck && !installmentCheck.ok ? (
                <div className="mt-1 font-medium">{installmentCheck.message}</div>
              ) : null}
              <FieldError message={errors.installments?.message} />
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Set the number of installments to generate due dates from the contract start date.
          </p>
        )}
      </div>

      <div className="rounded-lg border border-dashed border-violet-500/30 bg-violet-500/5 p-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="text-xs font-semibold">Renewal installments</div>
          {allowRenewalInstallments ? (
            <button
              type="button"
              className="text-[11px] font-medium text-primary hover:underline"
              onClick={() => {
                const today = new Date().toISOString().slice(0, 10);
                const lastDue =
                  renewalRows[renewalRows.length - 1]?.dueDate ||
                  originalRows[originalRows.length - 1]?.dueDate ||
                  startDate ||
                  today;
                const nextDue = lastDue ? lastDue : today;
                setCommercial({
                  installments: [
                    ...originalRows,
                    ...renewalRows,
                    { amount: 0, dueDate: nextDue, kind: "renewal" },
                  ],
                });
              }}
            >
              + Add installment
            </button>
          ) : null}
        </div>
        <p className="mb-2 text-[10px] text-muted-foreground">
          {allowRenewalInstallments
            ? "Schedule extra dues after the original deal is paid. These are not counted against deal value."
            : "Renew this account from Payments before adding a renewal installment."}
        </p>
        {renewalRows.length > 0 ? (
          <div className="overflow-hidden rounded-lg border bg-background">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 text-left font-medium">#</th>
                  <th className="px-2 py-1.5 text-left font-medium">Amount (₹)</th>
                  <th className="px-2 py-1.5 text-left font-medium">Due date</th>
                  <th className="px-2 py-1.5 text-right font-medium"> </th>
                </tr>
              </thead>
              <tbody>
                {renewalRows.map((row, index) => (
                  <tr key={row.id ?? `ren-${index}`} className="border-t">
                    <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{index + 1}</td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.amount}
                        onChange={(e) => {
                          const nextRenewal = [...renewalRows];
                          nextRenewal[index] = {
                            ...nextRenewal[index],
                            amount: roundMoney(Number(e.target.value) || 0),
                          };
                          setCommercial({ installments: [...originalRows, ...nextRenewal] });
                        }}
                        className={cn(fieldClass(), "mt-0 h-8")}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <DatePickerField
                        compact
                        modal
                        value={row.dueDate}
                        onChange={(v) => {
                          const nextRenewal = [...renewalRows];
                          nextRenewal[index] = { ...nextRenewal[index], dueDate: v };
                          setCommercial({ installments: [...originalRows, ...nextRenewal] });
                        }}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        className="text-[11px] text-destructive hover:underline"
                        onClick={() => {
                          setCommercial({
                            installments: [
                              ...originalRows,
                              ...renewalRows.filter((_, i) => i !== index),
                            ],
                          });
                        }}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t bg-muted/20 px-2 py-1.5 text-[10px] text-muted-foreground">
              Renewal total: ₹{sumInstallments(renewalRows).toLocaleString("en-IN")}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            No renewal installments yet. Add dues for the next billing cycle.
          </p>
        )}
      </div>
    </div>
  );
}
