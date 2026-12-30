import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
};

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  workEmail: text("work_email"),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("Viewer"),
  productScope: text("product_scope").notNull().default("erp"),
  /** Only this account can add, edit, or delete users from Command Center. */
  platformOwner: integer("platform_owner", { mode: "boolean" }).notNull().default(false),
  /** Tech-team login that opens only the Command Center support desk. */
  techDesk: integer("tech_desk", { mode: "boolean" }).notNull().default(false),
  /** Tech admin sees every Support Desk ticket. Executives see assigned tickets only. */
  techAdmin: integer("tech_admin", { mode: "boolean" }).notNull().default(false),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  avatarUrl: text("avatar_url"),
  phone: text("phone"),
  jobTitle: text("job_title"),
  department: text("department"),
  timezone: text("timezone"),
  bio: text("bio"),
  notifyEmail: integer("notify_email", { mode: "boolean" }).default(true),
  notifyInApp: integer("notify_in_app", { mode: "boolean" }).default(true),
  ...timestamps,
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const employees = sqliteTable("employees", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  region: text("region").notNull(),
  email: text("email").notNull(),
  ...timestamps,
});

export const companies = sqliteTable("companies", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  contact: text("contact").notNull(),
  designation: text("designation").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  city: text("city").notNull(),
  region: text("region").notNull().default("Rest of India"),
  ownerName: text("owner_name").notNull().default(""),
  ownerMobile: text("owner_mobile").notNull().default(""),
  ownerEmail: text("owner_email"),
  pocName: text("poc_name").notNull().default(""),
  pocMobile: text("poc_mobile").notNull().default(""),
  pocEmail: text("poc_email"),
  officeAddress: text("office_address"),
  gstNumber: text("gst_number"),
  billingInfo: text("billing_info"),
  onboardingManagerId: text("onboarding_manager_id").notNull(),
  csmId: text("csm_id").notNull(),
  salesAgentId: text("sales_agent_id"),
  status: text("status").notNull(),
  agreementDate: text("agreement_date").notNull(),
  startDate: text("start_date"),
  goLiveTarget: text("go_live_target").notNull(),
  planExpiry: text("plan_expiry").notNull(),
  plan: text("plan").notNull(),
  planName: text("plan_name"),
  health: text("health").notNull(),
  renewedAt: text("renewed_at"),
  companyType: text("company_type"),
  state: text("state"),
  supportManager1Id: text("support_manager_1_id"),
  supportManager2Id: text("support_manager_2_id"),
  additionalSupportContactIdsJson: text("additional_support_contact_ids_json"),
  annualLicense: integer("annual_license", { mode: "boolean" }),
  dealSize: text("deal_size"),
  usersPurchased: integer("users_purchased"),
  totalCost: text("total_cost"),
  paymentReceived: text("payment_received"),
  pendingAmount: text("pending_amount"),
  endDate: text("end_date"),
  paymentHistoryJson: text("payment_history_json"),
  amountWithGst: text("amount_with_gst"),
  taxableAmount: text("taxable_amount"),
  gstAmount: text("gst_amount"),
  paymentStatus: text("payment_status"),
  commercialStatus: text("commercial_status"),
  installmentCount: integer("installment_count"),
  installmentAmount: text("installment_amount"),
  installmentDueDate: text("installment_due_date"),
  cancelledOn: text("cancelled_on"),
  whatsappGroupId: text("whatsapp_group_id"),
  whatsappGroupName: text("whatsapp_group_name"),
  ...timestamps,
});

export const companyModules = sqliteTable(
  "company_modules",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    moduleKey: text("module_key").notNull(),
    label: text("label").notNull(),
    optedIn: integer("opted_in", { mode: "boolean" }).notNull().default(false),
    optedOnDate: text("opted_on_date"),
    liveAt: text("live_at"),
    pocName: text("poc_name"),
    pocMobile: text("poc_mobile"),
  },
  (t) => [
    index("company_modules_company_idx").on(t.companyId),
    uniqueIndex("company_modules_company_key_uidx").on(t.companyId, t.moduleKey),
  ],
);

/** ERP company payment ledger — separate from CRM payment_transactions. */
export const companyPaymentTransactions = sqliteTable(
  "company_payment_transactions",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    allocationGroupId: text("allocation_group_id"),
    amount: real("amount").notNull(),
    paidDate: text("paid_date").notNull(),
    note: text("note"),
    method: text("method"),
    createdBy: text("created_by"),
    ...timestamps,
  },
  (t) => [
    index("company_payment_tx_company_idx").on(t.companyId),
    index("company_payment_tx_project_idx").on(t.projectId),
    index("company_payment_tx_paid_date_idx").on(t.paidDate),
    index("company_payment_tx_allocation_idx").on(t.allocationGroupId),
  ],
);

/** ERP company installment schedule — separate from CRM installments. */
export const companyPaymentInstallments = sqliteTable(
  "company_payment_installments",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, { onDelete: "set null" }),
    allocationGroupId: text("allocation_group_id"),
    sequence: integer("sequence").notNull().default(1),
    label: text("label"),
    amount: real("amount").notNull(),
    dueDate: text("due_date").notNull(),
    status: text("status").notNull().default("pending"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("company_payment_inst_company_idx").on(t.companyId),
    index("company_payment_inst_project_idx").on(t.projectId),
    index("company_payment_inst_due_idx").on(t.dueDate),
    index("company_payment_inst_allocation_idx").on(t.allocationGroupId),
  ],
);

