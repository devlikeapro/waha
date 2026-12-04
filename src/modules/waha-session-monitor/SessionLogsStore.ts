import { parseBool } from '@waha/helpers';
import * as fs from 'fs';
import * as path from 'path';
import { format } from 'util';

import { getSessionMonitorDirectory } from './session-monitor.config';

export enum SessionLogType {
  LOG = 'log',
  STATUS = 'status',
  NOTIFICATION = 'notification',
  // anti-ban guardrails: blocked sends, limits reached, WhatsApp restrictions
  GUARD = 'guard',
}

export type SessionLogLevel =
  | 'trace'
  | 'debug'
  | 'info'
  | 'warn'
  | 'error'
  | 'fatal';

export interface SessionLogEntry {
  timestamp: number;
  level: SessionLogLevel;
  type: SessionLogType;
  message: string;
  // pino "name" binding - which part of WAHA wrote the log (WhatsappSession, Storage, plugin...)
  component?: string | null;
  // for STATUS entries
  status?: string;
  previousStatus?: string | null;
  // human explanation of what happened
  explanation?: string | null;
  // extra data (error, reason), already serialized and truncated
  details?: string | null;
}

const LEVELS: Record<number, SessionLogLevel> = {
  10: 'trace',
  20: 'debug',
  30: 'info',
  40: 'warn',
  50: 'error',
  60: 'fatal',
};

const LEVEL_VALUES: Record<SessionLogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
};

const MAX_MESSAGE_LENGTH = 2_000;
const MAX_DETAILS_LENGTH = 4_000;
const FLUSH_INTERVAL_MS = 2_000;

export function levelValue(level: SessionLogLevel | string): number {
  return LEVEL_VALUES[level as SessionLogLevel] ?? 30;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) {
    return value;
  }
  return value.slice(0, max) + `… [+${value.length - max} chars]`;
}

function serializeError(error: Error): Record<string, any> {
  return {
    type: error.name,
    message: error.message,
    stack: error.stack,
    ...(error as any),
  };
}

function serializeDetails(value: any): string | null {
  if (value == null) {
    return null;
  }
  try {
    const json = JSON.stringify(value, (key, item) => {
      if (item instanceof Error) {
        return serializeError(item);
      }
      if (typeof item === 'bigint') {
        return item.toString();
      }
      if (item?.type === 'Buffer' && Array.isArray(item?.data)) {
        return `[Buffer ${item.data.length} bytes]`;
      }
      return item;
    });
    if (!json || json === '{}') {
      return null;
    }
    return truncate(json, MAX_DETAILS_LENGTH);
  } catch (error) {
    return truncate(String(value), MAX_DETAILS_LENGTH);
  }
}

// Bindings that are already shown as dedicated fields or are noise
const IGNORED_KEYS = ['session', 'name', 'msg', 'level', 'time', 'pid'];

