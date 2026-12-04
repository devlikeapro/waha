import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { WhatsappSession } from '@waha/core/abc/session.abc';
import { Diagnosis } from '@waha/modules/waha-session-monitor/diagnosis';
import { SessionAlertsService } from '@waha/modules/waha-session-monitor/SessionAlertsService';
import {
  SessionLogLevel,
  SessionLogs,
  SessionLogType,
} from '@waha/modules/waha-session-monitor/SessionLogsStore';
import { MessageCappingStatus } from '@waha/structures/sessions.dto';
import { DefaultMap } from '@waha/utils/DefaultMap';
import { sleep } from '@waha/utils/promiseTimeout';

import { GuardSettingsRepository } from './GuardSettingsRepository';
import {
  GuardUsageStore,
  isPersonalContact,
  normalizeContact,
  SessionUsage,
} from './GuardUsageStore';
import {
  applyWarmup,
  GuardLimits,
  isWithinActiveHours,
  warmupFactor,
} from './send-guard.config';

export enum GuardBlockCode {
  DAILY_LIMIT = 'SEND_GUARD_DAILY_LIMIT',
  HOURLY_LIMIT = 'SEND_GUARD_HOURLY_LIMIT',
  NEW_CONTACTS_LIMIT = 'SEND_GUARD_NEW_CONTACTS_LIMIT',
  CHECKS_LIMIT = 'SEND_GUARD_CHECKS_LIMIT',
  OUTSIDE_ACTIVE_HOURS = 'SEND_GUARD_OUTSIDE_ACTIVE_HOURS',
  QUEUE_FULL = 'SEND_GUARD_QUEUE_FULL',
  WHATSAPP_RESTRICTION = 'SEND_GUARD_WHATSAPP_RESTRICTION',
}

export interface SendRequestInfo {
  session: string;
  chatId: string | null;
  // text length, to simulate typing
  textLength: number;
  // show "typing..." before sending (text messages)
  typing: boolean;
}

export interface EffectiveLimits {
  maxPerDay: number;
  maxPerHour: number;
  maxNewContactsPerDay: number;
  maxChecksPerDay: number;
  warmupFactor: number;
}

interface PaceState {
  nextAt: number;
}

function randomBetween(min: number, max: number): number {
  if (max <= min) {
    return min;
  }
  return min + Math.random() * (max - min);
}

/**
 * Anti-ban guardrails for outgoing messages and number checks:
 * daily / hourly / new contacts / checks limits, random pauses between messages, "typing..." simulation,
 * active hours, warmup of new numbers, and an automatic stop on WhatsApp restriction signals.
 */
@Injectable()
export class SendGuardService {
  private sendPace = new DefaultMap<string, PaceState>(() => ({ nextAt: 0 }));
  private checkPace = new DefaultMap<string, PaceState>(() => ({ nextAt: 0 }));

  constructor(
    private settings: GuardSettingsRepository,
    private usage: GuardUsageStore,
    private alerts: SessionAlertsService,
  ) {}

  async limits(session: string): Promise<GuardLimits> {
    return this.settings.effective(session);
  }

  effectiveLimits(limits: GuardLimits, usage: SessionUsage): EffectiveLimits {
    const factor = warmupFactor(limits.warmup, usage.day);
    return {
      maxPerDay: applyWarmup(limits.maxPerDay, factor),
      maxPerHour: applyWarmup(limits.maxPerHour, factor),
      maxNewContactsPerDay: applyWarmup(limits.maxNewContactsPerDay, factor),
      maxChecksPerDay: applyWarmup(limits.maxChecksPerDay, factor),
      warmupFactor: factor,
    };
  }

