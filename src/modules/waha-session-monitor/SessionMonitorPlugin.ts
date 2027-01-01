import { PluginEvent } from '@waha/core/abc/session.plugin.events';
import { SessionPlugin } from '@waha/core/abc/session.plugin';
import { WAHAEvents, WAHASessionStatus } from '@waha/structures/enums.dto';
import { WASessionStatusBody } from '@waha/structures/webhooks.dto';
import { Observable } from 'rxjs';

import { diagnose } from './diagnosis';
import { SessionAlertsService } from './SessionAlertsService';
import {
  SessionLogLevel,
  SessionLogs,
  SessionLogType,
} from './SessionLogsStore';

export interface SessionMonitorPluginDeps {
  alerts: SessionAlertsService;
}

// Statuses that need someone to scan / confirm on the phone
const AUTH_STATUSES: string[] = [
  WAHASessionStatus.SCAN_QR_CODE,
  WAHASessionStatus.PASSKEY_REQUIRED,
  WAHASessionStatus.PASSKEY_CONFIRMATION_REQUIRED,
];

// Statuses that tell whether the session was authenticated the last time we saw it
const MEANINGFUL_STATUSES: string[] = [
  WAHASessionStatus.WORKING,
  WAHASessionStatus.FAILED,
  ...AUTH_STATUSES,
];

function serializeData(data: any): string | null {
  if (data == null) {
    return null;
  }
  try {
    return JSON.stringify(data).slice(0, 4_000);
  } catch (error) {
    return String(data);
  }
}

/**
 * Records every status change of the session (with a diagnosis) in the session logs and sends an email
 * when the session stays down (FAILED, logged out, stuck reconnecting) for longer than the configured delay,
 * then another one when it is back to WORKING.
 */
export class SessionMonitorPlugin extends SessionPlugin<
  null,
  SessionMonitorPluginDeps
> {
  private lastStatus: string | null = null;
  private lastData: any = null;
  // the session was authenticated (WORKING) - so going to SCAN_QR_CODE / STARTING means it was lost
  private wasWorking = false;
  private downSince: number | null = null;
  private downTimer: ReturnType<typeof setTimeout> | null = null;

  attach(): void {
    const name = this.session.name;
    const statuses = SessionLogs.list(name, {
      limit: 1000,
      type: SessionLogType.STATUS,
    });
    this.lastStatus = statuses.at(-1)?.status ?? null;
    const meaningful = statuses
      .filter((entry) => MEANINGFUL_STATUSES.includes(entry.status))
      .at(-1);
    this.wasWorking = meaningful?.status === WAHASessionStatus.WORKING;

    // The manager can mark the session FAILED before plugins are attached (e.g. apps error)
    if (this.session.status === WAHASessionStatus.FAILED) {
      this.handle(WAHASessionStatus.FAILED, this.session.statusData);
    }
  }

  @PluginEvent(WAHAEvents.SESSION_STATUS)
  onSessionStatus(events$: Observable<WASessionStatusBody>) {
    events$.subscribe({
      next: (body: WASessionStatusBody) => {
        try {
          this.handle(body.status, body.data);
        } catch (error) {
          this.logger.error(
            { err: error },
            'Session monitor failed to handle status',
          );
        }
      },
      complete: () => {
        this.cancelDown();
      },
    });
  }

  private handle(status: WAHASessionStatus, data: any) {
    const previous = this.lastStatus;
    if (status === previous) {
      // Re-issued status (e.g. WORKING with new timelock data) - nothing new for the monitor
      return;
    }
    this.lastStatus = status;
    this.lastData = data;
    this.recordStatus(status, previous, data);

    switch (status) {
      case WAHASessionStatus.WORKING:
        this.onWorking();
        return;
      case WAHASessionStatus.STOPPED:
        // stopped on purpose (API, dashboard, shutdown) - not an incident
        this.cancelDown();
        return;
      case WAHASessionStatus.FAILED:
        this.startDown();
        return;
      default:
        if (this.wasWorking) {
          // Was authenticated, now reconnecting or asking for a QR code again
          this.startDown();
        }
        return;
    }
  }

  private recordStatus(status: string, previous: string | null, data: any) {
    const logs = SessionLogs.list(this.session.name, { limit: 50 });
    const diagnosis = diagnose(status, previous, data, logs);
    let level: SessionLogLevel = 'info';
    let explanation: string | null = null;
    if (status === WAHASessionStatus.FAILED) {
      level = 'error';
      explanation = `${diagnosis.title} - ${diagnosis.explanation} What to do: ${diagnosis.action}`;
    } else if (AUTH_STATUSES.includes(status) && this.wasWorking) {
      level = 'warn';
      explanation = `${diagnosis.title} - ${diagnosis.explanation} What to do: ${diagnosis.action}`;
    }
    SessionLogs.add(this.session.name, {
      timestamp: Date.now(),
      level: level,
      type: SessionLogType.STATUS,
      component: 'Status',
      message: `Status: ${previous ?? '-'} → ${status}`,
      status: status,
      previousStatus: previous,
      explanation: explanation,
      details: serializeData(data),
    });
  }

  private onWorking() {
    const alerts = this.deps.alerts;
    const state = alerts.state(this.session.name);
    const downSince = this.downSince;
    this.cancelDown();
    this.wasWorking = true;
    if (!state.notifiedDown) {
      return;
    }
    state.notifiedDown = false;
    if (!alerts.recoveryEnabled) {
      return;
    }
    alerts
      .send({
        kind: 'recovered',
        session: this.session.name,
        status: WAHASessionStatus.WORKING,
        since: downSince,
        diagnosis: null,
      })
      .catch((error) =>
        this.logger.error({ err: error }, 'Failed to send recovery alert'),
      );
  }

  private startDown() {
    this.downSince = this.downSince ?? Date.now();
    if (this.downTimer) {
      return;
    }
    const delay = this.deps.alerts.delayMs;
    this.downTimer = setTimeout(() => {
      this.downTimer = null;
      this.fireDown();
    }, delay);
    this.downTimer.unref?.();
  }

  private cancelDown() {
    clearTimeout(this.downTimer);
    this.downTimer = null;
    this.downSince = null;
  }

  private fireDown() {
    const status = this.session.status;
    if (
      status === WAHASessionStatus.WORKING ||
      status === WAHASessionStatus.STOPPED
    ) {
      return;
    }
    const alerts = this.deps.alerts;
    const state = alerts.state(this.session.name);
    const now = Date.now();
    if (
      state.lastDownAlertAt &&
      now - state.lastDownAlertAt < alerts.cooldownMs
    ) {
      SessionLogs.add(this.session.name, {
        timestamp: now,
        level: 'info',
        type: SessionLogType.NOTIFICATION,
        component: 'Notifications',
        message:
          'Session still down - email not sent again (WAHA_NOTIFICATIONS_COOLDOWN_SECONDS)',
      });
      return;
    }
    state.lastDownAlertAt = now;
    state.notifiedDown = true;
    const logs = SessionLogs.list(this.session.name, { limit: 50 });
    const diagnosis = diagnose(
      status,
      this.findPreviousStatus(),
      this.lastData,
      logs,
    );
    alerts
      .send({
        kind: 'down',
        session: this.session.name,
        status: status,
        since: this.downSince,
        diagnosis: diagnosis,
      })
      .catch((error) =>
        this.logger.error({ err: error }, 'Failed to send down alert'),
      );
  }

  private findPreviousStatus(): string | null {
    const statuses = SessionLogs.list(this.session.name, {
      limit: 2,
      type: SessionLogType.STATUS,
    });
    return statuses.at(-2)?.status ?? null;
  }
}
