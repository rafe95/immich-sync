/** Pure helpers for the Settings screen; limits mirror the backend (backend settings.ts). */

export const MIN_RETENTION_DAYS = 1;
export const MAX_RETENTION_DAYS = 3650;

/** Parses the retention field; returns the whole number of days or an error message. */
export function parseRetentionDays(text: string): { days: number } | { error: string } {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return { error: "Enter a whole number of days." };
  const days = Number(t);
  if (days < MIN_RETENTION_DAYS || days > MAX_RETENTION_DAYS) {
    return { error: `Retention must be from ${MIN_RETENTION_DAYS} to ${MAX_RETENTION_DAYS} days.` };
  }
  return { days };
}
