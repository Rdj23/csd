/**
 * The KPI view splits each score into the points its KPIs earned. Those points
 * must always add up to the score the API sent.
 */
import { describe, it, expect } from "vitest";
import { KPI_WEIGHTS, addTicket, emptyTally, toKpis } from "../utils/kpiScoring.js";
import { kpiPoints } from "../../src/features/gamification/lib/kpiPoints.js";

const row = (closed, { good = 0, bad = 0, frr = 0, met = 0 }) => {
  const tally = emptyTally();
  for (let i = 0; i < closed; i++) {
    addTicket(tally, {
      ticket_id: `TKT-${i}`,
      csat: i < good ? 2 : i < good + bad ? 1 : 0,
      frr: i < frr ? 1 : 0,
      frt: 1,
      rwt: i < met ? 4 : 20,
      priority: "high",
    });
  }
  return toKpis(tally);
};
const total = (points) => Math.round(points.reduce((sum, p) => sum + (p.points ?? 0), 0) * 10) / 10;

describe("kpiPoints", () => {
  it("splits a score into its three parts", () => {
    const points = kpiPoints(row(10, { good: 4, bad: 1, frr: 5, met: 7 }), KPI_WEIGHTS);
    expect(points.map((p) => p.points)).toEqual([20, 12.5, 35]);
    expect(points.map((p) => p.max)).toEqual([25, 25, 50]);
  });

  it("always adds up to the score, even when separate rounding would not", () => {
    // 25 + 11.465 + 42.675: rounding each part gives 79.2, but the score is 79.1.
    const known = row(157, { good: 16, frr: 72, met: 134 });
    expect(known.score).toBe(79.1);
    expect(total(kpiPoints(known, KPI_WEIGHTS))).toBe(79.1);

    for (let n = 1; n <= 60; n++) {
      const r = row(n, { good: n % 7, bad: n % 3, frr: (n * 5) % (n + 1), met: (n * 11) % (n + 1) });
      expect(total(kpiPoints(r, KPI_WEIGHTS))).toBe(r.score);
    }
  });

  it("shares the CSAT weight when nobody rated a ticket", () => {
    const r = row(10, { frr: 5, met: 10 });
    const points = kpiPoints(r, KPI_WEIGHTS);
    expect(points[0].points).toBeNull();
    expect(total(points)).toBe(r.score);
  });
});
