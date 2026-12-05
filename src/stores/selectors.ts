import { useMemo } from "react";
import { MODULE_CATALOG, normalizeCompanyModules } from "@/data/module-catalog";
import type { ModuleKey } from "@/types";
import { calcChecklistProgress, isChecklistItemComplete } from "@/lib/checklist";
import { isCrmTicket } from "@/lib/crm-tickets";
import { isCompanyModulesAllLive } from "@/lib/module-progress";
import {
  matchesPostSalesChecklist,
  postSalesLabelsFromCatalog,
  resolveModuleChecklist,
} from "@/data/module-checklists";
import { useMasterStore } from "./useMasterStore";
import { useActivityStore } from "./useActivityStore";
import { useCompanyStore } from "./useCompanyStore";
import { useOnboardingStore } from "./useOnboardingStore";
import { useProjectProgressStore } from "./useProjectProgressStore";
import { useProjectStore } from "./useProjectStore";
import { usePostSalesStore } from "./usePostSalesStore";
import { useCrmAccountStore } from "./useCrmAccountStore";
import { useTicketStore } from "./useTicketStore";
import { useEmployeeStore } from "./useEmployeeStore";
import { useUserStore } from "./useUserStore";
import { useErpTaskStore } from "./useErpTaskStore";
import { useClientVisitStore } from "./useClientVisitStore";
import { useCrmAccountStore } from "./useCrmAccountStore";
import { useCrmTaskStore } from "./useCrmTaskStore";
import { useAuthStore } from "./useAuthStore";
import { filterCrmAccountsForUser } from "@/lib/crm-account-access";
import type { GlobalSearchResults } from "@/components/global-search-dropdown";
import { resolveAssigneeName } from "@/lib/managers";
import { isTicketOpen } from "@/lib/tickets";
import { getDaysUntilExpiry, getRenewalUrgency } from "./useRenewalStore";

function calcOnboardingProjectProgress(
  projectId: string,
  checklistItems: ReturnType<typeof useOnboardingStore.getState>["checklistItems"],
) {
  const labels = postSalesLabelsFromCatalog(useMasterStore.getState().checklistItems);
  return calcChecklistProgress(
    checklistItems.filter(
      (i) => i.projectId === projectId && matchesPostSalesChecklist(i, labels),
    ),
  );
}

/**
 * Project card / list / detail progress from onboarding checklist only.
 * Progress Tracker UI was removed; using Math.max with tracker inflated % while checklist stayed 0/X.
 */
function calcCombinedProjectProgress(
  projectId: string,
  checklistItems: ReturnType<typeof useOnboardingStore.getState>["checklistItems"],
) {
  return calcOnboardingProjectProgress(projectId, checklistItems);
}

function calcCompanyOnboardingProjectsAverage(companyId: string): number | null {
  const projects = useProjectStore.getState().projects.filter((p) => p.companyId === companyId);
  if (projects.length === 0) return null;
  const checklistItems = useOnboardingStore.getState().checklistItems;
  const total = projects.reduce(
    (sum, p) => sum + calcCombinedProjectProgress(p.id, checklistItems),
    0,
  );
  return Math.round(total / projects.length);
}

export function getModuleProgressPercent(
  companyId: string,
  moduleKey: ModuleKey,
  postSalesProjects: ReturnType<typeof usePostSalesStore.getState>["projects"],
): number {
  if (moduleKey === "post-sales") {
    return calcCompanyOnboardingProjectsAverage(companyId) ?? 0;
  }

  const definition = resolveModuleChecklist(
    moduleKey,
    useMasterStore.getState().checklistItems,
  );
  if (!definition) return 0;
  const allowed = new Set(definition.steps.flatMap((step) => step.items));
  const projectIds = useProjectStore
    .getState()
    .projects.filter((project) => project.companyId === companyId)
    .map((project) => project.id);
  if (projectIds.length === 0) return 0;
  const items = useOnboardingStore.getState().checklistItems;
  const total = projectIds.reduce((sum, projectId) => {
    const rows = items.filter(
      (item) =>
        item.projectId === projectId &&
        item.section === definition.section &&
        allowed.has(item.label),
    );
    return sum + calcChecklistProgress(rows);
  }, 0);
  return Math.round(total / projectIds.length);
}

export function getCompanyOverallProgress(
  companyId: string,
  modules: { moduleKey: ModuleKey; optedIn: boolean }[],
  postSalesProjects: ReturnType<typeof usePostSalesStore.getState>["projects"],
): number {
  const opted = modules.filter((m) => m.optedIn);
  // Sheet import historically created companies with no modules opted — still track
  // overall from onboarding projects so completed projects move company %.
  if (opted.length === 0) {
    return calcCompanyOnboardingProjectsAverage(companyId) ?? 0;
  }
  const total = opted.reduce(
    (sum, m) => sum + getModuleProgressPercent(companyId, m.moduleKey, postSalesProjects),
    0,
  );
  return Math.round(total / opted.length);
}