  async status(session: string, whatsapp: WhatsappSession | null) {
    const limits = await this.limits(session);
    const usage = this.usage.get(session, limits.timezone);
    const effective = this.effectiveLimits(limits, usage);
    const me = whatsapp?.getSessionMeInfo?.() ?? null;
    return {
      session: session,
      day: usage.day,
      settings: limits,
      limits: effective,
      usage: {
        sent: usage.sent,
        outbound: usage.outbound,
        lastHour: usage.recent.length,
        newContacts: usage.newContacts,
        checks: usage.checks,
        blocked: usage.blocked,
        knownContacts: Object.keys(usage.contacts).length,
      },
      whatsapp: {
        reachoutTimelock: me?.reachoutTimelock ?? null,
        messageCapping: me?.messageCapping ?? null,
      },
      activeNow: isWithinActiveHours(
        limits.activeHours,
        Date.now(),
        limits.timezone,
      ),
    };
  }

  /**
   * Called before an outgoing message - throws 429 when a limit is reached, waits for a free slot otherwise.
   */
  async beforeSend(
    info: SendRequestInfo,
    whatsapp: WhatsappSession | null,
  ): Promise<void> {
    const limits = await this.limits(info.session);
    if (!limits.enabled) {
      return;
    }
    const session = info.session;
    const usage = this.usage.get(session, limits.timezone);
    const effective = this.effectiveLimits(limits, usage);
    const contact = normalizeContact(info.chatId);
    const personal = isPersonalContact(contact);
    const isReply =
      limits.exemptReplies && !!contact && this.usage.isReply(usage, contact);
    const isNew = personal && !this.usage.isKnown(usage, contact);
    const now = Date.now();

    if (
      !isReply &&
      !isWithinActiveHours(limits.activeHours, now, limits.timezone)
    ) {
      this.block(
        session,
        usage,
        GuardBlockCode.OUTSIDE_ACTIVE_HOURS,
        `Message refused: outside the allowed sending hours (${limits.activeHours}). Replies to contacts who wrote to you are still allowed.`,
        { activeHours: limits.activeHours },
      );
    }

    if (isNew) {
      this.checkWhatsAppRestrictions(session, usage, limits, whatsapp);
    }

    if (!isReply) {
      if (usage.outbound >= effective.maxPerDay) {
        this.block(
          session,
          usage,
          GuardBlockCode.DAILY_LIMIT,
          `Daily limit reached: ${usage.outbound}/${effective.maxPerDay} messages today.`,
          { limit: effective.maxPerDay, used: usage.outbound },
          'daily',
        );
      }
      if (usage.recent.length >= effective.maxPerHour) {
        const retryAfter = Math.ceil(
          (usage.recent[0] + 3_600_000 - now) / 1000,
        );
        this.block(
          session,
          usage,
          GuardBlockCode.HOURLY_LIMIT,
          `Hourly limit reached: ${usage.recent.length}/${
            effective.maxPerHour
          } messages in the last hour. Retry in ${Math.ceil(
            retryAfter / 60,
          )} min.`,
          {
            limit: effective.maxPerHour,
            used: usage.recent.length,
            retryAfterSeconds: retryAfter,
          },
        );
      }
      if (isNew && usage.newContacts >= effective.maxNewContactsPerDay) {
        this.block(
          session,
          usage,
          GuardBlockCode.NEW_CONTACTS_LIMIT,
          `New contacts limit reached: ${usage.newContacts}/${effective.maxNewContactsPerDay} today. Messaging many unknown numbers is the main reason of bans.`,
          { limit: effective.maxNewContactsPerDay, used: usage.newContacts },
          'new-contacts',
        );
      }
    }

    // Find a slot - replies wait the minimal pause only
    const pace = this.sendPace.get(session);
    const waitMs = Math.max(0, pace.nextAt - now);
    if (waitMs > limits.maxQueueSeconds * 1000) {
      this.block(
        session,
        usage,
        GuardBlockCode.QUEUE_FULL,
        `Too many messages queued for this session (estimated wait ${Math.ceil(
          waitMs / 1000,
        )}s > ${limits.maxQueueSeconds}s). Slow down the sending rate.`,
        { waitSeconds: Math.ceil(waitMs / 1000) },
      );
    }
    let pause =
      randomBetween(limits.minDelaySeconds, limits.maxDelaySeconds) * 1000;
    if (isReply) {
      pause = limits.minDelaySeconds * 1000;
    }
    pace.nextAt = Math.max(now, pace.nextAt) + pause;

    // Reserve the counters now, so parallel requests see them
    usage.sent += 1;
    if (!isReply) {
      usage.outbound += 1;
      usage.recent.push(now);
    }
    if (isNew) {
      usage.newContacts += 1;
    }
    this.usage.markOutgoing(usage, session, contact);
    this.warnWhenClose(session, usage, effective);

    if (waitMs > 0) {
      await sleep(waitMs);
    }
    if (limits.typing && info.typing && whatsapp && info.chatId) {
      await this.simulateTyping(
        whatsapp,
        session,
        info.chatId,
        info.textLength,
      );
    }
  }

