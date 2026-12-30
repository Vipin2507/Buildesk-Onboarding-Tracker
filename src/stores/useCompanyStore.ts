import type { Company, ModuleKey } from "@/types";
import { newId, nowIso } from "@/types";
import { logActivity } from "./useActivityStore";
import { createStore, touch } from "./persist";
import { getModuleLabel, normalizeCompanyModules } from "@/data/module-catalog";
import {
  createCompany as apiCreateCompany,
  updateCompany as apiUpdateCompany,
  deleteCompany as apiDeleteCompany,
  renewCompany as apiRenewCompany,
  listCompanies,
  updateCompaniesCommercialBatch as apiUpdateCompaniesCommercialBatch,
} from "@/lib/api";
import { serverSync, serverSyncTrackedWithRollback, serverSyncWithRollback } from "@/lib/sync";
import { useCompanyPortalStore } from "./useCompanyPortalStore";
import { useProjectStore } from "./useProjectStore";

type CompanyState = {
  companies: Company[];
  addCompany: (data: Omit<Company, "id" | "createdAt" | "updatedAt">) => Promise<Company>;
  refreshCompaniesFromServer: () => Promise<Company[]>;
  updateCompany: (id: string, data: Partial<Company>) => void;
  updateCompaniesCommercialBatch: (
    updates: { id: string; patch: Partial<Company> }[],
  ) => Promise<number>;
  deleteCompany: (id: string) => Company | undefined;
  completeCompany: (id: string) => void;
  completeCompaniesBulk: (ids: string[]) => void;
  getById: (id: string) => Company | undefined;
  transferManager: (companyId: string, managerId: string, who: string) => void;
  assignOnboardingManagerBulk: (companyIds: string[], managerId: string, who?: string) => void;
  markRenewed: (id: string) => void;
  enableModule: (companyId: string, moduleKey: ModuleKey) => void;
  disableModule: (companyId: string, moduleKey: ModuleKey) => void;
  setModuleLive: (companyId: string, moduleKey: ModuleKey, live: boolean) => void;
  updateModuleMeta: (
    companyId: string,
    moduleKey: ModuleKey,
    data: { pocName?: string; pocMobile?: string },
  ) => void;
};

