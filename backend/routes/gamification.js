import { Router } from "express";
import { getGamification, getMyStats, getMyTickets, getMyWeekStats } from "../controllers/gamificationController.js";
import { getKpiBoard } from "../controllers/kpiController.js";
import { requireAdmin, requireKpiViewer } from "../middleware/security/index.js";
import { validate } from "../middleware/validate.js";
import { gamificationSchema, myStatsSchema } from "../validations/gamificationSchemas.js";

const router = Router();

// People must be admins to read the full board. API keys pass: checkApiKeyScope
// has already required read:gamification (or read:all), and the MCP server's
// leaderboard tool depends on it. requireAdmin alone would refuse every key.
const requireBoardAccess = (req, res, next) =>
  req.user?.isApiKey ? next() : requireAdmin(req, res, next);

// My Stats takes the engineer from ?email=, so it must be the caller's own.
// Anyone who may read the full board (above) may also look up one person.
// Runs after validate, which guarantees email is a single valid string.
const requireOwnEmail = (req, res, next) =>
  req.user?.email?.toLowerCase() === req.query.email.toLowerCase()
    ? next()
    : requireBoardAccess(req, res, next);

router.get("/gamification", requireBoardAccess, validate(gamificationSchema), getGamification);
// Trial KPI scoring, limited to four named people. Separate from the board above.
router.get("/gamification/kpi", requireKpiViewer, validate(gamificationSchema), getKpiBoard);
router.get("/gamification/my-stats/tickets", validate(myStatsSchema), requireOwnEmail, getMyTickets);
router.get("/gamification/my-stats", validate(myStatsSchema), requireOwnEmail, getMyStats);
// "This Week" header chip. Reuses myStatsSchema — it requires exactly what
// this needs (a valid email) and leaves the date params optional.
router.get("/gamification/my-week", validate(myStatsSchema), requireOwnEmail, getMyWeekStats);

export default router;
