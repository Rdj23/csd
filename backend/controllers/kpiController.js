/**
 * kpiController — the Gamification KPI view (trial, four named viewers).
 *
 * Access is enforced on the route by requireKpiViewer. Who counts as an
 * engineer, and as L1 or L2, follows the same rules as the existing
 * leaderboard in gamificationController.js. The scoring does not: see
 * utils/kpiScoring.js.
 */

import { AnalyticsTicket, SyncMetadata, TicketReopen } from "../models/index.js";
import {
  resolveDateRange,
  getCurrentQuarterKey,
  getDesignationAt,
  GAMIFICATION_TEAM_MAP,
  isGamificationExcluded,
} from "../config/constants.js";
import { isInRoster } from "../services/roster/index.js";
import { REOPEN_TRACKING_KEY } from "../services/sync/reopens.js";
import { ok, badRequest, serverError } from "../utils/response.js";
import logger from "../config/logger.js";
import {
  KPI_WEIGHTS,
  SLA_TARGETS,
  CSAT_MIN_RESPONSE_PERCENT,
  addTicket,
  emptyTally,
  mergeTallies,
  rankByScore,
  toKpis,
} from "../utils/kpiScoring.js";

const TICKET_FIELDS = {
  _id: 0, ticket_id: 1, owner: 1, is_noc: 1, csat: 1, frr: 1, frt: 1, rwt: 1, priority: 1,
};

/**
 * Pure part of the board: tickets in, ranked L1/L2 and team summary out.
 * Exported for tests.
 */
export const buildKpiBoard = (tickets, { end, reopenedIds, reopenTracked }) => {
  const tallies = new Map();
  for (const t of tickets) {
    if (!isInRoster(t.owner) || isGamificationExcluded(t.owner)) continue;
    if (!tallies.has(t.owner)) tallies.set(t.owner, emptyTally());
    addTicket(tallies.get(t.owner), t, reopenedIds);
  }

  const data = { L1: [], L2: [] };
  const raw = { L1: [], L2: [] };
  for (const [name, tally] of tallies) {
    // Only NOC tickets closed: not on the existing board either.
    if (tally.closed === 0) continue;
    const designation = getDesignationAt(name, end);
    const group = designation === "L2" ? "L2" : "L1";
    data[group].push({
      name,
      team: GAMIFICATION_TEAM_MAP[name] || "Unknown",
      designation,
      ...toKpis(tally, reopenTracked),
    });
    raw[group].push(tally);
  }
  rankByScore(data.L1);
  rankByScore(data.L2);

  const summarize = (group) => ({ engineers: group.length, ...toKpis(mergeTallies(group), reopenTracked) });
  return {
    data,
    summary: {
      L1: summarize(raw.L1),
      L2: summarize(raw.L2),
      overall: summarize([...raw.L1, ...raw.L2]),
    },
  };
};

export const getKpiBoard = async (req, res) => {
  try {
    const { quarter = getCurrentQuarterKey(), startDate, endDate } = req.query;
    const range = resolveDateRange({ quarter, startDate, endDate });
    if (range.error) return badRequest(res, range.error);
    const { start, end, label } = range;

    const [tickets, tracking] = await Promise.all([
      AnalyticsTicket.find(
        {
          closed_date: { $gte: start, $lte: end },
          owner: { $nin: [null, "", "Unassigned", "unassigned"] },
        },
        TICKET_FIELDS,
      ).lean(),
      SyncMetadata.findOne({ key: REOPEN_TRACKING_KEY }).lean(),
    ]);

    // Reopens count only when they were recorded for the whole window.
    const trackedSince = tracking?.value?.since ? new Date(tracking.value.since) : null;
    const reopenTracked = Boolean(trackedSince && start >= trackedSince);
    const reopenedIds = new Set(
      reopenTracked
        ? await TicketReopen.distinct("ticket_id", { last_reopened_at: { $gte: trackedSince } })
        : [],
    );

    const board = buildKpiBoard(tickets, { end, reopenedIds, reopenTracked });

    // Named people's scores: keep them out of shared and on-disk caches.
    res.set("Cache-Control", "private, no-store");
    ok(res, {
      quarter: label,
      dateRange: { start: start.toISOString(), end: end.toISOString() },
      weights: KPI_WEIGHTS,
      targets: SLA_TARGETS,
      csatMinResponsePercent: CSAT_MIN_RESPONSE_PERCENT,
      reopenTracking: { tracked: reopenTracked, since: trackedSince?.toISOString() ?? null },
      ...board,
      lastUpdated: new Date().toISOString(),
    });
  } catch (e) {
    logger.error({ err: e }, "KPI board error");
    serverError(res, e.message);
  }
};