  /**
   * Called before a "number exists?" check
   */
  async beforeCheck(session: string): Promise<void> {
    const limits = await this.limits(session);
    if (!limits.enabled) {
      return;
    }
    const usage = this.usage.get(session, limits.timezone);
    const effective = this.effectiveLimits(limits, usage);
    if (usage.checks >= effective.maxChecksPerDay) {
      this.block(
        session,
        usage,
        GuardBlockCode.CHECKS_LIMIT,
        `Number checks limit reached: ${usage.checks}/${effective.maxChecksPerDay} today. Checking numbers in bulk gets the account flagged as a bot.`,
        { limit: effective.maxChecksPerDay, used: usage.checks },
        'checks',
      );
    }
    usage.checks += 1;
    this.usage.touch(session);
    const pace = this.checkPace.get(session);
    const now = Date.now();
    const waitMs = Math.max(0, pace.nextAt - now);
    pace.nextAt = Math.max(now, pace.nextAt) + randomBetween(1_000, 3_000);
    if (waitMs > 0) {
      await sleep(waitMs);
    }
  }

  async markIncoming(session: string, chatId: string) {
    const contact = normalizeContact(chatId);
    if (!contact) {
      return;
    }
    const limits = await this.limits(session);
    this.usage.markIncoming(session, contact, limits.timezone);
  }

  /**
   * The phone wrote to the contact (or the API did) - the contact is known, not a new one
   */
  async markOutgoingContact(session: string, chatId: string) {
    const contact = normalizeContact(chatId);
    if (!contact) {
      return;
    }
    const limits = await this.limits(session);
    const usage = this.usage.get(session, limits.timezone);
    this.usage.markOutgoing(usage, session, contact);
  }

  /**
   * WhatsApp restriction signals pushed through session.status (reachout timelock, new-chat capping)
   */
  async onRestrictionSignal(session: string, data: any) {
    const limits = await this.limits(session);
    const usage = this.usage.get(session, limits.timezone);
    const timelock = data?.reachoutTimelock;
    if (timelock?.isActive && !usage.alerted.includes('timelock')) {
      usage.alerted.push('timelock');
      this.usage.touch(session);
      const message =
        'WhatsApp enabled a restriction (reachout timelock): this number cannot message new contacts for now.';
      this.log(session, 'error', message, { reachoutTimelock: timelock });
      this.alert(session, {
        title: 'WhatsApp restricts this number',
        explanation: message,
        action:
          'Messages to new contacts are blocked automatically. Only reply to existing conversations and wait until the restriction ends.',
      });
    }
    const capping = data?.messageCapping?.cappingStatus;
    if (capping && capping !== MessageCappingStatus.NONE) {
      const key = `capping-${capping}`;
      if (!usage.alerted.includes(key)) {
        usage.alerted.push(key);
        this.usage.touch(session);
        const message = `WhatsApp reports the new-chat quota is almost reached (${capping}).`;
        this.log(session, 'warn', message, {
          messageCapping: data.messageCapping,
        });
        this.alert(session, {
          title: `WhatsApp warning: ${capping}`,
          explanation: message,
          action:
            'Strongly reduce messages to new contacts right now, otherwise WhatsApp will block or ban the number.',
        });
      }
    }
  }