/** CRM customer accounts (separate from ERP companies). */
export const crmAccounts = sqliteTable(
  "crm_accounts",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    userId: text("user_id"),
    companyType: text("company_type").notNull(),
    contact: text("contact").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull(),
    city: text("city").notNull(),
    state: text("state"),
    country: text("country"),
    region: text("region"),
    ownerName: text("owner_name"),
    ownerPhone: text("owner_phone"),
    ownerEmail: text("owner_email"),
    pocName: text("poc_name"),
    pocMobile: text("poc_mobile"),
    pocEmail: text("poc_email"),
    salesManagerName: text("sales_manager_name"),
    accountManagerName: text("account_manager_name"),
    supportManager1: text("support_manager_1"),
    supportManager2: text("support_manager_2"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    /** Current renewal-period start. Original onboarding start stays on start_date. */
    cycleStartDate: text("cycle_start_date"),
    annualLicense: integer("annual_license", { mode: "boolean" }),
    dealSize: real("deal_size"),
    gstPercent: real("gst_percent"),
    usersPurchased: integer("users_purchased"),
    valuePerUser: real("value_per_user"),
    totalCost: real("total_cost"),
    paymentReceived: real("payment_received"),
    pendingAmount: real("pending_amount"),
    /** Lifetime payments frozen when a renewal cycle starts (see crm-account-renewal). */
    paymentCycleBaseline: real("payment_cycle_baseline"),
    /** Payments action: full deal value counts as Customer Lost. */
    renewalCancelled: integer("renewal_cancelled", { mode: "boolean" }),
    renewalWindowNotifiedForEndDate: text("renewal_window_notified_for_end_date"),
    installmentCount: integer("installment_count"),
    installmentsJson: text("installments_json"),
    healthScore: integer("health_score"),
    status: text("status").notNull().default("onboarding"),
    statusRemarks: text("status_remarks"),
    whatsappGroupId: text("whatsapp_group_id"),
    whatsappGroupName: text("whatsapp_group_name"),
    /** Set when a sign-off file is stored on the account documents tab. */
    signOffUploadedAt: text("sign_off_uploaded_at"),
    ...timestamps,
  },
  (t) => [
    index("crm_accounts_name_idx").on(t.name),
    index("crm_accounts_user_id_idx").on(t.userId),
    index("crm_accounts_status_idx").on(t.status),
  ],
);

export const crmAccountDocuments = sqliteTable(
  "crm_account_documents",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    /** `file` for the general library, `signoff` for the single sign-off document. */
    kind: text("kind").notNull(),
    title: text("title"),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    uploadedBy: text("uploaded_by").notNull(),
    uploadedByUserId: text("uploaded_by_user_id"),
    uploadedAt: text("uploaded_at").notNull(),
    ...timestamps,
  },
  (t) => [
    index("crm_account_documents_account_idx").on(t.accountId),
    index("crm_account_documents_kind_idx").on(t.accountId, t.kind),
  ],
);

/** Deal value for one Indian financial year. Empty years are not stored. */
export const crmAccountRenewalYears = sqliteTable(
  "crm_account_renewal_years",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    /** Calendar year in which the financial year starts (2021 = FY 21-22). */
    fyStartYear: integer("fy_start_year").notNull(),
    dealValue: real("deal_value").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("crm_account_renewal_years_account_fy_idx").on(t.accountId, t.fyStartYear),
    index("crm_account_renewal_years_account_idx").on(t.accountId),
  ],
);

/** Uploaded contract seats. Does not write the live payment ledger or account deal. */
export const crmAccountSeatSheets = sqliteTable(
  "crm_account_seat_sheets",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    accountName: text("account_name").notNull(),
    startDate: text("start_date"),
    endDate: text("end_date"),
    dealValue: real("deal_value"),
    dealValueWithGst: real("deal_value_with_gst"),
    users: integer("users"),
    upgrade: integer("upgrade"),
    degrade: integer("degrade"),
    ...timestamps,
  },
  (t) => [uniqueIndex("crm_account_seat_sheets_account_idx").on(t.accountId)],
);

/** Cached WAHA WhatsApp group messages for ERP companies. */
export const companyWhatsappGroupMessages = sqliteTable(
  "company_whatsapp_group_messages",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    wahaMessageId: text("waha_message_id").notNull(),
    timestamp: integer("timestamp").notNull().default(0),
    fromMe: integer("from_me", { mode: "boolean" }).notNull().default(false),
    fromJid: text("from_jid").notNull().default(""),
    participantName: text("participant_name"),
    body: text("body").notNull().default(""),
    hasMedia: integer("has_media", { mode: "boolean" }).notNull().default(false),
    mediaType: text("media_type"),
    mimetype: text("mimetype"),
    mediaUrl: text("media_url"),
    filename: text("filename"),
    ack: integer("ack"),
    replyTo: text("reply_to"),
    replyPreview: text("reply_preview"),
    ...timestamps,
  },
  (t) => [
    index("company_wa_group_msgs_company_idx").on(t.companyId),
    index("company_wa_group_msgs_group_idx").on(t.groupId),
    index("company_wa_group_msgs_ts_idx").on(t.companyId, t.groupId, t.timestamp),
    uniqueIndex("company_wa_group_msgs_company_waha_uidx").on(t.companyId, t.wahaMessageId),
  ],
);

/** Cached WAHA WhatsApp group messages for CRM accounts (avoid full re-fetch on every load). */
export const crmWhatsappGroupMessages = sqliteTable(
  "crm_whatsapp_group_messages",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    wahaMessageId: text("waha_message_id").notNull(),
    timestamp: integer("timestamp").notNull().default(0),
    fromMe: integer("from_me", { mode: "boolean" }).notNull().default(false),
    fromJid: text("from_jid").notNull().default(""),
    participantName: text("participant_name"),
    body: text("body").notNull().default(""),
    hasMedia: integer("has_media", { mode: "boolean" }).notNull().default(false),
    mediaType: text("media_type"),
    mimetype: text("mimetype"),
    mediaUrl: text("media_url"),
    filename: text("filename"),
    ack: integer("ack"),
    replyTo: text("reply_to"),
    replyPreview: text("reply_preview"),
    ...timestamps,
  },
  (t) => [
    index("crm_wa_group_msgs_account_idx").on(t.accountId),
    index("crm_wa_group_msgs_group_idx").on(t.groupId),
    index("crm_wa_group_msgs_ts_idx").on(t.accountId, t.groupId, t.timestamp),
    uniqueIndex("crm_wa_group_msgs_account_waha_uidx").on(t.accountId, t.wahaMessageId),
  ],
);

