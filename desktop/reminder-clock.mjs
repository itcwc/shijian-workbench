// The web scheduler and the Windows main process must agree on minute boundaries.
export const MINUTE_MS = 60_000

export function validReminder(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return false
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  return typeof rule.enabled === 'boolean' &&
    typeof rule.start === 'string' && time.test(rule.start) &&
    typeof rule.end === 'string' && time.test(rule.end) && rule.start !== rule.end &&
    Number.isInteger(rule.intervalMinutes) && rule.intervalMinutes >= 1 && rule.intervalMinutes <= 1440
}

function timeOnDate(date, time) {
  const [hours, minutes] = time.split(':').map(Number)
  const result = new Date(date)
  result.setHours(hours, minutes, 0, 0)
  return result
}

// The end minute is inclusive. After sleep, consider only the most recent slot.
export function latestReminderTime(rule, now) {
  if (!rule.enabled) return
  const start = timeOnDate(now, rule.start)
  if (now < start) start.setDate(start.getDate() - 1)
  const end = timeOnDate(start, rule.end)
  if (rule.end < rule.start) end.setDate(end.getDate() + 1)
  if (now.getTime() >= end.getTime() + MINUTE_MS) return

  const interval = rule.intervalMinutes * MINUTE_MS
  return start.getTime() + Math.floor((now.getTime() - start.getTime()) / interval) * interval
}
