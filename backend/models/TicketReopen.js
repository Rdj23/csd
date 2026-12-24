/**
 * TicketReopen — remembers that a ticket was solved and then became active again.
 *
 * WHY A SEPARATE COLLECTION: AnalyticsTicket only holds CURRENTLY solved
 * tickets. When one is reopened its row is deleted (removeReopenedFromMongo),
 * and re-solving it inserts a fresh row, so the reopen leaves no trace there.
 *
 * One row per ticket, not per reopen: the reopen rate is "tickets reopened ÷
 * tickets resolved", and the webhook and the sync can both see the same reopen.
 *
 * Written by services/sync/reopens.js. Read by the Gamification KPI view.
 */

import mongoose from "mongoose";

const TicketReopenSchema = new mongoose.Schema(
  {
    ticket_id: { type: String, required: true, unique: true }, // "TKT-1234", joins AnalyticsTicket.ticket_id
    // No defaults below: "field absent" is what $min and the $ne: null filters
    // in services/sync/reopens.js rely on.
    //
    // closed_seen_at: last time a webhook showed this ticket closed. Removed once
    // it is active again, so later updates do not record the same reopen twice.
    closed_seen_at: Date,
    first_reopened_at: Date, // absent = seen closed, never seen reopened
    last_reopened_at: Date,
  },
  { versionKey: false },
);

export const TicketReopen = mongoose.model("TicketReopen", TicketReopenSchema);
