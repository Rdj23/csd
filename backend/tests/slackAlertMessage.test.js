/**
 * Who gets tagged in the Understanding Gap alert. Slack and Mongo are stubbed.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import axios from "axios";

// The webhook URL is read when slackService is first imported.
vi.hoisted(() => { process.env.SLACK_WEBHOOK_URL = "http://slack.test/hook"; });

import { sendSlackAlerts } from "../services/slackService.js";
import { AnalyticsTicket } from "../models/index.js";
import { GST_SLACK_MEMBER_IDS } from "../config/constants.js";

afterEach(() => vi.restoreAllMocks());

const messageFor = async (fields) => {
  const post = vi.spyOn(axios, "post").mockResolvedValue({});
  vi.spyOn(AnalyticsTicket, "findOne").mockResolvedValue(null);
  vi.spyOn(AnalyticsTicket, "updateOne").mockResolvedValue({});
  await sendSlackAlerts([{ ticket_id: "TKT-1", ...fields }]);
  return post.mock.calls[0][1].text;
};

describe("alert mentions", () => {
  it("tags a listed assignee and reporter", async () => {
    const text = await messageFor({ noc_reported_by: "Adish", noc_assignee: "Nikita" });
    expect(text).toContain(`Reported By: ${GST_SLACK_MEMBER_IDS["Adish Gaikwad"]}`);
    expect(text).toContain(`Task Assignee: ${GST_SLACK_MEMBER_IDS["Nikita Narwani"]}`);
  });

  it("keeps the plain name of someone not listed", async () => {
    const text = await messageFor({ noc_assignee: "jitendra" });
    expect(text).toContain("Task Assignee: jitendra");
  });
});
