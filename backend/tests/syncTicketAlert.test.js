/**
 * Manual resend through POST /api/admin/sync-ticket. DevRev, Mongo and Slack are stubbed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import axios from "axios";
import { createTestApp, getAdminToken } from "./helpers.js";
import { AnalyticsTicket } from "../models/index.js";
import { sendSlackAlerts } from "../services/slackService.js";

vi.mock("../services/slackService.js", async (importOriginal) => ({
  ...(await importOriginal()),
  sendSlackAlerts: vi.fn(async () => 1),
}));

const app = createTestApp();
const resend = (body) => request(app)
  .post("/api/admin/sync-ticket")
  .set("Authorization", `Bearer ${getAdminToken()}`)
  .send({ ticketId: "TKT-1", ...body });

let update;
beforeEach(() => {
  vi.spyOn(axios, "post").mockImplementation(async (url, body) => {
    if (url.endsWith("/links.list")) return { data: { links: [{ target: { display_id: "ISS-1" } }] } };
    if (body.id === "ISS-1") {
      return { data: { work: { display_id: "ISS-1", custom_fields: { ctype__issuetype: "PSN Task", ctype__customfield_10169: "Billing Changed" } } } };
    }
    return { data: { work: {
      id: "don:ticket/1", display_id: "TKT-1", stage: { name: "Resolved" },
      created_date: "2026-10-01T00:00:00Z", actual_close_date: "2026-10-02T00:00:00Z",
    } } };
  });
  vi.spyOn(AnalyticsTicket, "findOne").mockResolvedValue(null);
  update = vi.spyOn(AnalyticsTicket, "updateOne").mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(sendSlackAlerts).mockClear();
});

describe("sync-ticket RCA override", () => {
  it("sends the passed RCA on a forced resend and stores DevRev's", async () => {
    const res = await resend({ force: true, rca: "Understanding Gap - CS" });
    expect(res.body.slackSent).toBe(true);
    expect(sendSlackAlerts.mock.calls[0][0][0].noc_rca).toBe("Understanding Gap - CS");
    expect(update.mock.calls[0][1].$set.noc_rca).toBe("Billing Changed");
  });

  it("ignores the passed RCA without force", async () => {
    const res = await resend({ rca: "Understanding Gap - CS" });
    expect(res.body.slackSent).toBe(false);
    expect(sendSlackAlerts).not.toHaveBeenCalled();
  });

  it("does not resend an already alerted ticket", async () => {
    AnalyticsTicket.findOne.mockResolvedValue({ slack_alerted_at: new Date() });
    const res = await resend({ force: true, rca: "Understanding Gap - CS" });
    expect(res.body.slackSent).toBe(false);
    expect(sendSlackAlerts).not.toHaveBeenCalled();
  });
});