/** Scheduled / bulk WhatsApp messages to CRM account groups. */
export const crmWhatsappBroadcasts = sqliteTable(
  "crm_whatsapp_broadcasts",
  {
    id: text("id").primaryKey(),
    scheduledAt: text("scheduled_at").notNull(),
    status: text("status").notNull().default("pending"),
    templateId: text("template_id"),
    templateName: text("template_name"),
    body: text("body").notNull(),
    /** Optional attachment: image | video | voice | file */
    mediaKind: text("media_kind"),
    mediaFilename: text("media_filename"),
    mediaMimetype: text("media_mimetype"),
    mediaStorageKey: text("media_storage_key"),
    createdByUserId: text("created_by_user_id"),
    createdByName: text("created_by_name"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    ...timestamps,
  },
  (t) => [
    index("crm_wa_broadcasts_status_idx").on(t.status),
    index("crm_wa_broadcasts_scheduled_idx").on(t.scheduledAt),
  ],
);

export const crmWhatsappBroadcastDeliveries = sqliteTable(
  "crm_whatsapp_broadcast_deliveries",
  {
    id: text("id").primaryKey(),
    broadcastId: text("broadcast_id")
      .notNull()
      .references(() => crmWhatsappBroadcasts.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    accountName: text("account_name").notNull().default(""),
    groupId: text("group_id"),
    renderedBody: text("rendered_body"),
    status: text("status").notNull().default("pending"),
    errorMessage: text("error_message"),
    sentAt: text("sent_at"),
    ...timestamps,
  },
  (t) => [
    index("crm_wa_broadcast_deliv_broadcast_idx").on(t.broadcastId),
    index("crm_wa_broadcast_deliv_account_idx").on(t.accountId),
    index("crm_wa_broadcast_deliv_status_idx").on(t.status),
    uniqueIndex("crm_wa_broadcast_deliv_uidx").on(t.broadcastId, t.accountId),
  ],
);

/** Former / closed clients for Win-back outreach (sheet import). */
export const crmWinbackContacts = sqliteTable(
  "crm_winback_contacts",
  {
    id: text("id").primaryKey(),
    companyName: text("company_name").notNull(),
    contactPerson: text("contact_person").notNull().default(""),
    mobile: text("mobile").notNull(),
    mobileNormalized: text("mobile_normalized").notNull(),
    email: text("email"),
    city: text("city"),
    outcome: text("outcome").notNull().default("none"),
    notes: text("notes"),
    ownerName: text("owner_name"),
    tagsJson: text("tags_json"),
    lastContactedAt: text("last_contacted_at"),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("crm_winback_contacts_mobile_uidx").on(t.mobileNormalized),
    index("crm_winback_contacts_company_idx").on(t.companyName),
    index("crm_winback_contacts_outcome_idx").on(t.outcome),
  ],
);

/** Win-back WhatsApp campaigns (wave sends to former clients). */
export const crmWinbackCampaigns = sqliteTable(
  "crm_winback_campaigns",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    channel: text("channel").notNull().default("whatsapp"),
    body: text("body").notNull(),
    status: text("status").notNull().default("draft"),
    scheduledAt: text("scheduled_at"),
    waveSize: integer("wave_size").notNull().default(30),
    mediaKind: text("media_kind"),
    mediaFilename: text("media_filename"),
    mediaMimetype: text("media_mimetype"),
    mediaStorageKey: text("media_storage_key"),
    createdByUserId: text("created_by_user_id"),
    createdByName: text("created_by_name"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    ...timestamps,
  },
  (t) => [
    index("crm_winback_campaigns_status_idx").on(t.status),
    index("crm_winback_campaigns_scheduled_idx").on(t.scheduledAt),
  ],
);

/** Reusable Win-back WhatsApp message templates. */
export const crmWinbackTemplates = sqliteTable(
  "crm_winback_templates",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull().default("General"),
    body: text("body").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("crm_winback_templates_active_idx").on(t.active)],
);

export const crmWinbackDeliveries = sqliteTable(
  "crm_winback_deliveries",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => crmWinbackCampaigns.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => crmWinbackContacts.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull().default(""),
    contactPerson: text("contact_person").notNull().default(""),
    mobile: text("mobile").notNull().default(""),
    renderedBody: text("rendered_body"),
    status: text("status").notNull().default("pending"),
    errorMessage: text("error_message"),
    waveNumber: integer("wave_number").notNull().default(1),
    sentAt: text("sent_at"),
    ...timestamps,
  },
  (t) => [
    index("crm_winback_deliv_campaign_idx").on(t.campaignId),
    index("crm_winback_deliv_contact_idx").on(t.contactId),
    index("crm_winback_deliv_status_idx").on(t.status),
    uniqueIndex("crm_winback_deliv_uidx").on(t.campaignId, t.contactId),
  ],
);

/** CRM account payment ledger — source of truth for collections. */
export const paymentTransactions = sqliteTable(
  "payment_transactions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    amount: real("amount").notNull(),
    paidDate: text("paid_date").notNull(),
    note: text("note"),
    createdBy: text("created_by"),
    imageFileName: text("image_file_name"),
    imageMimeType: text("image_mime_type"),
    imageSizeBytes: integer("image_size_bytes"),
    imageStorageKey: text("image_storage_key"),
    ...timestamps,
  },
  (t) => [
    index("payment_transactions_account_idx").on(t.accountId),
    index("payment_transactions_paid_date_idx").on(t.paidDate),
  ],
);

/** Collection follow-up remarks on a CRM account (optional image attachment). */
export const paymentRemarks = sqliteTable(
  "payment_remarks",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    imageFileName: text("image_file_name"),
    imageMimeType: text("image_mime_type"),
    imageSizeBytes: integer("image_size_bytes"),
    imageStorageKey: text("image_storage_key"),
    createdByUserId: text("created_by_user_id"),
    createdByName: text("created_by_name").notNull(),
    ...timestamps,
  },
  (t) => [
    index("payment_remarks_account_idx").on(t.accountId),
    index("payment_remarks_created_idx").on(t.createdAt),
  ],
);

/** Full CRM account onboarding document (checklists, tracker, modules, …). */
export const crmOnboardingRecords = sqliteTable(
  "crm_onboarding_records",
  {
    companyId: text("company_id")
      .primaryKey()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    payloadJson: text("payload_json").notNull(),
    ...timestamps,
  },
  (t) => [index("crm_onboarding_updated_idx").on(t.updatedAt)],
);

/* ---------- CRM: subscriptions, tasks, visits, events ---------- */

export const moduleSubscriptions = sqliteTable(
  "module_subscriptions",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    moduleKey: text("module_key").notNull(),
    status: text("status").notNull().default("inactive"),
    startDate: text("start_date").notNull(),
    validUntil: text("valid_until"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("module_subscriptions_company_idx").on(t.companyId),
    uniqueIndex("module_subscriptions_company_key_uidx").on(t.companyId, t.moduleKey),
    index("module_subscriptions_status_idx").on(t.status),
  ],
);

