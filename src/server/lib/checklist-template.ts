import { and, eq } from "drizzle-orm";

import { CHECKLIST_TEMPLATE } from "@/data/constants";
import {
  MODULE_CHECKLISTS,
  moduleChecklistLabels,
  moduleOwnedSectionKeys,
  postSalesLabelsFromCatalog,
  resolveModuleChecklist,
  type MasterChecklistCatalogItem,
  type ModuleChecklistKey,
} from "@/data/module-checklists";
import { newId, nowIso } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";

function readMasterChecklist(): MasterChecklistCatalogItem[] | null {
  try {
    const row = getDb().select().from(t.appConfig).where(eq(t.appConfig.key, "master")).get();
    if (!row?.valueJson) return null;
    const parsed = JSON.parse(row.valueJson) as { checklistItems?: unknown };
    if (!Array.isArray(parsed.checklistItems)) return null;
    return parsed.checklistItems.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      if (typeof row.sectionKey !== "string" || typeof row.label !== "string") return [];
      return [
        {
          sectionKey: row.sectionKey,
          sectionLabel: typeof row.sectionLabel === "string" ? row.sectionLabel : row.sectionKey,
          label: row.label,
          enabled: row.enabled !== false,
          order: typeof row.order === "number" ? row.order : 0,
          yesNo: row.yesNo === true,
          common: row.common === true,
        },
      ];
    });
  } catch {
    return null;
  }
}

/** Post Sales rows the project walkthrough owns. Module sections are left alone. */
export function isPostSalesTemplateSection(section: string) {
  return !moduleOwnedSectionKeys().has(section);
}

/** Post Sales template only. Module checklists are inserted separately. Masters catalog wins. */
export function checklistTemplateForProject(_projectId: string): Record<string, readonly string[]> {
  const catalog = readMasterChecklist();
  if (!catalog) return { ...CHECKLIST_TEMPLATE };
  const labels = postSalesLabelsFromCatalog(catalog);
  if (!labels) return { ...CHECKLIST_TEMPLATE };
  return Object.fromEntries(labels);
}

function moduleLabelsFor(moduleKey: ModuleChecklistKey): readonly string[] {
  const catalog = readMasterChecklist();
  const resolved = catalog ? resolveModuleChecklist(moduleKey, catalog) : null;
  if (resolved) return moduleChecklistLabels(resolved);
  return moduleChecklistLabels(MODULE_CHECKLISTS[moduleKey]);
}

function insertMissingChecklistLabels(projectId: string, section: string, labels: readonly string[]) {
  const db = getDb();
  const existing = new Set(
    db
      .select({ label: t.onboardingChecklistItems.label })
      .from(t.onboardingChecklistItems)
      .where(
        and(
          eq(t.onboardingChecklistItems.projectId, projectId),
          eq(t.onboardingChecklistItems.section, section),
        ),
      )
      .all()
      .map((row) => row.label),
  );
  const now = nowIso();
  for (const label of labels) {
    if (existing.has(label)) continue;
    db.insert(t.onboardingChecklistItems)
      .values({
        id: newId(),
        projectId,
        section,
        label,
        collected: false,
        uploaded: false,
        live: false,
        notApplicable: false,
        remarks: "",
        assigneeUserId: null,
        dueDate: null,
        source: "default",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    existing.add(label);
  }
}

/** Add this module's checklist onto every project of the company. Does not touch Post Sales rows. */
export function ensureModuleChecklistForCompany(companyId: string, moduleKey: ModuleChecklistKey) {
  const definition = MODULE_CHECKLISTS[moduleKey];
  const db = getDb();
  const projects = db.select().from(t.projects).where(eq(t.projects.companyId, companyId)).all();
  const labels = moduleLabelsFor(moduleKey);
  for (const project of projects) {
    insertMissingChecklistLabels(project.id, definition.section, labels);
  }
}

/** Seed every opted-in module checklist for one project. */
export function ensureOptedModuleChecklistsForProject(projectId: string) {
  const db = getDb();
  const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get();
  if (!project) return;
  const opted = db
    .select({ moduleKey: t.companyModules.moduleKey })
    .from(t.companyModules)
    .where(
      and(eq(t.companyModules.companyId, project.companyId), eq(t.companyModules.optedIn, true)),
    )
    .all();
  for (const row of opted) {
    if (!(row.moduleKey in MODULE_CHECKLISTS)) continue;
    const moduleKey = row.moduleKey as ModuleChecklistKey;
    const definition = MODULE_CHECKLISTS[moduleKey];
    insertMissingChecklistLabels(projectId, definition.section, moduleLabelsFor(moduleKey));
  }
}

/** Keep the SQLite master catalog in sync when a line is converted to Yes/No. */
export function persistMasterChecklistYesNo(section: string, label: string, yesNo: boolean) {
  const db = getDb();
  const row = db.select().from(t.appConfig).where(eq(t.appConfig.key, "master")).get();
  if (!row?.valueJson) return false;
  try {
    const parsed = JSON.parse(row.valueJson) as { checklistItems?: unknown };
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.checklistItems)) return false;
    let changed = false;
    const now = nowIso();
    parsed.checklistItems = parsed.checklistItems.map((item) => {
      if (!item || typeof item !== "object") return item;
      const entry = item as Record<string, unknown>;
      if (entry.sectionKey !== section || entry.label !== label) return item;
      changed = true;
      return { ...entry, yesNo, updatedAt: now };
    });
    if (!changed) return false;
    db.update(t.appConfig)
      .set({ valueJson: JSON.stringify(parsed), updatedAt: now })
      .where(eq(t.appConfig.key, "master"))
      .run();
    return true;
  } catch {
    return false;
  }
}

