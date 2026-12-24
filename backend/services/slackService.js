import axios from "axios";
import { AnalyticsTicket } from "../models/index.js";
import { GST_SLACK_MEMBER_IDS } from "../config/constants.js";
import logger from "../config/logger.js";

const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

// Precomputed first-name → Slack ID lookup for O(1) access.
// Built once at module load from the full GST_SLACK_MEMBER_IDS map.
// This avoids O(n) linear scan on every findGSTMember call.
const FIRST_NAME_TO_SLACK_ID = new Map();
for (const [fullName, slackId] of Object.entries(GST_SLACK_MEMBER_IDS)) {
  const firstName = fullName.toLowerCase().split(" ")[0];
  if (!FIRST_NAME_TO_SLACK_ID.has(firstName)) {
    FIRST_NAME_TO_SLACK_ID.set(firstName, slackId);
  }
}

// Lookup GST member by full name (O(1) direct lookup) or first name (O(1) Map lookup)
export const findGSTMember = (name) => {
  if (!name) return null;
  if (GST_SLACK_MEMBER_IDS[name]) return GST_SLACK_MEMBER_IDS[name];
  return FIRST_NAME_TO_SLACK_ID.get(name.toLowerCase()) || null;
};

/**
 * Send Slack alert for Understanding Gap - CS NOC tickets
 * @param {Array} tickets - Array of ticket objects to alert
 */
export const sendSlackAlerts = async (tickets) => {
  if (!SLACK_WEBHOOK_URL || tickets.length === 0) return;

  let sentCount = 0;

  for (const ticket of tickets) {
    // Double-check: skip if already alerted (prevents duplicates from concurrent runs)
    const existing = await AnalyticsTicket.findOne({ ticket_id: ticket.ticket_id, slack_alerted_at: { $ne: null } });
    if (existing) {
      logger.info({ ticketId: ticket.ticket_id }, "Skipping ticket - already alerted");
      continue;
    }

    const reporterMention = findGSTMember(ticket.noc_reported_by) || ticket.noc_reported_by || "Unknown";
    const confirmationMention = findGSTMember(ticket.noc_confirmation_by) || ticket.noc_confirmation_by || "N/A";
    const assigneeMention = findGSTMember(ticket.noc_assignee) || ticket.noc_assignee || "Unassigned";
    const ticketLink = `<https://app.devrev.ai/clevertapsupport/works/${ticket.ticket_id}|${ticket.ticket_id}>`;

    const payload = {
      text:
        `<!here> 🚨 The below NOC task was incorrectly created:\n\n` +
        `• Jira Ticket: https://wizrocket.atlassian.net/browse/${ticket.noc_jira_key}\n` +
        `• DevRev Ticket: ${ticketLink}\n` +
        `• Account: ${ticket.account_name}\n` +
        `• RCA: ${ticket.noc_rca}\n` +
        `• Reported By: ${reporterMention}\n` +
        `• Confirmed By: ${confirmationMention}\n` +
        `• Task Assignee: ${assigneeMention}`,
    };

    try {
      await axios.post(SLACK_WEBHOOK_URL, payload);
      // Mark as alerted IMMEDIATELY after successful send
      await AnalyticsTicket.updateOne(
        { ticket_id: ticket.ticket_id },
        { $set: { slack_alerted_at: new Date() } }
      );
      sentCount++;
      logger.info({ ticketId: ticket.ticket_id }, "Slack alert sent and marked");
    } catch (err) {
      logger.error({ err, ticketId: ticket.ticket_id }, "Slack alert failed");
    }
  }

  if (sentCount > 0) {
    logger.info({ sentCount }, "Total Slack alerts sent");
  }
  return sentCount;
};

export const getSlackWebhookUrl = () => SLACK_WEBHOOK_URL;