export const moduleSubscriptionEvents = sqliteTable(
  "module_subscription_events",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => moduleSubscriptions.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    moduleKey: text("module_key").notNull(),
    previousStatus: text("previous_status"),
    newStatus: text("new_status").notNull(),
    previousStartDate: text("previous_start_date"),
    newStartDate: text("new_start_date"),
    previousValidUntil: text("previous_valid_until"),
    newValidUntil: text("new_valid_until"),
    actorUserId: text("actor_user_id"),
    actorName: text("actor_name").notNull(),
    reason: text("reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("module_subscription_events_sub_idx").on(t.subscriptionId),
    index("module_subscription_events_company_idx").on(t.companyId),
  ],
);

export const followUpTasks = sqliteTable(
  "follow_up_tasks",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    onboardingProjectId: text("onboarding_project_id"),
    postSalesProjectId: text("post_sales_project_id"),
    sourceVisitId: text("source_visit_id"),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("medium"),
    progressPercent: integer("progress_percent").notNull().default(0),
    dueDate: text("due_date"),
    taskType: text("task_type"),
    startTime: text("start_time"),
    endTime: text("end_time"),
    startsAt: text("starts_at"),
    endsAt: text("ends_at"),
    durationMinutes: integer("duration_minutes"),
    extraTimeMinutes: integer("extra_time_minutes").notNull().default(0),
    latestRemark: text("latest_remark"),
    remarksJson: text("remarks_json"),
    assigneeUserId: text("assignee_user_id"),
    assigneeUserIdsJson: text("assignee_user_ids_json").notNull().default("[]"),
    createdByUserId: text("created_by_user_id"),
    completedAt: text("completed_at"),
    completedByUserId: text("completed_by_user_id"),
    source: text("source").notNull().default("manual"),
    bookingAppointmentId: text("booking_appointment_id"),
    productScope: text("product_scope").notNull().default("erp"),
    isInternal: integer("is_internal", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("follow_up_tasks_company_idx").on(t.companyId),
    index("follow_up_tasks_scope_idx").on(t.productScope),
    index("follow_up_tasks_assignee_idx").on(t.assigneeUserId),
    index("follow_up_tasks_status_idx").on(t.status),
    index("follow_up_tasks_due_idx").on(t.dueDate),
    index("follow_up_tasks_starts_idx").on(t.startsAt),
    index("follow_up_tasks_booking_idx").on(t.bookingAppointmentId),
  ],
);

export const automationRemindersSent = sqliteTable(
  "automation_reminders_sent",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id").notNull(),
    ruleId: text("rule_id").notNull(),
    assigneeUserId: text("assignee_user_id").notNull(),
    startsAt: text("starts_at").notNull(),
    sentAt: text("sent_at").notNull(),
  },
  (t) => [
    index("automation_reminders_task_idx").on(t.taskId),
    uniqueIndex("automation_reminders_dedupe_idx").on(
      t.taskId,
      t.ruleId,
      t.assigneeUserId,
      t.startsAt,
    ),
  ],
);

/** Browser web push subscriptions per user/device. */
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_uidx").on(t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId),
  ],
);

export const clientVisits = sqliteTable(
  "client_visits",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    onboardingProjectId: text("onboarding_project_id"),
    postSalesProjectId: text("post_sales_project_id"),
    scheduledAt: text("scheduled_at").notNull(),
    startedAt: text("started_at"),
    endedAt: text("ended_at"),
    status: text("status").notNull().default("scheduled"),
    visitType: text("visit_type"),
    purpose: text("purpose").notNull(),
    location: text("location"),
    assignedUserId: text("assigned_user_id"),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    outcome: text("outcome"),
    remarks: text("remarks"),
    notes: text("notes"),
    nextAction: text("next_action"),
    nextFollowUpDate: text("next_follow_up_date"),
    createdByUserId: text("created_by_user_id"),
    ...timestamps,
  },
  (t) => [
    index("client_visits_company_idx").on(t.companyId),
    index("client_visits_assigned_idx").on(t.assignedUserId),
    index("client_visits_status_idx").on(t.status),
    index("client_visits_scheduled_idx").on(t.scheduledAt),
  ],
);

export const erpMeetings = sqliteTable(
  "erp_meetings",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at"),
    status: text("status").notNull().default("scheduled"),
    meetingType: text("meeting_type").notNull().default("other"),
    format: text("format").notNull().default("online"),
    hostUserId: text("host_user_id"),
    attendeeName: text("attendee_name"),
    attendeeEmail: text("attendee_email"),
    location: text("location"),
    meetingLink: text("meeting_link"),
    notes: text("notes"),
    outcome: text("outcome"),
    createdByUserId: text("created_by_user_id"),
    googleEventId: text("google_event_id"),
    meetUrl: text("meet_url"),
    googleSyncStatus: text("google_sync_status").notNull().default("none"),
    googleSyncError: text("google_sync_error"),
    ...timestamps,
  },
  (t) => [
    index("erp_meetings_company_idx").on(t.companyId),
    index("erp_meetings_host_idx").on(t.hostUserId),
    index("erp_meetings_status_idx").on(t.status),
    index("erp_meetings_starts_idx").on(t.startsAt),
  ],
);

export const crmEvents = sqliteTable(
  "crm_events",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    taskId: text("task_id"),
    visitId: text("visit_id"),
    subscriptionId: text("subscription_id"),
    eventType: text("event_type").notNull(),
    actorUserId: text("actor_user_id"),
    actorName: text("actor_name").notNull(),
    remark: text("remark"),
    oldValuesJson: text("old_values_json"),
    newValuesJson: text("new_values_json"),
    progressPercent: integer("progress_percent"),
    dueDate: text("due_date"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("crm_events_company_idx").on(t.companyId),
    index("crm_events_task_idx").on(t.taskId),
    index("crm_events_visit_idx").on(t.visitId),
    index("crm_events_created_idx").on(t.createdAt),
  ],
);

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    units: integer("units").notNull().default(0),
    city: text("city").notNull(),
    rera: text("rera").notNull().default(""),
    status: text("status").notNull(),
    currentStep: integer("current_step").notNull().default(0),
    startDate: text("start_date"),
    goLiveAt: text("go_live_at"),
    address: text("address"),
    state: text("state"),
    pinCode: text("pin_code"),
    totalTowers: integer("total_towers"),
    totalFloors: integer("total_floors"),
    agreementValue: integer("agreement_value"),
    dealSize: real("deal_size"),
    paymentReceived: real("payment_received"),
    pendingAmount: real("pending_amount"),
    paymentStatus: text("payment_status"),
    otherChargesJson: text("other_charges_json").notNull().default("[]"),
    customChargesJson: text("custom_charges_json").notNull().default("[]"),
    logoUrl: text("logo_url"),
    pocName: text("poc_name"),
    pocMobile: text("poc_mobile"),
    ...timestamps,
  },
  (t) => [index("projects_company_idx").on(t.companyId)],
);

