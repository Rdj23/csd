import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, RefreshCw, RotateCcw, Users } from "lucide-react";
import { KPIS, NO_VALUE, TEAM_GROUPS, TIER_LABELS, num, pct, weightPct } from "../lib/kpiConfig";

/**
 * KpiBoard — the KPI view inside Gamification (four named viewers only).
 *
 * Presentational: data comes from useKpiBoard, and quarter, L1/L2 and export
 * are the header controls it shares with the Admin View. Every weight, target
 * and minimum on screen is read from the API response, so a label cannot
 * disagree with how the score was worked out.
 */

const CARD = "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg";
const MUTED = "text-slate-500 dark:text-slate-400";
const STRONG = "text-slate-900 dark:text-white";

// ── Small pieces ─────────────────────────────────────────────────────

/** Bar for a 0-100 value. Decorative: the number is always printed beside it. */
const Meter = ({ kpi, value }) => (
  <div className={`h-1.5 w-full rounded-full overflow-hidden ${kpi.track}`} aria-hidden="true">
    <div className={`h-full rounded-full ${kpi.bar}`} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
  </div>
);

const LowResponses = ({ rate }) => (
  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
    <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
    Low responses · {pct(rate)}
  </span>
);

const KpiLine = ({ kpi, row, note }) => {
  const Icon = kpi.icon;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
          <Icon className={`w-3.5 h-3.5 self-center ${kpi.text}`} aria-hidden="true" />
          {kpi.label}
        </span>
        <span className={`text-sm font-bold tabular-nums ${STRONG}`}>{pct(row[kpi.valueKey])}</span>
      </div>
      <Meter kpi={kpi} value={row[kpi.valueKey]} />
      {note && <div className={`mt-1 text-[11px] ${MUTED}`}>{note}</div>}
    </div>
  );
};

// ── How the score works ──────────────────────────────────────────────

