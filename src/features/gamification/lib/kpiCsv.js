import { csvRow, csvSafeName, csvTimestamp, downloadCsv } from "../../../lib/csv";
import { KPIS, TEAM_GROUPS, TIER_LABELS, weightPct } from "./kpiConfig";

const TIERS = Object.entries(TIER_LABELS);

const METRIC_HEADERS = [
  "Closed", "CSAT %", "Positive Ratings", "Negative Ratings", "Response Rate %", "Low Responses",
  "FRR %", "FRR Tickets", "Reopen Rate %", "Reopened", "Productivity %", "Both Targets Met",
  "Missing Times",
  ...TIERS.flatMap(([, label]) => [`${label} Closed`, `${label} Targets Met %`]),
  "Score",
];

const metricCells = (r) => {
  const tiers = Object.fromEntries(r.tiers.map((t) => [t.name, t]));
  return [
    r.closed, r.csatPercent, r.positiveCSAT, r.negativeCSAT, r.responseRate, r.lowResponses ? "Yes" : "No",
    r.frrPercent, r.frrMet, r.reopenPercent ?? "Not tracked", r.reopened ?? "Not tracked",
    r.productivityPercent, r.productivityMet, r.missingTimes,
    ...TIERS.flatMap(([name]) => [tiers[name]?.closed ?? 0, tiers[name]?.percent]),
    r.score,
  ];
};

/** The KPI view as CSV text: rules used, team summary, then both leaderboards. */
export const buildKpiCsv = (board, quarterLabel) => [
  csvRow(["GST Gamification - KPI View", quarterLabel]),
  csvRow(["Weights", KPIS.map((k) => `${k.label} ${weightPct(board.weights, k.key)}`).join(" | ")]),
  csvRow(["Targets", `First response within ${board.targets.firstResponseHours}h | Resolution within ${board.targets.resolutionHours} business hours`]),
  csvRow(["CSAT minimum response rate", `${board.csatMinResponsePercent}%`]),
  "",
  "TEAM SUMMARY",
  csvRow(["Group", "Engineers", ...METRIC_HEADERS]),
  ...TEAM_GROUPS.map(({ key, label }) => csvRow([label, board.summary[key].engineers, ...metricCells(board.summary[key])])),
  "",
  "LEADERBOARD",
  csvRow(["Designation", "Rank", "Engineer", "Team", ...METRIC_HEADERS, "Percentile"]),
  ...["L1", "L2"].flatMap((group) =>
    board.data[group].map((e) => csvRow([group, e.rank, e.name, e.team, ...metricCells(e), e.percentile])),
  ),
].join("\n");

export const downloadKpiCsv = (board, quarterLabel) =>
  downloadCsv(`Gamification_KPI_${csvSafeName(quarterLabel)}_${csvTimestamp()}.csv`, buildKpiCsv(board, quarterLabel));
