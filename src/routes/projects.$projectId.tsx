import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  ArrowRight,
  Clock,
  ChevronRight,
  ArrowLeft,
  Rocket,
  Ban,
  Pencil,
  CheckCheck,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { AnimatedSection, PageWrap } from "@/components/page-header";
import {
  DesignTicketPageHeader,
  DesignTicketTabNav,
  TICKET_EASE,
} from "@/components/design-ticket/design-ticket-shared";
import { ProgressBar } from "@/components/progress-bar";
import { ProjectDocumentsPanel } from "@/components/project-documents-panel";
import { ProjectFilesPanel } from "@/components/project-files-panel";
import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import { DatePickerField } from "@/components/date-picker-field";
import { Button } from "@/components/ui/button";
import { EntityNotFound } from "@/components/empty-state";
import { DetailPageSkeleton } from "@/components/loading-skeleton";
import { EntityFormModal } from "@/components/entity-form-modal";
import {
  ProjectFormModal,
  formValuesToProjectPatch,
  type ProjectAdminFormValues,
} from "@/components/project-form-modal";
import { useDetailLoading } from "@/hooks/use-detail-loading";
import {
  useCompanyStore,
  useProjectStore,
  useOnboardingStore,
  useActivityStore,
  useActiveUsers,
  useMasterStore,
  calcProjectProgress,
} from "@/stores";
import { ONBOARDING_STEPS, ONBOARDING_SECTIONS } from "@/data/constants";
import {
  isCommonChecklistItem,
  isYesNoChecklistItem,
  matchesPostSalesChecklist,
  MODULE_CHECKLIST_KEYS,
  postSalesLabelsFromCatalog,
} from "@/data/module-checklists";
import { ModuleProjectChecklist } from "@/components/module-project-checklist";
import { formatRelativeTime } from "@/types/common";
import type { ChecklistPhase } from "@/types";
import {
  calcChecklistProgress,
  canToggleChecklistPhase,
  countApplicableChecklist,
  isChecklistYes,
  phaseAtToYmd,
} from "@/lib/checklist";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

type OnboardingSectionKey = (typeof ONBOARDING_SECTIONS)[number]["key"];

const STEP_TO_SECTION: OnboardingSectionKey[] = [
  "project", // 0 Project Details
  "project", // 1 Other Charges
  "unit", // 2 Unit Configuration
  "customer", // 3 Customer Data Upload
  "payment", // 4 Payment Data Upload
  "documents", // 5 Documents Upload
  "integrations", // 6 Payment Plan / Integrations
  "golive", // 7 Review & Complete
];

const SECTION_TO_STEP: Record<OnboardingSectionKey, number> = {
  project: 0,
  unit: 2,
  customer: 3,
  payment: 4,
  documents: 5,
  vendor: 5,
  integrations: 6,
  golive: 7,
};

function sectionForStep(step: number): OnboardingSectionKey {
  return STEP_TO_SECTION[Math.max(0, Math.min(step, STEP_TO_SECTION.length - 1))] ?? "project";
}

function stepForSection(sectionKey: string): number {
  return SECTION_TO_STEP[sectionKey as OnboardingSectionKey] ?? 0;
}

const searchSchema = z.object({
  tab: z
    .enum(["onboarding", "documents", "files", "payments"])
    .or(z.literal("progress").transform(() => "onboarding" as const))
    .optional()
    .default("onboarding"),
  module: z.enum(MODULE_CHECKLIST_KEYS).optional(),
});

export const Route = createFileRoute("/projects/$projectId")({
  validateSearch: (search) => searchSchema.parse(search),
  component: ProjectDetailPage,
});

