/**
 * The three scored KPIs, in display order. `fill` marks the KPI's share of a
 * score and nothing else, so it never competes with the amber used for warnings.
 * The colours were checked for colour-blind separation and contrast on the
 * light and dark card surfaces. Weights are NOT here: they come from the API.
 */
export const KPIS = [
  { key: "csat", valueKey: "csatPercent", label: "CSAT", fill: "bg-teal-600" },
  { key: "frr", valueKey: "frrPercent", label: "FRR", fill: "bg-blue-400 dark:bg-[#5b9cf5]" },
  { key: "productivity", valueKey: "productivityPercent", label: "Productivity", fill: "bg-indigo-700 dark:bg-[#5b50e8]" },
];

export const TEAM_GROUPS = [
  { key: "L1", label: "L1", short: "L1" },
  { key: "L2", label: "L2", short: "L2" },
  { key: "overall", label: "Overall (L1 + L2)", short: "Overall" },
];

export const TIER_LABELS = { blocker: "Blocker", high: "High", medium: "Medium", low: "Low", unset: "No priority" };

export const NO_VALUE = "–";
/** One decimal, so figures line up and 44 reads as 44.0 beside 43.9. Exactly 0 and 100 stay whole. */
export const num = (v) =>
  typeof v !== "number" ? NO_VALUE : v === 0 || v === 100 ? String(v) : v.toFixed(1);
export const pct = (v) => (typeof v === "number" ? `${num(v)}%` : NO_VALUE);
export const weightPct = (weights, key) => `${Math.round((weights?.[key] ?? 0) * 100)}%`;
