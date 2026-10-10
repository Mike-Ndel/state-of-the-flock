/**
 * Mirrors DashboardService.mostRecentSunday() on the API — kept in sync
 * deliberately so the date the frontend requests a session for always
 * matches what the backend's own dashboard aggregation considers "this
 * Sunday".
 */
export function currentSundayIso(): string {
  const now = new Date();
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day;
  const sunday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff));
  return sunday.toISOString().slice(0, 10);
}