/** Column widths match the weights, so the panel is itself the 25/25/50 split. */
const ScoreRules = ({ board }) => {
  const { weights, targets, csatMinResponsePercent, reopenTracking } = board;
  const text = {
    csat: `Positive ratings ÷ all ratings received. Marked “low responses” when under ${csatMinResponsePercent}% of closed tickets were rated.`,
    frr: `Tickets solved in one reply ÷ tickets closed. Reopen rate is shown beside it and is not scored${
      reopenTracking.tracked ? "." : ". It is not available for this quarter."
    }`,
    productivity: `Tickets where both targets were met ÷ tickets closed: first response within ${targets.firstResponseHours} hours and resolution within ${targets.resolutionHours} business hours. The targets are the same for every priority, and results are split by priority.`,
  };
  const columns = { "--kpi-cols": KPIS.map((k) => `minmax(0, ${weights[k.key]}fr)`).join(" ") };

  return (
    <section aria-label="How the score works" className={`${CARD} p-5`}>
      <div className="grid gap-5 md:gap-1 md:[grid-template-columns:var(--kpi-cols)]" style={columns}>
        {KPIS.map((kpi) => (
          <div key={kpi.key}>
            <div className={`h-1.5 rounded-full ${kpi.bar}`} aria-hidden="true" />
            <div className="pt-3 md:pr-5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className={`text-xl font-bold tabular-nums ${STRONG}`}>{weightPct(weights, kpi.key)}</span>
                <h2 className={`text-sm font-bold ${STRONG}`}>{kpi.label}</h2>
                {kpi.name !== kpi.label && <span className={`text-xs ${MUTED}`}>{kpi.name}</span>}
              </div>
              <p className={`mt-1 text-xs leading-relaxed ${MUTED}`}>{text[kpi.key]}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

// ── Team summary ─────────────────────────────────────────────────────

const reopenNote = (row) =>
  row.reopenPercent === null ? "Reopen rate not tracked" : `${pct(row.reopenPercent)} reopened (${row.reopened})`;

const TeamCard = ({ label, row, isActive, isOverall }) => (
  <section
    aria-label={`${label} summary`}
    className={`rounded-2xl p-5 shadow-lg border ${
      isOverall
        ? "bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 border-indigo-200 dark:border-indigo-800"
        : `bg-white dark:bg-slate-900 ${isActive ? "border-indigo-300 dark:border-indigo-700" : "border-slate-200 dark:border-slate-800"}`
    }`}
  >
    <div className="flex items-start justify-between gap-3 mb-4">
      <div>
        <h3 className={`text-sm font-bold ${STRONG}`}>{label}</h3>
        <p className={`mt-1 flex items-center gap-1 text-xs ${MUTED}`}>
          <Users className="w-3 h-3" aria-hidden="true" />
          {row.engineers} engineers · {row.closed} closed
        </p>
      </div>
      <div className="text-right">
        <p className={`text-2xl leading-none font-bold tabular-nums ${STRONG}`}>{num(row.score)}</p>
        <p className={`mt-1 text-[11px] ${MUTED}`}>Score</p>
      </div>
    </div>

    <div className="space-y-3">
      <KpiLine
        kpi={KPIS[0]}
        row={row}
        note={row.closed > 0 && (
          <span className="flex flex-wrap items-center justify-between gap-x-2">
            <span>{row.positiveCSAT} good, {row.negativeCSAT} bad</span>
            {row.lowResponses ? <LowResponses rate={row.responseRate} /> : <span>{pct(row.responseRate)} rated</span>}
          </span>
        )}
      />
      <KpiLine kpi={KPIS[1]} row={row} note={row.closed > 0 && reopenNote(row)} />
      <KpiLine kpi={KPIS[2]} row={row} />
    </div>

    <dl className="mt-3 flex gap-2">
      {row.tiers.map((t) => (
        <div key={t.name} className="flex-1 min-w-0">
          <dt className={`text-[11px] truncate ${MUTED}`}>{TIER_LABELS[t.name]}</dt>
          <dd className="text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">{pct(t.percent)}</dd>
        </div>
      ))}
    </dl>
  </section>
);

// ── Podium ───────────────────────────────────────────────────────────

const PLACES = [
  {
    order: "lg:order-2", lift: "lg:-translate-y-2",
    card: "from-yellow-50 to-amber-100 dark:from-yellow-900/30 dark:to-amber-900/30 border-2 border-yellow-300 dark:border-yellow-700 shadow-xl",
    score: "text-4xl",
  },
  {
    order: "lg:order-1", lift: "lg:translate-y-4",
    card: "from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg",
    score: "text-3xl",
  },
  {
    order: "lg:order-3", lift: "lg:translate-y-4",
    card: "from-orange-50 to-amber-50 dark:from-orange-900/20 dark:to-amber-900/20 border border-orange-200 dark:border-orange-800 shadow-lg",
    score: "text-3xl",
  },
];

/** DOM order is 1st, 2nd, 3rd (phones and screen readers). Wide screens reorder to 2-1-3. */
const Podium = ({ top, renderRank }) => (
  <ol aria-label="Top three" className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:pt-2 lg:pb-4">
    {top.map((eng, i) => {
      const place = PLACES[i];
      return (
        <li key={eng.name} className={`${place.order} ${place.lift}`}>
          <div className={`bg-gradient-to-br rounded-2xl p-5 ${place.card}`}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="shrink-0">{renderRank(eng.rank)}</div>
                <div className="min-w-0">
                  <h3 className={`text-lg leading-tight font-bold truncate ${STRONG}`}>{eng.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {eng.percentile}% percentile · {eng.closed} closed
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className={`${place.score} leading-none font-bold tabular-nums ${STRONG}`}>{num(eng.score)}</p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">Score</p>
              </div>
            </div>
            <div className="space-y-2.5">
              {KPIS.map((kpi) => (
                <KpiLine key={kpi.key} kpi={kpi} row={eng} note={kpi.key === "frr" && reopenNote(eng)} />
              ))}
            </div>
          </div>
        </li>
      );
    })}
  </ol>
);

// ── Leaderboard ──────────────────────────────────────────────────────

/** As wide as the visible part of the leaderboard (100cqi) and pinned to it, so phones see all of it. */
const PriorityBreakdown = ({ eng, targets }) => (
  <div className="sticky left-0 px-4 py-4 sm:pl-16" style={{ width: "100cqi" }}>
    <table className="text-xs sm:text-sm w-full max-w-2xl">
      <caption className={`text-left text-xs mb-2 ${MUTED}`}>
        {eng.name}: targets met by priority
        {eng.missingTimes > 0 && `. ${eng.missingTimes} closed without a recorded time count as not met.`}
      </caption>
      <thead>
        <tr className={`text-[11px] sm:text-xs text-left align-bottom ${MUTED}`}>
          <th scope="col" className="py-1.5 pr-2 sm:pr-4 font-medium">Priority</th>
          <th scope="col" className="py-1.5 pr-2 sm:pr-4 font-medium text-right">Closed</th>
          <th scope="col" className="py-1.5 pr-2 sm:pr-4 font-medium text-right">First response ≤ {targets.firstResponseHours}h</th>
          <th scope="col" className="py-1.5 pr-2 sm:pr-4 font-medium text-right">Resolution ≤ {targets.resolutionHours}h</th>
          <th scope="col" className="py-1.5 font-medium text-right">Both met</th>
        </tr>
      </thead>
      <tbody className="tabular-nums text-slate-700 dark:text-slate-200">
        {eng.tiers.map((t) => (
          <tr key={t.name} className="border-t border-slate-200 dark:border-slate-700">
            <th scope="row" className="py-1.5 pr-2 sm:pr-4 font-medium text-left">{TIER_LABELS[t.name]}</th>
            <td className="py-1.5 pr-2 sm:pr-4 text-right">{t.closed}</td>
            <td className="py-1.5 pr-2 sm:pr-4 text-right">{t.firstResponseMet}</td>
            <td className="py-1.5 pr-2 sm:pr-4 text-right">{t.resolutionMet}</td>
            <td className="py-1.5 text-right font-semibold">
              {t.closed ? <><span className="hidden sm:inline">{t.bothMet} · </span>{pct(t.percent)}</> : NO_VALUE}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const MetricCell = ({ kpi, value, children }) => (
  <td className="px-4 py-3 align-top">
    <div className="w-32">
      <span className={`text-sm font-bold tabular-nums ${STRONG}`}>{pct(value)}</span>
      <div className="my-1"><Meter kpi={kpi} value={value} /></div>
      <div className={`text-[11px] ${MUTED}`}>{children}</div>
    </div>
  </td>
);

/** Missing values always sink to the bottom, whichever way the column is sorted. */
const compareBy = (key, dir) => (a, b) => {
  const [x, y] = [a[key], b[key]];
  if (x === null || y === null) return (x === null) - (y === null) || a.rank - b.rank;
  const order = typeof x === "string" ? x.localeCompare(y) : x - y;
  return (dir === "asc" ? order : -order) || a.rank - b.rank;
};

const Leaderboard = ({ rows, board, renderRank, onSort }) => {
  const [sort, setSort] = useState({ key: "rank", dir: "asc" });
  const [openName, setOpenName] = useState(null);
  const sorted = useMemo(() => [...rows].sort(compareBy(sort.key, sort.dir)), [rows, sort]);

  const columns = [
    { key: "rank", label: "#" },
    { key: "name", label: "Engineer" },
    { key: "closed", label: "Closed" },
    { key: "csatPercent", label: `CSAT (${weightPct(board.weights, "csat")})` },
    { key: "frrPercent", label: `FRR (${weightPct(board.weights, "frr")})` },
    { key: "reopenPercent", label: "Reopened" },
    { key: "productivityPercent", label: `Productivity (${weightPct(board.weights, "productivity")})` },
    { key: "score", label: "Score" },
  ];

  const changeSort = (key) => {
    const ascFirst = key === "rank" || key === "name";
    const dir = sort.key === key ? (sort.dir === "asc" ? "desc" : "asc") : ascFirst ? "asc" : "desc";
    setSort({ key, dir });
    onSort(key, dir);
  };

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="overflow-x-auto" style={{ containerType: "inline-size" }}>
        <table className="w-full">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
              {columns.map((col) => {
                const active = sort.key === col.key;
                const Arrow = sort.dir === "asc" ? ChevronUp : ChevronDown;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    className="p-0 text-left"
                  >
                    <button
                      type="button"
                      onClick={() => changeSort(col.key)}
                      className={`w-full flex items-center gap-1 px-4 py-3 text-xs font-semibold whitespace-nowrap hover:bg-slate-100 dark:hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500 transition-colors ${
                        active ? STRONG : MUTED
                      }`}
                    >
                      {col.label}
                      {active && <Arrow className="w-3 h-3" aria-hidden="true" />}
                    </button>
                  </th>
                );
              })}
              <th scope="col"><span className="sr-only">Priority breakdown</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {sorted.map((eng) => {
              const open = openName === eng.name;
              return (
                <React.Fragment key={eng.name}>
                  <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-4 py-3 align-top">{renderRank(eng.rank)}</td>
                    <th scope="row" className="px-4 py-3 align-top text-left font-normal">
                      <span className={`block text-sm font-semibold whitespace-nowrap ${STRONG}`}>{eng.name}</span>
                      <span className={`text-[11px] whitespace-nowrap ${MUTED}`}>{eng.percentile}% percentile</span>
                    </th>
                    <td className={`px-4 py-3 align-top text-sm font-bold tabular-nums ${STRONG}`}>{eng.closed}</td>
                    <MetricCell kpi={KPIS[0]} value={eng.csatPercent}>
                      <span className="block whitespace-nowrap">
                        {eng.responses ? `${eng.positiveCSAT} good, ${eng.negativeCSAT} bad` : "No ratings, not scored"}
                      </span>
                      {eng.lowResponses && <LowResponses rate={eng.responseRate} />}
                    </MetricCell>
                    <MetricCell kpi={KPIS[1]} value={eng.frrPercent}>{eng.frrMet} in one reply</MetricCell>
                    <td className="px-4 py-3 align-top">
                      <span className={`block text-sm font-bold tabular-nums ${STRONG}`}>{pct(eng.reopenPercent)}</span>
                      <span className={`text-[11px] whitespace-nowrap ${MUTED}`}>
                        {eng.reopened === null ? "Not tracked" : `${eng.reopened} tickets`}
                      </span>
                    </td>
                    <MetricCell kpi={KPIS[2]} value={eng.productivityPercent}>{eng.productivityMet} met both targets</MetricCell>
                    <td className={`px-4 py-3 align-top text-lg leading-tight font-bold tabular-nums ${STRONG}`}>{num(eng.score)}</td>
                    <td className="px-2 py-2 align-top">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={`Priority breakdown for ${eng.name}`}
                        title="Priority breakdown"
                        onClick={() => setOpenName(open ? null : eng.name)}
                        className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 transition-colors"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={columns.length + 1} className="p-0 bg-slate-50 dark:bg-slate-800/40">
                        <PriorityBreakdown eng={eng} targets={board.targets} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ── Page body ────────────────────────────────────────────────────────

const KpiBoard = ({ board, loading, error, onRetry, activeTab, renderRank, onSort }) => {
  if (error) {
    return (
      <div role="alert" className={`${CARD} p-10 text-center`}>
        <p className={`text-sm font-semibold ${STRONG}`}>The KPI scores could not be loaded.</p>
        <p className={`mt-1 text-sm ${MUTED}`}>Check your connection and try again.</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  }
  if (loading || !board) {
    return (
      <div role="status" className="flex flex-col items-center justify-center gap-3 h-96">
        <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin" aria-hidden="true" />
        <p className={`text-sm ${MUTED}`}>Loading KPI scores...</p>
      </div>
    );
  }

  const rows = board.data[activeTab];
  return (
    <div className="space-y-6">
      <ScoreRules board={board} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {TEAM_GROUPS.map(({ key, label }) => (
          <TeamCard key={key} label={label} row={board.summary[key]} isActive={key === activeTab} isOverall={key === "overall"} />
        ))}
      </div>

      {rows.length === 0 ? (
        <div className={`${CARD} p-10 text-center text-sm ${MUTED}`}>No closed tickets for {activeTab} in this quarter.</div>
      ) : (
        <>
          {rows.length >= 3 && <Podium top={rows.slice(0, 3)} renderRank={renderRank} />}
          <Leaderboard key={activeTab} rows={rows} board={board} renderRank={renderRank} onSort={onSort} />
          <p className={`text-xs text-center ${MUTED}`}>
            Score = {KPIS.map((k) => `${k.label} × ${weightPct(board.weights, k.key)}`).join(" + ")}. If nobody rated an
            engineer’s tickets, the CSAT weight is shared across the other two.
          </p>
        </>
      )}
    </div>
  );
};

export default KpiBoard;
