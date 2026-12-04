import { parseBool } from '@waha/helpers';

/**
 * Anti-ban guardrails of a session. Effective value = env defaults < global settings < session settings.
 */
export interface GuardLimits {
  enabled: boolean;
  // Outbound messages per day (calendar day in "timezone"), replies to contacts who wrote in the last 24h are exempt
  maxPerDay: number;
  // Outbound messages within any rolling 60 minutes
  maxPerHour: number;
  // Messages to contacts the number never talked to (the #1 ban reason)
  maxNewContactsPerDay: number;
  // "Is this number on WhatsApp?" checks per day - mass checking gets numbers flagged quickly
  maxChecksPerDay: number;
  // Random pause between two messages of the session, in seconds
  minDelaySeconds: number;
  maxDelaySeconds: number;
  // Reject (429) instead of waiting longer than this for a free slot
  maxQueueSeconds: number;
  // Show "typing..." before text messages, for a duration based on the text length
  typing: boolean;
  // Replies to contacts who wrote to us in the last 24h do not count against the daily/hourly limits
  exemptReplies: boolean;
  // "08:00-21:00" - outside these hours outbound messages are refused (replies are still allowed); null = always
  activeHours: string | null;
  // IANA timezone for the day boundary and active hours, e.g. "Europe/Paris"; null = server timezone
  timezone: string | null;
  // Stop messaging new contacts as soon as WhatsApp sends a capping warning (SECOND_WARNING)
  stopOnWarning: boolean;
  // Ramp limits up for a new / recently banned number
  warmup: WarmupSettings;
}

export interface WarmupSettings {
  enabled: boolean;
  // YYYY-MM-DD - the first day of the warmup; null = the day the warmup was enabled
  startDate: string | null;
  // Limits grow linearly and reach 100% after this many days
  days: number;
}

function envInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = parseInt(env[key] ?? '', 10);
  if (Number.isNaN(value) || value < 0) {
    return fallback;
  }
  return value;
}

function envBool(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: boolean,
): boolean {
  const value = env[key];
  if (!value) {
    return fallback;
  }
  try {
    return parseBool(value);
  } catch (error) {
    return fallback;
  }
}

export function getEnvGuardLimits(
  env: NodeJS.ProcessEnv = process.env,
): GuardLimits {
  return {
    // opt-in: it slows down and caps sending for every session
    enabled: envBool(env, 'WAHA_GUARD_ENABLED', false),
    maxPerDay: envInt(env, 'WAHA_GUARD_MAX_PER_DAY', 300),
    maxPerHour: envInt(env, 'WAHA_GUARD_MAX_PER_HOUR', 60),
    maxNewContactsPerDay: envInt(
      env,
      'WAHA_GUARD_MAX_NEW_CONTACTS_PER_DAY',
      30,
    ),
    maxChecksPerDay: envInt(env, 'WAHA_GUARD_MAX_CHECKS_PER_DAY', 100),
    minDelaySeconds: envInt(env, 'WAHA_GUARD_MIN_DELAY_SECONDS', 4),
    maxDelaySeconds: envInt(env, 'WAHA_GUARD_MAX_DELAY_SECONDS', 12),
    maxQueueSeconds: envInt(env, 'WAHA_GUARD_MAX_QUEUE_SECONDS', 120),
    typing: envBool(env, 'WAHA_GUARD_TYPING', true),
    exemptReplies: envBool(env, 'WAHA_GUARD_EXEMPT_REPLIES', true),
    activeHours: env.WAHA_GUARD_ACTIVE_HOURS || null,
    timezone: env.WAHA_GUARD_TIMEZONE || null,
    stopOnWarning: envBool(env, 'WAHA_GUARD_STOP_ON_WARNING', true),
    warmup: {
      enabled: false,
      startDate: null,
      days: envInt(env, 'WAHA_GUARD_WARMUP_DAYS', 14),
    },
  };
}

/**
 * YYYY-MM-DD of the timestamp in the timezone
 */
export function dayKey(timestamp: number, timezone: string | null): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(timestamp));
}

/**
 * Minutes since midnight of the timestamp in the timezone
 */
export function minutesOfDay(
  timestamp: number,
  timezone: string | null,
): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone ?? undefined,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const [hours, minutes] = formatter.format(new Date(timestamp)).split(':');
  return parseInt(hours, 10) * 60 + parseInt(minutes, 10);
}

function parseTime(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

export function isValidActiveHours(value: string | null | undefined): boolean {
  if (!value) {
    return true;
  }
  const [start, end] = value.split('-');
  return !!start && !!end && parseTime(start) != null && parseTime(end) != null;
}

/**
 * "08:00-21:00" (or over midnight "22:00-06:00") - true when the timestamp is inside
 */
export function isWithinActiveHours(
  activeHours: string | null,
  timestamp: number,
  timezone: string | null,
): boolean {
  if (!activeHours || !isValidActiveHours(activeHours)) {
    return true;
  }
  const [startStr, endStr] = activeHours.split('-');
  const start = parseTime(startStr);
  const end = parseTime(endStr);
  const now = minutesOfDay(timestamp, timezone);
  if (start <= end) {
    return now >= start && now < end;
  }
  return now >= start || now < end;
}

export function isValidTimezone(value: string | null | undefined): boolean {
  if (!value) {
    return true;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * 0..1 - share of the limits allowed today during the warmup
 */
export function warmupFactor(warmup: WarmupSettings, today: string): number {
  if (!warmup?.enabled || !warmup.startDate || warmup.days <= 0) {
    return 1;
  }
  const start = Date.parse(`${warmup.startDate}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(now)) {
    return 1;
  }
  const day = Math.floor((now - start) / 86_400_000) + 1;
  if (day >= warmup.days) {
    return 1;
  }
  return Math.max(day, 1) / warmup.days;
}

export function applyWarmup(limit: number, factor: number): number {
  if (factor >= 1) {
    return limit;
  }
  return Math.max(1, Math.round(limit * factor));
}
