/**
 * Gamification KPI view: 25/25/50 scoring, the SLA and CSAT rules, and the
 * board built from stored tickets.
 */
import { describe, it, expect, vi } from "vitest";

// The roster normally comes from a Google Sheet. Everyone here is on it except "Leaver".
vi.mock("../services/roster/index.js", async (original) => ({
  ...(await original()),
  isInRoster: (name) => name !== "Leaver",
}));

import {
  KPI_WEIGHTS, SLA_TARGETS, CSAT_MIN_RESPONSE_PERCENT,
  addTicket, emptyTally, mergeTallies, rankByScore, toKpis,
} from "../utils/kpiScoring.js";
import { buildKpiBoard } from "../controllers/kpiController.js";
import { DESIGNATION_MAP } from "../config/constants.js";

let nextId = 1;
const ticket = (over = {}) => ({
  ticket_id: `TKT-${nextId++}`, owner: "A", is_noc: false, csat: 0, frr: 0, frt: 1, rwt: 4, priority: "medium", ...over,
});
const tally = (tickets, reopened) => tickets.reduce((acc, t) => addTicket(acc, t, reopened), emptyTally());
const times = (n, over) => Array.from({ length: n }, () => ticket(over));

describe("KPI rules agreed with the team", () => {
  it("weights are 25/25/50", () => {
    expect(KPI_WEIGHTS).toEqual({ csat: 0.25, frr: 0.25, productivity: 0.5 });
  });
  it("targets are DevRev's: 2h first response, 8 business hours resolution", () => {
    expect(SLA_TARGETS).toEqual({ firstResponseHours: 2, resolutionHours: 8 });
  });
  it("CSAT minimum is 90% of closed tickets", () => {
    expect(CSAT_MIN_RESPONSE_PERCENT).toBe(90);
  });
});

describe("final score", () => {
  it("is the plain weighted sum of the three percentages", () => {
    const k = toKpis(tally([
      ...times(4, { csat: 2, frr: 1 }),            // both targets met
      ...times(1, { csat: 1 }),                    // both met
      ...times(5, { rwt: 20 }),                    // resolution missed
    ]));
    expect(k).toMatchObject({ csatPercent: 80, frrPercent: 40, productivityPercent: 50 });
    expect(k.score).toBe(80 * 0.25 + 40 * 0.25 + 50 * 0.5);
  });

  it("is computed from unrounded percentages", () => {
    const k = toKpis(tally([ticket({ csat: 2, frr: 1 }), ticket({ rwt: 9 }), ticket({ rwt: 9 })]));
    expect(k.frrPercent).toBe(33.3);
    expect(k.score).toBe(50); // 25 + 8.333 + 16.667
  });

  it("shares the CSAT weight across the others when there are no ratings at all", () => {
    const k = toKpis(tally([ticket({ frr: 1 }), ticket({ rwt: 9 })]));
    expect(k.csatPercent).toBeNull();
    expect(k.unscored).toEqual(["csat"]);
    expect(k.score).toBe(50);
  });

  it("is null when nothing was closed", () => {
    expect(toKpis(emptyTally()).score).toBeNull();
  });
});

describe("CSAT", () => {
  it("below the minimum it is still scored, and flagged", () => {
    const k = toKpis(tally([...times(1, { csat: 2 }), ...times(9)]));
    expect(k).toMatchObject({ csatPercent: 100, responseRate: 10, lowResponses: true });
  });
  it("is not flagged at exactly 90%, and is just below it", () => {
    expect(toKpis(tally([...times(9, { csat: 2 }), ticket()])).lowResponses).toBe(false);
    // 2249/2500 = 89.96%, which displays as 90
    const nearly = toKpis({ ...emptyTally(), closed: 2500, closedWithNoc: 2500, positive: 2249 });
    expect(nearly).toMatchObject({ responseRate: 90, lowResponses: true });
  });
  it("includes NOC tickets, which FRR and Productivity leave out", () => {
    const k = toKpis(tally([ticket({ csat: 2, frr: 1 }), ticket({ is_noc: true, csat: 1, rwt: 90 })]));
    expect(k).toMatchObject({ closed: 1, csatPercent: 50, responseRate: 100, frrPercent: 100, productivityPercent: 100 });
  });
});

