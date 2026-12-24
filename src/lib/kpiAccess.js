/**
 * Who sees the "KPI View" button in Gamification.
 *
 * This only hides the button. The backend enforces the same list
 * (KPI_VIEW_EMAILS in backend/middleware/security/identity.js), and
 * backend/tests/kpiAccess.test.js fails if the two ever differ.
 */
export const KPI_VIEW_EMAILS = [
  "rohan.jadhav@clevertap.com",
  "anmol.sawhney@clevertap.com",
  "mashnu@clevertap.com",
  "harshavardhan@clevertap.com",
];

export const canSeeKpiView = (user) =>
  KPI_VIEW_EMAILS.includes(user?.email?.toLowerCase());
