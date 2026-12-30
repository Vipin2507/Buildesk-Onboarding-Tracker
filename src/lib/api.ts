export {
  authMe,
  authLogin,
  authRegister,
  authLogout,
  authChangePassword,
  authUpdateProfile,
} from "@/server/api/auth";

export {
  listCompanies,
  getCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  renewCompany,
  syncCompanyModuleLabels,
  updateCompaniesCommercialBatch,
} from "@/server/api/companies";

export {
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
  goLiveProject,
  getProjectProgress,
  upsertProjectProgress,
  listAllProgress,
} from "@/server/api/projects";

export {
  listChecklist,
  setChecklistState,
  toggleChecklist,
  setChecklistYesNo,
  convertChecklistItemMode,
  syncCommonChecklist,
  completeProjectChecklist,
  setChecklistNotApplicable,
  updateChecklistRemarks,
  updateChecklistAssignment,
  setDocumentRequired,
  listOtherCharges,
  addOtherCharge,
  updateOtherCharge,
  deleteOtherCharge,
  listUploads,
  simulateUpload,
  listAllChecklist,
  listAllOtherCharges,
  listAllUploads,
  listAllCustomerAppConfigs,
  upsertCustomerAppConfig,
} from "@/server/api/onboarding";

export {
  listPostSalesProjects,
  getPostSalesProject,
  createPostSalesProject,
  updatePostSalesStep,
  deletePostSalesProject,
} from "@/server/api/post-sales";

export {
  listActivity,
  listNotes,
  addNote,
  updateNote,
  deleteNote,
  listAttachments,
  deleteAttachment,
  listAllNotes,
  listAllAttachments,
} from "@/server/api/notes";

export {
  listUsers,
  listTechDeskAssignees,
  createUser,
  updateUser,
  setUserPassword,
  deleteUser,
  listEmployees,
  createEmployee,
  updateEmployee,
  deleteEmployee,
} from "@/server/api/users";

export {
  listTickets,
  getTicket,
  listTicketActivities,
  createTicket,
  updateTicket,
  deleteTicket,
  listTraining,
  createTraining,
  updateTraining,
  deleteTraining,
  getVendorBundle,
  mutateVendorEntity,
  getLaborBundle,
  mutateLabor,
  listDocuments,
  mutateDocument,
  getIntegrationsBundle,
  mutateIntegration,
  getAppConfig,
  setAppConfig,
  saveMasterTemplates,
  saveAutomationRule,
  saveCrmAutomationRule,
  getAutomationLogs,
  appendAutomationLog,
  clearAutomationLogs,
  getDashboardKpis,
} from "@/server/api/ops";

export {
  listNotifications,
  createNotification,
  markNotificationRead,
  markAllNotificationsRead,
} from "@/server/api/notifications";

export {
  listModuleSubscriptions,
  listModuleSubscriptionEvents,
  upsertModuleSubscription,
  listFollowUpTasks,
  syncFollowUpTaskStatuses,
  getFollowUpTask,
  createFollowUpTask,
  updateFollowUpTask,
  cancelFollowUpTask,
  completeFollowUpTask,
  deleteFollowUpTask,
  checkTaskScheduleConflicts,
  listClientVisits,
  getClientVisit,
  createClientVisit,
  updateClientVisit,
  listCrmEvents,
  getCrmDashboardSummary,
} from "@/server/api/crm";

export {
  listErpFollowUpTasks,
  syncErpFollowUpTaskStatuses,
  createErpFollowUpTask,
  updateErpFollowUpTask,
  cancelErpFollowUpTask,
  completeErpFollowUpTask,
  deleteErpFollowUpTask,
  checkErpTaskScheduleConflicts,
} from "@/server/api/erp-tasks";

export {
  listErpMeetings,
  getErpMeeting,
  createErpMeeting,
  updateErpMeeting,
  retryErpMeetingGoogleCalendarSync,
} from "@/server/api/erp-meetings";

export {
  listCrmAccounts,
  upsertCrmAccount,
  upsertCrmAccountsBatch,
  deleteCrmAccount,
  bulkUpdateCrmAccountPayments,
  renewCrmAccount,
} from "@/server/api/crm-accounts";

export {
  listCrmAccountDocuments,
  uploadCrmAccountDocument,
  updateCrmAccountDocument,
  deleteCrmAccountDocument,
} from "@/server/api/crm-account-documents";

export {
  getCrmAccountRenewalSummary,
  importCrmAccountRenewalYears,
} from "@/server/api/crm-renewal-years";

export {
  getCrmUsageBoard,
  getCrmUsageAccountPage,
  refreshCrmUsageAccount,
} from "@/server/api/crm-usage";

export {
  listCrmWhatsappGroupMessages,
  upsertCrmWhatsappGroupMessages,
  listCrmWhatsappLastEngaged,
} from "@/server/api/crm-whatsapp-group-messages";

export {
  listCompanyWhatsappGroupMessages,
  upsertCompanyWhatsappGroupMessages,
} from "@/server/api/company-whatsapp-group-messages";

export {
  listCrmWhatsappBroadcasts,
  getCrmWhatsappBroadcast,
  createCrmWhatsappBroadcast,
  cancelCrmWhatsappBroadcast,
  runCrmWhatsappBroadcastNow,
} from "@/server/api/crm-whatsapp-broadcasts";