  private checkWhatsAppRestrictions(
    session: string,
    usage: SessionUsage,
    limits: GuardLimits,
    whatsapp: WhatsappSession | null,
  ) {
    const me = whatsapp?.getSessionMeInfo?.() ?? null;
    const timelock = me?.reachoutTimelock;
    if (timelock?.isActive) {
      let until = '';
      if (timelock.timeEnforcementEnds) {
        until = ` until ${new Date(timelock.timeEnforcementEnds * 1000)
          .toISOString()
          .replace('T', ' ')
          .slice(0, 16)} UTC`;
      }
      this.block(
        session,
        usage,
        GuardBlockCode.WHATSAPP_RESTRICTION,
        `WhatsApp forbids this number to message new contacts${until} (reachout timelock). Do not insist, it makes the restriction worse.`,
        { reachoutTimelock: timelock },
      );
    }
    const capping = me?.messageCapping?.cappingStatus;
    const blockOnWarning =
      limits.stopOnWarning && capping === MessageCappingStatus.SECOND_WARNING;
    if (capping === MessageCappingStatus.CAPPED || blockOnWarning) {
      this.block(
        session,
        usage,
        GuardBlockCode.WHATSAPP_RESTRICTION,
        `WhatsApp reports this number is close to / reached its new-chat quota (${capping}). Messages to new contacts are paused to protect the number.`,
        { messageCapping: me.messageCapping },
      );
    }
  }

  private warnWhenClose(
    session: string,
    usage: SessionUsage,
    effective: EffectiveLimits,
  ) {
    const close = usage.outbound >= Math.ceil(effective.maxPerDay * 0.8);
    if (close && !usage.alerted.includes('daily-80')) {
      usage.alerted.push('daily-80');
      this.log(
        session,
        'warn',
        `80% of the daily limit used (${usage.outbound}/${effective.maxPerDay}).`,
      );
    }
  }

  private block(
    session: string,
    usage: SessionUsage,
    code: GuardBlockCode,
    message: string,
    details: Record<string, any>,
    alertKey?: string,
  ): never {
    usage.blocked += 1;
    this.usage.touch(session);
    this.log(session, 'warn', message, details);
    if (alertKey && !usage.alerted.includes(alertKey)) {
      usage.alerted.push(alertKey);
      this.alert(session, {
        title: 'Anti-ban limit reached',
        explanation: message,
        action:
          'Messages are blocked until tomorrow (or raise the limit in /monitor if you are sure). Spread your campaigns over several days.',
      });
    }
    if (
      code === GuardBlockCode.WHATSAPP_RESTRICTION &&
      !usage.alerted.includes('restriction')
    ) {
      usage.alerted.push('restriction');
      this.alert(session, {
        title: 'WhatsApp restricts this number',
        explanation: message,
        action:
          'Stop messaging new contacts, only reply to existing conversations and wait until the restriction ends.',
      });
    }
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        code: code,
        message: message,
        session: session,
        ...details,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private alert(session: string, diagnosis: Diagnosis) {
    this.alerts
      .send({
        kind: 'warning',
        session: session,
        status: 'WORKING',
        since: null,
        diagnosis: diagnosis,
      })
      .catch(() => undefined);
  }

  private log(
    session: string,
    level: SessionLogLevel,
    message: string,
    details?: any,
  ) {
    let serialized: string | null = null;
    if (details) {
      serialized = JSON.stringify(details);
    }
    SessionLogs.add(session, {
      timestamp: Date.now(),
      level: level,
      type: SessionLogType.GUARD,
      component: 'Anti-ban',
      message: message,
      details: serialized,
    });
  }

  private async simulateTyping(
    whatsapp: WhatsappSession,
    session: string,
    chatId: string,
    textLength: number,
  ) {
    // ~ 25 chars per second, between 1 and 6 seconds, with some randomness
    const duration =
      Math.min(6_000, Math.max(1_000, textLength * 40)) *
      randomBetween(0.8, 1.2);
    try {
      await whatsapp.startTyping({ session: session, chatId: chatId });
      await sleep(duration);
      await whatsapp.stopTyping({ session: session, chatId: chatId });
    } catch (error) {
      // typing is cosmetic - never block the message because of it
    }
  }
}
