import { useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { applyErpPaymentsSheet, listProjects } from "@/lib/api";
import {
  buildErpPaymentsSheetPlan,
  downloadErpPaymentsSheetTemplate,
  parseErpPaymentsSheetFile,
  type ErpPaymentsPickOverrides,
  type ErpPaymentsSheetRawRow,
} from "@/lib/erp-payments-sheet-import";
import { cn, formatInr } from "@/lib/utils";
import { useCompanyStore, useProjectStore } from "@/stores";
import type { Company } from "@/types";

function CompanySearchPicker({
  companies,
  value,
  skipped,
  onChange,
}: {
  companies: Company[];
  value: string;
  skipped: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = companies.find((company) => company.id === value);
  const label = skipped ? "Skip this row" : (selected?.name ?? "Choose company");

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "h-8 w-full min-w-[14rem] justify-between px-2 text-xs font-normal",
            !selected && !skipped && "text-muted-foreground",
          )}
        >
          <span className="truncate">{label}</span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(22rem,var(--radix-popover-trigger-width))] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search company or city…" className="h-9 text-xs" />
          <CommandList className="max-h-56">
            <CommandEmpty className="py-4 text-xs">No companies found</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="skip this row"
                onSelect={() => {
                  onChange("__skip__");
                  setOpen(false);
                }}
                className="text-xs text-muted-foreground"
              >
                <Check className={cn("mr-2 h-3.5 w-3.5", skipped ? "opacity-100" : "opacity-0")} />
                Skip this row
              </CommandItem>
              {companies.map((company) => (
                <CommandItem
                  key={company.id}
                  value={`${company.name} ${company.city ?? ""}`}
                  onSelect={() => {
                    onChange(company.id);
                    setOpen(false);
                  }}
                  className="text-xs"
                >
                  <Check
                    className={cn(
                      "mr-2 h-3.5 w-3.5 text-primary",
                      value === company.id && !skipped ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{company.name}</span>
                    {company.city ? (
                      <span className="block truncate text-[10px] text-muted-foreground">{company.city}</span>
                    ) : null}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function ErpPaymentsBulkUpdateModal({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const companies = useCompanyStore((s) => s.companies);
  const refreshCompanies = useCompanyStore((s) => s.refreshCompaniesFromServer);
  const projects = useProjectStore((s) => s.projects);
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawRows, setRawRows] = useState<ErpPaymentsSheetRawRow[] | null>(null);
  const [picks, setPicks] = useState<ErpPaymentsPickOverrides>({});
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const companyOptions = useMemo(
    () => companies.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [companies],
  );

  const plan = useMemo(() => {
    if (!rawRows) return null;
    return buildErpPaymentsSheetPlan(rawRows, companies, projects, picks);
  }, [rawRows, companies, projects, picks]);

  function reset() {
    setFileName(null);
    setRawRows(null);
    setPicks({});
    setParseError(null);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setParseError(null);
    setRawRows(null);
    setPicks({});
    setFileName(file.name);
    try {
      const rows = await parseErpPaymentsSheetFile(file);
      setRawRows(rows);
      const preview = buildErpPaymentsSheetPlan(rows, companies, projects, {});
      if (preview.summary.update === 0) {
        toast.message("No rows matched yet", {
          description: "Pick the company for unmatched rows, or check the client names.",
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read the sheet";
      setParseError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function applyImport() {
    if (!plan) return;
    const rows = plan.rows.filter((row) => row.action === "update" && row.companyId);
    if (rows.length === 0) {
      toast.error("No matched rows to update");
      return;
    }
    setBusy(true);
    try {
      const result = await applyErpPaymentsSheet({
        data: {
          rows: rows.map((row) => ({
            companyId: row.companyId!,
            applyToAllProjects: true,
            dealValue: row.dealValue,
            dealValueWithGst: row.dealValueWithGst,
            paidAmount: row.paidAmount,
            pendingAmount: row.pendingAmount,
            startDate: row.startDate,
            endDate: row.endDate,
            dueDates: row.dueDates,
            renewalOrNew: row.renewalOrNew || undefined,
            remarks: row.remarks || undefined,
          })),
        },
      });
      await refreshCompanies();
      const nextProjects = await listProjects({ data: {} });
      useProjectStore.setState({ projects: nextProjects });
      toast.success(
        `Updated ${result.updatedCompanies} companies and ${result.updatedProjects} projects`,
      );
      onSuccess?.();
      handleOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bulk update failed");
    } finally {
      setBusy(false);
    }
  }

  const updateCount = plan?.summary.update ?? 0;

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="flex max-h-[90vh] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        <AlertDialogHeader className="shrink-0 border-b px-5 py-4 text-left">
          <AlertDialogTitle>Bulk update payments</AlertDialogTitle>
          <AlertDialogDescription>
            Upload the ERP payments sheet. Start date and End date are read as DD-MM-YYYY. Company Name matches the company. Deal value with GST,
            paid amount, and pending amount are split equally across that company’s projects. Deals
            longer than one year are divided by the number of years. Multi-year deals keep the next
            payment due dates; one-year deals keep the renewal date. Recorded payment history stays
            as it is.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => downloadErpPaymentsSheetTemplate()}>
              <Download className="h-3.5 w-3.5" />
              Download template
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              Choose file
            </Button>
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            {fileName ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {fileName}
              </span>
            ) : null}
          </div>

          {parseError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {parseError}
            </div>
          ) : null}

          {!plan && !parseError ? (
            <button
              type="button"
              className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-4 py-10 text-center hover:bg-muted/35"
              onClick={() => inputRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void onFile(event.dataTransfer.files?.[0]);
              }}
            >
              <Upload className="mb-2 h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium">Drop the payments Excel file here</p>
              <p className="mt-1 max-w-xl text-[11px] text-muted-foreground">
                Company Name matches the company. Deal value with GST, paid amount, and pending
                amount are divided equally among the company’s projects. If the start and end dates
                span more than one year, those amounts are also divided by the number of years.
              </p>
            </button>
          ) : null}

          {plan ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Update", value: plan.summary.update },
                  { label: "Need pick", value: plan.summary.pick },
                  { label: "Skip", value: plan.summary.skip },
                  { label: "Error", value: plan.summary.error },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border bg-muted/20 px-3 py-2 text-center">
                    <div className="text-lg font-semibold tabular-nums">{item.value}</div>
                    <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{item.label}</div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[1080px] text-left text-xs">
                  <thead className="border-b bg-muted/30 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2">Row</th>
                      <th className="px-2 py-2">Company</th>
                      <th className="px-2 py-2">Match</th>
                      <th className="px-2 py-2">Years</th>
                      <th className="px-2 py-2">Deal with GST / project</th>
                      <th className="px-2 py-2">Paid / project</th>
                      <th className="px-2 py-2">Pending / project</th>
                      <th className="px-2 py-2">Next due / Renewal</th>
                      <th className="px-2 py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.rows.map((row) => {
                      return (
                        <tr key={row.rowNumber} className="border-b align-top last:border-0">
                          <td className="px-2 py-2 tabular-nums">{row.rowNumber}</td>
                          <td className="px-2 py-2 font-medium">{row.client || "—"}</td>
                          <td className="px-2 py-2">
                            {row.action === "pick" || row.action === "update" ? (
                              <div className="grid gap-1">
                                <CompanySearchPicker
                                  companies={companyOptions}
                                  skipped={Boolean(picks[row.rowNumber]?.skip)}
                                  value={picks[row.rowNumber]?.companyId ?? row.companyId ?? ""}
                                  onChange={(value) => {
                                    setPicks((prev) => ({
                                      ...prev,
                                      [row.rowNumber]:
                                        value === "__skip__"
                                          ? { skip: true }
                                          : { companyId: value || undefined },
                                    }));
                                  }}
                                />
                                {row.action === "update" ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    Applies to all {row.projectCount ?? 0}{" "}
                                    {(row.projectCount ?? 0) === 1 ? "project" : "projects"}
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2 tabular-nums">{row.years ?? "—"}</td>
                          <td className="px-2 py-2 tabular-nums">
                            {row.projectDealWithGst != null ? formatInr(row.projectDealWithGst) : "—"}
                          </td>
                          <td className="px-2 py-2 tabular-nums">
                            {row.projectPaidAmount != null ? formatInr(row.projectPaidAmount) : "—"}
                          </td>
                          <td className="px-2 py-2 tabular-nums">
                            {row.projectPendingAmount != null ? formatInr(row.projectPendingAmount) : "—"}
                          </td>
                          <td className="px-2 py-2">
                            {row.nextDueDate
                              ? `${row.multiYear ? "Due" : "Renewal"} ${row.nextDueDate}`
                              : "—"}
                          </td>
                          <td className="px-2 py-2">
                            <span
                              className={cn(
                                row.action === "update" && "text-emerald-600",
                                row.action === "pick" && "text-amber-700 dark:text-amber-400",
                                row.action === "error" && "text-destructive",
                                row.action === "skip" && "text-muted-foreground",
                              )}
                            >
                              {row.action === "update"
                                ? `${row.companyName} · all projects`
                                : row.reason}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>

        <AlertDialogFooter className="shrink-0 border-t px-5 py-3">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button disabled={busy || updateCount === 0} onClick={() => void applyImport()}>
            {busy ? "Updating…" : `Update ${updateCount} rows`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
