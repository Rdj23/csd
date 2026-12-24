import crypto from "crypto";
import axios from "axios";
import { AnalyticsTicket, ApiKey } from "../models/index.js";
import { DEVREV_API, HEADERS } from "../services/devrevApi.js";
import { sendSlackAlerts, findGSTMember, getSlackWebhookUrl } from "../services/slackService.js";
import { resolveOwnerName, GST_SLACK_MEMBER_IDS, BACKFILL_CUTOFF, istTodayYmd } from "../config/constants.js";
import { getEgressForDay } from "../lib/egressMeter.js";
import { getHistoricalSyncQueue, getAnalyticsQueue } from "../lib/queues.js";
import { syncHistoricalToDB } from "../services/sync/index.js";
import { reconcileActiveCounts } from "../services/reconcileService.js";
import { runCsmTamAlertSweep } from "../services/csmTamAlertService.js";
import { hashApiKey, VALID_SCOPES } from "../middleware/security/index.js";
import { ok, accepted, fail, badRequest, notFound, serverError } from "../utils/response.js";
import logger from "../config/logger.js";

export const syncNow = async (req, res) => {
  logger.info("Manual sync triggered");
  try {
    // Try BullMQ, fall back to direct execution
    const queue = getHistoricalSyncQueue();
    if (queue) {
      try {
        const job = await queue.add("delta-sync", {}, { jobId: `manual-sync-${Date.now()}` });
        return accepted(res, {
          message: "Historical sync job dispatched.",
          jobId: job.id,
        });
      } catch (qErr) {
        logger.warn({ err: qErr }, "BullMQ dispatch failed, running directly");
      }
    }
    // Direct fallback
    await syncHistoricalToDB(false);
    const count = await AnalyticsTicket.countDocuments();
    ok(res, { message: `Sync completed directly. ${count} tickets in DB.` });
  } catch (e) {
    serverError(res, e.message);
  }
};

/**
 * GET /api/admin/egress — outbound bandwidth per IST day, per upstream host.
 *
 * This is the "did bandwidth regress?" check. Render only shows a cumulative
 * workspace total, which can't tell you WHICH upstream grew or WHEN — the
 * 2026-08-09 spike (phase-2 solved scan, ~7.3 GB) was invisible until billing.
 * Per-host daily buckets make a regression obvious within a day.
 */
