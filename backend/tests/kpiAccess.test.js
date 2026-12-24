/**
 * The KPI view is limited to four named people. These tests go through the real
 * route, so removing the guard from routes/gamification.js fails them.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { createTestApp, getAuthToken, getNonCTToken } from "./helpers.js";
import { AnalyticsTicket, SyncMetadata, TicketReopen } from "../models/index.js";
import { KPI_VIEW_EMAILS, requireKpiViewer } from "../middleware/security/index.js";
import { KPI_VIEW_EMAILS as FRONTEND_EMAILS } from "../../src/lib/kpiAccess.js";

const app = createTestApp();
const get = (token, query = "quarter=Q4_26") => {
  const req = request(app).get(`/api/gamification/kpi?${query}`);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};
const lean = (value) => ({ lean: () => Promise.resolve(value) });

let find, distinct, marker;
beforeEach(() => {
  vi.restoreAllMocks();
  find = vi.spyOn(AnalyticsTicket, "find").mockReturnValue(lean([]));
  distinct = vi.spyOn(TicketReopen, "distinct").mockResolvedValue([]);
  marker = vi.spyOn(SyncMetadata, "findOne").mockReturnValue(lean({ value: { since: "2026-09-01T00:00:00+05:30" } }));
});

describe("who can open the KPI view", () => {
  it("is exactly the four people, in the backend and the frontend", () => {
    expect([...KPI_VIEW_EMAILS].sort()).toEqual([
      "anmol.sawhney@clevertap.com", "harshavardhan@clevertap.com", "mashnu@clevertap.com", "rohan.jadhav@clevertap.com",
    ]);
    expect([...FRONTEND_EMAILS].sort()).toEqual([...KPI_VIEW_EMAILS].sort());
  });

  it.each(KPI_VIEW_EMAILS)("allows %s", async (email) => {
    expect((await get(getAuthToken(email))).status).toBe(200);
  });

  it("ignores the case of the signed-in email", async () => {
    expect((await get(getAuthToken("Mashnu@clevertap.com"))).status).toBe(200);
  });

  it.each(["harsh.singh@clevertap.com", "adish@clevertap.com", "someone.else@clevertap.com"])(
    "refuses %s without reading any tickets", async (email) => {
      const res = await get(getAuthToken(email));
      expect(res.status).toBe(403);
      expect(res.body.data).toBeUndefined();
      expect(find).not.toHaveBeenCalled();
    });

  it("refuses anonymous and non-CleverTap callers", async () => {
    expect((await get()).status).toBe(401);
    expect((await get(getNonCTToken())).status).toBe(403);
  });

  it("refuses API keys, even one with the gamification scope", () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    requireKpiViewer({ path: "/x", user: { isApiKey: true, email: KPI_VIEW_EMAILS[0], scopes: ["read:gamification"] } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("KPI response", () => {
  const token = getAuthToken(KPI_VIEW_EMAILS[0]);

  it("carries the rules the UI labels read, and is not cacheable", async () => {
    const res = await get(token);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.body).toMatchObject({
      weights: { csat: 0.25, frr: 0.25, productivity: 0.5 },
      targets: { firstResponseHours: 2, resolutionHours: 8 },
      csatMinResponsePercent: 90,
      reopenTracking: { tracked: true },
      data: { L1: [], L2: [] },
    });
  });

  it("does not claim a reopen rate for quarters that began before tracking", async () => {
    const res = await get(token, "quarter=Q3_26");
    expect(res.body.reopenTracking.tracked).toBe(false);
    expect(distinct).not.toHaveBeenCalled();
  });

  it("does not claim a reopen rate until the backfill has run", async () => {
    marker.mockReturnValue(lean(null));
    expect((await get(token)).body.reopenTracking).toEqual({ tracked: false, since: null });
  });

  it("rejects a malformed date", async () => {
    expect((await get(token, "startDate=yesterday")).status).toBe(400);
  });
});
