import type {
  ChecklistPhase,
  CustomerAppConfig,
  CustomerRecord,
  OnboardingChecklistItem,
  OtherCharge,
  PaymentRecord,
  UnitUpload,
  UploadType,
} from "@/types";
import { newId, nowIso } from "@/types";
import { CHECKLIST_TEMPLATE } from "@/data/constants";
import { logActivity } from "./useActivityStore";
import { recordAttachment } from "./useNotesAttachmentsStore";
import { createStore, touch } from "./persist";
import { useProjectStore } from "./useProjectStore";
import { useMasterStore } from "./useMasterStore";
import { isCommonChecklistItem } from "@/data/module-checklists";
import { ATTACHMENT_CATEGORY_LABEL } from "@/types";
import {
  toggleChecklist as apiToggleChecklist,
  setChecklistYesNo as apiSetChecklistYesNo,
  syncCommonChecklist as apiSyncCommonChecklist,
  completeProjectChecklist as apiCompleteProjectChecklist,
  setChecklistNotApplicable as apiSetNotApplicable,
  updateChecklistRemarks as apiUpdateRemarks,
  updateChecklistAssignment as apiUpdateAssignment,
  setDocumentRequired as apiSetDocumentRequired,
  addOtherCharge as apiAddCharge,
  updateOtherCharge as apiUpdateCharge,
  deleteOtherCharge as apiDeleteCharge,
  simulateUpload as apiSimulateUpload,
  listChecklist as apiListChecklist,
  upsertCustomerAppConfig as apiUpsertCustomerApp,
} from "@/lib/api";
import { serverSync, serverSyncWithRollback } from "@/lib/sync";
import { calcChecklistProgress, isChecklistItemComplete, applyChecklistPhaseToggle, applyChecklistPhaseDate, applyChecklistYesNo } from "@/lib/checklist";

type OnboardingState = {
  checklistItems: OnboardingChecklistItem[];
  otherCharges: OtherCharge[];
  uploads: UnitUpload[];
  customerRecords: CustomerRecord[];
  paymentRecords: PaymentRecord[];
  customerAppConfigs: CustomerAppConfig[];

  initChecklistForProject: (projectId: string) => void;
  /** Replace client checklist rows for a project with authoritative server rows. */
  replaceChecklistForProject: (projectId: string, items: OnboardingChecklistItem[]) => void;
  removeProjectData: (projectId: string) => void;

  toggleChecklist: (id: string, phase: ChecklistPhase, who?: string, at?: string) => void;
  applyCommonChecklistChange: (
    companyId: string,
    section: string,
    label: string,
    change:
      | { action: "toggle"; phase: ChecklistPhase; at?: string }
      | { action: "yesNo"; yes: boolean; at?: string }
      | { action: "phaseDate"; phase: ChecklistPhase; at: string }
      | { action: "notApplicable"; notApplicable: boolean },
    who?: string,
  ) => void;
  setChecklistYesNo: (id: string, yes: boolean, at?: string, who?: string) => void;
  replaceAllChecklist: (items: OnboardingChecklistItem[]) => void;
  mergeChecklistItems: (items: OnboardingChecklistItem[]) => void;
  setChecklistPhaseDate: (id: string, phase: ChecklistPhase, at: string, who?: string) => void;
  setChecklistNotApplicable: (id: string, notApplicable: boolean, who?: string) => void;
  updateChecklistRemarks: (id: string, remarks: string) => void;
  updateChecklistAssignment: (
    id: string,
    data: Pick<OnboardingChecklistItem, "assigneeUserId" | "dueDate">,
  ) => void;
  /** Mark every applicable checklist item fully complete for a project. */
  completeAllChecklistForProject: (projectId: string, who?: string) => void;
  /** When required, adds a Documents checklist step for this customer project. */
  setDocumentRequired: (projectId: string, documentName: string, required: boolean, who?: string) => void;
  isDocumentRequired: (projectId: string, documentName: string) => boolean;
  getChecklistByProject: (projectId: string) => OnboardingChecklistItem[];
  getProjectProgress: (projectId: string) => number;
  canGoLive: (projectId: string) => boolean;

  addOtherCharge: (data: Omit<OtherCharge, "id" | "createdAt" | "updatedAt">) => void;
  updateOtherCharge: (id: string, data: Partial<OtherCharge>) => void;
  deleteOtherCharge: (id: string) => void;
  getOtherChargesByProject: (projectId: string) => OtherCharge[];

  simulateUpload: (projectId: string, type: UploadType, fileName: string, companyId?: string) => void;
  removeUpload: (id: string) => void;
  getUploadsByProject: (projectId: string) => UnitUpload[];

  updateCustomerAppConfig: (projectId: string, data: Partial<CustomerAppConfig>) => void;
  getCustomerAppConfig: (projectId: string) => CustomerAppConfig | undefined;
};

