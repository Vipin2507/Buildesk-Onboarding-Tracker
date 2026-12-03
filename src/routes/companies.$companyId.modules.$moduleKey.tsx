import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { ChevronRight, ExternalLink, Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { PageHeader, PageWrap } from "@/components/page-header";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ProgressBar } from "@/components/progress-bar";
import { isChecklistItemComplete } from "@/lib/checklist";
import { Button } from "@/components/ui/button";
import { EmptyState, EntityNotFound } from "@/components/empty-state";
import { DetailPageSkeleton } from "@/components/loading-skeleton";
import { ConfirmDeleteDialog } from "@/components/entity-form-modal";
import {
  ProjectFormModal,
  formValuesToProjectPatch,
  type ProjectAdminFormValues,
} from "@/components/project-form-modal";
import { useDetailLoading } from "@/hooks/use-detail-loading";
import {
  useCompanyStore,
  useMasterStore,
  useModuleProgress,
  useCompanyChecklistProjectsForCompany,
  useModuleChecklistProjectsForCompany,
  useOnboardingStore,
  useProjectStore,
} from "@/stores";
import { MODULE_CATALOG, getModuleLabel } from "@/data/module-catalog";
import {
  isModuleChecklistKey,
  isPostSalesChecklistSection,
  postSalesLabelsFromCatalog,
  type ModuleChecklistKey,
} from "@/data/module-checklists";
import type { ModuleKey, OnboardingChecklistItem, Project } from "@/types";
import { formatRelativeTime } from "@/types/common";

export const Route = createFileRoute("/companies/$companyId/modules/$moduleKey")({
  component: ModuleLandingPage,
});

const CRUD_LINKS: Partial<Record<ModuleKey, { to: "/customer-app" | "/vendors" | "/labor"; label: string }>> = {
  "customer-app": { to: "/customer-app", label: "Open Customer App" },
  "vendor-management": { to: "/vendors", label: "Open Vendors" },
  "labor-management": { to: "/labor", label: "Open Labor" },
};

function ModuleLandingPage() {
  const rawParams = Route.useParams();
  const { companyId, moduleKey } = z
    .object({
      companyId: z.string(),
      moduleKey: z.enum([
        "post-sales",
        "vendor-management",
        "labor-management",
        "customer-app",
        "construction-management",
        "project-management",
      ]),
    })
    .parse(rawParams);
  const loading = useDetailLoading();
  const company = useCompanyStore((s) => s.companies.find((c) => c.id === companyId));
  const progress = useModuleProgress(companyId, moduleKey as ModuleKey);
  const catalog = MODULE_CATALOG.find((m) => m.key === moduleKey);

  if (loading) return <DetailPageSkeleton />;
  if (!company)
    return <EntityNotFound entity="Company" listPath="/companies" listLabel="Companies" />;

  const companyModule = company.modules.find((m) => m.moduleKey === moduleKey);
  if (!companyModule?.optedIn) {
    return (
      <PageWrap>
        <Breadcrumbs
          items={[
            { label: "Companies", to: "/companies" },
            { label: company.name, to: "/companies/$companyId", params: { companyId } },
            { label: getModuleLabel(moduleKey as ModuleKey) },
          ]}
        />
        <PageHeader
          title={catalog?.label ?? moduleKey}
          subtitle="This module is not purchased for this company."
        />
      </PageWrap>
    );
  }

  if (moduleKey === "post-sales") {
    return (
      <PostSalesModulePage companyId={companyId} companyName={company.name} progress={progress} />
    );
  }

  return (
    <ModuleProjectsPage
      companyId={companyId}
      companyName={company.name}
      moduleKey={moduleKey}
      title={catalog?.label ?? moduleKey}
      progress={progress}
    />
  );
}

