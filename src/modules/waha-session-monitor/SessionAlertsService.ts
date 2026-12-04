import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DefaultMap } from '@waha/utils/DefaultMap';
import * as lodash from 'lodash';

import { Diagnosis } from './diagnosis';
import { EmailSender } from './EmailSender';
import {
  AlertEmailContext,
  renderHtml,
  renderText,
  subjectFor,
} from './email.templates';
import { NotificationSettingsRepository } from './NotificationSettingsRepository';
import { SessionMonitorConfig } from './session-monitor.config';
import { SessionLogs, SessionLogType } from './SessionLogsStore';

export interface AlertRequest {
  kind: 'down' | 'recovered' | 'warning';
  session: string;
  status: string;
  since: number | null;
  diagnosis: Diagnosis | null;
}

/**
 * Alert state of a session - kept here (not in the plugin) so it survives session restarts
 */
export interface SessionAlertState {
  lastDownAlertAt: number | null;
  // a "down" alert was sent and the session has not recovered yet
  notifiedDown: boolean;
}

/**
 * Builds and sends session alerts (email) to the configured recipients
 */
@Injectable()
export class SessionAlertsService {
  private states = new DefaultMap<string, SessionAlertState>(() => ({
    lastDownAlertAt: null,
    notifiedDown: false,
  }));

  constructor(
    private config: SessionMonitorConfig,
    private sender: EmailSender,
    private settings: NotificationSettingsRepository,
    @InjectPinoLogger('SessionAlertsService')
    private logger: PinoLogger,
  ) {}

  get delayMs(): number {
    return this.config.delayMs;
  }

  get cooldownMs(): number {
    return this.config.cooldownMs;
  }

  get recoveryEnabled(): boolean {
    return this.config.recoveryEnabled;
  }

  state(session: string): SessionAlertState {
    return this.states.get(session);
  }

  monitorUrl(session?: string): string {
    const url = `${this.config.publicUrl}/monitor`;
    if (!session) {
      return url;
    }
    return `${url}?session=${encodeURIComponent(session)}`;
  }

  async recipients(session: string): Promise<string[]> {
    const sessionSettings = await this.settings.getSession(session);
    if (!sessionSettings.enabled) {
      return [];
    }
    const settings = await this.settings.get();
    return lodash.uniq([
      ...this.config.envEmails,
      ...settings.emails,
      ...sessionSettings.emails,
    ]);
  }

  async send(request: AlertRequest): Promise<void> {
    const session = request.session;
    if (!this.sender.configured) {
      this.record(
        session,
        'warn',
        'Alert not sent: SMTP is not configured (WAHA_SMTP_HOST)',
      );
      return;
    }
    const to = await this.recipients(session);
    if (to.length === 0) {
      this.record(
        session,
        'warn',
        'Alert not sent: no recipient email configured',
      );
      return;
    }
    const logs = SessionLogs.list(session, {
      limit: this.config.logLines,
      minLevel: 'warn',
      type: SessionLogType.LOG,
    });
    const timeline = SessionLogs.list(session, {
      limit: 10,
      type: SessionLogType.STATUS,
    });
    const context: AlertEmailContext = {
      kind: request.kind,
      session: session,
      status: request.status,
      serverName: this.config.serverName,
      since: request.since,
      diagnosis: request.diagnosis,
      timeline: timeline,
      logs: logs,
      monitorUrl: this.monitorUrl(session),
    };
    try {
      await this.sender.send({
        to: to,
        subject: subjectFor(context),
        text: renderText(context),
        html: renderHtml(context),
      });
      this.record(
        session,
        'info',
        `Email "${subjectFor(context)}" sent to ${to.join(', ')}`,
      );
    } catch (error) {
      this.logger.error(
        { err: error },
        `Failed to send alert email for session '${session}'`,
      );
      this.record(
        session,
        'error',
        `Failed to send the alert email: ${error?.message ?? error}`,
      );
    }
  }

  async sendTest(to: string[]): Promise<void> {
    const context: AlertEmailContext = {
      kind: 'test',
      session: '',
      status: '',
      serverName: this.config.serverName,
      since: null,
      diagnosis: null,
      timeline: [],
      logs: [],
      monitorUrl: this.monitorUrl(),
    };
    await this.sender.send({
      to: to,
      subject: subjectFor(context),
      text: renderText(context),
      html: renderHtml(context),
    });
  }

  private record(
    session: string,
    level: 'info' | 'warn' | 'error',
    message: string,
  ) {
    SessionLogs.add(session, {
      timestamp: Date.now(),
      level: level,
      type: SessionLogType.NOTIFICATION,
      component: 'Notifications',
      message: message,
    });
  }
}