function calcProgress(items: OnboardingChecklistItem[]) {
  return calcChecklistProgress(items);
}

function companyIdForProject(projectId: string) {
  return useProjectStore.getState().projects.find((project) => project.id === projectId)?.companyId;
}

function isCommonItem(item: Pick<OnboardingChecklistItem, "section" | "label">) {
  return isCommonChecklistItem(useMasterStore.getState().checklistItems, item.section, item.label);
}

function companyChecklistTargets(item: OnboardingChecklistItem) {
  const companyId = companyIdForProject(item.projectId);
  if (!companyId) return [item];
  const projectIds = new Set(
    useProjectStore
      .getState()
      .projects.filter((project) => project.companyId === companyId)
      .map((project) => project.id),
  );
  return getOnboardingItems().filter(
    (row) =>
      projectIds.has(row.projectId) && row.section === item.section && row.label === item.label,
  );
}

function getOnboardingItems() {
  return useOnboardingStore.getState().checklistItems;
}

function syncCompanyProgress(projectIds: string[]) {
  queueMicrotask(() => {
    void import("@/lib/progress-onboarding-bridge").then((m) => {
      for (const projectId of projectIds) m.syncProgressFromChecklist(projectId);
    });
  });
}

export const useOnboardingStore = createStore<OnboardingState>((set, get) => ({
  checklistItems: [],
  otherCharges: [],
  uploads: [],
  customerRecords: [],
  paymentRecords: [],
  customerAppConfigs: [],

  initChecklistForProject: (projectId) => {
    // Always refresh from server so template restructures (prune/add) apply.
    void apiListChecklist({ data: { projectId } })
      .then((items) => {
        if (!items) return;
        get().replaceChecklistForProject(projectId, items);
        queueMicrotask(() => {
          void import("@/lib/progress-onboarding-bridge").then((m) =>
            m.reconcileProgressAndChecklist(projectId),
          );
        });
      })
      .catch(() => {
        // Offline / bootstrap race: still try local reconcile.
        queueMicrotask(() => {
          void import("@/lib/progress-onboarding-bridge").then((m) =>
            m.reconcileProgressAndChecklist(projectId),
          );
        });
      });
    const hadConfig = get().customerAppConfigs.some((c) => c.projectId === projectId);
    if (!hadConfig) {
      const config: CustomerAppConfig = {
        projectId,
        mode: "buildesk",
        appName: "Customer App",
        primaryColor: "#2563eb",
        logoUrl: "",
        supportEmail: "",
        supportPhone: "",
        publishStatus: "draft",
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      set((s) => ({ customerAppConfigs: [...s.customerAppConfigs, config] }));
      serverSync("customerApp", () => apiUpsertCustomerApp({ data: { projectId, patch: config } }));
    }
  },

  replaceChecklistForProject: (projectId, items) => {
    set((s) => ({
      checklistItems: [
        ...s.checklistItems.filter((i) => i.projectId !== projectId),
        ...items,
      ],
    }));
  },

  removeProjectData: (projectId) => {
    set((s) => ({
      checklistItems: s.checklistItems.filter((i) => i.projectId !== projectId),
      otherCharges: s.otherCharges.filter((i) => i.projectId !== projectId),
      uploads: s.uploads.filter((i) => i.projectId !== projectId),
      customerRecords: s.customerRecords.filter((i) => i.projectId !== projectId),
      paymentRecords: s.paymentRecords.filter((i) => i.projectId !== projectId),
      customerAppConfigs: s.customerAppConfigs.filter((i) => i.projectId !== projectId),
    }));
  },

  toggleChecklist: (id, phase, who = "You", at) => {
    const item = get().checklistItems.find((i) => i.id === id);
    if (!item || item.notApplicable) return;
    const commonCompanyId = isCommonItem(item) ? companyIdForProject(item.projectId) : undefined;
    if (commonCompanyId) {
      get().applyCommonChecklistChange(
        commonCompanyId,
        item.section,
        item.label,
        { action: "toggle", phase, at },
        who,
      );
      return;
    }
    const next = applyChecklistPhaseToggle(item, phase, at);
    if (!next) return;
    const updated = touch(next);
    const targets = isCommonItem(item) ? companyChecklistTargets(item) : [item];
    const targetIds = new Set(targets.map((row) => row.id));
    set((s) => ({
      checklistItems: s.checklistItems.map((i) =>
        targetIds.has(i.id)
          ? touch({
              ...i,
              collected: updated.collected,
              uploaded: updated.uploaded,
              live: updated.live,
              collectedAt: updated.collectedAt,
              uploadedAt: updated.uploadedAt,
              liveAt: updated.liveAt,
              notApplicable: updated.notApplicable,
            })
          : i,
      ),
    }));
    logActivity({
      who,
      what: isCommonItem(item)
        ? `Toggled common step "${item.label}" → ${phase} for every project`
        : `Toggled "${item.label}" → ${phase} for project`,
      kind: "info",
      projectId: item.projectId,
    });
    const companyId = companyIdForProject(item.projectId);
    if (isCommonItem(item) && companyId) {
      serverSync("syncCommonChecklist", () =>
        apiSyncCommonChecklist({
          data: {
            companyId,
            section: item.section,
            label: item.label,
            change: { action: "toggle", phase, at },
          },
        }).then((rows) => {
          if (rows) get().mergeChecklistItems(rows);
          return rows;
        }),
      );
    } else {
      serverSync("toggleChecklist", () => apiToggleChecklist({ data: { id, phase, at } }));
    }
    syncCompanyProgress(targets.map((row) => row.projectId));
  },

  setChecklistYesNo: (id, yes, at, who = "You") => {
    const item = get().checklistItems.find((i) => i.id === id);
    if (!item || item.notApplicable) return;
    const commonCompanyId = isCommonItem(item) ? companyIdForProject(item.projectId) : undefined;
    if (commonCompanyId) {
      get().applyCommonChecklistChange(
        commonCompanyId,
        item.section,
        item.label,
        { action: "yesNo", yes, at },
        who,
      );
      return;
    }
    const next = applyChecklistYesNo(item, yes, at);
    if (!next) return;
    const updated = touch(next);
    const targets = isCommonItem(item) ? companyChecklistTargets(item) : [item];
    const targetIds = new Set(targets.map((row) => row.id));
    set((s) => ({
      checklistItems: s.checklistItems.map((i) =>
        targetIds.has(i.id)
          ? touch({
              ...i,
              collected: updated.collected,
              uploaded: updated.uploaded,
              live: updated.live,
              collectedAt: updated.collectedAt,
              uploadedAt: updated.uploadedAt,
              liveAt: updated.liveAt,
              notApplicable: updated.notApplicable,
            })
          : i,
      ),
    }));
    logActivity({
      who,
      what: isCommonItem(item)
        ? `${yes ? "Marked Yes" : "Marked No"} on common step "${item.label}" for every project`
        : `${yes ? "Marked Yes" : "Marked No"} on "${item.label}"`,
      kind: "info",
      projectId: item.projectId,
    });
    const companyId = companyIdForProject(item.projectId);
    if (isCommonItem(item) && companyId) {
      serverSync("syncCommonChecklist", () =>
        apiSyncCommonChecklist({
          data: {
            companyId,
            section: item.section,
            label: item.label,
            change: { action: "yesNo", yes, at },
          },
        }).then((rows) => {
          if (rows) get().mergeChecklistItems(rows);
          return rows;
        }),
      );
    } else {
      serverSync("setChecklistYesNo", () => apiSetChecklistYesNo({ data: { id, yes, at } }));
    }
    syncCompanyProgress(targets.map((row) => row.projectId));
  },

  replaceAllChecklist: (items) => set({ checklistItems: items }),

  mergeChecklistItems: (items) => {
    if (items.length === 0) return;
    const byId = new Map(items.map((item) => [item.id, item]));
    set((s) => ({
      checklistItems: s.checklistItems.map((item) => byId.get(item.id) ?? item),
    }));
  },

  applyCommonChecklistChange: (companyId, section, label, change, who = "You") => {
    const projectIds = new Set(
      useProjectStore
        .getState()
        .projects.filter((project) => project.companyId === companyId)
        .map((project) => project.id),
    );
    const targets = get().checklistItems.filter(
      (row) => projectIds.has(row.projectId) && row.section === section && row.label === label,
    );
    if (targets.length === 0) return;
    const applicable = targets.filter((row) => !row.notApplicable);
    const representative =
      applicable.length === 0
        ? { ...targets[0]!, notApplicable: true, collected: false, uploaded: false, live: false }
        : {
            ...targets[0]!,
            notApplicable: false,
            collected: applicable.every((row) => row.collected),
            uploaded: applicable.every((row) => row.uploaded),
            live: applicable.every((row) => row.live),
          };
    let next = representative;
    if (change.action === "toggle") {
      const applied = applyChecklistPhaseToggle(representative, change.phase, change.at);
      if (!applied) return;
      next = applied;
    } else if (change.action === "yesNo") {
      const applied = applyChecklistYesNo(representative, change.yes, change.at);
      if (!applied) return;
      next = applied;
    } else if (change.action === "phaseDate") {
      const applied = applyChecklistPhaseDate(representative, change.phase, change.at);
      if (!applied) return;
      next = applied;
    } else if (change.notApplicable) {
      next = {
        ...representative,
        notApplicable: true,
        collected: false,
        uploaded: false,
        live: false,
        collectedAt: undefined,
        uploadedAt: undefined,
        liveAt: undefined,
      };
    } else {
      next = { ...representative, notApplicable: false };
    }
    const targetIds = new Set(targets.map((row) => row.id));
    set((s) => ({
      checklistItems: s.checklistItems.map((row) =>
        targetIds.has(row.id)
          ? touch({
              ...row,
              collected: next.collected,
              uploaded: next.uploaded,
              live: next.live,
              collectedAt: next.collectedAt,
              uploadedAt: next.uploadedAt,
              liveAt: next.liveAt,
              notApplicable: next.notApplicable,
            })
          : row,
      ),
    }));
    logActivity({
      who,
      what: `Updated common step "${label}" for every project`,
      kind: "info",
    });
    serverSync("syncCommonChecklist", () =>
      apiSyncCommonChecklist({
        data: { companyId, section, label, change },
      }).then((rows) => {
        if (rows) get().mergeChecklistItems(rows);
        return rows;
      }),
    );
    syncCompanyProgress([...projectIds]);
  },

  setChecklistPhaseDate: (id, phase, at, who = "You") => {
    const item = get().checklistItems.find((i) => i.id === id);
    if (!item || item.notApplicable || !item[phase]) return;
    const commonCompanyId = isCommonItem(item) ? companyIdForProject(item.projectId) : undefined;
    if (commonCompanyId) {
      get().applyCommonChecklistChange(
        commonCompanyId,
        item.section,
        item.label,
        { action: "phaseDate", phase, at },
        who,
      );
      return;
    }
    const next = applyChecklistPhaseDate(item, phase, at);
    if (!next) return;
    const updated = touch(next);
    const targets = isCommonItem(item) ? companyChecklistTargets(item) : [item];
    const targetIds = new Set(targets.map((row) => row.id));
    set((s) => ({
      checklistItems: s.checklistItems.map((i) =>
        targetIds.has(i.id)
          ? touch({
              ...i,
              collected: updated.collected,
              uploaded: updated.uploaded,
              live: updated.live,
              collectedAt: updated.collectedAt,
              uploadedAt: updated.uploadedAt,
              liveAt: updated.liveAt,
              notApplicable: updated.notApplicable,
            })
          : i,
      ),
    }));
    logActivity({
      who,
      what: isCommonItem(item)
        ? `Updated common step "${item.label}" ${phase} date for every project`
        : `Updated "${item.label}" ${phase} date`,
      kind: "info",
      projectId: item.projectId,
    });
    const companyId = companyIdForProject(item.projectId);
    if (isCommonItem(item) && companyId) {
      serverSync("syncCommonChecklist", () =>
        apiSyncCommonChecklist({
          data: {
            companyId,
            section: item.section,
            label: item.label,
            change: { action: "phaseDate", phase, at },
          },
        }).then((rows) => {
          if (rows) get().mergeChecklistItems(rows);
          return rows;
        }),
      );
    } else {
      serverSync("toggleChecklist", () => apiToggleChecklist({ data: { id, phase, at } }));
    }
  },

  completeAllChecklistForProject: (projectId, who = "You") => {
    const now = nowIso();
    const hasItems = get().checklistItems.some((i) => i.projectId === projectId);
    if (!hasItems) {
      const seeded: OnboardingChecklistItem[] = [];
      for (const [section, labels] of Object.entries(CHECKLIST_TEMPLATE)) {
        for (const label of labels) {
          seeded.push({
            id: newId(),
            projectId,
            section,
            label,
            collected: true,
            uploaded: true,
            live: true,
            collectedAt: now,
            uploadedAt: now,
            liveAt: now,
            notApplicable: false,
            remarks: "",
            source: "default",
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      set((s) => ({
        checklistItems: [...s.checklistItems, ...seeded],
      }));
    } else {
      set((s) => ({
        checklistItems: s.checklistItems.map((i) => {
          if (i.projectId !== projectId || i.notApplicable) return i;
          if (i.collected && i.uploaded && i.live) return i;
          return {
            ...i,
            collected: true,
            uploaded: true,
            live: true,
            collectedAt: i.collectedAt ?? now,
            uploadedAt: i.uploadedAt ?? now,
            liveAt: i.liveAt ?? now,
            updatedAt: now,
          };
        }),
      }));
    }
    logActivity({
      who,
      what: "Completed all onboarding checklist items",
      kind: "success",
      projectId,
    });
    const companyId = companyIdForProject(projectId);
    if (companyId) {
      const siblingIds = useProjectStore
        .getState()
        .projects.filter((project) => project.companyId === companyId)
        .map((project) => project.id);
      set((s) => ({
        checklistItems: s.checklistItems.map((item) => {
          if (!siblingIds.includes(item.projectId) || item.projectId === projectId) return item;
          if (!isCommonItem(item) || item.notApplicable) return item;
          return {
            ...item,
            collected: true,
            uploaded: true,
            live: true,
            collectedAt: item.collectedAt ?? now,
            uploadedAt: item.uploadedAt ?? now,
            liveAt: item.liveAt ?? now,
            updatedAt: now,
          };
        }),
      }));
    }
    serverSync("completeProjectChecklist", () =>
      apiCompleteProjectChecklist({ data: { projectId } }),
    );
    syncCompanyProgress(
      companyId
        ? useProjectStore
            .getState()
            .projects.filter((project) => project.companyId === companyId)
            .map((project) => project.id)
        : [projectId],
    );
  },

  setChecklistNotApplicable: (id, notApplicable, who = "You") => {
    const item = get().checklistItems.find((i) => i.id === id);
    if (!item) return;
    const commonCompanyId = isCommonItem(item) ? companyIdForProject(item.projectId) : undefined;
    if (commonCompanyId) {
      get().applyCommonChecklistChange(
        commonCompanyId,
        item.section,
        item.label,
        { action: "notApplicable", notApplicable },
        who,
      );
      return;
    }
    const updated = touch({
      ...item,
      notApplicable,
      ...(notApplicable
        ? {
            collected: false,
            uploaded: false,
            live: false,
            collectedAt: undefined,
            uploadedAt: undefined,
            liveAt: undefined,
          }
        : {}),
    });
    const targets = isCommonItem(item) ? companyChecklistTargets(item) : [item];
    const targetIds = new Set(targets.map((row) => row.id));
    set((s) => ({
      checklistItems: s.checklistItems.map((i) =>
        targetIds.has(i.id)
          ? touch({
              ...i,
              collected: updated.collected,
              uploaded: updated.uploaded,
              live: updated.live,
              collectedAt: updated.collectedAt,
              uploadedAt: updated.uploadedAt,
              liveAt: updated.liveAt,
              notApplicable: updated.notApplicable,
            })
          : i,
      ),
    }));
    logActivity({
      who,
      what: notApplicable
        ? `Marked "${item.label}" as not applicable`
        : `Cleared N/A on "${item.label}"`,
      kind: "info",
      projectId: item.projectId,
    });
    const companyId = companyIdForProject(item.projectId);
    if (isCommonItem(item) && companyId) {
      serverSync("syncCommonChecklist", () =>
        apiSyncCommonChecklist({
          data: {
            companyId,
            section: item.section,
            label: item.label,
            change: { action: "notApplicable", notApplicable },
          },
        }).then((rows) => {
          if (rows) get().mergeChecklistItems(rows);
          return rows;
        }),
      );
    } else {
      serverSync("setChecklistNotApplicable", () =>
        apiSetNotApplicable({ data: { id, notApplicable } }),
      );
    }
    syncCompanyProgress(targets.map((row) => row.projectId));
  },

  updateChecklistRemarks: (id, remarks) => {
    set((s) => ({
      checklistItems: s.checklistItems.map((i) => (i.id === id ? touch({ ...i, remarks }) : i)),
    }));
    serverSync("checklistRemarks", () => apiUpdateRemarks({ data: { id, remarks } }));
  },

  updateChecklistAssignment: (id, data) => {
    const previous = get().checklistItems.find((i) => i.id === id);
    if (!previous) return;
    const updated = touch({ ...previous, ...data });
    set((s) => ({
      checklistItems: s.checklistItems.map((i) => (i.id === id ? updated : i)),
    }));
    serverSyncWithRollback(
      "checklistAssignment",
      () =>
        apiUpdateAssignment({
          data: {
            id,
            assigneeUserId: data.assigneeUserId || null,
            dueDate: data.dueDate || null,
          },
        }).then((saved) => {
          set((s) => ({
            checklistItems: s.checklistItems.map((i) => (i.id === id ? saved : i)),
          }));
          return saved;
        }),
      () =>
        set((s) => ({
          checklistItems: s.checklistItems.map((i) => (i.id === id ? previous : i)),
        })),
    );
  },

  isDocumentRequired: (projectId, documentName) =>
    get().checklistItems.some(
      (i) =>
        i.projectId === projectId &&
        i.label === documentName &&
        i.source === "required-document",
    ),

  setDocumentRequired: (projectId, documentName, required, who = "You") => {
    const existing = get().checklistItems.find(
      (i) =>
        i.projectId === projectId &&
        i.label === documentName &&
        i.source === "required-document",
    );

    if (required) {
      if (existing) return;
      const item: OnboardingChecklistItem = {
        id: newId(),
        projectId,
        section: "documents",
        label: documentName,
        collected: false,
        uploaded: false,
        live: false,
        notApplicable: false,
        remarks: "",
        source: "required-document",
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      set((s) => ({ checklistItems: [...s.checklistItems, item] }));
      logActivity({
        who,
        what: `Marked "${documentName}" as required — added Documents process step`,
        kind: "info",
        projectId,
      });
      serverSync("setDocumentRequired", () =>
        apiSetDocumentRequired({
          data: { projectId, documentName, required: true, id: item.id },
        }),
      );
      return;
    }

    if (!existing) return;
    set((s) => ({ checklistItems: s.checklistItems.filter((i) => i.id !== existing.id) }));
    logActivity({
      who,
      what: `Cleared required on "${documentName}" — removed Documents process step`,
      kind: "info",
      projectId,
    });
    serverSync("setDocumentRequired", () =>
      apiSetDocumentRequired({ data: { projectId, documentName, required: false } }),
    );
  },

  getChecklistByProject: (projectId) => get().checklistItems.filter((i) => i.projectId === projectId),

  getProjectProgress: (projectId) => calcProgress(get().getChecklistByProject(projectId)),

  canGoLive: (projectId) => {
    const goliveItems = get().checklistItems.filter((i) => i.projectId === projectId && i.section === "golive");
    return goliveItems.length > 0 && goliveItems.every(isChecklistItemComplete);
  },

  addOtherCharge: (data) => {
    const charge: OtherCharge = { ...data, id: newId(), createdAt: nowIso(), updatedAt: nowIso() };
    set((s) => ({ otherCharges: [...s.otherCharges, charge] }));
    logActivity({ who: "You", what: `Added charge: ${charge.name}`, kind: "info", projectId: data.projectId });
    serverSync("addOtherCharge", () =>
      apiAddCharge({
        data: {
          id: charge.id,
          projectId: charge.projectId,
          name: charge.name,
          amount: charge.amount,
          type: charge.type,
        },
      }),
    );
  },

  updateOtherCharge: (id, data) => {
    set((s) => ({
      otherCharges: s.otherCharges.map((c) => (c.id === id ? touch({ ...c, ...data }) : c)),
    }));
    serverSync("updateOtherCharge", () => apiUpdateCharge({ data: { id, patch: data } }));
  },

  deleteOtherCharge: (id) => {
    set((s) => ({ otherCharges: s.otherCharges.filter((c) => c.id !== id) }));
    serverSync("deleteOtherCharge", () => apiDeleteCharge({ data: { id } }));
  },

  getOtherChargesByProject: (projectId) => get().otherCharges.filter((c) => c.projectId === projectId),

  simulateUpload: (projectId, type, fileName, companyId) => {
    const recordCount = 50 + Math.floor(Math.random() * 200);
    const now = nowIso();
    const upload: UnitUpload = {
      id: newId(),
      projectId,
      type,
      fileName,
      recordCount,
      uploadedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    const records: CustomerRecord[] = type === "customer"
      ? Array.from({ length: Math.min(recordCount, 20) }).map((_, i) => ({
          id: newId(),
          projectId,
          name: `Customer ${i + 1}`,
          unit: `A-${100 + i}`,
          phone: `+91 98${String(10000000 + i).slice(0, 8)}`,
          createdAt: now,
          updatedAt: now,
        }))
      : [];
    const payments: PaymentRecord[] = type === "payment"
      ? Array.from({ length: Math.min(recordCount, 15) }).map((_, i) => ({
          id: newId(),
          projectId,
          customerName: `Customer ${i + 1}`,
          amount: 100000 + i * 5000,
          status: (["pending", "received", "overdue"] as const)[i % 3],
          createdAt: now,
          updatedAt: now,
        }))
      : [];

    set((s) => ({
      uploads: [...s.uploads.filter((u) => !(u.projectId === projectId && u.type === type)), upload],
      customerRecords: type === "customer" ? [...s.customerRecords.filter((r) => r.projectId !== projectId), ...records] : s.customerRecords,
      paymentRecords: type === "payment" ? [...s.paymentRecords.filter((r) => r.projectId !== projectId), ...payments] : s.paymentRecords,
    }));

    // Auto-check relevant checklist items
    const sectionMap: Record<UploadType, string> = {
      unit: "unit",
      customer: "customer",
      booking: "payment",
      payment: "payment",
    };
    const section = sectionMap[type];
    const labelMatch: Record<UploadType, string> = {
      unit: "Unit configuration Excel uploaded",
      customer: "Customer data Excel uploaded",
      booking: "Booking data uploaded",
      payment: "Payment data uploaded",
    };
    const items = get().checklistItems.filter(
      (i) => i.projectId === projectId && i.section === section && i.label.includes(labelMatch[type].split(" ")[0]),
    );
    if (items[0]) {
      get().toggleChecklist(items[0].id, "uploaded", "System");
    }

    logActivity({
      who: "You",
      what: `Uploaded ${fileName} (${recordCount} records)`,
      kind: "success",
      projectId,
      companyId,
    });

    const resolvedCompanyId =
      companyId ?? useProjectStore.getState().projects.find((p) => p.id === projectId)?.companyId;

    serverSync("simulateUpload", () =>
      apiSimulateUpload({
        data: { projectId, type, fileName, companyId: resolvedCompanyId },
      }),
    );

    if (resolvedCompanyId) {
      const projectName = useProjectStore.getState().projects.find((p) => p.id === projectId)?.name;
      recordAttachment({
        companyId: resolvedCompanyId,
        projectId,
        fileName,
        purpose: ATTACHMENT_CATEGORY_LABEL[type],
        category: type,
        context: projectName ? `Data migration · ${projectName}` : "Data migration",
        recordCount,
        uploadedBy: "You",
        uploadedAt: now,
      });
    }
  },

  removeUpload: (id) => {
    const upload = get().uploads.find((u) => u.id === id);
    if (!upload) return;
    set((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
    logActivity({ who: "You", what: `Removed upload ${upload.fileName}`, kind: "warning", projectId: upload.projectId });
  },

  getUploadsByProject: (projectId) => get().uploads.filter((u) => u.projectId === projectId),

  updateCustomerAppConfig: (projectId, data) => {
    const previous = get().customerAppConfigs.find((c) => c.projectId === projectId);
    set((s) => ({
      customerAppConfigs: s.customerAppConfigs.map((c) =>
        c.projectId === projectId ? touch({ ...c, ...data }) : c,
      ),
    }));
    logActivity({ who: "You", what: "Updated customer app configuration", kind: "info", projectId });
    serverSyncWithRollback(
      "customerApp",
      () => apiUpsertCustomerApp({ data: { projectId, patch: data } }),
      () => {
        if (!previous) return;
        set((s) => ({
          customerAppConfigs: s.customerAppConfigs.map((c) =>
            c.projectId === projectId ? previous : c,
          ),
        }));
      },
    );
  },

  getCustomerAppConfig: (projectId) => get().customerAppConfigs.find((c) => c.projectId === projectId),
}));

export { CHECKLIST_TEMPLATE, calcProgress };
