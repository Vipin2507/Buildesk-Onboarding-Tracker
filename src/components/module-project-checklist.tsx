import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Ban, Check, ChevronRight, Clock } from "lucide-react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { EntityFormModal } from "@/components/entity-form-modal";
import { EntityNotFound } from "@/components/empty-state";
import { PageWrap } from "@/components/page-header";
import { ProgressBar } from "@/components/progress-bar";
import { Button } from "@/components/ui/button";
import { isCommonChecklistItem, isYesNoChecklistItem, resolveModuleChecklist, type ModuleChecklistKey } from "@/data/module-checklists";
import {
  calcChecklistProgress,
  canToggleChecklistPhase,
  countApplicableChecklist,
  isChecklistYes,
  phaseAtToYmd,
  type ChecklistPhase,
} from "@/lib/checklist";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { useActiveUsers, useActivityStore, useCompanyStore, useMasterStore, useOnboardingStore, useProjectStore } from "@/stores";
import { getModuleLabel } from "@/data/module-catalog";
import { formatRelativeTime } from "@/types/common";

export function ModuleProjectChecklist({
  projectId,
  moduleKey,
}: {
  projectId: string;
  moduleKey: ModuleChecklistKey;
}) {
  const catalog = useMasterStore((s) => s.checklistItems);
  const definition = useMemo(
    () => resolveModuleChecklist(moduleKey, catalog)!,
    [moduleKey, catalog],
  );
  const labelKey = definition.steps.flatMap((step) => step.items).join("\n");
  const project = useProjectStore((s) => s.projects.find((row) => row.id === projectId));
  const company = useCompanyStore((s) => s.companies.find((row) => row.id === project?.companyId));
  const allChecklist = useOnboardingStore((s) => s.checklistItems);
  const initChecklistForProject = useOnboardingStore((s) => s.initChecklistForProject);
  const toggleChecklist = useOnboardingStore((s) => s.toggleChecklist);
  const setChecklistYesNo = useOnboardingStore((s) => s.setChecklistYesNo);
  const setChecklistPhaseDate = useOnboardingStore((s) => s.setChecklistPhaseDate);
  const setNotApplicable = useOnboardingStore((s) => s.setChecklistNotApplicable);
  const updateRemarks = useOnboardingStore((s) => s.updateChecklistRemarks);
  const updateAssignment = useOnboardingStore((s) => s.updateChecklistAssignment);
  const activities = useActivityStore((s) => s.activities);
  const users = useActiveUsers();
  const [stepIndex, setStepIndex] = useState(0);
  const [phaseDialog, setPhaseDialog] = useState<{
    itemId: string;
    label: string;
    phase: ChecklistPhase;
    mode: "complete" | "edit" | "yes" | "yes-date";
  } | null>(null);
  const [phaseDate, setPhaseDate] = useState("");

  useEffect(() => {
    initChecklistForProject(projectId);
  }, [projectId, initChecklistForProject, labelKey]);

  const allowed = useMemo(() => new Set(definition.steps.flatMap((step) => step.items)), [definition]);
  const items = useMemo(
    () =>
      allChecklist.filter(
        (item) =>
          item.projectId === projectId &&
          item.section === definition.section &&
          allowed.has(item.label),
      ),
    [allChecklist, projectId, definition.section, allowed],
  );
  const byLabel = useMemo(() => new Map(items.map((item) => [item.label, item])), [items]);
  const progress = calcChecklistProgress(items);
  const step = definition.steps[Math.min(stepIndex, Math.max(definition.steps.length - 1, 0))];
  const stepItems = (step?.items ?? [])
    .map((label) => byLabel.get(label))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const recentActivity = useMemo(
    () =>
      activities
        .filter((activity) => activity.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5),
    [activities, projectId],
  );

  if (!project) {
    return <EntityNotFound entity="Project" listPath="/companies" listLabel="Companies" />;
  }
  if (!step) {
    return (
      <PageWrap>
        <p className="text-sm text-muted-foreground">
          Every line in this checklist is turned off. Turn a step back on from Masters.
        </p>
      </PageWrap>
    );
  }

  const moduleLabel = getModuleLabel(moduleKey);

  function openPhaseDialog(item: (typeof stepItems)[number], phase: ChecklistPhase) {
    if (!canToggleChecklistPhase(item, phase) && !item[phase]) {
      toast.error("Complete prior steps first", { description: "Collected → Uploaded → Live" });
      return;
    }
    const at = phase === "collected" ? item.collectedAt : phase === "uploaded" ? item.uploadedAt : item.liveAt;
    setPhaseDialog({
      itemId: item.id,
      label: item.label,
      phase,
      mode: item[phase] ? "edit" : "complete",
    });
    setPhaseDate(phaseAtToYmd(at) || new Date().toISOString().slice(0, 10));
  }

  function openYesNoDialog(item: (typeof stepItems)[number]) {
    if (item.notApplicable) return;
    setPhaseDialog({
      itemId: item.id,
      label: item.label,
      phase: "live",
      mode: isChecklistYes(item) ? "yes-date" : "yes",
    });
    setPhaseDate(phaseAtToYmd(item.liveAt) || new Date().toISOString().slice(0, 10));
  }

  function confirmPhaseDialog() {
    if (!phaseDialog || !phaseDate) {
      toast.error("Pick a date for this step");
      return;
    }
    if (phaseDialog.mode === "yes" || phaseDialog.mode === "yes-date") {
      setChecklistYesNo(phaseDialog.itemId, true, phaseDate);
      toast.success(phaseDialog.mode === "yes-date" ? "Live date updated" : "Marked Yes");
    } else if (phaseDialog.mode === "edit") {
      setChecklistPhaseDate(phaseDialog.itemId, phaseDialog.phase, phaseDate);
      toast.success(`${phaseDialog.phase} date updated`);
    } else {
      toggleChecklist(phaseDialog.itemId, phaseDialog.phase, "You", phaseDate);
      toast.success(`Marked ${phaseDialog.phase}`);
    }
    setPhaseDialog(null);
  }

  return (
    <PageWrap compact>
      <Button variant="ghost" size="sm" className="-ml-2 mb-2 gap-1.5 text-muted-foreground" asChild>
        <Link
          to="/companies/$companyId/modules/$moduleKey"
          params={{ companyId: project.companyId, moduleKey }}
        >
          <ArrowLeft className="h-4 w-4" /> {moduleLabel}
        </Link>
      </Button>

      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">{project.name}</h1>
          <p className="text-xs text-muted-foreground">
            {company?.name ? `${company.name} · ` : ""}
            {moduleLabel} checklist · separate from Post Sales
          </p>
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">{progress}%</span>
      </div>
      <ProgressBar value={progress} className="mb-3 h-1.5" />

      <div className="card-soft mb-3 p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Current step
            </div>
            <div className="text-sm font-semibold">{step.label}</div>
          </div>
          <div className="text-[10px] text-muted-foreground">
            Step {stepIndex + 1} of {definition.steps.length}
          </div>
        </div>
        <div className="flex items-center gap-0.5 overflow-x-auto pb-0.5">
          {definition.steps.map((entry, index) => {
            const done = index < stepIndex;
            const active = index === stepIndex;
            return (
              <div key={entry.key} className="flex min-w-[88px] flex-1 items-center gap-0.5">
                <button type="button" onClick={() => setStepIndex(index)} className="group flex flex-col items-center gap-1">
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-white",
                      done && "bg-success",
                      active && "bg-primary ring-2 ring-primary/25",
                      !done && !active && "bg-muted text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </div>
                  <span
                    className={cn(
                      "max-w-[88px] text-center text-[9px] leading-tight",
                      active ? "font-semibold" : "text-muted-foreground",
                    )}
                  >
                    {entry.label}
                  </span>
                </button>
                {index < definition.steps.length - 1 ? (
                  <div className="mb-3 h-0.5 flex-1 bg-muted">
                    <div className={cn("h-full bg-success", done ? "w-full" : "w-0")} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-2.5 lg:grid-cols-[240px_1fr]">
        <nav className="card-soft flex h-fit max-w-full gap-0.5 overflow-x-auto p-1.5 lg:block">
          {definition.steps.map((entry, index) => {
            const rows = entry.items
              .map((label) => byLabel.get(label))
              .filter((item): item is NonNullable<typeof item> => Boolean(item));
            const pct = calcChecklistProgress(rows);
            const counts = countApplicableChecklist(rows);
            const active = index === stepIndex;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => setStepIndex(index)}
                className={cn(
                  "relative flex min-w-[8.5rem] shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs lg:min-w-0 lg:w-full",
                  active ? "bg-primary/15 text-primary" : "hover:bg-muted",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{entry.label}</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <ProgressBar value={pct} className="h-1 w-16" />
                    <span className="text-[9px] text-muted-foreground">
                      {counts.done}/{counts.total}
                      {counts.na > 0 ? ` · ${counts.na} N/A` : ""}
                    </span>
                  </div>
                </div>
                <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground lg:block" />
              </button>
            );
          })}
        </nav>

        <div className="card-soft min-w-0 p-3 sm:p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-sm font-semibold">{step.label}</h3>
            <Button
              size="sm"
              className="h-8 w-full gap-1 text-xs sm:w-auto"
              onClick={() => {
                if (stepIndex >= definition.steps.length - 1) {
                  toast.success("Last section of this module checklist");
                  return;
                }
                const next = definition.steps[stepIndex + 1]!;
                setStepIndex(stepIndex + 1);
                toast.success(`Moved to ${next.label}`);
              }}
            >
              Save & Continue <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          {stepItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">Loading this module’s checklist for the project.</p>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {stepItems.map((item) => {
                  const na = !!item.notApplicable;
                  return (
                    <div key={item.id} className={cn("rounded-lg border border-border p-3", na && "bg-muted/30")}>
                      <div className="flex items-start justify-between gap-2">
                        <div className={cn("text-sm font-medium", na && "text-muted-foreground line-through")}>
                          {item.label}
                          {isCommonChecklistItem(catalog, item.section, item.label) ? (
                            <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                              Common
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => setNotApplicable(item.id, !na)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-[11px]"
                        >
                          <Ban className="h-3.5 w-3.5" /> N/A
                        </button>
                      </div>
                      {na ? null : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {isYesNoChecklistItem(catalog, item.section, item.label) ? (
                            <button
                              type="button"
                              onClick={() => openYesNoDialog(item)}
                              className={cn(
                                "inline-flex min-h-10 min-w-[5.5rem] flex-col items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium",
                                isChecklistYes(item)
                                  ? "border-success bg-success text-white"
                                  : "border-input bg-background",
                              )}
                            >
                              {isChecklistYes(item) ? "Yes" : "No"}
                              {isChecklistYes(item) && item.liveAt ? (
                                <span className="text-[9px] font-normal">{formatDate(item.liveAt)}</span>
                              ) : null}
                            </button>
                          ) : (["collected", "uploaded", "live"] as const).map((phase) => {
                            const allowed = canToggleChecklistPhase(item, phase);
                            const at =
                              phase === "collected" ? item.collectedAt : phase === "uploaded" ? item.uploadedAt : item.liveAt;
                            return (
                              <button
                                key={phase}
                                type="button"
                                disabled={!allowed && !item[phase]}
                                onClick={() => openPhaseDialog(item, phase)}
                                className={cn(
                                  "inline-flex min-h-10 min-w-[5.5rem] flex-col items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium capitalize",
                                  item[phase]
                                    ? "border-success bg-success text-white"
                                    : allowed
                                      ? "border-input bg-background"
                                      : "cursor-not-allowed opacity-50",
                                )}
                              >
                                {phase}
                                {item[phase] && at ? (
                                  <span className="text-[9px] font-normal normal-case opacity-90">{formatDate(at)}</span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <input
                        value={item.remarks}
                        onChange={(e) => updateRemarks(item.id, e.target.value)}
                        placeholder={na ? "Why not applicable…" : "Add note…"}
                        className="mt-3 h-10 w-full rounded-lg border bg-background px-3 text-sm"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-hidden rounded-lg border md:block">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1.5 text-left">Checklist item</th>
                      <th className="px-2 py-1.5 text-center">Collected</th>
                      <th className="px-2 py-1.5 text-center">Uploaded</th>
                      <th className="px-2 py-1.5 text-center">Live</th>
                      <th className="px-2 py-1.5 text-center">N/A</th>
                      <th className="px-2 py-1.5 text-left">Assignee</th>
                      <th className="px-2 py-1.5 text-left">Due</th>
                      <th className="px-2 py-1.5 text-left">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stepItems.map((item) => {
                      const na = !!item.notApplicable;
                      return (
                        <tr key={item.id} className={cn("border-t", na && "bg-muted/20")}>
                          <td className={cn("px-3 py-2 font-medium", na && "text-muted-foreground line-through")}>
                            {item.label}
                            {isCommonChecklistItem(catalog, item.section, item.label) ? (
                              <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                Common
                              </span>
                            ) : null}
                          </td>
                          {isYesNoChecklistItem(catalog, item.section, item.label) ? (
                            <td colSpan={3} className="px-2 py-2 align-middle">
                              <button
                                type="button"
                                disabled={na}
                                onClick={() => openYesNoDialog(item)}
                                className={cn(
                                  "mx-auto flex min-h-9 w-full max-w-[15.25rem] flex-col items-center justify-center gap-0.5 rounded-md border px-2 py-1",
                                  na && "cursor-not-allowed opacity-40",
                                  !na && isChecklistYes(item) && "border-success bg-success text-white",
                                  !na && !isChecklistYes(item) && "border-input hover:border-primary",
                                )}
                              >
                                <span className="inline-flex items-center gap-1 text-xs font-medium">
                                  {!na && isChecklistYes(item) ? <Check className="h-3.5 w-3.5" /> : null}
                                  {!na && isChecklistYes(item) ? "Yes" : "No"}
                                </span>
                                {!na && isChecklistYes(item) && item.liveAt ? (
                                  <span className="text-[9px] font-normal leading-tight opacity-90">
                                    {formatDate(item.liveAt)}
                                  </span>
                                ) : !na ? (
                                  <span className="text-[9px] font-normal leading-tight text-muted-foreground">Date</span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground">—</span>
                                )}
                              </button>
                            </td>
                          ) : (["collected", "uploaded", "live"] as const).map((phase) => {
                            const allowed = !na && canToggleChecklistPhase(item, phase);
                            const at =
                              phase === "collected" ? item.collectedAt : phase === "uploaded" ? item.uploadedAt : item.liveAt;
                            return (
                              <td key={phase} className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  disabled={na || (!allowed && !item[phase])}
                                  onClick={() => openPhaseDialog(item, phase)}
                                  className={cn(
                                    "inline-flex min-h-9 min-w-[4.5rem] flex-col items-center justify-center rounded-md border px-1.5 py-1",
                                    (na || (!allowed && !item[phase])) && "cursor-not-allowed opacity-40",
                                    !na && item[phase] && "border-success bg-success text-white",
                                  )}
                                >
                                  {!na && item[phase] ? <Check className="h-3.5 w-3.5" /> : null}
                                  {!na && item[phase] && at ? (
                                    <span className="text-[9px] leading-tight">{formatDate(at)}</span>
                                  ) : !na && allowed ? (
                                    <span className="text-[9px] text-muted-foreground">Date</span>
                                  ) : null}
                                </button>
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => setNotApplicable(item.id, !na)}
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[10px]",
                                na ? "bg-muted text-muted-foreground" : "hover:bg-muted/50",
                              )}
                            >
                              <Ban className="h-3 w-3" /> N/A
                            </button>
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={item.assigneeUserId ?? ""}
                              onChange={(e) =>
                                updateAssignment(item.id, {
                                  assigneeUserId: e.target.value || undefined,
                                  dueDate: item.dueDate,
                                })
                              }
                              className="h-7 w-32 rounded border bg-background px-1.5 text-[11px]"
                            >
                              <option value="">Company manager</option>
                              {users.map((user) => (
                                <option key={user.id} value={user.id}>
                                  {user.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="date"
                              value={item.dueDate ?? ""}
                              onChange={(e) =>
                                updateAssignment(item.id, {
                                  assigneeUserId: item.assigneeUserId,
                                  dueDate: e.target.value || undefined,
                                })
                              }
                              className="h-7 w-28 rounded border bg-background px-1.5 text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              value={item.remarks}
                              onChange={(e) => updateRemarks(item.id, e.target.value)}
                              placeholder={na ? "Why not applicable…" : "Add note…"}
                              className="h-7 w-full rounded border bg-background px-1.5 text-[11px]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {recentActivity.length > 0 ? (
            <div className="mt-4">
              <h4 className="mb-2 text-xs font-semibold text-muted-foreground">Activity log</h4>
              <ol className="relative space-y-2.5 border-l-2 border-border pl-3.5">
                {recentActivity.map((activity) => (
                  <li key={activity.id} className="relative">
                    <span className="absolute -left-[19px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-primary/20" />
                    <div className="text-xs font-medium">{activity.what}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <Clock className="h-2.5 w-2.5" /> {formatRelativeTime(activity.createdAt)} · {activity.who}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      </div>

      <EntityFormModal
        open={!!phaseDialog}
        onOpenChange={(open) => {
          if (!open) setPhaseDialog(null);
        }}
        title={
          phaseDialog
            ? phaseDialog.mode === "yes-date"
              ? "Edit live date"
              : phaseDialog.mode === "yes"
                ? "Mark Yes"
                : phaseDialog.mode === "edit"
                  ? `Edit ${phaseDialog.phase} date`
                  : `Mark ${phaseDialog.phase}`
            : "Checklist step"
        }
        submitLabel={phaseDialog?.mode === "edit" ? "Save date" : "Confirm"}
        onSubmit={confirmPhaseDialog}
      >
        {phaseDialog ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{phaseDialog.label}</span>
              {" · "}
              Pick the date this step happened.
            </p>
            <DatePickerField value={phaseDate} onChange={setPhaseDate} placeholder="Type or pick a date" yearsBack={40} yearsForward={1} modal />
            {phaseDialog.mode === "edit" || phaseDialog.mode === "yes-date" ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  if (phaseDialog.mode === "yes-date") {
                    setChecklistYesNo(phaseDialog.itemId, false);
                    toast.success("Marked No");
                  } else {
                    toggleChecklist(phaseDialog.itemId, phaseDialog.phase);
                    toast.success(`Cleared ${phaseDialog.phase}`);
                  }
                  setPhaseDialog(null);
                }}
              >
                {phaseDialog.mode === "yes-date" ? "Mark No" : "Clear this step"}
              </Button>
            ) : null}
          </div>
        ) : null}
      </EntityFormModal>
    </PageWrap>
  );
}