function omitIgnored(obj: Record<string, any>): Record<string, any> | null {
  const result = {};
  for (const key of Object.keys(obj)) {
    if (IGNORED_KEYS.includes(key)) {
      continue;
    }
    result[key] = obj[key];
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Turns pino log method arguments - (obj?, msg?, ...interpolation) - into a message and details
 */
export function parseLogArguments(args: any[]): {
  message: string;
  details: string | null;
} {
  const [first, ...rest] = args;
  if (typeof first === 'string') {
    return { message: format(first, ...rest), details: null };
  }
  const text = rest.length > 0 ? format(...rest) : '';
  if (first instanceof Error) {
    const message = text ? `${text}: ${first.message}` : first.message;
    return { message: message, details: serializeDetails(first) };
  }
  if (first && typeof first === 'object') {
    const error = first.err ?? first.error;
    let message = text;
    if (!message && error instanceof Error) {
      message = error.message;
    } else if (!message && typeof first.msg === 'string') {
      message = first.msg;
    }
    return { message: message, details: serializeDetails(omitIgnored(first)) };
  }
  return { message: format(first, ...rest), details: null };
}

function safeFileName(session: string): string {
  return session.replace(/[^a-zA-Z0-9_-]/g, '_') || '_';
}

interface SessionBuffer {
  entries: SessionLogEntry[];
  pending: string[];
  linesInFile: number;
}

/**
 * Keeps the recent logs and status changes of every session - in memory (ring buffer) and in a JSONL file per session,
 * so you can see what happened to a session even after a restart of the container.
 *
 * Fed by a pino logMethod hook (see sessionLogsPinoHooks) - so it MUST never throw nor log through pino itself.
 */
export class SessionLogsStore {
  private buffers = new Map<string, SessionBuffer>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly enabled: boolean;
  public readonly persist: boolean;
  public readonly minLevel: number;
  public readonly maxEntries: number;
  public readonly directory: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.enabled = SessionLogsStore.bool(env.WAHA_SESSION_LOGS_ENABLED, true);
    this.persist = SessionLogsStore.bool(env.WAHA_SESSION_LOGS_PERSIST, true);
    this.minLevel = levelValue(
      (env.WAHA_SESSION_LOGS_LEVEL || 'info').toLowerCase(),
    );
    this.maxEntries =
      parseInt(env.WAHA_SESSION_LOGS_MAX_ENTRIES || '', 10) || 1000;
    this.directory = path.join(getSessionMonitorDirectory(), 'logs');
  }

  private static bool(value: string | undefined, fallback: boolean): boolean {
    if (!value) {
      return fallback;
    }
    try {
      return parseBool(value);
    } catch (error) {
      return fallback;
    }
  }

  private filePath(session: string): string {
    return path.join(this.directory, `${safeFileName(session)}.jsonl`);
  }

  private buffer(session: string): SessionBuffer {
    let buffer = this.buffers.get(session);
    if (buffer) {
      return buffer;
    }
    buffer = { entries: this.load(session), pending: [], linesInFile: 0 };
    buffer.linesInFile = buffer.entries.length;
    this.buffers.set(session, buffer);
    return buffer;
  }

  private load(session: string): SessionLogEntry[] {
    if (!this.persist) {
      return [];
    }
    try {
      const file = this.filePath(session);
      if (!fs.existsSync(file)) {
        return [];
      }
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      const entries: SessionLogEntry[] = [];
      for (const line of lines.slice(-this.maxEntries)) {
        if (!line.trim()) {
          continue;
        }
        try {
          entries.push(JSON.parse(line));
        } catch (error) {
          // skip a corrupted line
        }
      }
      return entries;
    } catch (error) {
      return [];
    }
  }

  /**
   * Called from the pino hook for every log line that has a "session" binding
   */
  recordLog(
    session: string,
    levelNumber: number,
    component: string | null,
    args: any[],
  ): void {
    if (!this.enabled || levelNumber < this.minLevel) {
      return;
    }
    const { message, details } = parseLogArguments(args);
    this.add(session, {
      timestamp: Date.now(),
      level: LEVELS[levelNumber] ?? 'info',
      type: SessionLogType.LOG,
      component: component,
      message: truncate(message || '', MAX_MESSAGE_LENGTH),
      details: details,
    });
  }

  add(session: string, entry: SessionLogEntry): void {
    if (!this.enabled || !session) {
      return;
    }
    try {
      const buffer = this.buffer(session);
      buffer.entries.push(entry);
      if (buffer.entries.length > this.maxEntries) {
        buffer.entries.splice(0, buffer.entries.length - this.maxEntries);
      }
      if (this.persist) {
        buffer.pending.push(JSON.stringify(entry));
        this.scheduleFlush();
      }
    } catch (error) {
      // never break logging
    }
  }

  list(
    session: string,
    options: { limit?: number; minLevel?: string; type?: string } = {},
  ): SessionLogEntry[] {
    const minLevel = levelValue(options.minLevel ?? 'trace');
    let entries = this.buffer(session).entries.filter(
      (entry) =>
        entry.type !== SessionLogType.LOG ||
        levelValue(entry.level) >= minLevel,
    );
    if (options.type) {
      entries = entries.filter((entry) => entry.type === options.type);
    }
    const limit = options.limit ?? 200;
    return entries.slice(-limit);
  }

  lastStatus(session: string): SessionLogEntry | null {
    const entries = this.buffer(session).entries;
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i].type === SessionLogType.STATUS) {
        return entries[i];
      }
    }
    return null;
  }

  lastProblem(session: string): SessionLogEntry | null {
    const entries = this.buffer(session).entries;
    for (let i = entries.length - 1; i >= 0; i--) {
      if (levelValue(entries[i].level) >= LEVEL_VALUES.warn) {
        return entries[i];
      }
    }
    return null;
  }

  clear(session: string): void {
    this.buffers.set(session, { entries: [], pending: [], linesInFile: 0 });
    if (!this.persist) {
      return;
    }
    try {
      fs.rmSync(this.filePath(session), { force: true });
    } catch (error) {
      // ignore
    }
  }

  private scheduleFlush() {
    if (this.flushTimer) {
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_INTERVAL_MS);
    this.flushTimer.unref?.();
  }

  flush(): void {
    for (const [session, buffer] of this.buffers.entries()) {
      if (buffer.pending.length === 0) {
        continue;
      }
      const lines = buffer.pending;
      buffer.pending = [];
      try {
        fs.mkdirSync(this.directory, { recursive: true });
        const file = this.filePath(session);
        buffer.linesInFile += lines.length;
        if (buffer.linesInFile > this.maxEntries * 2) {
          // Compact the file - keep only what we have in memory
          const content = buffer.entries
            .map((entry) => JSON.stringify(entry))
            .join('\n');
          fs.writeFileSync(file, content + '\n');
          buffer.linesInFile = buffer.entries.length;
        } else {
          fs.appendFileSync(file, lines.join('\n') + '\n');
        }
      } catch (error) {
        // disk is full or read-only - keep working in memory only
      }
    }
  }
}

export const SessionLogs = new SessionLogsStore();

/**
 * pino hooks that copy every log line written with a "session" binding into SessionLogs.
 * Plug into the root pino logger, children inherit it.
 */
export function sessionLogsPinoHooks() {
  return {
    logMethod(inputArgs: any[], method: (...args: any[]) => void, level) {
      try {
        if (SessionLogs.enabled && level >= SessionLogs.minLevel) {
          const bindings = (this as any).bindings?.() ?? {};
          const first = inputArgs[0];
          let session = bindings.session;
          if (!session && first && typeof first === 'object') {
            session = first.session;
          }
          if (typeof session === 'string' && session) {
            const component = bindings.plugin ?? bindings.name ?? null;
            SessionLogs.recordLog(session, level, component, inputArgs);
          }
        }
      } catch (error) {
        // never break logging
      }
      return method.apply(this, inputArgs);
    },
  };
}
