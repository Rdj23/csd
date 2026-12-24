/**
 * The full leaderboard is limited to admins and scoped API keys, and the
 * my-stats routes to the caller's own email. These tests go through the real
 * routes, so removing a guard from routes/gamification.js fails them. Only the
 * database reads are stubbed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createTestApp, getAdminToken, getAuthToken, getNonCTToken } from "./helpers.js";
import { AnalyticsTicket, ApiKey } from "../models/index.js";
import { ADMIN_EMAILS, hashApiKey } from "../middleware/security/index.js";
import { EMAIL_TO_NAME_MAP } from "../config/constants.js";

const app = createTestApp();
const BOARD = "/api/gamification?quarter=Q4_26";
const RAW_KEY = "test-raw-key";
const [engineer, colleague] = Object.keys(EMAIL_TO_NAME_MAP).filter((e) => !ADMIN_EMAILS.includes(e));

const asUser = (path, token) => request(app).get(path).set("Authorization", `Bearer ${token}`);
const asKey = (scopes, path = BOARD) => {
  vi.spyOn(ApiKey, "findOne").mockReturnValue({
    lean: () => Promise.resolve({ key_hash: hashApiKey(RAW_KEY), project_name: "test", scopes, is_active: true }),
  });
  return request(app).get(path).set("X-API-Key", RAW_KEY);
};

let aggregate, find, count;
beforeEach(() => {
  // Awaited directly by my-week, via allowDiskUse everywhere else.
  aggregate = vi.spyOn(AnalyticsTicket, "aggregate")
    .mockImplementation(() => Object.assign(Promise.resolve([]), { allowDiskUse: () => Promise.resolve([]) }));
  find = vi.spyOn(AnalyticsTicket, "find").mockReturnValue({ sort: () => ({ lean: () => Promise.resolve([]) }) });
  count = vi.spyOn(AnalyticsTicket, "countDocuments").mockResolvedValue(0);
  vi.spyOn(ApiKey, "updateOne").mockResolvedValue({});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/gamification access", () => {
  it("allows an admin", async () => {
    const res = await asUser(BOARD, getAdminToken());
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ L1: [], L2: [] });
  });

  it("refuses an engineer without reading any tickets", async () => {
    const res = await asUser(BOARD, getAuthToken(engineer));
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Admin/);
    expect(res.body.data).toBeUndefined();
    expect(aggregate).not.toHaveBeenCalled();
  });

  it("refuses a CleverTap employee outside the roster", async () => {
    expect((await asUser(BOARD, getAuthToken("normaluser@clevertap.com"))).status).toBe(403);
  });

  it("refuses anonymous and non-CleverTap callers", async () => {
    expect((await request(app).get(BOARD)).status).toBe(401);
    expect((await asUser(BOARD, getNonCTToken())).status).toBe(403);
  });

  it.each(["read:gamification", "read:all"])("allows an API key with %s", async (scope) => {
    expect((await asKey([scope])).status).toBe(200);
  });

  it("refuses an API key without the gamification scope", async () => {
    const res = await asKey(["read:analytics"]);
    expect(res.status).toBe(403);
    expect(aggregate).not.toHaveBeenCalled();
  });
});

describe.each(["my-stats", "my-stats/tickets", "my-week"])("GET /api/gamification/%s access", (route) => {
  const statsOf = (email) => `/api/gamification/${route}?quarter=Q4_26&email=${encodeURIComponent(email)}`;
  const nameIn = (res) => res.body.owner ?? res.body.userData?.name;

  it("lets an engineer read their own data, whatever the email's case", async () => {
    for (const email of [engineer, engineer.toUpperCase()]) {
      const res = await asUser(statsOf(email), getAuthToken(engineer));
      expect(res.status).toBe(200);
      expect(nameIn(res)).toBe(EMAIL_TO_NAME_MAP[engineer]);
    }
  });

  it.each([["another engineer", engineer], ["someone outside the roster", "normaluser@clevertap.com"]])(
    "refuses %s without reading any tickets", async (_who, caller) => {
      const res = await asUser(statsOf(colleague), getAuthToken(caller));
      expect(res.status).toBe(403);
      expect(nameIn(res)).toBeUndefined();
      for (const read of [aggregate, find, count]) expect(read).not.toHaveBeenCalled();
    });

  it("lets an admin read anyone's data", async () => {
    const res = await asUser(statsOf(colleague), getAdminToken());
    expect(res.status).toBe(200);
    expect(nameIn(res)).toBe(EMAIL_TO_NAME_MAP[colleague]);
  });

  it("lets a scoped API key read anyone's data, and refuses an unscoped one", async () => {
    expect((await asKey(["read:gamification"], statsOf(colleague))).status).toBe(200);
    expect((await asKey(["read:analytics"], statsOf(colleague))).status).toBe(403);
  });
});
