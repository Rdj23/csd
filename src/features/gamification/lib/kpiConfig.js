import { MessageSquareReply, Star, Target } from "lucide-react";

/**
 * The three scored KPIs, in display order. Colours follow the KPI everywhere in
 * the view and were checked for colour-blind separation on the light and dark
 * card surfaces. Weights are NOT here: they come from the API response.
 */
export const KPIS = [
  {
    key: "csat",
    valueKey: "csatPercent",
    label: "CSAT",
    name: "Customer Satisfaction",
    icon: Star,
    bar: "bg-amber-600",
    track: "bg-amber-600/15 dark:bg-amber-600/25",
    text: "text-amber-600 dark:text-amber-500",
  },
  {
    key: "frr",
    valueKey: "frrPercent",
    label: "FRR",
    name: "First Response Resolution",
    icon: MessageSquareReply,
    bar: "bg-cyan-600",
    track: "bg-cyan-600/15 dark:bg-cyan-600/25",
    text: "text-cyan-600 dark:text-cyan-500",
  },
  {
    key: "productivity",
    valueKey: "productivityPercent",
    label: "Productivity",
    name: "Targets met",
    icon: Target,
    bar: "bg-indigo-600 dark:bg-indigo-500",
    track: "bg-indigo-600/15 dark:bg-indigo-500/25",
    text: "text-indigo-600 dark:text-indigo-400",
  },
];

export const TEAM_GROUPS = [
  { key: "L1", label: "L1" },
  { key: "L2", label: "L2" },
  { key: "overall", label: "Overall (L1 + L2)" },
];

export const TIER_LABELS = { blocker: "Blocker", high: "High", medium: "Medium", low: "Low", unset: "No priority" };

export const NO_VALUE = "–";
/** One decimal, so figures line up and 44 reads as 44.0 beside 43.9. Exactly 0 and 100 stay whole. */
export const num = (v) =>
  typeof v !== "number" ? NO_VALUE : v === 0 || v === 100 ? String(v) : v.toFixed(1);
export const pct = (v) => (typeof v === "number" ? `${num(v)}%` : NO_VALUE);
export const weightPct = (weights, key) => `${Math.round((weights?.[key] ?? 0) * 100)}%`;
