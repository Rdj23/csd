import { useCallback, useEffect, useState } from "react";
import { fetchKpiBoard } from "../api/gamificationApi";

/**
 * Data for the Gamification KPI view. Fetches only while `enabled`, so nobody
 * who cannot open the view ever sends the request.
 *
 * The result is stored with the quarter it belongs to: switching quarter shows
 * the loading state at once, never the previous quarter's scores under the new
 * quarter's tab.
 */
export const useKpiBoard = ({ quarter, enabled }) => {
  const [result, setResult] = useState(null); // { quarter, board } | { quarter, error }
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    fetchKpiBoard(quarter, controller.signal)
      .then((board) => setResult({ quarter, board }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ quarter, error: true });
      });
    return () => controller.abort();
  }, [quarter, enabled, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  const current = result?.quarter === quarter ? result : null;
  return {
    board: current?.board ?? null,
    error: Boolean(current?.error),
    loading: enabled && !current,
    retry,
  };
};