function ModuleProjectsPage({
  companyId,
  companyName,
  moduleKey,
  title,
  progress,
}: {
  companyId: string;
  companyName: string;
  moduleKey: ModuleChecklistKey;
  title: string;
  progress: number;
}) {
  const navigate = useNavigate();
  const projects = useModuleChecklistProjectsForCompany(companyId, moduleKey);
  const rawProjects = useProjectStore((s) => s.projects);
  const initChecklistForProject = useOnboardingStore((s) => s.initChecklistForProject);
  const addProject = useProjectStore((s) => s.addProject);
  const updateProject = useProjectStore((s) => s.updateProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const crud = CRUD_LINKS[moduleKey];
  const projectIds = rawProjects
    .filter((project) => project.companyId === companyId)
    .map((project) => project.id)
    .join("|");

  const [modalOpen, setModalOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);

  useEffect(() => {
    if (!projectIds) return;
    for (const id of projectIds.split("|")) initChecklistForProject(id);
  }, [projectIds, initChecklistForProject]);

  const companyFormOptions = useMemo(
    () => [{ id: companyId, name: companyName, city: "—" }],
    [companyId, companyName],
  );

  function openProject(projectId: string) {
    navigate({
      to: "/projects/$projectId",
      params: { projectId },
      search: { tab: "onboarding", module: moduleKey },
    });
  }

  function onSaveProject(data: ProjectAdminFormValues) {
    const patch = formValuesToProjectPatch({ ...data, companyId });
    if (editing) {
      updateProject(editing.id, patch);
      toast.success("Project updated");
      setModalOpen(false);
      setEditing(null);
      return;
    }
    const project = addProject({ ...patch, status: "not_started", currentStep: 0 });
    toast.success(`${title} project created`);
    setModalOpen(false);
    openProject(project.id);
  }

  return (
    <PageWrap>
      <Breadcrumbs
        items={[
          { label: "Companies", to: "/companies" },
          { label: companyName, to: "/companies/$companyId", params: { companyId } },
          { label: title },
        ]}
      />
      <PageHeader
        title={title}
        subtitle={`${companyName} · this module’s checklist ${progress}%`}
        actions={
          <div className="flex flex-wrap gap-2">
            {crud && isModuleChecklistKey(moduleKey) ? (
              <Button size="sm" variant="outline" asChild>
                <Link to={crud.to} search={{ companyId }}>
                  <ExternalLink className="mr-1 h-3.5 w-3.5" /> {crud.label}
                </Link>
              </Button>
            ) : null}
            <Button className="gap-1.5 bg-primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="h-4 w-4" /> Add Project
            </Button>
          </div>
        }
      />

      <div className="card-soft mb-4 p-4">
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>{title} progress</span>
          <span>{progress}%</span>
        </div>
        <ProgressBar value={progress} />
        <p className="mt-2 text-xs text-muted-foreground">
          Counted only from this module’s checklist. Post Sales progress stays on its own projects.
        </p>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title={`No projects under ${title} yet`}
          description="Add a project to open this module’s checklist. It does not change the Post Sales walkthrough."
          actionLabel="+ Add Project"
          onAction={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        />
      ) : (
        <div className="card-soft hidden overflow-hidden md:block">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left">Project Name</th>
                <th className="px-4 py-2 text-left">Progress</th>
                <th className="px-4 py-2 text-left">Checklist</th>
                <th className="px-4 py-2 text-left">Updated</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => (
                <tr
                  key={project.id}
                  className="cursor-pointer border-t hover:bg-muted/40"
                  onClick={() => openProject(project.id)}
                >
                  <td className="px-4 py-3 font-medium">{project.name}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar value={project.progress} className="w-24" />
                      <span className="text-xs text-muted-foreground">{project.progress}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {project.checklistDone}/{project.checklistTotal}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{formatRelativeTime(project.updatedAt)}</td>
                  <td className="px-4 py-3 text-right" onClick={(event) => event.stopPropagation()}>
                    <Button size="icon" variant="ghost" onClick={() => { setEditing(project); setModalOpen(true); }}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        setDeleting(project);
                        setDeleteOpen(true);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-2.5 md:hidden">
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            className="w-full rounded-xl border border-border bg-card p-3.5 text-left"
            onClick={() => openProject(project.id)}
          >
            <div className="font-medium">{project.name}</div>
            <div className="mt-2 flex items-center gap-2">
              <ProgressBar value={project.progress} className="flex-1" />
              <span className="text-xs text-muted-foreground">
                {project.progress}% · {project.checklistDone}/{project.checklistTotal}
              </span>
            </div>
          </button>
        ))}
      </div>

      <ProjectFormModal
        open={modalOpen}
        onOpenChange={(open) => {
          setModalOpen(open);
          if (!open) setEditing(null);
        }}
        companies={companyFormOptions}
        editing={editing}
        defaultCompanyId={companyId}
        onSave={onSaveProject}
      />
      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete project?"
        description={deleting ? `Remove ${deleting.name}? Checklist data will be deleted.` : undefined}
        onConfirm={() => {
          if (deleting) {
            deleteProject(deleting.id);
            toast.success("Project deleted");
          }
          setDeleteOpen(false);
          setDeleting(null);
        }}
      />
    </PageWrap>
  );
}

