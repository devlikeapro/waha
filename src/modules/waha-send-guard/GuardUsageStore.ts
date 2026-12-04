import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { getSessionMonitorDirectory } from '@waha/modules/waha-session-monitor/session-monitor.config';
import * as fs from 'fs';
import * as path from 'path';

import { dayKey } from './send-guard.config';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MAX_CONTACTS = 50_000;
const SAVE_DELAY_MS = 3_000;

interface ContactInfo {
  // last incoming message (ms)
  in: number;
  // last outgoing message (ms)
  out: number;
}

export interface SessionUsage {
  day: string;
  // all messages sent through the API today
  sent: number;
  // the ones that counted against the limits (not replies)
  outbound: number;
  newContacts: number;
  checks: number;
  blocked: number;
  // outbound timestamps within the last hour
  recent: number[];
  // alerts already sent today, so we send each once a day
  alerted: string[];
  contacts: Record<string, ContactInfo>;
}

function emptyUsage(day: string): SessionUsage {
  return {
    day: day,
    sent: 0,
    outbound: 0,
    newContacts: 0,
    checks: 0,
    blocked: 0,
    recent: [],
    alerted: [],
    contacts: {},
  };
}

/**
 * "12345@c.us", "12345@s.whatsapp.net", "+1 2345", "12345:3@s.whatsapp.net" => "12345"; groups / lids keep their suffix
 */
export function normalizeContact(
  chatId: string | null | undefined,
): string | null {
  if (!chatId || typeof chatId !== 'string') {
    return null;
  }
  const value = chatId.trim();
  const [user, server] = value.split('@');
  if (!server || server === 'c.us' || server === 's.whatsapp.net') {
    const digits = user.split(':')[0].replace(/\D/g, '');
    return digits || null;
  }
  return `${user.split(':')[0]}@${server}`;
}

export function isPersonalContact(contact: string | null): boolean {
  if (!contact) {
    return false;
  }
  return !contact.includes('@') || contact.endsWith('@lid');
}

/**
 * Per session usage counters and known contacts - persisted in .sessions/monitor/guard/<session>.json
 */
@Injectable()
export class GuardUsageStore implements OnApplicationShutdown {
  private usages = new Map<string, SessionUsage>();
  private dirty = new Set<string>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly directory = path.join(getSessionMonitorDirectory(), 'guard');

  private file(session: string): string {
    return path.join(
      this.directory,
      `${session.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`,
    );
  }

  /**
   * Usage of the session for the current day (counters reset at midnight in the timezone, contacts are kept)
   */
  get(session: string, timezone: string | null): SessionUsage {
    const today = dayKey(Date.now(), timezone);
    let usage = this.usages.get(session);
    if (!usage) {
      usage = this.load(session) ?? emptyUsage(today);
      this.usages.set(session, usage);
    }
    if (usage.day !== today) {
      const contacts = usage.contacts;
      usage = emptyUsage(today);
      usage.contacts = contacts;
      this.usages.set(session, usage);
      this.touch(session);
    }
    const hourAgo = Date.now() - HOUR;
    usage.recent = usage.recent.filter((timestamp) => timestamp > hourAgo);
    return usage;
  }

  private load(session: string): SessionUsage | null {
    try {
      const data = JSON.parse(fs.readFileSync(this.file(session), 'utf8'));
      return { ...emptyUsage(data.day), ...data };
    } catch (error) {
      return null;
    }
  }

  isKnown(usage: SessionUsage, contact: string): boolean {
    return !!usage.contacts[contact];
  }

  /**
   * The contact wrote to us within the last 24h - answering is a normal conversation, not outreach
   */
  isReply(usage: SessionUsage, contact: string): boolean {
    const info = usage.contacts[contact];
    return !!info && info.in > Date.now() - DAY;
  }

  markIncoming(session: string, contact: string, timezone: string | null) {
    const usage = this.get(session, timezone);
    const info = usage.contacts[contact] ?? { in: 0, out: 0 };
    info.in = Date.now();
    usage.contacts[contact] = info;
    this.trimContacts(usage);
    this.touch(session);
  }

  markOutgoing(usage: SessionUsage, session: string, contact: string | null) {
    if (contact) {
      const info = usage.contacts[contact] ?? { in: 0, out: 0 };
      info.out = Date.now();
      usage.contacts[contact] = info;
      this.trimContacts(usage);
    }
    this.touch(session);
  }

  private trimContacts(usage: SessionUsage) {
    const keys = Object.keys(usage.contacts);
    if (keys.length <= MAX_CONTACTS) {
      return;
    }
    // drop the least recently active contacts
    const sorted = keys.sort((a, b) => {
      const infoA = usage.contacts[a];
      const infoB = usage.contacts[b];
      return Math.max(infoA.in, infoA.out) - Math.max(infoB.in, infoB.out);
    });
    for (const key of sorted.slice(0, keys.length - MAX_CONTACTS)) {
      delete usage.contacts[key];
    }
  }

  touch(session: string) {
    this.dirty.add(session);
    if (this.saveTimer) {
      return;
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, SAVE_DELAY_MS);
    this.saveTimer.unref?.();
  }

  flush() {
    for (const session of this.dirty) {
      const usage = this.usages.get(session);
      if (!usage) {
        continue;
      }
      try {
        fs.mkdirSync(this.directory, { recursive: true });
        const file = this.file(session);
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(usage));
        fs.renameSync(`${file}.tmp`, file);
      } catch (error) {
        // keep working in memory
      }
    }
    this.dirty.clear();
  }

  onApplicationShutdown() {
    this.flush();
  }
}
