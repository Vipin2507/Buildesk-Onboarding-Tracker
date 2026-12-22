import { VENDOR_CHECKLIST_GROUPS } from "@/data/constants";
import type { ModuleKey } from "@/types/module";

/** Sections walked on the Post Sales project checklist. Other modules never use these. */
export const POST_SALES_CHECKLIST_SECTIONS = [
  "project",
  "unit",
  "customer",
  "payment",
  "documents",
  "integrations",
  "golive",
] as const;

export function isPostSalesChecklistSection(section: string) {
  return (POST_SALES_CHECKLIST_SECTIONS as readonly string[]).includes(section);
}

export type ModuleChecklistStep = {
  key: string;
  label: string;
  items: readonly string[];
};

export type ModuleChecklistDefinition = {
  /** Stored on checklist rows. One section per module, so Post Sales can ignore it. */
  section: string;
  steps: readonly ModuleChecklistStep[];
};

export const MODULE_CHECKLIST_KEYS = [
  "vendor-management",
  "labor-management",
  "customer-app",
  "construction-management",
  "project-management",
] as const;

export type ModuleChecklistKey = (typeof MODULE_CHECKLIST_KEYS)[number];

export function isModuleChecklistKey(value: string): value is ModuleChecklistKey {
  return (MODULE_CHECKLIST_KEYS as readonly string[]).includes(value);
}

/** Vendor, Labor, and Construction start from this same checklist. */
export const VENDOR_STYLE_CHECKLIST_STEPS: readonly ModuleChecklistStep[] =
  VENDOR_CHECKLIST_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    items: group.items,
  }));

export type MasterChecklistCatalogItem = {
  sectionKey: string;
  sectionLabel: string;
  label: string;
  enabled?: boolean;
  order?: number;
  yesNo?: boolean;
  common?: boolean;
};

export function isYesNoChecklistItem(
  catalog: readonly MasterChecklistCatalogItem[],
  section: string,
  label: string,
) {
  return catalog.some(
    (item) => item.sectionKey === section && item.label === label && item.yesNo === true,
  );
}

export function isCommonChecklistItem(
  catalog: readonly MasterChecklistCatalogItem[],
  section: string,
  label: string,
) {
  return catalog.some(
    (item) =>
      item.sectionKey === section &&
      item.label === label &&
      item.common === true &&
      item.enabled !== false,
  );
}

/**
 * Steps for one module section. Masters entries win; the built-in list is only
 * the fallback before any catalog rows exist for that section.
 */
export function stepsFromCatalog(
  items: readonly MasterChecklistCatalogItem[],
  sectionKey: string,
  fallback: readonly ModuleChecklistStep[],
): ModuleChecklistStep[] {
  const inSection = items.filter((item) => item.sectionKey === sectionKey);
  if (inSection.length === 0) return fallback.map((step) => ({ ...step, items: [...step.items] }));
  const rows = inSection
    .filter((item) => item.enabled !== false && item.label.trim())
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (rows.length === 0) return [];
  const groups = new Map<string, { label: string; items: string[] }>();
  for (const row of rows) {
    const label = row.sectionLabel.trim() || sectionKey;
    const group = groups.get(label) ?? { label, items: [] };
    if (!group.items.includes(row.label.trim())) group.items.push(row.label.trim());
    groups.set(label, group);
  }
  return [...groups.values()].map((group) => ({
    key: group.label,
    label: group.label,
    items: group.items,
  }));
}

export function moduleOwnedSectionKeys() {
  return new Set(Object.values(MODULE_CHECKLISTS).map((definition) => definition.section));
}

/**
 * Each opted-in module has its own steps. They are stored apart from the
 * Post Sales walkthrough (Project Details → Review & Complete).
 * Labor and Construction use the same steps as Vendor; completion stays separate.
 */
export const MODULE_CHECKLISTS: Record<ModuleChecklistKey, ModuleChecklistDefinition> = {
  "vendor-management": {
    section: "vendor",
    steps: VENDOR_STYLE_CHECKLIST_STEPS,
  },
  "labor-management": {
    section: "labor",
    steps: VENDOR_STYLE_CHECKLIST_STEPS,
  },
  "customer-app": {
    section: "customer-app",
    steps: [
      {
        key: "setup",
        label: "App setup",
        items: ["Customer application started", "White label or Buildesk selected"],
      },
      {
        key: "publish",
        label: "Store release",
        items: ["Android app published", "iOS app published"],
      },
      {
        key: "access",
        label: "Access",
        items: ["Credentials shared"],
      },
      {
        key: "review",
        label: "Review & complete",
        items: ["Customer app handover confirmed"],
      },
    ],
  },
  "construction-management": {
    section: "construction",
    steps: VENDOR_STYLE_CHECKLIST_STEPS,
  },
  "project-management": {
    section: "project-management",
    steps: [
      {
        key: "plan",
        label: "Plan",
        items: ["Milestone plan captured", "Risk register started"],
      },
      {
        key: "delivery",
        label: "Delivery",
        items: ["Delivery governance confirmed"],
      },
      {
        key: "review",
        label: "Review & complete",
        items: ["Project management handover confirmed"],
      },
    ],
  },
};

export function moduleChecklistDefinition(moduleKey: ModuleKey) {
  if (moduleKey === "post-sales") return null;
  return MODULE_CHECKLISTS[moduleKey];
}

export function moduleChecklistLabels(definition: ModuleChecklistDefinition) {
  return definition.steps.flatMap((step) => step.items);
}

/** Live steps for a module: Masters catalog when that section has rows, otherwise the built-in copy. */
export function resolveModuleChecklist(
  moduleKey: ModuleKey,
  catalog: readonly MasterChecklistCatalogItem[],
): ModuleChecklistDefinition | null {
  const fallback = moduleChecklistDefinition(moduleKey);
  if (!fallback) return null;
  return {
    section: fallback.section,
    steps: stepsFromCatalog(catalog, fallback.section, fallback.steps),
  };
}

export function postSalesLabelsFromCatalog(catalog: readonly MasterChecklistCatalogItem[]) {
  const owned = moduleOwnedSectionKeys();
  const inCatalog = catalog.filter((item) => !owned.has(item.sectionKey));
  if (inCatalog.length === 0) return null;
  const labels = new Map<string, string[]>();
  const ordered = inCatalog
    .filter((item) => item.enabled !== false && item.label.trim())
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const item of ordered) {
    const list = labels.get(item.sectionKey) ?? [];
    if (!list.includes(item.label.trim())) list.push(item.label.trim());
    labels.set(item.sectionKey, list);
  }
  return labels;
}

/** Catalog lines, plus documents turned on from the Documents tab. */
export function matchesPostSalesChecklist(
  item: { section: string; label: string; source?: string | null },
  labels: Map<string, string[]> | null,
) {
  if (item.source === "required-document") return item.section === "documents";
  if (!labels) return isPostSalesChecklistSection(item.section);
  return labels.get(item.section)?.includes(item.label) ?? false;
}
