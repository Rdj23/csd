/**
 * utils/kpiScoring.js — scoring for the Gamification KPI view (trial).
 *
 * Separate from utils/scoring.js on purpose: the existing leaderboard, its
 * weight schemes and its published quarters are not affected by anything here.
 *
 * THE KPIs
 *   CSAT          25%  positive ratings ÷ all ratings received
 *   FRR           25%  tickets solved in one reply ÷ tickets closed
 *   Productivity  50%  tickets where BOTH the first-response and resolution
 *                      targets were met ÷ tickets closed, also split by priority
 *
 * FINAL SCORE = plain weighted sum of the three percentages. Unlike the
 * existing leaderboard it is not stretched between the best and worst peer, so
 * a score depends only on the engineer's own tickets.
 *
 * NOC tickets count towards CSAT but not FRR or Productivity, matching the
 * existing leaderboard.
 */

export const KPI_WEIGHTS = Object.freeze({ csat: 0.25, frr: 0.25, productivity: 0.5 });

/**
 * DevRev's own SLA targets (policies sla-19 to sla-24, one per region). All six
 * use the same numbers, and none varies by priority.
 *
 * `frt` and `rwt` are stored as H.MM (18.48 = 18h 48m). Comparing against a
 * WHOLE hour is safe in that format; a target such as 1.5h would need the
 * value converting to minutes first.
 */
export const SLA_TARGETS = Object.freeze({ firstResponseHours: 2, resolutionHours: 8 });

/** Below this share of closed tickets rated, CSAT is marked "low responses". It is still scored. */
export const CSAT_MIN_RESPONSE_PERCENT = 90;

/** DevRev ticket severity, highest first. */
export const PRIORITY_TIERS = Object.freeze(["blocker", "high", "medium", "low"]);
const NO_TIER = "unset";

// ── Counting ─────────────────────────────────────────────────────────

const emptyTier = () => ({ closed: 0, firstResponseMet: 0, resolutionMet: 0, bothMet: 0 });

export const emptyTally = () => ({
  closed: 0,          // excludes NOC
  closedWithNoc: 0,   // denominator for the CSAT response rate
  positive: 0,
  negative: 0,
  frrMet: 0,
  reopened: 0,
  missingTimes: 0,    // no stored first-response or resolution time
  tiers: Object.fromEntries([...PRIORITY_TIERS, NO_TIER].map((t) => [t, emptyTier()])),
});

/** frt is 0 (or absent) when support never replied, so 0 is not a met target. */
const firstResponseMet = (t) => t.frt > 0 && t.frt <= SLA_TARGETS.firstResponseHours;

/** rwt is a genuine 0 when the reply went out before business hours began. Only null means "not measured". */
const resolutionMet = (t) => typeof t.rwt === "number" && t.rwt <= SLA_TARGETS.resolutionHours;

/** Add one closed ticket to a tally (mutates and returns it). */
export const addTicket = (tally, t, reopenedIds = new Set()) => {
  tally.closedWithNoc += 1;
  if (t.csat === 2) tally.positive += 1;
  if (t.csat === 1) tally.negative += 1;
  if (t.is_noc) return tally;

  tally.closed += 1;
  if (t.frr === 1) tally.frrMet += 1;
  if (reopenedIds.has(t.ticket_id)) tally.reopened += 1;
  if (!(t.frt > 0) || typeof t.rwt !== "number") tally.missingTimes += 1;

  const name = (t.priority || "").toLowerCase();
  const tier = tally.tiers[PRIORITY_TIERS.includes(name) ? name : NO_TIER];
  const first = firstResponseMet(t);
  const resolved = resolutionMet(t);
  tier.closed += 1;
  if (first) tier.firstResponseMet += 1;
  if (resolved) tier.resolutionMet += 1;
  if (first && resolved) tier.bothMet += 1;
  return tally;
};

/** Sum tallies, so team figures come from raw counts and not from averaged percentages. */
export const mergeTallies = (tallies) => {
  const out = emptyTally();
  for (const tally of tallies) {
    for (const [key, value] of Object.entries(tally)) {
      if (key !== "tiers") out[key] += value;
    }
    for (const [name, tier] of Object.entries(tally.tiers)) {
      for (const [key, value] of Object.entries(tier)) out.tiers[name][key] += value;
    }
  }
  return out;
};

// ── Percentages and score ────────────────────────────────────────────

const round1 = (n) => Math.round(n * 10) / 10;
const ratio = (part, whole) => (whole > 0 ? (part / whole) * 100 : null);
const percent = (part, whole) => (whole > 0 ? round1(ratio(part, whole)) : null);

/**
 * Turn a tally into the KPI figures the UI shows.
 *
 * A KPI with nothing to measure (no ratings at all) is null, not 0 or 100. Its
 * weight is then shared across the others in proportion, and `unscored` names
 * it so the UI can say so.
 *
 * @param {Object} tally
 * @param {boolean} reopenTracked — false when reopens were not recorded for the
 *   whole window. The rate is then null, because 0% would be a false claim.
 */
export const toKpis = (tally, reopenTracked = false) => {
  const tiers = Object.entries(tally.tiers)
    .filter(([name, t]) => name !== NO_TIER || t.closed > 0)
    .map(([name, t]) => ({ name, ...t, percent: percent(t.bothMet, t.closed) }));
  const bothMet = tiers.reduce((sum, t) => sum + t.bothMet, 0);
  const responses = tally.positive + tally.negative;

  const raw = {
    csat: ratio(tally.positive, responses),
    frr: ratio(tally.frrMet, tally.closed),
    productivity: ratio(bothMet, tally.closed),
  };
  const keys = Object.keys(KPI_WEIGHTS);
  const scored = keys.filter((k) => raw[k] !== null);
  const weight = scored.reduce((sum, k) => sum + KPI_WEIGHTS[k], 0);
  const score = weight > 0
    ? round1(scored.reduce((sum, k) => sum + raw[k] * KPI_WEIGHTS[k], 0) / weight)
    : null;

  // Compared unrounded: 89.96% is below 90% even though it displays as 90.
  const responseRatio = ratio(responses, tally.closedWithNoc);

  return {
    closed: tally.closed,
    csatPercent: percent(tally.positive, responses),
    positiveCSAT: tally.positive,
    negativeCSAT: tally.negative,
    responses,
    responseRate: percent(responses, tally.closedWithNoc),
    lowResponses: responseRatio === null || responseRatio < CSAT_MIN_RESPONSE_PERCENT,
    frrPercent: percent(tally.frrMet, tally.closed),
    frrMet: tally.frrMet,
    reopenPercent: reopenTracked ? percent(tally.reopened, tally.closed) : null,
    reopened: reopenTracked ? tally.reopened : null,
    productivityPercent: percent(bothMet, tally.closed),
    productivityMet: bothMet,
    missingTimes: tally.missingTimes,
    tiers,
    score,
    unscored: keys.filter((k) => raw[k] === null),
  };
};

/**
 * Sort by score (then name) and add `rank` and `percentile`, using the same
 * percentile formula as the existing leaderboard. Mutates and returns `entries`.
 */
export const rankByScore = (entries) => {
  entries.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  entries.forEach((e, i) => {
    e.rank = i + 1;
    e.percentile = Math.round(((entries.length - i) / entries.length) * 100);
  });
  return entries;
};
