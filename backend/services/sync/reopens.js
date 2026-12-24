/**
 * sync/reopens — Recording solved → active transitions (TicketReopen).
 *
 * Two writers, because each misses what the other sees:
 *   - the sync, when a ticket that has a solved row turns up active again
 *   - the work_updated webhook, for tickets closed, reopened and re-solved
 *     between two syncs
 *
 * Both are best-effort. A failure here must never break ticket syncing.
 */

import logger from "../../config/logger.js";
import { TicketReopen } from "../../models/index.js";

/** SyncMetadata key holding `{ since }`, written by scripts/backfillReopens.js. */
export const REOPEN_TRACKING_KEY = "reopen_tracking";

/** Same "is it solved?" rule as the historical sync, plus DevRev's own state. */
const isClosedWork = (work) => {
  const state = (work.stage?.state?.name || work.state || "").toLowerCase();
  if (state) return state === "closed";
  const stage = (work.stage?.name || "").toLowerCase();
  return ["solved", "closed", "resolved"].some((s) => stage.includes(s));
};

const reopenUpdate = (first, last = first) => ({
  $min: { first_reopened_at: first },
  $max: { last_reopened_at: last },
  $unset: { closed_seen_at: "" },
});

/** Mark tickets as reopened now. Safe to call twice for the same reopen. */
export const recordReopens = async (ticketIds, at = new Date()) => {
  if (!ticketIds.length) return;
  try {
    await TicketReopen.bulkWrite(
      ticketIds.map((ticket_id) => ({
        updateOne: { filter: { ticket_id }, update: reopenUpdate(at), upsert: true },
      })),
      { ordered: false },
    );
  } catch (e) {
    logger.warn({ err: e }, "Recording reopened tickets failed (non-fatal)");
  }
};

/**
 * Follow one ticket through its webhooks: remember when it is seen closed, and
 * record a reopen the first time it is seen active after that.
 */
export const trackReopenFromWebhook = async (work, at = new Date()) => {
  if (!work?.display_id?.startsWith("TKT-") || (!work.stage && !work.state)) return;
  const ticket_id = work.display_id;
  try {
    if (isClosedWork(work)) {
      await TicketReopen.updateOne({ ticket_id }, { $set: { closed_seen_at: at } }, { upsert: true });
    } else {
      // Only matches a ticket previously seen closed, so ordinary updates to
      // open tickets write nothing.
      await TicketReopen.updateOne({ ticket_id, closed_seen_at: { $ne: null } }, reopenUpdate(at));
    }
  } catch (e) {
    logger.warn({ err: e, ticket_id }, "Tracking ticket reopen failed (non-fatal)");
  }
};