export {
  listCrmWinbackContacts,
  importCrmWinbackContacts,
  updateCrmWinbackContact,
  bulkUpdateCrmWinbackContacts,
  listCrmWinbackCampaigns,
  getCrmWinbackCampaign,
  createCrmWinbackCampaign,
  pauseCrmWinbackCampaign,
  resumeCrmWinbackCampaign,
  cancelCrmWinbackCampaign,
  retryCrmWinbackCampaign,
  listCrmWinbackActivity,
  listCrmWinbackTemplates,
  upsertCrmWinbackTemplate,
  deleteCrmWinbackTemplate,
} from "@/server/api/crm-winback";

export {
  listCrmPayments,
  exportCrmPayments,
  getCrmPaymentsSummary,
  getCrmPaymentInstallments,
  addCrmPaymentInstallment,
  updateCrmPaymentInstallment,
  deleteCrmPaymentInstallment,
  listCrmPaymentTransactions,
  listCrmPaymentRemarks,
  createCrmPaymentRemark,
  deleteCrmPaymentRemark,
  recordCrmPaymentTransaction,
  updateCrmPaymentTransaction,
  deleteCrmPaymentTransaction,
  remindCrmPaymentAccount,
  remindCrmPaymentExecutive,
  remindCrmPaymentsBulk,
  previewCrmPaymentClientReminder,
  previewCrmExecutivePaymentDigest,
  sendCrmExecutivePaymentDigest,
} from "@/server/api/crm-payments";

export { importCrmSeatSheets, listCrmSeatSheets } from "@/server/api/crm-seat-sheets";

export {
  getCompanyPayments,
  getProjectPayments,
  listErpCompanyPayments,
  updateProjectPaymentDeal,
  applyErpPaymentsSheet,
  recordCompanyPayment,
  recordCompanySplitPaymentApi,
  addCompanySplitInstallmentApi,
  deleteCompanyPaymentAllocationApi,
  updateCompanyPayment,
  deleteCompanyPayment,
  upsertCompanyPaymentInstallmentApi,
  deleteCompanyPaymentInstallmentApi,
} from "@/server/api/company-payments";

export {
  listCrmOnboardingRecords,
  upsertCrmOnboardingRecord,
  deleteCrmOnboardingRecord,
} from "@/server/api/crm-onboarding";

export {
  getPortalBySlug,
  listCompanyPortalAccess,
  ensureCompanyPortals,
  upsertCompanyPortalAccess,
  regenerateCompanyPortalSlug,
  updateCompanyPortalSlug,
  setCompanyPortalActive,
  updateCompanyPortalContact,
  listPortalAcademyTutorials,
} from "@/server/api/portal";

export {
  listDesignTickets,
  getDesignTicket,
  createDesignTicket,
  addDesignTicketMessage,
  updateDesignTicketStatus,
  updateDesignTicketPriority,
  assignDesignTicket,
  deleteDesignTicket,
  linkDesignTicketToSupportDesk,
  listPortalDesignTickets,
  getPortalDesignTicket,
  createPortalDesignTicket,
  addPortalDesignTicketMessage,
} from "@/server/api/design-tickets";

export {
  listChatSessions,
  syncChatSession,
  listPortalChatSessions,
  getPortalChatSession,
  createPortalChatSession,
  syncPortalChatSession,
} from "@/server/api/chat";

export {
  listPortalBookingEventTypes,
  listPortalBookingSlots,
  listPortalBookings,
  createPortalBooking,
  createCrmBooking,
  ensureBookingDefaults,
  ensureBookingDefaultsBatch,
  listBookingEventTypes,
  listBookingAppointments,
  listBookingAvailability,
  listBookingBlocks,
  listStaffBookingSlots,
  upsertBookingAvailability,
  replaceBookingAvailability,
  deleteBookingAvailability,
  createBookingBlock,
  deleteBookingBlock,
  updateBookingAppointmentStatus,
  rescheduleBookingAppointment,
  retryBookingGoogleCalendarSync,
  getBookingSummaryForCompany,
} from "@/server/api/bookings";

export {
  getWebPushConfig,
  getWebPushSubscriptionStatus,
  getWebPushDiagnostics,
  sendTestWebPush,
  runWebPushRemindersNow,
  subscribeWebPush,
  unsubscribeWebPush,
} from "@/server/api/push";

export {
  listCrmAccountQueries,
  listAllCrmAccountQueries,
  getCrmAccountQuery,
  syncCrmAccountQuery,
  setCrmAccountQueryTyping,
  createCrmAccountQuery,
  addCrmAccountQueryMessage,
  updateCrmAccountQueryStatus,
  uploadCrmQueryAttachment,
} from "@/server/api/crm-account-queries";

export {
  getGoogleCalendarConnectionStatus,
  getGoogleCalendarAuthUrl,
  disconnectGoogleCalendarConnection,
  setGoogleCalendarBusySync,
} from "@/server/api/google-calendar";

export { listCscCountries, listCscStates, listCscCities } from "@/server/api/locations";

export {
  getDprCategories,
  listDprTemplates,
  listDprEntries,
  createDprEntry,
  createDprEntriesFromTemplate,
  updateDprEntry,
  getDprSummary,
  getDprCompliance,
  remindDprCompliance,
  submitDprDay,
  getDprDaySubmission,
} from "@/server/api/dpr";

export {
  listProjectFiles,
  listProjectFilesByCompany,
  uploadProjectFile,
  updateProjectFileMeta,
  deleteProjectFile,
} from "@/server/api/project-files";

export {
  getDbBackupStatus,
  listDbBackups,
  createDbBackup,
  deleteDbBackup,
  restoreDbBackup,
} from "@/server/api/db-backups";