export const projectManualProgress = sqliteTable("project_manual_progress", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  contactPerson: text("contact_person"),
  contactNumber: text("contact_number"),
  checksJson: text("checks_json").notNull().default("{}"),
  notApplicableJson: text("not_applicable_json").notNull().default("{}"),
  remarks: text("remarks").notNull().default(""),
  ...timestamps,
});

export const onboardingChecklistItems = sqliteTable(
  "onboarding_checklist_items",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    label: text("label").notNull(),
    collected: integer("collected", { mode: "boolean" }).notNull().default(false),
    uploaded: integer("uploaded", { mode: "boolean" }).notNull().default(false),
    live: integer("live", { mode: "boolean" }).notNull().default(false),
    collectedAt: text("collected_at"),
    uploadedAt: text("uploaded_at"),
    liveAt: text("live_at"),
    notApplicable: integer("not_applicable", { mode: "boolean" }).notNull().default(false),
    remarks: text("remarks").notNull().default(""),
    assigneeUserId: text("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
    dueDate: text("due_date"),
    /** default | required-document */
    source: text("source").notNull().default("default"),
    ...timestamps,
  },
  (t) => [
    index("checklist_project_idx").on(t.projectId),
    index("checklist_assignee_idx").on(t.assigneeUserId),
    index("checklist_due_idx").on(t.dueDate),
  ],
);

export const otherCharges = sqliteTable(
  "other_charges",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amount: real("amount").notNull().default(0),
    type: text("type").notNull(),
    ...timestamps,
  },
  (t) => [index("other_charges_project_idx").on(t.projectId)],
);

export const unitUploads = sqliteTable(
  "unit_uploads",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    fileName: text("file_name").notNull(),
    recordCount: integer("record_count").notNull().default(0),
    uploadedAt: text("uploaded_at").notNull(),
    ...timestamps,
  },
  (t) => [index("unit_uploads_project_idx").on(t.projectId)],
);

export const customerAppConfigs = sqliteTable("customer_app_configs", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  mode: text("mode").notNull().default("buildesk"),
  appName: text("app_name").notNull(),
  primaryColor: text("primary_color").notNull().default("#009BFF"),
  logoUrl: text("logo_url").notNull().default(""),
  supportEmail: text("support_email").notNull().default(""),
  supportPhone: text("support_phone").notNull().default(""),
  publishStatus: text("publish_status").notNull().default("draft"),
  ...timestamps,
});

export const postSalesProjects = sqliteTable(
  "post_sales_projects",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectNumber: text("project_number").notNull(),
    projectName: text("project_name").notNull(),
    ...timestamps,
  },
  (t) => [index("post_sales_company_idx").on(t.companyId)],
);

export const postSalesSteps = sqliteTable(
  "post_sales_steps",
  {
    id: text("id").primaryKey(),
    postSalesProjectId: text("post_sales_project_id")
      .notNull()
      .references(() => postSalesProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    requiresTemplate: integer("requires_template", { mode: "boolean" }).notNull().default(false),
    templateStatus: text("template_status").notNull(),
    templateSentOn: text("template_sent_on"),
    uploadStatus: text("upload_status").notNull(),
    uploadedFileJson: text("uploaded_file_json"),
    approvalStatus: text("approval_status").notNull(),
    approvedBy: text("approved_by"),
    approvedOn: text("approved_on"),
    remarks: text("remarks"),
    order: integer("order").notNull().default(0),
  },
  (t) => [index("post_sales_steps_project_idx").on(t.postSalesProjectId)],
);

export const activityEntries = sqliteTable(
  "activity_entries",
  {
    id: text("id").primaryKey(),
    who: text("who").notNull(),
    what: text("what").notNull(),
    kind: text("kind").notNull(),
    companyId: text("company_id"),
    projectId: text("project_id"),
    ...timestamps,
  },
  (t) => [
    index("activity_company_idx").on(t.companyId),
    index("activity_project_idx").on(t.projectId),
  ],
);

export const companyNotes = sqliteTable(
  "company_notes",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: text("project_id"),
    body: text("body").notNull(),
    author: text("author").notNull(),
    pinned: integer("pinned", { mode: "boolean" }).default(false),
    ...timestamps,
  },
  (t) => [index("notes_company_idx").on(t.companyId)],
);

export const companyAttachments = sqliteTable(
  "company_attachments",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: text("project_id"),
    fileName: text("file_name").notNull(),
    purpose: text("purpose").notNull(),
    category: text("category").notNull(),
    context: text("context"),
    recordCount: integer("record_count"),
    uploadedBy: text("uploaded_by").notNull(),
    uploadedAt: text("uploaded_at").notNull(),
    ...timestamps,
  },
  (t) => [index("attachments_company_idx").on(t.companyId)],
);

/* ---------- Phase 2 tables ---------- */

export const tickets = sqliteTable("tickets", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  priority: text("priority").notNull(),
  status: text("status").notNull(),
  raisedOn: text("raised_on").notNull(),
  eta: text("eta").notNull(),
  developerId: text("developer_id"),
  companyId: text("company_id"),
  projectId: text("project_id"),
  description: text("description").notNull().default(""),
  sourceDesignTicketId: text("source_design_ticket_id"),
  assignedUserId: text("assigned_user_id").references(() => users.id, { onDelete: "set null" }),
  assignedUserIdsJson: text("assigned_user_ids_json").notNull().default("[]"),
  actionTaken: text("action_taken").notNull().default(""),
  backendAssigned: integer("backend_assigned", { mode: "boolean" }).notNull().default(false),
  backendAssigneeId: text("backend_assignee_id"),
  backendForwardedAt: text("backend_forwarded_at"),
  resolutionStatus: text("resolution_status").notNull().default("Not Resolved"),
  resolutionAt: text("resolution_at"),
  etaRevisedAt: text("eta_revised_at"),
  resolutionNotes: text("resolution_notes").notNull().default(""),
  ...timestamps,
});

