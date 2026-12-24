/**
 * backfillReopens.js — one-off load of past ticket reopens into TicketReopen,
 * so the Gamification KPI view can show a reopen rate for Q4 '26.
 *
 * The data comes from DevRev's ticket state history, which begins on
 * 1 Sep 2026. It was exported to scripts/data/reopenedTickets.js; the public
 * API has no equivalent, so this script does not call DevRev.
 *
 * It also writes the "reopen_tracking" marker. Until that exists the KPI view
 * shows the reopen rate as "not tracked" instead of a misleading 0%.
 *
 * DEPLOY FIRST, THEN RUN THIS, and soon: reopens between the export
 * (snapshotAt in the data file) and the deploy are in neither source.
 *
 * Safe to re-run. Usage (from backend/):
 *   node scripts/backfillReopens.js           # dry run: prints what it would write
 *   node scripts/backfillReopens.js --apply   # writes to MongoDB
 */
import "../config/env.js";
import process from "node:process";
import { connectMongoDB } from "../config/mongo.js";
import { SyncMetadata, TicketReopen } from "../models/index.js";
import { REOPEN_TRACKING_KEY } from "../services/sync/reopens.js";
import logger from "../config/logger.js";
import reopenData from "./data/reopenedTickets.js";

const run = async () => {
  const { trackedSince, snapshotAt, tickets } = reopenData;
  logger.info({ tickets: tickets.length, trackedSince, snapshotAt }, "[backfill-reopens] loaded");

  if (!process.argv.includes("--apply")) {
    logger.info("[backfill-reopens] dry run, nothing written. Re-run with --apply to write.");
    return;
  }

  await connectMongoDB();
  const result = await TicketReopen.bulkWrite(
    tickets.map(([ticket_id, first, last]) => ({
      updateOne: {
        filter: { ticket_id },
        update: {
          $min: { first_reopened_at: new Date(first) },
          $max: { last_reopened_at: new Date(last) },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  await SyncMetadata.updateOne(
    { key: REOPEN_TRACKING_KEY },
    { $set: { value: { since: trackedSince }, updated_at: new Date() } },
    { upsert: true },
  );
  logger.info({ inserted: result.upsertedCount, updated: result.modifiedCount }, "[backfill-reopens] complete");
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.fatal({ err }, "[backfill-reopens] failed");
    process.exit(1);
  });