function toneFor(value: number) {
  if (value >= 100) return "is-done";
  if (value > 0) return "is-active";
  return "";
}

function PsMeter({ value, hero = false }: { value: number; hero?: boolean }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className={hero ? "ps-track ps-track-hero" : "ps-track"} aria-hidden>
      <div className={value >= 100 ? "ps-fill is-done" : "ps-fill"} style={{ width: `${width}%` }} />
    </div>
  );
}

function milestoneGroups(items: OnboardingChecklistItem[]) {
  const groups: { section: string; items: OnboardingChecklistItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (!last || last.section !== item.section) groups.push({ section: item.section, items: [item] });
    else last.items.push(item);
  }
  return groups;
}

function setMilestoneDone(item: OnboardingChecklistItem, done: boolean) {
  const store = useOnboardingStore.getState();
  const today = new Date().toISOString().slice(0, 10);
  const current = () => store.checklistItems.find((row) => row.id === item.id);
  if (done) {
    if (!current()?.collected) store.toggleChecklist(item.id, "collected", "You", today);
    if (!current()?.uploaded) store.toggleChecklist(item.id, "uploaded", "You", today);
    if (!current()?.live) store.toggleChecklist(item.id, "live", "You", today);
    return;
  }
  if (current()?.live) store.toggleChecklist(item.id, "live");
  if (current()?.uploaded) store.toggleChecklist(item.id, "uploaded");
  if (current()?.collected) store.toggleChecklist(item.id, "collected");
}

