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
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDeleteDialog } from "@/components/entity-form-modal";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { applyErpPaymentsSheet, deleteProject as apiDeleteProject, listProjects } from "@/lib/api";
import {
  buildErpPaymentsSheetPlan,
  downloadErpPaymentsSheetTemplate,
  indianFyLabels,
  leftoverProjectsAfterPaymentsImport,
  parseErpPaymentsSheetFile,
  type ErpPaymentsPickOverrides,
  type ErpPaymentsSheetRawRow,
} from "@/lib/erp-payments-sheet-import";
import { cn, formatInr } from "@/lib/utils";
import { useCompanyStore, useProjectStore } from "@/stores";
import type { Company, Project } from "@/types";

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

function ProjectSearchPicker({
  projects,
  value,
  onChange,
}: {
  projects: Project[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <select
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Choose project</option>
      {projects
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
    </select>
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
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawRows, setRawRows] = useState<ErpPaymentsSheetRawRow[] | null>(null);
  const [picks, setPicks] = useState<ErpPaymentsPickOverrides>({});
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leftoverProjects, setLeftoverProjects] = useState<Project[] | null>(null);
  const [selectedLeftoverIds, setSelectedLeftoverIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const companyOptions = useMemo(
    () => companies.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [companies],
  );
  const fy = indianFyLabels();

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
    setLeftoverProjects(null);
    setSelectedLeftoverIds(new Set());
    setConfirmDeleteOpen(false);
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
            projectId: row.projectId,
            applyToAllProjects: !row.projectId,
            dealValue: row.dealValue,
            dealValueWithGst: row.dealValueWithGst,
            paidAmount: row.paidAmount,
            pendingAmount: row.pendingAmount,
            startDate: row.startDate,
            endDate: row.endDate,
            dueDates: row.dueDates,
            dueAmounts: row.dueAmounts,
            renewalOrNew: row.renewalOrNew || undefined,
            remarks: row.remarks || undefined,
            sheetKind: row.sheetKind,
            sheetHasProjectRows: Boolean(row.projectId) || (row.describedProjectCount ?? 0) > 0,
            nextDueAmount: row.nextDueAmount,
            paymentComplete: row.paymentComplete,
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
      const leftovers = leftoverProjectsAfterPaymentsImport(plan, nextProjects);
      if (leftovers.length > 0) {
        setLeftoverProjects(leftovers);
        setSelectedLeftoverIds(new Set(leftovers.map((project) => project.id)));
        return;
      }
      handleOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bulk update failed");
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelectedLeftovers() {
    const ids = [...selectedLeftoverIds];
    if (ids.length === 0) return;
    setBusy(true);
    try {
      for (const id of ids) {
        await apiDeleteProject({ data: { id } });
        deleteProject(id, { sync: false });
      }
      await refreshCompanies();
      const nextProjects = await listProjects({ data: {} });
      useProjectStore.setState({ projects: nextProjects });
      onSuccess?.();
      toast.success(`Deleted ${ids.length} ${ids.length === 1 ? "project" : "projects"}`);
      handleOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete projects");
    } finally {
      setBusy(false);
      setConfirmDeleteOpen(false);
    }
  }

  const updateCount = plan?.summary.update ?? 0;
  const leftoverGroups = useMemo(() => {
    if (!leftoverProjects) return [];
    const groups = new Map<string, { companyId: string; companyName: string; projects: Project[] }>();
    for (const project of leftoverProjects) {
      const companyName =
        companies.find((company) => company.id === project.companyId)?.name ?? "Company";
      const group = groups.get(project.companyId) ?? {
        companyId: project.companyId,
        companyName,
        projects: [],
      };
      group.projects.push(project);
      groups.set(project.companyId, group);
    }
    return [...groups.values()];
  }, [companies, leftoverProjects]);
  const showingCleanup = Boolean(leftoverProjects && leftoverProjects.length > 0);

  return (
    <>
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="flex max-h-[90vh] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        <AlertDialogHeader className="shrink-0 border-b px-5 py-4 text-left">
          <AlertDialogTitle>
            {showingCleanup ? "Projects not on the sheet" : "Bulk update payments"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {showingCleanup
              ? "These tracker projects were not described on the sheet for their company. Select the ones to delete, or keep them."
              : "Upload the ERP payments sheet. The detailed sheet uses Company, Deal, 25-26, 26-27, Pending, Payment status, Next due date, and Next due amount. Company is either the company name or company / project. Deal is one year. Empty 25-26 means the account started in 26-27; only 25-26 means it is not renewed yet; both years means it was renewed. Next due date is the installment date until the cycle is fully paid, then the renewal date. If the sheet lists a company and its projects, only those described projects are updated. Auto-divide runs only when the sheet mentions the company alone. Multiple next due dates and amounts can be comma-separated in the same order. The older start/end date sheet still works. Recorded payment history stays as it is."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {showingCleanup ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {leftoverProjects?.length ?? 0} remaining{" "}
                  {(leftoverProjects?.length ?? 0) === 1 ? "project" : "projects"} after import
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => {
                    if (!leftoverProjects) return;
                    const allSelected = leftoverProjects.every((project) =>
                      selectedLeftoverIds.has(project.id),
                    );
                    setSelectedLeftoverIds(
                      allSelected ? new Set() : new Set(leftoverProjects.map((project) => project.id)),
                    );
                  }}
                >
                  {leftoverProjects?.every((project) => selectedLeftoverIds.has(project.id))
                    ? "Clear selection"
                    : "Select all"}
                </Button>
              </div>
              {leftoverGroups.map((group) => (
                <div key={group.companyId} className="rounded-lg border">
                  <div className="border-b bg-muted/30 px-3 py-2 text-xs font-medium">
                    {group.companyName}
                  </div>
                  <div className="divide-y">
                    {group.projects.map((project) => {
                      const checked = selectedLeftoverIds.has(project.id);
                      return (
                        <label
                          key={project.id}
                          className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(value) => {
                              setSelectedLeftoverIds((prev) => {
                                const next = new Set(prev);
                                if (value === true) next.add(project.id);
                                else next.delete(project.id);
                                return next;
                              });
                            }}
                          />
                          <span className="font-medium">{project.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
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
                Detailed sheet: company row first, then company / project rows. Deal is one year.
                25-26 and 26-27 received amounts decide whether the account is new, renewed, or not
                renewed yet. Described projects are updated one by one. Auto-divide is used only
                when the sheet mentions the company alone.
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
                      <th className="px-2 py-2">Cycle</th>
                      <th className="px-2 py-2">Deal</th>
                      <th className="px-2 py-2">Received</th>
                      <th className="px-2 py-2">Pending</th>
                      <th className="px-2 py-2">Next due / Renewal</th>
                      <th className="px-2 py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.rows.map((row) => {
                      return (
                        <tr key={row.rowNumber} className="border-b align-top last:border-0">
                          <td className="px-2 py-2 tabular-nums">{row.rowNumber}</td>
                          <td className="px-2 py-2 font-medium">
                            {row.projectName ? `${row.client} / ${row.projectName}` : row.client || "—"}
                          </td>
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
                                {row.projectName && (picks[row.rowNumber]?.companyId || row.companyId) ? (
                                  <ProjectSearchPicker
                                    projects={projects.filter(
                                      (project) =>
                                        project.companyId ===
                                        (picks[row.rowNumber]?.companyId ?? row.companyId),
                                    )}
                                    value={picks[row.rowNumber]?.projectId ?? row.projectId ?? ""}
                                    onChange={(projectId) => {
                                      setPicks((prev) => ({
                                        ...prev,
                                        [row.rowNumber]: {
                                          ...prev[row.rowNumber],
                                          companyId:
                                            prev[row.rowNumber]?.companyId ?? row.companyId,
                                          projectId: projectId || undefined,
                                        },
                                      }));
                                    }}
                                  />
                                ) : null}
                                {row.action === "update" ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    {row.projectName
                                      ? "Updates this project only"
                                      : `Auto-divides across ${row.projectCount ?? 0} ${
                                          (row.projectCount ?? 0) === 1 ? "project" : "projects"
                                        }`}
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            {row.sheetKind === "detailed"
                              ? row.cycle === "new"
                                ? `New ${fy.current}`
                                : row.cycle === "renewed"
                                  ? "Renewed"
                                  : row.cycle === "not_renewed"
                                    ? "Not renewed"
                                    : "—"
                              : (row.years ?? "—")}
                          </td>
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
                            {row.dueDates.length > 0 ? (
                              <div className="space-y-0.5">
                                {row.dueDates.map((date, index) => {
                                  const amount = row.dueAmounts[index];
                                  const label =
                                    row.paymentComplete || (!row.sheetKind && !row.multiYear)
                                      ? "Renewal"
                                      : "Due";
                                  return (
                                    <div key={`${date}-${index}`}>
                                      {label} {date}
                                      {amount != null ? ` · ${formatInr(amount)}` : ""}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              "—"
                            )}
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
                                ? row.projectName
                                  ? `${row.companyName} / ${row.projectName}`
                                  : `${row.companyName} · auto-divide ${row.projectCount ?? 0} projects`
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
            </>
          )}
        </div>

        <AlertDialogFooter className="shrink-0 border-t px-5 py-3">
          {showingCleanup ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => handleOpenChange(false)}
              >
                Keep remaining projects
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy || selectedLeftoverIds.size === 0}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                {busy
                  ? "Deleting…"
                  : `Delete ${selectedLeftoverIds.size} ${
                      selectedLeftoverIds.size === 1 ? "project" : "projects"
                    }`}
              </Button>
            </>
          ) : (
            <>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <Button disabled={busy || updateCount === 0} onClick={() => void applyImport()}>
                {busy ? "Updating…" : `Update ${updateCount} rows`}
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <ConfirmDeleteDialog
      open={confirmDeleteOpen}
      onOpenChange={setConfirmDeleteOpen}
      title="Delete remaining projects?"
      description={`This removes ${selectedLeftoverIds.size} tracker ${
        selectedLeftoverIds.size === 1 ? "project" : "projects"
      } that were not described on the payments sheet.`}
      onConfirm={() => void deleteSelectedLeftovers()}
    />
    </>
  );
}