function cleanOptionalNumber(value: unknown): number | undefined {
  if (value === "" || value === null || value === undefined) return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function serializeCompanyForApi(company: Company) {
  return {
    id: company.id,
    name: company.name,
    contact: company.contact,
    designation: company.designation,
    phone: company.phone,
    email: company.email,
    city: company.city,
    region: company.region,
    ownerName: company.ownerName,
    ownerMobile: company.ownerMobile,
    ownerEmail: company.ownerEmail?.trim() || undefined,
    pocName: company.pocName,
    pocMobile: company.pocMobile,
    pocEmail: company.pocEmail?.trim() || company.email,
    officeAddress: company.officeAddress,
    gstNumber: company.gstNumber,
    billingInfo: company.billingInfo,
    onboardingManagerId: company.onboardingManagerId,
    csmId: company.csmId ?? "",
    salesAgentId: company.salesAgentId || undefined,
    status: company.status,
    agreementDate: company.agreementDate,
    startDate: company.startDate,
    goLiveTarget: company.goLiveTarget,
    planExpiry: company.planExpiry,
    plan: company.plan,
    health: company.health,
    companyType: company.companyType || undefined,
    state: company.state?.trim() || undefined,
    supportManager1Id: company.supportManager1Id?.trim() || undefined,
    supportManager2Id: company.supportManager2Id?.trim() || undefined,
    additionalSupportContactIds: company.additionalSupportContactIds,
    annualLicense: company.annualLicense,
    dealSize: cleanOptionalNumber(company.dealSize),
    usersPurchased: cleanOptionalNumber(company.usersPurchased),
    totalCost: cleanOptionalNumber(company.totalCost),
    paymentReceived: cleanOptionalNumber(company.paymentReceived),
    pendingAmount: cleanOptionalNumber(company.pendingAmount),
    endDate: company.endDate?.trim() || undefined,
    planName: company.planName || undefined,
    amountWithGst: cleanOptionalNumber(company.amountWithGst),
    taxableAmount: cleanOptionalNumber(company.taxableAmount),
    gstAmount: cleanOptionalNumber(company.gstAmount),
    paymentStatus: company.paymentStatus || undefined,
    commercialStatus: company.commercialStatus || undefined,
    installmentCount: cleanOptionalNumber(company.installmentCount),
    installmentAmount: cleanOptionalNumber(company.installmentAmount),
    installmentDueDate: company.installmentDueDate?.trim() || undefined,
    cancelledOn: company.cancelledOn?.trim() || undefined,
    paymentHistory: company.paymentHistory,
    whatsappGroupId: company.whatsappGroupId?.trim() || null,
    whatsappGroupName: company.whatsappGroupName?.trim() || null,
    modules: normalizeCompanyModules(company.modules).map((m) => ({
      moduleKey: m.moduleKey,
      label: m.label,
      optedIn: m.optedIn,
      optedOnDate: m.optedOnDate,
      liveAt: m.liveAt ?? null,
      pocName: m.pocName ?? null,
      pocMobile: m.pocMobile ?? null,
    })),
  };
}

export const useCompanyStore = createStore<CompanyState>((set, get) => ({
  companies: [],

  refreshCompaniesFromServer: async () => {
    const rows = await listCompanies();
    set({ companies: rows });
    return rows;
  },

  addCompany: async (data) => {
    const now = nowIso();
    const company: Company = { ...data, id: newId(), createdAt: now, updatedAt: now };
    set((s) => ({ companies: [company, ...s.companies] }));
    logActivity({ who: "You", what: `Added company ${company.name}`, kind: "success", companyId: company.id });
    try {
      const saved = (await serverSyncTrackedWithRollback(
        `company:${company.id}`,
        "createCompany",
        () => apiCreateCompany({ data: serializeCompanyForApi(company) }),
        () => {
          set((s) => ({ companies: s.companies.filter((c) => c.id !== company.id) }));
        },
      )) as Company;

      const rows = await listCompanies();
      const persisted = rows.find((c) => c.id === saved.id);
      if (!persisted) {
        set((s) => ({
          companies: s.companies.filter((c) => c.id !== company.id && c.id !== saved.id),
        }));
        throw new Error(
          "Company was not saved to the database. Check DATABASE_URL on the server and try again.",
        );
      }

      useCompanyPortalStore.getState().generateAccessForCompany(persisted);
      set({ companies: rows });
      void import("@/services/automation").then(({ dispatchCompanyCreatedAutomation }) => {
        dispatchCompanyCreatedAutomation(persisted);
      });
      return persisted;
    } catch (err) {
      throw err instanceof Error ? err : new Error("Failed to save company");
    }
  },

  updateCompany: (id, data) => {
    const previous = get().getById(id);
    if (!previous) return;
    set((s) => ({
      companies: s.companies.map((c) => (c.id === id ? touch({ ...c, ...data }) : c)),
    }));
    const company = get().getById(id);
    if (company) {
      logActivity({ who: "You", what: `Updated company ${company.name}`, kind: "info", companyId: id });
      serverSyncWithRollback(
        "updateCompany",
        () =>
          apiUpdateCompany({
            data: {
              id,
              patch: {
                ...data,
                modules: data.modules ?? company.modules,
              },
            },
          }),
        () => {
          set((s) => ({
            companies: s.companies.map((c) => (c.id === id ? previous : c)),
          }));
        },
      );
    }
  },

  updateCompaniesCommercialBatch: async (updates) => {
    if (updates.length === 0) return 0;
    const previous = get().companies;
    const byId = new Map(previous.map((c) => [c.id, c]));
    const now = nowIso();

    for (const row of updates) {
      const existing = byId.get(row.id);
      if (!existing) continue;
      byId.set(row.id, touch({ ...existing, ...row.patch, updatedAt: now }));
    }

    set({ companies: [...byId.values()] });
    try {
      const res = await apiUpdateCompaniesCommercialBatch({
        data: {
          updates: updates.map((row) => ({
            id: row.id,
            patch: row.patch,
          })),
        },
      });
      set({ companies: res.companies });
      logActivity({
        who: "You",
        what: `Bulk updated commercial data for ${res.updated} companies`,
        kind: "info",
      });
      return res.updated;
    } catch (err) {
      set({ companies: previous });
      throw err instanceof Error ? err : new Error("Failed to bulk update companies");
    }
  },

  deleteCompany: (id) => {
    const company = get().getById(id);
    if (!company) return undefined;
    set((s) => ({ companies: s.companies.filter((c) => c.id !== id) }));
    logActivity({ who: "You", what: `Deleted company ${company.name}`, kind: "warning", companyId: id });
    serverSyncWithRollback(
      "deleteCompany",
      () => apiDeleteCompany({ data: { id } }),
      () => {
        set((s) => ({ companies: [company, ...s.companies] }));
      },
    );
    return company;
  },

  completeCompany: (id) => {
    const company = get().getById(id);
    if (!company) return;
    const now = nowIso();

    // 1. Mark all linked projects completed & 100% checklist + milestones
    const linked = useProjectStore.getState().getByCompany(id);
    for (const p of linked) {
      useProjectStore.getState().completeProject(p.id);
    }

    // 2. Mark all opted-in modules (or all if none opted-in) live
    let nextModules = normalizeCompanyModules(company.modules);
    const hasOptedIn = nextModules.some((m) => m.optedIn);
    if (!hasOptedIn) {
      nextModules = nextModules.map((m) => ({ ...m, optedIn: true, liveAt: m.liveAt ?? now }));
    } else {
      nextModules = nextModules.map((m) =>
        m.optedIn ? { ...m, liveAt: m.liveAt ?? now } : m,
      );
    }

    set((s) => ({
      companies: s.companies.map((c) =>
        c.id === id ? touch({ ...c, status: "completed", modules: nextModules }) : c,
      ),
    }));

    logActivity({
      who: "You",
      what: `Completed company ${company.name} and made all linked projects live`,
      kind: "success",
      companyId: id,
    });

    serverSync("completeCompany", () =>
      apiUpdateCompany({
        data: {
          id,
          patch: {
            status: "completed",
            modules: nextModules,
          },
        },
      }),
    );
  },

  completeCompaniesBulk: (ids) => {
    if (ids.length === 0) return;
    for (const id of ids) {
      get().completeCompany(id);
    }
  },

  getById: (id) => get().companies.find((c) => c.id === id),

  transferManager: (companyId, managerId, who) => {
    const company = get().getById(companyId);
    if (!company) return;
    set((s) => ({
      companies: s.companies.map((c) =>
        c.id === companyId ? touch({ ...c, onboardingManagerId: managerId }) : c,
      ),
    }));
    logActivity({
      who,
      what: `Transferred onboarding manager for ${company.name}`,
      kind: "info",
      companyId,
    });
    serverSync("transferManager", () =>
      apiUpdateCompany({ data: { id: companyId, patch: { onboardingManagerId: managerId } } }),
    );
  },

  assignOnboardingManagerBulk: (companyIds, managerId, who = "You") => {
    if (!managerId || companyIds.length === 0) return;
    const idSet = new Set(companyIds);
    const touched = get().companies.filter((c) => idSet.has(c.id));
    if (touched.length === 0) return;

    set((s) => ({
      companies: s.companies.map((c) =>
        idSet.has(c.id) ? touch({ ...c, onboardingManagerId: managerId }) : c,
      ),
    }));
    logActivity({
      who,
      what: `Assigned onboarding manager to ${touched.length} ${touched.length === 1 ? "company" : "companies"}`,
      kind: "success",
    });
    serverSync("assignOnboardingManagerBulk", () =>
      Promise.all(
        touched.map((c) =>
          apiUpdateCompany({ data: { id: c.id, patch: { onboardingManagerId: managerId } } }),
        ),
      ),
    );
  },

  markRenewed: (id) => {
    const now = nowIso();
    const current = get().getById(id);
    const today = now.slice(0, 10);
    const base =
      current?.planExpiry && current.planExpiry.slice(0, 10) > today
        ? current.planExpiry.slice(0, 10)
        : today;
    const expiryDate = new Date(`${base}T12:00:00`);
    expiryDate.setFullYear(expiryDate.getFullYear() + 1);
    const expiry = expiryDate.toISOString().slice(0, 10);
    set((s) => ({
      companies: s.companies.map((c) =>
        c.id === id
          ? touch({
              ...c,
              renewedAt: now,
              planExpiry: expiry,
            })
          : c,
      ),
    }));
    const company = get().getById(id);
    if (company) {
      logActivity({ who: "You", what: `Renewed plan for ${company.name}`, kind: "success", companyId: id });
    }
    serverSync("renewCompany", () => apiRenewCompany({ data: { id, planExpiry: expiry } }));
  },

  enableModule: (companyId, moduleKey) => {
    const company = get().getById(companyId);
    if (!company) return;
    const today = new Date().toISOString().slice(0, 10);
    let nextModules = normalizeCompanyModules((company as { modules?: unknown }).modules);
    nextModules = nextModules.map((m) =>
      m.moduleKey === moduleKey ? { ...m, optedIn: true, optedOnDate: today } : m,
    );
    set((s) => ({
      companies: s.companies.map((c) => {
        if (c.id !== companyId) return c;
        return touch({ ...c, modules: nextModules });
      }),
    }));
    logActivity({
      who: "You",
      what: `Enabled module ${getModuleLabel(moduleKey)} for ${company.name}`,
      kind: "success",
      companyId,
    });
    serverSync("enableModule", () =>
      apiUpdateCompany({ data: { id: companyId, patch: { modules: nextModules } } }),
    );
  },

  disableModule: (companyId, moduleKey) => {
    const company = get().getById(companyId);
    if (!company) return;
    const nextModules = normalizeCompanyModules(company.modules).map((m) =>
      m.moduleKey === moduleKey
        ? { ...m, optedIn: false, optedOnDate: undefined, liveAt: undefined }
        : m,
    );
    const stillLive =
      nextModules.filter((m) => m.optedIn).length > 0 &&
      nextModules.filter((m) => m.optedIn).every((m) => Boolean(m.liveAt));
    set((s) => ({
      companies: s.companies.map((c) => {
        if (c.id !== companyId) return c;
        return touch({
          ...c,
          modules: nextModules,
          status: stillLive ? "completed" : c.status === "completed" ? "in_progress" : c.status,
        });
      }),
    }));
    logActivity({
      who: "You",
      what: `Disabled module ${getModuleLabel(moduleKey)} for ${company.name}`,
      kind: "warning",
      companyId,
    });
    const updated = get().getById(companyId)!;
    serverSync("disableModule", () =>
      apiUpdateCompany({
        data: {
          id: companyId,
          patch: { modules: nextModules, status: updated.status },
        },
      }),
    );
  },

  setModuleLive: (companyId, moduleKey, live) => {
    const company = get().getById(companyId);
    if (!company) return;
    const now = nowIso();
    const nextModules = normalizeCompanyModules(company.modules).map((m) =>
      m.moduleKey === moduleKey
        ? { ...m, optedIn: live ? true : m.optedIn, liveAt: live ? now : undefined }
        : m,
    );
    const allLive =
      nextModules.filter((m) => m.optedIn).length > 0 &&
      nextModules.filter((m) => m.optedIn).every((m) => Boolean(m.liveAt));
    set((s) => ({
      companies: s.companies.map((c) => {
        if (c.id !== companyId) return c;
        return touch({
          ...c,
          modules: nextModules,
          status: allLive ? "completed" : c.status === "completed" ? "in_progress" : c.status,
        });
      }),
    }));
    logActivity({
      who: "You",
      what: `${live ? "Marked" : "Cleared"} Live on ${getModuleLabel(moduleKey)} for ${company.name}`,
      kind: live ? "success" : "info",
      companyId,
    });
    const updated = get().getById(companyId)!;
    serverSync("setModuleLive", () =>
      apiUpdateCompany({
        data: {
          id: companyId,
          patch: { modules: nextModules, status: updated.status },
        },
      }),
    );
  },

  updateModuleMeta: (companyId, moduleKey, data) => {
    const company = get().getById(companyId);
    if (!company) return;
    const nextModules = normalizeCompanyModules(company.modules).map((m) =>
      m.moduleKey === moduleKey ? { ...m, ...data } : m,
    );
    set((s) => ({
      companies: s.companies.map((c) =>
        c.id === companyId ? touch({ ...c, modules: nextModules }) : c,
      ),
    }));
    serverSync("updateModuleMeta", () =>
      apiUpdateCompany({ data: { id: companyId, patch: { modules: nextModules } } }),
    );
  },
}));
