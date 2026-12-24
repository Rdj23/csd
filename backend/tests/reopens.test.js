/** Recording solved → active transitions for the KPI view's reopen rate. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TicketReopen } from "../models/index.js";
import { recordReopens, trackReopenFromWebhook } from "../services/sync/reopens.js";

const at = new Date("2026-12-01T10:00:00Z");
const work = (state, over) => ({ display_id: "TKT-1", stage: { name: "x", state: { name: state } }, ...over });
let updateOne, bulkWrite;

beforeEach(() => {
  vi.restoreAllMocks();
  updateOne = vi.spyOn(TicketReopen, "updateOne").mockResolvedValue({});
  bulkWrite = vi.spyOn(TicketReopen, "bulkWrite").mockResolvedValue({});
});

const recorded = {
  $min: { first_reopened_at: at }, $max: { last_reopened_at: at }, $unset: { closed_seen_at: "" },
};

describe("trackReopenFromWebhook", () => {
  it("remembers a closed ticket", async () => {
    await trackReopenFromWebhook(work("closed"), at);
    expect(updateOne).toHaveBeenCalledWith({ ticket_id: "TKT-1" }, { $set: { closed_seen_at: at } }, { upsert: true });
  });

  it("records a reopen only for a ticket seen closed before, and never creates a row", async () => {
    await trackReopenFromWebhook(work("in_progress"), at);
    expect(updateOne).toHaveBeenCalledWith({ ticket_id: "TKT-1", closed_seen_at: { $ne: null } }, recorded);
  });

  it("falls back to the top-level state, then the stage name", async () => {
    await trackReopenFromWebhook({ display_id: "TKT-1", state: "closed" }, at);
    await trackReopenFromWebhook({ display_id: "TKT-1", stage: { name: "Resolved" } }, at);
    expect(updateOne.mock.calls.every(([, update]) => update.$set)).toBe(true);
  });

  it("ignores issues and payloads without a stage", async () => {
    await trackReopenFromWebhook(work("closed", { display_id: "ISS-1" }), at);
    await trackReopenFromWebhook({ display_id: "TKT-1" }, at);
    await trackReopenFromWebhook(undefined, at);
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("never throws, so webhooks keep working if Mongo is down", async () => {
    updateOne.mockRejectedValue(new Error("down"));
    await expect(trackReopenFromWebhook(work("closed"), at)).resolves.toBeUndefined();
  });
});

describe("recordReopens (sync)", () => {
  it("upserts one row per ticket", async () => {
    await recordReopens(["TKT-1", "TKT-2"], at);
    const [ops] = bulkWrite.mock.calls[0];
    expect(ops).toHaveLength(2);
    expect(ops[0].updateOne).toEqual({ filter: { ticket_id: "TKT-1" }, update: recorded, upsert: true });
  });

  it("does nothing for an empty list and never throws", async () => {
    await recordReopens([]);
    expect(bulkWrite).not.toHaveBeenCalled();
    bulkWrite.mockRejectedValue(new Error("down"));
    await expect(recordReopens(["TKT-1"])).resolves.toBeUndefined();
  });
});