export function isCommonCatalogItem(section: string, label: string) {
  const catalog = readMasterChecklist() ?? [];
  return catalog.some(
    (item) =>
      item.sectionKey === section &&
      item.label === label &&
      item.common === true &&
      item.enabled !== false,
  );
}

function commonCatalogItems() {
  return (readMasterChecklist() ?? []).filter(
    (item) => item.common === true && item.enabled !== false && item.label.trim(),
  );
}

function checklistRowHasProgress(row: {
  collected: boolean;
  uploaded: boolean;
  live: boolean;
  notApplicable: boolean | null;
}) {
  return Boolean(row.collected || row.uploaded || row.live || row.notApplicable);
}

/** Copy company-wide common steps onto a project that has not started those lines yet. */
export function inheritCommonChecklistStateForProject(projectId: string) {
  const common = commonCatalogItems();
  if (common.length === 0) return;
  const db = getDb();
  const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get();
  if (!project) return;
  const siblingIds = db
    .select({ id: t.projects.id })
    .from(t.projects)
    .where(eq(t.projects.companyId, project.companyId))
    .all()
    .map((row) => row.id)
    .filter((id) => id !== projectId);
  if (siblingIds.length === 0) return;
  const now = nowIso();
  for (const item of common) {
    const current = db
      .select()
      .from(t.onboardingChecklistItems)
      .where(
        and(
          eq(t.onboardingChecklistItems.projectId, projectId),
          eq(t.onboardingChecklistItems.section, item.sectionKey),
          eq(t.onboardingChecklistItems.label, item.label),
        ),
      )
      .get();
    if (!current || checklistRowHasProgress(current)) continue;
    const source = db
      .select()
      .from(t.onboardingChecklistItems)
      .where(
        and(
          eq(t.onboardingChecklistItems.section, item.sectionKey),
          eq(t.onboardingChecklistItems.label, item.label),
        ),
      )
      .all()
      .find((row) => siblingIds.includes(row.projectId) && checklistRowHasProgress(row));
    if (!source) continue;
    db.update(t.onboardingChecklistItems)
      .set({
        collected: source.collected,
        uploaded: source.uploaded,
        live: source.live,
        collectedAt: source.collectedAt,
        uploadedAt: source.uploadedAt,
        liveAt: source.liveAt,
        notApplicable: source.notApplicable,
        updatedAt: now,
      })
      .where(eq(t.onboardingChecklistItems.id, current.id))
      .run();
  }
}

/** Copy this project's common-step state onto every other project in the company. */
export function copyCommonChecklistStateFromProject(projectId: string) {
  const common = commonCatalogItems();
  if (common.length === 0) return;
  const db = getDb();
  const project = db.select().from(t.projects).where(eq(t.projects.id, projectId)).get();
  if (!project) return;
  const siblingIds = db
    .select({ id: t.projects.id })
    .from(t.projects)
    .where(eq(t.projects.companyId, project.companyId))
    .all()
    .map((row) => row.id)
    .filter((id) => id !== projectId);
  if (siblingIds.length === 0) return;
  const now = nowIso();
  for (const item of common) {
    const source = db
      .select()
      .from(t.onboardingChecklistItems)
      .where(
        and(
          eq(t.onboardingChecklistItems.projectId, projectId),
          eq(t.onboardingChecklistItems.section, item.sectionKey),
          eq(t.onboardingChecklistItems.label, item.label),
        ),
      )
      .get();
    if (!source) continue;
    for (const siblingId of siblingIds) {
      db.update(t.onboardingChecklistItems)
        .set({
          collected: source.collected,
          uploaded: source.uploaded,
          live: source.live,
          collectedAt: source.collectedAt,
          uploadedAt: source.uploadedAt,
          liveAt: source.liveAt,
          notApplicable: source.notApplicable,
          updatedAt: now,
        })
        .where(
          and(
            eq(t.onboardingChecklistItems.projectId, siblingId),
            eq(t.onboardingChecklistItems.section, item.sectionKey),
            eq(t.onboardingChecklistItems.label, item.label),
          ),
        )
        .run();
    }
  }
}

/** Seed every opted-in module checklist across the company's projects. */
export function ensureModuleChecklistsForCompany(companyId: string) {
  const db = getDb();
  const projects = db.select().from(t.projects).where(eq(t.projects.companyId, companyId)).all();
  for (const project of projects) {
    ensureOptedModuleChecklistsForProject(project.id);
    inheritCommonChecklistStateForProject(project.id);
  }
}
