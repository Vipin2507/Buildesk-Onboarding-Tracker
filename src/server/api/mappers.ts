import { asc, desc, eq } from "drizzle-orm";

import type { Company, CompanyModule, ModuleKey, PostSalesProject, PostSalesStep, Project } from "@/types";
import {
  COMPANY_COMMERCIAL_PLAN_NAMES,
  COMPANY_COMMERCIAL_STATUSES,
  COMPANY_PAYMENT_STATUSES,
  migrateLegacyPlan,
  type CompanyCommercialPlanName,
  type CompanyCommercialStatus,
  type CompanyPaymentStatus,
} from "@/types/company";
import { isCrmAccountCompanyStub } from "@/lib/design-ticket-portal";
import { normalizeCompanyModules } from "@/data/module-catalog";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";

export function mapCompany(row: typeof t.companies.$inferSelect, modules: CompanyModule[]): Company {
  let additionalSupportContactIds: string[] | undefined;
  let paymentHistory: Company["paymentHistory"];
  try {
    if (row.additionalSupportContactIdsJson) {
      additionalSupportContactIds = JSON.parse(row.additionalSupportContactIdsJson) as string[];
    }
  } catch {
    additionalSupportContactIds = undefined;
  }
  try {
    if (row.paymentHistoryJson) {
      paymentHistory = JSON.parse(row.paymentHistoryJson) as Company["paymentHistory"];
    }
  } catch {
    paymentHistory = undefined;
  }

  const num = (v: string | null | undefined) => {
    if (v == null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  const commercialStatus = (v: string | null | undefined): CompanyCommercialStatus | undefined => {
    if (!v) return undefined;
    return (COMPANY_COMMERCIAL_STATUSES as readonly string[]).includes(v)
      ? (v as CompanyCommercialStatus)
      : undefined;
  };

  const paymentStatus = (v: string | null | undefined): CompanyPaymentStatus | undefined => {
    if (!v) return undefined;
    return (COMPANY_PAYMENT_STATUSES as readonly string[]).includes(v)
      ? (v as CompanyPaymentStatus)
      : undefined;
  };

  const planName = (v: string | null | undefined): CompanyCommercialPlanName | undefined => {
    if (!v) return undefined;
    return (COMPANY_COMMERCIAL_PLAN_NAMES as readonly string[]).includes(v)
      ? (v as CompanyCommercialPlanName)
      : undefined;
  };

  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    designation: row.designation,
    phone: row.phone,
    email: row.email,
    city: row.city,
    region: (row.region as Company["region"]) || "Rest of India",
    ownerName: row.ownerName ?? "",
    ownerMobile: row.ownerMobile ?? "",
    ownerEmail: row.ownerEmail ?? undefined,
    pocName: row.pocName || row.contact || "",
    pocMobile: row.pocMobile || row.phone || "",
    pocEmail: row.pocEmail ?? undefined,
    officeAddress: row.officeAddress ?? undefined,
    gstNumber: row.gstNumber ?? undefined,
    billingInfo: row.billingInfo ?? undefined,
    onboardingManagerId: row.onboardingManagerId,
    csmId: row.csmId,
    salesAgentId: row.salesAgentId ?? undefined,
    status: row.status as Company["status"],
    modules,
    agreementDate: row.agreementDate,
    startDate: row.startDate || row.agreementDate,
    goLiveTarget: row.goLiveTarget,
    planExpiry: row.planExpiry,
    plan: migrateLegacyPlan(row.plan),
    planName: planName(row.planName),
    health: row.health as Company["health"],
    renewedAt: row.renewedAt ?? undefined,
    companyType: (row.companyType as Company["companyType"]) ?? undefined,
    state: row.state ?? undefined,
    supportManager1Id: row.supportManager1Id ?? undefined,
    supportManager2Id: row.supportManager2Id ?? undefined,
    additionalSupportContactIds,
    annualLicense: row.annualLicense ?? undefined,
    dealSize: num(row.dealSize),
    usersPurchased: row.usersPurchased ?? undefined,
    totalCost: num(row.totalCost),
    paymentReceived: num(row.paymentReceived),
    pendingAmount: num(row.pendingAmount),
    endDate: row.endDate ?? undefined,
    paymentHistory,
    amountWithGst: num(row.amountWithGst),
    taxableAmount: num(row.taxableAmount),
    gstAmount: num(row.gstAmount),
    paymentStatus: paymentStatus(row.paymentStatus),
    commercialStatus: commercialStatus(row.commercialStatus),
    installmentCount: row.installmentCount ?? undefined,
    installmentAmount: num(row.installmentAmount),
    installmentDueDate: row.installmentDueDate ?? undefined,
    cancelledOn: row.cancelledOn ?? undefined,
    whatsappGroupId: row.whatsappGroupId ?? undefined,
    whatsappGroupName: row.whatsappGroupName ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function loadCompanyModules(companyId: string): CompanyModule[] {
  const db = getDb();
  let subByKey = new Map<string, typeof t.moduleSubscriptions.$inferSelect>();
  try {
    const subs = db
      .select()
      .from(t.moduleSubscriptions)
      .where(eq(t.moduleSubscriptions.companyId, companyId))
      .all();
    subByKey = new Map(subs.map((s) => [s.moduleKey, s]));
  } catch {
    // Table may not exist until db:ensure / migrate runs.
  }

  return db
    .select()
    .from(t.companyModules)
    .where(eq(t.companyModules.companyId, companyId))
    .all()
    .map((m) => {
      const sub = subByKey.get(m.moduleKey);
      return {
        moduleKey: m.moduleKey as ModuleKey,
        label: m.label,
        optedIn: m.optedIn,
        optedOnDate: m.optedOnDate ?? undefined,
        liveAt: m.liveAt ?? undefined,
        pocName: m.pocName ?? undefined,
        pocMobile: m.pocMobile ?? undefined,
        subscriptionId: sub?.id,
        subscriptionStatus: (sub?.status as CompanyModule["subscriptionStatus"]) ?? undefined,
        subscriptionStartDate: sub?.startDate ?? m.optedOnDate ?? undefined,
        subscriptionValidUntil: sub?.validUntil ?? undefined,
      };
    });
}

export function loadCompany(id: string): Company | null {
  const db = getDb();
  const row = db.select().from(t.companies).where(eq(t.companies.id, id)).get();
  if (!row) return null;
  return mapCompany(row, normalizeCompanyModules(loadCompanyModules(id)));
}

export function loadCompanies(): Company[] {
  const db = getDb();
  return db
    .select()
    .from(t.companies)
    .orderBy(asc(t.companies.name))
    .all()
    .filter((row) => !isCrmAccountCompanyStub(row.billingInfo))
    .map((row) => mapCompany(row, normalizeCompanyModules(loadCompanyModules(row.id))));
}

export function mapProject(row: typeof t.projects.$inferSelect): Project {
  let otherCharges: Project["otherCharges"] = [];
  let customCharges: string[] = [];
  try {
    otherCharges = JSON.parse(row.otherChargesJson || "[]");
  } catch {
    otherCharges = [];
  }
  try {
    customCharges = JSON.parse(row.customChargesJson || "[]");
  } catch {
    customCharges = [];
  }
  return {
    id: row.id,
    name: row.name,
    companyId: row.companyId,
    type: row.type,
    units: row.units,
    city: row.city,
    rera: row.rera ?? "",
    status: row.status as Project["status"],
    currentStep: row.currentStep,
    startDate: row.startDate ?? undefined,
    goLiveAt: row.goLiveAt ?? undefined,
    address: row.address ?? undefined,
    state: row.state ?? undefined,
    pinCode: row.pinCode ?? undefined,
    totalTowers: row.totalTowers ?? undefined,
    totalFloors: row.totalFloors ?? undefined,
    agreementValue: row.agreementValue ?? undefined,
    dealSize: row.dealSize ?? undefined,
    paymentReceived: row.paymentReceived ?? undefined,
    pendingAmount: row.pendingAmount ?? undefined,
    paymentStatus: row.paymentStatus ?? undefined,
    otherCharges,
    customCharges,
    logoUrl: row.logoUrl ?? undefined,
    pocName: row.pocName ?? undefined,
    pocMobile: row.pocMobile ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function loadProjects(companyId?: string): Project[] {
  const db = getDb();
  const rows = companyId
    ? db.select().from(t.projects).where(eq(t.projects.companyId, companyId)).orderBy(asc(t.projects.name)).all()
    : db.select().from(t.projects).orderBy(asc(t.projects.name)).all();
  return rows.map(mapProject);
}

export function loadProject(id: string): Project | null {
  const db = getDb();
  const row = db.select().from(t.projects).where(eq(t.projects.id, id)).get();
  return row ? mapProject(row) : null;
}

function mapStep(row: typeof t.postSalesSteps.$inferSelect): PostSalesStep {
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    requiresTemplate: row.requiresTemplate,
    templateStatus: row.templateStatus as PostSalesStep["templateStatus"],
    templateSentOn: row.templateSentOn ?? undefined,
    uploadStatus: row.uploadStatus as PostSalesStep["uploadStatus"],
    uploadedFile: row.uploadedFileJson ? JSON.parse(row.uploadedFileJson) : undefined,
    approvalStatus: row.approvalStatus as PostSalesStep["approvalStatus"],
    approvedBy: row.approvedBy ?? undefined,
    approvedOn: row.approvedOn ?? undefined,
    remarks: row.remarks ?? undefined,
    order: row.order,
  };
}

export function loadPostSalesProject(id: string): PostSalesProject | null {
  const db = getDb();
  const row = db.select().from(t.postSalesProjects).where(eq(t.postSalesProjects.id, id)).get();
  if (!row) return null;
  const steps = db
    .select()
    .from(t.postSalesSteps)
    .where(eq(t.postSalesSteps.postSalesProjectId, id))
    .orderBy(asc(t.postSalesSteps.order))
    .all()
    .map(mapStep);
  return {
    id: row.id,
    companyId: row.companyId,
    projectNumber: row.projectNumber,
    projectName: row.projectName,
    steps,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function loadPostSalesByCompany(companyId: string): PostSalesProject[] {
  const db = getDb();
  return db
    .select()
    .from(t.postSalesProjects)
    .where(eq(t.postSalesProjects.companyId, companyId))
    .orderBy(desc(t.postSalesProjects.createdAt))
    .all()
    .map((row) => loadPostSalesProject(row.id)!)
    .filter(Boolean);
}

export function logActivity(entry: {
  who: string;
  what: string;
  kind: "success" | "info" | "warning" | "danger";
  companyId?: string;
  projectId?: string;
}) {
  const db = getDb();
  const now = new Date().toISOString();
  db.insert(t.activityEntries)
    .values({
      id: crypto.randomUUID(),
      who: entry.who,
      what: entry.what,
      kind: entry.kind,
      companyId: entry.companyId,
      projectId: entry.projectId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}