export function useCompanyProgress(companyId: string) {
  const company = useCompanyStore((s) => s.companies.find((c) => c.id === companyId));
  const postSalesProjects = usePostSalesStore((s) => s.projects);
  const projects = useProjectStore((s) => s.projects);
  const progressByProject = useProjectProgressStore((s) => s.byProjectId);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);

  return useMemo(() => {
    if (!company) return 0;
    const modules = normalizeCompanyModules(company.modules);
    return getCompanyOverallProgress(companyId, modules, postSalesProjects);
  }, [company, companyId, postSalesProjects, projects, progressByProject, checklistItems, masterChecklist]);
}

export function useModuleProgress(companyId: string, moduleKey: ModuleKey) {
  const postSalesProjects = usePostSalesStore((s) => s.projects);
  const projects = useProjectStore((s) => s.projects);
  const progressByProject = useProjectProgressStore((s) => s.byProjectId);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);
  return useMemo(
    () => getModuleProgressPercent(companyId, moduleKey, postSalesProjects),
    [companyId, moduleKey, postSalesProjects, projects, progressByProject, checklistItems, masterChecklist],
  );
}

export function useCompanyModulesWithProgress(companyId: string) {
  const company = useCompanyStore((s) => s.companies.find((c) => c.id === companyId));
  const postSalesProjects = usePostSalesStore((s) => s.projects);
  const projects = useProjectStore((s) => s.projects);
  const progressByProject = useProjectProgressStore((s) => s.byProjectId);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);

  return useMemo(() => {
    if (!company) return [];
    const modules = normalizeCompanyModules(company.modules);
    return modules.map((m) => {
      const progressPercent = m.optedIn
        ? getModuleProgressPercent(companyId, m.moduleKey, postSalesProjects)
        : 0;
      return {
        ...m,
        progressPercent,
        isLive: Boolean(m.liveAt) || progressPercent >= 100,
      };
    });
  }, [company, companyId, postSalesProjects, projects, progressByProject, checklistItems, masterChecklist]);
}

export function companyIsLive(companyId: string): boolean {
  const company = useCompanyStore.getState().companies.find((c) => c.id === companyId);
  if (!company) return false;
  const modules = normalizeCompanyModules(company.modules);
  const opted = modules.filter((m) => m.optedIn);
  const postSalesProjects = usePostSalesStore.getState().projects;
  if (opted.length === 0) {
    return (calcCompanyOnboardingProjectsAverage(companyId) ?? 0) >= 100;
  }
  return opted.every((m) => {
    if (m.liveAt) return true;
    return getModuleProgressPercent(companyId, m.moduleKey, postSalesProjects) >= 100;
  });
}

