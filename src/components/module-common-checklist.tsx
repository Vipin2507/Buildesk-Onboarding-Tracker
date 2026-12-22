import { useMemo, useState } from "react";
import { Ban, Check } from "lucide-react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { EntityFormModal } from "@/components/entity-form-modal";
import { Button } from "@/components/ui/button";
import {
  isYesNoChecklistItem,
  moduleOwnedSectionKeys,
  resolveModuleChecklist,
  type ModuleChecklistKey,
} from "@/data/module-checklists";
import {
  canToggleChecklistPhase,
  isChecklistYes,
  phaseAtToYmd,
  type ChecklistPhase,
} from "@/lib/checklist";
import { cn, formatDate } from "@/lib/utils";
import { useMasterStore, useOnboardingStore, useProjectStore } from "@/stores";
import type { OnboardingChecklistItem } from "@/types";

function aggregateItem(rows: OnboardingChecklistItem[]): OnboardingChecklistItem | null {
  if (rows.length === 0) return null;
  const applicable = rows.filter((row) => !row.notApplicable);
  if (applicable.length === 0) {
    return { ...rows[0]!, notApplicable: true, collected: false, uploaded: false, live: false };
  }
  return {
    ...rows[0]!,
    notApplicable: false,
    collected: applicable.every((row) => row.collected),
    uploaded: applicable.every((row) => row.uploaded),
    live: applicable.every((row) => row.live),
    collectedAt: applicable.every((row) => row.collected)
      ? applicable.map((row) => row.collectedAt).filter(Boolean).sort().at(-1)
      : undefined,
    uploadedAt: applicable.every((row) => row.uploaded)
      ? applicable.map((row) => row.uploadedAt).filter(Boolean).sort().at(-1)
      : undefined,
    liveAt: applicable.every((row) => row.live)
      ? applicable.map((row) => row.liveAt).filter(Boolean).sort().at(-1)
      : undefined,
  };
}

