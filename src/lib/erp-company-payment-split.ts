import { roundMoney } from "@/lib/crm-account-commercial";

export type CompanyPaymentSplitProject = {
  projectId: string;
  projectName: string;
  dealSize: number;
};

export type CompanyPaymentSplitShare = CompanyPaymentSplitProject & {
  amount: number;
};

function splitPaise(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const paise = Math.round(roundMoney(total) * 100);
  const base = Math.trunc(paise / parts);
  const remainder = paise - base * parts;
  return Array.from({ length: parts }, (_, index) => base + (index < remainder ? 1 : 0));
}

/** Split a rupee amount by weights. Falls back to equal shares when every weight is zero. */
export function splitAmountByWeights(total: number, weights: number[]): number[] {
  const count = weights.length;
  if (count === 0) return [];
  const paise = Math.round(roundMoney(total) * 100);
  const positive = weights.map((weight) => Math.max(0, weight));
  const weightSum = positive.reduce((sum, weight) => sum + weight, 0);
  if (weightSum <= 0) return splitPaise(total, count).map((value) => value / 100);

  const raw = positive.map((weight) => (paise * weight) / weightSum);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = paise - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - floors[index] }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  const allocated = [...floors];
  for (let i = 0; i < remainder; i += 1) {
    allocated[order[i].index] += 1;
  }
  return allocated.map((value) => value / 100);
}

export function splitCompanyAmountAcrossProjects(
  amount: number,
  projects: CompanyPaymentSplitProject[],
): CompanyPaymentSplitShare[] {
  const shares = splitAmountByWeights(
    amount,
    projects.map((project) => project.dealSize),
  );
  return projects.map((project, index) => ({
    ...project,
    amount: shares[index] ?? 0,
  }));
}

export function companyPaymentSplitUsesDealSize(projects: CompanyPaymentSplitProject[]) {
  return projects.some((project) => project.dealSize > 0);
}
