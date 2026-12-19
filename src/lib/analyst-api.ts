export const ANALYST_API_SCOPES = ["crm_payments", "erp_payments"] as const;
export type AnalystApiScope = (typeof ANALYST_API_SCOPES)[number];