export const ticketActivities = sqliteTable(
  "ticket_activities",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    actorUserId: text("actor_user_id"),
    actorName: text("actor_name").notNull(),
    remark: text("remark"),
    oldValuesJson: text("old_values_json"),
    newValuesJson: text("new_values_json"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("ticket_activities_ticket_idx").on(t.ticketId),
    index("ticket_activities_created_idx").on(t.createdAt),
  ],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    kind: text("kind").notNull().default("info"),
    href: text("href"),
    readAt: text("read_at"),
    companyId: text("company_id"),
    ticketId: text("ticket_id"),
    ...timestamps,
  },
  (t) => [index("notifications_user_idx").on(t.userId), index("notifications_created_idx").on(t.createdAt)],
);
export const trainingSessions = sqliteTable("training_sessions", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  trainerId: text("trainer_id").notNull(),
  companyId: text("company_id").notNull(),
  date: text("date").notNull(),
  attendance: text("attendance").notNull(),
  recording: text("recording").notNull(),
  status: text("status").notNull(),
  ...timestamps,
});

export const labor = sqliteTable("labor", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  phone: text("phone").notNull(),
  ...timestamps,
});

export const attendanceRecords = sqliteTable("attendance_records", {
  id: text("id").primaryKey(),
  fileName: text("file_name").notNull(),
  uploadedAt: text("uploaded_at").notNull(),
  recordCount: integer("record_count").notNull().default(0),
  ...timestamps,
});

export const materials = sqliteTable("materials", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  ...timestamps,
});

export const suppliers = sqliteTable("suppliers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  contact: text("contact").notNull(),
  phone: text("phone").notNull(),
  ...timestamps,
});

export const contractors = sqliteTable("contractors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  contact: text("contact").notNull(),
  phone: text("phone").notNull(),
  ...timestamps,
});

export const purchaseOrders = sqliteTable("purchase_orders", {
  id: text("id").primaryKey(),
  number: text("number").notNull(),
  supplierId: text("supplier_id").notNull(),
  projectId: text("project_id").notNull(),
  date: text("date").notNull(),
  status: text("status").notNull(),
  amount: real("amount").notNull().default(0),
  ...timestamps,
});

export const workOrders = sqliteTable("work_orders", {
  id: text("id").primaryKey(),
  number: text("number").notNull(),
  contractorId: text("contractor_id").notNull(),
  projectId: text("project_id").notNull(),
  date: text("date").notNull(),
  status: text("status").notNull(),
  amount: real("amount").notNull().default(0),
  ...timestamps,
});

export const boqs = sqliteTable("boqs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  projectId: text("project_id").notNull(),
  status: text("status").notNull(),
  ...timestamps,
});

export const approvalFlows = sqliteTable("approval_flows", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  stagesJson: text("stages_json").notNull().default("[]"),
  ...timestamps,
});

export const documentTemplates = sqliteTable("document_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  status: text("status").notNull(),
  ...timestamps,
});

export const integrations = sqliteTable("integrations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  connected: integer("connected", { mode: "boolean" }).notNull().default(false),
  tested: integer("tested", { mode: "boolean" }).notNull().default(false),
  ...timestamps,
});

export const triggers = sqliteTable("triggers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  event: text("event").notNull(),
  channel: text("channel").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  ...timestamps,
});

/** Client design-ticket portal slug per company (public lookup by slug). */
export const companyPortalAccess = sqliteTable(
  "company_portal_access",
  {
    companyId: text("company_id")
      .primaryKey()
      .references(() => companies.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    slug: text("slug").notNull().unique(),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("company_portal_access_slug_uidx").on(t.slug)],
);

export const designTickets = sqliteTable(
  "design_tickets",
  {
    id: text("id").primaryKey(),
    ticketNumber: text("ticket_number").notNull().unique(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    category: text("category"),
    priority: text("priority").notNull(),
    status: text("status").notNull(),
    assigneeId: text("assignee_id"),
    assigneeIdsJson: text("assignee_ids_json").notNull().default("[]"),
    supportTicketId: text("support_ticket_id"),
    createdByType: text("created_by_type").notNull(),
    createdByName: text("created_by_name").notNull(),
    resolvedAt: text("resolved_at"),
    ...timestamps,
  },
  (t) => [
    index("design_tickets_company_idx").on(t.companyId),
    index("design_tickets_status_idx").on(t.status),
  ],
);

export const designTicketMessages = sqliteTable(
  "design_ticket_messages",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => designTickets.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    authorType: text("author_type").notNull(),
    authorName: text("author_name").notNull(),
    message: text("message").notNull(),
    attachmentsJson: text("attachments_json"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("design_ticket_messages_ticket_idx").on(t.ticketId)],
);

export const chatSessions = sqliteTable(
  "chat_sessions",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").references(() => companies.id, { onDelete: "set null" }),
    portalSlug: text("portal_slug"),
    visitorName: text("visitor_name").notNull(),
    status: text("status").notNull(),
    assignedAgentId: text("assigned_agent_id"),
    assignedAgentName: text("assigned_agent_name"),
    linkedTicketId: text("linked_ticket_id"),
    botAttempts: integer("bot_attempts").notNull().default(0),
    idleCheckAt: text("idle_check_at"),
    ...timestamps,
  },
  (t) => [
    index("chat_sessions_portal_idx").on(t.portalSlug),
    index("chat_sessions_status_idx").on(t.status),
    index("chat_sessions_updated_idx").on(t.updatedAt),
  ],
);

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    senderType: text("sender_type").notNull(),
    senderName: text("sender_name").notNull(),
    text: text("text").notNull(),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("chat_messages_session_idx").on(t.sessionId)],
);

/** JSON blob stores for admin config catalogs (master + app settings). */
export const appConfig = sqliteTable("app_config", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull().default("{}"),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** CRM portal booking — meeting types per account. */
export const bookingEventTypes = sqliteTable(
  "booking_event_types",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    hostUserId: text("host_user_id"),
    bufferBeforeMinutes: integer("buffer_before_minutes").notNull().default(0),
    bufferAfterMinutes: integer("buffer_after_minutes").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("booking_event_types_company_idx").on(t.companyId),
    uniqueIndex("booking_event_types_company_slug_uidx").on(t.companyId, t.slug),
  ],
);

/** Weekly availability windows for a host user. */
export const bookingAvailability = sqliteTable(
  "booking_availability",
  {
    id: text("id").primaryKey(),
    hostUserId: text("host_user_id").notNull(),
    weekday: integer("weekday").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("booking_availability_host_idx").on(t.hostUserId),
    index("booking_availability_weekday_idx").on(t.weekday),
  ],
);

