export interface DailyReminder {
  enabled: boolean
  start: string
  end: string
  intervalMinutes: number
}

export const MINUTE_MS: number
export function validReminder(value: unknown): value is DailyReminder
export function latestReminderTime(rule: DailyReminder, now: Date): number | undefined