export function ModuleCommonChecklist({
  companyId,
  moduleKey,
}: {
  companyId: string;
  /** When omitted, common Post Sales lines are shown. */
  moduleKey?: ModuleChecklistKey;
}) {
  const catalog = useMasterStore((s) => s.checklistItems);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const applyCommonChecklistChange = useOnboardingStore((s) => s.applyCommonChecklistChange);
  const projects = useProjectStore((s) => s.projects);
  const projectIds = useMemo(
    () => projects.filter((project) => project.companyId === companyId).map((project) => project.id),
    [projects, companyId],
  );

  const commonLines = useMemo(() => {
    const owned = moduleOwnedSectionKeys();
    return catalog
      .filter((item) => item.enabled !== false && item.common === true && item.label.trim())
      .filter((item) => {
        if (moduleKey) {
          const definition = resolveModuleChecklist(moduleKey, catalog);
          return definition ? item.sectionKey === definition.section : false;
        }
        return !owned.has(item.sectionKey);
      })
      .slice()
      .sort((a, b) => a.order - b.order);
  }, [catalog, moduleKey]);

  const rows = useMemo(() => {
    const ids = new Set(projectIds);
    return commonLines.map((line) => {
      const matches = checklistItems.filter(
        (item) =>
          ids.has(item.projectId) && item.section === line.sectionKey && item.label === line.label,
      );
      return {
        line,
        item: aggregateItem(matches),
        actionId: matches[0]?.id,
      };
    });
  }, [checklistItems, commonLines, projectIds]);

  const [phaseDialog, setPhaseDialog] = useState<{
    itemId: string;
    label: string;
    phase: ChecklistPhase;
    mode: "complete" | "edit" | "yes" | "yes-date";
  } | null>(null);
  const [phaseDate, setPhaseDate] = useState("");

  if (commonLines.length === 0) return null;

  function openPhaseDialog(item: OnboardingChecklistItem, phase: ChecklistPhase) {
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

  function openYesNoDialog(item: OnboardingChecklistItem) {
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
    const current = rows.find((row) => row.actionId === phaseDialog.itemId);
    if (!current) return;
    if (phaseDialog.mode === "yes" || phaseDialog.mode === "yes-date") {
      applyCommonChecklistChange(companyId, current.line.sectionKey, current.line.label, {
        action: "yesNo",
        yes: true,
        at: phaseDate,
      });
      toast.success(phaseDialog.mode === "yes-date" ? "Live date updated for every project" : "Marked Yes for every project");
    } else if (phaseDialog.mode === "edit") {
      applyCommonChecklistChange(companyId, current.line.sectionKey, current.line.label, {
        action: "phaseDate",
        phase: phaseDialog.phase,
        at: phaseDate,
      });
      toast.success(`${phaseDialog.phase} date updated for every project`);
    } else {
      applyCommonChecklistChange(companyId, current.line.sectionKey, current.line.label, {
        action: "toggle",
        phase: phaseDialog.phase,
        at: phaseDate,
      });
      toast.success(`Marked ${phaseDialog.phase} for every project`);
    }
    setPhaseDialog(null);
  }

  return (
    <div className="card-soft mb-4 p-4">
      <div className="mb-3">
        <h2 className="text-sm font-semibold">Common steps</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          These lines are shared across every project. Completing one here completes it on all projects.
        </p>
      </div>

      {projectIds.length === 0 ? (
        <p className="text-xs text-muted-foreground">Add a project to complete the common steps.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-1.5 text-left">Checklist item</th>
                <th className="px-2 py-1.5 text-center">Collected</th>
                <th className="px-2 py-1.5 text-center">Uploaded</th>
                <th className="px-2 py-1.5 text-center">Live</th>
                <th className="px-2 py-1.5 text-center">N/A</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ line, item, actionId }) => {
                const na = !!item?.notApplicable;
                const yesNo = isYesNoChecklistItem(catalog, line.sectionKey, line.label);
                return (
                  <tr key={line.id} className={cn("border-t", na && "bg-muted/20")}>
                    <td className={cn("px-3 py-2 font-medium", na && "text-muted-foreground line-through")}>
                      {line.label}
                      <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                        {line.sectionLabel}
                      </span>
                    </td>
                    {!item || !actionId ? (
                      <td colSpan={4} className="px-2 py-2 text-muted-foreground">
                        Loading…
                      </td>
                    ) : yesNo ? (
                      <td colSpan={3} className="px-2 py-2 align-middle">
                        <button
                          type="button"
                          disabled={na}
                          onClick={() => openYesNoDialog({ ...item, id: actionId })}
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
                          ) : null}
                        </button>
                      </td>
                    ) : (
                      (["collected", "uploaded", "live"] as const).map((phase) => {
                        const allowed = !na && canToggleChecklistPhase(item, phase);
                        const at =
                          phase === "collected"
                            ? item.collectedAt
                            : phase === "uploaded"
                              ? item.uploadedAt
                              : item.liveAt;
                        return (
                          <td key={phase} className="px-2 py-2 text-center">
                            <button
                              type="button"
                              disabled={na || (!allowed && !item[phase])}
                              onClick={() => openPhaseDialog({ ...item, id: actionId }, phase)}
                              className={cn(
                                "inline-flex min-h-9 min-w-[4.5rem] flex-col items-center justify-center rounded-md border px-1.5 py-1",
                                (na || (!allowed && !item[phase])) && "cursor-not-allowed opacity-40",
                                !na && item[phase] && "border-success bg-success text-white",
                              )}
                            >
                              {!na && item[phase] ? <Check className="h-3.5 w-3.5" /> : null}
                              {!na && item[phase] && at ? (
                                <span className="text-[9px] leading-tight">{formatDate(at)}</span>
                              ) : null}
                            </button>
                          </td>
                        );
                      })
                    )}
                    {item && actionId ? (
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            applyCommonChecklistChange(companyId, line.sectionKey, line.label, {
                              action: "notApplicable",
                              notApplicable: !na,
                            });
                            toast.success(na ? "Common step marked applicable" : "Common step marked N/A for every project");
                          }}
                          className={cn(
                            "inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[10px]",
                            na ? "bg-muted text-muted-foreground" : "hover:bg-muted/50",
                          )}
                        >
                          <Ban className="h-3 w-3" /> N/A
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
            : "Common step"
        }
        submitLabel={phaseDialog?.mode === "edit" ? "Save date" : "Confirm"}
        onSubmit={confirmPhaseDialog}
      >
        {phaseDialog ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{phaseDialog.label}</span>
              {" · "}
              This updates every project.
            </p>
            <DatePickerField value={phaseDate} onChange={setPhaseDate} placeholder="Type or pick a date" yearsBack={40} yearsForward={1} modal />
            {phaseDialog.mode === "edit" || phaseDialog.mode === "yes-date" ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  const current = rows.find((row) => row.actionId === phaseDialog.itemId);
                  if (!current) return;
                  if (phaseDialog.mode === "yes-date") {
                    applyCommonChecklistChange(companyId, current.line.sectionKey, current.line.label, {
                      action: "yesNo",
                      yes: false,
                    });
                    toast.success("Marked No for every project");
                  } else {
                    applyCommonChecklistChange(companyId, current.line.sectionKey, current.line.label, {
                      action: "toggle",
                      phase: phaseDialog.phase,
                    });
                    toast.success(`Cleared ${phaseDialog.phase} for every project`);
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
    </div>
  );
}