/** One-off blocks (vacation, focus time). */
export const bookingBlocks = sqliteTable(
  "booking_blocks",
  {
    id: text("id").primaryKey(),
    hostUserId: text("host_user_id").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    reason: text("reason"),
    ...timestamps,
  },
  (t) => [
    index("booking_blocks_host_idx").on(t.hostUserId),
    index("booking_blocks_range_idx").on(t.startsAt, t.endsAt),
  ],
);

/** Portal / CRM booking appointments. */
export const bookingAppointments = sqliteTable(
  "booking_appointments",
  {
    id: text("id").primaryKey(),
    eventTypeId: text("event_type_id")
      .notNull()
      .references(() => bookingEventTypes.id, { onDelete: "cascade" }),
    companyId: text("company_id").notNull(),
    hostUserId: text("host_user_id").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    status: text("status").notNull().default("pending"),
    guestName: text("guest_name").notNull(),
    guestEmail: text("guest_email").notNull(),
    additionalGuestEmailsJson: text("additional_guest_emails_json").notNull().default("[]"),
    guestPhone: text("guest_phone"),
    notes: text("notes"),
    hostNote: text("host_note"),
    /** Google Calendar / Meet event title. Falls back to call type · account · guest when empty. */
    meetTitle: text("meet_title"),
    createdVia: text("created_via").notNull().default("portal"),
    googleEventId: text("google_event_id"),
    meetUrl: text("meet_url"),
    googleSyncStatus: text("google_sync_status").notNull().default("none"),
    googleSyncError: text("google_sync_error"),
    ...timestamps,
  },
  (t) => [
    index("booking_appointments_company_idx").on(t.companyId),
    index("booking_appointments_host_idx").on(t.hostUserId),
    index("booking_appointments_status_idx").on(t.status),
    index("booking_appointments_starts_idx").on(t.startsAt),
    index("booking_appointments_event_idx").on(t.eventTypeId),
  ],
);