function PostSalesModulePage({
  companyId,
  companyName,
  progress,
}: {
  companyId: string;
  companyName: string;
  progress: number;
}) {
  const navigate = useNavigate();
  const enableModule = useCompanyStore((s) => s.enableModule);
  const projects = useCompanyChecklistProjectsForCompany(companyId);
  const rawProjects = useProjectStore((s) => s.projects);
  const initChecklistForProject = useOnboardingStore((s) => s.initChecklistForProject);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);
  const postSalesLabels = useMemo(
    () => postSalesLabelsFromCatalog(masterChecklist),
    [masterChecklist],
  );
  const addProject = useProjectStore((s) => s.addProject);
  const updateProject = useProjectStore((s) => s.updateProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);

  const [modalOpen, setModalOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const projectIds = rawProjects
    .filter((project) => project.companyId === companyId)
    .map((project) => project.id)
    .join("|");

  useEffect(() => {
    if (!projectIds) return;
    for (const id of projectIds.split("|")) initChecklistForProject(id);
  }, [projectIds, initChecklistForProject]);

  const companyFormOptions = useMemo(
    () => [{ id: companyId, name: companyName, city: "—" }],
    [companyId, companyName],
  );

  function openCreate() {
    enableModule(companyId, "post-sales");
    setEditing(null);
    setModalOpen(true);
  }

  function openEdit(p: Project) {
    setEditing(p);
    setModalOpen(true);
  }

  function onSaveProject(data: ProjectAdminFormValues) {
    const patch = formValuesToProjectPatch({ ...data, companyId });
    if (editing) {
      updateProject(editing.id, patch);
      toast.success("Project updated");
      setModalOpen(false);
      setEditing(null);
      return;
    }
    const project = addProject({ ...patch, status: "not_started", currentStep: 0 });
    toast.success("Post Sales project created");
    setModalOpen(false);
    navigate({
      to: "/projects/$projectId",
      params: { projectId: project.id },
      search: { tab: "onboarding" },
    });
  }

  function openChecklist(projectId: string) {
    navigate({
      to: "/projects/$projectId",
      params: { projectId },
      search: { tab: "onboarding" },
    });
  }

  return (
    <PageWrap className="ps-canvas">
      <div className="ps-page">
        <nav className="ps-crumbs ps-rise" aria-label="Breadcrumb">
          <Link to="/companies">Companies</Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link to="/companies/$companyId" params={{ companyId }}>
            {companyName}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span data-current="true">Post Sales</span>
        </nav>

        <header className="ps-head ps-rise">
          <h1 className="ps-title">Post Sales</h1>
          <button type="button" className="ps-btn" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add Project
          </button>
        </header>

        <section className="ps-card ps-rise ps-rise-2" aria-label="Onboarding progress">
          <div className="ps-card-top">
            <span className="ps-card-label">Post Sales progress (onboarding checklist)</span>
            <span className={`ps-pct ${toneFor(progress)}`}>{progress}%</span>
          </div>
          <PsMeter value={progress} hero />
        </section>

        {projects.length === 0 ? (
          <div className="ps-card ps-empty ps-rise ps-rise-3">
            <h2>No projects under Post Sales yet</h2>
            <p>Add a project to start the onboarding checklist workflow.</p>
            <button type="button" className="ps-btn" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Add Project
            </button>
          </div>
        ) : (
          <div className="ps-rise ps-rise-3" style={{ overflowX: "auto" }}>
            <table className="ps-table">
              <thead>
                <tr>
                  <th>Project Name</th>
                  <th>Progress</th>
                  <th>Checklist</th>
                  <th>Updated</th>
                  <th className="is-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => {
                  const open = expandedId === p.id;
                  const milestones = checklistItems.filter((item) => {
                    if (item.projectId !== p.id || item.notApplicable) return false;
                    if (!postSalesLabels) return isPostSalesChecklistSection(item.section);
                    return postSalesLabels.get(item.section)?.includes(item.label) ?? false;
                  });
                  const complete = p.checklistTotal > 0 && p.checklistDone >= p.checklistTotal;
                  return (
                    <Fragment key={p.id}>
                      <tr
                        className={open ? "ps-row is-open" : "ps-row"}
                        onClick={() => setExpandedId(open ? null : p.id)}
                      >
                        <td>
                          <div className="ps-name">
                            <ChevronRight className="ps-chevron h-4 w-4" />
                            {p.name}
                          </div>
                          <div className="ps-meta">
                            {p.type}
                            {p.city ? ` • ${p.city}` : ""}
                          </div>
                        </td>
                        <td>
                          <div className="ps-progress-cell">
                            <PsMeter value={p.progress} />
                            <span className={`ps-pct ps-pct-sm ${toneFor(p.progress)}`}>{p.progress}%</span>
                          </div>
                        </td>
                        <td>
                          <span className={complete ? "ps-pill is-done" : "ps-pill"}>
                            {p.checklistDone}/{p.checklistTotal}
                          </span>
                        </td>
                        <td className="ps-updated">{formatRelativeTime(p.updatedAt)}</td>
                        <td className="is-end" onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="ps-icon-btn" aria-label={`Edit ${p.name}`} onClick={() => openEdit(p)}>
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            className="ps-icon-btn is-danger"
                            aria-label={`Delete ${p.name}`}
                            onClick={() => {
                              setDeleting(p);
                              setDeleteOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                      {open ? (
                        <tr className="ps-expand">
                          <td colSpan={5}>
                            <div className="ps-expand-panel">
                              <div className="ps-expand-head">
                                <span>Onboarding milestones</span>
                                <button type="button" className="ps-expand-link" onClick={() => openChecklist(p.id)}>
                                  Open full checklist
                                </button>
                              </div>
                              {milestones.length === 0 ? (
                                <p className="ps-meta">Checklist lines appear here once this project’s onboarding list is ready.</p>
                              ) : (
                                milestoneGroups(milestones).map((group) => (
                                  <div key={group.section}>
                                    <div className="ps-section-label">{group.section.replace(/-/g, " ")}</div>
                                    <div className="ps-check-list">
                                      {group.items.map((item) => {
                                        const checked = isChecklistItemComplete(item);
                                        return (
                                          <label key={item.id} className="ps-check" onClick={(e) => e.stopPropagation()}>
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={(e) => setMilestoneDone(item, e.target.checked)}
                                            />
                                            <span>{item.label}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ProjectFormModal
        open={modalOpen}
        onOpenChange={(open) => {
          setModalOpen(open);
          if (!open) setEditing(null);
        }}
        companies={companyFormOptions}
        editing={editing}
        defaultCompanyId={companyId}
        onSave={onSaveProject}
        presentation="drawer"
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete project?"
        description={
          deleting ? `Remove ${deleting.name}? Checklist data will be deleted.` : undefined
        }
        onConfirm={() => {
          if (deleting) {
            deleteProject(deleting.id);
            toast.success("Project deleted");
          }
          setDeleteOpen(false);
          setDeleting(null);
        }}
      />
    </PageWrap>
  );
}