describe("Productivity", () => {
  const met = (over) => toKpis(tally([ticket(over)])).productivityMet === 1;

  it("needs both targets, inclusive of the target itself", () => {
    expect(met({ frt: 2, rwt: 8 })).toBe(true);
    expect(met({ frt: 2.01, rwt: 1 })).toBe(false);
    expect(met({ frt: 1, rwt: 8.01 })).toBe(false);
  });
  it("counts rwt 0 as met: the reply went out before business hours began", () => {
    expect(met({ rwt: 0 })).toBe(true);
  });
  it("counts missing times as not met, and reports how many", () => {
    expect(met({ frt: 0 })).toBe(false);
    expect(met({ frt: null })).toBe(false);
    expect(met({ rwt: null })).toBe(false);
    expect(toKpis(tally([ticket({ rwt: null }), ticket({ frt: 0 }), ticket()])).missingTimes).toBe(2);
  });
  it("is split by priority, highest first", () => {
    const k = toKpis(tally([ticket({ priority: "blocker" }), ticket({ priority: "blocker", rwt: 9 }), ticket({ priority: "low", frt: 3 })]));
    expect(k.tiers.map((t) => t.name)).toEqual(["blocker", "high", "medium", "low"]);
    expect(k.tiers[0]).toMatchObject({ closed: 2, firstResponseMet: 2, resolutionMet: 1, bothMet: 1, percent: 50 });
    expect(k.tiers[1].percent).toBeNull();
    expect(k.tiers[3]).toMatchObject({ firstResponseMet: 0, resolutionMet: 1, percent: 0 });
  });
  it("keeps tickets without a priority in the total, under their own tier", () => {
    const k = toKpis(tally([ticket({ priority: null }), ticket({ rwt: 9 })]));
    expect(k.productivityPercent).toBe(50);
    expect(k.tiers.at(-1)).toMatchObject({ name: "unset", closed: 1 });
  });
});

describe("reopen rate", () => {
  const a = ticket();
  const t = tally([a, ticket()], new Set([a.ticket_id]));

  it("is tickets reopened ÷ tickets closed", () => {
    expect(toKpis(t, true)).toMatchObject({ reopened: 1, reopenPercent: 50 });
  });
  it("is null, not 0%, when reopens were not tracked", () => {
    expect(toKpis(t, false)).toMatchObject({ reopened: null, reopenPercent: null });
  });
  it("does not change the score", () => {
    expect(toKpis(t, true).score).toBe(toKpis(t, false).score);
  });
});

describe("team totals and ranking", () => {
  it("team percentages come from summed tickets, not averaged engineers", () => {
    const big = tally(times(9, { frr: 1 }));
    const small = tally(times(1));
    expect(toKpis(mergeTallies([big, small])).frrPercent).toBe(90);
  });
  it("ranks by score then name, with the existing percentile formula", () => {
    const ranked = rankByScore([{ name: "C", score: 50 }, { name: "B", score: 90 }, { name: "A", score: 50 }]);
    expect(ranked.map((e) => [e.name, e.rank, e.percentile])).toEqual([["B", 1, 100], ["A", 2, 67], ["C", 3, 33]]);
  });
});

describe("buildKpiBoard", () => {
  const byLevel = (level) => Object.keys(DESIGNATION_MAP).find((n) => DESIGNATION_MAP[n] === level && n !== "Debashish");
  const L1 = byLevel("L1");
  const L2 = byLevel("L2");
  const opts = { end: new Date("2026-12-31"), reopenedIds: new Set(), reopenTracked: true };

  it("splits L1 and L2 and leaves out people the existing board leaves out", () => {
    const { data, summary } = buildKpiBoard([
      ...times(2, { owner: L1 }), ticket({ owner: L2 }),
      ticket({ owner: "Leaver" }), ticket({ owner: "Debashish" }),
    ], opts);
    expect(data.L1.map((e) => e.name)).toEqual([L1]);
    expect(data.L2.map((e) => e.name)).toEqual([L2]);
    expect(summary.overall).toMatchObject({ engineers: 2, closed: 3 });
  });
  it("leaves out someone who only closed NOC tickets", () => {
    expect(buildKpiBoard([ticket({ owner: L1, is_noc: true })], opts).data.L1).toEqual([]);
  });
  it("handles a quarter with no tickets", () => {
    const { data, summary } = buildKpiBoard([], opts);
    expect(data).toEqual({ L1: [], L2: [] });
    expect(summary.overall).toMatchObject({ engineers: 0, closed: 0, score: null });
  });
});