/** Per-user Google Calendar OAuth connection for CRM bookings. */
export const userGoogleCalendar = sqliteTable("user_google_calendar", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  googleEmail: text("google_email").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  tokenExpiresAt: text("token_expires_at").notNull(),
  calendarId: text("calendar_id").notNull().default("primary"),
  scopes: text("scopes").notNull().default(""),
  syncEnabled: integer("sync_enabled", { mode: "boolean" }).notNull().default(true),
  /** Set when Google rejects the refresh token (invalid_grant); cleared on successful reconnect. */
  authError: text("auth_error"),
  connectedAt: text("connected_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Internal account query threads (staff-only discussion per CRM account). */
export const crmAccountQueries = sqliteTable(
  "crm_account_queries",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("open"),
    category: text("category"),
    createdByUserId: text("created_by_user_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    resolvedAt: text("resolved_at"),
    resolvedByUserId: text("resolved_by_user_id"),
    resolvedByName: text("resolved_by_name"),
    ...timestamps,
  },
  (t) => [
    index("crm_account_queries_company_idx").on(t.companyId),
    index("crm_account_queries_status_idx").on(t.status),
    index("crm_account_queries_updated_idx").on(t.updatedAt),
  ],
);

export const crmAccountQueryMessages = sqliteTable(
  "crm_account_query_messages",
  {
    id: text("id").primaryKey(),
    queryId: text("query_id")
      .notNull()
      .references(() => crmAccountQueries.id, { onDelete: "cascade" }),
    authorUserId: text("author_user_id").notNull(),
    authorName: text("author_name").notNull(),
    messageType: text("message_type").notNull().default("text"),
    body: text("body").notNull(),
    attachmentsJson: text("attachments_json"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("crm_account_query_messages_query_idx").on(t.queryId)],
);

export const dprTaskTemplates = sqliteTable("dpr_task_templates", {
  id: text("id").primaryKey(),
  category: text("category").notNull(),
  subcategory: text("subcategory").notNull(),
  templateName: text("template_name").notNull(),
  description: text("description"),
  ...timestamps,
});

export const dprTemplateSteps = sqliteTable(
  "dpr_template_steps",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id")
      .notNull()
      .references(() => dprTaskTemplates.id, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    stepName: text("step_name").notNull(),
  },
  (t) => [
    index("dpr_template_steps_template_idx").on(t.templateId),
    uniqueIndex("dpr_template_steps_order_uidx").on(t.templateId, t.stepOrder),
  ],
);

export const dprEntries = sqliteTable(
  "dpr_entries",
  {
    id: text("id").primaryKey(),
    executiveId: text("executive_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entryDate: text("entry_date").notNull(),
    category: text("category").notNull(),
    subcategory: text("subcategory").notNull(),
    clientId: text("client_id").references(() => companies.id, { onDelete: "set null" }),
    clientNameFreeText: text("client_name_free_text"),
    taskName: text("task_name").notNull(),
    taskDescription: text("task_description"),
    assignedTo: text("assigned_to").references(() => users.id, { onDelete: "set null" }),
    status: text("status").notNull().default("Pending"),
    priority: text("priority").notNull().default("Medium"),
    startTime: text("start_time").notNull(),
    endTime: text("end_time"),
    remarks: text("remarks"),
    pendingReason: text("pending_reason"),
    nextFollowUpDate: text("next_follow_up_date"),
    completionDate: text("completion_date"),
    ...timestamps,
  },
  (t) => [
    index("dpr_entries_executive_date_idx").on(t.executiveId, t.entryDate),
    index("dpr_entries_entry_date_idx").on(t.entryDate),
    index("dpr_entries_status_idx").on(t.status),
    index("dpr_entries_client_idx").on(t.clientId),
  ],
);

export const dprSubmissions = sqliteTable(
  "dpr_submissions",
  {
    id: text("id").primaryKey(),
    executiveId: text("executive_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entryDate: text("entry_date").notNull(),
    submittedAt: text("submitted_at").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("dpr_submissions_exec_date_uidx").on(t.executiveId, t.entryDate)],
);

/** One Buildesk usage snapshot per CRM account per calendar day. */
export const crmUsageDays = sqliteTable(
  "crm_usage_days",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    ok: integer("ok", { mode: "boolean" }).notNull().default(false),
    error: text("error").notNull().default(""),
    leads: integer("leads").notNull().default(0),
    contacts: integer("contacts").notNull().default(0),
    followups: integer("followups").notNull().default(0),
    meetings: integer("meetings").notNull().default(0),
    visitsScheduled: integer("visits_scheduled").notNull().default(0),
    visitsConducted: integer("visits_conducted").notNull().default(0),
    bookings: integer("bookings"),
    calls: integer("calls").notNull().default(0),
    connectedCalls: integer("connected_calls").notNull().default(0),
    activeUsers: integer("active_users").notNull().default(0),
    executiveCount: integer("executive_count").notNull().default(0),
    crmScore: integer("crm_score").notNull().default(0),
    activityScore: integer("activity_score").notNull().default(0),
    hasCrmActivity: integer("has_crm_activity", { mode: "boolean" }).notNull().default(false),
    hasCalls: integer("has_calls", { mode: "boolean" }).notNull().default(false),
    leadOnly: integer("lead_only", { mode: "boolean" }).notNull().default(false),
    usageType: text("usage_type").notNull().default(""),
    bookingWarning: text("booking_warning").notNull().default(""),
    callWarning: text("call_warning").notNull().default(""),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [
    uniqueIndex("crm_usage_days_account_day_uidx").on(t.accountId, t.day),
    index("crm_usage_days_day_idx").on(t.day),
  ],
);

/** Executive rows for a saved usage day. Replaced whenever that day is refreshed. */
export const crmUsagePeople = sqliteTable(
  "crm_usage_people",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => crmAccounts.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    name: text("name").notNull(),
    team: text("team").notNull().default(""),
    leads: integer("leads").notNull().default(0),
    contacts: integer("contacts").notNull().default(0),
    followups: integer("followups").notNull().default(0),
    meetings: integer("meetings").notNull().default(0),
    visitsScheduled: integer("visits_scheduled").notNull().default(0),
    visitsConducted: integer("visits_conducted").notNull().default(0),
    bookings: integer("bookings").notNull().default(0),
    calls: integer("calls").notNull().default(0),
    connectedCalls: integer("connected_calls").notNull().default(0),
    hasCrmActivity: integer("has_crm_activity", { mode: "boolean" }).notNull().default(false),
    hasCalls: integer("has_calls", { mode: "boolean" }).notNull().default(false),
    leadOnly: integer("lead_only", { mode: "boolean" }).notNull().default(false),
    productive: integer("productive", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    uniqueIndex("crm_usage_people_uidx").on(t.accountId, t.day, t.name),
    index("crm_usage_people_account_day_idx").on(t.accountId, t.day),
  ],
);

/** Last nightly usage sync. */
export const crmUsageSync = sqliteTable("crm_usage_sync", {
  id: text("id").primaryKey(),
  lastDay: text("last_day").notNull().default(""),
  status: text("status").notNull().default("idle"),
  message: text("message").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const projectFiles = sqliteTable(
  "project_files",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    category: text("category").notNull().default("other"),
    purpose: text("purpose"),
    notes: text("notes"),
    storageKey: text("storage_key").notNull(),
    uploadedBy: text("uploaded_by").notNull(),
    uploadedByUserId: text("uploaded_by_user_id"),
    uploadedAt: text("uploaded_at").notNull(),
    ...timestamps,
  },
  (t) => [
    index("project_files_project_idx").on(t.projectId),
    index("project_files_company_idx").on(t.companyId),
    index("project_files_uploaded_idx").on(t.uploadedAt),
  ],
);

/** Command Center — authenticated work sessions. One row per login session. */
export const workSessions = sqliteTable(
  "work_sessions",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    application: text("application").notNull(),
    module: text("module").notNull().default(""),
    loginAt: text("login_at").notNull(),
    lastHeartbeatAt: text("last_heartbeat_at").notNull(),
    lastActiveAt: text("last_active_at").notNull(),
    logoutAt: text("logout_at"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    device: text("device"),
    browser: text("browser"),
    os: text("os"),
    status: text("status").notNull().default("online"),
    terminatedBy: text("terminated_by"),
  },
  (t) => [
    index("work_sessions_employee_idx").on(t.employeeId),
    index("work_sessions_login_idx").on(t.loginAt),
    index("work_sessions_status_idx").on(t.status),
  ],
);

/** Command Center — business and access events. Append-only. */
export const monitoringEvents = sqliteTable(
  "monitoring_events",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id"),
    employeeName: text("employee_name"),
    application: text("application").notNull(),
    module: text("module").notNull().default(""),
    eventType: text("event_type").notNull(),
    action: text("action").notNull(),
    resourceType: text("resource_type"),
    resourceId: text("resource_id"),
    metadataJson: text("metadata_json"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    sessionId: text("session_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("monitoring_events_created_idx").on(t.createdAt),
    index("monitoring_events_employee_idx").on(t.employeeId),
    index("monitoring_events_app_idx").on(t.application),
    index("monitoring_events_type_idx").on(t.eventType),
  ],
);

export const securityEvents = sqliteTable(
  "security_events",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id"),
    employeeName: text("employee_name"),
    eventType: text("event_type").notNull(),
    severity: text("severity").notNull(),
    application: text("application").notNull().default(""),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    metadataJson: text("metadata_json"),
    investigationStatus: text("investigation_status").notNull().default("open"),
    notes: text("notes"),
    reviewedBy: text("reviewed_by"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("security_events_created_idx").on(t.createdAt),
    index("security_events_status_idx").on(t.investigationStatus),
  ],
);

/** Command Center admin actions. Insert-only. */
export const adminAuditLogs = sqliteTable(
  "admin_audit_logs",
  {
    id: text("id").primaryKey(),
    adminId: text("admin_id").notNull(),
    adminName: text("admin_name").notNull(),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    metadataJson: text("metadata_json"),
    ipAddress: text("ip_address"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("admin_audit_logs_created_idx").on(t.createdAt)],
);

/** Read-only analyst API keys for CRM and ERP payment data. */
export const analystApiKeys = sqliteTable(
  "analyst_api_keys",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    analystName: text("analyst_name").notNull(),
    analystEmail: text("analyst_email").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    scopesJson: text("scopes_json").notNull().default("[]"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    expiresAt: text("expires_at"),
    lastUsedAt: text("last_used_at"),
    createdBy: text("created_by").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("analyst_api_keys_hash_idx").on(t.keyHash),
    index("analyst_api_keys_prefix_idx").on(t.keyPrefix),
  ],
);

export const analystApiUsage = sqliteTable(
  "analyst_api_usage",
  {
    id: text("id").primaryKey(),
    keyId: text("key_id")
      .notNull()
      .references(() => analystApiKeys.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    path: text("path").notNull(),
    status: integer("status").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("analyst_api_usage_key_idx").on(t.keyId), index("analyst_api_usage_created_idx").on(t.createdAt)],
);