export const getEgress = async (req, res) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 10);
    const results = [];
    for (let i = 0; i < days; i++) {
      // Walk back i IST days. Date.UTC normalises month/year rollover.
      const [y, m, d] = istTodayYmd().split("-").map(Number);
      const day = new Date(Date.UTC(y, m - 1, d - i));
      const ymd = `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
      const entry = await getEgressForDay(ymd);
      if (entry) results.push(entry);
    }
    const totalMB = results.reduce((a, r) => a + r.totalMB, 0);
    ok(res, {
      days: results,
      totalMB: Number(totalMB.toFixed(2)),
      // At $0.15/GB this is the actual money the window represents.
      estimatedCostUSD: Number(((totalMB / 1024) * 0.15).toFixed(3)),
      note: "Outbound only (service-initiated). Excludes HTTP responses served to browsers.",
    });
  } catch (e) {
    logger.error({ err: e }, "Egress read error");
    serverError(res, e.message);
  }
};

export const getSyncStatus = async (req, res) => {
  try {
    const count = await AnalyticsTicket.countDocuments();
    const latest = await AnalyticsTicket.findOne().sort({ closed_date: -1 });
    const oldest = await AnalyticsTicket.findOne().sort({ closed_date: 1 });

    const latestDate = latest?.closed_date;
    const isStale = latestDate
      ? Date.now() - new Date(latestDate).getTime() > 2 * 24 * 60 * 60 * 1000
      : true;

    ok(res, {
      totalTickets: count,
      latestClosedDate: latestDate,
      oldestClosedDate: oldest?.closed_date,
      isStale,
      message: isStale
        ? "⚠️ Data may be stale. Consider running manual sync."
        : "✅ Data is up to date",
    });
  } catch (e) {
    serverError(res, e.message);
  }
};

export const backfill = async (req, res) => {
  try {
    const queue = getHistoricalSyncQueue();
    if (queue) {
      try {
        const job = await queue.add("full-sync", { fullSync: true }, { jobId: `backfill-${Date.now()}` });
        return accepted(res, { message: "Full backfill job dispatched.", jobId: job.id });
      } catch (qErr) {
        logger.warn({ err: qErr }, "BullMQ dispatch failed, running directly");
      }
    }
    // Direct fallback
    syncHistoricalToDB(true);
    ok(res, { message: "Full backfill started directly." });
  } catch (e) {
    serverError(res, e.message);
  }
};

/**
 * On-demand run of the daily count reconciliation: per-GST-member
 * open/pending/on-hold counts straight from DevRev (state-filtered, no date
 * window) compared against the dashboard's tickets:active cache. Pass
 * ?heal=false to skip the auto resync, ?slack=true to also send the alert.
 * Runs inline (~20 DevRev pages, well under HTTP timeout).
 */
export const reconcileCounts = async (req, res) => {
  try {
    const report = await reconcileActiveCounts({
      autoHeal: req.query.heal !== "false",
      notifySlack: req.query.slack === "true",
    });
    ok(res, report);
  } catch (e) {
    serverError(res, e.message);
  }
};

export const getJobStatus = async (req, res) => {
  const { jobId } = req.params;
  const { queue: queueName } = req.query;
  try {
    const queueMap = {
      "historical-sync": getHistoricalSyncQueue,
      analytics: getAnalyticsQueue,
    };
    const getQueue = queueMap[queueName];
    if (!getQueue) {
      return badRequest(res, `Unknown queue: ${queueName}`);
    }
    const q = getQueue();
    if (!q) {
      return fail(res, 503, "Queue not available");
    }
    const job = await q.getJob(jobId);
    if (!job) {
      return notFound(res, "Job not found");
    }
    const state = await job.getState();
    ok(res, {
      jobId: job.id,
      state,
      progress: job.progress,
      data: job.data,
      returnvalue: job.returnvalue,
      failedReason: job.failedReason,
      timestamp: job.timestamp,
      finishedOn: job.finishedOn,
    });
  } catch (e) {
    serverError(res, e.message);
  }
};

export const verifyGSTNames = async (req, res) => {
  try {
    const configuredGSTMembers = Object.keys(GST_SLACK_MEMBER_IDS);

    const understandingGapTickets = await AnalyticsTicket.find({
      noc_rca: { $regex: /understanding gap/i }
    }).select({ noc_reported_by: 1, ticket_id: 1, closed_date: 1 }).lean();

    const uniqueReporters = [...new Set(understandingGapTickets.map(t => t.noc_reported_by).filter(Boolean))];

    const matched = uniqueReporters.filter(name => findGSTMember(name));
    const notMatched = uniqueReporters.filter(name => !findGSTMember(name));

    const unmatchedWithCounts = notMatched.map(name => {
      const tickets = understandingGapTickets.filter(t => t.noc_reported_by === name);
      return {
        name,
        ticketCount: tickets.length,
        sampleTickets: tickets.slice(0, 3).map(t => t.ticket_id)
      };
    }).sort((a, b) => b.ticketCount - a.ticketCount);

    const gstWithNoTickets = configuredGSTMembers.filter(name => !uniqueReporters.includes(name));

    ok(res, {
      summary: {
        totalConfiguredGST: configuredGSTMembers.length,
        totalUniqueReporters: uniqueReporters.length,
        matchedReporters: matched.length,
        unmatchedReporters: notMatched.length,
        potentialMissedAlerts: unmatchedWithCounts.reduce((sum, r) => sum + r.ticketCount, 0)
      },
      configuredGSTMembers: configuredGSTMembers.sort(),
      matchedReporters: matched.sort(),
      unmatchedReporters: unmatchedWithCounts,
      gstMembersWithNoTickets: gstWithNoTickets.sort(),
      note: "Unmatched reporters will NOT trigger Slack alerts. Add them to GST_SLACK_MEMBER_IDS if they should."
    });
  } catch (err) {
    logger.error({ err }, "Error verifying GST names");
    serverError(res, err.message);
  }
};

export const getPendingAlerts = async (req, res) => {
  try {
    const pendingTickets = await AnalyticsTicket.find({
      closed_date: { $gte: BACKFILL_CUTOFF },
      noc_rca: { $regex: /understanding gap - cs/i },
      slack_alerted_at: null
    }).select({
      ticket_id: 1, title: 1, closed_date: 1, noc_rca: 1,
      noc_reported_by: 1, noc_jira_key: 1, account_name: 1
    }).sort({ closed_date: -1 }).lean();

    const alertedTickets = await AnalyticsTicket.find({
      closed_date: { $gte: BACKFILL_CUTOFF },
      noc_rca: { $regex: /understanding gap - cs/i },
      slack_alerted_at: { $ne: null }
    }).select({
      ticket_id: 1, closed_date: 1, slack_alerted_at: 1, noc_reported_by: 1
    }).sort({ slack_alerted_at: -1 }).lean();

    const pendingWithGST = pendingTickets.filter(t => findGSTMember(t.noc_reported_by));
    const pendingNonGST = pendingTickets.filter(t => !findGSTMember(t.noc_reported_by));

    ok(res, {
      summary: {
        pendingAlerts: pendingWithGST.length,
        pendingNonGST: pendingNonGST.length,
        alreadyAlerted: alertedTickets.length,
        slackWebhookConfigured: !!getSlackWebhookUrl()
      },
      pendingTickets: pendingWithGST.map(t => ({ ...t, isGSTReporter: true, willAlert: true })),
      pendingNonGST: pendingNonGST.map(t => ({ ...t, isGSTReporter: false, willAlert: false, reason: "Reporter not in GST team" })),
      alreadyAlerted: alertedTickets
    });
  } catch (err) {
    logger.error({ err }, "Error fetching pending alerts");
    serverError(res, err.message);
  }
};

export const sendPendingAlerts = async (req, res) => {
  try {
    const pendingTickets = await AnalyticsTicket.find({
      closed_date: { $gte: BACKFILL_CUTOFF },
      noc_rca: { $regex: /understanding gap - cs/i },
      slack_alerted_at: null,
    }).lean();

    const eligible = pendingTickets.filter(t => findGSTMember(t.noc_reported_by));

    if (eligible.length === 0) {
      return ok(res, { message: "No pending alerts to send", sent: 0 });
    }

    const alertPayload = eligible.map(t => ({
      ticket_id: t.ticket_id,
      noc_jira_key: t.noc_jira_key,
      noc_rca: t.noc_rca,
      noc_reported_by: t.noc_reported_by,
      noc_assignee: t.noc_assignee,
      noc_confirmation_by: t.noc_confirmation_by || null,
      account_name: t.account_name || "Unknown",
    }));

    const sentCount = await sendSlackAlerts(alertPayload) || 0;

    ok(res, {
      message: `Sent ${sentCount} Slack alerts (${eligible.length - sentCount} skipped as already alerted)`,
      sent: sentCount,
      skipped: eligible.length - sentCount,
      tickets: eligible.map(t => t.ticket_id),
    });
  } catch (err) {
    logger.error({ err }, "Error sending pending alerts");
    serverError(res, err.message);
  }
};

export const testSlack = async (req, res) => {
  const SLACK_WEBHOOK_URL = getSlackWebhookUrl();
  if (!SLACK_WEBHOOK_URL) {
    return badRequest(res, "SLACK_WEBHOOK_URL not configured in environment variables");
  }

  try {
    const payload = {
      text: `✅ *Slack Webhook Test*\n\nThis is a test message from the Support Dashboard.\nTimestamp: ${new Date().toISOString()}\n\nIf you see this, your webhook is working correctly!`
    };

    await axios.post(SLACK_WEBHOOK_URL, payload);
    logger.info("Test Slack message sent");

    ok(res, {
      message: "Test message sent to Slack! Check your channel.",
      webhookConfigured: true
    });
  } catch (err) {
    logger.error({ err }, "Slack test failed");
    serverError(res, err.message);
  }
};

export const syncSingleTicket = async (req, res) => {
  // force: send even when the reporter is not on the GST list (manual resend).
  // rca: with force, replaces DevRev's RCA in the alert when it disagrees with Jira.
  const { ticketId, force, rca } = req.body;
  if (!ticketId) {
    return badRequest(res, "ticketId required");
  }

  try {
    logger.info({ ticketId }, "Single ticket sync");

    const ticketRes = await axios.post(
      `${DEVREV_API}/works.get`,
      { id: ticketId },
      { headers: HEADERS }
    );
    const t = ticketRes.data.work;
    if (!t) {
      return notFound(res, "Ticket not found");
    }

    const stage = t.stage?.name?.toLowerCase() || "";
    const isSolved = stage.includes("solved") || stage.includes("closed") || stage.includes("resolved");

    const ownerRaw = t.owned_by?.[0]?.display_name || "";
    const owner = resolveOwnerName(ownerRaw);

    let isNoc = false, nocIssueId = null, nocJiraKey = null, nocRca = null, nocReportedBy = null, nocAssignee = null;
    const NOC_CHECK_DATE = new Date("2026-01-01");
    const closedDate = t.actual_close_date ? new Date(t.actual_close_date) : null;

    if (closedDate && closedDate >= NOC_CHECK_DATE) {
      try {
        const linksRes = await axios.post(
          `${DEVREV_API}/links.list`,
          { object: t.id, object_types: ["issue"], limit: 10 },
          { headers: HEADERS }
        );
        for (const link of linksRes.data.links || []) {
          const issueId = link.target?.display_id || link.source?.display_id;
          if (!issueId || !issueId.startsWith("ISS-")) continue;

          const issRes = await axios.post(
            `${DEVREV_API}/works.get`,
            { id: issueId },
            { headers: HEADERS }
          );
          const issue = issRes.data.work;
          if (issue?.custom_fields?.ctype__issuetype === "PSN Task") {
            isNoc = true;
            nocIssueId = issue.display_id;
            nocJiraKey = issue.custom_fields?.ctype__key || null;
            nocRca = issue.custom_fields?.ctype__customfield_10169 || null;
            nocReportedBy = issue.reported_by?.[0]?.display_name || null;
            nocAssignee = issue.owned_by?.[0]?.display_name || null;
            break;
          }
        }
      } catch (e) {
        logger.info({ err: e }, "NOC detection error");
      }
    }

    const existingTicket = await AnalyticsTicket.findOne({ ticket_id: t.display_id });
    const alreadyAlerted = existingTicket?.slack_alerted_at != null;
    const closedAfterBackfillCutoff = closedDate && closedDate >= BACKFILL_CUTOFF;
    const isReporterGST = nocReportedBy && findGSTMember(nocReportedBy);
    const rcaOverridden = force === true && isNoc && Boolean(rca);
    const alertRca = rcaOverridden ? rca : nocRca;
    const hasUnderstandingGapCS = alertRca && alertRca.toLowerCase().includes("understanding gap - cs");

    const alertConditions = {
      isSolved, isNoc, hasUnderstandingGapCS,
      isReporterGST: !!isReporterGST,
      notAlreadyAlerted: !alreadyAlerted,
      closedAfterBackfillCutoff,
      nocReportedBy, nocRca, rcaOverridden,
    };

    await AnalyticsTicket.updateOne(
      { ticket_id: t.display_id },
      {
        $set: {
          ticket_id: t.display_id,
          display_id: t.display_id,
          title: t.title,
          created_date: new Date(t.created_date),
          closed_date: closedDate,
          owner,
          region: t.custom_fields?.tnt__region_salesforce || "Unknown",
          priority: t.priority,
          is_noc: isNoc,
          noc_issue_id: nocIssueId,
          noc_jira_key: nocJiraKey,
          noc_rca: nocRca,
          noc_reported_by: nocReportedBy,
          noc_assignee: nocAssignee,
          account_name: t.custom_fields?.tnt__instance_account_name || t.account?.display_name || "Unknown",
        },
      },
      { upsert: true }
    );

    // Sent after the upsert so slack_alerted_at has a row to be saved on.
    const shouldAlert = isSolved && hasUnderstandingGapCS && (isReporterGST || force === true) && !alreadyAlerted && closedAfterBackfillCutoff;

    let slackSent = false;
    if (shouldAlert) {
      const existingDoc = await AnalyticsTicket.findOne({ ticket_id: t.display_id });
      const sentCount = await sendSlackAlerts([{
        ticket_id: t.display_id,
        noc_jira_key: nocJiraKey,
        noc_rca: alertRca,
        noc_reported_by: nocReportedBy,
        noc_assignee: nocAssignee,
        noc_confirmation_by: existingDoc?.noc_confirmation_by || null,
        account_name: t.custom_fields?.tnt__instance_account_name || t.account?.display_name || "Unknown",
      }]);
      slackSent = sentCount === 1;
    }

    ok(res, {
      ticketId: t.display_id,
      stage: t.stage?.name,
      alertConditions,
      shouldAlert,
      slackSent,
      message: slackSent ? "✅ Slack alert sent!" : shouldAlert ? "Alert conditions met but send failed" : "Alert conditions not met",
    });
  } catch (e) {
    logger.error({ err: e }, "Single ticket sync error");
    serverError(res, e.message);
  }
};

export const cleanupOldTickets = async (req, res) => {
  try {
    const cutoff = new Date("2026-01-01");
    const result = await AnalyticsTicket.deleteMany({
      closed_date: { $lt: cutoff },
    });
    logger.info({ deleted: result.deletedCount }, "Cleaned up old tickets");
    const remaining = await AnalyticsTicket.countDocuments();
    ok(res, {
      deleted: result.deletedCount,
      remaining,
      message: `Deleted ${result.deletedCount} old tickets. ${remaining} tickets remaining.`,
    });
  } catch (e) {
    serverError(res, e.message);
  }
};

// --- API KEY MANAGEMENT ---

export const createApiKey = async (req, res) => {
  try {
    const { project_name, scopes = ["read:all"], expires_in_days } = req.body;

    if (!project_name || typeof project_name !== "string" || project_name.trim().length < 2) {
      return badRequest(res, "project_name is required (min 2 characters)");
    }

    // Validate scopes
    const invalidScopes = scopes.filter(s => !VALID_SCOPES.includes(s));
    if (invalidScopes.length > 0) {
      return badRequest(res, `Invalid scopes: ${invalidScopes.join(", ")}. Valid: ${VALID_SCOPES.join(", ")}`);
    }

    // Enforce max 10 active keys per project
    const MAX_KEYS_PER_PROJECT = 10;
    const activeCount = await ApiKey.countDocuments({ project_name: project_name.trim(), is_active: true });
    if (activeCount >= MAX_KEYS_PER_PROJECT) {
      return badRequest(res, `Maximum ${MAX_KEYS_PER_PROJECT} active API keys per project. Revoke unused keys first.`);
    }

    // Generate key: csd_live_ + 48 random hex chars
    const rawKey = `csd_live_${crypto.randomBytes(24).toString("hex")}`;
    const keyHash = hashApiKey(rawKey);
    const prefix = rawKey.slice(0, 12);

    const expiresAt = expires_in_days
      ? new Date(Date.now() + expires_in_days * 24 * 60 * 60 * 1000)
      : null;

    await ApiKey.create({
      key_hash: keyHash,
      prefix,
      project_name: project_name.trim(),
      created_by: req.user.email,
      scopes,
      expires_at: expiresAt,
    });

    logger.info({ project: project_name, createdBy: req.user.email, scopes }, "API key created");

    ok(res, {
      message: "API key created. Copy it now — it will NOT be shown again.",
      api_key: rawKey,
      prefix,
      project_name: project_name.trim(),
      scopes,
      expires_at: expiresAt?.toISOString() || "never",
    });
  } catch (e) {
    if (e.code === 11000) {
      return badRequest(res, "Duplicate key generated. Please try again.");
    }
    logger.error({ err: e }, "Create API key error");
    serverError(res, e.message);
  }
};

export const listApiKeys = async (req, res) => {
  try {
    const keys = await ApiKey.find({}, {
      key_hash: 0, // Never expose the hash
    }).sort({ createdAt: -1 }).lean();

    ok(res, {
      total: keys.length,
      keys: keys.map(k => ({
        id: k._id,
        prefix: k.prefix,
        project_name: k.project_name,
        created_by: k.created_by,
        scopes: k.scopes,
        is_active: k.is_active,
        last_used_at: k.last_used_at,
        expires_at: k.expires_at,
        created_at: k.createdAt,
      })),
    });
  } catch (e) {
    logger.error({ err: e }, "List API keys error");
    serverError(res, e.message);
  }
};

export const revokeApiKey = async (req, res) => {
  try {
    const { id } = req.params;

    const key = await ApiKey.findByIdAndUpdate(
      id,
      { $set: { is_active: false } },
      { new: true },
    );

    if (!key) {
      return notFound(res, "API key not found");
    }

    logger.info({ project: key.project_name, revokedBy: req.user.email }, "API key revoked");

    ok(res, {
      message: `API key for '${key.project_name}' has been revoked.`,
      prefix: key.prefix,
      project_name: key.project_name,
      is_active: false,
    });
  } catch (e) {
    logger.error({ err: e }, "Revoke API key error");
    serverError(res, e.message);
  }
};

/**
 * POST /api/admin/csm-tam-alerts — manual trigger for the CSM/TAM
 * stale-ticket DM sweep (the Mon–Fri 11:00 IST cron runs the same function).
 *
 * Runs INLINE (not via the queue) on purpose: this endpoint exists so Rohan
 * can test the feature himself, and testing needs the rendered messages and
 * counts back in the response, synchronously.
 *
 * Body:
 *   { dryRun: true }              → render everything, send nothing, return messages
 *   { testEmail: "me@..." }       → send every DM to this address instead
 *   { only: "Avinash Kalani" }    → scope to one recipient (email or name);
 *                                   composes with dryRun/testEmail
 *   { force: true }               → bypass the per-day dedup marker (re-send
 *                                   to someone already messaged today)
 *   {}                            → real run (per-day dedup still applies)
 */
export const runCsmTamAlerts = async (req, res) => {
  try {
    const { dryRun = false, testEmail = null, only = null, force = false } = req.body || {};
    if (testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
      return badRequest(res, "testEmail must be a valid email address");
    }
    const result = await runCsmTamAlertSweep({ dryRun: !!dryRun, testEmail, only, force: !!force });
    ok(res, result);
  } catch (e) {
    logger.error({ err: e }, "CSM/TAM alert run error");
    serverError(res, e.message);
  }
};
