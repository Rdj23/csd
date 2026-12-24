/**
 * How many points each KPI adds to an engineer's score, e.g. 25.0 + 11.5 + 42.6 = 79.1.
 *
 * Works from the ticket counts, not the rounded percentages, and mirrors toKpis
 * in backend/utils/kpiScoring.js: a KPI with nothing to measure adds nothing and
 * its weight is shared across the others.
 *
 * The parts are rounded so they always add up to the score shown beside them.
 * Rounding each one separately can miss it by 0.1.
 */
const RATIOS = {
  csat: (row) => (row.responses > 0 ? row.positiveCSAT / row.responses : null),
  frr: (row) => (row.closed > 0 ? row.frrMet / row.closed : null),
  productivity: (row) => (row.closed > 0 ? row.productivityMet / row.closed : null),
};

/** @returns {{ key: string, points: number|null, max: number }[]} in display order */
export const kpiPoints = (row, weights) => {
  const parts = Object.entries(RATIOS).map(([key, ratio]) => ({ key, ratio: ratio(row) }));
  const totalWeight = parts.reduce((sum, p) => (p.ratio === null ? sum : sum + weights[p.key]), 0);

  // In tenths of a point, so the leftovers can be handed out as whole units.
  const exact = parts.map(({ key, ratio }) => {
    const max = ratio === null ? 0 : (weights[key] / totalWeight) * 100;
    const tenths = ratio === null ? 0 : ratio * max * 10;
    return { key, max, scored: ratio !== null, tenths: Math.floor(tenths), rest: tenths % 1 };
  });
  let left = Math.round((row.score ?? 0) * 10) - exact.reduce((sum, p) => sum + p.tenths, 0);
  for (const p of [...exact].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    if (!p.scored) continue;
    p.tenths += 1;
    left -= 1;
  }
  return exact.map(({ key, max, scored, tenths }) => ({ key, max, points: scored ? tenths / 10 : null }));
};
