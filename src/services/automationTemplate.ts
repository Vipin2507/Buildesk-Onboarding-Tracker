export function renderAutomationTemplate(
  template: string,
  vars: Record<string, string | undefined>,
): string {
  return template.replace(/\{\{(\w+)\}\}/gi, (_, key: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) return vars[key]?.trim() ?? "";
    const match = Object.keys(vars).find((name) => name.toLowerCase() === key.toLowerCase());
    return match ? (vars[match]?.trim() ?? "") : "";
  });
}

export function renderAutomationSubject(
  template: string | undefined,
  vars: Record<string, string | undefined>,
): string {
  if (!template?.trim()) return vars.subject ?? vars.title ?? "Buildesk notification";
  return renderAutomationTemplate(template, vars);
}

export const AUTOMATION_SAMPLE_VARS: Record<string, string> = {
  customerName: "Priya Sharma",
  ticketNumber: "TKT-1042",
  companyName: "Skyline Developers",
  accountName: "Skyline Developers",
  status: "Open",
  ticketUrl: "https://portal.buildesk.app/portal/acme/support/TKT-1042",
  subject: "Dashboard login issue",
  title: "Dashboard login issue",
  pocName: "Priya Sharma",
  pocEmail: "priya@skyline.example",
  ownerName: "Ravi Mehta",
  ownerEmail: "ravi@skyline.example",
  managerName: "Anita Support",
  managerPhone: "+91 98000 00000",
  managerEmail: "anita@buildesk.in",
  supportManager1Name: "Anita Support",
  supportManager1Phone: "+91 98000 00000",
  supportManager1Email: "anita@buildesk.in",
  supportManager2Name: "Ravi Support",
  supportManager2Phone: "+91 98000 00001",
  supportManager2Email: "ravi.support@buildesk.in",
};
