import React, { useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import { KPIS, NO_VALUE, TEAM_GROUPS, TIER_LABELS, num, pct, weightPct } from "../lib/kpiConfig";
import { kpiPoints } from "../lib/kpiPoints";

/**
 * KpiBoard — the KPI view inside Gamification (four named viewers only).
 *
 * Two panels: a scorecard that compares L1, L2 and overall, and the leaderboard
 * for the selected level. The bar beside each score is the score itself, split
 * into the points each KPI earned, so its length and its make-up both mean
 * something.
 *
 * Presentational: data comes from useKpiBoard, and quarter, L1/L2 and export
 * are the header controls it shares with the Admin View. Every weight, target
 * and minimum on screen is read from the API response, so a label cannot
 * disagree with how the score was worked out.
 */

const PANEL = "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl";
const RULE = "border-slate-200 dark:border-slate-800";
const MUTED = "text-slate-500 dark:text-slate-400";
const BODY = "text-slate-700 dark:text-slate-300";
const STRONG = "text-slate-900 dark:text-white";
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500";

const count = (n) => n.toLocaleString("en-IN");

// ── Shared pieces ────────────────────────────────────────────────────

const Swatch = ({ kpi }) => (
  <span className={`inline-block w-2 h-2 rounded-[2px] shrink-0 ${kpi.fill}`} aria-hidden="true" />
);

/** Marks a figure as resting on too few ratings. The footnote under each table explains it. */
const LowDot = () => (
  <>
    <span className="inline-block w-1.5 h-1.5 mr-1.5 mb-px rounded-full bg-amber-500" aria-hidden="true" />
    <span className="sr-only">Low responses: </span>
  </>
);

const RatedNote = ({ row }) => {
  if (row.responseRate === null) return null;
  if (row.responses === 0) return "No ratings";
  return (
    <>
      {row.lowResponses && <LowDot />}
      {pct(row.responseRate)} rated
    </>
  );
};

/** The score out of 100, split into the points each KPI earned. */
const PointsBar = ({ points }) => (
  <div
    className="flex gap-0.5 h-2 w-full rounded-[3px] overflow-hidden bg-slate-100 dark:bg-slate-800"
    title={points.map((p, i) => `${KPIS[i].label} ${num(p.points)}`).join("  +  ")}
    aria-hidden="true"
  >
    {points.map((p, i) => p.points > 0 && (
      <div key={p.key} className={KPIS[i].fill} style={{ width: `${p.points}%` }} />
    ))}
  </div>
);

// ── Scorecard ────────────────────────────────────────────────────────

const cell = (group, activeTab) =>
  group === activeTab ? "bg-indigo-50/70 dark:bg-indigo-500/10" : "";

const TeamHeads = ({ activeTab }) =>
  TEAM_GROUPS.map(({ key, short }) => (
    <th
      key={key}
      scope="col"
      className={`w-[21%] px-2 sm:px-4 pt-4 text-right text-xs sm:text-sm font-semibold ${cell(key, activeTab)} ${
        key === activeTab ? "text-indigo-700 dark:text-indigo-300" : BODY
      }`}
    >
      {short}
    </th>
  ));

const Scorecard = ({ board, activeTab }) => {
  const { weights, targets, summary } = board;
  const rows = {
    csat: {
      about: "Good ratings out of all ratings",
      note: (r) => (
        <>
          <RatedNote row={r} />
          {r.responses > 0 && <span className="hidden sm:block">{r.positiveCSAT} good, {r.negativeCSAT} bad</span>}
        </>
      ),
    },
    frr: {
      about: "Tickets solved in one reply",
      note: (r) => (r.reopenPercent === null ? null : `${pct(r.reopenPercent)} reopened`),
    },
    productivity: {
      about: `First response within ${targets.firstResponseHours}h and resolution within ${targets.resolutionHours} business hours`,
      note: () => null,
    },
  };

  return (
    <table className="w-full table-fixed">
      <caption className="sr-only">Team scores for L1, L2 and overall</caption>
      <thead>
        <tr>
          <td className="px-4 sm:px-6 pt-4" />
          <TeamHeads activeTab={activeTab} />
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row" className="px-4 sm:px-6 pt-1 pb-4 text-left align-bottom">
            <span className={`block text-sm font-semibold ${STRONG}`}>Score</span>
            <span className={`block text-xs font-normal ${MUTED}`}>Out of 100</span>
          </th>
          {TEAM_GROUPS.map(({ key }) => (
            <td key={key} className={`px-2 sm:px-4 pt-1 pb-4 text-right align-bottom ${cell(key, activeTab)}`}>
              <span
                className={`block text-2xl sm:text-4xl font-semibold tracking-tight tabular-nums ${
                  key === activeTab ? STRONG : BODY
                }`}
              >
                {num(summary[key].score)}
              </span>
              <span className={`block mt-0.5 text-xs tabular-nums ${MUTED}`}>{count(summary[key].closed)} closed</span>
            </td>
          ))}
        </tr>
        {KPIS.map((kpi) => (
          <tr key={kpi.key} className={`border-t ${RULE}`}>
            <th scope="row" className="px-4 sm:px-6 py-3 text-left align-top">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className={`text-sm font-semibold ${STRONG}`}>{kpi.label}</span>
                <span className={`text-xs font-normal tabular-nums ${MUTED}`}>{weightPct(weights, kpi.key)} of score</span>
              </span>
              <span className={`hidden sm:block mt-0.5 text-xs font-normal leading-snug ${MUTED}`}>{rows[kpi.key].about}</span>
            </th>
            {TEAM_GROUPS.map(({ key }) => (
              <td key={key} className={`px-2 sm:px-4 py-3 text-right align-top ${cell(key, activeTab)}`}>
                <span className={`block text-sm sm:text-base font-semibold tabular-nums ${key === activeTab ? STRONG : BODY}`}>
                  {pct(summary[key][kpi.valueKey])}
                </span>
                <span className={`block text-xs tabular-nums ${MUTED}`}>{rows[kpi.key].note(summary[key])}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const PriorityScorecard = ({ board, activeTab }) => {
  // "No priority" only appears when some ticket has none, so take the names from the data.
  const names = board.summary.overall.tiers.map((t) => t.name);
  const tier = (group, name) => board.summary[group].tiers.find((t) => t.name === name);
  return (
    <table className="w-full table-fixed">
      <caption className="sr-only">Productivity by ticket priority for L1, L2 and overall</caption>
      <thead>
        <tr>
          <th scope="col" className={`px-4 sm:px-6 pt-4 text-left text-sm font-semibold ${STRONG}`}>By priority</th>
          <TeamHeads activeTab={activeTab} />
        </tr>
        <tr>
          <td className={`px-4 sm:px-6 pt-0.5 pb-3 text-xs ${MUTED}`}>Productivity</td>
          {TEAM_GROUPS.map(({ key }) => <td key={key} className={cell(key, activeTab)} />)}
        </tr>
      </thead>
      <tbody>
        {names.map((name) => (
          <tr key={name} className={`border-t ${RULE}`}>
            <th scope="row" className="px-4 sm:px-6 py-3 text-left align-top">
              <span className={`block text-sm font-medium ${STRONG}`}>{TIER_LABELS[name]}</span>
              <span className={`block text-xs font-normal tabular-nums ${MUTED}`}>{count(tier("overall", name).closed)} closed</span>
            </th>
            {TEAM_GROUPS.map(({ key }) => (
              <td
                key={key}
                className={`px-2 sm:px-4 py-3 text-right align-top text-sm font-semibold tabular-nums ${cell(key, activeTab)} ${
                  key === activeTab ? STRONG : BODY
                }`}
              >
                {pct(tier(key, name)?.percent)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

// ── Leaderboard ──────────────────────────────────────────────────────

const MEDALS = {
  1: "bg-amber-300 text-amber-950",
  2: "bg-slate-300 text-slate-800",
  3: "bg-orange-300 text-orange-950",
};

const Rank = ({ rank }) => (
  <span
    className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold tabular-nums ${MEDALS[rank] || MUTED}`}
  >
    {rank}
  </span>
);

/** How the score adds up, and where the targets were missed. */
const EngineerDetail = ({ eng, points, board, groupSize }) => {
  const { weights, targets } = board;
  const basis = {
    csat: eng.responses > 0 ? `${eng.positiveCSAT} good, ${eng.negativeCSAT} bad` : "No ratings",
    frr: `${eng.frrMet} of ${eng.closed} tickets`,
    productivity: `${eng.productivityMet} of ${eng.closed} tickets`,
  };
  const th = `pb-2 text-xs font-medium ${MUTED}`;
  const td = "py-2 text-right tabular-nums";
  return (
    <div className="px-4 sm:px-6 py-5 grid gap-x-12 gap-y-6 lg:grid-cols-2">
      <div>
        <table className={`w-full text-sm ${BODY}`}>
          <caption className={`pb-3 text-left text-sm font-semibold ${STRONG}`}>How the score adds up</caption>
          <thead>
            <tr>
              <th scope="col" className={`${th} text-left`}>KPI</th>
              <th scope="col" className={`${th} text-right`}>Result</th>
              <th scope="col" className={`${th} text-right`}>Weight</th>
              <th scope="col" className={`${th} text-right`}>Points</th>
            </tr>
          </thead>
          <tbody>
            {KPIS.map((kpi, i) => (
              <tr key={kpi.key} className={`border-t ${RULE}`}>
                <th scope="row" className="py-2 text-left font-normal">
                  <span className="flex items-center gap-2">
                    <Swatch kpi={kpi} />
                    <span className={`font-medium ${STRONG}`}>{kpi.label}</span>
                    <span className={`hidden sm:inline text-xs ${MUTED}`}>{basis[kpi.key]}</span>
                  </span>
                </th>
                <td className={td}>{pct(eng[kpi.valueKey])}</td>
                <td className={td}>{points[i].points === null ? NO_VALUE : `${Math.round(points[i].max)}%`}</td>
                <td className={td}>{num(points[i].points)}</td>
              </tr>
            ))}
            <tr className={`border-t ${RULE} font-semibold ${STRONG}`}>
              <th scope="row" colSpan={3} className="py-2 text-left font-semibold">Score</th>
              <td className={td}>{num(eng.score)}</td>
            </tr>
          </tbody>
        </table>
        <p className={`mt-2 text-xs ${MUTED}`}>
          Rank {eng.rank} of {groupSize}, percentile {eng.percentile}.
          {eng.reopenPercent !== null && ` ${eng.reopened} reopened (${pct(eng.reopenPercent)}), not scored.`}
          {eng.responses === 0 && ` With no ratings, the ${weightPct(weights, "csat")} for CSAT is shared across the other two.`}
        </p>
      </div>

      <div>
        <table className={`w-full text-sm ${BODY}`}>
          <caption className={`pb-3 text-left text-sm font-semibold ${STRONG}`}>Targets met by priority</caption>
          <thead>
            <tr className="align-bottom">
              <th scope="col" className={`${th} text-left`}>Priority</th>
              <th scope="col" className={`${th} text-right`}>Closed</th>
              <th scope="col" className={`${th} text-right`}>
                <span className="hidden sm:inline">First response</span><span className="sm:hidden">Reply</span> ≤ {targets.firstResponseHours}h
              </th>
              <th scope="col" className={`${th} text-right`}>
                <span className="hidden sm:inline">Resolution</span><span className="sm:hidden">Fix</span> ≤ {targets.resolutionHours}h
              </th>
              <th scope="col" className={`${th} text-right`}>Both</th>
            </tr>
          </thead>
          <tbody>
            {eng.tiers.map((t) => (
              <tr key={t.name} className={`border-t ${RULE}`}>
                <th scope="row" className={`py-2 text-left font-medium ${STRONG}`}>{TIER_LABELS[t.name]}</th>
                <td className={td}>{t.closed}</td>
                <td className={td}>{t.firstResponseMet}</td>
                <td className={td}>{t.resolutionMet}</td>
                <td className={`${td} font-semibold ${STRONG}`}>{pct(t.percent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {eng.missingTimes > 0 && (
          <p className={`mt-2 text-xs ${MUTED}`}>
            {eng.missingTimes} closed without a recorded time, counted as not met.
          </p>
        )}
      </div>
    </div>
  );
};

/** Missing values always sink to the bottom, whichever way the column is sorted. */
const compareBy = (key, dir) => (a, b) => {
  const [x, y] = [a[key], b[key]];
  if (x === null || y === null) return (x === null) - (y === null) || a.rank - b.rank;
  const order = typeof x === "string" ? x.localeCompare(y) : x - y;
  return (dir === "asc" ? order : -order) || a.rank - b.rank;
};

const Figure = ({ value, children, className = "" }) => (
  <td className={`px-3 py-3 text-right align-middle ${className}`}>
    <span className={`block text-sm font-medium tabular-nums ${STRONG}`}>{value}</span>
    {children && <span className={`block text-xs tabular-nums whitespace-nowrap ${MUTED}`}>{children}</span>}
  </td>
);

/** Phones show rank, name and score; the rest is in the expanded row. */
const WIDE = "hidden md:table-cell";
const WIDER = "hidden lg:table-cell";

const MD = window.matchMedia("(min-width: 768px)");
const LG = window.matchMedia("(min-width: 1024px)");
const watchWidth = (onChange) => {
  [MD, LG].forEach((q) => q.addEventListener("change", onChange));
  return () => [MD, LG].forEach((q) => q.removeEventListener("change", onChange));
};

/** Columns on screen, for the expanded row. Spanning hidden ones too would squeeze the rest. */
const useVisibleColumns = () =>
  useSyncExternalStore(watchWidth, () => {
    const hidden = COLUMNS.filter((c) => (c.from === "md" && !MD.matches) || (c.from === "lg" && !LG.matches));
    return COLUMNS.length - hidden.length + 1; // + the details button
  });

const COLUMNS = [
  { key: "rank", label: "Rank", className: "w-16 sm:w-20 sm:pl-3" },
  { key: "name", label: "Engineer", className: "sm:w-36" },
  { key: "score", label: "Score", className: "w-20 sm:w-auto" },
  { key: "csatPercent", label: "CSAT", right: true, from: "md", className: `w-28 ${WIDE}` },
  { key: "frrPercent", label: "FRR", right: true, from: "md", className: `w-24 ${WIDE}` },
  { key: "reopenPercent", label: "Reopened", right: true, from: "lg", className: `w-28 ${WIDER}` },
  { key: "productivityPercent", label: "Productivity", right: true, from: "md", className: `w-32 ${WIDE}` },
  { key: "closed", label: "Closed", right: true, from: "lg", className: `w-24 ${WIDER}` },
];

const Leaderboard = ({ rows, board, activeTab, onSort }) => {
  const [sort, setSort] = useState({ key: "rank", dir: "asc" });
  const [openName, setOpenName] = useState(null);
  const visibleColumns = useVisibleColumns();
  const sorted = useMemo(() => [...rows].sort(compareBy(sort.key, sort.dir)), [rows, sort]);

  const changeSort = (key) => {
    const ascFirst = key === "rank" || key === "name";
    const dir = sort.key === key ? (sort.dir === "asc" ? "desc" : "asc") : ascFirst ? "asc" : "desc";
    setSort({ key, dir });
    onSort(key, dir);
  };

  return (
    <section aria-label={`${activeTab} leaderboard`} className={`${PANEL} overflow-hidden`}>
      <div className="px-4 sm:px-6 py-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className={`text-base font-semibold ${STRONG}`}>{activeTab} engineers</h2>
        <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${MUTED}`} aria-label="Points in each score">
          {KPIS.map((kpi) => (
            <li key={kpi.key} className="flex items-center gap-1.5">
              <Swatch kpi={kpi} />
              {kpi.label}, up to {Math.round(board.weights[kpi.key] * 100)} points
            </li>
          ))}
        </ul>
      </div>

      <table className="w-full table-fixed">
        <thead>
          <tr className={`border-y ${RULE} bg-slate-50 dark:bg-slate-800/40`}>
            {COLUMNS.map((col) => {
              const active = sort.key === col.key;
              const Arrow = sort.dir === "asc" ? ChevronUp : ChevronDown;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                  className={`p-0 ${col.className}`}
                >
                  <button
                    type="button"
                    onClick={() => changeSort(col.key)}
                    className={`w-full flex items-center gap-1 px-3 py-2.5 text-xs font-medium whitespace-nowrap hover:text-slate-900 dark:hover:text-white focus-visible:-outline-offset-2 ${FOCUS} ${
                      col.right ? "flex-row-reverse" : ""
                    } ${active ? STRONG : MUTED}`}
                  >
                    {col.label}
                    {active && <Arrow className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  </button>
                </th>
              );
            })}
            <th scope="col" className="w-12 sm:w-14"><span className="sr-only">Details</span></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((eng, i) => {
            const open = openName === eng.name;
            const toggle = () => setOpenName(open ? null : eng.name);
            const points = kpiPoints(eng, board.weights);
            return (
              <React.Fragment key={eng.name}>
                <tr
                  onClick={toggle}
                  className={`cursor-pointer ${i > 0 ? `border-t ${RULE}` : ""} ${
                    open ? "bg-slate-50 dark:bg-slate-800/40" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <td className="px-3 sm:pl-6 py-3"><Rank rank={eng.rank} /></td>
                  <th scope="row" className={`px-3 py-3 text-left text-sm font-semibold ${STRONG}`}>
                    <span className="block truncate">{eng.name}</span>
                    <div className="sm:hidden mt-1.5"><PointsBar points={points} /></div>
                  </th>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className={`w-10 shrink-0 text-base font-semibold tabular-nums text-right ${STRONG}`}>{num(eng.score)}</span>
                      <div className="hidden sm:block flex-1"><PointsBar points={points} /></div>
                    </div>
                  </td>
                  <Figure value={pct(eng.csatPercent)} className={WIDE}><RatedNote row={eng} /></Figure>
                  <Figure value={pct(eng.frrPercent)} className={WIDE}>{eng.frrMet} tickets</Figure>
                  <Figure value={pct(eng.reopenPercent)} className={WIDER}>
                    {eng.reopened === null ? "Not tracked" : `${eng.reopened} tickets`}
                  </Figure>
                  <Figure value={pct(eng.productivityPercent)} className={WIDE}>{eng.productivityMet} tickets</Figure>
                  <Figure value={count(eng.closed)} className={WIDER} />
                  <td className="pr-2 sm:pr-4 text-right">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={`Details for ${eng.name}`}
                      onClick={(e) => { e.stopPropagation(); toggle(); }}
                      className={`p-2 rounded-md ${MUTED} hover:text-slate-900 dark:hover:text-white ${FOCUS}`}
                    >
                      <ChevronDown className={`w-4 h-4 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr className="bg-slate-50 dark:bg-slate-800/40">
                    <td colSpan={visibleColumns} className={`p-0 border-t ${RULE}`}>
                      <EngineerDetail eng={eng} points={points} board={board} groupSize={rows.length} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>

      {rows.some((r) => r.lowResponses) && (
        <p className={`px-4 sm:px-6 py-3 border-t ${RULE} text-xs ${MUTED}`}>
          <span className="inline-block w-1.5 h-1.5 mr-1.5 mb-px rounded-full bg-amber-500" aria-hidden="true" />
          Low responses: fewer than {board.csatMinResponsePercent}% of closed tickets were rated, so read CSAT with care.
        </p>
      )}
    </section>
  );
};

// ── Page body ────────────────────────────────────────────────────────

const LoadingState = () => (
  <div role="status" className="space-y-6">
    <span className="sr-only">Loading KPI scores</span>
    <div className={`${PANEL} p-6 h-80`}><div className="skeleton h-full" /></div>
    <div className={`${PANEL} p-6 space-y-4`}>
      {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-9" />)}
    </div>
  </div>
);

const KpiBoard = ({ board, loading, error, onRetry, activeTab, onSort }) => {
  if (error) {
    return (
      <div role="alert" className={`${PANEL} p-10 text-center`}>
        <p className={`text-sm font-semibold ${STRONG}`}>The KPI scores could not be loaded.</p>
        <p className={`mt-1 text-sm ${MUTED}`}>Check your connection and try again.</p>
        <button type="button" onClick={onRetry} className="btn-primary mt-4">
          <RotateCcw className="w-4 h-4" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }
  if (loading || !board) return <LoadingState />;

  const rows = board.data[activeTab];
  return (
    <div className="space-y-6">
      <section
        aria-label="Team scorecard"
        className={`${PANEL} overflow-hidden grid lg:grid-cols-[3fr_2fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800`}
      >
        <Scorecard board={board} activeTab={activeTab} />
        <PriorityScorecard board={board} activeTab={activeTab} />
      </section>

      {rows.length === 0 ? (
        <div className={`${PANEL} p-10 text-center text-sm ${MUTED}`}>No closed tickets for {activeTab} in this quarter.</div>
      ) : (
        <Leaderboard key={activeTab} rows={rows} board={board} activeTab={activeTab} onSort={onSort} />
      )}
    </div>
  );
};

export default KpiBoard;