function ProjectDetailPage() {
  const { projectId } = Route.useParams();
  const { tab, module: checklistModule } = Route.useSearch();
  const navigate = useNavigate({ from: "/projects/$projectId" });
  const loading = useDetailLoading();

  const project = useProjectStore((s) => s.projects.find((p) => p.id === projectId));
  const company = useCompanyStore((s) => s.companies.find((c) => c.id === project?.companyId));
  const allChecklist = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);
  const postSalesLabels = useMemo(
    () => postSalesLabelsFromCatalog(masterChecklist),
    [masterChecklist],
  );
  const allCharges = useOnboardingStore((s) => s.otherCharges);
  const allActivities = useActivityStore((s) => s.activities);
  const users = useActiveUsers();
  const checklist = useMemo(
    () =>
      allChecklist.filter(
        (i) => i.projectId === projectId && matchesPostSalesChecklist(i, postSalesLabels),
      ),
    [allChecklist, projectId, postSalesLabels],
  );
  const progress = useMemo(
    () => calcProjectProgress(projectId, allChecklist),
    [projectId, allChecklist],
  );
  const canGoLive = useMemo(() => {
    const goliveItems = checklist.filter((i) => i.section === "golive");
    return (
      goliveItems.length > 0 &&
      goliveItems.every((i) => i.notApplicable || (i.collected && i.uploaded && i.live))
    );
  }, [checklist]);
  const toggleChecklist = useOnboardingStore((s) => s.toggleChecklist);
  const setChecklistYesNo = useOnboardingStore((s) => s.setChecklistYesNo);
  const setChecklistPhaseDate = useOnboardingStore((s) => s.setChecklistPhaseDate);
  const setNotApplicable = useOnboardingStore((s) => s.setChecklistNotApplicable);
  const updateRemarks = useOnboardingStore((s) => s.updateChecklistRemarks);
  const updateAssignment = useOnboardingStore((s) => s.updateChecklistAssignment);
  const initChecklistForProject = useOnboardingStore((s) => s.initChecklistForProject);
  const goLive = useProjectStore((s) => s.goLive);
  const completeProject = useProjectStore((s) => s.completeProject);

  const checklistSignature = useMemo(() => {
    if (!postSalesLabels) return "";
    return [...postSalesLabels.entries()]
      .map(([section, labels]) => `${section}:${labels.join("|")}`)
      .join(";");
  }, [postSalesLabels]);
  useEffect(() => {
    initChecklistForProject(projectId);
  }, [projectId, initChecklistForProject, checklistSignature]);
  const updateProject = useProjectStore((s) => s.updateProject);
  const activities = useMemo(
    () =>
      allActivities
        .filter((a) => a.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [allActivities, projectId],
  );
  const otherCharges = useMemo(
    () => allCharges.filter((c) => c.projectId === projectId),
    [allCharges, projectId],
  );
  const addOtherCharge = useOnboardingStore((s) => s.addOtherCharge);
  const deleteOtherCharge = useOnboardingStore((s) => s.deleteOtherCharge);

  const [currentStep, setCurrentStep] = useState(project?.currentStep ?? 0);
  const [section, setSection] = useState<string>(() =>
    sectionForStep(project?.currentStep ?? 0),
  );
  const [goLiveAnim, setGoLiveAnim] = useState(false);
  const [phaseDialog, setPhaseDialog] = useState<{
    itemId: string;
    label: string;
    phase: ChecklistPhase;
    mode: "complete" | "edit" | "yes" | "yes-date";
  } | null>(null);
  const [phaseDate, setPhaseDate] = useState("");
  const [editOpen, setEditOpen] = useState(false);

  const allCompanies = useCompanyStore((s) => s.companies);
  const companiesForForm = useMemo(
    () => allCompanies.map((c) => ({ id: c.id, name: c.name, city: c.city })),
    [allCompanies],
  );

  function goToStep(step: number) {
    const next = Math.max(0, Math.min(step, ONBOARDING_STEPS.length - 1));
    setCurrentStep(next);
    setSection(sectionForStep(next));
    updateProject(projectId, { currentStep: next });
  }

  function goToSection(sectionKey: string) {
    setSection(sectionKey);
    if (!(sectionKey in SECTION_TO_STEP)) return;
    const next = stepForSection(sectionKey);
    setCurrentStep(next);
    updateProject(projectId, { currentStep: next });
  }

  const sectionItems = useMemo(() => {
    const map: Record<string, typeof checklist> = {};
    for (const item of checklist) {
      (map[item.section] ??= []).push(item);
    }
    return map;
  }, [checklist]);

  const visibleSections = useMemo(() => {
    const known = ONBOARDING_SECTIONS.filter((s) => s.key !== "vendor");
    if (!postSalesLabels) return known;
    const activeKnown = known
      .filter((s) => postSalesLabels.has(s.key))
      .map((s) => ({
        key: s.key,
        label:
          masterChecklist.find((item) => item.sectionKey === s.key && item.enabled)?.sectionLabel ||
          s.label,
      }));
    const extras = [...postSalesLabels.keys()]
      .filter((key) => !known.some((s) => s.key === key))
      .map((key) => ({
        key,
        label: masterChecklist.find((item) => item.sectionKey === key)?.sectionLabel || key,
      }));
    return [...activeKnown, ...extras];
  }, [postSalesLabels, masterChecklist]);

  if (loading) return <DetailPageSkeleton />;
  if (checklistModule) {
    return <ModuleProjectChecklist projectId={projectId} moduleKey={checklistModule} />;
  }
  if (!project) {
    return <EntityNotFound entity="Project" listPath="/companies" listLabel="Companies" />;
  }

  const projectName = project.name;

  const TABS = [
    { key: "onboarding", label: "Checklist Detail" },
    { key: "documents", label: "Documents" },
    { key: "files", label: "Files" },
    { key: "payments", label: "Payments" },
  ] as const;

  function handleGoLive() {
    if (!canGoLive) {
      toast.error("Complete all Go-Live checklist items first");
      return;
    }
    const ok = goLive(projectId);
    if (ok) {
      setGoLiveAnim(true);
      toast.success("🎉 Project is LIVE!", { description: `${projectName} has gone live.` });
      setTimeout(() => setGoLiveAnim(false), 2000);
    }
  }

  function handleCompleteProject() {
    completeProject(projectId);
    toast.success("Project completed", {
      description: "Checklist marked complete and project set to completed.",
    });
  }

  function sectionProgress(sec: string) {
    const items = sectionItems[sec] ?? [];
    return calcChecklistProgress(items);
  }

  function openPhaseDialog(item: (typeof checklist)[number], phase: ChecklistPhase) {
    if (!canToggleChecklistPhase(item, phase) && !item[phase]) {
      toast.error("Complete prior steps first", {
        description: "Collected → Uploaded → Live",
      });
      return;
    }
    const at =
      phase === "collected"
        ? item.collectedAt
        : phase === "uploaded"
          ? item.uploadedAt
          : item.liveAt;
    setPhaseDialog({
      itemId: item.id,
      label: item.label,
      phase,
      mode: item[phase] ? "edit" : "complete",
    });
    setPhaseDate(phaseAtToYmd(at) || new Date().toISOString().slice(0, 10));
  }

  function openYesNoDialog(item: (typeof checklist)[number]) {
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

  function clearPhaseDialog() {
    if (!phaseDialog) return;
    if (phaseDialog.mode === "yes" || phaseDialog.mode === "yes-date") {
      setChecklistYesNo(phaseDialog.itemId, false);
      toast.success("Marked No");
    } else {
      toggleChecklist(phaseDialog.itemId, phaseDialog.phase);
      toast.success(`Cleared ${phaseDialog.phase}`);
    }
    setPhaseDialog(null);
  }

  function onSaveProjectDetails(data: ProjectAdminFormValues) {
    if (!project) return;
    updateProject(project.id, formValuesToProjectPatch(data));
    toast.success("Project details updated");
  }

  return (
    <PageWrap compact>
      <AnimatedSection className="mb-2">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5 text-muted-foreground" asChild>
          <Link
            to="/companies/$companyId"
            params={{ companyId: project.companyId }}
            search={{ tab: "Notes & Attachments" }}
          >
            <ArrowLeft className="h-4 w-4" /> Company
          </Link>
        </Button>
      </AnimatedSection>

      <DesignTicketPageHeader
        compact
        title={project.name}
        subtitle={`${company?.name ?? ""} · ${project.city}${project.pocName ? ` · POC ${project.pocName}` : ""}${project.startDate ? ` · Started ${formatDate(project.startDate)}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs tabular-nums text-muted-foreground">{progress}%</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1 bg-primary text-xs"
              disabled={project.status === "completed" && progress === 100}
              onClick={handleCompleteProject}
            >
              <CheckCheck className="h-3.5 w-3.5" /> Complete
            </Button>
            <Button
              size="sm"
              className={cn(
                "h-8 gap-1 bg-primary text-xs",
                goLiveAnim && "animate-pulse ring-4 ring-success/40",
              )}
              disabled={!canGoLive || !!project.goLiveAt}
              onClick={handleGoLive}
            >
              <Rocket className="h-3.5 w-3.5" /> {project.goLiveAt ? "Live" : "Go Live"}
            </Button>
          </div>
        }
      />

      <AnimatedSection delay={0.04} className="mb-3">
        <ProgressBar value={progress} className="h-1.5" />
      </AnimatedSection>

      <DesignTicketTabNav
        compact
        tabs={TABS.map((t) => ({ id: t.key, label: t.label }))}
        activeId={tab}
        onChange={(id) => void navigate({ search: { tab: id as typeof tab } })}
      />

      {tab === "onboarding" && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: TICKET_EASE }}
        >
          <div className="card-soft mb-3 p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Current step
                </div>
                <div className="text-sm font-semibold">{ONBOARDING_STEPS[currentStep]}</div>
              </div>
              <div className="text-[10px] text-muted-foreground">
                Step {currentStep + 1} of {ONBOARDING_STEPS.length}
              </div>
            </div>
            <div className="flex items-center gap-0.5 overflow-x-auto pb-0.5">
              {ONBOARDING_STEPS.map((s, i) => {
                const done = i < currentStep;
                const active = i === currentStep;
                return (
                  <div key={s} className="flex min-w-[88px] flex-1 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => goToStep(i)}
                      className="group flex flex-col items-center gap-1"
                    >
                      <motion.div
                        initial={false}
                        animate={{
                          scale: active ? 1.08 : 1,
                          backgroundColor: done
                            ? "var(--color-success)"
                            : active
                              ? "var(--color-primary)"
                              : "var(--color-muted)",
                        }}
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-white",
                          active && "ring-2 ring-primary/25",
                        )}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                      </motion.div>
                      <span
                        className={cn(
                          "max-w-[88px] text-center text-[9px] leading-tight",
                          active ? "font-semibold" : "text-muted-foreground",
                        )}
                      >
                        {s}
                      </span>
                    </button>
                    {i < ONBOARDING_STEPS.length - 1 && (
                      <div className="mb-3 h-0.5 flex-1 bg-muted">
                        <motion.div
                          animate={{ width: done ? "100%" : "0%" }}
                          className="h-full bg-success"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-2.5 lg:grid-cols-[240px_1fr]">
            <nav className="card-soft flex h-fit max-w-full gap-0.5 overflow-x-auto overscroll-x-contain p-1.5 touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:block lg:overflow-visible">
              {visibleSections.map((s) => {
                const active = s.key === section;
                const pct = sectionProgress(s.key);
                const items = sectionItems[s.key] ?? [];
                const { done, total, na } = countApplicableChecklist(items);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => goToSection(s.key)}
                    className={cn(
                      "relative flex min-w-[8.5rem] shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs lg:min-w-0 lg:w-full",
                      active ? "bg-primary/15 text-primary" : "hover:bg-muted",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{s.label}</div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <ProgressBar value={pct} className="h-1 w-16" />
                        <span className="text-[9px] text-muted-foreground">
                          {done}/{total}
                          {na > 0 ? ` · ${na} N/A` : ""}
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground lg:block" />
                  </button>
                );
              })}
            </nav>

            <div className="min-w-0">
              <AnimatePresence mode="wait">
                <motion.div
                  key={section}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.25, ease: TICKET_EASE }}
                  className="card-soft p-3 sm:p-4"
                >
                  <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <h3 className="text-sm font-semibold">
                      {ONBOARDING_SECTIONS.find((s) => s.key === section)?.label}
                    </h3>
                    <Button
                      size="sm"
                      className="h-8 w-full gap-1 text-xs sm:w-auto"
                      onClick={() => {
                        const idx = visibleSections.findIndex((s) => s.key === section);
                        if (idx < 0) return;
                        if (idx >= visibleSections.length - 1) {
                          goToStep(ONBOARDING_STEPS.length - 1);
                          toast.success("Last section saved — checklist is ready for Go Live");
                          return;
                        }
                        const next = visibleSections[idx + 1]!;
                        goToSection(next.key);
                        toast.success(`Saved — moved to ${next.label}`);
                      }}
                    >
                      Save & Continue <ArrowRight className="h-3 w-3" />
                    </Button>
                  </div>

                  {section === "project" && (
                    <div className="mb-3">
                      <div className="mb-1.5 flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-muted-foreground">
                          Other Charges
                        </h4>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() =>
                            addOtherCharge({
                              projectId,
                              name: "New Charge",
                              amount: 0,
                              type: "One-time",
                            })
                          }
                        >
                          + Add
                        </Button>
                      </div>
                      <div className="space-y-1.5 md:hidden">
                        {otherCharges.map((c) => (
                          <div key={c.id} className="rounded-lg border p-2.5">
                            <input
                              defaultValue={c.name}
                              onBlur={(e) =>
                                useOnboardingStore
                                  .getState()
                                  .updateOtherCharge(c.id, { name: e.target.value })
                              }
                              className="mb-1.5 w-full rounded border px-2 py-1 text-sm"
                              placeholder="Charge name"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                defaultValue={c.amount}
                                onBlur={(e) =>
                                  useOnboardingStore
                                    .getState()
                                    .updateOtherCharge(c.id, { amount: Number(e.target.value) })
                                }
                                className="w-full rounded border px-2 py-1 text-sm"
                                placeholder="Amount"
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7"
                                onClick={() => deleteOtherCharge(c.id)}
                              >
                                ×
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <table className="hidden w-full text-sm md:table">
                        <tbody>
                          {otherCharges.map((c) => (
                            <tr key={c.id} className="border-t">
                              <td className="py-1.5">
                                <input
                                  defaultValue={c.name}
                                  onBlur={(e) =>
                                    useOnboardingStore
                                      .getState()
                                      .updateOtherCharge(c.id, { name: e.target.value })
                                  }
                                  className="w-full rounded border px-2 py-1 text-sm"
                                />
                              </td>
                              <td className="py-1.5">
                                <input
                                  type="number"
                                  defaultValue={c.amount}
                                  onBlur={(e) =>
                                    useOnboardingStore
                                      .getState()
                                      .updateOtherCharge(c.id, { amount: Number(e.target.value) })
                                  }
                                  className="w-24 rounded border px-2 py-1 text-sm"
                                />
                              </td>
                              <td className="py-1.5 text-right">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7"
                                  onClick={() => deleteOtherCharge(c.id)}
                                >
                                  ×
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="space-y-2 md:hidden">
                    {(sectionItems[section] ?? []).map((item) => {
                      const na = !!item.notApplicable;
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "rounded-lg border border-border p-3",
                            na && "bg-muted/30 opacity-90",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div
                              className={cn(
                                "text-sm font-medium",
                                na && "text-muted-foreground line-through",
                              )}
                            >
                              {item.label}
                              {item.source === "required-document" && (
                                <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                  Required
                                </span>
                              )}
                              {isCommonChecklistItem(masterChecklist, item.section, item.label) ? (
                                <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                  Common
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => setNotApplicable(item.id, !na)}
                              className={cn(
                                "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium",
                                na
                                  ? "border-muted-foreground/40 bg-muted text-muted-foreground"
                                  : "border-input bg-background text-muted-foreground hover:border-foreground/40",
                              )}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              N/A
                            </button>
                          </div>
                          {na ? (
                            <p className="mt-2 text-xs text-muted-foreground">
                              Not applicable for this project
                            </p>
                          ) : (
                            <>
                              <div className="mt-3 flex flex-wrap gap-2">
                                {isYesNoChecklistItem(masterChecklist, item.section, item.label) ? (
                                  <button
                                    type="button"
                                    onClick={() => openYesNoDialog(item)}
                                    className={cn(
                                      "inline-flex min-h-10 min-w-[5.5rem] flex-col items-center justify-center gap-0.5 rounded-lg border px-3 py-1.5 text-xs font-medium",
                                      isChecklistYes(item)
                                        ? "border-success bg-success text-white"
                                        : "border-input bg-background hover:border-primary",
                                    )}
                                  >
                                    <span className="inline-flex items-center gap-1">
                                      {isChecklistYes(item) ? <Check className="h-3.5 w-3.5" /> : null}
                                      {isChecklistYes(item) ? "Yes" : "No"}
                                    </span>
                                    {isChecklistYes(item) && item.liveAt ? (
                                      <span className="text-[9px] font-normal opacity-90">{formatDate(item.liveAt)}</span>
                                    ) : null}
                                  </button>
                                ) : (["collected", "uploaded", "live"] as const).map((phase) => {
                                  const allowed = canToggleChecklistPhase(item, phase);
                                  const at =
                                    phase === "collected"
                                      ? item.collectedAt
                                      : phase === "uploaded"
                                        ? item.uploadedAt
                                        : item.liveAt;
                                  return (
                                    <button
                                      key={phase}
                                      type="button"
                                      disabled={!allowed && !item[phase]}
                                      title={
                                        !allowed && !item[phase]
                                          ? "Complete prior steps first (Collected → Uploaded → Live)"
                                          : at
                                            ? formatDateTime(at)
                                            : undefined
                                      }
                                      onClick={() => openPhaseDialog(item, phase)}
                                      className={cn(
                                        "inline-flex min-h-10 min-w-[5.5rem] flex-col items-center justify-center gap-0.5 rounded-lg border px-3 py-1.5 text-xs font-medium capitalize",
                                        item[phase]
                                          ? "border-success bg-success text-white"
                                          : allowed
                                            ? "border-input bg-background hover:border-primary"
                                            : "cursor-not-allowed border-input bg-muted/40 text-muted-foreground opacity-50",
                                      )}
                                    >
                                      <span className="inline-flex items-center gap-1">
                                        {item[phase] && <Check className="h-3.5 w-3.5" />}
                                        {phase}
                                      </span>
                                      {item[phase] && at ? (
                                        <span className="text-[9px] font-normal opacity-90 normal-case">
                                          {formatDate(at)}
                                        </span>
                                      ) : (
                                        <span className="text-[9px] font-normal opacity-70 normal-case">
                                          Pick date
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                              <input
                                value={item.remarks}
                                onChange={(e) => updateRemarks(item.id, e.target.value)}
                                placeholder="Add note…"
                                className="mt-3 h-10 w-full rounded-lg border bg-background px-3 text-sm"
                              />
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <select
                                  value={item.assigneeUserId ?? ""}
                                  onChange={(e) =>
                                    updateAssignment(item.id, {
                                      assigneeUserId: e.target.value || undefined,
                                      dueDate: item.dueDate,
                                    })
                                  }
                                  className="h-9 rounded-md border bg-background px-2 text-xs"
                                  aria-label={`Assignee for ${item.label}`}
                                >
                                  <option value="">Company manager</option>
                                  {users.map((user) => (
                                    <option key={user.id} value={user.id}>
                                      {user.name}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="date"
                                  value={item.dueDate ?? ""}
                                  onChange={(e) =>
                                    updateAssignment(item.id, {
                                      assigneeUserId: item.assigneeUserId,
                                      dueDate: e.target.value || undefined,
                                    })
                                  }
                                  className="h-9 rounded-md border bg-background px-2 text-xs"
                                  aria-label={`Due date for ${item.label}`}
                                />
                              </div>
                            </>
                          )}
                          {na && (
                            <input
                              value={item.remarks}
                              onChange={(e) => updateRemarks(item.id, e.target.value)}
                              placeholder="Why not applicable…"
                              className="mt-3 h-10 w-full rounded-lg border bg-background px-3 text-sm"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden overflow-hidden rounded-lg border md:block">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Checklist Item</th>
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
                        {(sectionItems[section] ?? []).map((item) => {
                          const na = !!item.notApplicable;
                          return (
                            <tr key={item.id} className={cn("border-t", na && "bg-muted/20")}>
                              <td
                                className={cn(
                                  "px-3 py-2 font-medium",
                                  na && "text-muted-foreground line-through",
                                )}
                              >
                                {item.label}
                                {item.source === "required-document" && (
                                  <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                    Required
                                  </span>
                                )}
                                {isCommonChecklistItem(masterChecklist, item.section, item.label) ? (
                                  <span className="ml-2 inline-flex align-middle rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                    Common
                                  </span>
                                ) : null}
                              </td>
                              {isYesNoChecklistItem(masterChecklist, item.section, item.label) ? (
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
                                      <span className="text-[9px] font-normal leading-tight text-muted-foreground">
                                        Date
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground">—</span>
                                    )}
                                  </button>
                                </td>
                              ) : (["collected", "uploaded", "live"] as const).map((phase) => {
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
                                      title={
                                        na
                                          ? "Not applicable"
                                          : !allowed && !item[phase]
                                            ? "Complete prior steps first"
                                            : at
                                              ? formatDateTime(at)
                                              : undefined
                                      }
                                      onClick={() => openPhaseDialog(item, phase)}
                                      className={cn(
                                        "inline-flex min-h-9 min-w-[4.5rem] flex-col items-center justify-center gap-0.5 rounded-md border px-1.5 py-1",
                                        (na || (!allowed && !item[phase])) &&
                                          "cursor-not-allowed opacity-40",
                                        !na &&
                                          item[phase] &&
                                          "border-success bg-success text-white",
                                        !na &&
                                          !item[phase] &&
                                          allowed &&
                                          "border-input hover:border-primary",
                                      )}
                                    >
                                      {!na && item[phase] && <Check className="h-3.5 w-3.5" />}
                                      {na && (
                                        <span className="text-[10px] text-muted-foreground">—</span>
                                      )}
                                      {!na && item[phase] && at ? (
                                        <span className="text-[9px] font-normal leading-tight opacity-90">
                                          {formatDate(at)}
                                        </span>
                                      ) : !na && allowed ? (
                                        <span className="text-[9px] font-normal leading-tight text-muted-foreground">
                                          Date
                                        </span>
                                      ) : null}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  title={
                                    na ? "Mark as applicable" : "Not applicable for this project"
                                  }
                                  onClick={() => setNotApplicable(item.id, !na)}
                                  className={cn(
                                    "inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium",
                                    na
                                      ? "border-muted-foreground/50 bg-muted text-muted-foreground"
                                      : "border-input hover:border-foreground/40 hover:bg-muted/50",
                                  )}
                                >
                                  <Ban className="h-3 w-3" />
                                  N/A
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
                                  aria-label={`Assignee for ${item.label}`}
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
                                  aria-label={`Due date for ${item.label}`}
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

                  <div className="mt-4">
                    <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                      Activity log
                    </h4>
                    <ol className="relative space-y-2.5 border-l-2 border-border pl-3.5">
                      {activities.slice(0, 5).map((a) => (
                        <li key={a.id} className="relative">
                          <span className="absolute -left-[19px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-primary/20" />
                          <div className="text-xs font-medium">{a.what}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                            <Clock className="h-2.5 w-2.5" /> {formatRelativeTime(a.createdAt)} ·{" "}
                            {a.who}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      )}

      {tab === "documents" && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: TICKET_EASE }}
        >
          <ProjectDocumentsPanel projectId={projectId} />
        </motion.div>
      )}

      {tab === "files" && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: TICKET_EASE }}
        >
          <ProjectFilesPanel projectId={projectId} />
        </motion.div>
      )}

      {tab === "payments" && project ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: TICKET_EASE }}
        >
          <ErpProjectPaymentLedger
            companyId={project.companyId}
            projectId={project.id}
            title={project.name}
          />
        </motion.div>
      ) : null}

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
        {phaseDialog && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{phaseDialog.label}</span>
              {" · "}
              Pick the actual date this step happened (historical onboarding data is supported).
            </p>
            <label className="block text-xs font-medium">
              {phaseDialog.phase.charAt(0).toUpperCase() + phaseDialog.phase.slice(1)} date
              <div className="mt-1">
                <DatePickerField
                  value={phaseDate}
                  onChange={setPhaseDate}
                  placeholder="Type or pick a date"
                  yearsBack={40}
                  yearsForward={1}
                  modal
                />
              </div>
            </label>
            {phaseDialog.mode === "edit" || phaseDialog.mode === "yes-date" ? (
              <Button type="button" variant="outline" className="w-full" onClick={clearPhaseDialog}>
                {phaseDialog.mode === "yes-date" ? "Mark No" : "Clear this step"}
              </Button>
            ) : null}
          </div>
        )}
      </EntityFormModal>

      <ProjectFormModal
        open={editOpen}
        onOpenChange={setEditOpen}
        companies={companiesForForm}
        editing={project}
        defaultCompanyId={project.companyId}
        onSave={onSaveProjectDetails}
      />
    </PageWrap>
  );
}