export function useCompanyChecklistProjectsForCompany(companyId: string) {
  const projects = useProjectStore((s) => s.projects);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);
  const postSalesLabels = useMemo(
    () => postSalesLabelsFromCatalog(masterChecklist),
    [masterChecklist],
  );
  return useMemo(
    () =>
      projects
        .filter((p) => p.companyId === companyId)
        .map((p) => {
          const items = checklistItems.filter(
            (i) =>
              i.projectId === p.id &&
              !i.notApplicable &&
              matchesPostSalesChecklist(i, postSalesLabels),
          );
          const checklistDone = items.filter((i) => isChecklistItemComplete(i)).length;
          return {
            ...p,
            progress: calcCombinedProjectProgress(p.id, checklistItems),
            checklistDone,
            checklistTotal: items.length,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [projects, companyId, checklistItems, postSalesLabels],
  );
}

/** Post Sales projects are onboarding checklist projects for this company. */
export const usePostSalesProjectsForCompany = useCompanyChecklistProjectsForCompany;

/** Same company projects, scored only from one module's checklist. */
export function useModuleChecklistProjectsForCompany(companyId: string, moduleKey: ModuleKey) {
  const projects = useProjectStore((s) => s.projects);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const masterChecklist = useMasterStore((s) => s.checklistItems);
  const definition = useMemo(
    () => resolveModuleChecklist(moduleKey, masterChecklist),
    [moduleKey, masterChecklist],
  );
  return useMemo(() => {
    if (!definition) return [];
    const allowed = new Set(definition.steps.flatMap((step) => step.items));
    return projects
      .filter((project) => project.companyId === companyId)
      .map((project) => {
        const items = checklistItems.filter(
          (item) =>
            item.projectId === project.id &&
            item.section === definition.section &&
            allowed.has(item.label),
        );
        const applicable = items.filter((item) => !item.notApplicable);
        return {
          ...project,
          progress: calcChecklistProgress(items),
          checklistDone: applicable.filter((item) => isChecklistItemComplete(item)).length,
          checklistTotal: applicable.length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [projects, companyId, checklistItems, definition]);
}

export function useCompanyWithComputed(companyId: string) {
  const company = useCompanyStore((s) => s.companies.find((c) => c.id === companyId));
  const projects = useProjectStore((s) => s.projects);
  const employees = useEmployeeStore((s) => s.employees);
  const users = useUserStore((s) => s.users);
  const progress = useCompanyProgress(companyId);

  return useMemo(() => {
    if (!company) return undefined;
    const managerName = resolveAssigneeName(company.onboardingManagerId, users, employees);
    const csmName = resolveAssigneeName(company.csmId, users, employees);
    const manager = managerName
      ? { id: company.onboardingManagerId, name: managerName }
      : undefined;
    const csm = csmName ? { id: company.csmId, name: csmName } : undefined;
    const projectCount = projects.filter((p) => p.companyId === companyId).length;
    return { ...company, progress, projectCount, manager, csm };
  }, [company, employees, users, projects, companyId, progress]);
}

export function useDashboardKpis() {
  const companies = useCompanyStore((s) => s.companies);
  const tickets = useTicketStore((s) => s.tickets);
  const crmAccounts = useCrmAccountStore((s) => s.accounts);
  const postSalesProjects = usePostSalesStore((s) => s.projects);
  const progressByProject = useProjectProgressStore((s) => s.byProjectId);
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const projects = useProjectStore((s) => s.projects);
  const followUpTasks = useErpTaskStore((s) => s.tasks);
  const clientVisits = useClientVisitStore((s) => s.visits);

  return useMemo(() => {
    const companiesWithProgress = companies.map((c) => {
      const modules = normalizeCompanyModules(c.modules);
      const progress = getCompanyOverallProgress(c.id, modules, postSalesProjects);
      const opted = modules.filter((m) => m.optedIn);
      const live =
        isCompanyModulesAllLive(modules) ||
        (opted.length > 0
          ? opted.every(
              (m) =>
                Boolean(m.liveAt) ||
                getModuleProgressPercent(c.id, m.moduleKey, postSalesProjects) >= 100,
            )
          : progress >= 100);
      const computedStatus = live
        ? ("completed" as const)
        : progress > 0
          ? ("in_progress" as const)
          : c.status;
      return { ...c, progress, computedStatus, isLive: live };
    });

    const openTickets = tickets.filter((t) => isTicketOpen(t) && !isCrmTicket(t)).length;
    const today = new Date().toISOString().slice(0, 10);
    const openFollowUps = followUpTasks.filter((t) =>
      ["open", "in_progress", "blocked", "overdue"].includes(t.status),
    );
    const overdueFollowUps = openFollowUps.filter((t) => t.dueDate && t.dueDate < today).length;
    const tasksDueToday = openFollowUps.filter((t) => t.dueDate === today).length;
    const upcomingVisits = clientVisits.filter(
      (v) => v.status === "scheduled" && v.scheduledAt.slice(0, 10) >= today,
    ).length;
    const upcomingVisitFollowUps = clientVisits.filter(
      (v) => v.status !== "cancelled" && v.nextFollowUpDate && v.nextFollowUpDate >= today,
    ).length;
    const overdueVisitFollowUps = clientVisits.filter(
      (v) => v.status !== "cancelled" && v.nextFollowUpDate && v.nextFollowUpDate < today,
    ).length;
    const upcomingRenewals = companies.filter((c) => {
      const u = getRenewalUrgency(c.planExpiry);
      return u === "upcoming" || u === "urgent";
    }).length;

    return {
      totalCompanies: companies.length,
      activeOnboarding: companiesWithProgress.filter((c) => c.computedStatus === "in_progress")
        .length,
      completed: companiesWithProgress.filter((c) => c.isLive || c.computedStatus === "completed")
        .length,
      onHold: companiesWithProgress.filter((c) => c.status === "on_hold").length,
      /** Existing meaning: open support tickets (unchanged). */
      pendingTasks: openTickets,
      openTickets,
      openFollowUpTasks: openFollowUps.length,
      overdueFollowUpTasks: overdueFollowUps + overdueVisitFollowUps,
      tasksDueToday,
      upcomingVisits,
      upcomingVisitFollowUps,
      upcomingRenewals,
      companiesWithProgress,
    };
  }, [
    companies,
    tickets,
    crmAccounts,
    postSalesProjects,
    progressByProject,
    checklistItems,
    projects,
    followUpTasks,
    clientVisits,
  ]);
}

export function useModuleAdoption() {
  const companies = useCompanyStore((s) => s.companies);

  return useMemo(
    () =>
      MODULE_CATALOG.map((mod) => ({
        name: mod.label,
        opted: companies.filter((c) => c.modules.some((m) => m.moduleKey === mod.key && m.optedIn))
          .length,
      })),
    [companies],
  );
}

export function useAccountHealth() {
  const companies = useCompanyStore((s) => s.companies);

  return useMemo(
    () => ({
      Healthy: companies.filter((c) => c.health === "Healthy").length,
      Moderate: companies.filter((c) => c.health === "Moderate").length,
      Critical: companies.filter((c) => c.health === "Critical").length,
    }),
    [companies],
  );
}

export function useRecentActivity(limit = 8) {
  const activities = useActivityStore((s) => s.activities);

  return useMemo(
    () => [...activities].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit),
    [activities, limit],
  );
}

export function useUpcomingRenewals(limit = 5) {
  const companies = useCompanyStore((s) => s.companies);

  return useMemo(
    () =>
      [...companies]
        .map((c) => ({
          ...c,
          daysLeft: getDaysUntilExpiry(c.planExpiry),
          urgency: getRenewalUrgency(c.planExpiry),
        }))
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, limit),
    [companies, limit],
  );
}

export function useProjectWithProgress(projectId: string) {
  const project = useProjectStore((s) => s.projects.find((p) => p.id === projectId));
  const checklistItems = useOnboardingStore((s) => s.checklistItems);
  const progressByProject = useProjectProgressStore((s) => s.byProjectId);
  const companies = useCompanyStore((s) => s.companies);

  return useMemo(() => {
    if (!project) return undefined;
    void progressByProject;
    const progress = calcCombinedProjectProgress(projectId, checklistItems);
    const company = companies.find((c) => c.id === project.companyId);
    return { ...project, progress, companyName: company?.name ?? "" };
  }, [project, checklistItems, companies, projectId, progressByProject]);
}

/** Active users — select raw store slice, then derive (avoids update-depth loops). */
export function useActiveUsers() {
  const users = useUserStore((s) => s.users);
  return useMemo(() => users.filter((u) => u.active), [users]);
}

export function useTicketActivities(ticketId: string) {
  const activities = useTicketStore((s) => s.activities);
  return useMemo(
    () => activities.filter((activity) => activity.ticketId === ticketId),
    [activities, ticketId],
  );
}

export function useGlobalSearch(query: string): GlobalSearchResults {
  const q = query.toLowerCase().trim();
  const companies = useCompanyStore((s) => s.companies);
  const crmAccounts = useCrmAccountStore((s) => s.accounts);
  const crmTasks = useCrmTaskStore((s) => s.tasks);
  const currentUser = useAuthStore((s) => s.user);
  const projects = useProjectStore((s) => s.projects);
  const erpTasks = useErpTaskStore((s) => s.tasks);
  const visits = useClientVisitStore((s) => s.visits);

  const visibleCrmAccounts = useMemo(
    () => filterCrmAccountsForUser(crmAccounts, currentUser),
    [crmAccounts, currentUser],
  );

  return useMemo(() => {
    if (!q) {
      return {
        crm: { accounts: [], tasks: [] },
        erp: { companies: [], projects: [], tasks: [], visits: [] },
      };
    }

    const matchesText = (...parts: Array<string | undefined>) =>
      parts.some((part) => part?.toLowerCase().includes(q));

    return {
      crm: {
        accounts: visibleCrmAccounts
          .filter((a) => matchesText(a.name, a.city, a.contact, a.ownerName, a.email, a.ownerEmail))
          .slice(0, 5),
        tasks: crmTasks
          .filter((t) => (t.productScope ?? "crm") === "crm" && t.title.toLowerCase().includes(q))
          .slice(0, 5),
      },
      erp: {
        companies: companies
          .filter((c) => c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q))
          .slice(0, 5),
        projects: projects
          .filter((p) => p.name.toLowerCase().includes(q) || p.city.toLowerCase().includes(q))
          .slice(0, 5),
        tasks: erpTasks.filter((t) => t.title.toLowerCase().includes(q)).slice(0, 5),
        visits: visits.filter((v) => matchesText(v.purpose, v.outcome)).slice(0, 5),
      },
    };
  }, [q, companies, visibleCrmAccounts, crmTasks, projects, erpTasks, visits]);
}

export { calcCombinedProjectProgress as calcProjectProgress };
