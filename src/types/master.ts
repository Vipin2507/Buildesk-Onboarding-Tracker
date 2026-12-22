import type { Timestamps } from "./common";

export type FieldValueType =
  | "text"
  | "email"
  | "phone"
  | "number"
  | "date"
  | "textarea"
  | "select"
  | "multiselect"
  | "boolean";

export type MasterFieldDef = Timestamps & {
  id: string;
  /** Stable machine key used in forms/storage. */
  key: string;
  label: string;
  description?: string;
  type: FieldValueType;
  required: boolean;
  enabled: boolean;
  order: number;
  group: string;
  options?: string[];
  placeholder?: string;
};

export type MasterPicklist = Timestamps & {
  id: string;
  key: string;
  label: string;
  description?: string;
  values: string[];
};

export type MasterWorkflowStepDef = Timestamps & {
  id: string;
  key: string;
  label: string;
  description?: string;
  requiresTemplate: boolean;
  enabled: boolean;
  order: number;
  templateName?: string;
};

export type MasterChecklistItemDef = Timestamps & {
  id: string;
  sectionKey: string;
  sectionLabel: string;
  label: string;
  enabled: boolean;
  order: number;
  /** When true, project checklists use a Yes/No value instead of Collected → Uploaded → Live. */
  yesNo?: boolean;
  /** When true, this line is completed once for the company and applied to every project. */
  common?: boolean;
};

export type MasterTemplateDef = Timestamps & {
  id: string;
  name: string;
  category: string;
  description?: string;
  enabled: boolean;
  order: number;
};

export type MasterModuleDef = Timestamps & {
  id: string;
  key: string;
  label: string;
  description: string;
  icon: string;
  enabled: boolean;
  order: number;
};

export type MasterIntegrationDef = Timestamps & {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  order: number;
};

export type MasterTriggerDef = Timestamps & {
  id: string;
  name: string;
  event: string;
  channel: string;
  enabled: boolean;
  order: number;
};

export type MasterPlatformSettings = {
  productName: string;
  productTagline: string;
  supportEmail: string;
  defaultTimezone: string;
  defaultCurrency: string;
  allowViewerApprovals: boolean;
  requireRejectionRemarks: boolean;
  autoLogActivity: boolean;
};

export type MasterInventoryCategory =
  | "Material"
  | "Document Format"
  | "Customer App"
  | "Integration"
  | "Procurement"
  | "Service"
  | "Other";

export const MASTER_INVENTORY_CATEGORIES: MasterInventoryCategory[] = [
  "Material",
  "Document Format",
  "Customer App",
  "Integration",
  "Procurement",
  "Service",
  "Other",
];

/** Step inside an inventory item's custom workflow. */
export type MasterInventoryWorkflowStep = Timestamps & {
  id: string;
  key: string;
  label: string;
  description?: string;
  requiresApproval: boolean;
  requiresUpload: boolean;
  enabled: boolean;
  order: number;
};

/** Leave type shown in Masters. Yearly counts live on MasterLeaveQuota, one row per role. */
export type MasterLeaveType = Timestamps & {
  id: string;
  name: string;
  /** Short code such as CL or SL. */
  code: string;
  paid: boolean;
  enabled: boolean;
  order: number;
};

/** Yearly allowance of one leave type for one role. Missing rows mean 0 days. */
export type MasterLeaveQuota = {
  roleKey: string;
  leaveTypeId: string;
  daysPerYear: number;
};

/** Catalog item with a fully user-managed workflow. */
export type MasterInventoryItem = Timestamps & {
  id: string;
  name: string;
  sku?: string;
  category: MasterInventoryCategory;
  description?: string;
  unit?: string;
  enabled: boolean;
  order: number;
  workflow: MasterInventoryWorkflowStep[];
};
